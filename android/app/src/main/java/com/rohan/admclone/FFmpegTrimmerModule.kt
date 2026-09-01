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
import com.arthenica.ffmpegkit.ReturnCode
import com.arthenica.ffmpegkit.FFmpegKitConfig
import com.arthenica.ffmpegkit.StatisticsCallback
import java.io.File
import java.util.concurrent.Executors

class FFmpegTrimmerModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FFmpegTrimmer"
  private val executor = Executors.newSingleThreadExecutor()
  @Volatile private var cancelled = false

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
  @ReactMethod fun cancelFFmpegTrim(requestId: String?) { cancelled = true; try { FFmpegKit.cancel() } catch (_: Exception) {} }

  @ReactMethod
  fun trimWithFFmpeg(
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
        if (endMs <= startMs) { promise.reject("INVALID_RANGE", "endMs must be > startMs"); return@execute }
        val destFile = File(if (destPath.startsWith("file://")) destPath.substring(7) else destPath)
        destFile.parentFile?.mkdirs()
        if (destFile.exists()) destFile.delete()
        tmpFile = File("${destFile.absolutePath}.tmp_ffmpeg")
        if (tmpFile.exists()) tmpFile.delete()

        val startSec = startMs / 1000.0
        val durationSec = (endMs - startMs) / 1000.0
        val durationStr = String.format("%.3f", durationSec)
        val startStr = String.format("%.3f", startSec)

        // FFmpegKit v6 re-splits even ARRAY args on whitespace/newlines — embedded \r\n in
        // -headers value corrupt the arg list ("Unrecognized option 'preset'" bug).
        // Solution: build headers with NO newlines at all — use single-space separated "k: v" pairs.
        // FFmpeg's http protocol accepts multiple headers this way via -headers only when CRLF present,
        // so instead we pass ONLY the essential headers via dedicated flags that take plain single-line values:
        //   -user_agent "<ua>"  and  -referer "<url>"
        var userAgent = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
        var referer = ""
        var cookie = ""
        if (headers != null) {
          val iter = headers.keySetIterator()
          while (iter.hasNextKey()) {
            val key = iter.nextKey()
            val value = headers.getString(key) ?: continue
            val lower = key.lowercase()
            when {
              lower == "user-agent" || lower == "useragent" -> userAgent = value
              lower == "referer" || lower == "referrer" -> referer = value
              lower == "cookie" -> cookie = value.replace("\r", "").replace("\n", " ") // strip newlines, keep single line
            }
          }
        }
        // Single-line combined header string (FFmpeg -headers accepts "k1: v1\r\nk2: v2" but we
        // CANNOT risk newlines with ffmpeg-kit's arg splitting. Use -user_agent/-referer/-cookies instead.
        // -cookies expects "key=value; key2=value2" single-line format.
        val cookieArg = cookie.replace(Regex("^Cookie:\\s*"), "").trim()
        Log.i("FFmpegTrimmer", "trimWithFFmpeg start $startStr duration $durationStr source=$sourceUrl")
        emitProgress(requestId, 5, "FFmpeg preparing…")

        // Build argument ARRAY with single-line-safe header flags only.
        // NEVER use -headers (needs \r\n which ffmpeg-kit's splitter breaks on).
        val args = mutableListOf<String>()
        args.add("-y")
        args.add("-user_agent"); args.add(userAgent)
        if (referer.isNotEmpty()) { args.add("-referer"); args.add(referer) }
        if (cookieArg.isNotEmpty()) { args.add("-cookies"); args.add(cookieArg) }
        args.add("-ss"); args.add(startStr)
        args.add("-i"); args.add(sourceUrl)
        args.add("-t"); args.add(durationStr)
        args.add("-map"); args.add("0:v:0?")
        args.add("-map"); args.add("0:a:0?")
        args.add("-c:v"); args.add("copy")
        args.add("-c:a"); args.add("aac")
        args.add("-ac"); args.add("2")
        args.add("-b:a"); args.add("128k")
        args.add("-movflags"); args.add("+faststart")
        args.add(tmpFile.absolutePath)
        Log.i("FFmpegTrimmer", "FFmpeg copy args: ${args.joinToString(" ")}")

        FFmpegKitConfig.enableStatisticsCallback(StatisticsCallback { stats ->
          try {
            val timeMs = stats.time
            val totalMs = (endMs - startMs).toLong()
            if (totalMs > 0 && timeMs > 0) {
              val pct = (10 + (80 * timeMs / totalMs).toInt()).coerceIn(10, 90)
              emitProgress(requestId, pct, "FFmpeg cutting…")
            }
          } catch (_: Exception) {}
        })
        val session = FFmpegKit.executeWithArguments(args.toTypedArray())
        val returnCode = session.returnCode
        if (ReturnCode.isSuccess(returnCode)) {
          Log.i("FFmpegTrimmer", "FFmpeg copy succeeded")
        } else {
          val logs = session.allLogsAsString ?: ""
          Log.w("FFmpegTrimmer", "FFmpeg copy failed code=$returnCode logs=${logs.take(2000)}")
          if (cancelled) throw Exception("Cancelled")
          emitProgress(requestId, 15, "FFmpeg re-encoding…")
          val argsRe = mutableListOf<String>()
          argsRe.add("-y")
          argsRe.add("-user_agent"); argsRe.add(userAgent)
          if (referer.isNotEmpty()) { argsRe.add("-referer"); argsRe.add(referer) }
          if (cookieArg.isNotEmpty()) { argsRe.add("-cookies"); argsRe.add(cookieArg) }
          argsRe.add("-ss"); argsRe.add(startStr)
          argsRe.add("-i"); argsRe.add(sourceUrl)
          argsRe.add("-t"); argsRe.add(durationStr)
          argsRe.add("-map"); argsRe.add("0:v:0?")
          argsRe.add("-map"); argsRe.add("0:a:0?")
          argsRe.add("-c:v"); argsRe.add("libx264")
          argsRe.add("-preset"); argsRe.add("ultrafast")
          argsRe.add("-crf"); argsRe.add("23")
          argsRe.add("-c:a"); argsRe.add("aac")
          argsRe.add("-ac"); argsRe.add("2")
          argsRe.add("-b:a"); argsRe.add("128k")
          argsRe.add("-movflags"); argsRe.add("+faststart")
          argsRe.add(tmpFile.absolutePath)
          Log.i("FFmpegTrimmer", "FFmpeg re-encode args: ${argsRe.joinToString(" ")}")
          val session2 = FFmpegKit.executeWithArguments(argsRe.toTypedArray())
          if (!ReturnCode.isSuccess(session2.returnCode)) {
            val logs2 = session2.allLogsAsString ?: ""
            Log.e("FFmpegTrimmer", "FFmpeg re-encode failed: ${logs2.take(3000)}")
            try { tmpFile.delete() } catch (_: Exception) {}
            promise.reject("FFMPEG_ERROR", "FFmpeg failed: ${session2.failStackTrace ?: logs2.take(500)}")
            return@execute
          }
        }
        if (cancelled) { try { tmpFile.delete() } catch (_: Exception) {}; promise.reject("FFMPEG_CANCELLED", "Cancelled"); return@execute }
        if (!tmpFile.exists() || tmpFile.length() < 5000) { try { tmpFile.delete() } catch (_: Exception) {}; promise.reject("FFMPEG_ERROR", "FFmpeg produced no output"); return@execute }
        emitProgress(requestId, 95, "Finalizing…")
        val finalized = tmpFile.renameTo(destFile) || run { try { tmpFile.copyTo(destFile, overwrite = true); tmpFile.delete(); true } catch (e: Exception) { false } }
        if (!finalized || !destFile.exists()) { promise.reject("FFMPEG_ERROR", "Failed to finalize"); return@execute }
        emitProgress(requestId, 100, "Done")
        val res = Arguments.createMap().apply {
          putBoolean("success", true)
          putString("uri", "file://${destFile.absolutePath}")
          putDouble("durationSec", durationSec)
          putDouble("size", destFile.length().toDouble())
          putBoolean("hasAudio", true)
          putDouble("anchorOffsetSec", 0.0)
        }
        Log.i("FFmpegTrimmer", "FFmpeg trim resolved size=${destFile.length()} duration=$durationSec")
        promise.resolve(res)
      } catch (e: Exception) {
        try { tmpFile?.delete() } catch (_: Exception) {}
        Log.e("FFmpegTrimmer", "FFmpeg trim error: ${e.message}", e)
        promise.reject("FFMPEG_EXCEPTION", e.message ?: "FFmpeg trim failed")
      } finally {
        try { FFmpegKitConfig.enableStatisticsCallback(null) } catch (_: Exception) {}
      }
    }
  }
}
