package com.rohan.admclone

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import kotlin.math.max

/**
 * Trims a video by remuxing (stream-copy) the encoded samples between
 * [startMs, endMs] using MediaExtractor + MediaMuxer — no re-encode, so it is
 * fast and lossless.
 *
 * Why this fixes the two reported bugs (the previous implementation used
 * VLC `:sout` stream-record):
 *
 * 1. Duration/timeline bug: MediaMuxer writes a brand-new MP4 container with
 *    a fresh `moov`/`mvhd` atom computed from the sample timestamps that are
 *    actually written. The output duration is therefore the trimmed length,
 *    not the full movie. VLC `:sout` copy-mode propagated the source
 *    container's original duration metadata.
 *
 * 2. Blank-frames bug: extraction always begins on a real I-frame
 *    (SEEK_TO_PREVIOUS_SYNC) and every written timestamp is rebased so the
 *    first PTS is 0 and strictly monotonic per track. The old mid-GOP cut
 *    produced P/B frames referencing missing reference frames — decoders
 *    render nothing (black video) after the first few seconds.
 *
 * A/V sync: both tracks are rebased against the same anchor (the video
 * keyframe timestamp), so audio and video stay aligned within ~1 frame.
 */
class VideoTrimmerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "VideoTrimmer"

  private val executor = Executors.newSingleThreadExecutor()

  @ReactMethod
  fun trimVideo(
    sourceUrl: String,
    destPath: String,
    startMs: Double,
    endMs: Double,
    headers: ReadableMap?,
    promise: Promise
  ) {
    executor.execute {
      var tmpFile: File? = null
      try {
        if (endMs <= startMs) {
          promise.reject(
            "INVALID_RANGE",
            "endMs ($endMs) must be strictly greater than startMs ($startMs)"
          )
          return@execute
        }

        val destFile = File(cleanPath(destPath))
        destFile.parentFile?.mkdirs()
        if (destFile.exists()) destFile.delete()

        tmpFile = File("${destFile.absolutePath}.tmp_mux")
        if (tmpFile.exists()) tmpFile.delete()

        val result = remuxClip(sourceUrl, tmpFile, startMs.toLong(), endMs.toLong(), headers)

        if (result.error != null) {
          promise.reject("TRIM_ERROR", result.error)
          return@execute
        }
        if (!tmpFile.exists() || tmpFile.length() < 5000) {
          promise.reject("TRIM_ERROR", "Trimming produced no output")
          return@execute
        }

        // Atomic finalization: destination only ever contains a fully muxed file.
        val finalized = tmpFile.renameTo(destFile) || run {
          try {
            tmpFile!!.copyTo(destFile, overwrite = true)
            tmpFile!!.delete()
          } catch (e: Exception) {
            false
          }
        }
        if (!finalized || !destFile.exists()) {
          promise.reject("TRIM_ERROR", "Failed to finalize trimmed clip")
          return@execute
        }

        val res = Arguments.createMap().apply {
          putBoolean("success", true)
          putString("uri", "file://${destFile.absolutePath}")
          putDouble("durationSec", result.durationUs / 1_000_000.0)
          putDouble("size", destFile.length().toDouble())
        }
        promise.resolve(res)
      } catch (e: Exception) {
        try { tmpFile?.delete() } catch (_: Exception) {}
        Log.e("VideoTrimmer", "Trimming fatal error: ${e.message}", e)
        promise.reject("TRIM_EXCEPTION", e.message ?: "Failed to trim video clip")
      }
    }
  }

  private fun cleanPath(path: String): String =
    if (path.startsWith("file://")) path.substring(7) else path

  private class TrimResult(val durationUs: Long, val error: String? = null)

  /**
   * Core remux routine: copies every encoded sample whose presentation
   * timestamp falls inside [startMs, endMs] into a new MP4, rebasing all
   * timestamps against the video keyframe anchor so playback starts at 0.
   */
  private fun remuxClip(
    sourceUrl: String,
    destFile: File,
    startMs: Long,
    endMs: Long,
    headers: ReadableMap?
  ): TrimResult {
    val extractor = MediaExtractor()
    var muxer: MediaMuxer? = null
    try {
      setExtractorDataSource(extractor, sourceUrl, headers)

      // Pick muxable tracks. Skip anything MediaMuxer/MP4 cannot carry
      // (e.g. subtitle tracks) instead of failing the whole trim.
      var videoTrackIdx = -1
      var videoFormat: MediaFormat? = null
      var audioTrackIdx = -1
      var audioFormat: MediaFormat? = null

      for (i in 0 until extractor.trackCount) {
        val fmt = extractor.getTrackFormat(i)
        val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
        if (videoTrackIdx < 0 && mime.startsWith("video/") && isMuxableVideo(mime, fmt)) {
          videoTrackIdx = i
          videoFormat = fmt
        } else if (audioFormat == null && mime.startsWith("audio/") && isMuxableAudio(mime)) {
          audioTrackIdx = i
          audioFormat = fmt
        }
      }

      if (videoTrackIdx < 0 || videoFormat == null) {
        return TrimResult(0, "No muxable video track found in source")
      }

      muxer = MediaMuxer(destFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      val videoMuxTrack = muxer.addTrack(videoFormat)
      val audioMuxTrack = if (audioFormat != null) muxer.addTrack(audioFormat) else -1
      muxer.start()

      val maxInputSize = run {
        var m = 5 * 1024 * 1024 // 5MB minimum to accommodate 4K keyframes
        for (fmt in listOfNotNull(videoFormat, audioFormat)) {
          val sz = if (fmt.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
            fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
          } else 0
          if (sz > m) m = sz
        }
        m
      }
      val buffer = ByteBuffer.allocate(maxInputSize)
      val info = MediaCodec.BufferInfo()

      val startUs = startMs * 1000
      val endUs = endMs * 1000

      // ---- Pass 1: locate the video keyframe at (or before) startUs. ----
      // SEEK_TO_PREVIOUS_SYNC guarantees the first extracted frame is a real
      // I-frame; this is the keyframe-alignment that prevents blank video.
      for (j in 0 until extractor.trackCount) extractor.unselectTrack(j)
      extractor.selectTrack(videoTrackIdx)
      extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

      // Defensive: skip forward if the extractor landed on a non-sync sample.
      var guard = 0
      var anchorUs = extractor.sampleTime
      while (anchorUs >= 0 &&
        (extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC) == 0 &&
        guard++ < 120
      ) {
        extractor.advance()
        anchorUs = extractor.sampleTime
      }
      if (anchorUs < 0) {
        return TrimResult(0, "No keyframe found at or before start time")
      }

      // ---- Pass 2: Select audio and seek both tracks to anchorUs ----
      // This allows a SINGLE multiplexed read pass, which is critical for HTTP streams 
      // (torrent proxies) to prevent downloading the entire movie due to seek thrashing.
      if (audioMuxTrack >= 0 && audioTrackIdx >= 0) {
        extractor.selectTrack(audioTrackIdx)
      }
      extractor.seekTo(anchorUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

      var lastVideoTsUs = -1L
      var lastAudioTsUs = -1L

      while (true) {
        val trackIndex = extractor.sampleTrackIndex
        if (trackIndex < 0) break

        val ptsUs = extractor.sampleTime
        
        // Stop processing a track once it passes the end boundary.
        if (ptsUs < 0 || ptsUs > endUs) {
          extractor.unselectTrack(trackIndex)
          continue
        }

        // Drop samples before the video keyframe anchor
        if (ptsUs < anchorUs) {
          extractor.advance()
          continue
        }

        val outTs = ptsUs - anchorUs
        val sampleSize = extractor.readSampleData(buffer, 0)
        
        if (trackIndex == videoTrackIdx) {
          if (lastVideoTsUs >= 0 && outTs <= lastVideoTsUs) {
            extractor.advance()
            continue
          }
          info.offset = 0
          info.size = sampleSize
          info.flags = if ((extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC) != 0) {
            MediaCodec.BUFFER_FLAG_KEY_FRAME
          } else 0
          info.presentationTimeUs = outTs
          muxer.writeSampleData(videoMuxTrack, buffer, info)
          lastVideoTsUs = outTs
        } else if (trackIndex == audioTrackIdx) {
          if (lastAudioTsUs >= 0 && outTs <= lastAudioTsUs) {
            extractor.advance()
            continue
          }
          info.offset = 0
          info.size = sampleSize
          info.flags = 0
          info.presentationTimeUs = outTs
          muxer.writeSampleData(audioMuxTrack, buffer, info)
          lastAudioTsUs = outTs
        }
        
        extractor.advance()
      }

      if (lastVideoTsUs < 0) {
        return TrimResult(0, "No video samples found in range ${startMs}ms-${endMs}ms")
      }

      // Add roughly one frame duration so reported duration includes the last
      // frame's display interval (MediaMuxer's moov duration is authoritative
      // for players; this value is only reported back to JS for display).
      val frameDurationUs = if (videoFormat.containsKey(MediaFormat.KEY_FRAME_RATE)) {
        val rate = videoFormat.getInteger(MediaFormat.KEY_FRAME_RATE)
        if (rate > 0) 1_000_000L / rate else 33_000L
      } else 33_000L

      return TrimResult(lastVideoTsUs + frameDurationUs)
    } catch (e: Exception) {
      Log.e("VideoTrimmer", "Remux failed", e)
      val msg = e.message ?: e.toString()
      return TrimResult(0, "Remux failed: $msg")
    } finally {
      try { muxer?.stop() } catch (_: Exception) {}
      try { muxer?.release() } catch (_: Exception) {}
      try { extractor.release() } catch (_: Exception) {}
    }
  }

  private fun isMuxableVideo(mime: String, fmt: MediaFormat): Boolean {
    // Codecs MediaMuxer can carry inside an MP4 container.
    val supported = mime.equals("video/avc", true) ||       // H.264
      mime.equals("video/hevc", true) ||                    // H.265/HEVC
      mime.startsWith("video/mp4v", true) ||                // MPEG-4 Part 2
      mime.equals("video/av01", true) ||                    // AV1
      mime.equals("video/x-vnd.on2.vp9", true) ||           // VP9 (rare)
      mime.equals("video/x-vnd.on2.vp8", true)              // VP8 (rare)
    return supported &&
      fmt.containsKey(MediaFormat.KEY_WIDTH) &&
      fmt.containsKey(MediaFormat.KEY_HEIGHT)
  }

  private fun isMuxableAudio(mime: String): Boolean {
    // Only codecs natively supported by MediaMuxer for MP4 containers.
    // AC3, E-AC3, and MP3 often trigger IllegalArgumentException on addTrack.
    return mime.equals("audio/mp4a-latm", true) ||  // AAC
      mime.equals("audio/opus", true) ||             // Opus
      mime.equals("audio/amr-wb", true) ||
      mime.equals("audio/3gpp", true)
  }

  private fun setExtractorDataSource(
    extractor: MediaExtractor,
    sourceUrl: String,
    headers: ReadableMap?
  ) {
    val uri = if (sourceUrl.startsWith("http://") ||
      sourceUrl.startsWith("https://") ||
      sourceUrl.startsWith("content://")
    ) {
      Uri.parse(sourceUrl)
    } else {
      Uri.fromFile(File(cleanPath(sourceUrl)))
    }

    val isHttp = uri.scheme == "http" || uri.scheme == "https"
    val httpHeaders = HashMap<String, String>()
    if (headers != null && isHttp) {
      val iter = headers.keySetIterator()
      while (iter.hasNextKey()) {
        val key = iter.nextKey()
        val value = headers.getString(key)
        if (value != null) httpHeaders[key] = value
      }
    }

    if (httpHeaders.isEmpty()) {
      extractor.setDataSource(reactContext, uri, null)
    } else {
      extractor.setDataSource(reactContext, uri, httpHeaders)
    }
  }
}
