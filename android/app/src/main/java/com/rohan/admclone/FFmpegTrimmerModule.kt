package com.rohan.admclone

import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.arthenica.ffmpegkit.FFmpegKit
import com.arthenica.ffmpegkit.FFmpegKitConfig
import com.arthenica.ffmpegkit.FFmpegSession
import com.arthenica.ffmpegkit.FFprobeKit
import com.arthenica.ffmpegkit.ReturnCode
import com.arthenica.ffmpegkit.StatisticsCallback
import java.io.BufferedReader
import java.io.File
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Collections
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

class FFmpegTrimmerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FFmpegTrimmer"
  private val executor = Executors.newSingleThreadExecutor()
  private val jobGeneration = AtomicLong(0L)
  private val cancelledGeneration = AtomicLong(0L)
  private val activeSessionId = AtomicLong(-1L)
  @Volatile private var activeProxy: LocalStreamProxy? = null

  private fun isJobCancelled(jobGen: Long): Boolean = cancelledGeneration.get() >= jobGen

  private fun emitProgress(requestId: String?, percent: Int, phase: String) {
    if (requestId == null) return
    try {
      val params = Arguments.createMap().apply {
        putString("requestId", requestId)
        putInt("percent", percent)
        putString("phase", phase)
      }
      reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("FFmpegTrimmerProgress", params)
    } catch (_: Exception) {}
  }

  @ReactMethod fun addListener(eventName: String?) {}
  @ReactMethod fun removeListeners(count: Double) {}

  @ReactMethod
  fun cancelTrim(promise: Promise) {
    cancelledGeneration.updateAndGet { prev -> Math.max(prev, jobGeneration.get()) }
    val sessionId = activeSessionId.get()
    if (sessionId >= 0L) {
      try {
        FFmpegKit.cancel(sessionId)
      } catch (_: Exception) {}
    }
    try {
      activeProxy?.close()
    } catch (_: Exception) {}
    promise.resolve(true)
  }

  private fun executeTrackedSession(
    args: List<String>,
    jobGen: Long,
    requestId: String?,
    totalMs: Long
  ): FFmpegSession {
    val sessionRef = AtomicReference<FFmpegSession?>(null)
    val statsCallback = StatisticsCallback { stats ->
      try {
        val currentSession = sessionRef.get() ?: return@StatisticsCallback
        if (
          stats.sessionId != currentSession.sessionId ||
          activeSessionId.get() != currentSession.sessionId ||
          isJobCancelled(jobGen)
        ) {
          return@StatisticsCallback
        }
        val timeMs = stats.time
        if (totalMs > 0 && timeMs > 0) {
          val pct = (20 + (70 * timeMs / totalMs).toInt()).coerceIn(20, 90)
          emitProgress(requestId, pct, "FFmpeg cutting…")
        }
      } catch (_: Exception) {}
    }
    val session = FFmpegSession.create(args.toTypedArray(), null, null, statsCallback)
    sessionRef.set(session)
    activeSessionId.set(session.sessionId)
    try {
      if (isJobCancelled(jobGen)) {
        try { FFmpegKit.cancel(session.sessionId) } catch (_: Exception) {}
        return session
      }
      FFmpegKitConfig.ffmpegExecute(session)
      return session
    } finally {
      activeSessionId.compareAndSet(session.sessionId, -1L)
    }
  }

  @ReactMethod
  fun trimWithFFmpeg(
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
    val jobGen = jobGeneration.incrementAndGet()
    executor.execute {
      var tmpFile: File? = null
      var proxy: LocalStreamProxy? = null
      try {
        if (isJobCancelled(jobGen)) { promise.reject("FFMPEG_CANCELLED", "Cancelled"); return@execute }
        if (endMs <= startMs) { promise.reject("INVALID_RANGE", "endMs must be > startMs"); return@execute }
        val destFile = File(if (destPath.startsWith("file://")) destPath.substring(7) else destPath)
        destFile.parentFile?.mkdirs()
        tmpFile = File(destFile.parentFile, "tmp_${jobGen}_${System.currentTimeMillis()}.mp4")
        if (tmpFile.exists()) tmpFile.delete()

        val startSec = startMs / 1000.0
        val durationSec = (endMs - startMs) / 1000.0
        val durationStr = String.format(Locale.US, "%.3f", durationSec)
        val startStr = String.format(Locale.US, "%.3f", startSec)

        emitProgress(requestId, 5, "Connecting stream proxy…")

        val isLocalStream = sourceUrl.startsWith("http://127.0.0.1") ||
            sourceUrl.startsWith("http://localhost") ||
            sourceUrl.startsWith("file://") ||
            sourceUrl.startsWith("/")

        val inputUrl = if (isLocalStream) {
          if (sourceUrl.startsWith("file://")) sourceUrl.substring(7) else sourceUrl
        } else if (sourceUrl.startsWith("http://") || sourceUrl.startsWith("https://")) {
          proxy = LocalStreamProxy(sourceUrl, headers)
          activeProxy = proxy
          proxy.proxyUrl
        } else {
          sourceUrl
        }

        if (isJobCancelled(jobGen)) { promise.reject("FFMPEG_CANCELLED", "Cancelled"); return@execute }

        emitProgress(requestId, 10, "Analyzing audio/video tracks…")

        // Probe media information to find exact audio stream index and video codec
        var chosenAudioStreamIdx = 0
        var hasAudioTracks = true
        var isAv1Video = false
        try {
          val probeSession = FFprobeKit.getMediaInformation(inputUrl)
          val mediaInfo = probeSession.mediaInformation
          if (mediaInfo != null) {
            val streams = mediaInfo.streams ?: emptyList()
            val audioStreams = streams.filter { it.type.equals("audio", ignoreCase = true) }
            val videoStreams = streams.filter { it.type.equals("video", ignoreCase = true) }

            hasAudioTracks = audioStreams.isNotEmpty()

            if (videoStreams.isNotEmpty()) {
              val vCodec = (videoStreams[0].codec ?: "").lowercase()
              isAv1Video = vCodec.contains("av1") || vCodec.contains("av01")
              Log.i("FFmpegTrimmer", "Detected video codec: $vCodec, isAv1: $isAv1Video")
            }

            if (audioStreams.isNotEmpty()) {
              val rawIdx = (audioTrackIndex ?: 0.0).toInt().coerceAtLeast(0)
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
                val isTargetKorean = targetName.contains("kor") || targetName.contains("ko") || targetName.contains("kor") || targetName.contains("korean")

                matchedIdx = audioStreams.indexOfFirst { stream ->
                  val allProps = stream.allProperties ?: org.json.JSONObject()
                  val tagsObj = stream.tags ?: allProps.optJSONObject("tags")

                  val lang = (tagsObj?.optString("language")
                      ?: tagsObj?.optString("lang")
                      ?: stream.getStringProperty("language")
                      ?: stream.getStringProperty("lang")
                      ?: "").lowercase().trim()

                  val title = (tagsObj?.optString("title")
                      ?: stream.getStringProperty("title")
                      ?: "").lowercase().trim()

                  val handler = (tagsObj?.optString("handler_name")
                      ?: stream.getStringProperty("handler_name")
                      ?: "").lowercase().trim()

                  val fullJson = allProps.toString().lowercase()
                  val combined = "$lang $title $handler $fullJson"

                  if (combined.contains(targetName)) return@indexOfFirst true

                  when {
                    isTargetHindi && (lang == "hin" || lang == "hi" || lang.contains("hin") || lang.contains("hi") || title.contains("hindi") || title.contains("hin") || combined.contains("hindi") || combined.contains("\"language\":\"hin\"") || combined.contains("\"language\": \"hin\"") || combined.contains("\"language\":\"hi\"")) -> true
                    isTargetEnglish && (lang == "eng" || lang == "en" || lang.contains("eng") || lang.contains("en") || title.contains("english") || title.contains("eng") || combined.contains("english") || combined.contains("\"language\":\"eng\"") || combined.contains("\"language\": \"eng\"")) -> true
                    isTargetTamil && (lang == "tam" || lang == "ta" || lang.contains("tam") || title.contains("tamil") || combined.contains("tamil")) -> true
                    isTargetTelugu && (lang == "tel" || lang == "te" || lang.contains("tel") || title.contains("telugu") || combined.contains("telugu")) -> true
                    isTargetMalayalam && (lang == "mal" || lang == "ml" || lang.contains("mal") || title.contains("malayalam") || combined.contains("malayalam")) -> true
                    isTargetKannada && (lang == "kan" || lang == "kn" || lang.contains("kan") || title.contains("kannada") || combined.contains("kannada")) -> true
                    isTargetBengali && (lang == "ben" || lang == "bn" || lang.contains("ben") || title.contains("bengali") || combined.contains("bengali")) -> true
                    isTargetSpanish && (lang == "spa" || lang == "es" || lang.contains("spa") || title.contains("spanish") || combined.contains("spanish")) -> true
                    isTargetFrench && (lang == "fre" || lang == "fra" || lang.contains("fre") || title.contains("french") || combined.contains("french")) -> true
                    isTargetGerman && (lang == "ger" || lang == "deu" || lang.contains("ger") || title.contains("german") || combined.contains("german")) -> true
                    isTargetJapanese && (lang == "jpn" || lang == "ja" || lang.contains("jpn") || title.contains("japanese") || combined.contains("japanese")) -> true
                    isTargetKorean && (lang == "kor" || lang == "ko" || lang.contains("kor") || title.contains("korean") || combined.contains("korean")) -> true
                    else -> false
                  }
                }
              }

              chosenAudioStreamIdx = when {
                matchedIdx >= 0 -> matchedIdx
                rawIdx in audioStreams.indices -> rawIdx
                rawIdx >= audioStreams.size -> audioStreams.size - 1
                else -> 0
              }
              Log.i("FFmpegTrimmer", "Probed ${audioStreams.size} audio tracks. Selected index=$chosenAudioStreamIdx (reqIdx=$rawIdx, reqName='$targetName', nameMatch=$matchedIdx)")
            }
          }
        } catch (pe: Exception) {
          Log.w("FFmpegTrimmer", "FFprobe failed: ${pe.message}, fallback to index mapping")
          val rawIdx = (audioTrackIndex ?: 0.0).toInt().coerceAtLeast(0)
          chosenAudioStreamIdx = rawIdx
          hasAudioTracks = true
        }

        if (isJobCancelled(jobGen)) { promise.reject("FFMPEG_CANCELLED", "Cancelled"); return@execute }

        Log.i("FFmpegTrimmer", "trimWithFFmpeg start $startStr duration $durationStr chosenAudioIdx=$chosenAudioStreamIdx hasAudio=$hasAudioTracks isAv1=$isAv1Video source=$sourceUrl")

        val safeAudioIdx = if (chosenAudioStreamIdx >= 0) chosenAudioStreamIdx else 0

        // Accurate Seek & Hardware-Accelerated H.264 Engine with strict audio/video timestamp sync
        val args = mutableListOf<String>()
        args.add("-y")
        args.add("-fflags"); args.add("+genpts+discardcorrupt")
        args.add("-ss"); args.add(startStr)
        args.add("-i"); args.add(inputUrl)
        args.add("-t"); args.add(durationStr)
        args.add("-map"); args.add("0:v:0?")
        if (hasAudioTracks) {
          args.add("-map"); args.add("0:a:$safeAudioIdx?")
        }
        args.add("-c:v"); args.add("h264_mediacodec")
        args.add("-b:v"); args.add("6M")
        args.add("-pix_fmt"); args.add("yuv420p")
        if (hasAudioTracks) {
          args.add("-c:a"); args.add("aac")
          args.add("-profile:a"); args.add("aac_low")
          args.add("-ac"); args.add("2")
          args.add("-ar"); args.add("44100")
          args.add("-b:a"); args.add("192k")
          args.add("-af"); args.add("aresample=async=1")
        }
        args.add("-avoid_negative_ts"); args.add("make_zero")
        args.add("-f"); args.add("mp4")
        args.add("-movflags"); args.add("+faststart")
        args.add(tmpFile.absolutePath)
        Log.i("FFmpegTrimmer", "FFmpeg transcode args: ${args.joinToString(" ")}")

        val totalMs = (endMs - startMs).toLong()
        val session = executeTrackedSession(args, jobGen, requestId, totalMs)
        if (isJobCancelled(jobGen)) {
          try { tmpFile.delete() } catch (_: Exception) {}
          promise.reject("FFMPEG_CANCELLED", "Cancelled")
          return@execute
        }
        val returnCode = session.returnCode
        if (ReturnCode.isSuccess(returnCode)) {
          Log.i("FFmpegTrimmer", "FFmpeg cut succeeded")
        } else {
          val logs = session.allLogsAsString ?: ""
          Log.w("FFmpegTrimmer", "FFmpeg cut failed code=$returnCode errorTail=${logs.takeLast(2000)}")
          if (isJobCancelled(jobGen)) {
            try { tmpFile.delete() } catch (_: Exception) {}
            promise.reject("FFMPEG_CANCELLED", "Cancelled")
            return@execute
          }
          emitProgress(requestId, 30, "Retrying with fallback transcode…")
          val argsRe = mutableListOf<String>()
          argsRe.add("-y")
          argsRe.add("-fflags"); argsRe.add("+genpts+discardcorrupt")
          argsRe.add("-ss"); argsRe.add(startStr)
          argsRe.add("-i"); argsRe.add(inputUrl)
          argsRe.add("-t"); argsRe.add(durationStr)
          argsRe.add("-map"); argsRe.add("0:v:0?")
          if (hasAudioTracks) {
            argsRe.add("-map"); argsRe.add("0:a:$safeAudioIdx?")
          }
          argsRe.add("-c:v"); argsRe.add("mpeg4")
          argsRe.add("-q:v"); argsRe.add("3")
          argsRe.add("-pix_fmt"); argsRe.add("yuv420p")
          if (hasAudioTracks) {
            argsRe.add("-c:a"); argsRe.add("aac")
            argsRe.add("-profile:a"); argsRe.add("aac_low")
            argsRe.add("-ac"); argsRe.add("2")
            argsRe.add("-ar"); argsRe.add("44100")
            argsRe.add("-b:a"); argsRe.add("192k")
            argsRe.add("-af"); argsRe.add("aresample=async=1")
          }
          argsRe.add("-avoid_negative_ts"); argsRe.add("make_zero")
          argsRe.add("-f"); argsRe.add("mp4")
          argsRe.add("-movflags"); argsRe.add("+faststart")
          argsRe.add(tmpFile.absolutePath)
          Log.i("FFmpegTrimmer", "FFmpeg fallback args: ${argsRe.joinToString(" ")}")
          val sessionRe = executeTrackedSession(argsRe, jobGen, requestId, totalMs)
          if (isJobCancelled(jobGen)) {
            try { tmpFile.delete() } catch (_: Exception) {}
            promise.reject("FFMPEG_CANCELLED", "Cancelled")
            return@execute
          }
          if (!ReturnCode.isSuccess(sessionRe.returnCode)) {
            val logsRe = sessionRe.allLogsAsString ?: ""
            Log.e("FFmpegTrimmer", "FFmpeg fallback failed: ${logsRe.takeLast(2000)}")
            try { tmpFile.delete() } catch (_: Exception) {}
            promise.reject("FFMPEG_ERROR", "FFmpeg failed: ${sessionRe.failStackTrace ?: logsRe.takeLast(500)}")
            return@execute
          }
        }
        if (isJobCancelled(jobGen)) { try { tmpFile.delete() } catch (_: Exception) {}; promise.reject("FFMPEG_CANCELLED", "Cancelled"); return@execute }
        if (!tmpFile.exists() || tmpFile.length() < 5000) { try { tmpFile.delete() } catch (_: Exception) {}; promise.reject("FFMPEG_ERROR", "FFmpeg produced no output"); return@execute }
        emitProgress(requestId, 95, "Finalizing…")
        if (destFile.exists()) destFile.delete()
        val finalized = tmpFile.renameTo(destFile) || run {
          try {
            tmpFile.copyTo(destFile, overwrite = true)
            tmpFile.delete()
            true
          } catch (_: Exception) {
            try { tmpFile.delete() } catch (_: Exception) {}
            false
          }
        }
        if (!finalized || !destFile.exists()) { promise.reject("FFMPEG_ERROR", "Failed to finalize"); return@execute }
        emitProgress(requestId, 100, "Done")
        val res = Arguments.createMap().apply {
          putBoolean("success", true)
          putString("uri", "file://${destFile.absolutePath}")
          putDouble("durationSec", durationSec)
          putDouble("size", destFile.length().toDouble())
          putBoolean("hasAudio", hasAudioTracks)
          putDouble("anchorOffsetSec", 0.0)
        }
        Log.i("FFmpegTrimmer", "FFmpeg trim resolved size=${destFile.length()} duration=$durationSec hasAudio=$hasAudioTracks")
        promise.resolve(res)
      } catch (e: Exception) {
        try { tmpFile?.delete() } catch (_: Exception) {}
        Log.e("FFmpegTrimmer", "FFmpeg trim error: ${e.message}", e)
        promise.reject("FFMPEG_EXCEPTION", e.message ?: "FFmpeg trim failed")
      } finally {
        if (activeProxy === proxy) activeProxy = null
        try { proxy?.close() } catch (_: Exception) {}
      }
    }
  }

  /**
   * Embedded local HTTP Range proxy running on 127.0.0.1.
   * Bridges FFmpeg's plain HTTP requests to the remote HTTPS stream with full 206 Partial Content support.
   */
  private class LocalStreamProxy(
    private val remoteUrl: String,
    private val requestHeaders: ReadableMap?
  ) : AutoCloseable {
    private val serverSocket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val port: Int = serverSocket.localPort
    private val ext: String = detectExtension(remoteUrl)
    private val authToken: String = ByteArray(16).let { bytes ->
      SecureRandom().nextBytes(bytes)
      bytes.joinToString("") { "%02x".format(it) }
    }
    private val expectedPath: String = "/$authToken/stream$ext"
    val proxyUrl: String = "http://127.0.0.1:$port$expectedPath"
    @Volatile private var isRunning = true
    private val activeClients = Collections.synchronizedSet(HashSet<Socket>())
    private val activeThreads = Collections.synchronizedSet(HashSet<Thread>())

    private val thread = Thread {
      while (isRunning) {
        try {
          val client = serverSocket.accept() ?: break
          if (!isRunning) {
            try { client.close() } catch (_: Exception) {}
            break
          }
          try { client.soTimeout = 30_000 } catch (_: Exception) {}
          activeClients.add(client)
          Thread({
            val self = Thread.currentThread()
            activeThreads.add(self)
            try {
              if (isRunning) {
                handleClient(client)
              }
            } finally {
              activeThreads.remove(self)
              activeClients.remove(client)
              try { client.close() } catch (_: Exception) {}
            }
          }, "FFmpegProxyClient").apply { isDaemon = true }.start()
        } catch (_: Exception) { break }
      }
    }.apply { isDaemon = true; name = "FFmpegProxyAccept"; start() }

    private fun detectExtension(url: String): String {
      val clean = url.substringBefore("?").substringBefore("#").lowercase(Locale.US)
      return when {
        clean.endsWith(".mp4") || clean.endsWith(".m4v") -> ".mp4"
        clean.endsWith(".mkv") -> ".mkv"
        clean.endsWith(".ts") || clean.endsWith(".m2ts") -> ".ts"
        clean.endsWith(".webm") -> ".webm"
        clean.endsWith(".avi") -> ".avi"
        clean.endsWith(".mov") -> ".mov"
        clean.contains(".m3u8") || clean.contains("hls") -> ".m3u8"
        else -> ".mkv"
      }
    }

    private fun isValidLoopbackHost(hostHeader: String?): Boolean {
      if (hostHeader.isNullOrBlank()) return false
      val normalized = hostHeader.trim().lowercase(Locale.US)
      return normalized == "127.0.0.1:$port" ||
        normalized == "127.0.0.1" ||
        normalized == "localhost:$port" ||
        normalized == "localhost" ||
        normalized == "[::1]:$port" ||
        normalized == "[::1]"
    }

    private fun extractAuthorizedPath(rawTarget: String): String? {
      val pathOnly = if (rawTarget.startsWith("/")) {
        rawTarget.substringBefore("?").substringBefore("#")
      } else {
        try {
          val uri = URI(rawTarget)
          val uriHost = uri.host?.lowercase(Locale.US)
          if (uriHost != null && uriHost != "127.0.0.1" && uriHost != "localhost" && uriHost != "::1") {
            return null
          }
          uri.rawPath
        } catch (_: Exception) {
          null
        }
      } ?: return null
      return pathOnly
    }

    private fun isAuthorizedPath(pathOnly: String?): Boolean {
      if (pathOnly == null) return false
      return MessageDigest.isEqual(
        pathOnly.toByteArray(Charsets.UTF_8),
        expectedPath.toByteArray(Charsets.UTF_8)
      )
    }

    private fun httpStatusText(code: Int, upstreamMessage: String? = null): String {
      return when (code) {
        200 -> "OK"
        206 -> "Partial Content"
        301 -> "Moved Permanently"
        302 -> "Found"
        303 -> "See Other"
        304 -> "Not Modified"
        307 -> "Temporary Redirect"
        308 -> "Permanent Redirect"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        405 -> "Method Not Allowed"
        416 -> "Range Not Satisfiable"
        429 -> "Too Many Requests"
        500 -> "Internal Server Error"
        502 -> "Bad Gateway"
        503 -> "Service Unavailable"
        504 -> "Gateway Timeout"
        else -> upstreamMessage
          ?.replace("\r", "")
          ?.replace("\n", "")
          ?.takeIf { it.isNotBlank() }
          ?: "Error"
      }
    }

    private fun writeErrorResponse(outStream: OutputStream, code: Int, extraHeader: String? = null) {
      val reason = httpStatusText(code)
      val sb = StringBuilder("HTTP/1.1 $code $reason\r\n")
      if (extraHeader != null) sb.append(extraHeader).append("\r\n")
      sb.append("Content-Length: 0\r\nConnection: close\r\n\r\n")
      outStream.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
      outStream.flush()
    }

    private fun handleClient(client: Socket) {
      var activeConn: HttpURLConnection? = null
      var rIn: InputStream? = null
      try {
        val inStream = client.getInputStream()
        val outStream = client.getOutputStream()
        val reader = BufferedReader(InputStreamReader(inStream, Charsets.ISO_8859_1))
        val firstLine = reader.readLine() ?: return
        val requestParts = firstLine.trim().split(Regex("\\s+"))
        if (requestParts.size != 3 || !requestParts[2].startsWith("HTTP/", ignoreCase = true)) {
          writeErrorResponse(outStream, 400)
          return
        }

        val method = requestParts[0].uppercase(Locale.US)
        val rawTarget = requestParts[1]

        var rangeHeader: String? = null
        var hostHeader: String? = null
        var line: String?
        while (reader.readLine().also { line = it } != null && line!!.isNotEmpty()) {
          val headerLine = line!!
          if (headerLine.startsWith("Range:", ignoreCase = true)) {
            rangeHeader = headerLine.substring(6).trim()
          } else if (headerLine.startsWith("Host:", ignoreCase = true)) {
            hostHeader = headerLine.substring(5).trim()
          }
        }

        if (!isValidLoopbackHost(hostHeader) || !isAuthorizedPath(extractAuthorizedPath(rawTarget))) {
          writeErrorResponse(outStream, 403)
          return
        }
        if (method != "GET" && method != "HEAD") {
          writeErrorResponse(outStream, 405, "Allow: GET, HEAD")
          return
        }

        var currentUrl = remoteUrl
        var attempts = 0
        while (attempts < 5 && isRunning && !Thread.currentThread().isInterrupted) {
          val url = URL(currentUrl)
          val conn = (url.openConnection() as HttpURLConnection).apply {
            connectTimeout = 12000
            readTimeout = 20000
            instanceFollowRedirects = false
            requestMethod = method
          }
          var handedOff = false
          try {
            if (requestHeaders != null) {
              val iter = requestHeaders.keySetIterator()
              while (iter.hasNextKey()) {
                val k = iter.nextKey()
                if (
                  k.equals("Host", ignoreCase = true) ||
                  k.equals("Range", ignoreCase = true) ||
                  k.equals("Connection", ignoreCase = true)
                ) {
                  continue
                }
                val v = requestHeaders.getString(k)
                if (v != null) conn.setRequestProperty(k, v)
              }
            }
            if (conn.getRequestProperty("User-Agent") == null) {
              conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36")
            }
            if (rangeHeader != null) {
              conn.setRequestProperty("Range", rangeHeader)
            }
            conn.connect()
            val code = conn.responseCode
            if (code in 301..308) {
              val loc = conn.getHeaderField("Location")
              if (!loc.isNullOrBlank()) {
                val resolved = URL(url, loc)
                if (!resolved.protocol.equals("http", ignoreCase = true) && !resolved.protocol.equals("https", ignoreCase = true)) {
                  activeConn = conn
                  handedOff = true
                  break
                }
                currentUrl = resolved.toString()
                attempts++
                continue
              }
            }
            activeConn = conn
            handedOff = true
            break
          } finally {
            if (!handedOff) {
              try { conn.disconnect() } catch (_: Exception) {}
            }
          }
        }

        val conn = activeConn
        if (conn == null) {
          writeErrorResponse(outStream, 502)
          return
        }

        val code = conn.responseCode
        val statusText = "$code ${httpStatusText(code, conn.responseMessage)}"
        val responseHeaders = StringBuilder("HTTP/1.1 $statusText\r\n")
        var hasAcceptRanges = false
        conn.headerFields?.forEach { (k, vList) ->
          if (k != null &&
            !k.equals("Transfer-Encoding", ignoreCase = true) &&
            !k.equals("Connection", ignoreCase = true) &&
            !k.equals("Keep-Alive", ignoreCase = true)
          ) {
            if (k.equals("Accept-Ranges", ignoreCase = true)) hasAcceptRanges = true
            responseHeaders.append("$k: ${vList.joinToString(", ")}\r\n")
          }
        }
        if (!hasAcceptRanges && code in 200..299) {
          responseHeaders.append("Accept-Ranges: bytes\r\n")
        }
        responseHeaders.append("Connection: close\r\n\r\n")
        outStream.write(responseHeaders.toString().toByteArray(Charsets.ISO_8859_1))
        outStream.flush()

        if (method != "HEAD") {
          rIn = try {
            if (code >= 400) conn.errorStream else conn.inputStream
          } catch (_: Exception) {
            conn.errorStream
          }
          if (rIn != null) {
            val buf = ByteArray(64 * 1024)
            while (isRunning && !Thread.currentThread().isInterrupted) {
              val n = rIn.read(buf)
              if (n == -1) break
              outStream.write(buf, 0, n)
            }
            outStream.flush()
          }
        }
      } catch (_: Exception) {
      } finally {
        try { rIn?.close() } catch (_: Exception) {}
        try { activeConn?.disconnect() } catch (_: Exception) {}
      }
    }

    override fun close() {
      isRunning = false
      try { serverSocket.close() } catch (_: Exception) {}
      try { thread.interrupt() } catch (_: Exception) {}
      val clientsSnapshot = synchronized(activeClients) { activeClients.toList() }
      clientsSnapshot.forEach { s -> try { s.close() } catch (_: Exception) {} }
      val threadsSnapshot = synchronized(activeThreads) { activeThreads.toList() }
      threadsSnapshot.forEach { t -> try { t.interrupt() } catch (_: Exception) {} }
    }
  }
}

