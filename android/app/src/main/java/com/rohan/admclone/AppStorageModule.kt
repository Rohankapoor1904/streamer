package com.rohan.admclone

import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.webkit.WebStorage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.util.concurrent.Executors

/**
 * Reports and manages the app's true on-device storage footprint.
 *
 * The in-app number previously under-reported vs. the Android OS "App Info"
 * page because it missed several locations the OS counts:
 *  - `Android/obb/<pkg>` (expansion files)
 *  - `Android/media/<pkg>` (media the app placed in its external media dir)
 *  - `noBackupFilesDir` (API 24+)
 *  - Gallery exports in public folders (Movies/Streamer, DCIM/Streamer,
 *    Downloads/ADM) and, on API 29+, media this app owns in MediaStore
 *  - the APK + native libraries themselves (exposed as `apkBytes` so the UI
 *    can show a full App-Info-style breakdown)
 *
 * `totalBytes` = data + external + media the OS attributes to this app.
 */
class AppStorageModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "AppStorage"

  private val executor = Executors.newSingleThreadExecutor()

  // ---------------------------------------------------------------------
  // Sizing helpers
  // ---------------------------------------------------------------------

  private fun getFolderSize(dir: File?): Long {
    if (dir == null || !dir.exists()) return 0L
    if (dir.isFile) return dir.length()
    var size = 0L
    val children = dir.listFiles() ?: return 0L
    for (child in children) {
      size += if (child.isDirectory) getFolderSize(child) else child.length()
    }
    return size
  }

  private fun getDataDir(): File = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
    reactContext.dataDir
  } else {
    @Suppress("DEPRECATION")
    reactContext.filesDir.parentFile ?: reactContext.filesDir
  }

  /**
   * Public folders this app writes gallery exports into (pre-scoped-storage
   * MediaStore saves, shared photo exports, etc.). Users see these as app
   * data even though they live in shared storage.
   */
  private fun getCustomMediaDirs(): List<File> {
    val dirs = ArrayList<File>()
    try {
      val publicRoot = Environment.getExternalStoragePublicDirectory(null)
      if (publicRoot != null) {
        dirs.add(File(publicRoot, Environment.DIRECTORY_DOWNLOADS + "/ADM"))
        dirs.add(File(publicRoot, Environment.DIRECTORY_MOVIES + "/Streamer"))
        dirs.add(File(publicRoot, Environment.DIRECTORY_DCIM + "/Streamer"))
        dirs.add(File(publicRoot, Environment.DIRECTORY_MOVIES + "/ADM"))
        dirs.add(File(publicRoot, Environment.DIRECTORY_PICTURES + "/Streamer"))
      }
    } catch (_: Exception) {}
    return dirs
  }

  private fun getFolderSizeExcluding(dir: File?, excludedCanonicalPaths: Set<String>): Long {
    if (dir == null || !dir.exists()) return 0L
    if (dir.isFile) {
      val path = try { dir.canonicalPath } catch (_: Exception) { dir.absolutePath }
      return if (excludedCanonicalPaths.contains(path)) 0L else dir.length()
    }
    var size = 0L
    val children = dir.listFiles() ?: return 0L
    for (child in children) {
      size += if (child.isDirectory) getFolderSizeExcluding(child, excludedCanonicalPaths) else {
        val path = try { child.canonicalPath } catch (_: Exception) { child.absolutePath }
        if (excludedCanonicalPaths.contains(path)) 0L else child.length()
      }
    }
    return size
  }

  /**
   * Total size and canonical file paths of MediaStore entries this app owns (API 29+ scoped storage).
   * Collecting the canonical paths prevents double-counting when walking custom media directories.
   */
  private fun queryOwnedMediaStoreInfo(): Pair<Long, Set<String>> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return 0L to emptySet()
    return try {
      var total = 0L
      val paths = HashSet<String>()
      val collections = listOf(
        MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL),
        MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
      )
      for (collection in collections) {
        @Suppress("DEPRECATION")
        val projection = arrayOf(MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATA)
        reactContext.contentResolver.query(
          collection,
          projection,
          "${MediaStore.MediaColumns.OWNER_PACKAGE_NAME}=?",
          arrayOf(reactContext.packageName),
          null
        )?.use { cursor ->
          val sizeIdx = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
          @Suppress("DEPRECATION")
          val dataIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATA)
          while (cursor.moveToNext()) {
            total += cursor.getLong(sizeIdx)
            if (dataIdx != -1) {
              val rawPath = cursor.getString(dataIdx)
              if (!rawPath.isNullOrBlank()) {
                val canonical = try { File(rawPath).canonicalPath } catch (_: Exception) { rawPath }
                paths.add(canonical)
              }
            }
          }
        }
      }
      total to paths
    } catch (e: Exception) {
      Log.w("AppStorage", "MediaStore owned-media query failed: ${e.message}")
      0L to emptySet()
    }
  }

  /** APK + native lib size, mirroring the OS "App size" component. */
  private fun getApkSize(): Long {
    return try {
      val ai = reactContext.packageManager.getApplicationInfo(reactContext.packageName, 0)
      var total = File(ai.sourceDir).length()
      total += getFolderSize(File(ai.nativeLibraryDir))
      total
    } catch (e: Exception) {
      0L
    }
  }

  // ---------------------------------------------------------------------
  // Deletion helpers
  // ---------------------------------------------------------------------

  private fun deleteDirectoryContents(dir: File?): Boolean {
    if (dir == null || !dir.exists() || !dir.isDirectory) return true
    var allDeleted = true
    val children = dir.listFiles() ?: return true
    for (child in children) {
      val deleted = if (child.isDirectory) {
        deleteDirectoryContents(child) && child.delete()
      } else {
        child.delete()
      }
      if (!deleted) allDeleted = false
    }
    return allDeleted
  }

  /** Deletes a directory's contents and returns how many bytes were freed. */
  private fun deleteAndMeasure(dir: File?): Long {
    if (dir == null || !dir.exists()) return 0L
    val before = getFolderSize(dir)
    deleteDirectoryContents(dir)
    val after = getFolderSize(dir)
    return (before - after).coerceAtLeast(0L)
  }

  // ---------------------------------------------------------------------
  // React methods
  // ---------------------------------------------------------------------

  @ReactMethod
  fun getTotalStorageSize(promise: Promise) {
    executor.execute {
      try {
        val dataDir = getDataDir()

        // 1. Entire internal data dir: cache, files, databases, webview, prefs.
        val internalTotal = getFolderSize(dataDir)

        // 2. App-specific external dirs on every volume:
        //    Android/data/<pkg> including files/, cache/, and noBackup.
        var externalTotal = 0L
        val visited = HashSet<String>()
        try {
          for (dir in reactContext.getExternalFilesDirs(null)) {
            if (dir != null) {
              val appExtRoot = dir.parentFile // .../Android/data/<pkg>
              if (appExtRoot != null && appExtRoot.exists() &&
                visited.add(appExtRoot.absolutePath)
              ) {
                externalTotal += getFolderSize(appExtRoot)
              }
            }
          }
        } catch (_: Exception) {}

        // 3. obb expansion files (Android/obb/<pkg>)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
          try {
            for (dir in reactContext.obbDirs) {
              externalTotal += getFolderSize(dir)
            }
          } catch (_: Exception) {}
        }

        // 4. Android/media/<pkg> — media saved by the app.
        var mediaDirTotal = 0L
        try {
          @Suppress("DEPRECATION")
          for (dir in reactContext.getExternalMediaDirs()) {
            if (dir != null && dir.exists()) mediaDirTotal += getFolderSize(dir)
          }
        } catch (_: Exception) {}

        // 6. MediaStore entries owned by this app (API 29+).
        val (ownedMediaStoreTotal, ownedMediaStorePaths) = queryOwnedMediaStoreInfo()

        // 5. Public gallery-export folders the app created, excluding paths already counted in MediaStore.
        var customMediaTotal = 0L
        for (dir in getCustomMediaDirs()) {
          customMediaTotal += getFolderSizeExcluding(dir, ownedMediaStorePaths)
        }

        val apkBytes = getApkSize()

        // Breakdown fields for the UI.
        val internalCache = getFolderSize(reactContext.cacheDir) +
          (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getFolderSize(reactContext.codeCacheDir)
          } else 0L)

        var externalCache = 0L
        try {
          for (dir in reactContext.externalCacheDirs) {
            if (dir != null && dir.exists()) externalCache += getFolderSize(dir)
          }
        } catch (_: Exception) {}

        val filesBytes = getFolderSize(reactContext.filesDir)

        val total = internalTotal + externalTotal + mediaDirTotal +
          customMediaTotal + ownedMediaStoreTotal

        val map = Arguments.createMap().apply {
          putDouble("internalCacheBytes", internalCache.toDouble())
          putDouble("externalCacheBytes", externalCache.toDouble())
          putDouble("internalFilesBytes", filesBytes.toDouble())
          putDouble("internalTotalBytes", internalTotal.toDouble())
          putDouble("externalTotalBytes", externalTotal.toDouble())
          putDouble("mediaDirBytes", mediaDirTotal.toDouble())
          putDouble("customClipsBytes", customMediaTotal.toDouble())
          putDouble("ownedMediaStoreBytes", ownedMediaStoreTotal.toDouble())
          putDouble("apkBytes", apkBytes.toDouble())
          putDouble("totalBytes", total.toDouble())
        }

        promise.resolve(map)
      } catch (e: Exception) {
        Log.e("AppStorage", "Failed to calculate total app storage: ${e.message}", e)
        promise.reject("STORAGE_ERROR", e.message ?: "Failed to calculate storage size")
      }
    }
  }

  @ReactMethod
  fun clearAppCache(includeClips: Boolean, promise: Promise) {
    executor.execute {
      try {
        var freedBytes = 0L
        var allDeleted = true

        // 1. Internal cache dirs (preserve noBackupFilesDir for WorkManager / internal DB state)
        freedBytes += deleteAndMeasure(reactContext.cacheDir)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
          freedBytes += deleteAndMeasure(reactContext.codeCacheDir)
        }

        // 2. External cache dirs (all volumes)
        try {
          for (dir in reactContext.externalCacheDirs) {
            if (dir != null && dir.exists()) {
              freedBytes += deleteAndMeasure(dir)
            }
          }
        } catch (_: Exception) {}

        // 3. Temp / streaming buffer entries inside filesDir
        try {
          val files = reactContext.filesDir.listFiles()
          if (files != null) {
            for (file in files) {
              val n = file.name
              if (n.startsWith("tmp_") || n.startsWith("cache_") ||
                n.endsWith(".tmp") || n.startsWith("hls_")
              ) {
                freedBytes += if (file.isDirectory) {
                  deleteAndMeasure(file)
                } else {
                  val sz = file.length()
                  if (file.delete()) sz else 0L
                }
              }
            }
          }
        } catch (_: Exception) {}

        // 4. Downloaded clips (user opted in via includeClips=true)
        if (includeClips) {
          freedBytes += deleteAndMeasure(File(reactContext.filesDir, "clips"))
        }

        // 5. WebView cache + WebStorage (UI-thread API)
        try {
          val dataDir = getDataDir()
          for (rel in listOf(
            "app_webview/Default/Cache",
            "app_webview/Default/GPUCache",
            "app_webview/Cache"
          )) {
            freedBytes += deleteAndMeasure(File(dataDir, rel))
          }
          reactContext.runOnUiQueueThread {
            try { WebStorage.getInstance().deleteAllData() } catch (_: Exception) {}
          }
        } catch (_: Exception) {}

        // 6. Torrent gateway cache (Node.js side clears its own dir too, but
        // sweep it natively in case the gateway isn't running).
        try {
          freedBytes += deleteAndMeasure(File(reactContext.cacheDir, "adm_torrent_cache"))
        } catch (_: Exception) {}

        promise.resolve(
          Arguments.createMap().apply {
            putBoolean("success", allDeleted)
            putDouble("freedBytes", freedBytes.toDouble())
          }
        )
      } catch (e: Exception) {
        Log.e("AppStorage", "Failed to clear app cache: ${e.message}", e)
        promise.reject("CLEAR_ERROR", e.message ?: "Failed to clear cache")
      }
    }
  }

  @ReactMethod
  fun saveToDownloads(sourcePath: String, filename: String, mimeType: String?, promise: Promise) {
    executor.execute {
      try {
        val rawClean = if (sourcePath.startsWith("file://")) sourcePath.substring(7) else sourcePath
        val cleanPath = try {
          val decoded = java.net.URLDecoder.decode(rawClean, "UTF-8")
          if (File(decoded).exists()) decoded else rawClean
        } catch (_: Exception) {
          rawClean
        }
        val sourceFile = File(cleanPath)
        if (!sourceFile.exists() || !sourceFile.canRead()) {
          promise.reject("FILE_NOT_FOUND", "Source file does not exist or cannot be read: $cleanPath")
          return@execute
        }

        // Sanitize filename to prevent Android MediaStore / filesystem IllegalArgumentExceptions on reserved characters
        val safeFilename = (if (filename.isNotBlank()) filename else "download.mp4").replace(Regex("[\\\\/:*?\"<>|]"), "_")

        val resolvedMime = mimeType ?: when {
          safeFilename.endsWith(".mp4", ignoreCase = true) -> "video/mp4"
          safeFilename.endsWith(".mkv", ignoreCase = true) -> "video/x-matroska"
          safeFilename.endsWith(".webm", ignoreCase = true) -> "video/webm"
          safeFilename.endsWith(".avi", ignoreCase = true) -> "video/x-msvideo"
          safeFilename.endsWith(".mov", ignoreCase = true) -> "video/quicktime"
          safeFilename.endsWith(".flv", ignoreCase = true) -> "video/x-flv"
          safeFilename.endsWith(".wmv", ignoreCase = true) -> "video/x-ms-wmv"
          safeFilename.endsWith(".mp3", ignoreCase = true) -> "audio/mpeg"
          safeFilename.endsWith(".m4a", ignoreCase = true) -> "audio/mp4"
          else -> "video/mp4"
        }

        var publicFilePath: String? = null
        var contentUriStr: String? = null

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          // Android 10+ (API 29+): Use MediaStore.Downloads for Scoped Storage compatibility
          try {
            val values = android.content.ContentValues().apply {
              put(MediaStore.MediaColumns.DISPLAY_NAME, safeFilename)
              put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
              // Android MediaStore REQUIRES RELATIVE_PATH to end with a trailing slash ('/')
              put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ADM/")
              put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val resolver = reactContext.contentResolver
            val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val itemUri = resolver.insert(collection, values)
              ?: throw java.io.IOException("Failed to create record in MediaStore.Downloads")

            try {
              val outStream = resolver.openOutputStream(itemUri)
                ?: throw java.io.IOException("Failed to open MediaStore output stream for $itemUri")
              outStream.use { os ->
                sourceFile.inputStream().use { inStream ->
                  inStream.copyTo(os, bufferSize = 128 * 1024)
                }
              }

              values.clear()
              values.put(MediaStore.MediaColumns.IS_PENDING, 0)
              resolver.update(itemUri, values, null, null)
            } catch (writeErr: Exception) {
              try { resolver.delete(itemUri, null, null) } catch (_: Exception) {}
              throw writeErr
            }

            contentUriStr = itemUri.toString()

            // Resolve exact filesystem path from MediaStore.MediaColumns.DATA
            try {
              resolver.query(itemUri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                  val dataIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATA)
                  if (dataIdx != -1) {
                    val actualPath = cursor.getString(dataIdx)
                    if (!actualPath.isNullOrEmpty()) {
                      publicFilePath = actualPath
                    }
                  }
                }
              }
            } catch (_: Exception) {}

            if (publicFilePath == null) {
              val publicFile = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                "ADM/$safeFilename"
              )
              publicFilePath = publicFile.absolutePath
            }

            // Scan with MediaScanner so both Downloads and Video Galleries detect it immediately
            try {
              android.media.MediaScannerConnection.scanFile(
                reactContext,
                arrayOf(publicFilePath),
                arrayOf(resolvedMime),
                null
              )
            } catch (_: Exception) {}
          } catch (mediaStoreErr: Exception) {
            Log.w("AppStorage", "MediaStore.Downloads insert failed, trying direct filesystem write to Download/ADM: ${mediaStoreErr.message}")
            val downloadsDir = File(
              Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
              "ADM"
            )
            if (!downloadsDir.exists()) {
              downloadsDir.mkdirs()
            }
            val destFile = File(downloadsDir, safeFilename)
            sourceFile.copyTo(destFile, overwrite = true)

            publicFilePath = destFile.absolutePath
            contentUriStr = "file://${destFile.absolutePath}"

            try {
              android.media.MediaScannerConnection.scanFile(
                reactContext,
                arrayOf(destFile.absolutePath),
                arrayOf(resolvedMime),
                null
              )
            } catch (_: Exception) {}
          }
        } else {
          // Android 9 and lower: Direct file copy to /storage/emulated/0/Download/ADM/
          val downloadsDir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "ADM"
          )
          if (!downloadsDir.exists()) {
            downloadsDir.mkdirs()
          }
          val destFile = File(downloadsDir, safeFilename)
          sourceFile.copyTo(destFile, overwrite = true)

          publicFilePath = destFile.absolutePath
          contentUriStr = "file://${destFile.absolutePath}"

          try {
            android.media.MediaScannerConnection.scanFile(
              reactContext,
              arrayOf(destFile.absolutePath),
              arrayOf(resolvedMime),
              null
            )
          } catch (_: Exception) {}
        }

        val map = Arguments.createMap().apply {
          putString("filePath", publicFilePath ?: "")
          putString("fileUri", if (publicFilePath != null) "file://$publicFilePath" else (contentUriStr ?: ""))
          putString("contentUri", contentUriStr ?: "")
          putBoolean("success", true)
        }

        promise.resolve(map)
      } catch (e: Exception) {
        Log.e("AppStorage", "saveToDownloads failed: ${e.message}", e)
        promise.reject("SAVE_FAILED", e.message ?: "Failed to save file to Downloads", e)
      }
    }
  }

  @ReactMethod
  fun deleteDownload(fileUriOrPath: String?, contentUriStr: String?, promise: Promise) {
    executor.execute {
      try {
        var deleted = false
        if (!contentUriStr.isNullOrBlank()) {
          try {
            val uri = android.net.Uri.parse(contentUriStr)
            val rows = reactContext.contentResolver.delete(uri, null, null)
            if (rows > 0) deleted = true
          } catch (_: Exception) {}
        }
        if (!fileUriOrPath.isNullOrBlank()) {
          try {
            val clean = if (fileUriOrPath.startsWith("file://")) fileUriOrPath.substring(7) else fileUriOrPath
            val f = File(clean)
            if (f.exists()) {
              if (f.delete()) deleted = true
            }
          } catch (_: Exception) {}
        }
        promise.resolve(deleted)
      } catch (e: Exception) {
        promise.resolve(false)
      }
    }
  }
}
