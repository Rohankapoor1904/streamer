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
 * Trims a video by remuxing (stream-copy for video, copy/transcode for audio)
 * the encoded samples between [startMs, endMs].
 *
 * Keyframe Alignment: Seeks to the nearest keyframe at/before startMs so the video
 * starts cleanly on an IDR frame. Frame PTS are rebased against the keyframe anchor
 * and stepped by natural frame intervals so playback duration and speed are 100% accurate.
 *
 * Audio Support: Muxes AAC directly; non-AAC audio (AC3, E-AC3, Opus, MP3, etc.)
 * is automatically transcoded to AAC-LC so the resulting MP4 has full sound across all players.
 */
class VideoTrimmerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "VideoTrimmer"

  private val executor = Executors.newSingleThreadExecutor()

  @Volatile private var cancelled = false

  private class TrimResult(
    val durationUs: Long,
    val hasAudio: Boolean = false,
    val anchorOffsetUs: Long = 0,
    val error: String? = null
  )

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
    } catch (_: Exception) {}
  }

  @ReactMethod
  fun cancelTrim(requestId: String?) {
    cancelled = true
  }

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

        Log.i("VideoTrimmer", "trimVideo starting: sourceUrl=$sourceUrl, startMs=$startMs, endMs=$endMs, destPath=$destPath")
        emitProgress(requestId, 4, "Opening source…")
        val result = remuxClip(sourceUrl, tmpFile, startMs.toLong(), endMs.toLong(), headers, requestId)
        throwIfCancelled()

        Log.i("VideoTrimmer", "remuxClip finished: durationUs=${result.durationUs}, hasAudio=${result.hasAudio}, anchorOffsetUs=${result.anchorOffsetUs}, error=${result.error}")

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
        Log.i("VideoTrimmer", "trimVideo resolved: size=${destFile.length()}, durationSec=${result.durationUs / 1_000_000.0}")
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
   * Random-access HTTP DataSource with a 2MB read-ahead sliding memory cache.
   * This enables Android's native MatroskaExtractor and MP4Extractor to load Cues/moov
   * atoms located anywhere in remote files (even at the end of 15GB files) using standard
   * HTTP 206 Partial Content range requests, allowing instantaneous seeking over HTTP.
   */
  private class HttpMediaDataSource(
    private val sourceUrl: String,
    private val headers: ReadableMap?
  ) : android.media.MediaDataSource() {
    private var contentLength: Long = -1L
    private var cachePos: Long = -1L
    private var cacheData: ByteArray? = null

    init {
      try {
        val url = java.net.URL(sourceUrl)
        val conn = url.openConnection() as java.net.HttpURLConnection
        conn.requestMethod = "GET"
        conn.connectTimeout = 12000
        conn.readTimeout = 12000
        applyHeaders(conn)
        conn.setRequestProperty("Range", "bytes=0-0")
        conn.connect()
        val cr = conn.getHeaderField("Content-Range")
        if (cr != null && cr.contains("/")) {
          contentLength = cr.substringAfter("/").trim().toLongOrNull() ?: -1L
        }
        if (contentLength <= 0) {
          val len = conn.contentLengthLong
          if (len > 0) contentLength = len
        }
        conn.disconnect()
      } catch (e: Exception) {
        Log.w("VideoTrimmer", "HttpMediaDataSource probe failed: ${e.message}")
      }
      Log.i("VideoTrimmer", "HttpMediaDataSource initialized. Total length: $contentLength bytes")
    }

    private fun applyHeaders(conn: java.net.HttpURLConnection) {
      if (headers != null) {
        val iter = headers.keySetIterator()
        while (iter.hasNextKey()) {
          val key = iter.nextKey()
          val value = headers.getString(key)
          if (value != null) conn.setRequestProperty(key, value)
        }
      }
    }

    override fun getSize(): Long = contentLength

    @Synchronized
    override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
      if (size <= 0) return 0
      if (position >= contentLength && contentLength > 0) return -1

      // 1. Hit memory cache if within current window
      val currentCache = cacheData
      if (currentCache != null && position >= cachePos && position < cachePos + currentCache.size) {
        val available = (cachePos + currentCache.size - position).toInt()
        val toCopy = Math.min(size, available)
        val cacheOffset = (position - cachePos).toInt()
        System.arraycopy(currentCache, cacheOffset, buffer, offset, toCopy)
        return toCopy
      }

      // 2. Fetch a 2MB window from remote HTTP server
      val fetchSize = Math.max(size.toLong(), 2L * 1024 * 1024)
      val endPos = if (contentLength > 0) Math.min(position + fetchSize - 1, contentLength - 1) else (position + fetchSize - 1)

      return try {
        val url = java.net.URL(sourceUrl)
        val conn = url.openConnection() as java.net.HttpURLConnection
        conn.requestMethod = "GET"
        conn.connectTimeout = 12000
        conn.readTimeout = 15000
        applyHeaders(conn)
        conn.setRequestProperty("Range", "bytes=$position-$endPos")
        conn.connect()

        val respCode = conn.responseCode
        if (respCode != java.net.HttpURLConnection.HTTP_PARTIAL && respCode != java.net.HttpURLConnection.HTTP_OK) {
          conn.disconnect()
          return -1
        }

        val inStream = conn.inputStream
        val bytes = inStream.readBytes()
        inStream.close()
        conn.disconnect()

        if (bytes.isEmpty()) return -1

        cachePos = position
        cacheData = bytes

        val toCopy = Math.min(size, bytes.size)
        System.arraycopy(bytes, 0, buffer, offset, toCopy)
        toCopy
      } catch (e: Exception) {
        Log.e("VideoTrimmer", "HttpMediaDataSource readAt error ($position, size=$size): ${e.message}")
        -1
      }
    }

    override fun close() {
      cacheData = null
    }
  }

  private fun remuxClip(
    sourceUrl: String,
    destFile: File,
    startMs: Long,
    endMs: Long,
    headers: ReadableMap?,
    requestId: String?
  ): TrimResult {
    val extractor = MediaExtractor()
    var httpDataSource: HttpMediaDataSource? = null
    var muxer: MediaMuxer? = null
    var muxerStarted = false
    var audioTranscoder: AudioTranscoder? = null

    try {
      Log.i("VideoTrimmer", "Setting dataSource: $sourceUrl")
      if (sourceUrl.startsWith("http://") || sourceUrl.startsWith("https://")) {
        httpDataSource = HttpMediaDataSource(sourceUrl, headers)
        extractor.setDataSource(httpDataSource)
      } else {
        setExtractorDataSource(extractor, sourceUrl, headers)
      }
      throwIfCancelled()

      var videoTrackIdx = -1
      var videoFormat: MediaFormat? = null
      var audioTrackIdx = -1
      var audioFormat: MediaFormat? = null

      Log.i("VideoTrimmer", "Extractor trackCount=${extractor.trackCount}")
      for (i in 0 until extractor.trackCount) {
        val fmt = extractor.getTrackFormat(i)
        val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
        Log.i("VideoTrimmer", "Track $i: mime=$mime, format=$fmt")
        if (videoTrackIdx < 0 && mime.startsWith("video/") && isMuxableVideo(mime, fmt)) {
          videoTrackIdx = i
          videoFormat = fmt
        } else if (audioTrackIdx < 0 && mime.startsWith("audio/")) {
          audioTrackIdx = i
          audioFormat = fmt
        }
      }

      if (videoTrackIdx < 0 || videoFormat == null) {
        return TrimResult(0, error = "No supported video track found in stream")
      }

      val fps = if (videoFormat.containsKey(MediaFormat.KEY_FRAME_RATE)) {
        val r = videoFormat.getInteger(MediaFormat.KEY_FRAME_RATE)
        if (r in 1..120) r else 24
      } else 24
      val defaultFrameDurationUs = 1_000_000L / fps

      val startUs = startMs * 1000L
      val endUs = endMs * 1000L
      val requestedSpanUs = Math.max(1_000_000L, endUs - startUs)

      // Unselect all, then select video to seek cleanly to keyframe
      for (j in 0 until extractor.trackCount) extractor.unselectTrack(j)
      extractor.selectTrack(videoTrackIdx)
      Log.i("VideoTrimmer", "Executing seekTo(startUs=$startUs, SEEK_TO_PREVIOUS_SYNC)...")
      extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

      var anchorUs = extractor.sampleTime
      Log.i("VideoTrimmer", "sampleTime after seekTo: $anchorUs (target was $startUs)")

      val maxInputSize = run {
        var m = 4 * 1024 * 1024
        for (fmt in listOfNotNull(videoFormat, audioFormat)) {
          if (fmt.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
            val sz = fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
            if (sz > m) m = sz
          }
        }
        m
      }
      val initialBuffer = ByteBuffer.allocate(maxInputSize)

      // If HEVC has empty csd-0, extract VPS, SPS, PPS from the keyframe at seek position
      val videoMime = videoFormat.getString(MediaFormat.KEY_MIME) ?: ""
      val hasValidCsd0 = videoFormat.containsKey("csd-0") && (videoFormat.getByteBuffer("csd-0")?.capacity() ?: 0) > 0
      var firstSamplePending = false
      var firstSampleSize = 0
      var firstSampleFlags = 0
      var firstSampleTimeUs = 0L

      if (videoMime.equals("video/hevc", true) && !hasValidCsd0) {
        val readSz = extractor.readSampleData(initialBuffer, 0)
        if (readSz > 0) {
          firstSamplePending = true
          firstSampleSize = readSz
          firstSampleFlags = extractor.sampleFlags
          firstSampleTimeUs = extractor.sampleTime
          val extracted = extractHevcCsd0(initialBuffer, readSz)
          if (extracted != null) {
            videoFormat.setByteBuffer("csd-0", ByteBuffer.wrap(extracted))
            Log.i("VideoTrimmer", "Injected extracted HEVC csd-0 parameter sets (${extracted.size} bytes)")
          }
        }
      }

      muxer = MediaMuxer(destFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      val videoMuxTrack = muxer.addTrack(videoFormat)
      var audioMuxTrack = -1
      var isDirectAudio = false

      if (audioTrackIdx >= 0 && audioFormat != null) {
        val audioMime = audioFormat.getString(MediaFormat.KEY_MIME) ?: ""
        if (audioMime.equals("audio/mp4a-latm", true) || audioMime.equals("audio/amr-wb", true)) {
          try {
            audioMuxTrack = muxer.addTrack(audioFormat)
            isDirectAudio = true
            Log.i("VideoTrimmer", "Direct audio mux track added: $audioMuxTrack")
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "Direct audio mux rejected: ${e.message}")
          }
        }

        // If direct mux is not supported (e.g. AC3/EAC3/Opus/MP3), transcode to AAC
        if (audioMuxTrack < 0) {
          try {
            Log.i("VideoTrimmer", "Attempting AudioTranscoder for $audioMime...")
            audioTranscoder = AudioTranscoder(audioFormat, muxer)
            audioMuxTrack = audioTranscoder.muxTrackIndex
            Log.i("VideoTrimmer", "AudioTranscoder initialized successfully, muxTrack=$audioMuxTrack")
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "AudioTranscoder init skipped: ${e.message}")
            audioTranscoder = null
          }
        }
      }

      muxer.start()
      muxerStarted = true
      emitProgress(requestId, 8, "Preparing tracks…")
      throwIfCancelled()

      if (anchorUs < 0 || anchorUs > startUs) {
        anchorUs = Math.max(0L, startUs)
        Log.i("VideoTrimmer", "Adjusted anchorUs to $anchorUs")
      }

      if (audioTrackIdx >= 0 && audioMuxTrack >= 0) {
        extractor.selectTrack(audioTrackIdx)
      }

      val buffer = ByteBuffer.allocate(maxInputSize)
      val info = MediaCodec.BufferInfo()

      var lastVideoTsUs = -1L
      var lastAudioTsUs = -1L
      var wroteAudio = false
      var wroteFirstVideoKeyFrame = false
      var lastEmitMs = 0L
      var videoDone = false
      var audioDone = (audioTrackIdx < 0 || audioMuxTrack < 0)
      var consecutiveErrors = 0

      // Hard safety ceilings based on requested clip duration
      val clipDurationSec = requestedSpanUs / 1_000_000.0
      val maxAllowedSamples = (clipDurationSec * 180).toInt().coerceIn(1200, 25000)
      val maxAllowedBytes = (clipDurationSec * 10 * 1024 * 1024).toLong().coerceIn(30L * 1024 * 1024, 200L * 1024 * 1024)

      var totalSamplesProcessed = 0
      var totalBytesProcessed = 0L

      // If the first keyframe sample was read during HEVC csd-0 extraction, write it as sample 0
      if (firstSamplePending && firstSampleSize > 0) {
        info.offset = 0
        info.size = firstSampleSize
        info.flags = firstSampleFlags
        info.presentationTimeUs = 0L
        try {
          muxer.writeSampleData(videoMuxTrack, initialBuffer, info)
          lastVideoTsUs = 0L
          wroteFirstVideoKeyFrame = true
          totalSamplesProcessed++
          totalBytesProcessed += firstSampleSize
          Log.i("VideoTrimmer", "Wrote initial HEVC keyframe sample ($firstSampleSize bytes)")
        } catch (e: Exception) {
          Log.w("VideoTrimmer", "Error writing initial keyframe: ${e.message}")
        }
        extractor.advance()
      }

      while (true) {
        val trackIndex = extractor.sampleTrackIndex
        if (trackIndex < 0) break

        totalSamplesProcessed++
        if (totalSamplesProcessed > maxAllowedSamples || totalBytesProcessed > maxAllowedBytes) {
          Log.w("VideoTrimmer", "Safety ceiling reached (samples=$totalSamplesProcessed, bytes=$totalBytesProcessed). Ending trim loop.")
          break
        }

        val ptsUs = extractor.sampleTime
        val isVideo = trackIndex == videoTrackIdx
        val isAudio = trackIndex == audioTrackIdx && audioMuxTrack >= 0

        if (totalSamplesProcessed <= 10) {
          Log.i("VideoTrimmer", "Sample #$totalSamplesProcessed: track=$trackIndex (isVideo=$isVideo, isAudio=$isAudio), ptsUs=$ptsUs, flags=${extractor.sampleFlags}")
        }

        // Stop processing when passing requested end timestamp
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
          if (extractor.sampleTrackIndex < 0) break
          extractor.advance()
          continue
        }

        if (ptsUs < anchorUs && isVideo) {
          extractor.advance()
          continue
        }

        if (!isVideo && !isAudio) {
          extractor.unselectTrack(trackIndex)
          extractor.advance()
          continue
        }

        buffer.clear()
        val sampleSize = extractor.readSampleData(buffer, 0)
        if (sampleSize <= 0) {
          extractor.advance()
          continue
        }
        totalBytesProcessed += sampleSize

        if (isVideo) {
          var outTs = ptsUs - anchorUs
          if (outTs < 0) outTs = 0L

          // Step PTS monotonically by at least 1 frame duration when non-monotonic / B-frames occur
          if (lastVideoTsUs >= 0 && outTs <= lastVideoTsUs) {
            outTs = lastVideoTsUs + defaultFrameDurationUs
          }

          var isSync = (extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC) != 0
          if (!wroteFirstVideoKeyFrame) {
            isSync = true
            wroteFirstVideoKeyFrame = true
          }

          info.offset = 0
          info.size = sampleSize
          info.flags = if (isSync) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
          info.presentationTimeUs = outTs

          try {
            muxer.writeSampleData(videoMuxTrack, buffer, info)
            lastVideoTsUs = outTs
            consecutiveErrors = 0
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "Video sample write error at $outTs: ${e.message}")
            consecutiveErrors++
            if (consecutiveErrors >= 3) {
              throw IllegalStateException("MediaMuxer writeSampleData failed repeatedly: ${e.message}")
            }
          }

          val nowMs = System.currentTimeMillis()
          if (nowMs - lastEmitMs > 150) {
            lastEmitMs = nowMs
            val ratio = Math.min(1.0, Math.max(0.0, outTs.toDouble() / requestedSpanUs))
            emitProgress(requestId, (12 + (82 * ratio)).toInt().coerceIn(12, 94), "Cutting clip…")
          }
        } else if (isAudio) {
          var outTs = ptsUs - anchorUs
          if (outTs < 0) outTs = 0L

          if (isDirectAudio) {
            if (lastAudioTsUs >= 0 && outTs <= lastAudioTsUs) {
              outTs = lastAudioTsUs + 21333L // ~21.3ms for AAC 48kHz
            }
            info.offset = 0
            info.size = sampleSize
            info.flags = 0
            info.presentationTimeUs = outTs
            try {
              muxer.writeSampleData(audioMuxTrack, buffer, info)
              lastAudioTsUs = outTs
              wroteAudio = true
            } catch (e: Exception) {
              Log.w("VideoTrimmer", "Audio sample write error at $outTs: ${e.message}")
            }
          } else if (audioTranscoder != null) {
            try {
              audioTranscoder.processInputSample(buffer, sampleSize, outTs)
              wroteAudio = true
            } catch (e: Exception) {
              Log.w("VideoTrimmer", "Audio transcode step error: ${e.message}")
            }
          }
        }

        extractor.advance()
        if (guardLoopCancelled()) throwIfCancelled()
      }

      // Flush remaining transcoded audio buffers if applicable
      if (audioTranscoder != null) {
        try { audioTranscoder.drain(endOfStream = true) } catch (_: Exception) {}
      }

      if (lastVideoTsUs < 0) {
        return TrimResult(0, error = "No video samples found in range ${startMs}ms-${endMs}ms")
      }

      return TrimResult(
        durationUs = Math.max(1_000_000L, lastVideoTsUs + defaultFrameDurationUs),
        hasAudio = wroteAudio,
        anchorOffsetUs = anchorUs - startUs
      )
    } catch (e: TrimCancelledException) {
      throw e
    } catch (e: Exception) {
      Log.e("VideoTrimmer", "Remux failed: ${e.message}", e)
      return TrimResult(0, error = "Remux failed: ${e.message}")
    } finally {
      try { audioTranscoder?.release() } catch (_: Exception) {}
      if (muxerStarted) {
        try { muxer?.stop() } catch (e: Exception) { Log.e("VideoTrimmer", "muxer.stop() error: ${e.message}") }
      }
      try { muxer?.release() } catch (_: Exception) {}
      try { extractor.release() } catch (_: Exception) {}
      try { httpDataSource?.close() } catch (_: Exception) {}
    }
  }

  private var loopTick = 0
  private fun guardLoopCancelled(): Boolean {
    loopTick = (loopTick + 1) % 64
    return loopTick == 0
  }

  private fun isMuxableVideo(mime: String, fmt: MediaFormat): Boolean {
    val supported = mime.equals("video/avc", true) ||
      mime.equals("video/hevc", true) ||
      mime.startsWith("video/mp4v", true) ||
      mime.equals("video/av01", true)
    return supported &&
      fmt.containsKey(MediaFormat.KEY_WIDTH) &&
      fmt.containsKey(MediaFormat.KEY_HEIGHT)
  }

  /**
   * Parses an HEVC sample buffer to extract VPS (32), SPS (33), and PPS (34) NAL units.
   * Converts them to Annex-B format (00 00 00 01 prefix) for MediaFormat "csd-0".
   */
  private fun extractHevcCsd0(buf: ByteBuffer, size: Int): ByteArray? {
    try {
      val pos = buf.position()
      val vps = ArrayList<Byte>()
      val sps = ArrayList<Byte>()
      val pps = ArrayList<Byte>()

      var offset = pos
      val limit = pos + size
      while (offset + 4 < limit) {
        val nalLen = ((buf.get(offset).toInt() and 0xFF) shl 24) or
                     ((buf.get(offset + 1).toInt() and 0xFF) shl 16) or
                     ((buf.get(offset + 2).toInt() and 0xFF) shl 8) or
                     (buf.get(offset + 3).toInt() and 0xFF)
        offset += 4
        if (nalLen <= 0 || offset + nalLen > limit) break

        val nalHeader = buf.get(offset).toInt() and 0xFF
        val nalType = (nalHeader shr 1) and 0x3F

        val nalBytes = ByteArray(nalLen)
        for (k in 0 until nalLen) {
          nalBytes[k] = buf.get(offset + k)
        }

        when (nalType) {
          32 -> {
            vps.clear()
            nalBytes.forEach { vps.add(it) }
          }
          33 -> {
            sps.clear()
            nalBytes.forEach { sps.add(it) }
          }
          34 -> {
            pps.clear()
            nalBytes.forEach { pps.add(it) }
          }
        }
        offset += nalLen
      }

      if (vps.isNotEmpty() && sps.isNotEmpty() && pps.isNotEmpty()) {
        val startCode = byteArrayOf(0, 0, 0, 1)
        val totalSize = 4 + vps.size + 4 + sps.size + 4 + pps.size
        val out = ByteArray(totalSize)
        var outOffset = 0

        System.arraycopy(startCode, 0, out, outOffset, 4); outOffset += 4
        for (i in 0 until vps.size) out[outOffset++] = vps[i]

        System.arraycopy(startCode, 0, out, outOffset, 4); outOffset += 4
        for (i in 0 until sps.size) out[outOffset++] = sps[i]

        System.arraycopy(startCode, 0, out, outOffset, 4); outOffset += 4
        for (i in 0 until pps.size) out[outOffset++] = pps[i]

        Log.i("VideoTrimmer", "Extracted HEVC csd-0 parameter sets: VPS(${vps.size}), SPS(${sps.size}), PPS(${pps.size})")
        return out
      }
    } catch (e: Exception) {
      Log.w("VideoTrimmer", "Failed to extract HEVC csd-0: ${e.message}")
    }
    return null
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

  /**
   * High-speed, lightweight Audio Transcoder: decodes incoming non-AAC audio (EAC3, AC3, Opus, MP3)
   * to PCM and encodes into standard AAC-LC for Android MediaMuxer.
   */
  private class AudioTranscoder(
    srcFormat: MediaFormat,
    private val muxer: MediaMuxer
  ) {
    private var decoder: MediaCodec? = null
    private var encoder: MediaCodec? = null
    var muxTrackIndex: Int = -1
      private set

    private val decBufferInfo = MediaCodec.BufferInfo()
    private val encBufferInfo = MediaCodec.BufferInfo()

    init {
      val inputMime = srcFormat.getString(MediaFormat.KEY_MIME) ?: "audio/mp4a-latm"
      val sampleRate = if (srcFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) srcFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
      val channelCount = if (srcFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) srcFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
      val outChannels = Math.min(channelCount, 2)

      val outputFormat = MediaFormat.createAudioFormat("audio/mp4a-latm", sampleRate, outChannels).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, android.media.MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 128000)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        // Generate and set required AAC AudioSpecificConfig csd-0 header so MediaMuxer accepts track synchronously
        val csd0 = generateAacCsd0(sampleRate, outChannels)
        setByteBuffer("csd-0", ByteBuffer.wrap(csd0))
      }

      decoder = MediaCodec.createDecoderByType(inputMime).apply {
        configure(srcFormat, null, null, 0)
        start()
      }

      encoder = MediaCodec.createEncoderByType("audio/mp4a-latm").apply {
        configure(outputFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        start()
      }

      // Add AAC track to muxer with valid csd-0 header
      muxTrackIndex = muxer.addTrack(outputFormat)
    }

    private fun generateAacCsd0(sampleRate: Int, channelCount: Int): ByteArray {
      val sampleRateIdx = when (sampleRate) {
        96000 -> 0
        88200 -> 1
        64000 -> 2
        48000 -> 3
        44100 -> 4
        32000 -> 5
        24000 -> 6
        22050 -> 7
        16000 -> 8
        12000 -> 9
        11025 -> 10
        8000 -> 11
        7350 -> 12
        else -> 4 // 44100 default
      }
      val profile = 2 // AAC-LC
      val byte0 = ((profile shl 3) or (sampleRateIdx shr 1)).toByte()
      val byte1 = (((sampleRateIdx and 1) shl 7) or (channelCount shl 3)).toByte()
      return byteArrayOf(byte0, byte1)
    }

    fun processInputSample(srcBuffer: ByteBuffer, size: Int, ptsUs: Long) {
      val dec = decoder ?: return
      val inIndex = dec.dequeueInputBuffer(10000)
      if (inIndex >= 0) {
        val inBuf = dec.getInputBuffer(inIndex)
        inBuf?.clear()
        srcBuffer.position(0)
        srcBuffer.limit(size)
        inBuf?.put(srcBuffer)
        dec.queueInputBuffer(inIndex, 0, size, ptsUs, 0)
      }
      drain(endOfStream = false)
    }

    fun drain(endOfStream: Boolean) {
      val dec = decoder ?: return
      val enc = encoder ?: return

      if (endOfStream) {
        val inIndex = dec.dequeueInputBuffer(10000)
        if (inIndex >= 0) {
          dec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        }
      }

      // Drain decoder -> Feed encoder
      while (true) {
        val decOutIndex = dec.dequeueOutputBuffer(decBufferInfo, 0)
        if (decOutIndex < 0) break

        val pcmBuffer = dec.getOutputBuffer(decOutIndex)
        if (pcmBuffer != null && decBufferInfo.size > 0) {
          val encInIndex = enc.dequeueInputBuffer(10000)
          if (encInIndex >= 0) {
            val encInBuf = enc.getInputBuffer(encInIndex)
            encInBuf?.clear()
            pcmBuffer.position(decBufferInfo.offset)
            pcmBuffer.limit(decBufferInfo.offset + decBufferInfo.size)
            encInBuf?.put(pcmBuffer)
            enc.queueInputBuffer(encInIndex, 0, decBufferInfo.size, decBufferInfo.presentationTimeUs, 0)
          }
        }
        dec.releaseOutputBuffer(decOutIndex, false)
        if ((decBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break
      }

      // Drain encoder -> Write to MediaMuxer
      while (true) {
        val encOutIndex = enc.dequeueOutputBuffer(encBufferInfo, 0)
        if (encOutIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          continue
        }
        if (encOutIndex < 0) break

        val encBuf = enc.getOutputBuffer(encOutIndex)
        if (encBuf != null && encBufferInfo.size > 0 && muxTrackIndex >= 0) {
          encBuf.position(encBufferInfo.offset)
          encBuf.limit(encBufferInfo.offset + encBufferInfo.size)
          muxer.writeSampleData(muxTrackIndex, encBuf, encBufferInfo)
        }
        enc.releaseOutputBuffer(encOutIndex, false)
        if ((encBufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break
      }
    }

    fun release() {
      try { decoder?.stop() } catch (_: Exception) {}
      try { decoder?.release() } catch (_: Exception) {}
      try { encoder?.stop() } catch (_: Exception) {}
      try { encoder?.release() } catch (_: Exception) {}
      decoder = null
      encoder = null
    }
  }
}

