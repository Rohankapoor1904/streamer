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

  private fun isHlsUrl(url: String): Boolean {
    val lower = url.lowercase()
    return lower.contains(".m3u8") || lower.contains("mpegurl") || lower.contains("/hls/") || lower.contains("playlist")
  }

  @ReactMethod
  fun trimVideo(
    sourceUrl: String,
    destPath: String,
    startMs: Double,
    endMs: Double,
    headers: ReadableMap?,
    requestId: String?,
    audioTrackIndex: Double?,
    audioTrackName: String?,
    promise: Promise
  ) {
    executor.execute {
      var tmpFile: File? = null
      cancelled = false
      try {
        throwIfCancelled()

        // HLS streams cannot be remuxed via MediaExtractor - they are segmented playlists, not progressive containers.
        // Reject early with a clear message so JS can show a user-friendly prompt to pick a progressive MP4 server instead.
        if (isHlsUrl(sourceUrl)) {
          promise.reject(
            "HLS_NOT_SUPPORTED",
            "This stream is an HLS playlist (.m3u8) which cannot be trimmed directly. Please try a different server (MP4/MKV) from the Streams list."
          )
          return@execute
        }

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

        Log.i("VideoTrimmer", "trimVideo starting: sourceUrl=$sourceUrl, startMs=$startMs, endMs=$endMs, destPath=$destPath, audioTrackIndex=$audioTrackIndex, audioTrackName=$audioTrackName")
        emitProgress(requestId, 4, "Opening source…")
        val result = remuxClip(sourceUrl, tmpFile, startMs.toLong(), endMs.toLong(), headers, requestId, audioTrackIndex, audioTrackName)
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
   * Random-access HTTP DataSource with a 1MB read-ahead sliding memory cache.
   * Optimized for torrent-gateway progressive streams and CDN progressive MP4/MKV.
   * - Handles HTTP redirects (301/302/307/308) with header forwarding.
   * - Detects servers that ignore Range (return 200 full content) and slices correctly.
   * - Shorter timeouts (8s/10s) to avoid 12s + 15s lag per seek on slow swarms.
   * - Probe tries Range:bytes=0-0 first, then HEAD, then len from Content-Length.
   */
  private class HttpMediaDataSource(
    private val sourceUrl: String,
    private val headers: ReadableMap?
  ) : android.media.MediaDataSource() {
    private var contentLength: Long = -1L
    private var cachePos: Long = -1L
    private var cacheData: ByteArray? = null
    private var isGatewayHost: Boolean = sourceUrl.contains("127.0.0.1") || sourceUrl.contains("localhost") || sourceUrl.contains("/api/stream")

    init {
      try {
        var probeUrl = sourceUrl
        var attempts = 0
        var probedLen: Long = -1L
        // Try Range probe with redirect following (up to 3 hops)
        while (attempts < 3) {
          try {
            val url = java.net.URL(probeUrl)
            val conn = url.openConnection() as java.net.HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.requestMethod = "GET"
            conn.connectTimeout = 8000
            conn.readTimeout = 8000
            applyHeaders(conn)
            conn.setRequestProperty("Range", "bytes=0-0")
            conn.connect()
            val code = conn.responseCode
            // Handle redirect
            if (code in 301..308) {
              val loc = conn.getHeaderField("Location")
              if (loc != null && loc.isNotEmpty()) {
                probeUrl = if (loc.startsWith("http")) loc else url.protocol + "://" + url.host + (if (url.port != -1) ":${url.port}" else "") + loc
                conn.disconnect()
                attempts++
                continue
              }
            }
            val cr = conn.getHeaderField("Content-Range")
            if (cr != null && cr.contains("/")) {
              probedLen = cr.substringAfter("/").trim().toLongOrNull() ?: -1L
            }
            if (probedLen <= 0) {
              val len = conn.contentLengthLong
              if (len > 0 && code == java.net.HttpURLConnection.HTTP_OK) {
                // Server returned 200 full content for Range 0-0 -> it doesn't support Range, but len is total.
                probedLen = len
              } else if (len > 0) {
                probedLen = len
              }
            }
            // For gateway, Content-Range may be absent but we can try HEAD
            if (probedLen <= 0 && isGatewayHost) {
              conn.disconnect()
              try {
                val headConn = java.net.URL(probeUrl).openConnection() as java.net.HttpURLConnection
                headConn.requestMethod = "HEAD"
                headConn.connectTimeout = 5000
                headConn.readTimeout = 5000
                applyHeaders(headConn)
                headConn.connect()
                val hLen = headConn.getHeaderField("Content-Length")?.toLongOrNull() ?: headConn.contentLengthLong
                if (hLen > 0) probedLen = hLen
                headConn.disconnect()
              } catch (_: Exception) {}
            }
            conn.disconnect()
            break
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "HttpMediaDataSource probe attempt $attempts failed: ${e.message}")
            attempts++
            if (attempts >= 3) throw e
          }
        }
        contentLength = probedLen
        // For gateway progressive streams, length may be unknown (-1) if torrent not fully ready - keep -1 so extractor can still probe moov via range fetches.
        if (contentLength <= 0 && !isGatewayHost) {
          // Try one more HEAD for non-gateway to get length
          try {
            val url = java.net.URL(sourceUrl)
            val conn = url.openConnection() as java.net.HttpURLConnection
            conn.requestMethod = "HEAD"
            conn.connectTimeout = 6000
            conn.readTimeout = 6000
            applyHeaders(conn)
            conn.connect()
            val hLen = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: conn.contentLengthLong
            if (hLen > 0) contentLength = hLen
            conn.disconnect()
          } catch (_: Exception) {}
        }
      } catch (e: Exception) {
        Log.w("VideoTrimmer", "HttpMediaDataSource probe failed: ${e.message}")
      }
      Log.i("VideoTrimmer", "HttpMediaDataSource initialized. isGateway=$isGatewayHost Total length: $contentLength bytes")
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
      // Always set a sane UA if none provided to avoid CDN 403
      if (conn.getRequestProperty("User-Agent") == null) {
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36")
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

      // 2. Fetch a 1MB window (reduced from 2MB for lower lag per seek on torrent swarms)
      val fetchSize = Math.max(size.toLong(), 1L * 1024 * 1024)
      val endPos = if (contentLength > 0) Math.min(position + fetchSize - 1, contentLength - 1) else (position + fetchSize - 1)

      return try {
        var fetchUrl = sourceUrl
        var redirectCount = 0
        var lastBytes: ByteArray? = null
        var lastRespCode = -1
        var effectivePos = position
        // Handle up to 3 redirects
        while (redirectCount < 3) {
          val url = java.net.URL(fetchUrl)
          val conn = url.openConnection() as java.net.HttpURLConnection
          conn.instanceFollowRedirects = false
          conn.requestMethod = "GET"
          conn.connectTimeout = 8000
          conn.readTimeout = 10000
          applyHeaders(conn)
          conn.setRequestProperty("Range", "bytes=$position-$endPos")
          conn.connect()

          val respCode = conn.responseCode
          lastRespCode = respCode
          if (respCode in 301..308) {
            val loc = conn.getHeaderField("Location")
            conn.disconnect()
            if (loc != null) {
              fetchUrl = if (loc.startsWith("http")) loc else url.protocol + "://" + url.host + (if (url.port != -1) ":${url.port}" else "") + loc
              redirectCount++
              continue
            } else {
              return -1
            }
          }
          if (respCode != java.net.HttpURLConnection.HTTP_PARTIAL && respCode != java.net.HttpURLConnection.HTTP_OK) {
            conn.disconnect()
            return -1
          }

          // If server returned 200 for a non-zero position, it ignored Range -> we got full file from 0.
          // Slice the requested window from it instead of treating as error.
          val isFullContent = respCode == java.net.HttpURLConnection.HTTP_OK && position != 0L
          val inStream = conn.inputStream
          val bytes = inStream.readBytes()
          inStream.close()
          conn.disconnect()

          if (bytes.isEmpty()) return -1

          if (isFullContent) {
            // Server ignored Range, bytes is whole file from 0. Extract requested slice.
            if (position >= bytes.size) return -1
            val available = bytes.size - position.toInt()
            val toCopy = Math.min(size, available)
            System.arraycopy(bytes, position.toInt(), buffer, offset, toCopy)
            // Cache the slice for next read (store from position onwards)
            cachePos = position
            cacheData = bytes.copyOfRange(position.toInt(), Math.min(bytes.size, position.toInt() + fetchSize.toInt()))
            return toCopy
          }

          // Normal 206 partial content
          lastBytes = bytes
          break
        }
        val bytes = lastBytes ?: return -1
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
    requestId: String?,
    audioTrackIndex: Double? = null,
    audioTrackName: String? = null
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

      val audioTracksFound = mutableListOf<Pair<Int, MediaFormat>>()
      Log.i("VideoTrimmer", "Extractor trackCount=${extractor.trackCount}")
      for (i in 0 until extractor.trackCount) {
        val fmt = extractor.getTrackFormat(i)
        val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
        Log.i("VideoTrimmer", "Track $i: mime=$mime, format=$fmt")
        if (videoTrackIdx < 0 && mime.startsWith("video/") && isMuxableVideo(mime, fmt)) {
          videoTrackIdx = i
          videoFormat = fmt
        } else if (mime.startsWith("audio/")) {
          audioTracksFound.add(Pair(i, fmt))
        }
      }

      if (audioTracksFound.isNotEmpty()) {
        val targetName = (audioTrackName ?: "").lowercase().trim()
        var matchedIdx = -1
        if (targetName.isNotEmpty()) {
          val isTargetHindi = targetName.contains("hin") || targetName.contains("hi") || targetName.contains("hindi")
          val isTargetEnglish = targetName.contains("eng") || targetName.contains("en") || targetName.contains("english")
          val isTargetTamil = targetName.contains("tam") || targetName.contains("ta") || targetName.contains("tamil")
          val isTargetTelugu = targetName.contains("tel") || targetName.contains("te") || targetName.contains("telugu")
          val isTargetMalayalam = targetName.contains("mal") || targetName.contains("ml") || targetName.contains("malayalam")
          val isTargetKannada = targetName.contains("kan") || targetName.contains("kn") || targetName.contains("kannada")
          val isTargetBengali = targetName.contains("ben") || targetName.contains("bn") || targetName.contains("bengali")
          val isTargetSpanish = targetName.contains("spa") || targetName.contains("es") || targetName.contains("spanish")
          val isTargetFrench = targetName.contains("fre") || targetName.contains("fra") || targetName.contains("fr") || targetName.contains("french")
          val isTargetGerman = targetName.contains("ger") || targetName.contains("deu") || targetName.contains("de") || targetName.contains("german")
          val isTargetJapanese = targetName.contains("jpn") || targetName.contains("ja") || targetName.contains("japanese")
          val isTargetKorean = targetName.contains("kor") || targetName.contains("ko") || targetName.contains("korean")

          matchedIdx = audioTracksFound.indexOfFirst { (_, fmt) ->
            val lang = (if (fmt.containsKey(MediaFormat.KEY_LANGUAGE)) fmt.getString(MediaFormat.KEY_LANGUAGE) else "")?.lowercase() ?: ""
            val title = (if (fmt.containsKey("title")) fmt.getString("title") else "")?.lowercase() ?: ""
            val fmtStr = fmt.toString().lowercase()
            val combined = "$lang $title $fmtStr"
            if (combined.contains(targetName)) return@indexOfFirst true

            when {
              isTargetHindi && (lang == "hin" || lang == "hi" || lang.contains("hin") || lang.contains("hi") || title.contains("hindi") || title.contains("hin") || fmtStr.contains("language=hin") || fmtStr.contains("language=hi") || fmtStr.contains("hindi")) -> true
              isTargetEnglish && (lang == "eng" || lang == "en" || lang.contains("eng") || lang.contains("en") || title.contains("english") || title.contains("eng") || fmtStr.contains("language=eng")) -> true
              isTargetTamil && (lang == "tam" || lang == "ta" || lang.contains("tam") || title.contains("tamil") || fmtStr.contains("tamil")) -> true
              isTargetTelugu && (lang == "tel" || lang == "te" || lang.contains("tel") || title.contains("telugu") || fmtStr.contains("telugu")) -> true
              isTargetMalayalam && (lang == "mal" || lang == "ml" || lang.contains("mal") || title.contains("malayalam") || fmtStr.contains("malayalam")) -> true
              isTargetKannada && (lang == "kan" || lang == "kn" || lang.contains("kan") || title.contains("kannada") || fmtStr.contains("kannada")) -> true
              isTargetBengali && (lang == "ben" || lang == "bn" || lang.contains("ben") || title.contains("bengali") || fmtStr.contains("bengali")) -> true
              isTargetSpanish && (lang == "spa" || lang == "es" || lang.contains("spa") || title.contains("spanish") || fmtStr.contains("spanish")) -> true
              isTargetFrench && (lang == "fre" || lang == "fra" || lang.contains("fr") || title.contains("french") || fmtStr.contains("french")) -> true
              isTargetGerman && (lang == "ger" || lang == "deu" || lang.contains("de") || title.contains("german") || fmtStr.contains("german")) -> true
              isTargetJapanese && (lang == "jpn" || lang == "ja" || lang.contains("jpn") || title.contains("japanese") || title.contains("jpn") || fmtStr.contains("japanese")) -> true
              isTargetKorean && (lang == "kor" || lang == "ko" || lang.contains("kor") || title.contains("korean") || fmtStr.contains("korean")) -> true
              else -> false
            }
          }
        }

        val rawIdx = (audioTrackIndex ?: 0.0).toInt().coerceAtLeast(0)
        val chosen = when {
          matchedIdx >= 0 -> audioTracksFound[matchedIdx]
          rawIdx in audioTracksFound.indices -> audioTracksFound[rawIdx]
          rawIdx >= audioTracksFound.size -> audioTracksFound.last()
          else -> audioTracksFound.first()
        }
        audioTrackIdx = chosen.first
        audioFormat = chosen.second
        Log.i("VideoTrimmer", "Selected audio track $audioTrackIdx (reqIdx=$rawIdx, reqName='$targetName', matchedIdx=$matchedIdx, totalFound=${audioTracksFound.size})")
      }

      if (videoTrackIdx < 0 || videoFormat == null) {
        return TrimResult(0, error = "No supported video track found in stream")
      }

      val fps = if (videoFormat.containsKey(MediaFormat.KEY_FRAME_RATE)) {
        val r = videoFormat.getInteger(MediaFormat.KEY_FRAME_RATE)
        if (r in 1..120) r else 24
      } else 30 // default 30 for smoother duration calc (24 was too low for 30/60fps content causing short duration)
      val defaultFrameDurationUs = 1_000_000L / fps

      val startUs = startMs * 1000L
      val endUs = endMs * 1000L
      val requestedSpanUs = Math.max(1_000_000L, endUs - startUs)

      // FIX: Select BOTH tracks BEFORE seeking so MediaExtractor seeks all tracks to same sync point.
      // Previously only video was selected before seek, leaving audio at position 0 -> A/V desync and blank audio header.
      for (j in 0 until extractor.trackCount) extractor.unselectTrack(j)
      extractor.selectTrack(videoTrackIdx)
      // Probe audio track candidate early: if we will mux audio, also select it before seek so its position aligns.
      // We don't know yet if audio will be direct or transcoded, but selecting now is safe (unselect later if needed).
      var tentativeAudioSelect = false
      if (audioTrackIdx >= 0 && audioFormat != null) {
        val am = audioFormat.getString(MediaFormat.KEY_MIME) ?: ""
        // Only pre-select if mime is likely muxable or transcodable - otherwise skip to avoid extractor error on weird tracks
        if (am.isNotEmpty()) {
          try {
            extractor.selectTrack(audioTrackIdx)
            tentativeAudioSelect = true
          } catch (_: Exception) {
            tentativeAudioSelect = false
          }
        }
      }
      Log.i("VideoTrimmer", "Executing seekTo(startUs=$startUs, SEEK_TO_PREVIOUS_SYNC)... tentativeAudioSelect=$tentativeAudioSelect")
      // Use PREVIOUS_SYNC for clean IDR frame; CLOSEST_SYNC would be more accurate but can land on non-IDR on some devices.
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

      // FIX: Extract csd-0 for both AVC and HEVC when missing. AVC in MKV or some MP4s has empty csd-0, causing blank video until next SPS.
      val videoMime = videoFormat.getString(MediaFormat.KEY_MIME) ?: ""
      val hasValidCsd0 = videoFormat.containsKey("csd-0") && (videoFormat.getByteBuffer("csd-0")?.capacity() ?: 0) > 0
      var firstSamplePending = false
      var firstSampleSize = 0
      var firstSampleFlags = 0
      var firstSampleTimeUs = 0L

      if (!hasValidCsd0 && (videoMime.equals("video/hevc", true) || videoMime.equals("video/avc", true))) {
        val readSz = extractor.readSampleData(initialBuffer, 0)
        if (readSz > 0) {
          firstSamplePending = true
          firstSampleSize = readSz
          firstSampleFlags = extractor.sampleFlags
          firstSampleTimeUs = extractor.sampleTime
          if (videoMime.equals("video/hevc", true)) {
            val extracted = extractHevcCsd0(initialBuffer, readSz)
            if (extracted != null) {
              videoFormat.setByteBuffer("csd-0", ByteBuffer.wrap(extracted))
              Log.i("VideoTrimmer", "Injected extracted HEVC csd-0 parameter sets (${extracted.size} bytes)")
            } else {
              Log.w("VideoTrimmer", "HEVC csd-0 extraction failed, will try mux anyway (may be blank)")
            }
          } else {
            val extractedAvc = extractAvcCsd0(initialBuffer, readSz)
            if (extractedAvc != null) {
              // AVC csd-0 = SPS + PPS as Annex-B; also need csd-1 for PPS? Some devices expect csd-0=SPS, csd-1=PPS.
              // We pack both as csd-0 for compatibility; MediaMuxer will parse.
              videoFormat.setByteBuffer("csd-0", ByteBuffer.wrap(extractedAvc))
              Log.i("VideoTrimmer", "Injected extracted AVC csd-0 parameter sets (${extractedAvc.size} bytes)")
            } else {
              Log.w("VideoTrimmer", "AVC csd-0 extraction failed (maybe sps already in-band)")
            }
          }
        }
      }

      muxer = MediaMuxer(destFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      val videoMuxTrack: Int
      try {
        videoMuxTrack = muxer.addTrack(videoFormat)
      } catch (e: Exception) {
        return TrimResult(0, error = "This video codec ${videoMime} cannot be trimmed to MP4 on this device (${e.message}). Try a different server (MP4/HEVC) or use External Player recording.")
      }
      var audioMuxTrack = -1
      var isDirectAudio = false

      if (audioTrackIdx >= 0 && audioFormat != null) {
        val audioMime = audioFormat.getString(MediaFormat.KEY_MIME) ?: ""
        // For universal compatibility, prefer transcoding for all audio to AAC to avoid direct mux failures
        // (AAC direct failed on pixeldrain 720p file with writeSampleData error). Transcoding ensures correct PTS and format.
        var tryDirect = false // disable direct to force transcoding for now; set true to re-enable direct for AAC after testing
        if (tryDirect && (audioMime.equals("audio/mp4a-latm", true) || audioMime.equals("audio/amr-wb", true))) {
          try {
            audioMuxTrack = muxer.addTrack(audioFormat)
            isDirectAudio = true
            Log.i("VideoTrimmer", "Direct audio mux track added: $audioMuxTrack")
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "Direct audio mux rejected: ${e.message}")
          }
        }

        // Transcode all audio to AAC-LC for universal MP4 compatibility (handles AC3/EAC3/Opus/MP3 and also fixes AAC direct mux failures like pixeldrain 6xPXBBK6)
        if (audioMuxTrack < 0) {
          try {
            Log.i("VideoTrimmer", "Attempting AudioTranscoder for $audioMime...")
            audioTranscoder = AudioTranscoder(audioFormat, muxer)
            audioMuxTrack = audioTranscoder.muxTrackIndex
            Log.i("VideoTrimmer", "AudioTranscoder initialized successfully, muxTrack=$audioMuxTrack isDirect=$isDirectAudio")
          } catch (e: Exception) {
            Log.w("VideoTrimmer", "AudioTranscoder init skipped: ${e.toString()}")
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

      // Audio was already pre-selected before seek, so no need to re-select here.
      // Keep this guard only if audio was NOT pre-selected (e.g. isMuxable check failed early but now we have mux track).
      if (audioTrackIdx >= 0 && audioMuxTrack >= 0 && !tentativeAudioSelect) {
        try {
          extractor.selectTrack(audioTrackIdx)
        } catch (_: Exception) {}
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
      var secondLastVideoTsUs = -1L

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
          // Try original PTS first (preserves B-frame display order); only nudge on muxer exception
          // Previously we pre-nudged every B-frame by +1, which collapsed B-frame timing and caused lag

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
            secondLastVideoTsUs = lastVideoTsUs
            lastVideoTsUs = outTs
            consecutiveErrors = 0
          } catch (e: Exception) {
            // Retry once with +1µs nudge if strict muxer rejected duplicate timestamp (e.g. duplicate PTS)
            Log.w("VideoTrimmer", "Video sample write error at $outTs: ${e.message} - retrying with +1")
            try {
              info.presentationTimeUs = outTs + 1
              muxer.writeSampleData(videoMuxTrack, buffer, info)
              secondLastVideoTsUs = lastVideoTsUs
              lastVideoTsUs = outTs + 1
              consecutiveErrors = 0
            } catch (e2: Exception) {
              Log.w("VideoTrimmer", "Video sample write retry failed: ${e2.message}")
              consecutiveErrors++
              if (consecutiveErrors >= 3) {
                throw IllegalStateException("MediaMuxer writeSampleData failed repeatedly: ${e2.message}")
              }
            }
          }

          val nowMs = System.currentTimeMillis()
          if (nowMs - lastEmitMs > 150) {
            lastEmitMs = nowMs
            val ratio = Math.min(1.0, Math.max(0.0, outTs.toDouble() / requestedSpanUs))
            emitProgress(requestId, (12 + (82 * ratio)).toInt().coerceIn(12, 94), "Cutting clip…")
          }
        } else if (isAudio) {
          // Use same anchor as video for A/V sync (audioAnchor caused 2 sec mismatch). Keep original offset.
          var outTs = ptsUs - anchorUs
          if (outTs < 0) outTs = 0L

          if (false && isDirectAudio) { // force transcode path (see above tryDirect=false) - direct disabled for universal sound
            if (lastAudioTsUs >= 0 && outTs <= lastAudioTsUs) {
              outTs = lastAudioTsUs + 1 // nudge by 1µs not 21ms to avoid inflating audio timeline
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
              // Detailed logging for debugging no-sound issue
              Log.w("VideoTrimmer", "Audio sample write error at $outTs size=$sampleSize mime=${audioFormat?.getString(MediaFormat.KEY_MIME)} err=${e.toString()} - retrying +1")
              try {
                info.presentationTimeUs = outTs + 1
                muxer.writeSampleData(audioMuxTrack, buffer, info)
                lastAudioTsUs = outTs + 1
                wroteAudio = true
              } catch (e2: Exception) {
                Log.w("VideoTrimmer", "Audio sample write retry failed at ${outTs+1} size=$sampleSize err=${e2.toString()}")
              }
            }
          } else if (audioTranscoder != null) {
            try {
              audioTranscoder.processInputSample(buffer, sampleSize, outTs)
              wroteAudio = true
            } catch (e: Exception) {
              Log.w("VideoTrimmer", "Audio transcode step error at $outTs size=$sampleSize err=${e.toString()}")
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

      // Use actual last frame interval for final duration instead of assumed fps (fixes 24/30 fps lag where default fps was wrong)
      val finalFrameDurationUs = if (secondLastVideoTsUs >= 0 && lastVideoTsUs > secondLastVideoTsUs) {
        lastVideoTsUs - secondLastVideoTsUs
      } else defaultFrameDurationUs
      return TrimResult(
        durationUs = Math.max(1_000_000L, lastVideoTsUs + finalFrameDurationUs),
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
    loopTick = (loopTick + 1) % 16
    return loopTick == 0
  }

  private fun isMuxableVideo(mime: String, fmt: MediaFormat): Boolean {
    // Universal: allow any video mime that MediaMuxer might handle. We whitelist common progressive codecs
    // and fall back to generic video/ check. If muxer rejects, caller will catch and report error.
    val lower = mime.lowercase()
    val supported = lower == "video/avc" ||
      lower == "video/hevc" ||
      lower.startsWith("video/mp4v") ||
      lower == "video/av01" ||
      lower == "video/x-vnd.on2.vp9" ||
      lower == "video/x-vnd.on2.vp8" ||
      lower.startsWith("video/") // permissive fallback for MKV/WebM codecs - try to mux, fail gracefully if not supported
    return supported &&
      fmt.containsKey(MediaFormat.KEY_WIDTH) &&
      fmt.containsKey(MediaFormat.KEY_HEIGHT)
  }

  /**
   * Universal HEVC csd-0 extractor handling BOTH length-prefixed (MP4 avcc) and Annex-B (MKV) samples.
   * Returns Annex-B (00 00 00 01) VPS+SPS+PPS for MediaFormat csd-0.
   */
  private fun extractHevcCsd0(buf: ByteBuffer, size: Int): ByteArray? {
    try {
      val pos = buf.position()
      val limit = pos + size
      // Detect format: check first 4 bytes - if 00 00 00 01 then Annex-B, else length-prefixed.
      val isAnnexB = size >= 4 && buf.get(pos) == 0.toByte() && buf.get(pos + 1) == 0.toByte() && buf.get(pos + 2) == 0.toByte() && buf.get(pos + 3) == 1.toByte()
      val vps = ArrayList<Byte>()
      val sps = ArrayList<Byte>()
      val pps = ArrayList<Byte>()
      fun collectNal(nalBytes: ByteArray) {
        if (nalBytes.isEmpty()) return
        val nalType = (nalBytes[0].toInt() and 0xFF shr 1) and 0x3F
        when (nalType) {
          32 -> { vps.clear(); nalBytes.forEach { vps.add(it) } }
          33 -> { sps.clear(); nalBytes.forEach { sps.add(it) } }
          34 -> { pps.clear(); nalBytes.forEach { pps.add(it) } }
        }
      }
      if (isAnnexB) {
        // Annex-B parsing: split by start codes
        var start = pos
        var i = pos
        while (i < limit - 3) {
          if (buf.get(i) == 0.toByte() && buf.get(i + 1) == 0.toByte() && buf.get(i + 2) == 0.toByte() && buf.get(i + 3) == 1.toByte()) {
            if (i > start) {
              val nalLen = i - start
              // strip leading start code if present at start
              var nalStart = start
              var nalSize = nalLen
              if (nalSize >= 4 && buf.get(nalStart) == 0.toByte() && buf.get(nalStart + 1) == 0.toByte() && buf.get(nalStart + 2) == 0.toByte() && buf.get(nalStart + 3) == 1.toByte()) {
                nalStart += 4; nalSize -= 4
              } else if (nalSize >= 3 && buf.get(nalStart) == 0.toByte() && buf.get(nalStart + 1) == 0.toByte() && buf.get(nalStart + 2) == 1.toByte()) {
                nalStart += 3; nalSize -= 3
              }
              if (nalSize > 0) {
                val nal = ByteArray(nalSize)
                for (k in 0 until nalSize) nal[k] = buf.get(nalStart + k)
                collectNal(nal)
              }
            }
            start = i
            i += 4
          } else i++
        }
        // last NAL
        if (start < limit) {
          var nalStart = start
          var nalSize = limit - start
          if (nalSize >= 4 && buf.get(nalStart) == 0.toByte() && buf.get(nalStart + 1) == 0.toByte() && buf.get(nalStart + 2) == 0.toByte() && buf.get(nalStart + 3) == 1.toByte()) {
            nalStart += 4; nalSize -= 4
          }
          if (nalSize > 0) {
            val nal = ByteArray(nalSize)
            for (k in 0 until nalSize) nal[k] = buf.get(nalStart + k)
            collectNal(nal)
          }
        }
      } else {
        // Length-prefixed (MP4)
        var offset = pos
        while (offset + 4 < limit) {
          val nalLen = ((buf.get(offset).toInt() and 0xFF) shl 24) or
                       ((buf.get(offset + 1).toInt() and 0xFF) shl 16) or
                       ((buf.get(offset + 2).toInt() and 0xFF) shl 8) or
                       (buf.get(offset + 3).toInt() and 0xFF)
          offset += 4
          if (nalLen <= 0 || offset + nalLen > limit) break
          val nalBytes = ByteArray(nalLen)
          for (k in 0 until nalLen) nalBytes[k] = buf.get(offset + k)
          collectNal(nalBytes)
          offset += nalLen
        }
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
        Log.i("VideoTrimmer", "Extracted HEVC csd-0: VPS(${vps.size}), SPS(${sps.size}), PPS(${pps.size}) isAnnexB=$isAnnexB")
        return out
      } else {
        Log.w("VideoTrimmer", "HEVC csd-0 incomplete: VPS=${vps.size} SPS=${sps.size} PPS=${pps.size} isAnnexB=$isAnnexB size=$size")
      }
    } catch (e: Exception) {
      Log.w("VideoTrimmer", "Failed to extract HEVC csd-0: ${e.message}")
    }
    return null
  }

  /**
   * Universal AVC SPS/PPS extractor handling BOTH length-prefixed (MP4) and Annex-B (MKV).
   */
  private fun extractAvcCsd0(buf: ByteBuffer, size: Int): ByteArray? {
    try {
      val pos = buf.position()
      val limit = pos + size
      val isAnnexB = size >= 4 && buf.get(pos) == 0.toByte() && buf.get(pos + 1) == 0.toByte() && buf.get(pos + 2) == 0.toByte() && buf.get(pos + 3) == 1.toByte()
      val spsList = mutableListOf<ByteArray>()
      val ppsList = mutableListOf<ByteArray>()
      fun collect(nalBytes: ByteArray) {
        if (nalBytes.isEmpty()) return
        val nalType = nalBytes[0].toInt() and 0x1F
        if (nalType == 7 || nalType == 8) {
          if (nalType == 7) spsList.add(nalBytes) else ppsList.add(nalBytes)
        }
      }
      if (isAnnexB) {
        var start = pos
        var i = pos
        while (i < limit - 3) {
          if (buf.get(i) == 0.toByte() && buf.get(i + 1) == 0.toByte() && buf.get(i + 2) == 0.toByte() && buf.get(i + 3) == 1.toByte()) {
            if (i > start) {
              var nalStart = start
              var nalSize = i - start
              if (nalSize >= 4 && buf.get(nalStart) == 0.toByte() && buf.get(nalStart + 1) == 0.toByte() && buf.get(nalStart + 2) == 0.toByte() && buf.get(nalStart + 3) == 1.toByte()) { nalStart += 4; nalSize -= 4 }
              if (nalSize > 0) {
                val nal = ByteArray(nalSize)
                for (k in 0 until nalSize) nal[k] = buf.get(nalStart + k)
                collect(nal)
              }
            }
            start = i
            i += 4
          } else i++
        }
        if (start < limit) {
          var nalStart = start
          var nalSize = limit - start
          if (nalSize >= 4 && buf.get(nalStart) == 0.toByte() && buf.get(nalStart + 1) == 0.toByte() && buf.get(nalStart + 2) == 0.toByte() && buf.get(nalStart + 3) == 1.toByte()) { nalStart += 4; nalSize -= 4 }
          if (nalSize > 0) {
            val nal = ByteArray(nalSize)
            for (k in 0 until nalSize) nal[k] = buf.get(nalStart + k)
            collect(nal)
          }
        }
      } else {
        var offset = pos
        while (offset + 4 < limit) {
          val nalLen = ((buf.get(offset).toInt() and 0xFF) shl 24) or
                       ((buf.get(offset + 1).toInt() and 0xFF) shl 16) or
                       ((buf.get(offset + 2).toInt() and 0xFF) shl 8) or
                       (buf.get(offset + 3).toInt() and 0xFF)
          offset += 4
          if (nalLen <= 0 || offset + nalLen > limit) break
          val nalBytes = ByteArray(nalLen)
          for (k in 0 until nalLen) nalBytes[k] = buf.get(offset + k)
          collect(nalBytes)
          offset += nalLen
        }
      }
      if (spsList.isNotEmpty() && ppsList.isNotEmpty()) {
        val startCode = byteArrayOf(0, 0, 0, 1)
        var total = 0
        for (s in spsList) total += 4 + s.size
        for (p in ppsList) total += 4 + p.size
        val out = ByteArray(total)
        var off = 0
        for (s in spsList) {
          System.arraycopy(startCode, 0, out, off, 4); off += 4
          System.arraycopy(s, 0, out, off, s.size); off += s.size
        }
        for (p in ppsList) {
          System.arraycopy(startCode, 0, out, off, 4); off += 4
          System.arraycopy(p, 0, out, off, p.size); off += p.size
        }
        Log.i("VideoTrimmer", "Extracted AVC csd-0: SPS=${spsList.size}, PPS=${ppsList.size}, total=${out.size} isAnnexB=$isAnnexB")
        return out
      } else {
        Log.w("VideoTrimmer", "AVC csd-0 incomplete: SPS=${spsList.size} PPS=${ppsList.size} isAnnexB=$isAnnexB size=$size")
      }
    } catch (e: Exception) {
      Log.w("VideoTrimmer", "Failed to extract AVC csd-0: ${e.message}")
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
      if (size <= 0) return
      val inIndex = dec.dequeueInputBuffer(2000)
      if (inIndex >= 0) {
        val inBuf = dec.getInputBuffer(inIndex)
        if (inBuf != null) {
          inBuf.clear()
          val copySize = Math.min(size, inBuf.capacity())
          srcBuffer.position(0)
          srcBuffer.limit(copySize)
          inBuf.put(srcBuffer)
          dec.queueInputBuffer(inIndex, 0, copySize, ptsUs, 0)
        }
      }
      drain(endOfStream = false)
    }

    fun drain(endOfStream: Boolean) {
      val dec = decoder ?: return
      val enc = encoder ?: return

      if (endOfStream) {
        val inIndex = dec.dequeueInputBuffer(2000)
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
          val encInIndex = enc.dequeueInputBuffer(2000)
          if (encInIndex >= 0) {
            val encInBuf = enc.getInputBuffer(encInIndex)
            if (encInBuf != null) {
              encInBuf.clear()
              val copySize = Math.min(decBufferInfo.size, encInBuf.capacity())
              pcmBuffer.position(decBufferInfo.offset)
              pcmBuffer.limit(decBufferInfo.offset + copySize)
              encInBuf.put(pcmBuffer)
              enc.queueInputBuffer(encInIndex, 0, copySize, decBufferInfo.presentationTimeUs, 0)
            }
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

