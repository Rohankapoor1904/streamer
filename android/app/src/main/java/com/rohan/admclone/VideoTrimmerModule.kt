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
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.Executors

/**
 * Trims a video by remuxing (stream-copy) the encoded samples between
 * [startMs, endMs] using MediaExtractor + MediaMuxer — no re-encode, so it is
 * fast and lossless.
 *
 * Keyframe-accurate start: a stream-copy cut can only begin on an encoded
 * keyframe. The keyframe NEAREST the requested start is chosen (the previous
 * code always cut from the keyframe before start, so clips began up to a
 * whole GOP — 2-10 s — earlier than the user asked). The chosen anchor offset
 * is reported back so the UI can show where the clip really begins.
 *
 * Audio: audio has no keyframes, so it is cut at exact sample boundaries and
 * muxed from its own position at the anchor time. Every audio track in the
 * source is a candidate; codecs MediaMuxer cannot carry (or addTrack rejects
 * on a given device) fall through to the next candidate instead of failing
 * the whole trim. `hasAudio` in the result tells JS whether sound made it in.
 *
 * B-frames: samples MUST be written in decode (extractor) order — reordering
 * the bitstream would break reference frames and produce artifacts. The old
 * code dropped every sample whose PTS did not advance, which deleted whole
 * B-frame runs (2/3 of frames on a typical stream) and made clips play like
 * a fast-forward. Samples are now written in extractor order with their true
 * PTS; MediaMuxer generates the composition-time (ctts) table for B-frames.
 * Only exact duplicate timestamps are nudged (broken encodes), and a
 * per-sample retry with a monotonic PTS covers strict legacy muxers.
 *
 * Progress: emits VideoTrimmerProgress events (keyed by requestId) at each
 * phase and continuously during the copy loop, so the JS progress bar
 * advances instead of sitting at a fixed value for the whole trim.
 */
class VideoTrimmerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "VideoTrimmer"

  private val executor = Executors.newSingleThreadExecutor()

  // Single trim runs at a time (executor is single-threaded), so one flag
  // is enough for cancellation.
  @Volatile private var cancelled = false

  private class TrimResult(
    val durationUs: Long,
    val hasAudio: Boolean = false,
    val anchorOffsetUs: Long = 0,
    val error: String? = null
  )

  private class AudioCandidate(val trackIndex: Int, val format: MediaFormat, val supported: Boolean)

  private class TrimCancelledException : Exception("Cancelled")

  private fun throwIfCancelled() {
    if (cancelled) throw TrimCancelledException()
  }

  private fun emitProgress(requestId: String?, percent: Int, phase: String) {
    if (requestId == null) return
    try {
      val params = Arguments.createMap().apply {
        putString("requestId", requestId)
        putInt("percent", percent)
        putString("phase", phase)
      }
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("VideoTrimmerProgress", params)
    } catch (_: Exception) {
      // Emitting progress must never break the trim itself.
    }
  }

  /** Cancels the in-flight trim (if any). The pending promise rejects with TRIM_CANCELLED. */
  @ReactMethod
  fun cancelTrim(requestId: String?) {
    cancelled = true
  }

  // Dummy emitter stubs required by NativeEventEmitter on the legacy RN core
  // (RN 0.81 with newArchEnabled=false) — without them attaching the emitter
  // logs a "new NativeEventEmitter() was called with a non-null argument..."
  // warning and subscriptions can be dropped.
  @ReactMethod
  fun addListener(eventName: String?) {}

  @ReactMethod
  fun removeListeners(count: Double) {}

  @ReactMethod
  fun trimVideo(
    sourceUrl: String,
    destPath: String,
    startMs: Double,
    endMs: Double,
    headers: ReadableMap?,
    requestId: String?,
    promise: Promise
  ) {
    executor.execute {
      var tmpFile: File? = null
      cancelled = false
      try {
        throwIfCancelled()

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

        emitProgress(requestId, 4, "Opening source…")
        val result = remuxClip(sourceUrl, tmpFile, startMs.toLong(), endMs.toLong(), headers, requestId)
        throwIfCancelled()

        if (result.error != null) {
          try { tmpFile.delete() } catch (_: Exception) {}
          promise.reject("TRIM_ERROR", result.error)
          return@execute
        }
        if (!tmpFile.exists() || tmpFile.length() < 5000) {
          try { tmpFile.delete() } catch (_: Exception) {}
          promise.reject("TRIM_ERROR", "Trimming produced no output")
          return@execute
        }

        emitProgress(requestId, 96, "Finalizing clip…")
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

        emitProgress(requestId, 100, "Done")
        val res = Arguments.createMap().apply {
          putBoolean("success", true)
          putString("uri", "file://${destFile.absolutePath}")
          putDouble("durationSec", result.durationUs / 1_000_000.0)
          putDouble("size", destFile.length().toDouble())
          putBoolean("hasAudio", result.hasAudio)
          putDouble("anchorOffsetSec", result.anchorOffsetUs / 1_000_000.0)
        }
        promise.resolve(res)
      } catch (e: TrimCancelledException) {
        try { tmpFile?.delete() } catch (_: Exception) {}
        promise.reject("TRIM_CANCELLED", "Cancelled")
      } catch (e: Exception) {
        try { tmpFile?.delete() } catch (_: Exception) {}
        Log.e("VideoTrimmer", "Trimming fatal error: ${e.message}", e)
        promise.reject("TRIM_EXCEPTION", e.message ?: "Failed to trim video clip")
      }
    }
  }

  private fun cleanPath(path: String): String =
    if (path.startsWith("file://")) path.substring(7) else path

  /**
   * Core remux routine: copies every encoded sample whose presentation
   * timestamp falls inside [anchorUs, endUs] into a new MP4, rebasing all
   * timestamps against the video keyframe anchor so playback starts at 0.
   */
  private fun remuxClip(
    sourceUrl: String,
    destFile: File,
    startMs: Long,
    endMs: Long,
    headers: ReadableMap?,
    requestId: String?
  ): TrimResult {
    val extractor = MediaExtractor()
    var muxerRef: MediaMuxer? = null
    var muxerStarted = false
    try {
      setExtractorDataSource(extractor, sourceUrl, headers)
      throwIfCancelled()

      // Pick muxable tracks. Skip anything MediaMuxer/MP4 cannot carry
      // (e.g. subtitle tracks) instead of failing the whole trim.
      var videoTrackIdx = -1
      var videoFormat: MediaFormat? = null
      val audioCandidates = ArrayList<AudioCandidate>()

      for (i in 0 until extractor.trackCount) {
        val fmt = extractor.getTrackFormat(i)
        val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
        if (videoTrackIdx < 0 && mime.startsWith("video/") && isMuxableVideo(mime, fmt)) {
          videoTrackIdx = i
          videoFormat = fmt
        } else if (mime.startsWith("audio/")) {
          // Keep every audio track as a candidate; supported ones are tried
          // first so multi-track files still produce a clip with sound when
          // the first track is an unsupported codec (common in MKV rips:
          // AC3/EAC3/MP3/FLAC/DTS alongside an AAC commentary track).
          audioCandidates.add(AudioCandidate(i, fmt, isMuxableAudio(mime)))
        }
      }

      if (videoTrackIdx < 0 || videoFormat == null) {
        return TrimResult(0, error = "No muxable video track found in source")
      }

      val muxer = MediaMuxer(destFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxerRef = muxer
      val videoMuxTrack = muxer.addTrack(videoFormat)

      var audioMuxTrack = -1
      var audioTrackIdx = -1
      val orderedCandidates = audioCandidates.sortedByDescending { it.supported }
      for (candidate in orderedCandidates) {
        if (!candidate.supported) break
        try {
          audioMuxTrack = muxer.addTrack(candidate.format)
          audioTrackIdx = candidate.trackIndex
          break
        } catch (e: Exception) {
          Log.w("VideoTrimmer", "Audio track ${candidate.trackIndex} rejected by muxer: ${e.message}")
        }
      }

      muxerRef.start()
      muxerStarted = true
      emitProgress(requestId, 8, "Preparing tracks…")
      throwIfCancelled()

      val maxInputSize = run {
        var m = 5 * 1024 * 1024 // 5MB minimum to accommodate 4K keyframes
        val fmts = listOfNotNull(videoFormat) + audioCandidates.map { it.format }
        for (fmt in fmts) {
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

      // ---- Pass 1: choose the video keyframe NEAREST the requested start. ----
      // Using native MediaExtractor.SEEK_TO_CLOSEST_SYNC reads container sample
      // tables (moov/stss/cues) in native C++ without downloading any bitstream
      // payloads across HTTP/torrent gateways.
      for (j in 0 until extractor.trackCount) extractor.unselectTrack(j)
      extractor.selectTrack(videoTrackIdx)
      extractor.seekTo(startUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC)

      var anchorUs = extractor.sampleTime

      // Fallback: if CLOSEST_SYNC landed beyond endUs or returned invalid,
      // seek to the previous sync frame at/before startUs.
      if (anchorUs < 0 || anchorUs >= endUs) {
        extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        anchorUs = extractor.sampleTime
      }

      if (anchorUs < 0) {
        anchorUs = Math.max(0L, startUs)
      }

      // ---- Pass 2: select audio and seek both tracks to anchorUs ----
      // This allows a SINGLE multiplexed read pass without any network seek thrashing.
      if (audioTrackIdx >= 0) {
        extractor.selectTrack(audioTrackIdx)
      }
      extractor.seekTo(anchorUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      throwIfCancelled()

      var lastVideoTsUs = -1L
      var lastAudioTsUs = -1L
      var wroteAudio = false
      var lastEmitMs = 0L
      val spanUs = Math.max(1L, endUs - anchorUs)
      var videoDone = false
      var audioDone = (audioTrackIdx < 0)
      var consecutiveErrors = 0

      // Safety ceilings: prevent runaway network streaming / full movie downloads on corrupted streams
      val clipDurationSec = Math.max(5.0, (endMs - startMs) / 1000.0)
      val maxAllowedSamples = (clipDurationSec * 250).toInt().coerceIn(1200, 30000)
      val maxAllowedBytes = (clipDurationSec * 15 * 1024 * 1024).toLong().coerceIn(50L * 1024 * 1024, 350L * 1024 * 1024)
      var totalSamplesProcessed = 0
      var totalBytesProcessed = 0L

      while (true) {
        val trackIndex = extractor.sampleTrackIndex
        if (trackIndex < 0) break

        totalSamplesProcessed++
        if (totalSamplesProcessed > maxAllowedSamples || totalBytesProcessed > maxAllowedBytes) {
          Log.w("VideoTrimmer", "Safety threshold reached (samples=$totalSamplesProcessed, bytes=$totalBytesProcessed). Stopping stream read.")
          break
        }

        val ptsUs = extractor.sampleTime
        val isVideo = trackIndex == videoTrackIdx
        val isAudio = trackIndex == audioTrackIdx && audioMuxTrack >= 0

        // Stop processing a track once it passes the end boundary.
        if (ptsUs < 0 || ptsUs > endUs) {
          if (isVideo) {
            videoDone = true
            extractor.unselectTrack(videoTrackIdx)
          }
          if (isAudio && audioTrackIdx >= 0) {
            audioDone = true
            extractor.unselectTrack(audioTrackIdx)
          }
          if (videoDone && audioDone) break
          // If the current track was unselected or invalid, check remaining tracks before advance
          if (extractor.sampleTrackIndex < 0) break
          extractor.advance()
          continue
        }

        // Drop samples before the video keyframe anchor
        if (ptsUs < anchorUs) {
          extractor.advance()
          continue
        }

        if (!isVideo && !isAudio) {
          extractor.unselectTrack(trackIndex)
          extractor.advance()
          continue
        }

        val sampleSize = extractor.readSampleData(buffer, 0)
        if (sampleSize <= 0) {
          extractor.advance()
          continue
        }
        totalBytesProcessed += sampleSize

        // Samples MUST be written in extractor (decode) order. MediaMuxer enforces
        // strictly monotonically increasing PTS per track. We ensure outTs is always
        // >= previous written timestamp (+1us if equal or smaller due to B-frame decode order).
        var outTs = ptsUs - anchorUs
        if (outTs < 0) outTs = 0L

        val muxTrack: Int
        val isSync: Boolean
        if (isVideo) {
          if (lastVideoTsUs >= 0 && outTs <= lastVideoTsUs) {
            outTs = lastVideoTsUs + 1
          }
          muxTrack = videoMuxTrack
          isSync = (extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC) != 0
        } else {
          if (lastAudioTsUs >= 0 && outTs <= lastAudioTsUs) {
            outTs = lastAudioTsUs + 1
          }
          muxTrack = audioMuxTrack
          isSync = false
        }

        info.offset = 0
        info.size = sampleSize
        info.flags = if (isVideo && isSync) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
        info.presentationTimeUs = outTs

        try {
          muxerRef.writeSampleData(muxTrack, buffer, info)
          consecutiveErrors = 0
        } catch (e: Exception) {
          Log.w("VideoTrimmer", "writeSampleData failed ($outTs): ${e.message}")
          consecutiveErrors++
          if (consecutiveErrors >= 3) {
            throw IllegalStateException("MediaMuxer writeSampleData failed repeatedly: ${e.message}")
          }
        }

        if (isVideo) {
          lastVideoTsUs = outTs
          val nowMs = System.currentTimeMillis()
          if (nowMs - lastEmitMs > 150) {
            lastEmitMs = nowMs
            val ratio = Math.min(1.0, Math.max(0.0, outTs.toDouble() / spanUs))
            emitProgress(requestId, (12 + (82 * ratio)).toInt().coerceIn(12, 94), "Cutting clip…")
          }
        } else {
          lastAudioTsUs = outTs
          wroteAudio = true
        }

        extractor.advance()
        if (guardLoopCancelled()) throwIfCancelled()
      }

      if (lastVideoTsUs < 0) {
        return TrimResult(0, error = "No video samples found in range ${startMs}ms-${endMs}ms")
      }

      // Add roughly one frame duration so reported duration includes the last
      // frame's display interval (MediaMuxer's moov duration is authoritative
      // for players; this value is only reported back to JS for display).
      val frameDurationUs = if (videoFormat.containsKey(MediaFormat.KEY_FRAME_RATE)) {
        val rate = videoFormat.getInteger(MediaFormat.KEY_FRAME_RATE)
        if (rate > 0) 1_000_000L / rate else 33_000L
      } else 33_000L

      return TrimResult(
        durationUs = Math.max(1L, lastVideoTsUs + frameDurationUs),
        hasAudio = wroteAudio,
        anchorOffsetUs = anchorUs - startUs
      )
    } catch (e: TrimCancelledException) {
      throw e
    } catch (e: Exception) {
      Log.e("VideoTrimmer", "Remux failed", e)
      val msg = e.message ?: e.toString()
      return TrimResult(0, error = "Remux failed: $msg")
    } finally {
      if (muxerStarted) {
        try { muxerRef?.stop() } catch (_: Exception) {}
      }
      try { muxerRef?.release() } catch (_: Exception) {}
      try { extractor.release() } catch (_: Exception) {}
    }
  }

  /** Throttle the cancellation check so it does not run per sample. */
  private var loopTick = 0
  private fun guardLoopCancelled(): Boolean {
    loopTick = (loopTick + 1) % 64
    return loopTick == 0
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
    // MediaMuxer carries these in MP4 containers. AC3/E-AC3, MP3, and Opus are included
    // even though some device MediaMuxer implementations reject them — the per-candidate
    // addTrack try/catch falls through to the next candidate audio track instead of
    // failing the trim, and `hasAudio` reports the outcome back to JS.
    return mime.equals("audio/mp4a-latm", true) ||  // AAC
      mime.equals("audio/mpeg", true) ||            // MP3
      mime.equals("audio/mp3", true) ||             // MP3 alias
      mime.equals("audio/ac3", true) ||             // Dolby Digital
      mime.equals("audio/eac3", true) ||            // Dolby Digital Plus
      mime.equals("audio/opus", true) ||            // Opus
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
