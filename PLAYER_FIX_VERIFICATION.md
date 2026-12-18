# Playback Stalling & Infinite Loading Fix Verification Bundle

- **Repository Root:** `d:\streamer\adm`
- **Base Commit (`HEAD`):** `8befee7 fixed know issues and add more transtions and stabilty`
- **Commit Status:** All playback fixes were applied cleanly to the working tree on top of `HEAD` (`8befee7`) without creating a new commit; several files in the repository also already contained pre-existing uncommitted working-tree changes prior to this fix (explicitly noted per file below).
- **Overall Result:** All 5 fix phases applied. All 5 verification checks (`node scripts/patch-vlc.js`, `npm run lint`, `npm run type-check`, `npm test`, and `:app:compileDebugKotlin`) exited with code `0`.

---

## 1. Git State & Change Summary

> [!NOTE]
> All fixes remain uncommitted on top of `HEAD` (`8befee7`). In `git status --short` and `git diff --stat`, the files `AGENTS.md`, `BRAIN.md`, `android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt`, `src/components/ProviderSandboxHost.js`, `src/lib/sandbox/generated/sandboxRuntime.generated.js`, `src/lib/sandbox/runtime/sandboxDocument.ts`, `src/lib/sandbox/sandboxBridge.js`, `src/utils/wafResolver.js`, and untracked `PLAYER_STREAM_AUDIT.md` were pre-existing uncommitted workspace files NOT modified by the playback fix.

### `git status --short`

```text
 M AGENTS.md
 M BRAIN.md
 M __tests__/unit/playerMidPlayBufferingVegaParity.test.js
 M __tests__/unit/playerPhase2Fixes.test.js
 M __tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
 M __tests__/unit/streamingEnginePhase3Fixes.test.js
 M __tests__/unit/torrentStreamerRangePrioritization.test.js
 M android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
 M android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt
 M nodejs-assets/nodejs-project/torrent-gateway.js
 M scripts/patch-vlc.js
 M src/components/InlineStreamList.js
 M src/components/ProviderSandboxHost.js
 M src/lib/sandbox/generated/sandboxRuntime.generated.js
 M src/lib/sandbox/runtime/sandboxDocument.ts
 M src/lib/sandbox/sandboxBridge.js
 M src/screens/PlayerScreen.js
 M src/screens/StreamListScreen.js
 M src/screens/player/playerHelpers.js
 M src/utils/addons.js
 M src/utils/localStreamProxy.js
 M src/utils/wafResolver.js
?? PLAYER_STREAM_AUDIT.md
?? __tests__/unit/playerAndSandboxConnectionResilience.test.js
```

### `git log -n 5 --oneline --stat`

```text
8befee7  fixed know issues and add more transtions and stabilty
 App.js                                             |  91 +--
 BRAIN.md                                           |  23 +
 __tests__/__mocks__/react-native-webview.js        |  16 +
 __tests__/unit/androidTvProviderResilience.test.js |   5 +-
 .../unit/animatedSheetModalAndTransitions.test.js  | 145 ++++
 __tests__/unit/brandedSplashMotion.test.js         |   4 +
 __tests__/unit/downloadContextFixes.test.js        | 584 +++++++++++++++
 __tests__/unit/moviePlotExpandFix.test.js          | 177 ++++-
 __tests__/unit/nativeGatewayStorageFixes.test.js   | 213 ++++++
 __tests__/unit/playerAndTrackFixes.test.js         | 833 +++++++++++++++++++++
 .../unit/playerMidPlayBufferingVegaParity.test.js  | 414 ++++++++++
 __tests__/unit/playerPhase2Fixes.test.js           |   6 +-
 .../unit/playerResetAspectAndSeekFixes.test.js     |   3 +-
 __tests__/unit/playerSeekLivenessDismissal.test.js |  11 +-
 .../unit/playerSeekLoopAndBufferingFixes.test.js   |   4 +-
 __tests__/unit/playerSeekStallLoopFix.test.js      |  17 +-
 .../playerStutterAndPrematureNextEpFixes.test.js   |   4 +-
 .../unit/providerSecurityAndServicesFixes.test.js  | 349 +++++++++
 __tests__/unit/subtitleCwAndClipFixes.test.js      | 528 +++++++++++++
 __tests__/unit/torrentStreamerCliEsm.test.js       |  56 ++
 .../torrentStreamerRangePrioritization.test.js     |   6 +-
 __tests__/unit/uiScreensFixes.test.js              | 759 +++++++++++++++++++
 __tests__/unit/videoClipService.test.js            |  35 +-
 android/app/build.gradle                           |  79 +-
 android/app/src/main/AndroidManifest.xml           |   2 +-
 .../java/com/rohan/admclone/AppStorageModule.kt    |  80 +-
 .../java/com/rohan/admclone/FFmpegTrimmerModule.kt | 404 ++++++++--
 .../com/rohan/admclone/ForegroundBridgeModule.kt   |  10 +-
 .../java/com/rohan/admclone/ForegroundService.kt   |  53 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   | 445 ++++++++---
 .../com/rohan/admclone/PictureInPictureModule.kt   |  41 +-
 .../java/com/rohan/admclone/SystemVolumeModule.kt  |  55 +-
 .../java/com/rohan/admclone/VideoTrimmerModule.kt  | 705 ++++++++++++-----
 assets/splash-star.png                             | Bin 0 -> 7722 bytes
 jest.config.js                                     |   3 +-
 nodejs-assets/nodejs-project/main.js               |  87 ++-
 nodejs-assets/nodejs-project/torrent-gateway.js    | 353 +++++----
 scripts/build-sandbox-runtime.mjs                  |   2 +-
 src/components/AnimatedSheetModal.js               | 216 ++++++
 src/components/AppUpdateModal.js                   |  20 +-
 src/components/BrandedSplash.js                    | 289 ++-----
 src/components/EmptyState.js                       |  64 +-
 src/components/ErrorLogsModal.js                   |  26 +-
 src/components/InlineStreamList.js                 |  75 +-
 src/components/ProviderSandboxHost.js              |   6 +-
 src/components/TopActorsSection.js                 | 174 +++--
 src/components/VideoTrimModal.js                   |  74 +-
 src/components/WafWebViewDialog.js                 |  37 +-
 src/context/DownloadContext.js                     | 363 +++++++--
 .../sandbox/generated/sandboxRuntime.generated.js  |   4 +-
 src/lib/sandbox/providerFetch.js                   | 248 +++---
 src/lib/sandbox/providerRpc.js                     |  44 +-
 src/lib/sandbox/runtime/sandboxDocument.ts         | 103 ++-
 src/lib/sandbox/runtime/sandboxWorker.ts           |   6 +
 src/lib/sandbox/urlGuard.js                        | 195 ++++-
 src/navigation/AppNavigator.js                     |  13 +-
 src/screens/AddonsScreen.js                        | 148 +++-
 src/screens/DiscoverScreen.js                      | 190 +++--
 src/screens/HomeScreen.js                          | 102 ++-
 src/screens/LibraryScreen.js                       | 101 ++-
 src/screens/MovieDetailsScreen.js                  | 316 ++++++--
 src/screens/OnboardingScreen.js                    |  76 +-
 src/screens/PlayerScreen.js                        | 755 ++++++++++++-------
 src/screens/SeeAllScreen.js                        |  18 +-
 src/screens/SettingsScreen.js                      |  96 ++-
 src/screens/StreamListScreen.js                    | 119 ++-
 src/screens/player/playerHelpers.js                | 101 ++-
 src/screens/player/usePlayerTracks.js              |  43 +-
 src/screens/player/useVideoSettings.js             |   7 +-
 src/utils/AppUpdateService.js                      |  45 +-
 src/utils/ExtensionManager.js                      | 141 ++--
 src/utils/GatewayReady.js                          |  36 +-
 src/utils/ProviderManager.js                       |  95 ++-
 src/utils/addons.js                                |  32 +-
 src/utils/backup.js                                |  21 +-
 src/utils/cinemeta.js                              |  44 +-
 src/utils/continueWatching.js                      | 164 ++--
 src/utils/episodeNotifications.js                  | 160 ++--
 src/utils/errorCapture.js                          |  22 +-
 src/utils/logger.js                                |  47 +-
 src/utils/permissions.js                           |  69 +-
 src/utils/playbackQuality.js                       |  12 +-
 src/utils/profiles.js                              |  64 +-
 src/utils/subtitleSearch.js                        |  12 +-
 src/utils/systemVolume.js                          |  31 +-
 src/utils/urlValidator.js                          |  43 +-
 src/utils/videoClipService.js                      | 125 ++--
 src/utils/wafResolver.js                           |  11 +-
 torrent-streamer.js                                | 248 +++++-
 89 files changed, 9779 insertions(+), 2274 deletions(-)
6b1e472  fix some player issues
 .../unit/discoverAndProviderPhase4Fixes.test.js    |  47 ++++++++++
 __tests__/unit/streamingEnginePhase3Fixes.test.js  |   4 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   |  10 ++-
 .../java/com/rohan/admclone/ProviderHttpModule.kt  |  13 ++-
 phase1_to_4.diff                                   | Bin 0 -> 494676 bytes
 src/navigation/AppNavigator.js                     |   6 +-
 src/screens/DiscoverScreen.js                      |  98 ++++++++++-----------
 src/screens/PlayerScreen.js                        |  21 +++--
 src/utils/ExtensionManager.js                      |   8 +-
 9 files changed, 141 insertions(+), 66 deletions(-)
6b4ff1e  fixed issues in app and potential issues
 BRAIN.md                                           | 105 +++
 __tests__/preservation/permissionRequest.test.js   |  10 +-
 .../unit/discoverAndProviderPhase4Fixes.test.js    | 236 +++++++
 __tests__/unit/discoverContinueWatching.test.js    |   1 +
 __tests__/unit/playerPhase2Fixes.test.js           | 379 +++++++++++
 __tests__/unit/playerQualityAudioCwFixes.test.js   |   2 +-
 __tests__/unit/playerSeekStallLoopFix.test.js      |  12 +-
 .../playerSingleLineAndDiscoverTabSwitch.test.js   |   6 +-
 ...layerStartAndEpisodeSwitchingRobustness.test.js |   4 +-
 __tests__/unit/startupPhase1Fixes.test.js          | 223 +++++++
 __tests__/unit/streamingEnginePhase3Fixes.test.js  | 125 ++++
 .../unit/wifiLoopbackAndTimeoutResilience.test.js  |  17 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   | 201 ++++--
 .../java/com/rohan/admclone/ProviderHttpModule.kt  | 117 +++-
 app.json                                           |   2 +-
 nodejs-assets/file.list                            |   2 -
 nodejs-assets/nodejs-project/sample-main.js        |  12 -
 nodejs-assets/nodejs-project/sample-package.json   |  12 -
 nodejs-assets/nodejs-project/torrent-gateway.js    | 344 ++++++----
 src/components/BrandedSplash.js                    |  94 ++-
 src/context/DownloadContext.js                     | 190 ++++--
 src/navigation/AppNavigator.js                     | 343 +++++-----
 src/screens/DiscoverScreen.js                      | 494 +++++++-------
 src/screens/PlayerScreen.js                        | 277 ++++++--
 src/screens/player/nextEpisodeHelpers.js           |   7 +-
 src/screens/player/playerHelpers.js                |  50 +-
 src/utils/ExtensionManager.js                      | 718 +++++++++++++--------
 src/utils/ProviderManager.js                       | 102 +--
 28 files changed, 2969 insertions(+), 1116 deletions(-)
48f2a3b fixed next epriode issues
 __tests__/unit/brandedSplashMotion.test.js         | 161 ++++
 __tests__/unit/episodeSwitchingLifecycle.test.js   | 463 ++++++++++
 .../unit/playerModalLockCwTransitionsFixes.test.js |   9 +-
 .../unit/playerResetAspectAndSeekFixes.test.js     | 608 +++++++++++++
 __tests__/unit/uiAuditEnhancements.test.js         |   7 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   | 159 +++-
 app.json                                           |   2 +-
 scripts/patch-vlc.js                               | 482 ++++++++++-
 src/components/BrandedSplash.js                    | 601 +++++++++----
 src/navigation/AppNavigator.js                     | 116 +--
 src/screens/PlayerScreen.js                        | 939 +++++++++++++++------
 src/screens/player/playerHelpers.js                | 191 ++++-
 src/screens/player/playerStyles.js                 |   1 +
 src/screens/player/useGatewayDeepScan.js           |   2 +-
 src/screens/player/usePlayerSubtitles.js           |  83 +-
 src/screens/player/usePlayerTracks.js              | 161 ++++
 src/screens/player/useVideoSettings.js             |  55 ++
 src/utils/playbackQuality.js                       |  33 +-
 18 files changed, 3459 insertions(+), 614 deletions(-)
beae36d  fixed some issues and fix player
 BRAIN.md                                           |  23 +
 __tests__/unit/moviePlotExpandFix.test.js          |  52 ++
 __tests__/unit/playerLoadingIntroCwFixes.test.js   |   8 +-
 .../playerStutterAndPrematureNextEpFixes.test.js   |   6 +-
 .../unit/seekDesyncAndNextEpisodeFixes.test.js     | 506 +++++++++++++++++++
 __tests__/unit/themeDesignSystemV9.test.js         | 230 +++++++++
 .../torrentStreamerRangePrioritization.test.js     | 417 +++++++++++++++
 __tests__/unit/uiAuditEnhancements.test.js         |   2 +-
 nodejs-assets/nodejs-project/torrent-gateway.js    |  33 +-
 src/components/AmbientGlow.js                      |   7 +-
 src/components/AppUpdateModal.js                   | 135 +++--
 src/components/EmptyState.js                       |   8 +-
 src/components/ErrorLogsModal.js                   |  12 +-
 src/components/GlassCard.js                        |  97 ++--
 src/components/GradientButton.js                   |  15 +-
 src/components/InlineStreamList.js                 | 192 ++++---
 src/components/SegmentedControl.js                 |   6 +-
 src/components/StatusChip.js                       |  14 +-
 src/components/TopActorsSection.js                 |  11 +-
 src/navigation/AppNavigator.js                     |  32 +-
 src/screens/AddonsScreen.js                        | 148 ++++--
 src/screens/CompletedScreen.js                     |  52 +-
 src/screens/DiscoverScreen.js                      |  77 +--
 src/screens/HomeScreen.js                          |  86 ++--
 src/screens/LibraryScreen.js                       |  87 ++--
 src/screens/MovieDetailsScreen.js                  | 121 ++++-
 src/screens/OnboardingScreen.js                    |  28 +-
 src/screens/PlayerScreen.js                        | 561 +++++++++++++--------
 src/screens/SeeAllScreen.js                        |  15 +-
 src/screens/SettingsScreen.js                      | 146 ++++--
 src/screens/StreamListScreen.js                    |  80 ++-
 src/screens/player/nextEpisodeHelpers.js           |  73 +++
 src/screens/player/playerHelpers.js                |  86 +++-
 src/styles/theme.js                                | 234 ++++++---
 src/utils/addons.js                                | 141 ++++--
 src/utils/playbackQuality.js                       |  85 +++-
 torrent-streamer.js                                | 292 +++++++++--
 37 files changed, 3240 insertions(+), 878 deletions(-)
```

### `git diff --stat`

```text
 AGENTS.md                                          |   2 +
 BRAIN.md                                           |  24 +
 .../unit/playerMidPlayBufferingVegaParity.test.js  |  12 +-
 __tests__/unit/playerPhase2Fixes.test.js           |   6 +-
 ...layerStartAndEpisodeSwitchingRobustness.test.js |   7 +-
 __tests__/unit/streamingEnginePhase3Fixes.test.js  |   9 +-
 .../torrentStreamerRangePrioritization.test.js     |   2 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   | 813 +++++++++++++++++----
 .../java/com/rohan/admclone/ProviderHttpModule.kt  |  52 ++
 nodejs-assets/nodejs-project/torrent-gateway.js    | 141 +++-
 scripts/patch-vlc.js                               |  76 +-
 src/components/InlineStreamList.js                 |   2 +-
 src/components/ProviderSandboxHost.js              |  25 +-
 .../sandbox/generated/sandboxRuntime.generated.js  |   2 +-
 src/lib/sandbox/runtime/sandboxDocument.ts         | 134 +++-
 src/lib/sandbox/sandboxBridge.js                   |  37 +-
 src/screens/PlayerScreen.js                        | 233 ++++--
 src/screens/StreamListScreen.js                    |   2 +-
 src/screens/player/playerHelpers.js                | 114 ++-
 src/utils/addons.js                                |  35 +-
 src/utils/localStreamProxy.js                      |  11 +-
 src/utils/wafResolver.js                           |   2 +-
 22 files changed, 1426 insertions(+), 315 deletions(-)
```


---

## 2. Exact Git Diff of All Modified Fix Files

### `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`

*Note: This file had pre-existing uncommitted working-tree edits prior to the playback fix; the unified diff below reflects all changes relative to `HEAD` (`8befee7`).*

```diff
diff --git a/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt b/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
index eea7ff9..4e17d83 100644
--- a/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
+++ b/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
@@ -1,7 +1,12 @@
 package com.rohan.admclone
 
 import android.content.Context
+import android.net.ConnectivityManager
+import android.net.Network
+import android.net.NetworkCapabilities
 import android.net.wifi.WifiManager
+import android.os.Build
+import android.util.Base64
 import com.facebook.react.ReactPackage
 import com.facebook.react.bridge.NativeModule
 import com.facebook.react.bridge.Promise
@@ -15,6 +20,7 @@ import okhttp3.Call
 import okhttp3.ConnectionPool
 import okhttp3.Dispatcher
 import okhttp3.Dns
+import okhttp3.HttpUrl
 import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
 import okhttp3.OkHttpClient
 import okhttp3.Protocol
@@ -41,6 +47,7 @@ import java.util.concurrent.TimeUnit
 import java.util.concurrent.TimeoutException
 import java.util.concurrent.atomic.AtomicBoolean
 import java.util.concurrent.atomic.AtomicInteger
+import java.util.concurrent.atomic.AtomicLong
 
 /**
  * Local loopback HTTP proxy for libVLC progressive HTTP/HTTPS streams.
@@ -61,11 +68,14 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         private const val MAX_URL_STATES = 64
         private const val MAX_CONNECTIONS = 4
         private const val WORKER_POOL_THREADS = 12
-        private const val SLOW_BYTES_PER_SECOND = 1_800_000L
+        private const val MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 3
+        private const val STALE_LARGE_STREAM_NANOS = 2_000_000_000L
+        private const val SLOW_BYTES_PER_SECOND = 650_000L
+        private const val SEVERELY_STARVED_BYTES_PER_SECOND = 300_000L
         private const val MEASURE_MIN_NANOS = 2_000_000_000L
         private const val MEASURE_MIN_BYTES = 512L * 1024L
         private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
-        private const val FIRST_CHUNK_BYTES = 512 * 1024
+        private const val FIRST_CHUNK_BYTES = 256 * 1024
         private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
         private const val IO_BUFFER_BYTES = 128 * 1024
         private const val OUTPUT_BUFFER_BYTES = 64 * 1024
@@ -76,6 +86,10 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
         private const val HOST_LIMIT_RECOVERY_NANOS = 60_000_000_000L
         private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L
+        private const val DNS_CACHE_TTL_NANOS = 45_000_000_000L
+        private const val MAX_DNS_CACHE_ENTRIES = 128
+        private const val MAX_HLS_MANIFEST_BYTES = 8 * 1024 * 1024
+        private val HLS_URI_ATTR_REGEX = Regex("""URI="([^"]+)"""")
 
         private val HOP_BY_HOP_REQUEST_HEADERS = setOf(
             "host", "connection", "keep-alive", "proxy-authenticate",
@@ -95,11 +109,20 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         @Volatile var unsuitable: Boolean = false
         @Volatile var unsuitableAtNs: Long = 0L
         @Volatile var requiresBoundedRanges: Boolean = false
+        @Volatile var boundedChunkBytes: Long = MAX_CHUNK_BYTES.toLong()
         @Volatile var rangeUnsupported: Boolean = false
         @Volatile var totalLength: Long = -1L
         @Volatile var contentType: String = "video/mp4"
+        @Volatile var resolvedUrl: String? = null
     }
 
+    private class ActiveStreamHandle(
+        val cancelled: AtomicBoolean,
+        val lastWriteAtNs: AtomicLong = AtomicLong(System.nanoTime())
+    )
+
+    private class ParallelFallbackException(message: String) : IOException(message)
+
     private sealed class ReadAheadItem {
         class Data(val bytes: ByteArray) : ReadAheadItem()
         class UpgradeParallel(val nextPos: Long) : ReadAheadItem()
@@ -107,12 +130,15 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         object Eof : ReadAheadItem()
     }
 
-    private class BufferedFlushTracker {
+    private class BufferedFlushTracker(
+        private val onClientWrite: (() -> Unit)? = null
+    ) {
         private var firstWriteFlushed = false
         private var unflushedBytes = 0
 
         fun writeAndMaybeFlush(output: OutputStream, buffer: ByteArray, length: Int) {
             output.write(buffer, 0, length)
+            onClientWrite?.invoke()
             unflushedBytes += length
             if (!firstWriteFlushed || length < FLUSH_SMALL_READ_BYTES || unflushedBytes >= OUTPUT_BUFFER_BYTES) {
                 output.flush()
@@ -129,11 +155,21 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
 
     private val streams = LinkedHashMap<String, StreamEntry>(16, 0.75f, true)
     private val urlStates = LinkedHashMap<String, UrlProbeState>(MAX_URL_STATES, 0.75f, true)
-    private val activeLargeStreams = ConcurrentHashMap<String, AtomicBoolean>()
+    private val activeLargeStreams = ConcurrentHashMap<String, MutableList<ActiveStreamHandle>>()
     private val hostLimits = ConcurrentHashMap<String, AtomicInteger>()
     private val hostLimitDroppedAt = ConcurrentHashMap<String, Long>()
     private val wifiLockGuard = Any()
     @Volatile private var highPerfWifiLock: WifiManager.WifiLock? = null
+    @Volatile private var jsWifiLockRequested: Boolean = false
+
+    private data class DnsCacheEntry(
+        val addresses: List<InetAddress>,
+        val resolvedAtNs: Long
+    )
+    private val dnsCache = ConcurrentHashMap<String, DnsCacheEntry>()
+    private val proxyClientInitialized = AtomicBoolean(false)
+    private val proxyConnectionPool = ConnectionPool(16, 30, TimeUnit.SECONDS)
+    @Volatile private var registeredNetworkCallback: ConnectivityManager.NetworkCallback? = null
 
     private val serverLock = Any()
     @Volatile private var serverSocket: ServerSocket? = null
@@ -148,19 +184,51 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         Thread(r, "AdmStreamProxyWorker").apply { isDaemon = true }
     }
 
-    // Prefer IPv4 first on Wi-Fi networks where IPv6 routes are throttled/stalled,
-    // keeping IPv6 addresses immediately behind as fallback.
+    private fun hasActiveIpv4Route(): Boolean {
+        return try {
+            val cm = reactApplicationContext.applicationContext
+                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
+            val net = cm.activeNetwork ?: return true
+            val lp = cm.getLinkProperties(net) ?: return true
+            lp.linkAddresses.any { la ->
+                val addr = la.address
+                addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress
+            }
+        } catch (_: Throwable) {
+            true
+        }
+    }
+
+    // Prefer IPv4 first when active interface has IPv4 (avoiding broken Wi-Fi IPv6 routes),
+    // while flipping to IPv6 first on IPv6-only networks and caching results for 45s.
     private val ipv4PreferredDns = object : Dns {
         override fun lookup(hostname: String): List<InetAddress> {
+            val key = hostname.lowercase(Locale.US)
+            val nowNs = System.nanoTime()
+            val cached = dnsCache[key]
+            if (cached != null && (nowNs - cached.resolvedAtNs) < DNS_CACHE_TTL_NANOS) {
+                return cached.addresses
+            }
             val all = Dns.SYSTEM.lookup(hostname)
-            if (all.size <= 1) return all
-            val v4 = ArrayList<InetAddress>(all.size)
-            val v6 = ArrayList<InetAddress>(all.size)
-            for (addr in all) {
-                if (addr is Inet4Address) v4.add(addr) else v6.add(addr)
+            val ordered = if (all.size <= 1) {
+                all
+            } else {
+                val v4 = ArrayList<InetAddress>(all.size)
+                val v6 = ArrayList<InetAddress>(all.size)
+                for (addr in all) {
+                    if (addr is Inet4Address) v4.add(addr) else v6.add(addr)
+                }
+                when {
+                    v4.isEmpty() || v6.isEmpty() -> all
+                    hasActiveIpv4Route() -> v4 + v6
+                    else -> v6 + v4
+                }
+            }
+            if (dnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
+                dnsCache.clear()
             }
-            if (v4.isEmpty() || v6.isEmpty()) return all
-            return v4 + v6
+            dnsCache[key] = DnsCacheEntry(ordered, nowNs)
+            return ordered
         }
     }
 
@@ -193,6 +261,35 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         }
     }
 
+    private fun isSameHost(urlA: String, urlB: String): Boolean {
+        val hostA = urlA.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return false
+        val hostB = urlB.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: return false
+        return hostA == hostB
+    }
+
+    private fun resolveRequestTarget(entry: StreamEntry, urlState: UrlProbeState): Pair<String, Map<String, String>> {
+        val resolved = urlState.resolvedUrl
+        if (resolved.isNullOrBlank() || resolved == entry.url) {
+            return entry.url to entry.headers
+        }
+        if (isSameHost(entry.url, resolved)) {
+            return resolved to entry.headers
+        }
+        val filteredHeaders = entry.headers.filterKeys { key ->
+            val lower = key.lowercase(Locale.US)
+            lower != "authorization" && lower != "cookie"
+        }
+        return resolved to filteredHeaders
+    }
+
+    private fun rememberResolvedUrl(entry: StreamEntry, urlState: UrlProbeState, response: okhttp3.Response) {
+        if (!response.isSuccessful && response.code != 206) return
+        val finalUrl = response.request.url.toString()
+        if (finalUrl.isNotBlank() && finalUrl != entry.url) {
+            urlState.resolvedUrl = finalUrl
+        }
+    }
+
     private fun markUnsuitable(urlState: UrlProbeState) {
         urlState.unsuitableAtNs = System.nanoTime()
         urlState.unsuitable = true
@@ -210,15 +307,62 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         return true
     }
 
+    private fun registerNetworkCallbackIfNeeded() {
+        if (registeredNetworkCallback != null) return
+        try {
+            val cm = reactApplicationContext.applicationContext
+                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
+            val cb = object : ConnectivityManager.NetworkCallback() {
+                override fun onAvailable(network: Network) {
+                    evictNetworkPools()
+                }
+                override fun onLost(network: Network) {
+                    evictNetworkPools()
+                }
+                override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
+                    if (!networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
+                        dnsCache.clear()
+                    }
+                }
+            }
+            cm.registerDefaultNetworkCallback(cb)
+            registeredNetworkCallback = cb
+        } catch (_: Throwable) {
+        }
+    }
+
+    private fun unregisterNetworkCallback() {
+        val cb = registeredNetworkCallback ?: return
+        registeredNetworkCallback = null
+        try {
+            val cm = reactApplicationContext.applicationContext
+                .getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
+            cm.unregisterNetworkCallback(cb)
+        } catch (_: Throwable) {
+        }
+    }
+
+    private fun evictNetworkPools() {
+        dnsCache.clear()
+        if (proxyClientInitialized.get()) {
+            try {
+                proxyConnectionPool.evictAll()
+            } catch (_: Throwable) {
+            }
+        }
+    }
+
     private val httpClient: OkHttpClient by lazy {
+        proxyClientInitialized.set(true)
+        registerNetworkCallbackIfNeeded()
         OkHttpClientProvider.getOkHttpClient().newBuilder()
             .dispatcher(buildProxyDispatcher())
-            .connectionPool(ConnectionPool(24, 5, TimeUnit.MINUTES))
+            .connectionPool(proxyConnectionPool)
             .dns(ipv4PreferredDns)
-            .connectTimeout(15, TimeUnit.SECONDS)
-            .readTimeout(45, TimeUnit.SECONDS)
-            .writeTimeout(30, TimeUnit.SECONDS)
-            .pingInterval(20, TimeUnit.SECONDS)
+            .connectTimeout(8, TimeUnit.SECONDS)
+            .readTimeout(30, TimeUnit.SECONDS)
+            .writeTimeout(15, TimeUnit.SECONDS)
+            .pingInterval(10, TimeUnit.SECONDS)
             .followRedirects(true)
             .followSslRedirects(true)
             .retryOnConnectionFailure(true)
@@ -239,8 +383,13 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 if (highPerfWifiLock == null) {
                     val wm = reactApplicationContext.applicationContext
                         .getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
-                    @Suppress("DEPRECATION")
-                    val lock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AdmStreamProxyWifiLock")
+                    val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
+                        WifiManager.WIFI_MODE_FULL_LOW_LATENCY
+                    } else {
+                        @Suppress("DEPRECATION")
+                        WifiManager.WIFI_MODE_FULL_HIGH_PERF
+                    }
+                    val lock = wm.createWifiLock(lockMode, "AdmStreamProxyWifiLock")
                     lock.setReferenceCounted(false)
                     highPerfWifiLock = lock
                 }
@@ -263,9 +412,25 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         }
     }
 
+    @ReactMethod
+    fun setStreamingWifiLock(enabled: Boolean) {
+        jsWifiLockRequested = enabled
+        if (enabled) {
+            registerNetworkCallbackIfNeeded()
+            acquireHighPerfWifiLock()
+        } else {
+            val noActiveStreams = synchronized(streams) { streams.isEmpty() }
+            if (noActiveStreams) {
+                releaseWifiLock()
+            }
+        }
+    }
+
     override fun getName(): String = "LocalStreamProxyModule"
 
     override fun invalidate() {
+        unregisterNetworkCallback()
+        dnsCache.clear()
         stopServer()
         connectionExecutor.shutdownNow()
         workerExecutor.shutdownNow()
@@ -334,14 +499,19 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             proxyUrlOrId.trim()
         }
         if (key.isNotEmpty()) {
-            activeLargeStreams.remove(key)?.set(true)
+            activeLargeStreams.remove(key)?.let { handles ->
+                synchronized(handles) {
+                    handles.forEach { it.cancelled.set(true) }
+                    handles.clear()
+                }
+            }
             var removedEntry: StreamEntry? = null
             val isEmptyAfter = synchronized(streams) {
                 removedEntry = streams.remove(key)
                 streams.isEmpty()
             }
             removedEntry?.let { removeUrlStateIfUnused(it.url) }
-            if (isEmptyAfter) {
+            if (isEmptyAfter && !jsWifiLockRequested) {
                 releaseWifiLock()
             }
         }
@@ -385,11 +555,17 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             serverSocket = null
             serverPort = -1
         }
-        activeLargeStreams.values.forEach { it.set(true) }
+        activeLargeStreams.values.forEach { handles ->
+            synchronized(handles) {
+                handles.forEach { it.cancelled.set(true) }
+                handles.clear()
+            }
+        }
         activeLargeStreams.clear()
         synchronized(streams) {
             streams.clear()
         }
+        jsWifiLockRequested = false
         releaseWifiLock()
         synchronized(urlStates) {
             urlStates.clear()
@@ -406,6 +582,198 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         return hostOnly == "127.0.0.1" || hostOnly == "localhost" || hostOnly == "::1" || hostOnly == "[::1]"
     }
 
+    private fun isLikelyHlsUrl(url: String): Boolean {
+        val path = url.substringBefore('?').lowercase(Locale.US)
+        return path.endsWith(".m3u8")
+    }
+
+    private fun isHlsManifestResponse(finalUrl: HttpUrl, contentType: String): Boolean {
+        val ctLower = contentType.lowercase(Locale.US)
+        if (ctLower.contains("mpegurl")) return true
+        return finalUrl.encodedPath.lowercase(Locale.US).endsWith(".m3u8")
+    }
+
+    private fun extractQueryParam(query: String, key: String): String? {
+        if (query.isEmpty()) return null
+        for (pair in query.split('&')) {
+            val eq = pair.indexOf('=')
+            val k = if (eq >= 0) pair.substring(0, eq) else pair
+            if (k == key && eq >= 0) {
+                return pair.substring(eq + 1)
+            }
+        }
+        return null
+    }
+
+    private fun decodeBase64Url(encoded: String?): String? {
+        if (encoded.isNullOrBlank()) return null
+        return try {
+            val bytes = Base64.decode(encoded, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
+            String(bytes, Charsets.UTF_8)
+        } catch (_: Throwable) {
+            null
+        }
+    }
+
+    private fun encodeHlsProxyUrl(entry: StreamEntry, resolvedUrl: HttpUrl): String {
+        val b64 = Base64.encodeToString(
+            resolvedUrl.toString().toByteArray(Charsets.UTF_8),
+            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
+        )
+        return "http://127.0.0.1:$serverPort$PATH_PREFIX$authToken/${entry.id}/hls?u=$b64"
+    }
+
+    private fun rewriteHlsManifest(manifestText: String, baseUrl: HttpUrl, entry: StreamEntry): String {
+        val out = StringBuilder(manifestText.length + 512)
+        val lines = manifestText.split('\n')
+        for (i in lines.indices) {
+            val line = lines[i].trimEnd('\r')
+            val trimmed = line.trim()
+            if (trimmed.isEmpty()) {
+                out.append('\n')
+                continue
+            }
+            if (trimmed.startsWith('#')) {
+                val rewrittenTag = HLS_URI_ATTR_REGEX.replace(line) { match ->
+                    val rawAttrUri = match.groupValues[1]
+                    val resolved = baseUrl.resolve(rawAttrUri)
+                    if (resolved != null && (resolved.scheme == "http" || resolved.scheme == "https")) {
+                        "URI=\"${encodeHlsProxyUrl(entry, resolved)}\""
+                    } else {
+                        match.value
+                    }
+                }
+                out.append(rewrittenTag).append('\n')
+            } else {
+                val resolved = baseUrl.resolve(trimmed)
+                if (resolved != null && (resolved.scheme == "http" || resolved.scheme == "https")) {
+                    out.append(encodeHlsProxyUrl(entry, resolved)).append('\n')
+                } else {
+                    out.append(line).append('\n')
+                }
+            }
+        }
+        return out.toString()
+    }
+
+    private fun buildHlsTargetHeaders(entry: StreamEntry, targetUrl: String): Map<String, String> {
+        if (isSameHost(entry.url, targetUrl)) {
+            return entry.headers
+        }
+        return entry.headers.filterKeys { key ->
+            val lower = key.lowercase(Locale.US)
+            lower != "authorization" && lower != "cookie"
+        }
+    }
+
+    private fun readBoundedBytes(stream: InputStream, maxBytes: Int): ByteArray {
+        val baos = ByteArrayOutputStream(8192)
+        val buf = ByteArray(16 * 1024)
+        var total = 0
+        while (true) {
+            val read = stream.read(buf)
+            if (read < 0) break
+            if (read == 0) continue
+            total += read
+            if (total > maxBytes) {
+                throw IOException("HLS manifest exceeded $maxBytes bytes")
+            }
+            baos.write(buf, 0, read)
+        }
+        return baos.toByteArray()
+    }
+
+    private fun serveHlsManifestResponse(output: OutputStream, entry: StreamEntry, res: okhttp3.Response) {
+        val body = res.body
+        val rawBytes = if (body != null) readBoundedBytes(body.byteStream(), MAX_HLS_MANIFEST_BYTES) else ByteArray(0)
+        val rawText = String(rawBytes, Charsets.UTF_8)
+        val payloadBytes = if (rawText.trimStart().startsWith("#EXTM3U")) {
+            rewriteHlsManifest(rawText, res.request.url, entry).toByteArray(Charsets.UTF_8)
+        } else {
+            rawBytes
+        }
+        val outType = if (rawText.trimStart().startsWith("#EXTM3U")) {
+            "application/vnd.apple.mpegurl; charset=utf-8"
+        } else {
+            res.header("Content-Type") ?: "application/octet-stream"
+        }
+        val hdr = "HTTP/1.1 200 OK\r\n" +
+            "Content-Type: $outType\r\n" +
+            "Content-Length: ${payloadBytes.size}\r\n" +
+            "Accept-Ranges: none\r\n" +
+            "Cache-Control: no-cache\r\n" +
+            "Connection: close\r\n\r\n"
+        output.write(hdr.toByteArray(Charsets.US_ASCII))
+        if (payloadBytes.isNotEmpty()) {
+            output.write(payloadBytes)
+        }
+        output.flush()
+    }
+
+    private fun proxyHlsTarget(
+        socket: Socket,
+        output: OutputStream,
+        entry: StreamEntry,
+        targetUrl: String,
+        method: String,
+        rangeHeader: String?
+    ) {
+        val headers = buildHlsTargetHeaders(entry, targetUrl)
+        var lastIo: IOException? = null
+        for (attempt in 1..2) {
+            val req = buildUpstreamRequest(targetUrl, headers, method, rangeHeader)
+            val call = httpClient.newCall(req)
+            try {
+                call.execute().use { res ->
+                    val status = res.code
+                    val ct = res.header("Content-Type") ?: "video/mp2t"
+                    if (method == "GET" && status in 200..299 && rangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
+                        serveHlsManifestResponse(output, entry, res)
+                        return
+                    }
+                    val body = res.body
+                    val respLen = body?.contentLength() ?: -1L
+                    val crHeader = res.header("Content-Range")
+                    val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
+                    writeResponseHeaders(
+                        output = output,
+                        status = status,
+                        contentType = ct,
+                        start = 0L,
+                        endInclusive = -1L,
+                        totalLength = -1L,
+                        contentLength = respLen,
+                        acceptRanges = acceptRanges,
+                        rawContentRange = if (status == 206) crHeader else null
+                    )
+                    if (method == "HEAD" || body == null || status >= 400) {
+                        return
+                    }
+                    val stream = body.byteStream()
+                    val buffer = ByteArray(IO_BUFFER_BYTES)
+                    val flushTracker = BufferedFlushTracker()
+                    while (!socket.isClosed && !socket.isOutputShutdown) {
+                        val read = stream.read(buffer)
+                        if (read < 0) break
+                        if (read == 0) continue
+                        flushTracker.writeAndMaybeFlush(output, buffer, read)
+                    }
+                    output.flush()
+                    return
+                }
+            } catch (ioe: IOException) {
+                lastIo = ioe
+                try { call.cancel() } catch (_: Throwable) {}
+                if (attempt == 1 && !socket.isClosed) {
+                    proxyConnectionPool.evictAll()
+                    continue
+                }
+                throw ioe
+            }
+        }
+        if (lastIo != null) throw lastIo
+    }
+
     private fun handleClientSocket(socket: Socket) {
         try {
             socket.use { sock ->
@@ -416,7 +784,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 val parts = requestLine.split(' ')
                 if (parts.size < 2) return
                 val method = parts[0].uppercase(Locale.US)
-                val rawPath = parts[1].substringBefore('?')
+                val fullTarget = parts[1]
+                val rawPath = fullTarget.substringBefore('?')
+                val rawQuery = fullTarget.substringAfter('?', "")
 
                 val reqHeaders = HashMap<String, String>()
                 while (true) {
@@ -428,6 +798,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                             line.substring(colon + 1).trim()
                     }
                 }
+                // Timeout applies only while reading HTTP request headers; a paused
+                // playback socket must not trigger SocketTimeoutException mid-pause.
+                try { sock.soTimeout = 0 } catch (_: Throwable) {}
 
                 if (!isValidLoopbackHost(reqHeaders["host"])) {
                     writeSimpleError(output, 403, "Forbidden")
@@ -466,6 +839,17 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 }
 
                 val rangeHeader = reqHeaders["range"]
+                if (segs.size >= 3 && segs[2] == "hls") {
+                    val encodedTarget = extractQueryParam(rawQuery, "u")
+                    val decodedUrl = decodeBase64Url(encodedTarget)
+                    val parsedTarget = decodedUrl?.toHttpUrlOrNull()
+                    if (parsedTarget == null || (parsedTarget.scheme != "http" && parsedTarget.scheme != "https")) {
+                        writeSimpleError(output, 400, "Invalid HLS target")
+                        return
+                    }
+                    proxyHlsTarget(sock, output, entry, parsedTarget.toString(), method, rangeHeader)
+                    return
+                }
                 proxyStreamRequest(sock, output, entry, method, rangeHeader)
             }
         } catch (_: Throwable) {
@@ -568,6 +952,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         rawRangeHeader: String?
     ) {
         val cancelled = AtomicBoolean(false)
+        val streamHandle = ActiveStreamHandle(cancelled)
         val urlState = getOrCreateUrlState(entry.url)
         val (reqStart, reqEnd) = parseRangeHeader(rawRangeHeader, urlState.totalLength)
         val remainingEstimate = if (reqEnd != null) {
@@ -578,10 +963,29 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             Long.MAX_VALUE
         }
         val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
-        if (isLargeStreamRequest) {
-            val prev = activeLargeStreams.put(entry.id, cancelled)
-            if (prev != null && prev !== cancelled) {
-                prev.set(true)
+        val handles = if (isLargeStreamRequest) {
+            activeLargeStreams.computeIfAbsent(entry.id) { mutableListOf() }
+        } else {
+            null
+        }
+        if (handles != null) {
+            val nowNs = System.nanoTime()
+            synchronized(handles) {
+                val iter = handles.iterator()
+                while (iter.hasNext()) {
+                    val h = iter.next()
+                    if (h.cancelled.get()) {
+                        iter.remove()
+                    } else if (handles.size >= 2 && (nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
+                        h.cancelled.set(true)
+                        iter.remove()
+                    }
+                }
+                while (handles.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
+                    val oldest = handles.removeAt(0)
+                    oldest.cancelled.set(true)
+                }
+                handles.add(streamHandle)
             }
         }
         try {
@@ -594,11 +998,17 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 urlState = urlState,
                 reqStart = reqStart,
                 reqEnd = reqEnd,
-                cancelled = cancelled
+                cancelled = cancelled,
+                streamHandle = streamHandle
             )
         } finally {
-            if (isLargeStreamRequest) {
-                activeLargeStreams.remove(entry.id, cancelled)
+            if (handles != null) {
+                synchronized(handles) {
+                    handles.remove(streamHandle)
+                    if (handles.isEmpty()) {
+                        activeLargeStreams.remove(entry.id, handles)
+                    }
+                }
             }
         }
     }
@@ -612,8 +1022,10 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         urlState: UrlProbeState,
         reqStart: Long,
         reqEnd: Long?,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        streamHandle: ActiveStreamHandle
     ) {
+        val touchClientWrite: () -> Unit = { streamHandle.lastWriteAtNs.set(System.nanoTime()) }
         // If a previous open already detected slow single-socket throttling on this URL,
         // start large range requests in parallel right away.
         val limit = hostLimitFor(entry.url).get()
@@ -641,7 +1053,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     totalLength = urlState.totalLength,
                     contentLength = remaining
                 )
-                var wroteParallel = false
+                touchClientWrite()
+                val parallelCursor = AtomicLong(reqStart)
+                val socketWriteFailed = AtomicBoolean(false)
                 try {
                     streamParallelChunks(
                         socket = socket,
@@ -651,20 +1065,26 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                         endInclusive = endInclusive,
                         urlState = urlState,
                         cancelled = cancelled,
-                        onBeforeFirstWrite = { wroteParallel = true }
+                        deliveredPos = parallelCursor,
+                        socketWriteFailed = socketWriteFailed,
+                        onBeforeFirstWrite = touchClientWrite,
+                        onClientWrite = touchClientWrite
                     )
                     return
                 } catch (t: Throwable) {
-                    if (cancelled.get() || socket.isClosed || wroteParallel) {
+                    if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                         if (!socket.isClosed && !cancelled.get()) {
                             markUnsuitable(urlState)
                         }
                         if (t is IOException) throw t
                         throw IOException("Parallel stream failed", t)
                     }
-                    // First parallel chunk failed before any bytes were sent — fall back to single-socket Range.
+                    // Recover seamlessly from the exact last byte flushed to VLC instead of dropping the socket.
                     markUnsuitable(urlState)
-                    streamSingleRangeFallback(socket, output, entry, reqStart, endInclusive, cancelled)
+                    val resumePos = parallelCursor.get()
+                    if (resumePos <= endInclusive) {
+                        streamSingleRangeFallback(socket, output, entry, resumePos, endInclusive, cancelled, urlState, touchClientWrite)
+                    }
                     return
                 }
             }
@@ -678,35 +1098,47 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     totalLength = urlState.totalLength,
                     contentLength = remaining
                 )
+                touchClientWrite()
                 streamBoundedChunks(
                     socket = socket,
                     output = output,
                     entry = entry,
                     startPos = reqStart,
                     endInclusive = endInclusive,
-                    cancelled = cancelled
+                    cancelled = cancelled,
+                    urlState = urlState,
+                    onClientWrite = touchClientWrite
                 )
                 return
             }
         }
 
-        // Initial request: ask for the requested range (or full stream from 0- if none)
-        val effectiveRange = rawRangeHeader ?: if (method == "GET") "bytes=0-" else null
+        // Initial request: ask for the requested range (or full stream from 0- if non-HLS GET)
+        val (initUrl, initHeaders) = resolveRequestTarget(entry, urlState)
+        val effectiveRange = rawRangeHeader ?: if (method == "GET" && !isLikelyHlsUrl(initUrl)) "bytes=0-" else null
         var call: Call? = null
         var headersSent = false
         try {
-            val req = buildUpstreamRequest(entry.url, entry.headers, method, effectiveRange)
+            val req = buildUpstreamRequest(initUrl, initHeaders, method, effectiveRange)
             call = httpClient.newCall(req)
             var response = call.execute()
+            if ((response.code == 401 || response.code == 403 || response.code == 404 || response.code == 410) && initUrl != entry.url) {
+                response.close()
+                urlState.resolvedUrl = null
+                val retryReq = buildUpstreamRequest(entry.url, entry.headers, method, effectiveRange)
+                call = httpClient.newCall(retryReq)
+                response = call.execute()
+            }
             var probedBoundedOnOpen = false
 
             // Vega RangeFallback parity: if open-ended bytes=0- is rejected with 403, probe
             // bounded Range first so seeks stay range-capable; only drop Range if bounded fails too.
             if (response.code == 403 && effectiveRange == "bytes=0-") {
                 response.close()
+                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                 val boundedReq = buildUpstreamRequest(
-                    entry.url,
-                    entry.headers,
+                    targetUrl,
+                    targetHeaders,
                     method,
                     "bytes=0-${MAX_CHUNK_BYTES - 1}"
                 )
@@ -716,13 +1148,14 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     probedBoundedOnOpen = true
                 } else if (response.code == 403) {
                     response.close()
-                    val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, method, null)
+                    val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, null)
                     call = httpClient.newCall(fallbackReq)
                     response = call.execute()
                 }
             } else if (response.code == 403 && effectiveRange == null) {
                 response.close()
-                val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, method, "bytes=0-${MAX_CHUNK_BYTES - 1}")
+                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
+                val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, "bytes=0-${MAX_CHUNK_BYTES - 1}")
                 call = httpClient.newCall(fallbackReq)
                 response = call.execute()
                 if (response.code == 206) {
@@ -731,8 +1164,15 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             }
 
             response.use { res ->
+                rememberResolvedUrl(entry, urlState, res)
                 val status = res.code
                 val ct = res.header("Content-Type") ?: "video/mp4"
+                if (method == "GET" && status in 200..299 && rawRangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
+                    urlState.contentType = "application/vnd.apple.mpegurl"
+                    headersSent = true
+                    serveHlsManifestResponse(output, entry, res)
+                    return
+                }
                 urlState.contentType = ct
                 val body = res.body
                 val respLen = body?.contentLength() ?: -1L
@@ -823,11 +1263,24 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     writeRangeNotSatisfiable(output, totalLength)
                     return
                 }
+                val expectedRequestedLen = if (computedEnd >= reqStart) (computedEnd - reqStart + 1) else -1L
+                val unexpectedBounded206 =
+                    status == 206 &&
+                    totalLength > reqStart &&
+                    respLen > 0 &&
+                    expectedRequestedLen > 0 &&
+                    respLen < expectedRequestedLen
+                if ((probedBoundedOnOpen || unexpectedBounded206) && status == 206 && totalLength > 0 && respLen > 0) {
+                    urlState.requiresBoundedRanges = true
+                    urlState.boundedChunkBytes = respLen.coerceIn(FIRST_CHUNK_BYTES.toLong(), 8L * 1024L * 1024L)
+                }
                 val outLength = when {
-                    (probedBoundedOnOpen || urlState.requiresBoundedRanges) && totalLength > reqStart && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
-                    rawEndClamped && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
+                    totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
+                    status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
+                    (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
+                    rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
                     respLen >= 0 -> respLen
-                    computedEnd >= reqStart -> (computedEnd - reqStart + 1)
+                    expectedRequestedLen > 0 -> expectedRequestedLen
                     else -> -1L
                 }
 
@@ -844,14 +1297,16 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     totalLength = totalLength,
                     contentLength = outLength,
                     acceptRanges = acceptRanges,
-                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
+                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !unexpectedBounded206 && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
                 )
                 headersSent = true
+                touchClientWrite()
 
                 if (method == "HEAD" || body == null || status >= 400) {
                     return
                 }
 
+                val streamEnd = if (outLength > 0) (reqStart + outLength - 1) else computedEnd
                 val upgradePos = streamSingleWithReadAhead(
                     socket = socket,
                     output = output,
@@ -859,51 +1314,55 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     initialCall = call,
                     initialResponse = res,
                     startPos = reqStart,
-                    computedEnd = computedEnd,
+                    computedEnd = streamEnd,
                     totalLength = totalLength,
                     contentType = ct,
                     acceptRanges = acceptRanges,
                     urlState = urlState,
-                    cancelled = cancelled
+                    cancelled = cancelled,
+                    onClientWrite = touchClientWrite
                 )
-                if (upgradePos != null && !cancelled.get() && !socket.isClosed && computedEnd >= upgradePos) {
-                    var wroteParallel = false
+                if (upgradePos != null && !cancelled.get() && !socket.isClosed && streamEnd >= upgradePos) {
                     val parallelCancel = AtomicBoolean(false)
+                    val parallelCursor = AtomicLong(upgradePos)
+                    val socketWriteFailed = AtomicBoolean(false)
                     try {
                         streamParallelChunks(
                             socket = socket,
                             output = output,
                             entry = entry,
                             startPos = upgradePos,
-                            endInclusive = computedEnd,
+                            endInclusive = streamEnd,
                             urlState = urlState,
                             cancelled = parallelCancel,
                             parentCancelled = cancelled,
+                            deliveredPos = parallelCursor,
+                            socketWriteFailed = socketWriteFailed,
                             onBeforeFirstWrite = {
-                                wroteParallel = true
                                 urlState.parallel = true
+                                touchClientWrite()
                                 output.flush()
-                            }
+                            },
+                            onClientWrite = touchClientWrite
                         )
                         return
                     } catch (t: Throwable) {
-                        if (wroteParallel || cancelled.get() || socket.isClosed) {
+                        if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                             if (!socket.isClosed && !cancelled.get()) {
                                 markUnsuitable(urlState)
                             }
                             if (t is IOException) throw t
                             throw IOException("Parallel upgrade stream failed", t)
                         }
-                        // Parallel upgrade failed before sending any bytes: continue seamlessly
-                        // from upgradePos on a fresh single-socket Range request without dropping VLC.
+                        // Recover seamlessly from the last byte delivered to VLC on a single Range socket.
                         markUnsuitable(urlState)
-                        streamSingleRangeFallback(socket, output, entry, upgradePos, computedEnd, cancelled)
+                        val resumePos = parallelCursor.get()
+                        if (resumePos <= streamEnd) {
+                            streamSingleRangeFallback(socket, output, entry, resumePos, streamEnd, cancelled, urlState, touchClientWrite)
+                        }
                         return
                     }
                 }
-                if (urlState.requiresBoundedRanges && computedEnd >= reqStart && !cancelled.get() && !socket.isClosed) {
-                    // Initial bounded probe ended at MAX_CHUNK_BYTES; remaining bytes streamed cleanly if needed.
-                }
                 output.flush()
             }
         } catch (ioe: IOException) {
@@ -940,7 +1399,8 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         contentType: String,
         acceptRanges: Boolean,
         urlState: UrlProbeState,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        onClientWrite: (() -> Unit)? = null
     ): Long? {
         val queue = LinkedBlockingQueue<ReadAheadItem>(READ_AHEAD_MAX_CHUNKS)
         val producerCancelled = AtomicBoolean(false)
@@ -963,31 +1423,43 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             var producerPos = startPos
             var measuredBytes = 0L
             var activeReadNanos = 0L
+            var consecutiveSlowWindows = 0
             var reconnects = 0
             var terminalSent = false
             val buffer = ByteArray(IO_BUFFER_BYTES)
 
             try {
-                while (!isStopped()) {
+                while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                     val resp = activeResp
                     if (resp == null) {
+                        val boundedCap = minOf(MAX_CHUNK_BYTES.toLong(), urlState.boundedChunkBytes)
                         val rangeSpec = if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
-                            val chunkEnd = minOf(computedEnd, producerPos + MAX_CHUNK_BYTES - 1)
+                            val chunkEnd = minOf(computedEnd, producerPos + boundedCap - 1)
                             "bytes=$producerPos-$chunkEnd"
                         } else if (computedEnd >= producerPos) {
                             "bytes=$producerPos-$computedEnd"
                         } else {
                             "bytes=$producerPos-"
                         }
-                        val req = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
+                        val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
+                        val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", rangeSpec)
                         val nextCall = httpClient.newCall(req)
                         activeCallRef.set(nextCall)
-                        val nextResp = nextCall.execute()
+                        var nextResp = nextCall.execute()
+                        if ((nextResp.code == 401 || nextResp.code == 403 || nextResp.code == 404 || nextResp.code == 410) && targetUrl != entry.url) {
+                            nextResp.close()
+                            urlState.resolvedUrl = null
+                            val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
+                            val fallbackCall = httpClient.newCall(fallbackReq)
+                            activeCallRef.set(fallbackCall)
+                            nextResp = fallbackCall.execute()
+                        }
                         if (nextResp.code != 206 && !(producerPos == 0L && nextResp.code == 200)) {
                             val code = nextResp.code
                             nextResp.close()
                             throw IOException("Upstream reconnect failed with status $code")
                         }
+                        rememberResolvedUrl(entry, urlState, nextResp)
                         activeResp = nextResp
                         continue
                     }
@@ -996,7 +1468,10 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     if (bodyStream == null) {
                         resp.close()
                         activeResp = null
-                        if (!acceptRanges || totalLength <= 0 || computedEnd < producerPos || reconnects >= MAX_UPSTREAM_RECONNECTS) {
+                        if (reconnects >= MAX_UPSTREAM_RECONNECTS || computedEnd < producerPos || (!urlState.requiresBoundedRanges && (!acceptRanges || totalLength <= 0))) {
+                            if (computedEnd >= producerPos && totalLength > 0) {
+                                throw IOException("Empty body while streaming range ($producerPos/$computedEnd)")
+                            }
                             break
                         }
                         reconnects += 1
@@ -1004,23 +1479,34 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     }
 
                     var shouldReconnect = false
+                    var boundedChunkContinue = false
                     var pendingError: IOException? = null
                     try {
-                        while (!isStopped()) {
+                        while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
+                            val maxRead = if (computedEnd >= 0) {
+                                minOf(buffer.size.toLong(), computedEnd - producerPos + 1).toInt()
+                            } else {
+                                buffer.size
+                            }
+                            if (maxRead <= 0) break
+
+                            // Measure strictly upstream network read() latency (excluding queue backpressure).
                             val readStartNs = System.nanoTime()
-                            val read = bodyStream.read(buffer)
+                            val read = bodyStream.read(buffer, 0, maxRead)
                             val readElapsedNs = System.nanoTime() - readStartNs
                             if (read < 0) {
-                                // Check whether upstream closed early before reaching computedEnd
                                 if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
-                                    shouldReconnect = true
+                                    boundedChunkContinue = true
                                 } else if (
                                     acceptRanges &&
                                     totalLength > 0 &&
-                                    computedEnd >= producerPos &&
-                                    reconnects < MAX_UPSTREAM_RECONNECTS
+                                    computedEnd >= producerPos
                                 ) {
-                                    shouldReconnect = true
+                                    if (reconnects < MAX_UPSTREAM_RECONNECTS) {
+                                        shouldReconnect = true
+                                    } else {
+                                        pendingError = IOException("Upstream truncated early at $producerPos of $computedEnd")
+                                    }
                                 }
                                 break
                             }
@@ -1031,22 +1517,38 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                                 return@submit
                             }
                             producerPos += read
-                            measuredBytes += read
-                            activeReadNanos += readElapsedNs
                             reconnects = 0
 
+                            if (queue.size <= 4) {
+                                measuredBytes += read
+                                activeReadNanos += readElapsedNs
+                            } else {
+                                measuredBytes = 0L
+                                activeReadNanos = 0L
+                                consecutiveSlowWindows = 0
+                            }
+
+                            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                             val canUpgradeNow =
                                 !isUnsuitable(urlState) &&
                                     !urlState.requiresBoundedRanges &&
                                     acceptRanges &&
                                     totalLength > 0 &&
                                     isMediaStreamSuitableForParallel(contentType, totalLength) &&
+                                    computedEnd >= producerPos &&
                                     (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
-                                    hostLimitFor(entry.url).get() > 1
+                                    hostLimitFor(hostKeyUrl).get() > 1
 
                             if (canUpgradeNow && measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) {
                                 val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
-                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
+                                val bufferHeadroomLow = queue.size <= 4
+                                val severelyStarved = bytesPerSec < SEVERELY_STARVED_BYTES_PER_SECOND && queue.size <= 2
+                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && bufferHeadroomLow) {
+                                    consecutiveSlowWindows += 1
+                                } else {
+                                    consecutiveSlowWindows = 0
+                                }
+                                if ((consecutiveSlowWindows >= 3 || severelyStarved) && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
                                     try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                                     terminalSent = enqueueItem(ReadAheadItem.UpgradeParallel(producerPos))
                                     return@submit
@@ -1069,6 +1571,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     if (pendingError != null) {
                         throw pendingError
                     }
+                    if (boundedChunkContinue && !isStopped()) {
+                        continue
+                    }
                     if (shouldReconnect && !isStopped()) {
                         if (!urlState.requiresBoundedRanges) {
                             reconnects += 1
@@ -1094,7 +1599,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             }
         }
 
-        val flushTracker = BufferedFlushTracker()
+        val flushTracker = BufferedFlushTracker(onClientWrite)
         try {
             while (!cancelled.get() && !socket.isClosed && !socket.isOutputShutdown) {
                 val item = queue.poll(250, TimeUnit.MILLISECONDS)
@@ -1189,21 +1694,33 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         entry: StreamEntry,
         startPos: Long,
         endInclusive: Long,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        urlState: UrlProbeState? = null,
+        onClientWrite: (() -> Unit)? = null
     ) {
         var cursor = startPos
         val buffer = ByteArray(IO_BUFFER_BYTES)
-        val flushTracker = BufferedFlushTracker()
+        val flushTracker = BufferedFlushTracker(onClientWrite)
+        val chunkCap = urlState?.boundedChunkBytes?.let { minOf(MAX_CHUNK_BYTES.toLong(), it) } ?: MAX_CHUNK_BYTES.toLong()
         while (cursor <= endInclusive && !cancelled.get() && !socket.isClosed) {
-            val chunkEnd = minOf(endInclusive, cursor + MAX_CHUNK_BYTES - 1)
-            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$cursor-$chunkEnd")
-            val call = httpClient.newCall(req)
+            val chunkEnd = minOf(endInclusive, cursor + chunkCap - 1)
+            val (targetUrl, targetHeaders) = if (urlState != null) resolveRequestTarget(entry, urlState) else (entry.url to entry.headers)
+            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$cursor-$chunkEnd")
+            var call = httpClient.newCall(req)
             try {
-                call.execute().use { res ->
-                    if (res.code != 206) {
-                        throw IOException("Bounded range chunk failed with status ${res.code}")
+                var res = call.execute()
+                if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && urlState != null && targetUrl != entry.url) {
+                    res.close()
+                    urlState.resolvedUrl = null
+                    call = httpClient.newCall(buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$cursor-$chunkEnd"))
+                    res = call.execute()
+                }
+                res.use { activeRes ->
+                    if (activeRes.code != 206) {
+                        throw IOException("Bounded range chunk failed with status ${activeRes.code}")
                     }
-                    val stream = res.body?.byteStream() ?: throw IOException("Empty bounded chunk body")
+                    if (urlState != null) rememberResolvedUrl(entry, urlState, activeRes)
+                    val stream = activeRes.body?.byteStream() ?: throw IOException("Empty bounded chunk body")
                     var remainingInChunk = chunkEnd - cursor + 1
                     while (remainingInChunk > 0 && !cancelled.get() && !socket.isClosed) {
                         val toRead = minOf(remainingInChunk, buffer.size.toLong()).toInt()
@@ -1242,16 +1759,12 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         return atom
     }
 
-    private fun lowerHostLimit(url: String): Int {
+    private fun disableParallelForHost(url: String, urlState: UrlProbeState) {
         val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
-        val atom = hostLimitFor(url)
+        val atom = hostLimits.getOrPut(host) { AtomicInteger(MAX_CONNECTIONS) }
+        atom.set(1)
         hostLimitDroppedAt[host] = System.nanoTime()
-        while (true) {
-            val cur = atom.get()
-            if (cur <= 1) return 1
-            val next = maxOf(1, cur / 2)
-            if (atom.compareAndSet(cur, next)) return next
-        }
+        markUnsuitable(urlState)
     }
 
     private fun streamSingleRangeFallback(
@@ -1260,24 +1773,49 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         entry: StreamEntry,
         startPos: Long,
         endInclusive: Long,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        urlState: UrlProbeState? = null,
+        onClientWrite: (() -> Unit)? = null
     ) {
         var cursor = startPos
         var reconnects = 0
         val buffer = ByteArray(IO_BUFFER_BYTES)
-        val flushTracker = BufferedFlushTracker()
-        while (!cancelled.get() && !socket.isClosed) {
-            val rangeSpec = if (endInclusive >= cursor) "bytes=$cursor-$endInclusive" else "bytes=$cursor-"
-            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
-            val call = httpClient.newCall(req)
+        val flushTracker = BufferedFlushTracker(onClientWrite)
+        while (!cancelled.get() && !socket.isClosed && (endInclusive < 0 || cursor <= endInclusive)) {
+            val boundedCap = urlState?.boundedChunkBytes?.let { minOf(MAX_CHUNK_BYTES.toLong(), it) } ?: MAX_CHUNK_BYTES.toLong()
+            val rangeSpec = if (urlState?.requiresBoundedRanges == true && endInclusive >= cursor) {
+                val chunkEnd = minOf(endInclusive, cursor + boundedCap - 1)
+                "bytes=$cursor-$chunkEnd"
+            } else if (endInclusive >= cursor) {
+                "bytes=$cursor-$endInclusive"
+            } else {
+                "bytes=$cursor-"
+            }
+            val (targetUrl, targetHeaders) = if (urlState != null) resolveRequestTarget(entry, urlState) else (entry.url to entry.headers)
+            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", rangeSpec)
+            var call = httpClient.newCall(req)
             try {
-                call.execute().use { res ->
-                    if (res.code != 206 && !(cursor == 0L && res.code == 200)) {
-                        throw IOException("Fallback range failed with status ${res.code}")
+                var res = call.execute()
+                if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && urlState != null && targetUrl != entry.url) {
+                    res.close()
+                    urlState.resolvedUrl = null
+                    call = httpClient.newCall(buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec))
+                    res = call.execute()
+                }
+                res.use { activeRes ->
+                    if (activeRes.code != 206 && !(cursor == 0L && activeRes.code == 200)) {
+                        throw IOException("Fallback range failed with status ${activeRes.code}")
                     }
-                    val stream = res.body?.byteStream() ?: throw IOException("Empty fallback body")
-                    while (!cancelled.get() && !socket.isClosed) {
-                        val read = stream.read(buffer)
+                    if (urlState != null) rememberResolvedUrl(entry, urlState, activeRes)
+                    val stream = activeRes.body?.byteStream() ?: throw IOException("Empty fallback body")
+                    while (!cancelled.get() && !socket.isClosed && (endInclusive < 0 || cursor <= endInclusive)) {
+                        val toRead = if (endInclusive >= 0) {
+                            minOf(buffer.size.toLong(), endInclusive - cursor + 1).toInt()
+                        } else {
+                            buffer.size
+                        }
+                        if (toRead <= 0) break
+                        val read = stream.read(buffer, 0, toRead)
                         if (read < 0) break
                         if (read == 0) continue
                         flushTracker.writeAndMaybeFlush(output, buffer, read)
@@ -1289,6 +1827,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     output.flush()
                     return
                 }
+                if (urlState?.requiresBoundedRanges == true) {
+                    continue
+                }
                 if (reconnects >= MAX_UPSTREAM_RECONNECTS) {
                     throw IOException("Fallback range truncated at $cursor of $endInclusive")
                 }
@@ -1315,9 +1856,13 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         urlState: UrlProbeState,
         cancelled: AtomicBoolean,
         parentCancelled: AtomicBoolean? = null,
-        onBeforeFirstWrite: (() -> Unit)? = null
+        deliveredPos: AtomicLong? = null,
+        socketWriteFailed: AtomicBoolean? = null,
+        onBeforeFirstWrite: (() -> Unit)? = null,
+        onClientWrite: (() -> Unit)? = null
     ) {
         if (startPos > endInclusive) return
+        deliveredPos?.set(startPos)
         val inFlightCalls = ConcurrentHashMap.newKeySet<Call>()
         val futures = ArrayDeque<Future<ByteArray>>()
         var nextChunkStart = startPos
@@ -1342,7 +1887,8 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         try {
             // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
             // with concurrent Range bursts before the first chunk succeeds.
-            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(entry.url).get()))
+            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
+            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(hostKeyUrl).get()))
             for (i in 0 until initialConcurrency) {
                 submitNextChunk()
             }
@@ -1359,19 +1905,31 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     }
                 }
                 if (bytes == null || isAborted()) break
-                if (!firstWriteDone) {
-                    firstWriteDone = true
-                    onBeforeFirstWrite?.invoke()
+                try {
+                    if (!firstWriteDone) {
+                        firstWriteDone = true
+                        onBeforeFirstWrite?.invoke()
+                    }
+                    output.write(bytes)
+                    onClientWrite?.invoke()
+                    output.flush()
+                    deliveredPos?.addAndGet(bytes.size.toLong())
+                } catch (writeErr: IOException) {
+                    socketWriteFailed?.set(true)
+                    throw writeErr
                 }
-                output.write(bytes)
-                output.flush()
                 // Keep sliding window topped up only while host hasn't been throttled to 1
-                val limit = maxOf(1, hostLimitFor(entry.url).get())
+                val limit = maxOf(1, hostLimitFor(resolveRequestTarget(entry, urlState).first).get())
                 while (futures.size < limit && nextChunkStart <= endInclusive) {
                     submitNextChunk()
                 }
             }
-            output.flush()
+            try {
+                output.flush()
+            } catch (writeErr: IOException) {
+                socketWriteFailed?.set(true)
+                throw writeErr
+            }
         } catch (t: Throwable) {
             cancelled.set(true)
             throw t
@@ -1396,15 +1954,19 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         fun isReqCancelled(): Boolean = cancelled.get() || (parentCancelled?.get() == true)
         for (attempt in 1..MAX_CHUNK_ATTEMPTS) {
             if (isReqCancelled()) throw IOException("Proxy request cancelled")
-            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$start-$end")
+            val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
+            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$start-$end")
             val call = parallelHttpClient.newCall(req)
             inFlightCalls.add(call)
             try {
                 call.execute().use { res ->
-                    if (res.code == 429 || res.code == 503) {
-                        lowerHostLimit(entry.url)
-                        Thread.sleep(300L * attempt)
-                        throw IOException("Upstream rate limited (${res.code})")
+                    if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && targetUrl != entry.url) {
+                        urlState.resolvedUrl = null
+                        throw IOException("Resolved CDN URL rejected (${res.code}), retrying origin")
+                    }
+                    if (res.code == 429 || res.code == 503 || res.code == 403) {
+                        disableParallelForHost(targetUrl, urlState)
+                        throw ParallelFallbackException("Upstream rejected parallel chunk (${res.code})")
                     }
                     if (res.code != 206) {
                         if (res.code == 200) {
@@ -1412,6 +1974,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                         }
                         throw IOException("Unexpected range status ${res.code}")
                     }
+                    rememberResolvedUrl(entry, urlState, res)
                     val body = res.body ?: throw IOException("Empty chunk body")
                     val bytes = body.bytes()
                     if (bytes.size < expectedLen) {
@@ -1422,6 +1985,8 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     }
                     return bytes
                 }
+            } catch (pfe: ParallelFallbackException) {
+                throw pfe
             } catch (e: IOException) {
                 lastErr = e
                 if (isReqCancelled()) throw e
```

### `src/utils/localStreamProxy.js`

```diff
diff --git a/src/utils/localStreamProxy.js b/src/utils/localStreamProxy.js
index 7bf5132..d947d2b 100644
--- a/src/utils/localStreamProxy.js
+++ b/src/utils/localStreamProxy.js
@@ -5,22 +5,23 @@ const PROXY_PATH_SEGMENT = '/local-stream-proxy/';
 export const isLocalProxyUrl = (rawUrl) =>
   typeof rawUrl === 'string' && rawUrl.includes(PROXY_PATH_SEGMENT);
 
-const shouldProxyUrl = (rawUrl) => {
+export const shouldProxyUrl = (rawUrl) => {
   if (!rawUrl || typeof rawUrl !== 'string') return false;
   const trimmed = rawUrl.trim();
   if (!/^https?:\/\//i.test(trimmed)) return false;
-  // Already proxied, loopback (torrent gateway), or playlist manifest (relative segments).
+  // Already proxied, loopback (torrent gateway), or DASH (.mpd) manifest.
+  // HLS (.m3u8 / /playlist) routes through LocalStreamProxyModule's manifest rewriter.
   if (isLocalProxyUrl(trimmed)) return false;
   if (/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(trimmed)) return false;
-  if (/\.m3u8(?:$|\?)|\.mpd(?:$|\?)|\/playlist\b/i.test(trimmed)) return false;
+  if (/\.mpd(?:$|\?)/i.test(trimmed)) return false;
   return true;
 };
 
 /**
- * Registers a progressive HTTP/HTTPS video URL with the native OkHttp parallel-range proxy
+ * Registers a progressive HTTP/HTTPS or HLS video URL with the native OkHttp proxy
  * so libVLC receives custom headers (Origin, Authorization, Cookie, Referer) over a pooled
  * connection and multi-connection Range throughput when single sockets are throttled.
- * Falls back to the original URL when unavailable (iOS, Jest, HLS, or loopback gateway).
+ * Falls back to the original URL when unavailable (iOS, Jest, DASH, or loopback gateway).
  */
 export const registerProxiedStream = async (url, headers = null) => {
   if (Platform.OS !== 'android' || !shouldProxyUrl(url)) {
```

### `src/utils/addons.js`

```diff
diff --git a/src/utils/addons.js b/src/utils/addons.js
index cbb90ad..7e3a48b 100644
--- a/src/utils/addons.js
+++ b/src/utils/addons.js
@@ -348,6 +348,19 @@ export const extractBaseMediaId = (id) => {
     return str;
 };
 
+const mergeAddonStreamHeaders = (stream) => {
+    const proxyHeaders = stream?.behaviorHints?.proxyHeaders?.request;
+    const directHeaders = stream?.headers;
+    const hasProxyHeaders = Boolean(proxyHeaders && typeof proxyHeaders === 'object' && !Array.isArray(proxyHeaders));
+    const hasDirectHeaders = Boolean(directHeaders && typeof directHeaders === 'object' && !Array.isArray(directHeaders));
+    if (!hasProxyHeaders && !hasDirectHeaders) return undefined;
+    const merged = {
+        ...(hasProxyHeaders ? proxyHeaders : {}),
+        ...(hasDirectHeaders ? directHeaders : {}),
+    };
+    return Object.keys(merged).length > 0 ? merged : undefined;
+};
+
 export const fetchStreamsFromAddon = async (addon, type, id, season, episode, signal) => {
     // Hoist queryId and cacheKey before the try block so the outer catch can
     // safely call inflightRequests.delete(cacheKey) without a ReferenceError.
@@ -385,7 +398,12 @@ export const fetchStreamsFromAddon = async (addon, type, id, season, episode, si
                 gatewayIp: addon?.gatewayIp,
                 signal,
             });
-            const normalized = Array.isArray(streams) ? streams : [];
+            const normalized = Array.isArray(streams)
+                ? streams.map((stream) => {
+                    const normalizedHeaders = mergeAddonStreamHeaders(stream);
+                    return normalizedHeaders ? { ...stream, headers: normalizedHeaders } : stream;
+                })
+                : [];
             if (normalized.length > 0 && !signal?.aborted) {
                 setCachedResponse(cacheKey, normalized);
             }
@@ -551,10 +569,14 @@ export const fetchStreamsFromAddon = async (addon, type, id, season, episode, si
             });
 
             // Tag every playable stream with the addon name so the UI can tab/filter them.
-            const mappedStreams = parsedStreams.map((stream, idx) => ({
-                ...stream,
-                addonName: addon.name,
-                addonId: addon.id,
+            const mappedStreams = parsedStreams.map((stream, idx) => {
+                const normalizedHeaders = mergeAddonStreamHeaders(stream);
+
+                return {
+                    ...stream,
+                    ...(normalizedHeaders ? { headers: normalizedHeaders } : {}),
+                    addonName: addon.name,
+                    addonId: addon.id,
                 // Preserve the original order this stream appears in the addon's response.
                 addonOrder: idx,
                 title: stream.title || stream.description || 'Unknown Stream',
@@ -579,7 +601,8 @@ export const fetchStreamsFromAddon = async (addon, type, id, season, episode, si
                 isCached: !!(stream.behaviorHints?.cached),
                 seeders: extractSeeders(stream.title || stream.description || ''),
                 debridTag: extractDebridProvider(stream.name || ''),
-            }));
+                };
+            });
 
             if (mappedStreams.length > 0) {
                 setCachedResponse(cacheKey, mappedStreams);
```

### `src/screens/StreamListScreen.js`

```diff
diff --git a/src/screens/StreamListScreen.js b/src/screens/StreamListScreen.js
index 72069a8..e6e15b9 100644
--- a/src/screens/StreamListScreen.js
+++ b/src/screens/StreamListScreen.js
@@ -1253,7 +1253,7 @@ const StreamListScreen = ({ route, navigation }) => {
           quality: stream.quality || undefined,
           stream: stream,
           selectedStream: stream,
-          headers: stream.headers || null,
+          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
           availableStreams: sortStreams(streams),
           targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || targetProvider || null,
           targetProviderName: stream.addonName || targetProviderName || null,
```

### `src/components/InlineStreamList.js`

```diff
diff --git a/src/components/InlineStreamList.js b/src/components/InlineStreamList.js
index baf30df..eaa5d88 100644
--- a/src/components/InlineStreamList.js
+++ b/src/components/InlineStreamList.js
@@ -483,7 +483,7 @@ const InlineStreamList = ({
           background: meta?.background || '',
           id: meta?.id || meta?.imdb_id,
           mediaType: meta?.type || 'movie',
-          headers: stream.headers || null,
+          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
           availableStreams: streams,
           stream: stream,
           selectedStream: stream,
```

### `src/screens/PlayerScreen.js`

*Note: This file had pre-existing uncommitted working-tree edits prior to the playback fix; the unified diff below reflects all changes relative to `HEAD` (`8befee7`).*

```diff
diff --git a/src/screens/PlayerScreen.js b/src/screens/PlayerScreen.js
index 2a1055f..2a66bc8 100644
--- a/src/screens/PlayerScreen.js
+++ b/src/screens/PlayerScreen.js
@@ -146,6 +146,7 @@ import {
     INITIAL_PROXY_FALLBACK_MS,
     getInitialConnectTimeoutMs,
     shouldTriggerInitialConnectTimeout,
+    evaluateStallRecoveryAction,
 } from './player/playerHelpers';
 import { SUBTITLE_LANGUAGES } from '../utils/subtitleSearch';
 import { useSleepTimer } from './player/useSleepTimer';
@@ -833,6 +834,7 @@ export default function PlayerScreen() {
     const bufferingTimerRef = useRef(null);
     const lastBufferRateRef = useRef(100);
     const lastBufferEventMsRef = useRef(0);
+    const stallBufferHighWaterRef = useRef(0);
     const playbackRetryRef = useRef(NO_VLC_RETRY_STATE);
     // SEEK FIX: mirrors of buffering state readable synchronously inside VLC
     // callbacks, used by the liveness-driven spinner dismissal in onVlcProgress.
@@ -1167,7 +1169,7 @@ export default function PlayerScreen() {
         audioUrl &&
         /^https?:\/\//i.test(audioUrl) &&
         !/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(audioUrl) &&
-        !/\.m3u8(?:$|\?)|\.mpd(?:$|\?)|\/playlist\b/i.test(audioUrl)
+        !/\.mpd(?:$|\?)/i.test(audioUrl)
     );
     const [proxiedStreamState, setProxiedStreamState] = useState({ rawKey: '', proxyUrl: '' });
     const proxyKey = `${audioUrl || ''}::${headersSignature}`;
@@ -1182,12 +1184,17 @@ export default function PlayerScreen() {
         let cancelled = false;
         let settled = false;
         let registeredProxy = '';
+        const hasCriticalHeaders = Boolean(
+            activeHeadersRef.current &&
+            Object.keys(activeHeadersRef.current).some((k) => /^(authorization|cookie|referer|origin)$/i.test(k))
+        );
+        const proxyTimeoutMs = hasCriticalHeaders ? 6500 : INITIAL_PROXY_FALLBACK_MS;
         const proxyFallbackTimer = setTimeout(() => {
             if (!cancelled && !settled) {
                 settled = true;
                 setProxiedStreamState((prev) => (prev.rawKey === proxyKey ? prev : { rawKey: proxyKey, proxyUrl: audioUrl }));
             }
-        }, INITIAL_PROXY_FALLBACK_MS);
+        }, proxyTimeoutMs);
         registerProxiedStream(audioUrl, activeHeadersRef.current).then((resolved) => {
             if (cancelled || settled) {
                 if (resolved && isLocalProxyUrl(resolved)) unregisterProxiedStream(resolved);
@@ -1527,6 +1534,10 @@ export default function PlayerScreen() {
             clearTimeout(prematureEndTimerRef.current);
             prematureEndTimerRef.current = null;
         }
+        if (midPlayErrorRecoveryTimerRef.current) {
+            clearTimeout(midPlayErrorRecoveryTimerRef.current);
+            midPlayErrorRecoveryTimerRef.current = null;
+        }
         if (overlayFallbackTimerRef.current) {
             clearTimeout(overlayFallbackTimerRef.current);
             overlayFallbackTimerRef.current = null;
@@ -1549,6 +1560,7 @@ export default function PlayerScreen() {
         setTorrentStats(null);
         lastBufferRateRef.current = 100;
         lastBufferEventMsRef.current = 0;
+        stallBufferHighWaterRef.current = 0;
         localInitialBufferSkippedRef.current = false;
         liveProgressStreakRef.current = 0;
         if (bufferingTimerRef.current) {
@@ -1593,6 +1605,8 @@ export default function PlayerScreen() {
     const errorDebounceRef = useRef(null);
     // Dedicated timer for initial-load auto-retries so onVlcBuffer updates never cancel it
     const autoRetryTimerRef = useRef(null);
+    // Dedicated timer for fast mid-play VLC error recovery without blocking initial auto-retry ordering
+    const midPlayErrorRecoveryTimerRef = useRef(null);
     // Counts how many times onVlcError has auto-retried the connection for the
     // current gateway stream (reset when URL changes or user manually retries).
     const autoRetryCountRef = useRef(0);
@@ -1606,6 +1620,8 @@ export default function PlayerScreen() {
     const handleCloseRef = useRef(null);
     // Prevents duplicate goBack calls when users tap back repeatedly.
     const isClosingRef = useRef(false);
+    // Late-bound ref for handleResumeStall (declared below onVlcError) to avoid TDZ.
+    const handleResumeStallRef = useRef(null);
 
     // Loading intro animations (pulse + controls — see effects below)
     const stremioPulseAnim = useRef(new Animated.Value(0)).current;
@@ -1634,6 +1650,10 @@ export default function PlayerScreen() {
             clearTimeout(autoRetryTimerRef.current);
             autoRetryTimerRef.current = null;
         }
+        if (midPlayErrorRecoveryTimerRef.current) {
+            clearTimeout(midPlayErrorRecoveryTimerRef.current);
+            midPlayErrorRecoveryTimerRef.current = null;
+        }
     }, []);
 
     // Clear boost timers on unmount so a held button doesn't leak through the
@@ -2344,7 +2364,7 @@ export default function PlayerScreen() {
                 if (!isPlayingRef.current && isMountedRef.current) {
                     pauseGatewaySession(safeUrl);
                 }
-            }, 20_000);
+            }, 60_000);
             if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
             inactivityTimerRef.current = setTimeout(() => destroyGatewaySession(safeUrl), 10 * 60 * 1000);
         } else if (isPlaying) {
@@ -2943,6 +2963,11 @@ export default function PlayerScreen() {
             bufferingTimerRef.current = null;
         }
         isStallBufferingRef.current = false;
+        // Native VLC frequently emits bufferRate < 100 (e.g. 85-95) without a
+        // trailing 100 event when playback flows cleanly; clear stale low-water
+        // state whenever buffering finishes or live progress confirms playback.
+        lastBufferRateRef.current = 100;
+        stallBufferHighWaterRef.current = 0;
         if (resumeStallWatchdogRef.current) {
             clearTimeout(resumeStallWatchdogRef.current);
             resumeStallWatchdogRef.current = null;
@@ -3158,6 +3183,7 @@ export default function PlayerScreen() {
         if (Math.abs(ct - prevProgressPos) > 0.05) {
             lastProgressPositionRef.current = ct;
             lastProgressRealTimeMsRef.current = Date.now();
+            stallBufferHighWaterRef.current = 0;
             if (
                 (isStallBufferingRef.current ||
                     (overlayDismissedRef.current &&
@@ -3180,6 +3206,9 @@ export default function PlayerScreen() {
         // hundred ms on progressive/torrent streams during smooth playback).
         if (progressStepSec > 0.05 && progressStepSec < 2.5) {
             liveProgressStreakRef.current += 1;
+            if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100) {
+                lastBufferRateRef.current = 100;
+            }
         } else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {
             // Seek landing / time jump, or position frozen for real -> not live.
             liveProgressStreakRef.current = 0;
@@ -3460,11 +3489,11 @@ export default function PlayerScreen() {
         }
 
         const nowBufMs = Date.now();
-        if (
-            normalizedBufferRate > prevBufferRate ||
-            (normalizedBufferRate !== prevBufferRate && prevBufferRate >= 100) ||
-            normalizedBufferRate >= 100
-        ) {
+        if (normalizedBufferRate >= 100) {
+            stallBufferHighWaterRef.current = 100;
+            lastBufferEventMsRef.current = nowBufMs;
+        } else if (normalizedBufferRate >= stallBufferHighWaterRef.current + 3) {
+            stallBufferHighWaterRef.current = normalizedBufferRate;
             lastBufferEventMsRef.current = nowBufMs;
         }
 
@@ -3912,6 +3941,17 @@ export default function PlayerScreen() {
                 setIsBuffering(true);
             }
             startErrorDebounce();
+            const isLocalErrTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
+            if (!isLocalErrTarget && !midPlayErrorRecoveryTimerRef.current) {
+                const errorAtMs = Date.now();
+                midPlayErrorRecoveryTimerRef.current = setTimeout(() => {
+                    midPlayErrorRecoveryTimerRef.current = null;
+                    if (!isMountedRef.current || isClosingRef.current || isResolvingNextEpRef.current) return;
+                    if (lastProgressRealTimeMsRef.current < errorAtMs) {
+                        handleResumeStallRef.current?.(true);
+                    }
+                }, 3500);
+            }
             return;
         }
 
@@ -3997,6 +4037,18 @@ export default function PlayerScreen() {
         startErrorDebounce();
     }, [safeUrl, episodeKey, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons, resetInitialLoadState]);
 
+    const onVlcStopped = useCallback(() => {
+        if (isClosingRef.current || isResolvingNextEpRef.current || !isPlayingRef.current) {
+            return;
+        }
+        console.warn('[PlayerScreen] VLC emitted Stopped unexpectedly while playing; recovering playback');
+        if (!hasReceivedProgressRef.current) {
+            onVlcError({ reason: 'vlc-stopped-before-start' });
+            return;
+        }
+        handleResumeStallRef.current?.(true);
+    }, [onVlcError]);
+
     // FIX[4]: retryPlayback now fully resets all seek/position refs so that
     // seekBy() always compounds from 0 after a retry, not from the old position.
     const retryPlayback = useCallback(() => {
@@ -4010,6 +4062,10 @@ export default function PlayerScreen() {
             clearTimeout(prematureEndTimerRef.current);
             prematureEndTimerRef.current = null;
         }
+        if (midPlayErrorRecoveryTimerRef.current) {
+            clearTimeout(midPlayErrorRecoveryTimerRef.current);
+            midPlayErrorRecoveryTimerRef.current = null;
+        }
         autoRetryCountRef.current = 0; // manual retry resets auto-retry budget
         autoRefreshCountRef.current = 0; // manual retry resets auto-refresh budget
         playbackRetryRef.current = NO_VLC_RETRY_STATE;
@@ -4124,7 +4180,6 @@ export default function PlayerScreen() {
             isExiting,
             hasReceivedProgress: hasReceivedProgressRef.current,
             progressTicks: progressTicksRef.current,
-            nativeDuration: vlcNativeDurationRef.current,
         })) {
             return undefined;
         }
@@ -4147,7 +4202,6 @@ export default function PlayerScreen() {
                 isExiting,
                 hasReceivedProgress: hasReceivedProgressRef.current,
                 progressTicks: progressTicksRef.current,
-                nativeDuration: vlcNativeDurationRef.current,
             })) {
                 return;
             }
@@ -4200,70 +4254,97 @@ export default function PlayerScreen() {
         }
 
         const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;
-        const stallRecoveryThresholdMs = isLocalFileRef.current ? 6000 : (Platform.isTV ? 20000 : 16000);
-
-        if (!forceFullRemount) {
-            // Never interrupt active libVLC downloads with a soft seek nudge (which flushes
-            // libVLC's buffer and tears down the active HTTP socket). While bufferRate < 100
-            // or buffer events are still advancing, let libVLC refill cleanly and only reload
-            // if BOTH playback progress AND buffer refill stay completely frozen.
-            const nowStallMs = Date.now();
-            const sinceProgressMs = nowStallMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
-            const lastBufMs = lastBufferEventMsRef.current > 0
-                ? lastBufferEventMsRef.current
-                : Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
-            const sinceBufferMs = nowStallMs - lastBufMs;
-            const bufferActivelyRefilling = lastBufferRateRef.current < 100 && sinceBufferMs < stallRecoveryThresholdMs;
-
-            if (bufferActivelyRefilling || sinceProgressMs < stallRecoveryThresholdMs || sinceBufferMs < stallRecoveryThresholdMs) {
-                const remainingProgressMs = Math.max(0, stallRecoveryThresholdMs - sinceProgressMs);
-                const remainingBufferMs = Math.max(0, stallRecoveryThresholdMs - sinceBufferMs);
-                const waitMs = Math.max(2500, Math.min(stallRecoveryThresholdMs, Math.max(remainingProgressMs, remainingBufferMs)));
-                if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
-                resumeStallWatchdogRef.current = setTimeout(() => {
-                    resumeStallWatchdogRef.current = null;
-                    if (!isMountedRef.current || !isPlayingRef.current) return;
-                    const checkNowMs = Date.now();
-                    const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
-                    const checkSinceBufferMs = checkNowMs - (lastBufferEventMsRef.current || lastProgressRealTimeMsRef.current);
-                    const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
-                        checkSinceProgressMs < 2500;
-                    if (hasAdvanced || checkSinceProgressMs < 2500) {
-                        clearBufferingUi();
-                        return;
-                    }
-                    if (lastBufferRateRef.current < 100 && checkSinceBufferMs < stallRecoveryThresholdMs) {
-                        // Buffer is still actively filling — stay alive without remounting.
-                        handleResumeStall(false);
-                        return;
-                    }
-                    handleResumeStall(true);
-                }, waitMs);
-                return;
-            }
+        const stallDecision = evaluateStallRecoveryAction({
+            forceFullRemount,
+            isLocalFile: isLocalFileRef.current,
+            isTV: Platform.isTV,
+            nowMs: Date.now(),
+            lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
+            lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
+            lastBufferEventMs: lastBufferEventMsRef.current || 0,
+            lastBufferRate: lastBufferRateRef.current,
+        });
+
+        if (stallDecision.action === 'wait') {
+            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
+            resumeStallWatchdogRef.current = setTimeout(() => {
+                resumeStallWatchdogRef.current = null;
+                if (!isMountedRef.current || !isPlayingRef.current) return;
+                const checkNowMs = Date.now();
+                const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
+                const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
+                    checkSinceProgressMs < 2500;
+                if (hasAdvanced || checkSinceProgressMs < 2500) {
+                    clearBufferingUi();
+                    return;
+                }
+                const nextDecision = evaluateStallRecoveryAction({
+                    forceFullRemount: false,
+                    isLocalFile: isLocalFileRef.current,
+                    isTV: Platform.isTV,
+                    nowMs: checkNowMs,
+                    lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
+                    lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
+                    lastBufferEventMs: lastBufferEventMsRef.current || 0,
+                    lastBufferRate: lastBufferRateRef.current,
+                });
+                if (nextDecision.action === 'wait') {
+                    // Buffer is making monotonic refill progress below ceiling — stay alive without remounting.
+                    handleResumeStall(false);
+                    return;
+                }
+                handleResumeStall(true);
+            }, stallDecision.waitMs);
+            return;
         }
 
-        // Socket is genuinely dead (both playback progress and buffer refill have been frozen
-        // for the full sustained window): apply Vega's decidePlaybackError discipline so we
+        // Socket is genuinely dead (or hit the hard wall-clock stall ceiling):
         // perform at most one controlled remount at the exact preserved timestamp per 60s
-        // of stable playback, never looping infinitely on a dead stream.
+        // of stable playback, then try a forced URL refresh before surfacing an error.
         if (resumeStallWatchdogRef.current) {
             clearTimeout(resumeStallWatchdogRef.current);
             resumeStallWatchdogRef.current = null;
         }
+        const remountResumePos = Math.max(
+            0,
+            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
+        );
         const streamIdentity = effectiveVlcUrl || safeUrl;
         const recovery = decideVlcPlaybackRecovery(playbackRetryRef.current, streamIdentity, Date.now());
         if (recovery.action !== 'retry') {
+            const isGatewayTarget = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
+            const hasRefreshSource = Boolean(
+                route.params?.targetProvider ||
+                route.params?.targetAddonId ||
+                (addons && addons.length > 0) ||
+                getInbuiltAddons().length > 0
+            );
+            if (!isLocalFileRef.current && !isGatewayTarget && hasRefreshSource && autoRefreshCountRef.current < MAX_AUTO_REFRESHES) {
+                autoRefreshCountRef.current += 1;
+                if (remountResumePos > 2) {
+                    savedPositionRef.current = remountResumePos;
+                    explicitStartTimeRef.current = remountResumePos;
+                    explicitStartConsumedRef.current = false;
+                    seekPositionRef.current = remountResumePos;
+                }
+                console.log('[PlayerScreen] Dead-stream remount budget exhausted; forcing stream URL refresh');
+                refreshCurrentStream(true).then((refreshed) => {
+                    if (!refreshed && isMountedRef.current) {
+                        startErrorDebounce(500);
+                    }
+                }).catch(() => {
+                    if (isMountedRef.current) {
+                        startErrorDebounce(500);
+                    }
+                });
+                return;
+            }
             console.warn('[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error');
             startErrorDebounce(500);
             return;
         }
         playbackRetryRef.current = recovery.state;
 
-        const remountResumePos = Math.max(
-            0,
-            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
-        );
         savedPositionRef.current = remountResumePos;
         if (remountResumePos > 2) {
             explicitStartTimeRef.current = remountResumePos;
@@ -4276,6 +4357,14 @@ export default function PlayerScreen() {
             explicitStartConsumedRef.current = false;
         }
         initialSeekDoneRef.current = remountResumePos <= 2;
+        hasReceivedProgressRef.current = false;
+        progressTicksRef.current = 0;
+        vlcNativeDurationRef.current = 0;
+        isFirstFrameRenderedRef.current = false;
+        isSeekingRef.current = false;
+        liveProgressStreakRef.current = 0;
+        lastBufferRateRef.current = 100;
+        stallBufferHighWaterRef.current = 0;
         lastSeekIssuedMsRef.current = Date.now();
         lastProgressRealTimeMsRef.current = Date.now();
         lastBufferEventMsRef.current = Date.now();
@@ -4284,7 +4373,8 @@ export default function PlayerScreen() {
         setIsBuffering(true);
         setIsPlaying(true);
         setRetryKey((k) => k + 1);
-    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce]);
+    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce, refreshCurrentStream, route.params, addons]);
+    handleResumeStallRef.current = handleResumeStall;
 
     const startResumeStallWatchdog = useCallback(() => {
         if (resumeStallWatchdogRef.current) {
@@ -6175,6 +6265,10 @@ export default function PlayerScreen() {
             clearTimeout(prematureEndTimerRef.current);
             prematureEndTimerRef.current = null;
         }
+        if (midPlayErrorRecoveryTimerRef.current) {
+            clearTimeout(midPlayErrorRecoveryTimerRef.current);
+            midPlayErrorRecoveryTimerRef.current = null;
+        }
         if (seekTimeoutRef.current) {
             clearTimeout(seekTimeoutRef.current);
             seekTimeoutRef.current = null;
@@ -7199,6 +7293,13 @@ export default function PlayerScreen() {
             prematureEndTimerRef.current = setTimeout(() => {
                 prematureEndTimerRef.current = null;
                 if (!isMountedRef.current) return;
+                hasReceivedProgressRef.current = false;
+                progressTicksRef.current = 0;
+                vlcNativeDurationRef.current = 0;
+                isFirstFrameRenderedRef.current = false;
+                isSeekingRef.current = false;
+                liveProgressStreakRef.current = 0;
+                lastBufferRateRef.current = 100;
                 setRetryKey((k) => k + 1);
             }, 1200);
             return;
@@ -7252,6 +7353,19 @@ export default function PlayerScreen() {
     const isLocalProxy = isLocalProxyUrl(effectiveVlcUrl);
     const isLocalGateway = isLocalGatewayStreamUrl(effectiveVlcUrl);
     const isLoopbackStream = isLocalGateway || isLocalProxy || isLoopbackStreamUrl(effectiveVlcUrl);
+
+    // Keep low-latency Wi-Fi lock active for ALL network playback (proxy, HLS, direct,
+    // and torrent gateway) while actively playing, preventing Wi-Fi power-save stalls.
+    useEffect(() => {
+        if (Platform.OS !== 'android') return undefined;
+        const mod = NativeModules?.LocalStreamProxyModule;
+        if (typeof mod?.setStreamingWifiLock !== 'function') return undefined;
+        const active = Boolean(isPlaying && isNetworkStream && !isClosingRef.current);
+        try { mod.setStreamingWifiLock(active); } catch (_) {}
+        return () => {
+            try { mod.setStreamingWifiLock(false); } catch (_) {}
+        };
+    }, [isPlaying, isNetworkStream]);
     const vlcSource = useMemo(() => {
         const vlcInitOptions = isLoopbackStream
             ? buildVlcInitOptions(activeHeaders, isNetworkStream, { isLocalhost: true, isLocalProxy })
@@ -7364,6 +7478,7 @@ export default function PlayerScreen() {
                             onLoad={onVlcLoad}
                             onProgress={onVlcProgress}
                             onBuffering={onVlcBuffer}
+                            onStopped={onVlcStopped}
                             onEnd={onVlcEnd}
                             onError={onVlcError}
                         />
```

### `src/screens/player/playerHelpers.js`

*Note: This file had pre-existing uncommitted working-tree edits prior to the playback fix; the unified diff below reflects all changes relative to `HEAD` (`8befee7`).*

```diff
diff --git a/src/screens/player/playerHelpers.js b/src/screens/player/playerHelpers.js
index 47a22d1..f2e07ac 100644
--- a/src/screens/player/playerHelpers.js
+++ b/src/screens/player/playerHelpers.js
@@ -61,14 +61,14 @@ const DEFAULT_VLC_USER_AGENT =
 // TV: skip the NDK mediacodec path - it is often blocklisted on Android TV
 // devices and causes VLC to stall silently in decoder init, never firing
 // onProgress. Use the JNI path + avcodec SW fallback which is universally
-// available on TV SoCs. Remote streams use 8000ms network caching (matching
-// Vega's minBufferMs: 8000 cushion) so minor CDN jitter never empties the
-// read-ahead buffer. Aggressive frame-skipping / clock-jitter flags are omitted
-// so variable-bitrate streams and seeks never drop keyframes.
+// available on TV SoCs. Remote streams use 5000ms network caching so minor CDN
+// jitter never empties the read-ahead buffer while keeping start & seek recovery
+// responsive. Aggressive frame-skipping / clock-jitter flags are omitted so
+// variable-bitrate streams and seeks never drop keyframes.
 const TV_VLC_OPTIONS = [
     '--codec=mediacodec_jni,avcodec,all',
-    '--network-caching=8000',
-    '--live-caching=8000',
+    '--network-caching=5000',
+    '--live-caching=5000',
     '--file-caching=3000',
     '--prefetch-buffer-size=16384',
     '--prefetch-read-size=1048576',
@@ -76,16 +76,16 @@ const TV_VLC_OPTIONS = [
 ];
 
 // Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
-// Remote streams use 8000ms network caching (matching Vega's minBufferMs: 8000 cushion);
-// loopback proxy / local gateway streams tune caching to 3000-5000ms in buildVlcInitOptions
-// to balance deep read-ahead against responsive HTTP Range seeks.
+// Remote streams use 5000ms network caching; loopback proxy streams use lighter caching
+// (2500-3500ms) since LocalStreamProxyModule already maintains a native read-ahead queue,
+// and local gateway streams tune caching to 3000-3500ms for responsive HTTP Range seeks.
 const MOBILE_VLC_OPTIONS = [
     '--codec=mediacodec_jni,mediacodec_ndk,all',
-    '--network-caching=8000',
-    '--live-caching=8000',
+    '--network-caching=5000',
+    '--live-caching=5000',
     '--file-caching=3000',
-    '--prefetch-buffer-size=32768',
-    '--prefetch-read-size=2097152',
+    '--prefetch-buffer-size=16384',
+    '--prefetch-read-size=1048576',
     '--input-fast-seek',
 ];
 
@@ -114,13 +114,13 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
 
     const base = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
     const loopbackNetworkCaching = isLocalProxy
-        ? (Platform.isTV ? '5000' : '4000')
+        ? (Platform.isTV ? '3500' : '2500')
         : (Platform.isTV ? '3500' : '3000');
     const loopbackFileCaching = isLocalProxy
-        ? (Platform.isTV ? '2500' : '2000')
+        ? (Platform.isTV ? '2000' : '1500')
         : (Platform.isTV ? '2000' : '1500');
-    const loopbackPrefetchBuffer = isLocalProxy ? '16384' : '16384';
-    const loopbackPrefetchRead = isLocalProxy ? '1048576' : '1048576';
+    const loopbackPrefetchBuffer = isLocalProxy ? '8192' : '16384';
+    const loopbackPrefetchRead = isLocalProxy ? '524288' : '1048576';
 
     const options = isLocalhost
         ? base.map((opt) => {
@@ -145,6 +145,7 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
 
     if (isNetwork) {
         options.push('--http-reconnect');
+        options.push('--adaptive-logic=nearoptimal');
         // Native LocalStreamProxyModule injects upstream headers directly; avoid
         // sending external Referer/Cookie/User-Agent flags to loopback.
         if (!isLocalProxy) {
@@ -159,10 +160,6 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
         }
     }
 
-    // The VLC library has an off-by-one bug (it loops size-1 times) so the real
-    // last option is always dropped. This sacrificial entry keeps every option
-    // above effective without patching the library source.
-    options.push('--verbose=-1');
     return options;
 };
 
@@ -1090,7 +1087,10 @@ const getInitialConnectTimeoutMs = ({ isLocalFile = false, isGatewayUrl = false,
 
 /**
  * Returns true only when VLC has been actively attempting to start initial playback
- * with no metadata duration, no progress ticks, and no active error or switch lock.
+ * with no progress ticks and no active error or switch lock. Receiving container
+ * metadata duration (`nativeDuration > 0`) alone does NOT prove playback started,
+ * and fallback overlay dismissal (`overlayDismissed`) before frame 1 still keeps
+ * the watchdog armed until real progress arrives.
  */
 const shouldTriggerInitialConnectTimeout = ({
     showInitialLoad = false,
@@ -1103,14 +1103,77 @@ const shouldTriggerInitialConnectTimeout = ({
     isExiting = false,
     hasReceivedProgress = false,
     progressTicks = 0,
-    nativeDuration = 0,
 } = {}) => {
-    if (!showInitialLoad || overlayDismissed || !isReadyToPlay || !hasUrl || !isPlaying) return false;
+    if (!isReadyToPlay || !hasUrl || !isPlaying) return false;
     if (hasError || isResolvingNextEp || isExiting) return false;
-    if (hasReceivedProgress || progressTicks > 0 || nativeDuration > 0) return false;
+    if (hasReceivedProgress || progressTicks > 0) return false;
+    if (!showInitialLoad && !overlayDismissed) return false;
     return true;
 };
 
+/**
+ * Evaluates whether a stalled mid-play state should wait for active buffer refill
+ * or escalate immediately to a full VLC remount, enforcing a hard wall-clock
+ * ceiling from when progress last moved so oscillating bufferRate events cannot
+ * postpone recovery indefinitely.
+ */
+const evaluateStallRecoveryAction = ({
+    forceFullRemount = false,
+    isLocalFile = false,
+    isTV = false,
+    nowMs = Date.now(),
+    lastProgressRealTimeMs = 0,
+    lastSeekIssuedMs = 0,
+    lastBufferEventMs = 0,
+    lastBufferRate = 100,
+} = {}) => {
+    const stallRecoveryThresholdMs = isLocalFile ? 6000 : (isTV ? 20000 : 16000);
+    const maxTotalStallMs = isLocalFile ? 8000 : (isTV ? 28000 : 22000);
+    const baselineProgressMs = Math.max(lastProgressRealTimeMs || 0, lastSeekIssuedMs || 0);
+    const sinceProgressMs = Math.max(0, nowMs - baselineProgressMs);
+    const effectiveBufferMs = lastBufferEventMs > 0 ? lastBufferEventMs : baselineProgressMs;
+    const sinceBufferMs = Math.max(0, nowMs - effectiveBufferMs);
+
+    if (forceFullRemount || sinceProgressMs >= maxTotalStallMs) {
+        return {
+            action: 'remount',
+            waitMs: 0,
+            sinceProgressMs,
+            sinceBufferMs,
+            stallRecoveryThresholdMs,
+            maxTotalStallMs,
+        };
+    }
+
+    const bufferActivelyRefilling = lastBufferRate < 100 && sinceBufferMs < stallRecoveryThresholdMs;
+    if (bufferActivelyRefilling || sinceProgressMs < stallRecoveryThresholdMs || sinceBufferMs < stallRecoveryThresholdMs) {
+        const remainingProgressMs = Math.max(0, stallRecoveryThresholdMs - sinceProgressMs);
+        const remainingBufferMs = Math.max(0, stallRecoveryThresholdMs - sinceBufferMs);
+        const remainingTotalMs = Math.max(500, maxTotalStallMs - sinceProgressMs);
+        const waitMs = Math.min(
+            remainingTotalMs,
+            Math.max(2500, Math.min(stallRecoveryThresholdMs, Math.max(remainingProgressMs, remainingBufferMs)))
+        );
+        return {
+            action: 'wait',
+            waitMs,
+            sinceProgressMs,
+            sinceBufferMs,
+            stallRecoveryThresholdMs,
+            maxTotalStallMs,
+        };
+    }
+
+    return {
+        action: 'remount',
+        waitMs: 0,
+        sinceProgressMs,
+        sinceBufferMs,
+        stallRecoveryThresholdMs,
+        maxTotalStallMs,
+    };
+};
+
 export {
     CONTROL_HIDE_MS,
     SEEK_STEP_S,
@@ -1180,4 +1243,5 @@ export {
     INITIAL_PROXY_FALLBACK_MS,
     getInitialConnectTimeoutMs,
     shouldTriggerInitialConnectTimeout,
+    evaluateStallRecoveryAction,
 };
```

### `scripts/patch-vlc.js`

```diff
diff --git a/scripts/patch-vlc.js b/scripts/patch-vlc.js
index 602c981..6e664a1 100644
--- a/scripts/patch-vlc.js
+++ b/scripts/patch-vlc.js
@@ -200,6 +200,49 @@ if (fs.existsSync(viewPath)) {
         libvlc.release();
         libvlc = null;`;
 
+    const targetHostField = `    private boolean isHostPaused = false;`;
+    const replacementHostField = `    private boolean isHostPaused = false;\n    private boolean isJsPaused = false;`;
+
+    const targetHostResume = `    @Override
+    public void onHostResume() {
+        if (mMediaPlayer != null && isSurfaceViewDestory && isHostPaused) {
+            IVLCVout vlcOut = mMediaPlayer.getVLCVout();
+            if (!vlcOut.areViewsAttached()) {
+                // vlcOut.setVideoSurface(this.getHolder().getSurface(), this.getHolder());
+                vlcOut.attachViews(onNewVideoLayoutListener);
+                isSurfaceViewDestory = false;
+                isPaused = false;
+                // this.getHolder().setKeepScreenOn(true);
+                mMediaPlayer.play();
+            }
+        }
+    }`;
+
+    const replacementHostResume = `    @Override
+    public void onHostResume() {
+        if (mMediaPlayer != null && isHostPaused) {
+            try {
+                if (!mMediaPlayer.isReleased()) {
+                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
+                    if (!vlcOut.areViewsAttached()) {
+                        if (getSurfaceTexture() != null) {
+                            vlcOut.setVideoSurface(getSurfaceTexture());
+                        }
+                        vlcOut.attachViews(onNewVideoLayoutListener);
+                    }
+                    isHostPaused = false;
+                    isSurfaceViewDestory = false;
+                    if (!isJsPaused) {
+                        isPaused = false;
+                        mMediaPlayer.play();
+                    }
+                }
+            } catch (Throwable t) {
+                Log.w("ReactVlcPlayerView", "Error in onHostResume", t);
+            }
+        }
+    }`;
+
     const target4 = `    @Override
     public void onHostPause() {
         if (!isPaused && mMediaPlayer != null) {
@@ -245,7 +288,7 @@ if (fs.existsSync(viewPath)) {
             }
         }`;
 
-    const replacement5 = `        if (mMediaPlayer != null) {
+    const target5PrevPatched = `        if (mMediaPlayer != null) {
             try {
                 if (!mMediaPlayer.isReleased()) {
                     if (paused) {
@@ -262,6 +305,26 @@ if (fs.existsSync(viewPath)) {
             }
         }`;
 
+    const replacement5 = `        isJsPaused = paused;
+        if (mMediaPlayer != null) {
+            try {
+                if (!mMediaPlayer.isReleased()) {
+                    if (paused) {
+                        isPaused = true;
+                        isHostPaused = false;
+                        mMediaPlayer.pause();
+                    } else {
+                        isPaused = false;
+                        isHostPaused = false;
+                        mMediaPlayer.play();
+                        Log.i("do play:", true + "");
+                    }
+                }
+            } catch (Throwable t) {
+                Log.w("ReactVlcPlayerView", "Error in setPausedModifier", t);
+            }
+        }`;
+
     let updated = false;
     if (content.includes(target1)) {
         content = content.replace(target1, replacement1);
@@ -823,6 +886,14 @@ if (fs.existsSync(viewPath)) {
         content = content.replace(targetRelease, replacementRelease);
         updated = true;
     }
+    if (content.includes(targetHostField) && !content.includes('isJsPaused')) {
+        content = content.replace(targetHostField, replacementHostField);
+        updated = true;
+    }
+    if (content.includes(targetHostResume)) {
+        content = content.replace(targetHostResume, replacementHostResume);
+        updated = true;
+    }
     if (content.includes(target4)) {
         content = content.replace(target4, replacement4);
         updated = true;
@@ -830,6 +901,9 @@ if (fs.existsSync(viewPath)) {
     if (content.includes(target5)) {
         content = content.replace(target5, replacement5);
         updated = true;
+    } else if (content.includes(target5PrevPatched) && !content.includes('isJsPaused = paused;')) {
+        content = content.replace(target5PrevPatched, replacement5);
+        updated = true;
     }
     if (content.includes(targetFastSeek)) {
         content = content.replace(targetFastSeek, replacementFastSeek);
```

### `nodejs-assets/nodejs-project/torrent-gateway.js`

*Note: This file had pre-existing uncommitted working-tree edits prior to the playback fix; the unified diff below reflects all changes relative to `HEAD` (`8befee7`).*

```diff
diff --git a/nodejs-assets/nodejs-project/torrent-gateway.js b/nodejs-assets/nodejs-project/torrent-gateway.js
index 3d42e6f..5b065d6 100644
--- a/nodejs-assets/nodejs-project/torrent-gateway.js
+++ b/nodejs-assets/nodejs-project/torrent-gateway.js
@@ -429,8 +429,8 @@ const getOrCreateSession = async (infoHash, trackers) => {
   if (!client) {
     log('[Gateway] Client was null during session creation, re-initializing client');
     client = new WebTorrent({
-      // Scale connections for mobile vs TV while preventing OOM.
-      maxConns: IS_TV_DEVICE ? 60 : 120,
+      // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
+      maxConns: IS_TV_DEVICE ? 45 : 72,
       dht: true,
       tracker: true,
       utp: true,
@@ -451,8 +451,8 @@ const getOrCreateSession = async (infoHash, trackers) => {
         path: DOWNLOADS_DIR,
         announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
         strategy: 'sequential',
-        maxConns: IS_TV_DEVICE ? 45 : 100,
-        maxWebConns: IS_TV_DEVICE ? 4 : 12,
+        maxConns: IS_TV_DEVICE ? 35 : 55,
+        maxWebConns: IS_TV_DEVICE ? 4 : 10,
         destroyStoreOnDestroy: true,
         storeCacheSlots: IS_TV_DEVICE ? 24 : 96,
       });
@@ -516,31 +516,63 @@ const cleanupStreamSession = (session) => {
 // and the player's stall recovery re-seeked -> the "stuck / jumps back" loop.
 // We now keep exactly ONE gateway-managed read-ahead window per session and
 // MOVE it to the playhead instead of piling up new ones.
-const setReadAheadWindow = (session, startPiece, forwardWindow) => {
+const setReadAheadWindow = (session, startPiece, forwardWindow, streamId = '__default__') => {
   const torrent = session && session.torrent;
   if (!torrent || torrent.destroyed || !torrent.pieces || !torrent.pieces.length) return;
   const lastPiece = torrent.pieces.length - 1;
   startPiece = Math.max(0, Math.min(startPiece, lastPiece));
   forwardWindow = Math.max(startPiece, Math.min(forwardWindow, lastPiece));
-  const prev = session._readAheadWindow;
+  if (!session._streamWindows) {
+    session._streamWindows = new Map();
+  }
+  const key = streamId || '__default__';
+  const prev = session._streamWindows.get(key) || (key === '__default__' ? session._readAheadWindow : null);
   if (prev && prev.from === startPiece && prev.to === forwardWindow) return;
+  try {
+    session.torrent.select(startPiece, forwardWindow, true);
+    const nextWindow = { from: startPiece, to: forwardWindow };
+    session._streamWindows.set(key, nextWindow);
+    session._readAheadWindow = nextWindow;
+  } catch (_) { }
   if (prev) {
     try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
-    session._readAheadWindow = null;
   }
+};
+
+const releaseReadAheadWindow = (session, streamId) => {
+  if (!session || !streamId || !session._streamWindows) return;
+  const prev = session._streamWindows.get(streamId);
+  if (!prev) return;
+  session._streamWindows.delete(streamId);
   try {
-    session.torrent.select(startPiece, forwardWindow, true);
-    session._readAheadWindow = { from: startPiece, to: forwardWindow };
+    if (session.torrent && !session.torrent.destroyed) {
+      session.torrent.deselect(prev.from, prev.to, true);
+    }
   } catch (_) { }
+  let latest = null;
+  for (const w of session._streamWindows.values()) {
+    latest = w;
+  }
+  session._readAheadWindow = latest;
 };
 
 const clearReadAheadWindow = (session) => {
-  const prev = session && session._readAheadWindow;
-  if (!prev) return;
+  if (!session) return;
+  const windows = [];
+  if (session._streamWindows && session._streamWindows.size > 0) {
+    for (const w of session._streamWindows.values()) {
+      windows.push(w);
+    }
+    session._streamWindows.clear();
+  } else if (session._readAheadWindow) {
+    windows.push(session._readAheadWindow);
+  }
   session._readAheadWindow = null;
   try {
     if (session.torrent && !session.torrent.destroyed) {
-      session.torrent.deselect(prev.from, prev.to, true);
+      for (const w of windows) {
+        try { session.torrent.deselect(w.from, w.to, true); } catch (_) { }
+      }
     }
   } catch (_) { }
 };
@@ -643,11 +675,16 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
 
   touchSession(session);
   session.totalRequests += 1;
+  const streamId = `stream_${session.totalRequests}`;
   session.activeStreams += 1;
   let streamFinished = false;
+  let isConcurrentProbe = false;
   const finishStream = () => {
     if (streamFinished) return;
     streamFinished = true;
+    if (!isConcurrentProbe) {
+      releaseReadAheadWindow(session, streamId);
+    }
     cleanupStreamSession(session);
   };
   session.lastFile = file;
@@ -727,22 +764,42 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
     const fileEndPiece = pieceLength && file.length > 0
       ? Math.max(firstPiece, Math.ceil((file.offset + file.length) / pieceLength) - 1)
       : firstPiece;
-    // Fix [TV-6]: cap critical pieces at 6 max. numCritical used to be 12 which
-    // at 4 MB pieceLength = 48 MB burst priority, stalling large-file streams on TV.
-    const numCritical = pieceLength ? Math.min(IS_TV_DEVICE ? 6 : 8, Math.ceil((8 * 1024 * 1024) / pieceLength)) : 4;
-    const critEnd = Math.min(fileEndPiece, firstPiece + numCritical);
-    clearCriticalRange(session);
-    try {
-      session.torrent.critical(firstPiece, critEnd);
-      session._criticalRange = { from: firstPiece, to: critEnd };
-    } catch (_) { }
-    if (pieceLength) {
-      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
-      // Prioritize a forward sliding window (up to 64 pieces on mobile / 25 on TV)
-      // so consecutive playback buffer pieces arrive cleanly in sequence.
-      const forwardWindow = Math.min(rangeEndPiece, firstPiece + (IS_TV_DEVICE ? 25 : 64));
-      setReadAheadWindow(session, firstPiece, forwardWindow);
-      session._lastRangeStartPiece = firstPiece;
+    const rangeLen = end - start + 1;
+    const isSmallOrTailProbe = Boolean(range) && (
+      rangeLen <= 4 * 1024 * 1024 ||
+      (total > 16 * 1024 * 1024 && start >= total - 8 * 1024 * 1024 && session.activeStreams > 1)
+    );
+    const hasActivePrimaryWindow = Boolean(
+      session._readAheadWindow ||
+      (session._streamWindows && session._streamWindows.size > 0)
+    );
+    isConcurrentProbe = isSmallOrTailProbe && hasActivePrimaryWindow;
+
+    if (isConcurrentProbe) {
+      try {
+        session.torrent.critical(firstPiece, Math.min(fileEndPiece, firstPiece + 2));
+      } catch (_) { }
+    } else {
+      // Fix [TV-6]: cap critical pieces at 6 max. numCritical used to be 12 which
+      // at 4 MB pieceLength = 48 MB burst priority, stalling large-file streams on TV.
+      const numCritical = pieceLength ? Math.min(IS_TV_DEVICE ? 6 : 8, Math.ceil((8 * 1024 * 1024) / pieceLength)) : 4;
+      const critEnd = Math.min(fileEndPiece, firstPiece + numCritical);
+      clearCriticalRange(session);
+      try {
+        session.torrent.critical(firstPiece, critEnd);
+        session._criticalRange = { from: firstPiece, to: critEnd };
+      } catch (_) { }
+      if (pieceLength) {
+        const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
+        // Prioritize a forward sliding window (up to 64 pieces on mobile / 25 on TV)
+        // so consecutive playback buffer pieces arrive cleanly in sequence.
+        const forwardWindow = Math.min(rangeEndPiece, firstPiece + (IS_TV_DEVICE ? 25 : 64));
+        setReadAheadWindow(session, firstPiece, forwardWindow, streamId);
+        if (session._streamWindows && session._streamWindows.has('__default__')) {
+          releaseReadAheadWindow(session, '__default__');
+        }
+        session._lastRangeStartPiece = firstPiece;
+      }
     }
 
     // Send HTTP response headers IMMEDIATELY so the media player (VLC, etc.) does
@@ -821,6 +878,23 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
     };
 
     const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
+    if (pieceLength && !isConcurrentProbe) {
+      let streamedBytes = 0;
+      let currentWindowStartPiece = firstPiece;
+      const windowSize = IS_TV_DEVICE ? 25 : 64;
+      const stepThreshold = Math.max(2, Math.floor(windowSize / 4));
+      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
+      stream.on('data', (chunk) => {
+        if (!chunk || !chunk.length) return;
+        streamedBytes += chunk.length;
+        const currentPiece = Math.floor((globalStart + streamedBytes) / pieceLength);
+        if (currentPiece >= currentWindowStartPiece + stepThreshold) {
+          currentWindowStartPiece = currentPiece;
+          session._lastRangeStartPiece = currentPiece;
+          setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);
+        }
+      });
+    }
     req.once('aborted', () => destroyReadStream(stream));
     req.once('close', () => destroyReadStream(stream));
     res.once('close', () => destroyReadStream(stream));
@@ -927,8 +1001,8 @@ const handleDownloadRequest = async (req, res, urlObj, reqOrigin = '') => {
       torrent = client.add(magnet, {
         path: downloadDir,
         announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
-        maxConns: IS_TV_DEVICE ? 25 : 100,
-        maxWebConns: IS_TV_DEVICE ? 2 : 15,
+        maxConns: IS_TV_DEVICE ? 25 : 55,
+        maxWebConns: IS_TV_DEVICE ? 2 : 10,
         destroyStoreOnDestroy: true,
         storeCacheSlots: 20
       });
@@ -1341,8 +1415,8 @@ const startGateway = ({ port = 3045, host = '127.0.0.1', onLog: logger } = {}) =
     if (!client) {
 
       client = new WebTorrent({
-        // Scale connections for mobile vs TV while preventing OOM.
-        maxConns: IS_TV_DEVICE ? 60 : 120,
+        // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
+        maxConns: IS_TV_DEVICE ? 45 : 72,
         dht: true,
         tracker: true,
         utp: true,
@@ -1480,6 +1554,9 @@ module.exports._getInternalClientForTests = () => client;
 module.exports._chooseStreamFileForTests = chooseStreamFile;
 module.exports._parseFileIndexForTests = parseFileIndex;
 module.exports._setReadAheadWindowForTests = setReadAheadWindow;
+module.exports._releaseReadAheadWindowForTests = releaseReadAheadWindow;
+module.exports._clearReadAheadWindowForTests = clearReadAheadWindow;
+module.exports._streamFileForTests = streamFile;
 module.exports._firstMissingPieceForTests = firstMissingPiece;
 module.exports._getRequestRejectionForTests = getRequestRejection;
 module.exports._resolveSafeDownloadDirForTests = resolveSafeDownloadDir;
```

### `__tests__/unit/playerMidPlayBufferingVegaParity.test.js`

```diff
diff --git a/__tests__/unit/playerMidPlayBufferingVegaParity.test.js b/__tests__/unit/playerMidPlayBufferingVegaParity.test.js
index 41edba1..ef6c439 100644
--- a/__tests__/unit/playerMidPlayBufferingVegaParity.test.js
+++ b/__tests__/unit/playerMidPlayBufferingVegaParity.test.js
@@ -199,10 +199,10 @@ describe('PlayerScreen Mid-Play Buffering & Vega Parity Fixes', () => {
   });
 
   describe('1. buildVlcInitOptions caching, reconnects & anti-stutter flags', () => {
-    test('uses 8000ms network/live caching and 3000ms file caching for remote HTTP/HLS streams', () => {
+    test('uses 5000ms network/live caching and 3000ms file caching for remote HTTP/HLS streams', () => {
       const opts = buildVlcInitOptions({ Referer: 'https://cdn.example.com/' }, true);
-      expect(opts).toContain('--network-caching=8000');
-      expect(opts).toContain('--live-caching=8000');
+      expect(opts).toContain('--network-caching=5000');
+      expect(opts).toContain('--live-caching=5000');
       expect(opts).toContain('--file-caching=3000');
       expect(opts).toContain('--http-reconnect');
       expect(opts).not.toContain('--drop-late-frames');
@@ -210,15 +210,15 @@ describe('PlayerScreen Mid-Play Buffering & Vega Parity Fixes', () => {
       expect(opts.some((o) => o.startsWith('--clock-jitter'))).toBe(false);
     });
 
-    test('tunes local proxy and gateway loopback streams to 3000-5000ms without dropping read-ahead', () => {
+    test('tunes local proxy and gateway loopback streams to 2500-3500ms without dropping read-ahead', () => {
       const proxyOpts = buildVlcInitOptions({ Referer: 'https://cdn.example/' }, true, {
         isLocalhost: true,
         isLocalProxy: true,
       });
       const gatewayOpts = buildVlcInitOptions({}, true, { isLocalhost: true, isLocalProxy: false });
 
-      expect(proxyOpts).toContain(Platform.isTV ? '--network-caching=5000' : '--network-caching=4000');
-      expect(proxyOpts).toContain(Platform.isTV ? '--live-caching=5000' : '--live-caching=4000');
+      expect(proxyOpts).toContain(Platform.isTV ? '--network-caching=3500' : '--network-caching=2500');
+      expect(proxyOpts).toContain(Platform.isTV ? '--live-caching=3500' : '--live-caching=2500');
       expect(proxyOpts).toContain('--http-reconnect');
       expect(gatewayOpts).toContain(Platform.isTV ? '--network-caching=3500' : '--network-caching=3000');
     });
```

### `__tests__/unit/playerPhase2Fixes.test.js`

```diff
diff --git a/__tests__/unit/playerPhase2Fixes.test.js b/__tests__/unit/playerPhase2Fixes.test.js
index 20f4e3a..2bfe969 100644
--- a/__tests__/unit/playerPhase2Fixes.test.js
+++ b/__tests__/unit/playerPhase2Fixes.test.js
@@ -231,9 +231,9 @@ describe('Phase 2 Player Audit: Render Storms, Proxy Caching, Seek & Episode Swi
       true,
       { isLocalhost: true, isLocalProxy: true }
     );
-    expect(proxyOpts).toContain('--network-caching=4000');
-    expect(proxyOpts).toContain('--prefetch-buffer-size=16384');
-    expect(proxyOpts).toContain('--prefetch-read-size=1048576');
+    expect(proxyOpts).toContain('--network-caching=2500');
+    expect(proxyOpts).toContain('--prefetch-buffer-size=8192');
+    expect(proxyOpts).toContain('--prefetch-read-size=524288');
     expect(proxyOpts.some((o) => o.startsWith('--http-referrer='))).toBe(false);
     expect(proxyOpts.some((o) => o.startsWith('--http-cookies='))).toBe(false);
     expect(proxyOpts.some((o) => o.startsWith('--http-user-agent='))).toBe(false);
```

### `__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js`

```diff
diff --git a/__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js b/__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
index a754a0b..37107f7 100644
--- a/__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
+++ b/__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
@@ -37,14 +37,15 @@ describe('Player initial start & dual episode-switching robustness', () => {
             };
 
             expect(shouldTriggerInitialConnectTimeout(base)).toBe(true);
-            expect(shouldTriggerInitialConnectTimeout({ ...base, overlayDismissed: true })).toBe(false);
+            expect(shouldTriggerInitialConnectTimeout({ ...base, overlayDismissed: true })).toBe(true);
+            expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: false })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, hasUrl: false })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, isPlaying: false })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, hasError: true })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, isResolvingNextEp: true })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, hasReceivedProgress: true })).toBe(false);
             expect(shouldTriggerInitialConnectTimeout({ ...base, progressTicks: 1 })).toBe(false);
-            expect(shouldTriggerInitialConnectTimeout({ ...base, nativeDuration: 120 })).toBe(false);
+            expect(shouldTriggerInitialConnectTimeout({ ...base, nativeDuration: 120 })).toBe(true);
         });
 
         test('guards local stream proxy registration with INITIAL_PROXY_FALLBACK_MS so VlcPlayer cannot stall unmounted', () => {
@@ -129,7 +130,7 @@ describe('Player initial start & dual episode-switching robustness', () => {
             expect(proxySrc).toContain('Protocol.HTTP_1_1');
             expect(proxySrc).toContain('ipv4PreferredDns');
             expect(proxySrc).toContain('acquireHighPerfWifiLock');
-            expect(proxySrc).toContain('SLOW_BYTES_PER_SECOND = 1_800_000L');
+            expect(proxySrc).toContain('SLOW_BYTES_PER_SECOND = 650_000L');
             expect(proxySrc).toContain('MAX_CONNECTIONS = 4');
         });
     });
```

### `__tests__/unit/streamingEnginePhase3Fixes.test.js`

```diff
diff --git a/__tests__/unit/streamingEnginePhase3Fixes.test.js b/__tests__/unit/streamingEnginePhase3Fixes.test.js
index b2f1ecd..8210dfc 100644
--- a/__tests__/unit/streamingEnginePhase3Fixes.test.js
+++ b/__tests__/unit/streamingEnginePhase3Fixes.test.js
@@ -103,18 +103,19 @@ describe('Phase 3 Fix 3: LocalStreamProxyModule.kt streaming fixes', () => {
     expect(ktSrc).toContain('private const val OUTPUT_BUFFER_BYTES = 64 * 1024');
     expect(ktSrc).toContain('private class BufferedFlushTracker');
     expect(ktSrc).toContain('flushTracker.writeAndMaybeFlush(output, buffer, read)');
-    expect(ktSrc).toMatch(/output\.write\(bytes\)\s+output\.flush\(\)/);
+    expect(ktSrc).toMatch(/output\.write\((bytes|buffer)/);
+    expect(ktSrc).toContain('output.flush()');
   });
 
   test('tunes parallel upgrade threshold, connection count, and chunk sizes for responsiveness', () => {
     expect(ktSrc).toContain('private const val MAX_CONNECTIONS = 4');
-    expect(ktSrc).toContain('private const val SLOW_BYTES_PER_SECOND = 1_800_000L');
-    expect(ktSrc).toContain('private const val FIRST_CHUNK_BYTES = 512 * 1024');
+    expect(ktSrc).toContain('private const val SLOW_BYTES_PER_SECOND = 650_000L');
+    expect(ktSrc).toContain('private const val FIRST_CHUNK_BYTES = 256 * 1024');
     expect(ktSrc).toContain('private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024');
   });
 
   test('cancels superseded large streams cleanly and bounds workerExecutor and urlStates', () => {
-    expect(ktSrc).toContain('private val activeLargeStreams = ConcurrentHashMap<String, AtomicBoolean>()');
+    expect(ktSrc).toContain('private val activeLargeStreams = ConcurrentHashMap<String, MutableList<ActiveStreamHandle>>()');
     expect(ktSrc).toContain('private const val WORKER_POOL_THREADS = 12');
     expect(ktSrc).toContain('Executors.newFixedThreadPool(WORKER_POOL_THREADS)');
     expect(ktSrc).toContain('private const val MAX_URL_STATES = 64');
```

### `__tests__/unit/torrentStreamerRangePrioritization.test.js`

```diff
diff --git a/__tests__/unit/torrentStreamerRangePrioritization.test.js b/__tests__/unit/torrentStreamerRangePrioritization.test.js
index 6f20b12..fb6175e 100644
--- a/__tests__/unit/torrentStreamerRangePrioritization.test.js
+++ b/__tests__/unit/torrentStreamerRangePrioritization.test.js
@@ -259,7 +259,7 @@ describe('Torrent Gateway Seek Prioritization, VLC Options & Episode Resolution
       const remoteOpts = buildVlcInitOptions({}, true);
       const localOpts = buildVlcInitOptions({}, true, { isLocalhost: true });
 
-      expect(remoteOpts).toContain('--network-caching=8000');
+      expect(remoteOpts).toContain('--network-caching=5000');
       expect(localOpts).toContain('--network-caching=3000');
       expect(localOpts).toContain('--file-caching=1500');
 
```

### `__tests__/unit/playerAndSandboxConnectionResilience.test.js` (Untracked New File)

*Note: This untracked test file existed prior to our playback fix with proxy/sandbox resilience tests (lines 1–238, with 3 unused-variable lint fixes applied by us) and was extended in Phase 5 with 5 new unit tests covering the playback fixes (lines 239–451). Full verbatim file contents below.*

```javascript
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import React from 'react';
import renderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ProviderSandboxHost from '../../src/components/ProviderSandboxHost';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import { openWebView } from '../../src/utils/wafResolver';
import { useWafStore } from '../../src/utils/wafStore';
import { SANDBOX_RUNTIME } from '../../src/lib/sandbox/generated/sandboxRuntime.generated';
import {
  shouldTriggerInitialConnectTimeout,
  evaluateStallRecoveryAction,
} from '../../src/screens/player/playerHelpers';
import { shouldProxyUrl } from '../../src/utils/localStreamProxy';
import { fetchStreamsFromAddon } from '../../src/utils/addons';

const {
  _streamFileForTests: streamGatewayFile,
} = require('../../nodejs-assets/nodejs-project/torrent-gateway');

describe('Player & Sandbox Connection Resilience Fixes', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useWafStore.getState().clear();
    sandboxBridge.unregister();
    jest.clearAllMocks();
  });

  afterEach(() => {
    sandboxBridge.unregister();
    useWafStore.getState().clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('ProviderSandboxHost remounts inline WebView via reloadKey instead of calling .reload() and preserves triggers queued during remount', async () => {
    jest.useFakeTimers();
    const detachSpy = jest.spyOn(sandboxBridge, 'detachForReload');
    const unregisterSpy = jest.spyOn(sandboxBridge, 'unregister');

    let tree;
    renderer.act(() => {
      tree = renderer.create(<ProviderSandboxHost />);
    });

    const getWebViewNode = () => {
      const json = tree.toJSON();
      return json.children && json.children[0];
    };

    const initialSourceRef = getWebViewNode().props.source;
    expect(initialSourceRef?.baseUrl).toBe('https://provider-sandbox.invalid/');

    // Simulate ready timeout marking startFailed = true while idle
    jest.advanceTimersByTime(10_500);
    expect(sandboxBridge.startFailed).toBe(true);

    // Calling invoke() after an idle startup timeout automatically triggers reloadRequester recovery
    const injectedScripts = [];
    let invokePromise;
    renderer.act(() => {
      invokePromise = sandboxBridge.invoke({
        moduleCode: 'module.exports = { ping: () => true };',
        providerValue: 'test-prov',
        exportName: 'ping',
        args: {},
      });
    });

    // React commits reloadKey bump using detachForReload (preserving pending invoke) instead of unregister
    expect(detachSpy).toHaveBeenCalled();

    // New WebView instance emits ready and fulfills the preserved invoke
    const jsonAfterReload = getWebViewNode();
    expect(jsonAfterReload.props.source).toBe(initialSourceRef);

    renderer.act(() => {
      sandboxBridge.register((s) => injectedScripts.push(s), () => { sandboxBridge.handleReload(); });
      sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));
    });
    expect(injectedScripts.length).toBeGreaterThan(0);
    const frameLiteral = injectedScripts[0].slice('window.__sandboxReceive('.length, injectedScripts[0].lastIndexOf(');true;'));
    const postedMsg = JSON.parse(JSON.parse(frameLiteral));

    renderer.act(() => {
      sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'result', token: postedMsg.token, result: { ok: true } }));
    });
    await expect(invokePromise).resolves.toEqual({ ok: true });

    // Clean unmount uses real unregister()
    unregisterSpy.mockClear();
    renderer.act(() => {
      tree.unmount();
    });
    expect(unregisterSpy).toHaveBeenCalled();
  });

  test('sandboxBridge allows 8 concurrent active invokes without premature queue starvation', async () => {
    const dispatched = [];
    sandboxBridge.register((script) => {
      dispatched.push(script);
    }, () => {});
    sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));

    const promises = Array.from({ length: 8 }, (_, idx) =>
      sandboxBridge.invoke({
        moduleCode: `module.exports = { id: ${idx} };`,
        providerValue: `p-${idx}`,
        exportName: 'getSearchPosts',
        args: {},
      })
    );

    expect(sandboxBridge.activeTokens.size).toBe(8);
    expect(sandboxBridge.waitQueue.length).toBe(0);
    expect(dispatched.length).toBe(8);

    sandboxBridge.unregister();
    await Promise.allSettled(promises);
  });

  test('sandboxDocument attaches error guard on pooled workers and falls back to inline worker when blob worker fails at runtime', () => {
    const docSrc = fs.readFileSync(
      path.join(__dirname, '../../src/lib/sandbox/runtime/sandboxDocument.ts'),
      'utf8'
    );
    expect(docSrc).toContain('let blobWorkersBroken = false;');
    expect(docSrc).toContain('worker.__sandboxDead = true;');
    expect(docSrc).toContain('if (!workerAlive && !worker.__sandboxInline && !forceInline)');
    expect(docSrc).toContain('runWithWorker(true);');
    expect(SANDBOX_RUNTIME).toContain('__sandboxDead');
  });

  test('wafResolver serializes up to 8+ concurrent domain challenges without throwing WAF_DIALOG_BUSY', async () => {
    const seen = [];
    const unsub = useWafStore.subscribe((reqs) => {
      if (reqs.length > 0) {
        const req = reqs[0];
        seen.push(req.url);
        setTimeout(() => {
          req.resolve({ cookies: 'cf_clearance=ok', url: req.url });
          useWafStore.getState().remove(req.id);
        }, 2);
      }
    });

    try {
      const calls = Array.from({ length: 8 }, (_, i) =>
        openWebView(`https://waf-host-${i}.example/search`)
      );
      const results = await Promise.all(calls);
      expect(results).toHaveLength(8);
      expect(seen).toHaveLength(8);
    } finally {
      unsub();
    }
  });

  test('LocalStreamProxyModule persists resolved redirects, resists false-positive upgrades, and recovers parallel stream failures via single-socket Range fallback', () => {
    const ktSrc = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
      'utf8'
    );
    expect(ktSrc).toContain('rememberResolvedUrl(entry, urlState, res)');
    expect(ktSrc).toContain('resolveRequestTarget(entry, urlState)');
    expect(ktSrc).toContain('consecutiveSlowWindows');
    expect(ktSrc).toContain('socketWriteFailed');
    expect(ktSrc).toContain('streamSingleRangeFallback(socket, output, entry, resumePos, endInclusive, cancelled, urlState, touchClientWrite)');
    expect(ktSrc).toContain('streamSingleRangeFallback(socket, output, entry, resumePos, streamEnd, cancelled, urlState, touchClientWrite)');
  });

  test('torrent-gateway dynamically advances read-ahead window while pumping sequential stream bytes', () => {
    const gwSrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );
    expect(gwSrc).toContain('streamedBytes += chunk.length;');
    expect(gwSrc).toContain('setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);');
  });

  test('PlayerScreen clears stale low-water bufferRate once active playback progress resumes', () => {
    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    const clearStart = playerSrc.indexOf('const clearBufferingUi = useCallback');
    const clearSlice = playerSrc.slice(clearStart, clearStart + 650);
    expect(clearSlice).toContain('lastBufferRateRef.current = 100;');
    expect(playerSrc).toContain('if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100)');
    expect(playerSrc).toContain('midPlayErrorRecoveryTimerRef');
  });

  test('Wi-Fi playback resilience: NAT-safe OkHttp pool, NetworkCallback eviction, Low-Latency WifiLock, HLS proxy & router-safe WebTorrent caps', () => {
    const proxyKt = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
      'utf8'
    );
    const providerKt = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt'),
      'utf8'
    );
    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    const helpersSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/player/playerHelpers.js'),
      'utf8'
    );
    const gwSrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );

    expect(proxyKt).toContain('ConnectionPool(16, 30, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('connectTimeout(8, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('readTimeout(30, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('pingInterval(10, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('WIFI_MODE_FULL_LOW_LATENCY');
    expect(proxyKt).toContain('fun setStreamingWifiLock(enabled: Boolean)');
    expect(proxyKt).toContain('ConnectivityManager.NetworkCallback');
    expect(proxyKt).toContain('proxyConnectionPool.evictAll()');
    expect(proxyKt).toContain('hasActiveIpv4Route()');
    expect(proxyKt).toContain('fun proxyHlsTarget(');
    expect(proxyKt).toContain('fun rewriteHlsManifest(');

    expect(providerKt).toContain('ConnectivityManager.NetworkCallback');
    expect(providerKt).toContain('baseHttpClient.connectionPool.evictAll()');

    expect(playerSrc).toContain('setStreamingWifiLock(active)');
    expect(playerSrc).not.toContain('!/\\.m3u8(?:$|\\?)|\\.mpd(?:$|\\?)|\\/playlist\\b/i.test(audioUrl)');
    expect(helpersSrc).toContain('--adaptive-logic=nearoptimal');
    expect(gwSrc).toContain('maxConns: IS_TV_DEVICE ? 45 : 72');
  });

  test('shouldTriggerInitialConnectTimeout stays armed when nativeDuration > 0 or overlayDismissed before first progress tick', () => {
    const base = {
      showInitialLoad: true,
      overlayDismissed: false,
      isReadyToPlay: true,
      hasUrl: true,
      isPlaying: true,
      hasError: false,
      isResolvingNextEp: false,
      isExiting: false,
      hasReceivedProgress: false,
      progressTicks: 0,
      nativeDuration: 0,
    };

    expect(shouldTriggerInitialConnectTimeout({ ...base, nativeDuration: 7200 })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, overlayDismissed: true, nativeDuration: 7200 })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: true })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: false })).toBe(false);
    expect(shouldTriggerInitialConnectTimeout({ ...base, hasReceivedProgress: true })).toBe(false);
    expect(shouldTriggerInitialConnectTimeout({ ...base, progressTicks: 1 })).toBe(false);
  });

  test('shouldProxyUrl enables native proxy for .m3u8 and /playlist URLs while excluding .mpd, loopback, and proxied URLs', () => {
    expect(shouldProxyUrl('https://cdn.example.com/live/master.m3u8?token=abc')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/hls/playlist')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/movie.mp4')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/stream/manifest.mpd?id=1')).toBe(false);
    expect(shouldProxyUrl('http://127.0.0.1:3045/api/stream?infoHash=abc')).toBe(false);
    expect(shouldProxyUrl('http://localhost:8080/video.mp4')).toBe(false);
    expect(shouldProxyUrl('http://[::1]:3045/video.mp4')).toBe(false);
    expect(shouldProxyUrl('http://127.0.0.1:45555/local-stream-proxy/tok/id1/video')).toBe(false);
  });

  test('addons.js merges stream.behaviorHints.proxyHeaders.request into stream.headers with stream.headers precedence', async () => {
    const prevFetch = global.fetch;
    const payload = {
      streams: [
        {
          name: 'RD+ 4K',
          title: 'Movie 4K',
          url: 'https://cdn.example.com/rd-stream.mkv',
          behaviorHints: {
            proxyHeaders: {
              request: {
                Authorization: 'Bearer abc123',
                Referer: 'https://debrid.example/',
              },
            },
          },
        },
        {
          name: 'Direct Override',
          title: 'Movie 1080p',
          url: 'https://cdn.example.com/direct.mkv',
          headers: { Referer: 'https://explicit.example/' },
          behaviorHints: {
            proxyHeaders: {
              request: {
                Referer: 'https://ignored.example/',
                Origin: 'https://origin.example',
              },
            },
          },
        },
      ],
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    });

    try {
      const streams = await fetchStreamsFromAddon(
        { id: 'debrid-proxy-test', name: 'DebridTest', baseUrl: 'https://addon.example', resources: ['stream'] },
        'movie',
        'tt9988776'
      );
      expect(streams).toHaveLength(2);
      expect(streams[0].headers).toEqual({
        Authorization: 'Bearer abc123',
        Referer: 'https://debrid.example/',
      });
      expect(streams[1].headers).toEqual({
        Referer: 'https://explicit.example/',
        Origin: 'https://origin.example',
      });
    } finally {
      global.fetch = prevFetch;
    }
  });

  test('evaluateStallRecoveryAction and onVlcBuffer prevent oscillating bufferRate (0 -> 5 -> 0 -> 5) from postponing recovery past MAX_TOTAL_STALL_MS', () => {
    const progressAt = 10_000;
    const withinCeiling = evaluateStallRecoveryAction({
      forceFullRemount: false,
      isLocalFile: false,
      isTV: false,
      nowMs: progressAt + 16_500,
      lastProgressRealTimeMs: progressAt,
      lastBufferEventMs: progressAt + 16_000,
      lastBufferRate: 5,
    });
    expect(withinCeiling.action).toBe('wait');
    expect(withinCeiling.waitMs).toBeLessThanOrEqual(5_500);

    const pastCeiling = evaluateStallRecoveryAction({
      forceFullRemount: false,
      isLocalFile: false,
      isTV: false,
      nowMs: progressAt + 22_000,
      lastProgressRealTimeMs: progressAt,
      lastBufferEventMs: progressAt + 21_900,
      lastBufferRate: 5,
    });
    expect(pastCeiling.action).toBe('remount');

    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    expect(playerSrc).toContain('stallBufferHighWaterRef');
    expect(playerSrc).toContain('normalizedBufferRate >= stallBufferHighWaterRef.current + 3');
  });

  test('torrent-gateway concurrent EOF/small probe Range request does not deselect active primary playback window', async () => {
    const pieceLength = 1024 * 1024;
    const totalLength = 100 * 1024 * 1024;
    const torrent = {
      pieceLength,
      pieces: new Array(100).fill({}),
      destroyed: false,
      bitfield: { get: () => true },
      critical: jest.fn(),
      select: jest.fn(),
      deselect: jest.fn(),
      _critical: [],
      files: [],
    };
    const primaryReadStream = new PassThrough();
    const probeReadStream = new PassThrough();
    let openCount = 0;
    const file = {
      name: 'concurrent-test.mkv',
      offset: 0,
      length: totalLength,
      select: jest.fn(),
      deselect: jest.fn(),
      createReadStream: jest.fn(() => {
        openCount += 1;
        return openCount === 1 ? primaryReadStream : probeReadStream;
      }),
    };
    torrent.files.push(file);

    const session = {
      infoHash: 'a'.repeat(40),
      torrent,
      activeStreams: 0,
      totalRequests: 0,
      lastAccessAt: Date.now(),
    };

    const makeMockReq = (rangeHeader) => {
      const req = new EventEmitter();
      req.headers = rangeHeader ? { range: rangeHeader } : {};
      req.destroyed = false;
      req.aborted = false;
      return req;
    };
    const makeMockRes = () => {
      const res = new PassThrough();
      res.writeHead = jest.fn();
      res.destroyed = false;
      return res;
    };

    const primaryReq = makeMockReq('bytes=0-104857599');
    const primaryRes = makeMockRes();
    const primaryPromise = streamGatewayFile(primaryReq, primaryRes, session, 0, '');

    // Wait a tick so primary stream reaches stream.pipe / active window state
    await new Promise((r) => setTimeout(r, 20));
    expect(session._readAheadWindow).toEqual({ from: 0, to: 64 });
    expect(session._lastRangeStartPiece).toBe(0);
    torrent.deselect.mockClear();

    // Concurrent tail probe near EOF (last 1 MB)
    const probeReq = makeMockReq(`bytes=${totalLength - 1024 * 1024}-${totalLength - 1}`);
    const probeRes = makeMockRes();
    const probePromise = streamGatewayFile(probeReq, probeRes, session, 0, '');
    await new Promise((r) => setTimeout(r, 20));

    // Finish probe stream cleanly
    probeReadStream.end(Buffer.alloc(16));
    await probePromise;

    // Primary read-ahead window & _lastRangeStartPiece must remain intact and NOT deselected
    expect(session._readAheadWindow).toEqual({ from: 0, to: 64 });
    expect(session._lastRangeStartPiece).toBe(0);
    expect(torrent.deselect).not.toHaveBeenCalled();

    // Clean up primary stream and eviction timer
    primaryReadStream.end(Buffer.alloc(16));
    await primaryPromise;
    if (session._evictTimer) {
      clearTimeout(session._evictTimer);
      session._evictTimer = null;
    }
  });
});
```


---

## 3. Verbatim Final-State Verification Checklist (With Line Numbers)

### 3.1 `LocalStreamProxyModule.kt`

#### Constants, `UrlProbeState`, `ActiveStreamHandle`, `ParallelFallbackException`, and `activeLargeStreams` map (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:65-160`)

```kotlin
    companion object {
        private const val PATH_PREFIX = "/local-stream-proxy/"
        private const val MAX_REGISTERED_STREAMS = 32
        private const val MAX_URL_STATES = 64
        private const val MAX_CONNECTIONS = 4
        private const val WORKER_POOL_THREADS = 12
        private const val MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 3
        private const val STALE_LARGE_STREAM_NANOS = 2_000_000_000L
        private const val SLOW_BYTES_PER_SECOND = 650_000L
        private const val SEVERELY_STARVED_BYTES_PER_SECOND = 300_000L
        private const val MEASURE_MIN_NANOS = 2_000_000_000L
        private const val MEASURE_MIN_BYTES = 512L * 1024L
        private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
        private const val FIRST_CHUNK_BYTES = 256 * 1024
        private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
        private const val IO_BUFFER_BYTES = 128 * 1024
        private const val OUTPUT_BUFFER_BYTES = 64 * 1024
        private const val FLUSH_SMALL_READ_BYTES = 16 * 1024
        private const val READ_AHEAD_MAX_CHUNKS = 128
        private const val MAX_UPSTREAM_RECONNECTS = 5
        private const val MAX_CHUNK_ATTEMPTS = 4
        private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
        private const val HOST_LIMIT_RECOVERY_NANOS = 60_000_000_000L
        private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L
        private const val DNS_CACHE_TTL_NANOS = 45_000_000_000L
        private const val MAX_DNS_CACHE_ENTRIES = 128
        private const val MAX_HLS_MANIFEST_BYTES = 8 * 1024 * 1024
        private val HLS_URI_ATTR_REGEX = Regex("""URI="([^"]+)"""")

        private val HOP_BY_HOP_REQUEST_HEADERS = setOf(
            "host", "connection", "keep-alive", "proxy-authenticate",
            "proxy-authorization", "te", "trailers", "transfer-encoding",
            "upgrade", "content-length", "range", "accept-encoding"
        )
    }

    private data class StreamEntry(
        val id: String,
        val url: String,
        val headers: Map<String, String>
    )

    private class UrlProbeState {
        @Volatile var parallel: Boolean = false
        @Volatile var unsuitable: Boolean = false
        @Volatile var unsuitableAtNs: Long = 0L
        @Volatile var requiresBoundedRanges: Boolean = false
        @Volatile var boundedChunkBytes: Long = MAX_CHUNK_BYTES.toLong()
        @Volatile var rangeUnsupported: Boolean = false
        @Volatile var totalLength: Long = -1L
        @Volatile var contentType: String = "video/mp4"
        @Volatile var resolvedUrl: String? = null
    }

    private class ActiveStreamHandle(
        val cancelled: AtomicBoolean,
        val lastWriteAtNs: AtomicLong = AtomicLong(System.nanoTime())
    )

    private class ParallelFallbackException(message: String) : IOException(message)

    private sealed class ReadAheadItem {
        class Data(val bytes: ByteArray) : ReadAheadItem()
        class UpgradeParallel(val nextPos: Long) : ReadAheadItem()
        class Error(val error: IOException) : ReadAheadItem()
        object Eof : ReadAheadItem()
    }

    private class BufferedFlushTracker(
        private val onClientWrite: (() -> Unit)? = null
    ) {
        private var firstWriteFlushed = false
        private var unflushedBytes = 0

        fun writeAndMaybeFlush(output: OutputStream, buffer: ByteArray, length: Int) {
            output.write(buffer, 0, length)
            onClientWrite?.invoke()
            unflushedBytes += length
            if (!firstWriteFlushed || length < FLUSH_SMALL_READ_BYTES || unflushedBytes >= OUTPUT_BUFFER_BYTES) {
                output.flush()
                firstWriteFlushed = true
                unflushedBytes = 0
            }
        }
    }

    private val authToken: String = ByteArray(16).let { bytes ->
        SecureRandom().nextBytes(bytes)
        bytes.joinToString("") { "%02x".format(it) }
    }

    private val streams = LinkedHashMap<String, StreamEntry>(16, 0.75f, true)
    private val urlStates = LinkedHashMap<String, UrlProbeState>(MAX_URL_STATES, 0.75f, true)
    private val activeLargeStreams = ConcurrentHashMap<String, MutableList<ActiveStreamHandle>>()
    private val hostLimits = ConcurrentHashMap<String, AtomicInteger>()
    private val hostLimitDroppedAt = ConcurrentHashMap<String, Long>()
```

#### `httpClient` & `parallelHttpClient` timeouts (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:355-378`)

```kotlin
    private val httpClient: OkHttpClient by lazy {
        proxyClientInitialized.set(true)
        registerNetworkCallbackIfNeeded()
        OkHttpClientProvider.getOkHttpClient().newBuilder()
            .dispatcher(buildProxyDispatcher())
            .connectionPool(proxyConnectionPool)
            .dns(ipv4PreferredDns)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .pingInterval(10, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    // Force HTTP/1.1 on parallel Range workers so each worker uses its own TCP socket
    // instead of multiplexing all Range chunks down one congested HTTP/2 socket.
    private val parallelHttpClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .protocols(listOf(Protocol.HTTP_1_1))
            .build()
    }
```

#### `unregisterStream`, `ensureServerStarted` (`client.soTimeout = 30_000`), and `stopServer` cleanup (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:491-565`)

```kotlin
    @ReactMethod
    fun unregisterStream(proxyUrlOrId: String?) {
        if (proxyUrlOrId.isNullOrBlank()) return
        val key = if (proxyUrlOrId.contains(PATH_PREFIX)) {
            val afterPrefix = proxyUrlOrId.substringAfter(PATH_PREFIX)
            val segments = afterPrefix.split('/')
            segments.getOrNull(1) ?: ""
        } else {
            proxyUrlOrId.trim()
        }
        if (key.isNotEmpty()) {
            activeLargeStreams.remove(key)?.let { handles ->
                synchronized(handles) {
                    handles.forEach { it.cancelled.set(true) }
                    handles.clear()
                }
            }
            var removedEntry: StreamEntry? = null
            val isEmptyAfter = synchronized(streams) {
                removedEntry = streams.remove(key)
                streams.isEmpty()
            }
            removedEntry?.let { removeUrlStateIfUnused(it.url) }
            if (isEmptyAfter && !jsWifiLockRequested) {
                releaseWifiLock()
            }
        }
    }

    private fun ensureServerStarted(): Int {
        synchronized(serverLock) {
            val existing = serverSocket
            if (running && existing != null && !existing.isClosed && serverPort > 0) {
                return serverPort
            }
            val ss = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
            serverSocket = ss
            serverPort = ss.localPort
            running = true
            val acceptThread = Thread({
                while (running && !ss.isClosed) {
                    try {
                        val client = ss.accept()
                        client.tcpNoDelay = true
                        client.soTimeout = 30_000
                        connectionExecutor.execute { handleClientSocket(client) }
                    } catch (_: IOException) {
                        if (!running) break
                    } catch (_: Throwable) {
                    }
                }
            }, "AdmStreamProxyAccept").apply { isDaemon = true }
            acceptThread.start()
            return serverPort
        }
    }

    private fun stopServer() {
        synchronized(serverLock) {
            running = false
            try {
                serverSocket?.close()
            } catch (_: Throwable) {
            }
            serverSocket = null
            serverPort = -1
        }
        activeLargeStreams.values.forEach { handles ->
            synchronized(handles) {
                handles.forEach { it.cancelled.set(true) }
                handles.clear()
            }
        }
        activeLargeStreams.clear()
        synchronized(streams) {
```

#### `handleClientSocket` header parsing and `sock.soTimeout = 0` reset (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:777-804`)

```kotlin
    private fun handleClientSocket(socket: Socket) {
        try {
            socket.use { sock ->
                val input = BufferedInputStream(sock.getInputStream(), 8192)
                val output = BufferedOutputStream(sock.getOutputStream(), OUTPUT_BUFFER_BYTES)

                val requestLine = readHttpLine(input) ?: return
                val parts = requestLine.split(' ')
                if (parts.size < 2) return
                val method = parts[0].uppercase(Locale.US)
                val fullTarget = parts[1]
                val rawPath = fullTarget.substringBefore('?')
                val rawQuery = fullTarget.substringAfter('?', "")

                val reqHeaders = HashMap<String, String>()
                while (true) {
                    val line = readHttpLine(input) ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        reqHeaders[line.substring(0, colon).trim().lowercase(Locale.US)] =
                            line.substring(colon + 1).trim()
                    }
                }
                // Timeout applies only while reading HTTP request headers; a paused
                // playback socket must not trigger SocketTimeoutException mid-pause.
                try { sock.soTimeout = 0 } catch (_: Throwable) {}

```

#### `proxyStreamRequest` bounded `activeLargeStreams` concurrency tracking (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:947-1014`)

```kotlin
    private fun proxyStreamRequest(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        method: String,
        rawRangeHeader: String?
    ) {
        val cancelled = AtomicBoolean(false)
        val streamHandle = ActiveStreamHandle(cancelled)
        val urlState = getOrCreateUrlState(entry.url)
        val (reqStart, reqEnd) = parseRangeHeader(rawRangeHeader, urlState.totalLength)
        val remainingEstimate = if (reqEnd != null) {
            reqEnd - reqStart + 1
        } else if (urlState.totalLength > 0) {
            urlState.totalLength - reqStart
        } else {
            Long.MAX_VALUE
        }
        val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
        val handles = if (isLargeStreamRequest) {
            activeLargeStreams.computeIfAbsent(entry.id) { mutableListOf() }
        } else {
            null
        }
        if (handles != null) {
            val nowNs = System.nanoTime()
            synchronized(handles) {
                val iter = handles.iterator()
                while (iter.hasNext()) {
                    val h = iter.next()
                    if (h.cancelled.get()) {
                        iter.remove()
                    } else if (handles.size >= 2 && (nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
                        h.cancelled.set(true)
                        iter.remove()
                    }
                }
                while (handles.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
                    val oldest = handles.removeAt(0)
                    oldest.cancelled.set(true)
                }
                handles.add(streamHandle)
            }
        }
        try {
            proxyStreamRequestInner(
                socket = socket,
                output = output,
                entry = entry,
                method = method,
                rawRangeHeader = rawRangeHeader,
                urlState = urlState,
                reqStart = reqStart,
                reqEnd = reqEnd,
                cancelled = cancelled,
                streamHandle = streamHandle
            )
        } finally {
            if (handles != null) {
                synchronized(handles) {
                    handles.remove(streamHandle)
                    if (handles.isEmpty()) {
                        activeLargeStreams.remove(entry.id, handles)
                    }
                }
            }
        }
    }
```

#### `proxyStreamRequestInner` bounded `206 Partial Content` framing and parallel upgrade fallback (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:1249-1367`)

```kotlin
                // Never emit unsolicited 206 Partial Content for a non-Range GET request.
                val outStatus = when {
                    rawRangeHeader == null && status == 206 -> 200
                    rawRangeHeader != null && status == 206 -> 206
                    else -> status
                }
                val rawEndClamped = reqEnd != null && totalLength > 0 && reqEnd >= totalLength
                val computedEnd = when {
                    reqEnd != null -> if (totalLength > 0) minOf(reqEnd, totalLength - 1) else reqEnd
                    totalLength > 0 -> totalLength - 1
                    respLen > 0 -> reqStart + respLen - 1
                    else -> -1L
                }
                if (rawRangeHeader != null && totalLength > 0 && (reqStart >= totalLength || (computedEnd in 0 until reqStart))) {
                    writeRangeNotSatisfiable(output, totalLength)
                    return
                }
                val expectedRequestedLen = if (computedEnd >= reqStart) (computedEnd - reqStart + 1) else -1L
                val unexpectedBounded206 =
                    status == 206 &&
                    totalLength > reqStart &&
                    respLen > 0 &&
                    expectedRequestedLen > 0 &&
                    respLen < expectedRequestedLen
                if ((probedBoundedOnOpen || unexpectedBounded206) && status == 206 && totalLength > 0 && respLen > 0) {
                    urlState.requiresBoundedRanges = true
                    urlState.boundedChunkBytes = respLen.coerceIn(FIRST_CHUNK_BYTES.toLong(), 8L * 1024L * 1024L)
                }
                val outLength = when {
                    totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
                    status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
                    (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
                    rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
                    respLen >= 0 -> respLen
                    expectedRequestedLen > 0 -> expectedRequestedLen
                    else -> -1L
                }

                if (status == 200 && rawRangeHeader == null && !acceptRanges) {
                    urlState.rangeUnsupported = true
                }

                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = ct,
                    start = reqStart,
                    endInclusive = computedEnd,
                    totalLength = totalLength,
                    contentLength = outLength,
                    acceptRanges = acceptRanges,
                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !unexpectedBounded206 && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
                )
                headersSent = true
                touchClientWrite()

                if (method == "HEAD" || body == null || status >= 400) {
                    return
                }

                val streamEnd = if (outLength > 0) (reqStart + outLength - 1) else computedEnd
                val upgradePos = streamSingleWithReadAhead(
                    socket = socket,
                    output = output,
                    entry = entry,
                    initialCall = call,
                    initialResponse = res,
                    startPos = reqStart,
                    computedEnd = streamEnd,
                    totalLength = totalLength,
                    contentType = ct,
                    acceptRanges = acceptRanges,
                    urlState = urlState,
                    cancelled = cancelled,
                    onClientWrite = touchClientWrite
                )
                if (upgradePos != null && !cancelled.get() && !socket.isClosed && streamEnd >= upgradePos) {
                    val parallelCancel = AtomicBoolean(false)
                    val parallelCursor = AtomicLong(upgradePos)
                    val socketWriteFailed = AtomicBoolean(false)
                    try {
                        streamParallelChunks(
                            socket = socket,
                            output = output,
                            entry = entry,
                            startPos = upgradePos,
                            endInclusive = streamEnd,
                            urlState = urlState,
                            cancelled = parallelCancel,
                            parentCancelled = cancelled,
                            deliveredPos = parallelCursor,
                            socketWriteFailed = socketWriteFailed,
                            onBeforeFirstWrite = {
                                urlState.parallel = true
                                touchClientWrite()
                                output.flush()
                            },
                            onClientWrite = touchClientWrite
                        )
                        return
                    } catch (t: Throwable) {
                        if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                            if (!socket.isClosed && !cancelled.get()) {
                                markUnsuitable(urlState)
                            }
                            if (t is IOException) throw t
                            throw IOException("Parallel upgrade stream failed", t)
                        }
                        // Recover seamlessly from the last byte delivered to VLC on a single Range socket.
                        markUnsuitable(urlState)
                        val resumePos = parallelCursor.get()
                        if (resumePos <= streamEnd) {
                            streamSingleRangeFallback(socket, output, entry, resumePos, streamEnd, cancelled, urlState, touchClientWrite)
                        }
                        return
                    }
                }
                output.flush()
            }
```

#### `streamSingleWithReadAhead` network-only `activeReadNanos`, upgrade gating, and bounded chunk continuation loop (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:1481-1586`)

```kotlin
                    var shouldReconnect = false
                    var boundedChunkContinue = false
                    var pendingError: IOException? = null
                    try {
                        while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                            val maxRead = if (computedEnd >= 0) {
                                minOf(buffer.size.toLong(), computedEnd - producerPos + 1).toInt()
                            } else {
                                buffer.size
                            }
                            if (maxRead <= 0) break

                            // Measure strictly upstream network read() latency (excluding queue backpressure).
                            val readStartNs = System.nanoTime()
                            val read = bodyStream.read(buffer, 0, maxRead)
                            val readElapsedNs = System.nanoTime() - readStartNs
                            if (read < 0) {
                                if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                                    boundedChunkContinue = true
                                } else if (
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    computedEnd >= producerPos
                                ) {
                                    if (reconnects < MAX_UPSTREAM_RECONNECTS) {
                                        shouldReconnect = true
                                    } else {
                                        pendingError = IOException("Upstream truncated early at $producerPos of $computedEnd")
                                    }
                                }
                                break
                            }
                            if (read == 0) continue

                            val copy = buffer.copyOf(read)
                            if (!enqueueItem(ReadAheadItem.Data(copy))) {
                                return@submit
                            }
                            producerPos += read
                            reconnects = 0

                            if (queue.size <= 4) {
                                measuredBytes += read
                                activeReadNanos += readElapsedNs
                            } else {
                                measuredBytes = 0L
                                activeReadNanos = 0L
                                consecutiveSlowWindows = 0
                            }

                            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                            val canUpgradeNow =
                                !isUnsuitable(urlState) &&
                                    !urlState.requiresBoundedRanges &&
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    isMediaStreamSuitableForParallel(contentType, totalLength) &&
                                    computedEnd >= producerPos &&
                                    (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
                                    hostLimitFor(hostKeyUrl).get() > 1

                            if (canUpgradeNow && measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) {
                                val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
                                val bufferHeadroomLow = queue.size <= 4
                                val severelyStarved = bytesPerSec < SEVERELY_STARVED_BYTES_PER_SECOND && queue.size <= 2
                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && bufferHeadroomLow) {
                                    consecutiveSlowWindows += 1
                                } else {
                                    consecutiveSlowWindows = 0
                                }
                                if ((consecutiveSlowWindows >= 3 || severelyStarved) && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
                                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                                    terminalSent = enqueueItem(ReadAheadItem.UpgradeParallel(producerPos))
                                    return@submit
                                }
                                measuredBytes = 0L
                                activeReadNanos = 0L
                            }
                        }
                    } catch (ioe: IOException) {
                        if (!isStopped() && acceptRanges && totalLength > 0 && computedEnd >= producerPos && reconnects < MAX_UPSTREAM_RECONNECTS) {
                            shouldReconnect = true
                        } else {
                            pendingError = ioe
                        }
                    } finally {
                        try { resp.close() } catch (_: Throwable) {}
                        activeResp = null
                    }

                    if (pendingError != null) {
                        throw pendingError
                    }
                    if (boundedChunkContinue && !isStopped()) {
                        continue
                    }
                    if (shouldReconnect && !isStopped()) {
                        if (!urlState.requiresBoundedRanges) {
                            reconnects += 1
                            try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { break }
                        }
                        continue
                    }
                    break
                }
                if (!isStopped() && !terminalSent) {
```

#### `disableParallelForHost`, `streamSingleRangeFallback`, `streamParallelChunks` (`FIRST_CHUNK_BYTES`), and `fetchChunkBytes` (`429`/`403`/`503` fallback) (`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:1762-2001`)

```kotlin
    private fun disableParallelForHost(url: String, urlState: UrlProbeState) {
        val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
        val atom = hostLimits.getOrPut(host) { AtomicInteger(MAX_CONNECTIONS) }
        atom.set(1)
        hostLimitDroppedAt[host] = System.nanoTime()
        markUnsuitable(urlState)
    }

    private fun streamSingleRangeFallback(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        cancelled: AtomicBoolean,
        urlState: UrlProbeState? = null,
        onClientWrite: (() -> Unit)? = null
    ) {
        var cursor = startPos
        var reconnects = 0
        val buffer = ByteArray(IO_BUFFER_BYTES)
        val flushTracker = BufferedFlushTracker(onClientWrite)
        while (!cancelled.get() && !socket.isClosed && (endInclusive < 0 || cursor <= endInclusive)) {
            val boundedCap = urlState?.boundedChunkBytes?.let { minOf(MAX_CHUNK_BYTES.toLong(), it) } ?: MAX_CHUNK_BYTES.toLong()
            val rangeSpec = if (urlState?.requiresBoundedRanges == true && endInclusive >= cursor) {
                val chunkEnd = minOf(endInclusive, cursor + boundedCap - 1)
                "bytes=$cursor-$chunkEnd"
            } else if (endInclusive >= cursor) {
                "bytes=$cursor-$endInclusive"
            } else {
                "bytes=$cursor-"
            }
            val (targetUrl, targetHeaders) = if (urlState != null) resolveRequestTarget(entry, urlState) else (entry.url to entry.headers)
            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", rangeSpec)
            var call = httpClient.newCall(req)
            try {
                var res = call.execute()
                if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && urlState != null && targetUrl != entry.url) {
                    res.close()
                    urlState.resolvedUrl = null
                    call = httpClient.newCall(buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec))
                    res = call.execute()
                }
                res.use { activeRes ->
                    if (activeRes.code != 206 && !(cursor == 0L && activeRes.code == 200)) {
                        throw IOException("Fallback range failed with status ${activeRes.code}")
                    }
                    if (urlState != null) rememberResolvedUrl(entry, urlState, activeRes)
                    val stream = activeRes.body?.byteStream() ?: throw IOException("Empty fallback body")
                    while (!cancelled.get() && !socket.isClosed && (endInclusive < 0 || cursor <= endInclusive)) {
                        val toRead = if (endInclusive >= 0) {
                            minOf(buffer.size.toLong(), endInclusive - cursor + 1).toInt()
                        } else {
                            buffer.size
                        }
                        if (toRead <= 0) break
                        val read = stream.read(buffer, 0, toRead)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        cursor += read
                        reconnects = 0
                    }
                }
                if (endInclusive < 0 || cursor > endInclusive || cancelled.get() || socket.isClosed) {
                    output.flush()
                    return
                }
                if (urlState?.requiresBoundedRanges == true) {
                    continue
                }
                if (reconnects >= MAX_UPSTREAM_RECONNECTS) {
                    throw IOException("Fallback range truncated at $cursor of $endInclusive")
                }
                reconnects += 1
                try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { return }
            } catch (e: IOException) {
                try { call.cancel() } catch (_: Throwable) {}
                if (cancelled.get() || socket.isClosed || reconnects >= MAX_UPSTREAM_RECONNECTS || endInclusive < cursor) {
                    cancelled.set(true)
                    throw e
                }
                reconnects += 1
                try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { return }
            }
        }
    }

    private fun streamParallelChunks(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean? = null,
        deliveredPos: AtomicLong? = null,
        socketWriteFailed: AtomicBoolean? = null,
        onBeforeFirstWrite: (() -> Unit)? = null,
        onClientWrite: (() -> Unit)? = null
    ) {
        if (startPos > endInclusive) return
        deliveredPos?.set(startPos)
        val inFlightCalls = ConcurrentHashMap.newKeySet<Call>()
        val futures = ArrayDeque<Future<ByteArray>>()
        var nextChunkStart = startPos
        var chunkSize = FIRST_CHUNK_BYTES

        fun isAborted(): Boolean =
            cancelled.get() || (parentCancelled?.get() == true) || socket.isClosed || socket.isOutputShutdown

        fun submitNextChunk() {
            if (isAborted() || nextChunkStart > endInclusive) return
            val cStart = nextChunkStart
            val cEnd = minOf(endInclusive, cStart + chunkSize - 1)
            nextChunkStart = cEnd + 1
            chunkSize = minOf(MAX_CHUNK_BYTES, chunkSize * 2)

            val fut = workerExecutor.submit(Callable {
                fetchChunkBytes(entry, cStart, cEnd, cancelled, parentCancelled, inFlightCalls, urlState)
            })
            futures.addLast(fut)
        }

        try {
            // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
            // with concurrent Range bursts before the first chunk succeeds.
            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(hostKeyUrl).get()))
            for (i in 0 until initialConcurrency) {
                submitNextChunk()
            }
            var firstWriteDone = false
            while (futures.isNotEmpty() && !isAborted()) {
                val fut = futures.removeFirst()
                var bytes: ByteArray? = null
                while (!isAborted()) {
                    try {
                        bytes = fut.get(250, TimeUnit.MILLISECONDS)
                        break
                    } catch (_: TimeoutException) {
                        // Poll cancellation every 250ms so superseded seeks cancel promptly.
                    }
                }
                if (bytes == null || isAborted()) break
                try {
                    if (!firstWriteDone) {
                        firstWriteDone = true
                        onBeforeFirstWrite?.invoke()
                    }
                    output.write(bytes)
                    onClientWrite?.invoke()
                    output.flush()
                    deliveredPos?.addAndGet(bytes.size.toLong())
                } catch (writeErr: IOException) {
                    socketWriteFailed?.set(true)
                    throw writeErr
                }
                // Keep sliding window topped up only while host hasn't been throttled to 1
                val limit = maxOf(1, hostLimitFor(resolveRequestTarget(entry, urlState).first).get())
                while (futures.size < limit && nextChunkStart <= endInclusive) {
                    submitNextChunk()
                }
            }
            try {
                output.flush()
            } catch (writeErr: IOException) {
                socketWriteFailed?.set(true)
                throw writeErr
            }
        } catch (t: Throwable) {
            cancelled.set(true)
            throw t
        } finally {
            cancelled.set(true)
            inFlightCalls.forEach { try { it.cancel() } catch (_: Throwable) {} }
            futures.forEach { try { it.cancel(true) } catch (_: Throwable) {} }
        }
    }

    private fun fetchChunkBytes(
        entry: StreamEntry,
        start: Long,
        end: Long,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean?,
        inFlightCalls: MutableSet<Call>,
        urlState: UrlProbeState
    ): ByteArray {
        val expectedLen = (end - start + 1).toInt()
        var lastErr: IOException? = null
        fun isReqCancelled(): Boolean = cancelled.get() || (parentCancelled?.get() == true)
        for (attempt in 1..MAX_CHUNK_ATTEMPTS) {
            if (isReqCancelled()) throw IOException("Proxy request cancelled")
            val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$start-$end")
            val call = parallelHttpClient.newCall(req)
            inFlightCalls.add(call)
            try {
                call.execute().use { res ->
                    if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && targetUrl != entry.url) {
                        urlState.resolvedUrl = null
                        throw IOException("Resolved CDN URL rejected (${res.code}), retrying origin")
                    }
                    if (res.code == 429 || res.code == 503 || res.code == 403) {
                        disableParallelForHost(targetUrl, urlState)
                        throw ParallelFallbackException("Upstream rejected parallel chunk (${res.code})")
                    }
                    if (res.code != 206) {
                        if (res.code == 200) {
                            markUnsuitable(urlState)
                        }
                        throw IOException("Unexpected range status ${res.code}")
                    }
                    rememberResolvedUrl(entry, urlState, res)
                    val body = res.body ?: throw IOException("Empty chunk body")
                    val bytes = body.bytes()
                    if (bytes.size < expectedLen) {
                        throw IOException("Truncated chunk: received ${bytes.size} of $expectedLen bytes")
                    }
                    if (bytes.size > expectedLen) {
                        return bytes.copyOfRange(0, expectedLen)
                    }
                    return bytes
                }
            } catch (pfe: ParallelFallbackException) {
                throw pfe
            } catch (e: IOException) {
                lastErr = e
                if (isReqCancelled()) throw e
                if (attempt < MAX_CHUNK_ATTEMPTS) {
                    try { Thread.sleep(250L * attempt) } catch (_: InterruptedException) { throw e }
                }
            } finally {
                inFlightCalls.remove(call)
            }
        }
        throw lastErr ?: IOException("Chunk download failed")
    }
```

### 3.2 `localStreamProxy.js` & Addon Headers

#### `shouldProxyUrl` in `src/utils/localStreamProxy.js:1-18`

```javascript
import { NativeModules, Platform } from 'react-native';

const PROXY_PATH_SEGMENT = '/local-stream-proxy/';

export const isLocalProxyUrl = (rawUrl) =>
  typeof rawUrl === 'string' && rawUrl.includes(PROXY_PATH_SEGMENT);

export const shouldProxyUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Already proxied, loopback (torrent gateway), or DASH (.mpd) manifest.
  // HLS (.m3u8 / /playlist) routes through LocalStreamProxyModule's manifest rewriter.
  if (isLocalProxyUrl(trimmed)) return false;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(trimmed)) return false;
  if (/\.mpd(?:$|\?)/i.test(trimmed)) return false;
  return true;
};
```

#### `mergeAddonStreamHeaders` and inbuilt resolver header normalization in `src/utils/addons.js:351-410`

```javascript
const mergeAddonStreamHeaders = (stream) => {
    const proxyHeaders = stream?.behaviorHints?.proxyHeaders?.request;
    const directHeaders = stream?.headers;
    const hasProxyHeaders = Boolean(proxyHeaders && typeof proxyHeaders === 'object' && !Array.isArray(proxyHeaders));
    const hasDirectHeaders = Boolean(directHeaders && typeof directHeaders === 'object' && !Array.isArray(directHeaders));
    if (!hasProxyHeaders && !hasDirectHeaders) return undefined;
    const merged = {
        ...(hasProxyHeaders ? proxyHeaders : {}),
        ...(hasDirectHeaders ? directHeaders : {}),
    };
    return Object.keys(merged).length > 0 ? merged : undefined;
};

export const fetchStreamsFromAddon = async (addon, type, id, season, episode, signal) => {
    // Hoist queryId and cacheKey before the try block so the outer catch can
    // safely call inflightRequests.delete(cacheKey) without a ReferenceError.
    const baseId = extractBaseMediaId(id);
    const hasEpisodeCoords =
        season !== undefined && season !== null && String(season).trim() !== '' &&
        episode !== undefined && episode !== null && String(episode).trim() !== '';
    const queryId = type === 'series' && hasEpisodeCoords
        ? `${baseId}:${season}:${episode}`
        : id;
    const cacheKey = `${addon?.id || 'addon'}:${type}:${queryId}`;
    try {
        if (signal?.aborted) return [];

        // Check if this addon has a direct resolver function or matches our in-app registry.
        // If baseUrl is NOT present, it is an in-app addon/aggregator and MUST run its resolver.
        let activeResolver = typeof addon?.resolver === 'function' ? addon.resolver : null;
        if (!activeResolver && !addon?.baseUrl) {
            if (addon?.id && INBUILT_ADDON_REGISTRY[addon.id]?.resolver) {
                activeResolver = INBUILT_ADDON_REGISTRY[addon.id].resolver;
            } else if (addon?.name && INBUILT_ADDON_REGISTRY[addon.name]?.resolver) {
                activeResolver = INBUILT_ADDON_REGISTRY[addon.name].resolver;
            }
        }
        if (typeof activeResolver === 'function') {
            const cachedInApp = getCachedResponse(cacheKey);
            if (cachedInApp) {
                return cachedInApp;
            }
            const streams = await activeResolver({
                type,
                id: baseId,
                season,
                episode,
                gatewayIp: addon?.gatewayIp,
                signal,
            });
            const normalized = Array.isArray(streams)
                ? streams.map((stream) => {
                    const normalizedHeaders = mergeAddonStreamHeaders(stream);
                    return normalizedHeaders ? { ...stream, headers: normalizedHeaders } : stream;
                })
                : [];
            if (normalized.length > 0 && !signal?.aborted) {
                setCachedResponse(cacheKey, normalized);
            }
            return normalized;
```

#### Remote addon `mappedStreams` header normalization in `src/utils/addons.js:571-605`

```javascript
            // Tag every playable stream with the addon name so the UI can tab/filter them.
            const mappedStreams = parsedStreams.map((stream, idx) => {
                const normalizedHeaders = mergeAddonStreamHeaders(stream);

                return {
                    ...stream,
                    ...(normalizedHeaders ? { headers: normalizedHeaders } : {}),
                    addonName: addon.name,
                    addonId: addon.id,
                // Preserve the original order this stream appears in the addon's response.
                addonOrder: idx,
                title: stream.title || stream.description || 'Unknown Stream',
                name: stream.name || addon.name,
                size: (() => {
                    const bytes = stream.behaviorHints?.videoSize || stream.size || stream.filesize;
                    if (typeof bytes === 'number' && bytes > 0) {
                        if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                        if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
                        return `${(bytes / 1024).toFixed(0)} KB`;
                    }
                    if (typeof bytes === 'string' && /^\d+$/.test(bytes)) {
                        const bytesNum = parseInt(bytes, 10);
                        if (bytesNum >= 1024 * 1024 * 1024) return `${(bytesNum / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                        if (bytesNum >= 1024 * 1024) return `${(bytesNum / (1024 * 1024)).toFixed(1)} MB`;
                        return `${(bytesNum / 1024).toFixed(0)} KB`;
                    }
                    return extractSizeFromTitle(stream.title || stream.description || '');
                })(),
                quality: extractQuality(stream.name || stream.title || 'Unknown'),
                languages: detectLanguagesFromFields(stream.title, stream.description, stream.name),
                isCached: !!(stream.behaviorHints?.cached),
                seeders: extractSeeders(stream.title || stream.description || ''),
                debridTag: extractDebridProvider(stream.name || ''),
                };
            });
```

#### `headers` navigation parameter in `src/screens/StreamListScreen.js:1245-1264`

```javascript
          background: meta?.background || '',
          startTime: stream.position || route.params?.resumePosition || 0,
          id: meta?.id || id,
          season: season,
          episode: episode,
          mediaType: streamType || meta?.type,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
          quality: stream.quality || undefined,
          stream: stream,
          selectedStream: stream,
          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
          availableStreams: sortStreams(streams),
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || targetProvider || null,
          targetProviderName: stream.addonName || targetProviderName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: targetPostLink || null,
          targetPostTitle: targetPostTitle || null,
        });
```

#### `headers` navigation parameter in `src/components/InlineStreamList.js:478-499`

```javascript
        navigation.navigate('Player', {
          url: playableUrl,
          title: stream.title || stream.name || 'Streaming Video',
          mediaTitle: meta?.name || 'Streaming Video',
          poster: meta?.poster || '',
          background: meta?.background || '',
          id: meta?.id || meta?.imdb_id,
          mediaType: meta?.type || 'movie',
          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
          availableStreams: streams,
          stream: stream,
          selectedStream: stream,
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || null,
          targetProviderName: stream.addonName || stream.providerName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: stream.postLink || null,
          targetPostTitle: stream.postTitle || null,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
        });
      } else {
```

### 3.3 `PlayerScreen.js` & `playerHelpers.js`

#### `onVlcBuffer` monotonic `stallBufferHighWaterRef` tracking in `src/screens/PlayerScreen.js:3474-3515`

```javascript
    const onVlcBuffer = useCallback((data) => {
        // VLC sends { bufferRate: float(0-100) } — NOT an isBuffering bool.
        const prevBufferRate = lastBufferRateRef.current;
        const bufferRate = data?.bufferRate !== undefined ? Number(data.bufferRate) : 0;
        const normalizedBufferRate = Number.isFinite(bufferRate)
            ? clamp(bufferRate, 0, 100)
            : prevBufferRate;
        const buffering = normalizedBufferRate < 100;
        lastBufferRateRef.current = normalizedBufferRate;

        // Only cancel error watchdog / auto-retry when buffer is actually full;
        // cancelling while bufferRate < 100 on initial load kills retries on dead streams.
        if (!buffering) {
            cancelErrorDebounce();
            cancelAutoRetry();
        }

        const nowBufMs = Date.now();
        if (normalizedBufferRate >= 100) {
            stallBufferHighWaterRef.current = 100;
            lastBufferEventMsRef.current = nowBufMs;
        } else if (normalizedBufferRate >= stallBufferHighWaterRef.current + 3) {
            stallBufferHighWaterRef.current = normalizedBufferRate;
            lastBufferEventMsRef.current = nowBufMs;
        }

        const roundedBufferRate = Math.round(normalizedBufferRate);
        const shouldCommitLoadProgress =
            roundedBufferRate !== lastCommittedLoadProgressRef.current &&
            (!overlayDismissedRef.current || isControlsVisibleRef.current) &&
            (roundedBufferRate === 0 || roundedBufferRate === 100 || (nowBufMs - lastLoadProgressEmitMsRef.current) >= 150);
        if (shouldCommitLoadProgress) {
            lastCommittedLoadProgressRef.current = roundedBufferRate;
            lastLoadProgressEmitMsRef.current = nowBufMs;
            setLoadProgress(roundedBufferRate);
        }

        if (!buffering && pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }

```

#### `handleResumeStall` hard wall-clock ceiling (`evaluateStallRecoveryAction`) and mid-play `refreshCurrentStream(true)` escalation in `src/screens/PlayerScreen.js:4247-4377`

```javascript
    const handleResumeStall = useCallback((forceFullRemount = false) => {
        console.log(`[PlayerScreen] Resume stall detected (forceRemount=${forceFullRemount}), recovering playback...`);
        setIsBuffering(true);

        const isGatewayStream = isLocalGatewayStreamUrl(safeUrl);
        if (isGatewayStream) {
            resumeGatewaySession(safeUrl).catch(() => {});
        }

        const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;
        const stallDecision = evaluateStallRecoveryAction({
            forceFullRemount,
            isLocalFile: isLocalFileRef.current,
            isTV: Platform.isTV,
            nowMs: Date.now(),
            lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
            lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
            lastBufferEventMs: lastBufferEventMsRef.current || 0,
            lastBufferRate: lastBufferRateRef.current,
        });

        if (stallDecision.action === 'wait') {
            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = setTimeout(() => {
                resumeStallWatchdogRef.current = null;
                if (!isMountedRef.current || !isPlayingRef.current) return;
                const checkNowMs = Date.now();
                const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
                const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
                    checkSinceProgressMs < 2500;
                if (hasAdvanced || checkSinceProgressMs < 2500) {
                    clearBufferingUi();
                    return;
                }
                const nextDecision = evaluateStallRecoveryAction({
                    forceFullRemount: false,
                    isLocalFile: isLocalFileRef.current,
                    isTV: Platform.isTV,
                    nowMs: checkNowMs,
                    lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                    lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
                    lastBufferEventMs: lastBufferEventMsRef.current || 0,
                    lastBufferRate: lastBufferRateRef.current,
                });
                if (nextDecision.action === 'wait') {
                    // Buffer is making monotonic refill progress below ceiling — stay alive without remounting.
                    handleResumeStall(false);
                    return;
                }
                handleResumeStall(true);
            }, stallDecision.waitMs);
            return;
        }

        // Socket is genuinely dead (or hit the hard wall-clock stall ceiling):
        // perform at most one controlled remount at the exact preserved timestamp per 60s
        // of stable playback, then try a forced URL refresh before surfacing an error.
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        const remountResumePos = Math.max(
            0,
            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
        );
        const streamIdentity = effectiveVlcUrl || safeUrl;
        const recovery = decideVlcPlaybackRecovery(playbackRetryRef.current, streamIdentity, Date.now());
        if (recovery.action !== 'retry') {
            const isGatewayTarget = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
            const hasRefreshSource = Boolean(
                route.params?.targetProvider ||
                route.params?.targetAddonId ||
                (addons && addons.length > 0) ||
                getInbuiltAddons().length > 0
            );
            if (!isLocalFileRef.current && !isGatewayTarget && hasRefreshSource && autoRefreshCountRef.current < MAX_AUTO_REFRESHES) {
                autoRefreshCountRef.current += 1;
                if (remountResumePos > 2) {
                    savedPositionRef.current = remountResumePos;
                    explicitStartTimeRef.current = remountResumePos;
                    explicitStartConsumedRef.current = false;
                    seekPositionRef.current = remountResumePos;
                }
                console.log('[PlayerScreen] Dead-stream remount budget exhausted; forcing stream URL refresh');
                refreshCurrentStream(true).then((refreshed) => {
                    if (!refreshed && isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                }).catch(() => {
                    if (isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                });
                return;
            }
            console.warn('[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error');
            startErrorDebounce(500);
            return;
        }
        playbackRetryRef.current = recovery.state;

        savedPositionRef.current = remountResumePos;
        if (remountResumePos > 2) {
            explicitStartTimeRef.current = remountResumePos;
            explicitStartConsumedRef.current = false;
            pendingResumeTargetRef.current = remountResumePos;
            seekPositionRef.current = remountResumePos;
            seekTargetRef.current = remountResumePos;
        } else if (explicitStartConsumedRef.current || explicitStartTimeRef.current === null) {
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
        }
        initialSeekDoneRef.current = remountResumePos <= 2;
        hasReceivedProgressRef.current = false;
        progressTicksRef.current = 0;
        vlcNativeDurationRef.current = 0;
        isFirstFrameRenderedRef.current = false;
        isSeekingRef.current = false;
        liveProgressStreakRef.current = 0;
        lastBufferRateRef.current = 100;
        stallBufferHighWaterRef.current = 0;
        lastSeekIssuedMsRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce, refreshCurrentStream, route.params, addons]);
    handleResumeStallRef.current = handleResumeStall;
```

#### `shouldTriggerInitialConnectTimeout` and `evaluateStallRecoveryAction` in `src/screens/player/playerHelpers.js:1088-1175`

```javascript
/**
 * Returns true only when VLC has been actively attempting to start initial playback
 * with no progress ticks and no active error or switch lock. Receiving container
 * metadata duration (`nativeDuration > 0`) alone does NOT prove playback started,
 * and fallback overlay dismissal (`overlayDismissed`) before frame 1 still keeps
 * the watchdog armed until real progress arrives.
 */
const shouldTriggerInitialConnectTimeout = ({
    showInitialLoad = false,
    overlayDismissed = false,
    isReadyToPlay = false,
    hasUrl = false,
    isPlaying = false,
    hasError = false,
    isResolvingNextEp = false,
    isExiting = false,
    hasReceivedProgress = false,
    progressTicks = 0,
} = {}) => {
    if (!isReadyToPlay || !hasUrl || !isPlaying) return false;
    if (hasError || isResolvingNextEp || isExiting) return false;
    if (hasReceivedProgress || progressTicks > 0) return false;
    if (!showInitialLoad && !overlayDismissed) return false;
    return true;
};

/**
 * Evaluates whether a stalled mid-play state should wait for active buffer refill
 * or escalate immediately to a full VLC remount, enforcing a hard wall-clock
 * ceiling from when progress last moved so oscillating bufferRate events cannot
 * postpone recovery indefinitely.
 */
const evaluateStallRecoveryAction = ({
    forceFullRemount = false,
    isLocalFile = false,
    isTV = false,
    nowMs = Date.now(),
    lastProgressRealTimeMs = 0,
    lastSeekIssuedMs = 0,
    lastBufferEventMs = 0,
    lastBufferRate = 100,
} = {}) => {
    const stallRecoveryThresholdMs = isLocalFile ? 6000 : (isTV ? 20000 : 16000);
    const maxTotalStallMs = isLocalFile ? 8000 : (isTV ? 28000 : 22000);
    const baselineProgressMs = Math.max(lastProgressRealTimeMs || 0, lastSeekIssuedMs || 0);
    const sinceProgressMs = Math.max(0, nowMs - baselineProgressMs);
    const effectiveBufferMs = lastBufferEventMs > 0 ? lastBufferEventMs : baselineProgressMs;
    const sinceBufferMs = Math.max(0, nowMs - effectiveBufferMs);

    if (forceFullRemount || sinceProgressMs >= maxTotalStallMs) {
        return {
            action: 'remount',
            waitMs: 0,
            sinceProgressMs,
            sinceBufferMs,
            stallRecoveryThresholdMs,
            maxTotalStallMs,
        };
    }

    const bufferActivelyRefilling = lastBufferRate < 100 && sinceBufferMs < stallRecoveryThresholdMs;
    if (bufferActivelyRefilling || sinceProgressMs < stallRecoveryThresholdMs || sinceBufferMs < stallRecoveryThresholdMs) {
        const remainingProgressMs = Math.max(0, stallRecoveryThresholdMs - sinceProgressMs);
        const remainingBufferMs = Math.max(0, stallRecoveryThresholdMs - sinceBufferMs);
        const remainingTotalMs = Math.max(500, maxTotalStallMs - sinceProgressMs);
        const waitMs = Math.min(
            remainingTotalMs,
            Math.max(2500, Math.min(stallRecoveryThresholdMs, Math.max(remainingProgressMs, remainingBufferMs)))
        );
        return {
            action: 'wait',
            waitMs,
            sinceProgressMs,
            sinceBufferMs,
            stallRecoveryThresholdMs,
            maxTotalStallMs,
        };
    }

    return {
        action: 'remount',
        waitMs: 0,
        sinceProgressMs,
        sinceBufferMs,
        stallRecoveryThresholdMs,
        maxTotalStallMs,
    };
};
```

#### Initial-connect watchdog `useEffect` in `src/screens/PlayerScreen.js:4168-4212`

```javascript
    // Initial-connect watchdog: if VLC hangs silently without firing onLoad,
    // onProgress, or onError, escalate to onVlcError so retry/refresh recovery
    // runs instead of keeping the player stuck on the initial loader forever.
    useEffect(() => {
        if (!shouldTriggerInitialConnectTimeout({
            showInitialLoad,
            overlayDismissed: overlayDismissedRef.current,
            isReadyToPlay,
            hasUrl: Boolean(effectiveVlcUrl),
            isPlaying,
            hasError: Boolean(errorMsg),
            isResolvingNextEp,
            isExiting,
            hasReceivedProgress: hasReceivedProgressRef.current,
            progressTicks: progressTicksRef.current,
        })) {
            return undefined;
        }
        const isGatewayUrl = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
        const timeoutMs = getInitialConnectTimeoutMs({
            isLocalFile: isLocalFileRef.current,
            isGatewayUrl,
            isTV: Platform.isTV,
        });
        const watchdogTimer = setTimeout(() => {
            if (!isMountedRef.current) return;
            if (!shouldTriggerInitialConnectTimeout({
                showInitialLoad: !overlayDismissedRef.current,
                overlayDismissed: overlayDismissedRef.current,
                isReadyToPlay,
                hasUrl: Boolean(effectiveVlcUrl),
                isPlaying: isPlayingRef.current,
                hasError: Boolean(errorMsgRef.current),
                isResolvingNextEp: isResolvingNextEpRef.current,
                isExiting,
                hasReceivedProgress: hasReceivedProgressRef.current,
                progressTicks: progressTicksRef.current,
            })) {
                return;
            }
            console.warn(`[PlayerScreen] Initial connect timed out after ${timeoutMs}ms; escalating to stream recovery`);
            onVlcError();
        }, timeoutMs);
        return () => clearTimeout(watchdogTimer);
    }, [showInitialLoad, isReadyToPlay, effectiveVlcUrl, isPlaying, errorMsg, isResolvingNextEp, isExiting, safeUrl, retryKey, onVlcError]);
```

#### `onVlcStopped` callback in `src/screens/PlayerScreen.js:4040-4050`

```javascript
    const onVlcStopped = useCallback(() => {
        if (isClosingRef.current || isResolvingNextEpRef.current || !isPlayingRef.current) {
            return;
        }
        console.warn('[PlayerScreen] VLC emitted Stopped unexpectedly while playing; recovering playback');
        if (!hasReceivedProgressRef.current) {
            onVlcError({ reason: 'vlc-stopped-before-start' });
            return;
        }
        handleResumeStallRef.current?.(true);
    }, [onVlcError]);
```

#### `<VlcPlayer>` JSX mount and props in `src/screens/PlayerScreen.js:7460-7487`

```javascript
                {isVlcMounted && (
                    <View style={contentFit === 'cinema' ? styles.videoWrapCinema : styles.videoWrapFull}>
                        <Animated.View style={[styles.videoWrapFull, { transform: [{ scale: zoomScaleAnim }] }]}>
                        <VlcPlayer
                            ref={vlcPlayerRef}
                            key={`${episodeKey}::${effectiveVlcUrl || audioUrl || ''}::${headersSignature}::${Platform.OS === 'ios' ? (externalSubtitleUri || '') : ''}::${retryKey}`}
                            source={vlcSource}
                            style={styles.video}
                            paused={!isPlaying}
                            volume={100}
                            muted={muted || volume <= 0.001}
                            rate={SPEED_OPTIONS[speedIndex]}
                            textTrack={selectedTextTrack}
                            audioTrack={vlcAudioTrackProp}
                            subtitleUri={externalSubtitleUri || ''}
                            autoplay
                            resizeMode={contentFit === 'fill' ? 'fill' : contentFit === 'cinema' ? 'cover' : contentFit}
                            onPlaying={onVlcPlaying}
                            onLoad={onVlcLoad}
                            onProgress={onVlcProgress}
                            onBuffering={onVlcBuffer}
                            onStopped={onVlcStopped}
                            onEnd={onVlcEnd}
                            onError={onVlcError}
                        />
                        </Animated.View>
                    </View>
                )}
```

#### `TV_VLC_OPTIONS`, `MOBILE_VLC_OPTIONS`, and `buildVlcInitOptions` in `src/screens/player/playerHelpers.js:68-164`

```javascript
const TV_VLC_OPTIONS = [
    '--codec=mediacodec_jni,avcodec,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
// Remote streams use 5000ms network caching; loopback proxy streams use lighter caching
// (2500-3500ms) since LocalStreamProxyModule already maintains a native read-ahead queue,
// and local gateway streams tune caching to 3000-3500ms for responsive HTTP Range seeks.
const MOBILE_VLC_OPTIONS = [
    '--codec=mediacodec_jni,mediacodec_ndk,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// react-native-vlc-media-player has no `headers` passthrough, so per-stream HTTP
// headers must be injected as libVLC init options. Scraper providers commonly
// gate their CDNs on Referer/User-Agent and return 403 without them.
const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
    const h = headers && typeof headers === 'object' ? headers : {};
    const pick = (...names) => {
        for (const name of names) {
            const key = Object.keys(h).find(k => k.toLowerCase() === name);
            if (key && h[key]) return String(h[key]);
        }
        return '';
    };

    const isLocalProxy = Boolean(
        extra && typeof extra === 'object' && extra.isLocalProxy
    );
    const isLocalhost = Boolean(
        extra && typeof extra === 'object' ? (extra.isLocalhost || isLocalProxy) : extra
    );
    const referer = pick('referer', 'referrer');
    const userAgent = pick('user-agent', 'useragent') || DEFAULT_VLC_USER_AGENT;
    const cookie = pick('cookie');

    const base = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
    const loopbackNetworkCaching = isLocalProxy
        ? (Platform.isTV ? '3500' : '2500')
        : (Platform.isTV ? '3500' : '3000');
    const loopbackFileCaching = isLocalProxy
        ? (Platform.isTV ? '2000' : '1500')
        : (Platform.isTV ? '2000' : '1500');
    const loopbackPrefetchBuffer = isLocalProxy ? '8192' : '16384';
    const loopbackPrefetchRead = isLocalProxy ? '524288' : '1048576';

    const options = isLocalhost
        ? base.map((opt) => {
            if (opt.startsWith('--network-caching=')) {
                return `--network-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--live-caching=')) {
                return `--live-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--file-caching=')) {
                return `--file-caching=${loopbackFileCaching}`;
            }
            if (opt.startsWith('--prefetch-buffer-size=')) {
                return `--prefetch-buffer-size=${loopbackPrefetchBuffer}`;
            }
            if (opt.startsWith('--prefetch-read-size=')) {
                return `--prefetch-read-size=${loopbackPrefetchRead}`;
            }
            return opt;
        })
        : base;

    if (isNetwork) {
        options.push('--http-reconnect');
        options.push('--adaptive-logic=nearoptimal');
        // Native LocalStreamProxyModule injects upstream headers directly; avoid
        // sending external Referer/Cookie/User-Agent flags to loopback.
        if (!isLocalProxy) {
            if (referer) {
                options.push('--http-referrer=' + referer);
            }
            options.push('--http-user-agent=' + userAgent);
            if (cookie) {
                options.push('--http-cookies=' + cookie);
                options.push('--http-forward-cookies');
            }
        }
    }

    return options;
};
```

#### `/api/pause` 60s grace timer effect in `src/screens/PlayerScreen.js:2350-2387`

```javascript
    // Inactivity gateway cleanup (20s pause grace before deselecting torrent pieces, 10m destroy)
    const prevIsPlayingForGatewayRef = useRef(isPlaying);
    const pauseGraceTimerRef = useRef(null);
    useEffect(() => {
        const wasPlaying = prevIsPlayingForGatewayRef.current;
        prevIsPlayingForGatewayRef.current = isPlaying;
        if (!isLocalGatewayStreamUrl(safeUrl)) return undefined;
        // TRIM FIX: while a trim is running, the native trimmer is actively
        // reading from the gateway URL.
        if (trimActiveRef.current || trimModalOpenRef.current) return undefined;
        if (!isPlaying && !isBuffering) {
            if (pauseGraceTimerRef.current) clearTimeout(pauseGraceTimerRef.current);
            pauseGraceTimerRef.current = setTimeout(() => {
                pauseGraceTimerRef.current = null;
                if (!isPlayingRef.current && isMountedRef.current) {
                    pauseGatewaySession(safeUrl);
                }
            }, 60_000);
            if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
            inactivityTimerRef.current = setTimeout(() => destroyGatewaySession(safeUrl), 10 * 60 * 1000);
        } else if (isPlaying) {
            if (pauseGraceTimerRef.current) {
                clearTimeout(pauseGraceTimerRef.current);
                pauseGraceTimerRef.current = null;
            }
            if (inactivityTimerRef.current) {
                clearTimeout(inactivityTimerRef.current);
                inactivityTimerRef.current = null;
            }
            if (!wasPlaying) {
                resumeGatewaySession(safeUrl).catch(() => {});
            }
        }
        return () => {
            if (pauseGraceTimerRef.current) { clearTimeout(pauseGraceTimerRef.current); pauseGraceTimerRef.current = null; }
            if (inactivityTimerRef.current) { clearTimeout(inactivityTimerRef.current); inactivityTimerRef.current = null; }
        };
    }, [isPlaying, isBuffering, trimModalOpen, trimActive, safeUrl]);
```

### 3.4 Patched Native VLC (`node_modules`, git-ignored)

#### `onHostResume()` and `onHostPause()` in `node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java:127-171`

```java
    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isHostPaused) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached()) {
                        if (getSurfaceTexture() != null) {
                            vlcOut.setVideoSurface(getSurfaceTexture());
                        }
                        vlcOut.attachViews(onNewVideoLayoutListener);
                    }
                    isHostPaused = false;
                    isSurfaceViewDestory = false;
                    if (!isJsPaused) {
                        isPaused = false;
                        mMediaPlayer.play();
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in onHostResume", t);
            }
        }
    }


    @Override
    public void onHostPause() {
        if (!isPaused && mMediaPlayer != null) {
            isPaused = true;
            isHostPaused = true;
            try {
                if (!mMediaPlayer.isReleased()) {
                    mMediaPlayer.pause();
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in onHostPause pause", t);
            }
            // this.getHolder().setKeepScreenOn(false);
            WritableMap map = Arguments.createMap();
            map.putString("type", "Paused");
            eventEmitter.onVideoStateChange(map);
        }
        Log.i("onHostPause", "---------onHostPause------------>");
    }
```

#### `setPausedModifier()` tracking `isJsPaused` in `node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java:700-728`

```java
    /**
     * 改变播放状态
     *
     * @param paused
     */
    public void setPausedModifier(boolean paused) {
        Log.i("paused:", "" + paused + ":" + mMediaPlayer);
        isJsPaused = paused;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    if (paused) {
                        isPaused = true;
                        isHostPaused = false;
                        mMediaPlayer.pause();
                    } else {
                        isPaused = false;
                        isHostPaused = false;
                        mMediaPlayer.play();
                        Log.i("do play:", true + "");
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in setPausedModifier", t);
            }
        } else {
            createPlayer(!paused, false);
        }
    }
```

### 3.5 Embedded BitTorrent Gateway (`nodejs-assets/nodejs-project/torrent-gateway.js`)

#### `setReadAheadWindow`, `releaseReadAheadWindow`, and `clearReadAheadWindow` (`nodejs-assets/nodejs-project/torrent-gateway.js:519-578`)

```javascript
const setReadAheadWindow = (session, startPiece, forwardWindow, streamId = '__default__') => {
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !torrent.pieces || !torrent.pieces.length) return;
  const lastPiece = torrent.pieces.length - 1;
  startPiece = Math.max(0, Math.min(startPiece, lastPiece));
  forwardWindow = Math.max(startPiece, Math.min(forwardWindow, lastPiece));
  if (!session._streamWindows) {
    session._streamWindows = new Map();
  }
  const key = streamId || '__default__';
  const prev = session._streamWindows.get(key) || (key === '__default__' ? session._readAheadWindow : null);
  if (prev && prev.from === startPiece && prev.to === forwardWindow) return;
  try {
    session.torrent.select(startPiece, forwardWindow, true);
    const nextWindow = { from: startPiece, to: forwardWindow };
    session._streamWindows.set(key, nextWindow);
    session._readAheadWindow = nextWindow;
  } catch (_) { }
  if (prev) {
    try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
  }
};

const releaseReadAheadWindow = (session, streamId) => {
  if (!session || !streamId || !session._streamWindows) return;
  const prev = session._streamWindows.get(streamId);
  if (!prev) return;
  session._streamWindows.delete(streamId);
  try {
    if (session.torrent && !session.torrent.destroyed) {
      session.torrent.deselect(prev.from, prev.to, true);
    }
  } catch (_) { }
  let latest = null;
  for (const w of session._streamWindows.values()) {
    latest = w;
  }
  session._readAheadWindow = latest;
};

const clearReadAheadWindow = (session) => {
  if (!session) return;
  const windows = [];
  if (session._streamWindows && session._streamWindows.size > 0) {
    for (const w of session._streamWindows.values()) {
      windows.push(w);
    }
    session._streamWindows.clear();
  } else if (session._readAheadWindow) {
    windows.push(session._readAheadWindow);
  }
  session._readAheadWindow = null;
  try {
    if (session.torrent && !session.torrent.destroyed) {
      for (const w of windows) {
        try { session.torrent.deselect(w.from, w.to, true); } catch (_) { }
      }
    }
  } catch (_) { }
};
```

#### `streamFile` per-stream ID and `finishStream` cleanup (`nodejs-assets/nodejs-project/torrent-gateway.js:678-690`)

```javascript
  const streamId = `stream_${session.totalRequests}`;
  session.activeStreams += 1;
  let streamFinished = false;
  let isConcurrentProbe = false;
  const finishStream = () => {
    if (streamFinished) return;
    streamFinished = true;
    if (!isConcurrentProbe) {
      releaseReadAheadWindow(session, streamId);
    }
    cleanupStreamSession(session);
  };
  session.lastFile = file;
```

#### `isSmallOrTailProbe` / `isConcurrentProbe` guard (`nodejs-assets/nodejs-project/torrent-gateway.js:762-803`)

```javascript
    const globalStart = file.offset + start;
    const firstPiece = pieceLength ? Math.floor(globalStart / pieceLength) : 0;
    const fileEndPiece = pieceLength && file.length > 0
      ? Math.max(firstPiece, Math.ceil((file.offset + file.length) / pieceLength) - 1)
      : firstPiece;
    const rangeLen = end - start + 1;
    const isSmallOrTailProbe = Boolean(range) && (
      rangeLen <= 4 * 1024 * 1024 ||
      (total > 16 * 1024 * 1024 && start >= total - 8 * 1024 * 1024 && session.activeStreams > 1)
    );
    const hasActivePrimaryWindow = Boolean(
      session._readAheadWindow ||
      (session._streamWindows && session._streamWindows.size > 0)
    );
    isConcurrentProbe = isSmallOrTailProbe && hasActivePrimaryWindow;

    if (isConcurrentProbe) {
      try {
        session.torrent.critical(firstPiece, Math.min(fileEndPiece, firstPiece + 2));
      } catch (_) { }
    } else {
      // Fix [TV-6]: cap critical pieces at 6 max. numCritical used to be 12 which
      // at 4 MB pieceLength = 48 MB burst priority, stalling large-file streams on TV.
      const numCritical = pieceLength ? Math.min(IS_TV_DEVICE ? 6 : 8, Math.ceil((8 * 1024 * 1024) / pieceLength)) : 4;
      const critEnd = Math.min(fileEndPiece, firstPiece + numCritical);
      clearCriticalRange(session);
      try {
        session.torrent.critical(firstPiece, critEnd);
        session._criticalRange = { from: firstPiece, to: critEnd };
      } catch (_) { }
      if (pieceLength) {
        const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
        // Prioritize a forward sliding window (up to 64 pieces on mobile / 25 on TV)
        // so consecutive playback buffer pieces arrive cleanly in sequence.
        const forwardWindow = Math.min(rangeEndPiece, firstPiece + (IS_TV_DEVICE ? 25 : 64));
        setReadAheadWindow(session, firstPiece, forwardWindow, streamId);
        if (session._streamWindows && session._streamWindows.has('__default__')) {
          releaseReadAheadWindow(session, '__default__');
        }
        session._lastRangeStartPiece = firstPiece;
      }
    }
```

#### `stream.on('data')` sliding window guard for non-probe streams (`nodejs-assets/nodejs-project/torrent-gateway.js:880-898`)

```javascript
    const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
    if (pieceLength && !isConcurrentProbe) {
      let streamedBytes = 0;
      let currentWindowStartPiece = firstPiece;
      const windowSize = IS_TV_DEVICE ? 25 : 64;
      const stepThreshold = Math.max(2, Math.floor(windowSize / 4));
      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
      stream.on('data', (chunk) => {
        if (!chunk || !chunk.length) return;
        streamedBytes += chunk.length;
        const currentPiece = Math.floor((globalStart + streamedBytes) / pieceLength);
        if (currentPiece >= currentWindowStartPiece + stepThreshold) {
          currentWindowStartPiece = currentPiece;
          session._lastRangeStartPiece = currentPiece;
          setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);
        }
      });
    }
    req.once('aborted', () => destroyReadStream(stream));
```


---

## 4. Raw Verification Command Outputs

### 4.1 `node scripts/patch-vlc.js`

**EXIT_CODE=0**

```text
ReactVlcPlayerViewManager.java already patched or target not found
ReactVlcPlayerView.java already patched or targets not found
VLCPlayer.js already patched or target not found
```

### 4.2 `npm run lint`

**EXIT_CODE=0**

```text

> adm@1.3.13 lint
> eslint .


D:\streamer\adm\App.js
   56:5   warning  Expected 'undefined' and instead saw 'void'  no-void
  129:7   warning  Expected 'undefined' and instead saw 'void'  no-void
  130:7   warning  Expected 'undefined' and instead saw 'void'  no-void
  132:9   warning  Expected 'undefined' and instead saw 'void'  no-void
  138:9   warning  Expected 'undefined' and instead saw 'void'  no-void
  203:11  warning  Unexpected console statement                 no-console
  226:13  warning  Unexpected console statement                 no-console

D:\streamer\adm\__tests__\helpers\readPlayerSource.js
  23:37  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\preservation\downloadManagement.test.js
  49:31  warning  ["downloading"] is better written in dot notation  dot-notation

D:\streamer\adm\__tests__\preservation\navigation.test.js
  122:24  warning  ["Home"] is better written in dot notation      dot-notation
  123:24  warning  ["Discover"] is better written in dot notation  dot-notation

D:\streamer\adm\__tests__\preservation\torrentStreaming.test.js
  199:31  warning  ["idle"] is better written in dot notation         dot-notation
  200:31  warning  ["downloading"] is better written in dot notation  dot-notation

D:\streamer\adm\__tests__\setup.js
  209:10  warning  React Hook React.useEffect has a missing dependency: 'cb'. Either include it or remove the dependency array. If 'cb' changes too often, find the parent component that defines it and wrap that definition in useCallback  react-hooks/exhaustive-deps

D:\streamer\adm\__tests__\unit\SettingsScreen.test.js
  17:11  warning  'React' is already declared in the upper scope on line 1 column 8                                                                                                                                                          no-shadow
  20:8   warning  React Hook React.useEffect has a missing dependency: 'cb'. Either include it or remove the dependency array. If 'cb' changes too often, find the parent component that defines it and wrap that definition in useCallback  react-hooks/exhaustive-deps

D:\streamer\adm\__tests__\unit\animatedSheetModalAndTransitions.test.js
  81:27  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\unit\animationMaxConditions.test.js
  248:9   warning  Found readdirSync from package "fs" with non literal argument at index 0   security/detect-non-literal-fs-filename
  250:15  warning  Found statSync from package "fs" with non literal argument at index 0      security/detect-non-literal-fs-filename
  251:47  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\unit\discoverAndProviderPhase4Fixes.test.js
  254:43  warning  Spaces are hard to count. Use {4}  no-regex-spaces

D:\streamer\adm\__tests__\unit\gatewayAndConfigRobustness.test.js
  27:30  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\unit\pauseResumeLifecycle.test.js
  20:27  warning  eval with argument of type MemberExpression  security/detect-eval-with-expression
  26:24  warning  eval with argument of type MemberExpression  security/detect-eval-with-expression

D:\streamer\adm\__tests__\unit\playerEnhancementsV1270.test.js
  27:51  warning  Spaces are hard to count. Use {4}  no-regex-spaces
  35:51  warning  Spaces are hard to count. Use {4}  no-regex-spaces

D:\streamer\adm\__tests__\unit\playerEpisodeSwitchingFix.test.js
  16:43  warning  ["Torrentio"] is better written in dot notation  dot-notation
  18:43  warning  ["VidSrc"] is better written in dot notation     dot-notation

D:\streamer\adm\__tests__\unit\playerNextEpisodeAndIntro.test.js
  25:29  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp
  29:29  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp
  33:35  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp

D:\streamer\adm\__tests__\unit\playerSeekOverlayNextEpFixes.test.js
  22:5  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\unit\playerStartAndEpisodeSwitchingRobustness.test.js
  114:29  warning  Found readFileSync from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename

D:\streamer\adm\__tests__\unit\streamTileAndVegaResolution.test.js
  11:29  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp

D:\streamer\adm\index.js
  26:3  warning  Unexpected console statement  no-console
  27:3  warning  Unexpected console statement  no-console
  28:3  warning  Unexpected console statement  no-console

D:\streamer\adm\src\components\AppUpdateModal.js
  130:56  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles
  133:38  warning  Inline style: { flex: 1 }         react-native/no-inline-styles
  138:68  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles
  167:29  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles
  279:37  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles

D:\streamer\adm\src\components\ErrorBoundary.js
  99:26  warning  Inline style: { width: '100%', marginBottom: 16 }  react-native/no-inline-styles

D:\streamer\adm\src\components\ErrorLogsModal.js
  73:9  warning  The 'metadata' logical expression could make the dependencies of useMemo Hook (at line 80) change on every render. Move it inside the useMemo callback. Alternatively, wrap the initialization of 'metadata' in its own useMemo() Hook  react-hooks/exhaustive-deps

D:\streamer\adm\src\components\GradientButton.js
  86:13  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles

D:\streamer\adm\src\components\InlineStreamList.js
   65:29   warning  Found non-literal argument to RegExp Constructor                                                                                                                                                 security/detect-non-literal-regexp
  162:17   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  170:19   warning  Inline style: { color: '#F59E0B', fontWeight: '600', letterSpacing: 0.1 }                                                                                                                        react-native/no-inline-styles
  171:28   warning  Inline style: { fontWeight: '500' }                                                                                                                                                              react-native/no-inline-styles
  182:47   warning  Inline style: { flexWrap: 'wrap', gap: 6 }                                                                                                                                                       react-native/no-inline-styles
  185:49   warning  Inline style: {
  backgroundColor: 'rgba(163,196,168,0.18)',
  borderColor: 'rgba(163,196,168,0.45)',
  borderWidth: 1
}                                                                         react-native/no-inline-styles
  186:55   warning  Inline style: { color: '#A3C4A8', fontWeight: '600' }                                                                                                                                            react-native/no-inline-styles
  191:49   warning  Inline style: { borderWidth: 1.2 }                                                                                                                                                               react-native/no-inline-styles
  193:55   warning  Inline style: { fontWeight: '600', letterSpacing: 0.2 }                                                                                                                                          react-native/no-inline-styles
  197:49   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  199:55   warning  Inline style: { fontWeight: '700' }                                                                                                                                                              react-native/no-inline-styles
  203:49   warning  Inline style: {
  backgroundColor: 'rgba(212,168,101,0.15)',
  borderColor: 'rgba(212,168,101,0.35)',
  borderWidth: 1
}                                                                         react-native/no-inline-styles
  204:55   warning  Inline style: { color: '#D4A865' }                                                                                                                                                               react-native/no-inline-styles
  208:49   warning  Inline style: {
  backgroundColor: 'rgba(142,174,198,0.15)',
  borderColor: 'rgba(142,174,198,0.35)',
  borderWidth: 1
}                                                                         react-native/no-inline-styles
  209:55   warning  Inline style: { color: '#8EAEC6' }                                                                                                                                                               react-native/no-inline-styles
  213:49   warning  Inline style: {
  backgroundColor: 'rgba(142,174,198,0.15)',
  borderColor: 'rgba(142,174,198,0.35)',
  borderWidth: 1
}                                                                         react-native/no-inline-styles
  214:55   warning  Inline style: { color: '#8EAEC6' }                                                                                                                                                               react-native/no-inline-styles
  218:47   warning  Inline style: {
  backgroundColor: 'rgba(16,185,129,0.12)',
  borderColor: 'rgba(16,185,129,0.3)',
  borderWidth: 1
}                                                                            react-native/no-inline-styles
  220:53   warning  Inline style: { color: '#10B981', fontWeight: '600' }                                                                                                                                            react-native/no-inline-styles
  227:17   warning  Inline style: {
  backgroundColor: 'rgba(16, 185, 129, 0.16)',
  borderColor: 'rgba(16, 185, 129, 0.38)',
  borderWidth: 1
}                                                                     react-native/no-inline-styles
  229:19   warning  Inline style: {
  backgroundColor: 'rgba(56, 189, 248, 0.14)',
  borderColor: 'rgba(56, 189, 248, 0.35)',
  borderWidth: 1
}                                                                     react-native/no-inline-styles
  239:15   warning  Inline style: {
  color: 'isHighSeeds ? "#10B981" : isMediumSeeds ? "#38BDF8" : theme.colors.textSecondary',
  fontWeight: "isHighSeeds ? '800' : '700'"
}                                       react-native/no-inline-styles
  258:21   warning  Inline style: {
  backgroundColor: 'rgba(245, 158, 11, 0.16)',
  borderColor: 'rgba(245, 158, 11, 0.4)',
  borderWidth: 1
}                                                                      react-native/no-inline-styles
  260:23   warning  Inline style: {
  backgroundColor: 'rgba(167, 139, 250, 0.16)',
  borderColor: 'rgba(167, 139, 250, 0.4)',
  borderWidth: 1
}                                                                    react-native/no-inline-styles
  262:17   warning  Inline style: { marginRight: 0 }                                                                                                                                                                 react-native/no-inline-styles
  266:24   warning  Inline style: {
  fontSize: 10,
  fontWeight: '600',
  color: "isHdrOrDv ? '#F59E0B' : isAtmos ? '#38BDF8' : theme.colors.textSecondary",
  letterSpacing: 0.2
}                                 react-native/no-inline-styles
  301:9    warning  Inline style: { opacity: 'isLoading ? 0.7 : 1' }                                                                                                                                                 react-native/no-inline-styles
  326:51   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  327:52   warning  Inline style: { fontWeight: '700' }                                                                                                                                                              react-native/no-inline-styles
  342:47   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  348:53   warning  Inline style: { fontWeight: '600' }                                                                                                                                                              react-native/no-inline-styles
  360:47   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  362:53   warning  Inline style: { fontWeight: '600' }                                                                                                                                                              react-native/no-inline-styles
  367:67   warning  Inline style: { borderWidth: 1, marginRight: 0 }                                                                                                                                                 react-native/no-inline-styles
  368:26   warning  Inline style: { fontSize: 10, fontWeight: '700' }                                                                                                                                                react-native/no-inline-styles
  525:13   warning  Inline style: { borderTopWidth: 1 }                                                                                                                                                              react-native/no-inline-styles
  537:24   warning  Inline style: {
  width: 32,
  height: 32,
  borderRadius: 16,
  alignItems: 'center',
  justifyContent: 'center'
}                                                                              react-native/no-inline-styles
  552:50   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  561:52   warning  Inline style: { overflow: 'hidden' }                                                                                                                                                             react-native/no-inline-styles
  690:18   warning  Inline style: { marginTop: 18 }                                                                                                                                                                  react-native/no-inline-styles
  696:89   warning  Inline style: { marginTop: 1 }                                                                                                                                                                   react-native/no-inline-styles
  697:26   warning  Inline style: { flex: 1, marginLeft: 8 }                                                                                                                                                         react-native/no-inline-styles
  709:22   warning  Inline style: {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.65)',
  zIndex: 99,
  alignItems: 'center',
  justifyContent: 'center'
}  react-native/no-inline-styles
  711:24   warning  Inline style: { color: '#fff', marginTop: 14, fontSize: 15, fontWeight: '600' }                                                                                                                  react-native/no-inline-styles
  712:24   warning  Inline style: { color: '#aaa', marginTop: 6, fontSize: 13 }                                                                                                                                      react-native/no-inline-styles
  716:20   warning  Inline style: { marginBottom: 10 }                                                                                                                                                               react-native/no-inline-styles
  717:22   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap'
}                                                                                                   react-native/no-inline-styles
  718:24   warning  Inline style: { fontSize: 16, fontWeight: '700' }                                                                                                                                                react-native/no-inline-styles
  723:26   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 6,
  marginLeft: 'auto',
  flexWrap: 'wrap'
}                                                                             react-native/no-inline-styles
  725:30   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 3,
  borderRadius: 999,
  borderWidth: 1
}                                                                                            react-native/no-inline-styles
  726:32   warning  Inline style: { fontSize: 10.5, fontWeight: '700' }                                                                                                                                              react-native/no-inline-styles
  732:30   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 3,
  borderRadius: 999,
  borderWidth: 1
}                                                                                            react-native/no-inline-styles
  733:32   warning  Inline style: { fontSize: 10.5, fontWeight: '700' }                                                                                                                                              react-native/no-inline-styles
  739:30   warning  Inline style: { fontSize: 11, fontWeight: '600' }                                                                                                                                                react-native/no-inline-styles
  747:24   warning  Inline style: { height: 3, borderRadius: 999, overflow: 'hidden', marginTop: 8 }                                                                                                                 react-native/no-inline-styles
  749:22   warning  Inline style: { height: '100%', borderRadius: 999 }                                                                                                                                              react-native/no-inline-styles
  761:78   warning  Inline style: { marginBottom: 12 }                                                                                                                                                               react-native/no-inline-styles
  761:123  warning  Inline style: { paddingHorizontal: 4 }                                                                                                                                                           react-native/no-inline-styles
  794:24   warning  Inline style: { paddingVertical: 14, alignItems: 'center' }                                                                                                                                      react-native/no-inline-styles
  795:90   warning  Inline style: { opacity: 0.75, marginBottom: 4 }                                                                                                                                                 react-native/no-inline-styles
  796:26   warning  Inline style: { fontSize: 12.5, fontWeight: '600' }                                                                                                                                              react-native/no-inline-styles
  803:24   warning  Inline style: { marginTop: 14, marginBottom: 8 }                                                                                                                                                 react-native/no-inline-styles
  804:26   warning  Inline style: { fontSize: 12, fontWeight: '600', letterSpacing: 0.3 }                                                                                                                            react-native/no-inline-styles
  818:26   warning  Inline style: { fontSize: 12.5, fontWeight: '600', flex: 1 }                                                                                                                                     react-native/no-inline-styles
  845:15   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                 react-native/no-inline-styles
  865:24   warning  Inline style: { alignItems: 'center', marginVertical: 20 }                                                                                                                                       react-native/no-inline-styles
  867:26   warning  Inline style: { marginTop: 10, fontSize: 13, textAlign: 'center', fontWeight: '600' }                                                                                                            react-native/no-inline-styles
  876:24   warning  Inline style: { alignItems: 'center', paddingVertical: 20 }                                                                                                                                      react-native/no-inline-styles
  877:104  warning  Inline style: { opacity: 0.5 }                                                                                                                                                                   react-native/no-inline-styles
  878:26   warning  Inline style: { marginTop: 12 }                                                                                                                                                                  react-native/no-inline-styles

D:\streamer\adm\src\components\ProviderSandboxHost.js
   89:14  warning  Inline style: {
  position: 'absolute',
  top: -9999,
  left: -9999,
  width: 1,
  height: 1,
  opacity: 0.01
}  react-native/no-inline-styles
  134:16  warning  Inline style: { width: 1, height: 1 }                                                                            react-native/no-inline-styles

D:\streamer\adm\src\components\SegmentedControl.js
   69:13  warning  Inline style: { overflow: 'hidden' }                                                                                            react-native/no-inline-styles
  112:48  warning  Inline style: {
  backgroundColor: "isActive ? 'rgba(255,255,255,0.22)' : (colors.primaryLight || 'rgba(255,255,255,0.08)')"
}  react-native/no-inline-styles

D:\streamer\adm\src\components\StatusChip.js
  105:9  warning  Inline style: { borderWidth: 1 }  react-native/no-inline-styles

D:\streamer\adm\src\components\TopActorsSection.js
  180:14   warning  Inline style: { borderWidth: 1.5 }                           react-native/no-inline-styles
  258:5    warning  Expected 'undefined' and instead saw 'void'                  no-void
  422:23   warning  Inline style: { padding: 20 }                                react-native/no-inline-styles
  445:30   warning  Inline style: { flex: 1 }                                    react-native/no-inline-styles
  463:42   warning  Inline style: { borderWidth: 1 }                             react-native/no-inline-styles
  471:28   warning  Inline style: { paddingVertical: 28, alignItems: 'center' }  react-native/no-inline-styles
  475:71   warning  Inline style: { maxHeight: 340 }                             react-native/no-inline-styles
  487:106  warning  Inline style: { gap: 10 }                                    react-native/no-inline-styles

D:\streamer\adm\src\components\VideoTrimModal.js
  207:11  warning  Inline style: {
  paddingHorizontal: 'isLandscape ? 16 : 20',
  paddingVertical: 'isLandscape ? 10 : 16'
}  react-native/no-inline-styles
  215:20  warning  Inline style: { flexShrink: 1 }                                                                             react-native/no-inline-styles
  227:26  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }                               react-native/no-inline-styles
  229:49  warning  Inline style: { fontSize: 'isLandscape ? 15 : 17' }                                                         react-native/no-inline-styles
  293:45  warning  Inline style: { backgroundColor: '#E50914', flex: 1 }                                                       react-native/no-inline-styles
  307:30  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                        react-native/no-inline-styles
  314:57  warning  Inline style: { color: '#E50914' }                                                                          react-native/no-inline-styles
  404:45  warning  Inline style: { color: '#FFFFFF', fontWeight: '600' }                                                       react-native/no-inline-styles
  459:65  warning  Inline style: { fontSize: 12 }                                                                              react-native/no-inline-styles
  486:72  warning  Inline style: { fontSize: 14 }                                                                              react-native/no-inline-styles

D:\streamer\adm\src\components\WafWebViewDialog.js
   94:9   warning  Expected 'undefined' and instead saw 'void'                                                                 no-void
  157:6   warning  React Hook useEffect has a missing dependency: 'request'. Either include it or remove the dependency array  react-hooks/exhaustive-deps
  192:9   warning  Unexpected console statement                                                                                no-console
  236:5   warning  Unexpected console statement                                                                                no-console
  238:5   warning  Expected 'undefined' and instead saw 'void'                                                                 no-void
  321:11  warning  Unexpected console statement                                                                                no-console
  349:9   warning  Unexpected console statement                                                                                no-console
  352:9   warning  Unexpected console statement                                                                                no-console
  358:6   warning  React Hook useEffect has a missing dependency: 'request'. Either include it or remove the dependency array  react-hooks/exhaustive-deps
  437:26  warning  Inline style: { flex: 1, paddingRight: 8 }                                                                  react-native/no-inline-styles
  446:68  warning  Inline style: { padding: 4 }                                                                                react-native/no-inline-styles
  452:24  warning  Inline style: { flex: 1 }                                                                                   react-native/no-inline-styles

D:\streamer\adm\src\context\DownloadContext.js
    55:5   warning  It's not necessary to initialize 'cachedInferredHost' to undefined                                               no-undef-init
   528:6   warning  React Hook useEffect has a missing dependency: 'loadData'. Either include it or remove the dependency array      react-hooks/exhaustive-deps
   532:6   warning  React Hook useEffect has a missing dependency: 'processQueue'. Either include it or remove the dependency array  react-hooks/exhaustive-deps
   636:7   warning  Expected 'undefined' and instead saw 'void'                                                                      no-void
   640:7   warning  Expected 'undefined' and instead saw 'void'                                                                      no-void
  1067:7   warning  Unexpected console statement                                                                                     no-console
  1090:9   warning  Unexpected console statement                                                                                     no-console
  1123:9   warning  Unexpected console statement                                                                                     no-console
  1134:9   warning  Unexpected console statement                                                                                     no-console
  1139:7   warning  Unexpected console statement                                                                                     no-console
  1485:7   warning  Expected 'undefined' and instead saw 'void'                                                                      no-void
  1721:39  warning  'no-await-in-loop' rule is disabled but never reported                                                           eslint-comments/no-unused-disable

D:\streamer\adm\src\lib\sandbox\base64.js
  72:52   warning  A regular expression literal can be confused with '/='  no-div-regex
  72:111  warning  A regular expression literal can be confused with '/='  no-div-regex

D:\streamer\adm\src\lib\sandbox\sandboxBridge.js
  195:13  warning  Unexpected console statement  no-console
  200:11  warning  Unexpected console statement  no-console

D:\streamer\adm\src\navigation\AppNavigator.js
  117:32  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  259:21  warning  Do not define components during render. React will see a new component type on every render and destroy the entire subtree’s DOM nodes and state (https://reactjs.org/docs/reconciliation.html#elements-of-different-types). Instead, move this component definition out of the parent component and pass data as props. If you want to allow component creation in props, set allowAsProps option to true  react/no-unstable-nested-components
  371:8   warning  React Hook useEffect has a missing dependency: 'checkOnboardingStatus'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                    react-hooks/exhaustive-deps
  466:22  warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
  468:30  warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
  495:54  warning  Inline style: { zIndex: 9999 }                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles

D:\streamer\adm\src\screens\AddonsScreen.js
   107:16   warning  Inline style: { width: 32, height: 32, borderRadius: 9 }                                                                                                                                react-native/no-inline-styles
   191:7    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   198:7    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   383:7    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   483:52   warning  Inline style: { marginTop: 8 }                                                                                                                                                          react-native/no-inline-styles
   540:19   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   606:46   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   611:99   warning  Inline style: { marginVertical: 20 }                                                                                                                                                    react-native/no-inline-styles
   629:46   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                             no-void
   634:100  warning  Inline style: { marginVertical: 20 }                                                                                                                                                    react-native/no-inline-styles
   656:18   warning  Inline style: { marginTop: 8 }                                                                                                                                                          react-native/no-inline-styles
   661:11   warning  Inline style: { marginTop: 8 }                                                                                                                                                          react-native/no-inline-styles
   688:22   warning  Inline style: { marginTop: 10, gap: 8 }                                                                                                                                                 react-native/no-inline-styles
   694:30   warning  Inline style: { flex: 1, marginRight: 10 }                                                                                                                                              react-native/no-inline-styles
   759:11   warning  Inline style: { marginTop: 8 }                                                                                                                                                          react-native/no-inline-styles
   786:48   warning  Inline style: { marginTop: 8 }                                                                                                                                                          react-native/no-inline-styles
   885:48   warning  Inline style: { marginTop: 4 }                                                                                                                                                          react-native/no-inline-styles
   970:46   warning  Inline style: {
  borderColor: 'rgba(239, 68, 68, 0.3)',
  backgroundColor: 'rgba(239, 68, 68, 0.08)'
}                                                                                 react-native/no-inline-styles
  1058:54   warning  Inline style: { borderColor: 'rgba(16, 185, 129, 0.35)' }                                                                                                                               react-native/no-inline-styles
  1081:52   warning  Inline style: { opacity: 'c.url ? 1 : 0.5' }                                                                                                                                            react-native/no-inline-styles
  1183:15   warning  Inline style: {
  backgroundColor: "isEnabled ? 'rgba(16, 185, 129, 0.12)' : theme.colors.chipNeutral",
  borderColor: "isEnabled ? 'rgba(16, 185, 129, 0.3)' : theme.colors.border"
}  react-native/no-inline-styles
  1240:99   warning  Inline style: { marginLeft: 4 }                                                                                                                                                         react-native/no-inline-styles
  1268:28   warning  Inline style: { marginLeft: 6 }                                                                                                                                                         react-native/no-inline-styles
  1296:111  warning  Inline style: { marginRight: 5 }                                                                                                                                                        react-native/no-inline-styles
  1301:46   warning  Inline style: {
  borderColor: 'rgba(239, 68, 68, 0.3)',
  backgroundColor: 'rgba(239, 68, 68, 0.08)'
}                                                                                 react-native/no-inline-styles
  1459:18   warning  Inline style: { flex: 1 }                                                                                                                                                               react-native/no-inline-styles

D:\streamer\adm\src\screens\CompletedScreen.js
  157:40  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  186:40  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  203:39  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  212:37  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  259:15  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  274:15  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles
  282:50  warning  Inline style: {
  color: "filterType === 'clips' ? '#E50914' : theme.colors.textSecondary"
}  react-native/no-inline-styles
  289:15  warning  Inline style: { borderWidth: 1 }                                                              react-native/no-inline-styles

D:\streamer\adm\src\screens\DevTorrentScreen.js
   68:16  warning  Inline style: { flex: 1 }                                                                          react-native/no-inline-styles
   76:24  warning  Inline style: { width: 40 }                                                                        react-native/no-inline-styles
   95:41  warning  Inline style: { marginTop: 12 }                                                                    react-native/no-inline-styles
  154:40  warning  Inline style: { marginBottom: 8 }                                                                  react-native/no-inline-styles
  171:38  warning  Inline style: { marginBottom: 40 }                                                                 react-native/no-inline-styles
  174:34  warning  Inline style: { maxHeight: 200 }                                                                   react-native/no-inline-styles
  175:41  warning  Inline style: {
  fontSize: 13,
  fontFamily: "Platform.OS === 'ios' ? 'Courier' : 'monospace'"
}  react-native/no-inline-styles

D:\streamer\adm\src\screens\DiscoverScreen.js
   104:26   warning  Inline style: { position: 'relative' }                                                                                                                                                                                                                    react-native/no-inline-styles
   106:30   warning  Inline style: {
  position: 'absolute',
  top: 5,
  left: 5,
  zIndex: 10,
  backgroundColor: '#F59E0B',
  borderRadius: 999,
  paddingHorizontal: 6,
  paddingVertical: 2,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 2
}                    react-native/no-inline-styles
   108:34   warning  Inline style: { fontSize: 8, fontWeight: '800', color: '#000', letterSpacing: 0.3 }                                                                                                                                                                       react-native/no-inline-styles
   156:51   warning  Inline style: { borderWidth: 0.75 }                                                                                                                                                                                                                       react-native/no-inline-styles
   164:51   warning  Inline style: {
  left: 8,
  backgroundColor: '#F59E0B',
  borderColor: 'rgba(255, 255, 255, 0.25)',
  borderWidth: 0.5,
  borderRadius: 999,
  paddingHorizontal: 7,
  paddingVertical: 2.5,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 3
}  react-native/no-inline-styles
   166:34   warning  Inline style: { fontSize: 8.5, fontWeight: '800', color: '#000', letterSpacing: 0.3 }                                                                                                                                                                     react-native/no-inline-styles
   202:26   warning  Inline style: { paddingHorizontal: 16, marginTop: 24 }                                                                                                                                                                                                    react-native/no-inline-styles
   204:47   warning  Inline style: {
  flexDirection: 'row',
  gap: 14,
  marginBottom: 'offset === 0 ? 24 : 0'
}                                                                                                                                                              react-native/no-inline-styles
   206:59   warning  Inline style: { width: 130 }                                                                                                                                                                                                                              react-native/no-inline-styles
   207:81   warning  Inline style: { borderRadius: 12 }                                                                                                                                                                                                                        react-native/no-inline-styles
   208:55   warning  Inline style: {
  width: 'k === 2 ? 75 : 90',
  height: 12,
  borderRadius: 4,
  marginTop: 8
}                                                                                                                                                           react-native/no-inline-styles
   237:47   warning  Inline style: {
  width: 140,
  height: 20,
  borderRadius: 6,
  backgroundColor: 'rgba(255,255,255,0.1)',
  marginBottom: 8
}                                                                                                                            react-native/no-inline-styles
   245:47   warning  Inline style: {
  width: '80%',
  height: 14,
  borderRadius: 4,
  backgroundColor: 'rgba(255,255,255,0.06)'
}                                                                                                                                            react-native/no-inline-styles
   257:30   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 7 }                                                                                                                                                                                      react-native/no-inline-styles
   271:26   warning  Inline style: {
  flexDirection: 'row',
  flexWrap: 'wrap',
  justifyContent: 'space-between'
}                                                                                                                                                           react-native/no-inline-styles
   351:8    warning  React Hook React.useMemo has a missing dependency: 'item'. Either include it or remove the dependency array                                                                                                                                               react-hooks/exhaustive-deps
   448:85   warning  Inline style: { marginLeft: 2 }                                                                                                                                                                                                                           react-native/no-inline-styles
   565:11   warning  The 'safeFetchComingSoon' conditional could make the dependencies of useCallback Hook (at line 671) change on every render. To fix this, wrap the initialization of 'safeFetchComingSoon' in its own useMemo() Hook                                       react-hooks/exhaustive-deps
   565:11   warning  The 'safeFetchComingSoon' conditional could make the dependencies of useCallback Hook (at line 793) change on every render. To fix this, wrap the initialization of 'safeFetchComingSoon' in its own useMemo() Hook                                       react-hooks/exhaustive-deps
   565:11   warning  The 'safeFetchComingSoon' conditional could make the dependencies of useCallback Hook (at line 818) change on every render. To fix this, wrap the initialization of 'safeFetchComingSoon' in its own useMemo() Hook                                       react-hooks/exhaustive-deps
   609:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                               no-void
   615:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                               no-void
  1153:79   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                          react-native/no-inline-styles
  1182:75   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                          react-native/no-inline-styles
  1188:51   warning  Inline style: { position: 'absolute' }                                                                                                                                                                                                                    react-native/no-inline-styles
  1199:28   warning  Inline style: { position: 'absolute', top: 0, left: 0, right: 0, height: 64 }                                                                                                                                                                             react-native/no-inline-styles
  1207:29   warning  Inline style: {
  backgroundColor: '#F59E0B',
  borderColor: 'rgba(255, 255, 255, 0.35)'
}                                                                                                                                                                react-native/no-inline-styles
  1213:69   warning  Inline style: { color: '#000', fontWeight: '800' }                                                                                                                                                                                                        react-native/no-inline-styles
  1261:51   warning  Inline style: { position: 'absolute', opacity: 0 }                                                                                                                                                                                                        react-native/no-inline-styles
  1285:60   warning  Inline style: {
  backgroundColor: 'rgba(255, 255, 255, 0.16)',
  borderColor: 'rgba(255, 255, 255, 0.24)',
  borderWidth: 1
}                                                                                                                            react-native/no-inline-styles
  1290:79   warning  Inline style: {
  backgroundColor: 'rgba(251, 191, 36, 0.16)',
  borderColor: 'rgba(251, 191, 36, 0.48)',
  borderWidth: 1
}                                                                                                                              react-native/no-inline-styles
  1310:64   warning  Inline style: {
  backgroundColor: 'rgba(255, 255, 255, 0.14)',
  borderColor: 'rgba(255, 255, 255, 0.22)',
  borderWidth: 1
}                                                                                                                            react-native/no-inline-styles
  1311:72   warning  Inline style: { color: '#F8FAFC', letterSpacing: 0.5 }                                                                                                                                                                                                    react-native/no-inline-styles
  1318:34   warning  Inline style: { flexDirection: 'row', gap: 10, marginTop: 4 }                                                                                                                                                                                             react-native/no-inline-styles
  1331:74   warning  Inline style: {
  color: "isHeroUnreleased ? '#000' : (theme.colors.onPrimary || '#FFFFFF')"
}                                                                                                                                                            react-native/no-inline-styles
  1349:72   warning  Inline style: { color: "theme.dark ? '#FFFFFF' : theme.colors.text" }                                                                                                                                                                                     react-native/no-inline-styles
  1399:58   warning  Inline style: { fontSize: 9.5 }                                                                                                                                                                                                                           react-native/no-inline-styles
  1419:58   warning  Inline style: { fontSize: 9.5 }                                                                                                                                                                                                                           react-native/no-inline-styles
  1442:62   warning  Inline style: { fontSize: 9.5 }                                                                                                                                                                                                                           react-native/no-inline-styles
  1450:34   warning  Inline style: { fontSize: 11, marginTop: 2 }                                                                                                                                                                                                              react-native/no-inline-styles
  1478:46   warning  Inline style: { height: 40 }                                                                                                                                                                                                                              react-native/no-inline-styles
  1480:26   warning  Inline style: { paddingVertical: 24, alignItems: 'center' }                                                                                                                                                                                               react-native/no-inline-styles
  1517:58   warning  Inline style: { fontSize: 9.5 }                                                                                                                                                                                                                           react-native/no-inline-styles
  1525:30   warning  Inline style: { fontSize: 11, marginTop: 2 }                                                                                                                                                                                                              react-native/no-inline-styles
  1550:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1567:52   warning  Inline style: { paddingRight: 8 }                                                                                                                                                                                                                         react-native/no-inline-styles
  1582:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1585:46   warning  Inline style: {
  paddingHorizontal: 7,
  paddingVertical: 1,
  borderRadius: 10,
  backgroundColor: 'rgba(236, 72, 153, 0.15)'
}                                                                                                                         react-native/no-inline-styles
  1586:50   warning  Inline style: { fontSize: 10, fontWeight: '700', color: '#EC4899' }                                                                                                                                                                                       react-native/no-inline-styles
  1591:40   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 2 }                                                                                                                                                                                      react-native/no-inline-styles
  1593:46   warning  Inline style: { fontSize: 12, fontWeight: '600' }                                                                                                                                                                                                         react-native/no-inline-styles
  1617:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1623:42   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 10,
  backgroundColor: 'rgba(239, 68, 68, 0.15)'
}                                                                                                                          react-native/no-inline-styles
  1624:46   warning  Inline style: { fontSize: 10, fontWeight: '700', color: '#EF4444' }                                                                                                                                                                                       react-native/no-inline-styles
  1647:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1653:42   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 10,
  backgroundColor: 'rgba(245, 158, 11, 0.15)'
}                                                                                                                         react-native/no-inline-styles
  1654:46   warning  Inline style: { fontSize: 10, fontWeight: '700' }                                                                                                                                                                                                         react-native/no-inline-styles
  1682:46   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1688:46   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 10,
  backgroundColor: 'rgba(245, 158, 11, 0.15)'
}                                                                                                                         react-native/no-inline-styles
  1689:50   warning  Inline style: { fontSize: 10, fontWeight: '700' }                                                                                                                                                                                                         react-native/no-inline-styles
  1715:44   warning  Inline style: { flexDirection: 'row', gap: 8, paddingHorizontal: 4 }                                                                                                                                                                                      react-native/no-inline-styles
  1716:28   warning  Inline style: { marginBottom: 12 }                                                                                                                                                                                                                        react-native/no-inline-styles
  1729:40   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 12,
  paddingVertical: 7,
  borderRadius: 20,
  borderWidth: 1,
  gap: 5
}                                                                                           react-native/no-inline-styles
  1747:44   warning  Inline style: {
  fontSize: 12,
  fontWeight: "isSelected ? '700' : '500'",
  color: "isSelected ? '#fff' : theme.colors.textSecondary"
}                                                                                                                 react-native/no-inline-styles
  1762:34   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 7 }                                                                                                                                                                                      react-native/no-inline-styles
  1785:109  warning  Inline style: { marginRight: 4 }                                                                                                                                                                                                                          react-native/no-inline-styles
  1793:8    warning  React Hook useMemo has missing dependencies: 'nowPlayingList', 'renderHeroBanner', and 'trendingCarouselList'. Either include them or remove the dependency array                                                                                         react-hooks/exhaustive-deps
  1807:24   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                 react-native/no-inline-styles
  1841:29   warning  Inline style: { borderWidth: 'isSearchFocused ? 1.5 : 1' }                                                                                                                                                                                                react-native/no-inline-styles
  1848:142  warning  Inline style: { marginRight: 8 }                                                                                                                                                                                                                          react-native/no-inline-styles
  1870:36   warning  Inline style: {
  marginHorizontal: 0,
  marginBottom: 2,
  padding: 14,
  borderRadius: 16,
  borderWidth: 1
}                                                                                                                                           react-native/no-inline-styles
  1882:42   warning  Inline style: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 8
}                                                                                                                                    react-native/no-inline-styles
  1883:46   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                      react-native/no-inline-styles
  1885:50   warning  Inline style: { fontSize: 12, fontWeight: '700' }                                                                                                                                                                                                         react-native/no-inline-styles
  1888:50   warning  Inline style: { fontSize: 11, fontWeight: '600' }                                                                                                                                                                                                         react-native/no-inline-styles
  1891:42   warning  Inline style: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }                                                                                                                                                                                          react-native/no-inline-styles
  1895:48   warning  Inline style: {
  paddingHorizontal: 10,
  paddingVertical: 5,
  borderRadius: 16,
  borderWidth: 1
}                                                                                                                                                     react-native/no-inline-styles
  1898:54   warning  Inline style: { fontSize: 12 }                                                                                                                                                                                                                            react-native/no-inline-styles
  1953:45   warning  Inline style: { fontWeight: "isGenreActive ? '800' : '600'" }                                                                                                                                                                                             react-native/no-inline-styles
  1976:28   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                 react-native/no-inline-styles
  1986:60   warning  Inline style: { paddingBottom: 100 }                                                                                                                                                                                                                      react-native/no-inline-styles
  1990:115  warning  Inline style: { marginRight: 6 }                                                                                                                                                                                                                          react-native/no-inline-styles
  2007:117  warning  Inline style: { marginRight: 6 }                                                                                                                                                                                                                          react-native/no-inline-styles
  2079:65   warning  Inline style: { marginBottom: 14 }                                                                                                                                                                                                                        react-native/no-inline-styles
  2098:116  warning  Inline style: { marginRight: 12 }                                                                                                                                                                                                                         react-native/no-inline-styles
  2108:39   warning  'isSeries' is already declared in the upper scope on line 2064 column 15                                                                                                                                                                                  no-shadow
  2146:112  warning  Inline style: { marginRight: 12 }                                                                                                                                                                                                                         react-native/no-inline-styles
  2147:68   warning  Inline style: { fontWeight: '700' }                                                                                                                                                                                                                       react-native/no-inline-styles
  2163:135  warning  Inline style: { marginRight: 12 }                                                                                                                                                                                                                         react-native/no-inline-styles
  2179:117  warning  Inline style: { marginRight: 12 }                                                                                                                                                                                                                         react-native/no-inline-styles
  2198:25   warning  Inline style: { maxHeight: '85%' }                                                                                                                                                                                                                        react-native/no-inline-styles
  2206:38   warning  Inline style: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 12
}                                                                                                                                   react-native/no-inline-styles
  2207:62   warning  Inline style: { marginBottom: 0 }                                                                                                                                                                                                                         react-native/no-inline-styles
  2218:46   warning  Inline style: { fontSize: 13, fontWeight: '700' }                                                                                                                                                                                                         react-native/no-inline-styles
  2222:97   warning  Inline style: { paddingBottom: 35 }                                                                                                                                                                                                                       react-native/no-inline-styles
  2239:40   warning  Inline style: { marginBottom: 14 }                                                                                                                                                                                                                        react-native/no-inline-styles
  2244:42   warning  Inline style: { flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }                                                                                                                                                                        react-native/no-inline-styles
  2254:52   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 13,
  paddingVertical: 8,
  borderRadius: 12,
  backgroundColor: "isSelected ? theme.colors.primary : 'transparent'",
  borderWidth: 1,
  gap: 6
}                   react-native/no-inline-styles
  2276:58   warning  Inline style: {
  color: "isSelected ? '#fff' : theme.colors.textSecondary",
  fontWeight: "isSelected ? '700' : '500'",
  fontSize: 12.5
}                                                                                                               react-native/no-inline-styles
  2292:66   warning  Inline style: { flexWrap: 'wrap', gap: 8, marginBottom: 14 }                                                                                                                                                                                              react-native/no-inline-styles
  2303:45   warning  Inline style: {
  backgroundColor: "sortBy === opt.value ? theme.colors.primaryLight : 'transparent'",
  marginBottom: 4
}                                                                                                                                react-native/no-inline-styles
  2315:52   warning  Inline style: { marginRight: 5 }                                                                                                                                                                                                                          react-native/no-inline-styles
  2331:42   warning  Inline style: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }                                                                                                                                                                                          react-native/no-inline-styles
  2337:52   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 12,
  paddingVertical: 7,
  borderRadius: 10,
  backgroundColor: "isSelected ? theme.colors.primaryLight : 'transparent'",
  borderWidth: 1,
  gap: 5
}              react-native/no-inline-styles
  2354:58   warning  Inline style: { fontSize: 12.5, fontWeight: "isSelected ? '800' : '500'" }                                                                                                                                                                                react-native/no-inline-styles

D:\streamer\adm\src\screens\HomeScreen.js
  303:28  warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 4,
  marginTop: 4,
  backgroundColor: 'rgba(239, 68, 68, 0.12)',
  paddingHorizontal: 8,
  paddingVertical: 2.5,
  borderRadius: 999,
  borderCurve: 'continuous'
}  react-native/no-inline-styles
  305:30  warning  Inline style: { fontSize: 10, flex: 1 }                                                                                                                                                                                                     react-native/no-inline-styles
  317:51  warning  Inline style: {
  backgroundColor: 'rgba(142, 174, 198, 0.15)',
  borderColor: 'rgba(142, 174, 198, 0.35)'
}                                                                                                                                react-native/no-inline-styles
  319:52  warning  Inline style: { color: '#8EAEC6' }                                                                                                                                                                                                          react-native/no-inline-styles
  323:51  warning  Inline style: {
  backgroundColor: 'rgba(168, 85, 247, 0.15)',
  borderColor: 'rgba(168, 85, 247, 0.35)'
}                                                                                                                                  react-native/no-inline-styles
  325:52  warning  Inline style: { color: '#A855F7' }                                                                                                                                                                                                          react-native/no-inline-styles
  329:51  warning  Inline style: {
  backgroundColor: 'rgba(56, 189, 248, 0.15)',
  borderColor: 'rgba(56, 189, 248, 0.35)'
}                                                                                                                                  react-native/no-inline-styles
  331:52  warning  Inline style: { color: '#38BDF8' }                                                                                                                                                                                                          react-native/no-inline-styles
  338:44  warning  Inline style: { opacity: 'isFinalizing ? 0.65 : 1' }                                                                                                                                                                                        react-native/no-inline-styles
  372:53  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  381:53  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  408:26  warning  Inline style: { flexDirection: 'row', gap: 4, marginRight: 'auto' }                                                                                                                                                                         react-native/no-inline-styles
  410:43  warning  Inline style: { paddingHorizontal: 8 }                                                                                                                                                                                                      react-native/no-inline-styles
  417:43  warning  Inline style: { paddingHorizontal: 8 }                                                                                                                                                                                                      react-native/no-inline-styles
  428:41  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  437:39  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  446:6   warning  React Hook useCallback has a missing dependency: 'getStatusConfig'. Either include it or remove the dependency array                                                                                                                        react-hooks/exhaustive-deps
  537:43  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  555:41  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles
  564:39  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                            react-native/no-inline-styles

D:\streamer\adm\src\screens\LibraryScreen.js
  101:39  warning  Inline style: {
  backgroundColor: "isSeries ? 'rgba(17, 12, 4, 0.72)' : 'rgba(10, 12, 18, 0.72)'",
  borderColor: "isSeries ? theme.colors.goldBorder : 'rgba(255, 255, 255, 0.18)'",
  borderWidth: 1
}  react-native/no-inline-styles
  106:45  warning  Inline style: { color: "isSeries ? theme.colors.gold : '#fff'" }                                                                                                                                           react-native/no-inline-styles
  350:11  warning  Inline style: { overflow: 'hidden' }                                                                                                                                                                       react-native/no-inline-styles
  413:43  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                           react-native/no-inline-styles
  431:41  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                           react-native/no-inline-styles
  440:39  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                           react-native/no-inline-styles
  700:15  warning  Redundant Boolean call                                                                                                                                                                                     no-extra-boolean-cast
  730:15  warning  Redundant Boolean call                                                                                                                                                                                     no-extra-boolean-cast

D:\streamer\adm\src\screens\MovieDetailsScreen.js
    85:28   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                            react-native/no-inline-styles
   268:7    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                 no-void
   326:42   warning  ["movie"] is better written in dot notation                                                                                                                                 dot-notation
   331:7    warning  Unexpected console statement                                                                                                                                                no-console
   362:5    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                 no-void
   363:6    warning  React Hook useEffect has a missing dependency: 'loadFullMeta'. Either include it or remove the dependency array                                                             react-hooks/exhaustive-deps
   436:7    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                 no-void
   441:6    warning  React Hook useEffect has a missing dependency: 'loadProviderSources'. Either include it or remove the dependency array                                                      react-hooks/exhaustive-deps
   800:18   warning  Inline style: { flex: 1 }                                                                                                                                                   react-native/no-inline-styles
   855:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                 no-void
   862:48   warning  Inline style: { backgroundColor: 'rgba(10, 13, 20, 0.75)' }                                                                                                                 react-native/no-inline-styles
   880:53   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                            react-native/no-inline-styles
   882:36   warning  Inline style: { marginTop: 8, fontWeight: '600', fontSize: 14 }                                                                                                             react-native/no-inline-styles
   901:24   warning  Inline style: { position: 'absolute', top: 0, left: 0, right: 0, height: 90 }                                                                                               react-native/no-inline-styles
   925:75   warning  Inline style: { marginLeft: 3 }                                                                                                                                             react-native/no-inline-styles
   974:26   warning  Inline style: { paddingVertical: 20 }                                                                                                                                       react-native/no-inline-styles
   975:28   warning  Inline style: { flexDirection: 'row', gap: 8, marginBottom: 16 }                                                                                                            react-native/no-inline-styles
   977:40   warning  Inline style: { width: 65, height: 26, borderRadius: 13, opacity: 0.4 }                                                                                                     react-native/no-inline-styles
   980:28   warning  Inline style: {
  width: '100%',
  height: 48,
  borderRadius: 14,
  opacity: 0.35,
  marginBottom: 16
}                                                                    react-native/no-inline-styles
   981:28   warning  Inline style: {
  width: '90%',
  height: 14,
  borderRadius: 4,
  opacity: 0.3,
  marginBottom: 8
}                                                                        react-native/no-inline-styles
   982:28   warning  Inline style: { width: '75%', height: 14, borderRadius: 4, opacity: 0.25 }                                                                                                  react-native/no-inline-styles
   989:51   warning  Inline style: {
  backgroundColor: '#F59E0B',
  borderColor: 'rgba(255, 255, 255, 0.3)',
  paddingHorizontal: 9,
  paddingVertical: 3
}                                     react-native/no-inline-styles
   990:73   warning  Inline style: { marginRight: 4 }                                                                                                                                            react-native/no-inline-styles
   991:57   warning  Inline style: { color: '#000', fontWeight: '800', fontSize: 10.5 }                                                                                                          react-native/no-inline-styles
  1005:103  warning  Inline style: { marginRight: 3 }                                                                                                                                            react-native/no-inline-styles
  1012:86   warning  Inline style: { marginRight: 3 }                                                                                                                                            react-native/no-inline-styles
  1013:57   warning  Inline style: { fontWeight: '700' }                                                                                                                                         react-native/no-inline-styles
  1036:59   warning  Inline style: { fontSize: 10, letterSpacing: 0.5, fontWeight: '700' }                                                                                                       react-native/no-inline-styles
  1064:58   warning  Inline style: {
  borderWidth: 1,
  paddingHorizontal: 14,
  paddingVertical: 8,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 6
}                                 react-native/no-inline-styles
  1066:34   warning  Inline style: { fontWeight: '700', fontSize: 12.5 }                                                                                                                         react-native/no-inline-styles
  1103:23   warning  Inline style: {
  borderColor: "isLiked ? '#ff4757' : theme.colors.glassBorder",
  backgroundColor: "isLiked ? 'rgba(255, 71, 87, 0.18)' : theme.colors.glassBackground"
}  react-native/no-inline-styles
  1331:48   warning  Inline style: { gap: 10, paddingHorizontal: 2 }                                                                                                                             react-native/no-inline-styles
  1355:37   warning  Inline style: { fontWeight: "isSeasonActive ? '800' : '600'" }                                                                                                              react-native/no-inline-styles
  1399:31   warning  Inline style: { opacity: 'isUpcoming ? 0.65 : 1' }                                                                                                                          react-native/no-inline-styles
  1436:75   warning  Inline style: { backgroundColor: 'rgba(245, 158, 11, 0.2)' }                                                                                                                react-native/no-inline-styles
  1450:52   warning  Inline style: { fontSize: 11 }                                                                                                                                              react-native/no-inline-styles
  1469:35   warning  Inline style: {
  backgroundColor: "isWatched ? 'rgba(245, 158, 11, 0.25)' : 'rgba(10, 13, 20, 0.75)'"
}                                                                    react-native/no-inline-styles

D:\streamer\adm\src\screens\OnboardingScreen.js
  213:47  warning  Inline style: { borderWidth: 1 }                           react-native/no-inline-styles
  292:46  warning  Inline style: { borderWidth: 1 }                           react-native/no-inline-styles
  295:54  warning  Inline style: { borderWidth: 1 }                           react-native/no-inline-styles
  365:49  warning  Inline style: { marginTop: 56 }                            react-native/no-inline-styles
  371:17  warning  Inline style: { width: 'index === currentStep ? 20 : 6' }  react-native/no-inline-styles

D:\streamer\adm\src\screens\PlayerScreen.js
   283:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
   461:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
   555:8    warning  React Hook useEffect has a missing dependency: 'episodesList'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-hooks/exhaustive-deps
   781:9    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  1149:8    warning  React Hook useMemo has a missing dependency: 'preferredAudioLangRef'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-hooks/exhaustive-deps
  1250:8    warning  React Hook useMemo has a missing dependency: 'preferredAudioLangRef'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-hooks/exhaustive-deps
  1896:21   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  1938:25   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  1969:33   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  2019:9    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2028:8    warning  React Hook useEffect has missing dependencies: 'armSeekGuard', 'route.params?.startTime', and 'startTime'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-hooks/exhaustive-deps
  2185:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2197:25   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  2315:25   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2316:25   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2318:25   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2340:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2341:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2343:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  2425:8    warning  React Hook useCallback has missing dependencies: 'resetInitialLoadState' and 'setFilesModalOpen'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-hooks/exhaustive-deps
  2442:36   warning  'react-hooks/exhaustive-deps' rule is disabled but never reported                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        eslint-comments/no-unused-disable
  2607:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  3037:8    warning  React Hook useCallback has missing dependencies: 'armSeekGuard', 'effectiveVlcUrl', and 'safeUrl'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    react-hooks/exhaustive-deps
  3039:36   warning  'meta' is already declared in the upper scope on line 252 column 9                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       no-shadow
  3065:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3129:21   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3141:8    warning  React Hook useCallback has missing dependencies: 'armSeekGuard', 'contentFitRestorePosRef', and 'route.params?.startTime'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-hooks/exhaustive-deps
  3274:21   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3472:8    warning  React Hook useCallback has missing dependencies: 'armSeekGuard', 'route.params?.startTime', and 'speedIndexRef'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      react-hooks/exhaustive-deps
  3674:8    warning  React Hook useCallback has missing dependencies: 'setFilesModalOpen', 'setOnlineSubOpen', and 'setSubtitleMenuOpen'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  react-hooks/exhaustive-deps
  3679:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3687:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3739:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3838:21   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3913:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3914:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  3920:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3939:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  3983:17   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  4025:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  4166:8    warning  React Hook useEffect has missing dependencies: 'resetInitialLoadState' and 'route.params?.startTime'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 react-hooks/exhaustive-deps
  4248:9    warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  4330:17   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  4492:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  4493:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  4509:8    warning  React Hook useCallback has unnecessary dependencies: 'finalBackground', 'mediaTitle', 'poster', 'safeUrl', and 'title'. Either exclude them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               react-hooks/exhaustive-deps
  4672:8    warning  React Hook useCallback has a missing dependency: 'duration'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-hooks/exhaustive-deps
  4992:8    warning  React Hook useCallback has a missing dependency: 'duration'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-hooks/exhaustive-deps
  5236:9    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  5246:8    warning  React Hook useCallback has missing dependencies: 'setFilesModalOpen', 'setOnlineSubOpen', and 'setSubtitleMenuOpen'. Either include them or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  react-hooks/exhaustive-deps
  5338:8    warning  React Hook useCallback has a missing dependency: 'setSelectedAudioIndex'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               react-hooks/exhaustive-deps
  5350:19   warning  'windowHeight' is already declared in the upper scope on line 201 column 41                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-shadow
  5359:19   warning  'screenWidth' is already declared in the upper scope on line 649 column 20                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               no-shadow
  5448:19   warning  'screenHeight' is already declared in the upper scope on line 649 column 41                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-shadow
  5867:107  warning  React Hook useCallback has a missing dependency: 'setFilesModalOpen'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-hooks/exhaustive-deps
  5868:109  warning  React Hook useCallback has a missing dependency: 'setSubtitleMenuOpen'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 react-hooks/exhaustive-deps
  6057:8    warning  React Hook useCallback has a missing dependency: 'setStreamsModalOpen'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 react-hooks/exhaustive-deps
  6245:9    warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  6385:25   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  6560:17   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  6570:52   warning  'foundStreams' is already declared in the upper scope on line 6431 column 17                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-shadow
  6613:41   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  6637:45   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  6648:29   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  6943:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  6947:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  6970:29   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  7003:8    warning  React Hook useCallback has a missing dependency: 'setInitialLoadComplete'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-hooks/exhaustive-deps
  7070:51   warning  'currentTime' is already declared in the upper scope on line 868 column 12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               no-shadow
  7196:8    warning  React Hook useCallback has a missing dependency: 'AUTO_NEXT_SECONDS'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-hooks/exhaustive-deps
  7315:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  7327:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  7328:21   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  7392:9    warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  7400:13   warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             no-console
  7502:54   warning  Inline style: { flexDirection: 'row' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
  7505:39   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  7506:39   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  7625:77   warning  Inline style: { backgroundColor: 'rgba(239, 68, 68, 0.18)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  7652:88   warning  Inline style: { color: '#EF4444' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  7661:49   warning  Inline style: { backgroundColor: "isMuted ? '#EF4444' : '#FFFFFF'" }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  7724:25   warning  Inline style: { opacity: 'isInitialLoading ? 0 : controlsOpacity', zIndex: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  7762:84   warning  Inline style: { fontWeight: '700' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      react-native/no-inline-styles
  7766:76   warning  Inline style: { borderColor: 'rgba(255, 255, 255, 0.22)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               react-native/no-inline-styles
  7772:76   warning  Inline style: { borderColor: 'rgba(255, 255, 255, 0.22)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               react-native/no-inline-styles
  7780:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  7840:44   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  7906:76   warning  Inline style: { marginLeft: 4 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  7913:44   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  8042:65   warning  Inline style: {
  color: '(dragPreviewTime - (touchStartSeekPosRef.current || 0)) >= 0\r\n' +
    "                                                                        ? '#34D399'\r\n" +
    "                                                                        : '#F87171'"
}                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8079:49   warning  Inline style: {
  left: 'progressWidth > 0\r\n' +
    '                                                        ? clamp(\r\n' +
    '                                                            progressWidth * progressRatio - (isDraggingTimeline ? 9 : isProgressBarFocused ? 8 : 7),\r\n' +
    '                                                            0,\r\n' +
    '                                                            progressWidth - (isDraggingTimeline ? 18 : isProgressBarFocused ? 16 : 14)\r\n' +
    '                                                        )\r\n' +
    '                                                        : 0'
}  react-native/no-inline-styles
  8144:29   warning  Inline style: { backgroundColor: '#0c0c12' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  8164:37   warning  Inline style: { backgroundColor: 'rgba(5, 6, 10, 0.60)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8200:37   warning  Inline style: { position: 'absolute', zIndex: 20 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8217:29   warning  Inline style: { alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  8292:32   warning  Inline style: { position: 'absolute', bottom: 36 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8305:58   warning  Inline style: { position: 'relative', bottom: 0, left: 0 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               react-native/no-inline-styles
  8322:32   warning  Inline style: { position: 'absolute', bottom: 36 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8335:58   warning  Inline style: { position: 'relative', bottom: 0, left: 0, right: 0 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  8352:29   warning  Inline style: { bottom: 28 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  8467:58   warning  Inline style: { elevation: 20 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8474:65   warning  Inline style: { backgroundColor: '#3B82F6', marginTop: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  8478:70   warning  Inline style: { color: '#FFFFFF' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8483:65   warning  Inline style: { backgroundColor: '#10B981', marginTop: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  8495:65   warning  Inline style: { marginTop: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8503:65   warning  Inline style: { marginTop: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8515:65   warning  Inline style: { marginTop: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8523:79   warning  Inline style: { marginTop: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8528:75   warning  Inline style: { marginTop: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8579:119  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8583:42   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  8592:44   warning  Inline style: { maxHeight: 380 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  8606:90   warning  Inline style: { backgroundColor: 'rgba(167, 139, 250, 0.15)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  8609:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8624:90   warning  Inline style: { backgroundColor: 'rgba(255, 255, 255, 0.1)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8627:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8642:90   warning  Inline style: { backgroundColor: 'rgba(59, 130, 246, 0.15)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8645:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8668:54   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8682:78   warning  Inline style: { backgroundColor: 'rgba(244, 63, 94, 0.15)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  8685:50   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8702:54   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8716:78   warning  Inline style: {
  backgroundColor: "isRepeat ? `${accentColor}30` : 'rgba(255, 255, 255, 0.08)'"
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8719:50   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8741:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8757:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8777:78   warning  Inline style: { backgroundColor: 'rgba(169, 223, 255, 0.15)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  8784:50   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8801:54   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8819:82   warning  Inline style: { backgroundColor: 'rgba(167, 139, 250, 0.15)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  8822:54   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8836:78   warning  Inline style: {
  backgroundColor: "sleepRemainingSec !== null ? `${accentColor}40` : 'rgba(255, 255, 255, 0.08)'"
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  8839:50   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8855:122  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8856:58   warning  Inline style: { maxHeight: '88%' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8896:48   warning  Inline style: { flexShrink: 1, maxHeight: 260, marginTop: 4 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8910:58   warning  Inline style: { flex: 1, marginLeft: 12, marginRight: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8911:62   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  8912:91   warning  Inline style: { marginLeft: 0 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8915:66   warning  Inline style: {
  backgroundColor: "isActive ? `${accentColor}25` : 'rgba(255,255,255,0.1)'",
  paddingHorizontal: 8,
  paddingVertical: 2.5,
  borderRadius: 999,
  borderCurve: 'continuous'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  8916:70   warning  Inline style: {
  color: "isActive ? accentColor : '#fff'",
  fontSize: 10,
  fontWeight: '600'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  8935:48   warning  Inline style: { flexShrink: 1, maxHeight: 260, marginTop: 4 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  8955:58   warning  Inline style: { flex: 1, marginLeft: 12, marginRight: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  8956:62   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  8957:91   warning  Inline style: { marginLeft: 0 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  8961:70   warning  Inline style: {
  paddingHorizontal: 8,
  paddingVertical: 2.5,
  borderRadius: 999,
  borderCurve: 'continuous'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8962:74   warning  Inline style: { fontSize: 10, fontWeight: '600' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  8966:70   warning  Inline style: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '700' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  8990:119  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9013:120  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9023:44   warning  Inline style: { flexShrink: 1, maxHeight: 220, marginTop: 4 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9040:116  warning  Inline style: { flex: 1, textAlign: 'right' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9064:124  warning  Inline style: { flex: 1, textAlign: 'right' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9086:116  warning  Inline style: { flex: 1, textAlign: 'right' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9099:121  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9104:44   warning  Inline style: { maxHeight: 220, marginTop: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  9118:54   warning  Inline style: { flex: 1, marginLeft: 12, marginRight: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  9140:123  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9166:68   warning  Inline style: { backgroundColor: 'rgba(255, 107, 107, 0.12)' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  9177:44   warning  Inline style: { flexShrink: 1, maxHeight: 200, marginTop: 4 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9191:108  warning  Inline style: { flex: 1, textAlign: 'right' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9216:120  warning  Inline style: { flex: 1, textAlign: 'right' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9231:124  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9235:42   warning  Inline style: { flexDirection: 'row', gap: 8, marginBottom: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9242:44   warning  Inline style: {
  flex: 1,
  backgroundColor: 'rgba(255,255,255,0.08)',
  color: '#fff',
  borderRadius: 10,
  paddingHorizontal: 12,
  paddingVertical: 8,
  fontSize: 13
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  9253:68   warning  Inline style: { flex: 0, paddingHorizontal: 14 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9259:98   warning  Inline style: { maxHeight: 36, marginBottom: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  9260:46   warning  Inline style: { flexDirection: 'row', gap: 6 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  9266:90   warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              no-void
  9267:56   warning  Inline style: {
  paddingHorizontal: 10,
  paddingVertical: 5,
  borderRadius: 14,
  backgroundColor: "active ? accentColor : 'rgba(255,255,255,0.08)'"
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  9274:62   warning  Inline style: { color: '#fff', fontSize: 12, fontWeight: "active ? '700' : '500'" }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      react-native/no-inline-styles
  9283:46   warning  Inline style: { color: '#ff8a8a', fontSize: 12, marginBottom: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  9285:48   warning  Inline style: { maxHeight: 220 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9287:96   warning  Inline style: { marginVertical: 20 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  9301:62   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  9305:66   warning  Inline style: { color: 'rgba(255,255,255,0.55)', fontSize: 11 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  9327:36   warning  Inline style: {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  width: 360,
  maxWidth: '85%'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  9343:36   warning  Inline style: {
  flex: 1,
  backgroundColor: 'rgba(14, 14, 18, 0.97)',
  borderLeftWidth: 1,
  borderLeftColor: 'rgba(255, 255, 255, 0.12)',
  paddingTop: 16,
  paddingBottom: 24,
  paddingHorizontal: 16,
  elevation: 24,
  shadowColor: '#000',
  shadowOpacity: 0.6,
  shadowRadius: 20
}                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9358:42   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: 12,
  paddingBottom: 10,
  borderBottomWidth: 1,
  borderBottomColor: 'rgba(255, 255, 255, 0.08)'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
  9359:46   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  9361:50   warning  Inline style: { color: '#fff', fontSize: 17, fontWeight: '700' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9362:50   warning  Inline style: {
  paddingHorizontal: 10,
  paddingVertical: 2.5,
  borderRadius: 999,
  borderCurve: 'continuous'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      react-native/no-inline-styles
  9363:54   warning  Inline style: { fontSize: 11, fontWeight: '600' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  9375:46   warning  Inline style: { marginBottom: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  9380:64   warning  Inline style: { gap: 8, paddingHorizontal: 2, paddingVertical: 2 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  9394:60   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 14,
  paddingVertical: 7,
  borderRadius: 20,
  borderCurve: 'continuous',
  backgroundColor: "isSeasonActive ? accentColor : 'rgba(255, 255, 255, 0.08)'",
  borderWidth: 1,
  borderColor: "isSeasonActive ? accentColor : 'rgba(255, 255, 255, 0.12)'"
}                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9407:64   warning  Inline style: {
  color: "isSeasonActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.85)'",
  fontSize: 13,
  fontWeight: "isSeasonActive ? '700' : '600'"
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    react-native/no-inline-styles
  9416:64   warning  Inline style: {
  marginLeft: 6,
  paddingHorizontal: 6,
  paddingVertical: 1,
  borderRadius: 10,
  backgroundColor: "isSeasonActive ? 'rgba(0, 0, 0, 0.25)' : 'rgba(255, 255, 255, 0.12)'"
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  9425:68   warning  Inline style: {
  color: "isSeasonActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.6)'",
  fontSize: 10.5,
  fontWeight: '700'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  9443:40   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                react-native/no-inline-styles
  9448:50   warning  Inline style: { padding: 32, alignItems: 'center', justifyContent: 'center' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9452:62   warning  Inline style: { color: 'rgba(255, 255, 255, 0.6)', fontSize: 13, marginTop: 10 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9459:62   warning  Inline style: {
  color: 'rgba(255, 255, 255, 0.7)',
  fontSize: 13,
  marginTop: 10,
  textAlign: 'center'
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9463:60   warning  Inline style: {
  marginTop: 12,
  paddingHorizontal: 14,
  paddingVertical: 7,
  borderRadius: 8,
  borderWidth: 1
}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    react-native/no-inline-styles
  9467:66   warning  Inline style: { color: '#fff', fontSize: 12, fontWeight: '600' }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  9524:121  warning  Inline style: { padding: 12 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  9571:21   warning  Inline style: { backgroundColor: '#FFFFFF', zIndex: 99998 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  9613:25   warning  Inline style: { backgroundColor: '#0c0c12', zIndex: 99999 }                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles

D:\streamer\adm\src\screens\SeeAllScreen.js
  122:64   warning  Inline style: {
  backgroundColor: 'rgba(0,0,0,0.55)',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 10
}                  react-native/no-inline-styles
  176:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                no-void
  182:13   warning  Expected 'undefined' and instead saw 'void'                                                                                                no-void
  240:25   warning  Inline style: {
  borderTopLeftRadius: 24,
  borderTopRightRadius: 24,
  borderLeftWidth: 1,
  borderRightWidth: 1,
  borderTopWidth: 1
}  react-native/no-inline-styles
  275:116  warning  Inline style: { marginRight: 12 }                                                                                                          react-native/no-inline-styles
  285:39   warning  'isSeries' is already declared in the upper scope on line 229 column 15                                                                    no-shadow
  319:105  warning  Inline style: { marginRight: 12 }                                                                                                          react-native/no-inline-styles
  320:66   warning  Inline style: { fontWeight: '700' }                                                                                                        react-native/no-inline-styles
  335:93   warning  Inline style: { marginRight: 12 }                                                                                                          react-native/no-inline-styles
  336:66   warning  Inline style: { color: '#ff4d4d' }                                                                                                         react-native/no-inline-styles

D:\streamer\adm\src\screens\SettingsScreen.js
   471:8   warning  React Hook useCallback has a missing dependency: 'computeCacheSize'. Either include it or remove the dependency array                                                                                        react-hooks/exhaustive-deps
   513:16  warning  Inline style: { flex: 1 }                                                                                                                                                                                    react-native/no-inline-styles
   521:26  warning  Inline style: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }                                                                                                                           react-native/no-inline-styles
   529:23  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6 }                                                                                                                                         react-native/no-inline-styles
   550:34  warning  Inline style: { fontSize: 14 }                                                                                                                                                                               react-native/no-inline-styles
   558:59  warning  Inline style: { paddingVertical: 6 }                                                                                                                                                                         react-native/no-inline-styles
   561:30  warning  Inline style: { flex: 1 }                                                                                                                                                                                    react-native/no-inline-styles
   569:42  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                             react-native/no-inline-styles
   588:26  warning  Inline style: { flexDirection: 'row', gap: 8 }                                                                                                                                                               react-native/no-inline-styles
   596:23  warning  Inline style: { flex: 1, alignItems: 'center' }                                                                                                                                                              react-native/no-inline-styles
   603:36  warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                  no-void
   616:38  warning  Inline style: { overflow: 'hidden' }                                                                                                                                                                         react-native/no-inline-styles
   625:41  warning  Inline style: { marginBottom: 8 }                                                                                                                                                                            react-native/no-inline-styles
   626:26  warning  Inline style: { flexDirection: 'row', gap: 8, marginBottom: 16 }                                                                                                                                             react-native/no-inline-styles
   636:28  warning  Inline style: {
  flex: 1,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  paddingVertical: 9,
  borderRadius: 999,
  borderCurve: 'continuous',
  borderWidth: 1,
  gap: 6
}  react-native/no-inline-styles
   655:34  warning  Inline style: { fontWeight: "isActive ? '800' : '600'", fontSize: 12 }                                                                                                                                       react-native/no-inline-styles
   664:41  warning  Inline style: { marginBottom: 10 }                                                                                                                                                                           react-native/no-inline-styles
   675:25  warning  Inline style: { borderColor: "isActive ? item.primary : 'transparent'" }                                                                                                                                     react-native/no-inline-styles
   686:27  warning  Inline style: {
  elevation: 'isActive ? 6 : 2',
  shadowOpacity: 'isActive ? 0.55 : 0.2'
}                                                                                                                  react-native/no-inline-styles
   703:26  warning  Inline style: { fontSize: 12, fontWeight: '600', marginTop: 4 }                                                                                                                                              react-native/no-inline-styles
   727:30  warning  Inline style: { flex: 1, marginRight: 8 }                                                                                                                                                                    react-native/no-inline-styles
   743:30  warning  Inline style: { flex: 1, marginRight: 8 }                                                                                                                                                                    react-native/no-inline-styles
   756:26  warning  Inline style: { paddingVertical: 12, borderBottomColor: 'rgba(148,163,184,0.25)' }                                                                                                                           react-native/no-inline-styles
   759:30  warning  Inline style: { flex: 1 }                                                                                                                                                                                    react-native/no-inline-styles
   802:30  warning  Inline style: { flex: 1, marginRight: 8 }                                                                                                                                                                    react-native/no-inline-styles
   841:40  warning  Inline style: { marginBottom: 12 }                                                                                                                                                                           react-native/no-inline-styles
   848:28  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                         react-native/no-inline-styles
   849:30  warning  Inline style: { fontSize: 18 }                                                                                                                                                                               react-native/no-inline-styles
   869:19  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                             react-native/no-inline-styles
   932:19  warning  Inline style: {
  borderWidth: 1,
  opacity: '!savedTmdbKey && !tmdbKeyInput ? 0.45 : 1'
}                                                                                                                   react-native/no-inline-styles
   950:19  warning  Inline style: { opacity: '!isTmdbDirty || !normalizedTmdbInput ? 0.45 : 1' }                                                                                                                                 react-native/no-inline-styles
   964:26  warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: 12
}                                                                                      react-native/no-inline-styles
   965:28  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                         react-native/no-inline-styles
   976:54  warning  Inline style: { borderWidth: 1 }                                                                                                                                                                             react-native/no-inline-styles
   982:30  warning  Inline style: { fontSize: 13, fontWeight: '600' }                                                                                                                                                            react-native/no-inline-styles
   989:28  warning  Inline style: { marginBottom: 12, padding: 12, borderRadius: 12, gap: 6 }                                                                                                                                    react-native/no-inline-styles
   990:30  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                         react-native/no-inline-styles
   992:32  warning  Inline style: { fontSize: 13 }                                                                                                                                                                               react-native/no-inline-styles
   996:30  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                         react-native/no-inline-styles
   998:32  warning  Inline style: { fontSize: 13 }                                                                                                                                                                               react-native/no-inline-styles
  1002:30  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8 }                                                                                                                                         react-native/no-inline-styles
  1004:32  warning  Inline style: { fontSize: 13 }                                                                                                                                                                               react-native/no-inline-styles
  1011:26  warning  Inline style: { marginBottom: 12 }                                                                                                                                                                           react-native/no-inline-styles
  1016:42  warning  Inline style: { marginTop: 4 }                                                                                                                                                                               react-native/no-inline-styles
  1041:26  warning  Inline style: { flexDirection: 'row', gap: 10 }                                                                                                                                                              react-native/no-inline-styles
  1043:42  warning  Inline style: { flex: 1, justifyContent: 'center' }                                                                                                                                                          react-native/no-inline-styles
  1058:42  warning  Inline style: { borderWidth: 1, flex: 1, justifyContent: 'center' }                                                                                                                                          react-native/no-inline-styles
  1070:40  warning  Inline style: { marginBottom: 12 }                                                                                                                                                                           react-native/no-inline-styles
  1073:26  warning  Inline style: { flexDirection: 'row', gap: 10 }                                                                                                                                                              react-native/no-inline-styles
  1075:42  warning  Inline style: { flex: 1, justifyContent: 'center' }                                                                                                                                                          react-native/no-inline-styles
  1084:42  warning  Inline style: { borderWidth: 1, flex: 1, justifyContent: 'center' }                                                                                                                                          react-native/no-inline-styles
  1110:39  warning  Inline style: { borderBottomWidth: 0, paddingVertical: 0, marginTop: 8 }                                                                                                                                     react-native/no-inline-styles
  1112:41  warning  Inline style: { paddingVertical: 12 }                                                                                                                                                                        react-native/no-inline-styles
  1121:39  warning  Inline style: { borderBottomWidth: 0, paddingVertical: 0, marginTop: 8 }                                                                                                                                     react-native/no-inline-styles
  1123:41  warning  Inline style: { paddingVertical: 12 }                                                                                                                                                                        react-native/no-inline-styles
  1173:39  warning  Inline style: { borderBottomWidth: 0, paddingVertical: 0, marginTop: 4 }                                                                                                                                     react-native/no-inline-styles
  1185:30  warning  Inline style: { fontSize: 13, fontWeight: '600', marginRight: 4 }                                                                                                                                            react-native/no-inline-styles
  1194:39  warning  Inline style: { borderBottomWidth: 0, paddingVertical: 12 }                                                                                                                                                  react-native/no-inline-styles
  1195:28  warning  Inline style: { flex: 1, marginRight: 12 }                                                                                                                                                                   react-native/no-inline-styles
  1196:30  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }                                                                                                                        react-native/no-inline-styles
  1198:32  warning  Inline style: {
  borderWidth: 1,
  paddingHorizontal: 7,
  paddingVertical: 2,
  borderRadius: 6
}                                                                                                          react-native/no-inline-styles
  1199:34  warning  Inline style: { fontSize: 11, fontWeight: '700' }                                                                                                                                                            react-native/no-inline-styles
  1211:19  warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  paddingHorizontal: 14,
  paddingVertical: 9,
  borderRadius: 10,
  gap: 6
}                                                                react-native/no-inline-styles
  1231:34  warning  Inline style: { fontSize: 13, fontWeight: '600' }                                                                                                                                                            react-native/no-inline-styles
  1259:15  warning  Inline style: { borderTopWidth: 1 }                                                                                                                                                                          react-native/no-inline-styles
  1271:26  warning  Inline style: {
  width: 32,
  height: 32,
  borderRadius: 16,
  alignItems: 'center',
  justifyContent: 'center'
}                                                                                          react-native/no-inline-styles
  1276:34  warning  Inline style: { maxHeight: 380 }                                                                                                                                                                             react-native/no-inline-styles
  1276:77  warning  Inline style: { paddingBottom: 20 }                                                                                                                                                                          react-native/no-inline-styles
  1277:33  warning  'lang' is already declared in the upper scope on line 127 column 11                                                                                                                                          no-shadow
  1292:36  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 12 }                                                                                                                                        react-native/no-inline-styles
  1293:38  warning  Inline style: { fontSize: 20 }                                                                                                                                                                               react-native/no-inline-styles
  1294:63  warning  Inline style: { fontWeight: "active ? '700' : '500'" }                                                                                                                                                       react-native/no-inline-styles
  1334:15  warning  Inline style: { borderTopWidth: 1 }                                                                                                                                                                          react-native/no-inline-styles
  1352:26  warning  Inline style: {
  width: 32,
  height: 32,
  borderRadius: 16,
  alignItems: 'center',
  justifyContent: 'center'
}                                                                                          react-native/no-inline-styles
  1365:39  warning  Inline style: { marginBottom: 10 }                                                                                                                                                                           react-native/no-inline-styles
  1368:30  warning  Inline style: { fontSize: 13, marginBottom: 10 }                                                                                                                                                             react-native/no-inline-styles
  1371:42  warning  Inline style: { justifyContent: 'center', paddingVertical: 12 }                                                                                                                                              react-native/no-inline-styles

D:\streamer\adm\src\screens\StreamListScreen.js
   211:29   warning  Found non-literal argument to RegExp Constructor                                                                                                                                                                                                                                                                                                                             security/detect-non-literal-regexp
   265:9    warning  Inline style: { overflow: 'hidden' }                                                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
   294:47   warning  Inline style: { fontWeight: '700' }                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles
   301:17   warning  Inline style: { borderWidth: 1 }                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
   309:19   warning  Inline style: { fontWeight: '600', letterSpacing: 0.2 }                                                                                                                                                                                                                                                                                                                      react-native/no-inline-styles
   321:42   warning  Inline style: { flexWrap: 'wrap', gap: 6 }                                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
   324:44   warning  Inline style: {
  backgroundColor: 'rgba(163,196,168,0.18)',
  borderColor: 'rgba(163,196,168,0.45)',
  borderWidth: 1
}                                                                                                                                                                                                                                                     react-native/no-inline-styles
   325:50   warning  Inline style: { color: '#A3C4A8', fontWeight: '600' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
   330:44   warning  Inline style: {
  backgroundColor: 'rgba(16,185,129,0.22)',
  borderColor: '#10B981',
  borderWidth: 1.2
}                                                                                                                                                                                                                                                                   react-native/no-inline-styles
   332:50   warning  Inline style: { color: '#10B981', fontWeight: '600', letterSpacing: 0.2 }                                                                                                                                                                                                                                                                                                    react-native/no-inline-styles
   336:44   warning  Inline style: {
  backgroundColor: 'rgba(16,185,129,0.12)',
  borderColor: 'rgba(16,185,129,0.3)',
  borderWidth: 1
}                                                                                                                                                                                                                                                        react-native/no-inline-styles
   338:50   warning  Inline style: { color: '#10B981', fontWeight: '700' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
   342:44   warning  Inline style: {
  backgroundColor: 'rgba(212,168,101,0.15)',
  borderColor: 'rgba(212,168,101,0.35)',
  borderWidth: 1
}                                                                                                                                                                                                                                                     react-native/no-inline-styles
   343:50   warning  Inline style: { color: '#D4A865' }                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
   347:44   warning  Inline style: {
  backgroundColor: 'rgba(142,174,198,0.15)',
  borderColor: 'rgba(142,174,198,0.35)',
  borderWidth: 1
}                                                                                                                                                                                                                                                     react-native/no-inline-styles
   348:50   warning  Inline style: { color: '#8EAEC6' }                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
   352:44   warning  Inline style: {
  backgroundColor: 'rgba(142,174,198,0.15)',
  borderColor: 'rgba(142,174,198,0.35)',
  borderWidth: 1
}                                                                                                                                                                                                                                                     react-native/no-inline-styles
   353:50   warning  Inline style: { color: '#8EAEC6' }                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
   357:42   warning  Inline style: {
  backgroundColor: 'rgba(16,185,129,0.12)',
  borderColor: 'rgba(16,185,129,0.3)',
  borderWidth: 1
}                                                                                                                                                                                                                                                        react-native/no-inline-styles
   359:48   warning  Inline style: { color: '#10B981', fontWeight: '600' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
   367:17   warning  Inline style: {
  backgroundColor: 'rgba(16, 185, 129, 0.16)',
  borderColor: 'rgba(16, 185, 129, 0.38)',
  borderWidth: 1
}                                                                                                                                                                                                                                                 react-native/no-inline-styles
   369:19   warning  Inline style: {
  backgroundColor: 'rgba(56, 189, 248, 0.14)',
  borderColor: 'rgba(56, 189, 248, 0.35)',
  borderWidth: 1
}                                                                                                                                                                                                                                                 react-native/no-inline-styles
   379:15   warning  Inline style: {
  color: 'isHighSeeds ? "#10B981" : isMediumSeeds ? "#38BDF8" : theme.colors.textSecondary',
  fontWeight: "isHighSeeds ? '800' : '700'"
}                                                                                                                                                                                                                   react-native/no-inline-styles
   398:21   warning  Inline style: {
  backgroundColor: 'rgba(245, 158, 11, 0.16)',
  borderColor: 'rgba(245, 158, 11, 0.4)',
  borderWidth: 1
}                                                                                                                                                                                                                                                  react-native/no-inline-styles
   400:23   warning  Inline style: {
  backgroundColor: 'rgba(167, 139, 250, 0.16)',
  borderColor: 'rgba(167, 139, 250, 0.4)',
  borderWidth: 1
}                                                                                                                                                                                                                                                react-native/no-inline-styles
   402:17   warning  Inline style: { marginRight: 0 }                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
   406:24   warning  Inline style: {
  fontSize: 10,
  fontWeight: '600',
  color: "isHdrOrDv ? '#F59E0B' : isAtmos ? '#38BDF8' : theme.colors.textSecondary",
  letterSpacing: 0.2
}                                                                                                                                                                                                             react-native/no-inline-styles
   433:9    warning  Inline style: {
  borderColor: 'hasError\r\n' +
    "            ? 'rgba(248,113,113,0.45)'\r\n" +
    "            : isAddon ? 'rgba(59,130,246,0.35)' : 'rgba(167,139,250,0.3)'",
  opacity: 'isLoading ? 0.7 : 1'
}                                                                                                                                                       react-native/no-inline-styles
   444:49   warning  Inline style: {
  backgroundColor: "hasError ? '#B91C1C' : isAddon ? '#2563EB' : '#7C5CBF'"
}                                                                                                                                                                                                                                                                                react-native/no-inline-styles
   453:46   warning  Inline style: {
  backgroundColor: 'rgba(59,130,246,0.15)',
  borderColor: 'rgba(59,130,246,0.35)',
  borderWidth: 1
}                                                                                                                                                                                                                                                       react-native/no-inline-styles
   454:47   warning  Inline style: { color: '#3B82F6', fontWeight: '700' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
   469:42   warning  Inline style: {
  backgroundColor: 'hasError\r\n' +
    "            ? 'rgba(248,113,113,0.15)'\r\n" +
    "            : isAddon ? 'rgba(59,130,246,0.18)' : 'rgba(245,158,11,0.16)'",
  borderColor: 'hasError\r\n' +
    "            ? 'rgba(248,113,113,0.4)'\r\n" +
    "            : isAddon ? 'rgba(59,130,246,0.4)' : 'rgba(245,158,11,0.4)'",
  borderWidth: 1
}  react-native/no-inline-styles
   483:48   warning  Inline style: {
  color: `hasError ? '#F87171' : isAddon ? "#3B82F6" : (theme.colors.primary || '#F59E0B')`,
  fontWeight: '600'
}                                                                                                                                                                                                                                           react-native/no-inline-styles
   498:42   warning  Inline style: {
  backgroundColor: 'rgba(16,185,129,0.12)',
  borderColor: 'rgba(16,185,129,0.3)',
  borderWidth: 1
}                                                                                                                                                                                                                                                        react-native/no-inline-styles
   500:48   warning  Inline style: { color: '#10B981', fontWeight: '600' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
   505:69   warning  Inline style: { marginRight: 0 }                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
   506:26   warning  Inline style: { fontSize: 10, fontWeight: '700' }                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
   563:6    warning  React Hook useEffect has a missing dependency: 'navigation'. Either include it or remove the dependency array                                                                                                                                                                                                                                                                react-hooks/exhaustive-deps
   607:7    warning  Unexpected console statement                                                                                                                                                                                                                                                                                                                                                 no-console
   642:5    warning  Expected 'undefined' and instead saw 'void'                                                                                                                                                                                                                                                                                                                                  no-void
   652:6    warning  React Hook useEffect has missing dependencies: 'abortAllTapLoaders', 'initialAddonKey', 'initialSources', 'loadStreams', 'targetAddon', and 'targetSourceCard'. Either include them or remove the dependency array                                                                                                                                                           react-hooks/exhaustive-deps
   967:6    warning  React Hook useCallback has a missing dependency: 'initialAddonKey'. Either include it or remove the dependency array                                                                                                                                                                                                                                                         react-hooks/exhaustive-deps
  1272:6    warning  React Hook useCallback has missing dependencies: 'route.params?.resumePosition', 'targetPostLink', 'targetPostTitle', and 'targetProviderName'. Either include them or remove the dependency array                                                                                                                                                                           react-hooks/exhaustive-deps
  1292:13   warning  Inline style: { borderWidth: 1, borderBottomWidth: 0 }                                                                                                                                                                                                                                                                                                                       react-native/no-inline-styles
  1405:57   warning  Inline style: { color: '#fff' }                                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  1477:40   warning  Inline style: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center'
}                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  1478:22   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                    react-native/no-inline-styles
  1480:24   warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  1485:28   warning  Inline style: {
  borderWidth: 1,
  paddingHorizontal: 8,
  paddingVertical: 2,
  borderRadius: 6
}                                                                                                                                                                                                                                                                          react-native/no-inline-styles
  1486:30   warning  Inline style: { fontSize: 11, fontWeight: '600' }                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  1496:79   warning  Inline style: { marginLeft: 10 }                                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  1502:121  warning  Inline style: { paddingHorizontal: 16 }                                                                                                                                                                                                                                                                                                                                      react-native/no-inline-styles
  1527:36   warning  Inline style: { paddingHorizontal: 16, paddingBottom: 40 }                                                                                                                                                                                                                                                                                                                   react-native/no-inline-styles
  1533:26   warning  Inline style: { marginBottom: 16 }                                                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  1535:30   warning  Inline style: {
  flexDirection: 'row',
  alignItems: 'center',
  borderWidth: 1,
  borderRadius: 12,
  padding: 12,
  marginBottom: 14,
  gap: 10
}                                                                                                                                                                                                                         react-native/no-inline-styles
  1547:32   warning  Inline style: { flex: 1 }                                                                                                                                                                                                                                                                                                                                                    react-native/no-inline-styles
  1548:34   warning  Inline style: { fontSize: 13, fontWeight: '700', marginBottom: 2 }                                                                                                                                                                                                                                                                                                           react-native/no-inline-styles
  1551:34   warning  Inline style: { fontSize: 11.5, lineHeight: 16 }                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  1559:32   warning  Inline style: {
  flexDirection: 'row',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 4
}                                                                                                                                                                                                                                                       react-native/no-inline-styles
  1560:34   warning  Inline style: { fontSize: 12, fontWeight: '600', letterSpacing: 0.3 }                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  1564:109  warning  Inline style: { flexDirection: 'row', alignItems: 'center', gap: 4 }                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  1566:38   warning  Inline style: { fontSize: 11, fontWeight: '700' }                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  1571:36   warning  Inline style: { fontSize: 11, fontWeight: '600' }                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  1577:34   warning  Inline style: { fontSize: 11.5, fontWeight: '600', marginBottom: 6 }                                                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  1597:34   warning  Inline style: { alignItems: 'center', paddingVertical: 14, marginVertical: 4 }                                                                                                                                                                                                                                                                                               react-native/no-inline-styles
  1598:100  warning  Inline style: { opacity: 0.7, marginBottom: 4 }                                                                                                                                                                                                                                                                                                                              react-native/no-inline-styles
  1599:36   warning  Inline style: { fontSize: 12.5, fontWeight: '600', textAlign: 'center' }                                                                                                                                                                                                                                                                                                     react-native/no-inline-styles
  1606:34   warning  Inline style: { marginTop: 14, marginBottom: 4 }                                                                                                                                                                                                                                                                                                                             react-native/no-inline-styles
  1607:36   warning  Inline style: { fontSize: 12, fontWeight: '600', letterSpacing: 0.3 }                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  1618:52   warning  Inline style: {
  marginVertical: '(displayStreams.length + filteredSources.length) > 0 ? 15 : 20'
}                                                                                                                                                                                                                                                                         react-native/no-inline-styles
  1620:32   warning  Inline style: { width: '100%', marginBottom: 15 }                                                                                                                                                                                                                                                                                                                            react-native/no-inline-styles
  1622:53   warning  Inline style: {
  height: 68,
  borderRadius: 14,
  marginBottom: 10,
  padding: 12,
  borderWidth: 1
}                                                                                                                                                                                                                                                                      react-native/no-inline-styles
  1623:38   warning  Inline style: { width: '60%', height: 14, borderRadius: 4, marginBottom: 8 }                                                                                                                                                                                                                                                                                                 react-native/no-inline-styles
  1624:38   warning  Inline style: { width: '40%', height: 10, borderRadius: 3 }                                                                                                                                                                                                                                                                                                                  react-native/no-inline-styles
  1630:57   warning  Inline style: { marginTop: 10, fontSize: 13, textAlign: 'center', fontWeight: '600' }                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  1643:108  warning  Inline style: { opacity: 0.5 }                                                                                                                                                                                                                                                                                                                                               react-native/no-inline-styles
  1647:49   warning  Inline style: { fontSize: 13, marginTop: 8 }                                                                                                                                                                                                                                                                                                                                 react-native/no-inline-styles
  1649:32   warning  Inline style: { color: '#8EAEC6', fontWeight: '700' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  1651:32   warning  Inline style: { color: '#D4A865', fontWeight: '700' }                                                                                                                                                                                                                                                                                                                        react-native/no-inline-styles
  1653:32   warning  Inline style: { fontWeight: '700' }                                                                                                                                                                                                                                                                                                                                          react-native/no-inline-styles

D:\streamer\adm\src\screens\player\PlayerSubComponents.js
  359:17  warning  Inline style: {
  marginVertical: 4,
  paddingVertical: 8,
  paddingHorizontal: 8,
  borderRadius: 8
}  react-native/no-inline-styles
  389:26  warning  Inline style: { flex: 1 }                                                                               react-native/no-inline-styles
  390:55  warning  Inline style: { marginLeft: 0, fontSize: 13 }                                                           react-native/no-inline-styles
  394:56  warning  Inline style: { fontSize: 11, marginTop: 2 }                                                            react-native/no-inline-styles

D:\streamer\adm\src\screens\player\playerHelpers.js
  268:21  warning  Unnecessary escape character: \.                  no-useless-escape
  268:24  warning  Unnecessary escape character: \-                  no-useless-escape
  763:25  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp
  769:21  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp
  774:27  warning  Found non-literal argument to RegExp Constructor  security/detect-non-literal-regexp

D:\streamer\adm\src\screens\player\usePlayerSubtitles.js
  242:13  warning  Expected 'undefined' and instead saw 'void'  no-void

D:\streamer\adm\src\screens\player\usePlayerTracks.js
  160:8  warning  React Hook useCallback has a missing dependency: 'subtitles'. Either include it or remove the dependency array  react-hooks/exhaustive-deps
  168:8  warning  React Hook useCallback has a missing dependency: 'subtitles'. Either include it or remove the dependency array  react-hooks/exhaustive-deps

D:\streamer\adm\src\styles\theme.js
  153:11  warning  Unexpected use of '&'   no-bitwise
  153:12  warning  Unexpected use of '>>'  no-bitwise
  153:28  warning  Unexpected use of '&'   no-bitwise
  153:29  warning  Unexpected use of '>>'  no-bitwise
  153:44  warning  Unexpected use of '&'   no-bitwise

D:\streamer\adm\src\utils\ExtensionManager.js
   225:36  warning  Value of '_' may be overwritten in IE 8 and earlier               no-catch-shadow
   225:43  warning  '_' is already declared in the upper scope on line 223 column 39  no-shadow
   727:9   warning  Unexpected console statement                                      no-console
  1103:13  warning  Expected 'undefined' and instead saw 'void'                       no-void
  1107:13  warning  Expected 'undefined' and instead saw 'void'                       no-void
  1154:7   warning  Unexpected console statement                                      no-console
  1564:11  warning  Unexpected console statement                                      no-console
  1859:35  warning  Found non-literal argument to RegExp Constructor                  security/detect-non-literal-regexp
  1928:5   warning  Unexpected console statement                                      no-console
  2065:7   warning  Unexpected console statement                                      no-console
  2177:29  warning  Found non-literal argument to RegExp Constructor                  security/detect-non-literal-regexp
  2207:25  warning  Found non-literal argument to RegExp Constructor                  security/detect-non-literal-regexp

D:\streamer\adm\src\utils\ProviderManager.js
  75:5  warning  Unexpected console statement  no-console

D:\streamer\adm\src\utils\UpdateProviders.js
  110:13  warning  Unexpected console statement  no-console

D:\streamer\adm\src\utils\addons.js
   194:13   warning  Unexpected console statement                     no-console
   432:26   warning  Unexpected console statement                     no-console
  1180:129  warning  Unnecessary escape character: \.                 no-useless-escape
  1231:24   warning  ["Torrentio"] is better written in dot notation  dot-notation
  1233:24   warning  ["VidSrc"] is better written in dot notation     dot-notation
  1243:28   warning  ["Torrentio"] is better written in dot notation  dot-notation
  1245:28   warning  ["VidSrc"] is better written in dot notation     dot-notation

D:\streamer\adm\src\utils\continueWatching.js
  370:9   warning  It's not necessary to initialize 'sanitizedMeta' to undefined  no-undef-init
  641:17  warning  ["movie"] is better written in dot notation                    dot-notation
  673:26  warning  ["movie"] is better written in dot notation                    dot-notation

D:\streamer\adm\src\utils\formatters.js
  76:31  warning  Unnecessary escape character: \/  no-useless-escape

D:\streamer\adm\src\utils\i18n.js
  128:7  warning  Expected 'undefined' and instead saw 'void'  no-void

D:\streamer\adm\src\utils\logger.js
  15:5   warning  Value of '_' may be overwritten in IE 8 and earlier              no-catch-shadow
  15:12  warning  '_' is already declared in the upper scope on line 12 column 10  no-shadow
  34:8   warning  Unexpected console statement                                     no-console

D:\streamer\adm\src\utils\playbackQuality.js
  163:29  warning  Found non-literal argument to RegExp Constructor      security/detect-non-literal-regexp
  206:9   warning  It's not necessary to initialize 'best' to undefined  no-undef-init

D:\streamer\adm\src\utils\profiles.js
  216:7  warning  Expected 'undefined' and instead saw 'void'  no-void

D:\streamer\adm\src\utils\urlValidator.js
  113:33  warning  Script URL is a form of eval  no-script-url

D:\streamer\adm\src\utils\wafResolver.js
   35:5  warning  Unexpected console statement  no-console
   52:3  warning  Unexpected console statement  no-console
   75:5  warning  Unexpected console statement  no-console
   81:5  warning  Unexpected console statement  no-console
   93:5  warning  Unexpected console statement  no-console
  119:9  warning  Unexpected console statement  no-console
  140:7  warning  Unexpected console statement  no-console

D:\streamer\adm\start-gateway.js
  21:19  warning  Unexpected console statement  no-console
  23:15  warning  Unexpected console statement  no-console

D:\streamer\adm\torrent-streamer.js
  424:7   warning  Found unlink from package "fs" with non literal argument at index 0  security/detect-non-literal-fs-filename
  425:19  warning  Unexpected console statement                                         no-console
  431:7   warning  Found rmdir from package "fs" with non literal argument at index 0   security/detect-non-literal-fs-filename
  432:19  warning  Unexpected console statement                                         no-console
  470:7   warning  Value of '_' may be overwritten in IE 8 and earlier                  no-catch-shadow
  470:14  warning  '_' is already declared in the upper scope on line 467 column 12     no-shadow
  518:7   warning  Unexpected console statement                                         no-console
  775:7   warning  Unexpected console statement                                         no-console
  783:7   warning  Unexpected console statement                                         no-console
  784:7   warning  Unexpected console statement                                         no-console

D:\streamer\adm\torrentio_addon\server.js
  255:5  warning  Unexpected console statement  no-console
  256:5  warning  Unexpected console statement  no-console

✖ 824 problems (0 errors, 824 warnings)
  0 errors and 26 warnings potentially fixable with the `--fix` option.
```

### 4.3 `npm run type-check`

**EXIT_CODE=0**

```text

> adm@1.3.13 type-check
> tsc --noEmit
```

### 4.4 `npm test`

**EXIT_CODE=0**

```text

> adm@1.3.13 test
> jest --forceExit

PASS __tests__/unit/playerSeekStallLoopFix.test.js
  ● Console

    console.warn
      WebTorrent: uTP not supported

    [0m [90m 1 |[39m [36mconst[39m http [33m=[39m require([32m'http'[39m)[33m;[39m
    [31m[1m>[22m[39m[90m 2 |[39m [36mconst[39m [33mWebTorrent[39m [33m=[39m require([32m'webtorrent'[39m)[33m;[39m
     [90m   |[39m                    [31m[1m^[22m[39m
     [90m 3 |[39m [36mconst[39m fs [33m=[39m require([32m'fs'[39m)[33m;[39m
     [90m 4 |[39m [36mconst[39m path [33m=[39m require([32m'path'[39m)[33m;[39m
     [90m 5 |[39m [36mconst[39m pump [33m=[39m require([32m'pump'[39m)[33m;[39m[0m

      at nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:5:13
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:8:3)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/conn-pool.js:6:13)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/index.js:20:18)
      at Object.require (nodejs-assets/nodejs-project/torrent-gateway.js:2:20)
      at Object.<anonymous> (__tests__/unit/playerSeekStallLoopFix.test.js:15:66)

PASS __tests__/unit/streamingEnginePhase3Fixes.test.js
  ● Console

    console.warn
      WebTorrent: uTP not supported

    [0m [90m 1 |[39m [36mconst[39m http [33m=[39m require([32m'http'[39m)[33m;[39m
    [31m[1m>[22m[39m[90m 2 |[39m [36mconst[39m [33mWebTorrent[39m [33m=[39m require([32m'webtorrent'[39m)[33m;[39m
     [90m   |[39m                    [31m[1m^[22m[39m
     [90m 3 |[39m [36mconst[39m fs [33m=[39m require([32m'fs'[39m)[33m;[39m
     [90m 4 |[39m [36mconst[39m path [33m=[39m require([32m'path'[39m)[33m;[39m
     [90m 5 |[39m [36mconst[39m pump [33m=[39m require([32m'pump'[39m)[33m;[39m[0m

      at nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:5:13
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:8:3)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/conn-pool.js:6:13)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/index.js:20:18)
      at Object.require (nodejs-assets/nodejs-project/torrent-gateway.js:2:20)
      at Object.require (__tests__/unit/streamingEnginePhase3Fixes.test.js:87:16)

PASS __tests__/unit/movieBannerTapAndDetailsMount.test.js (5.04 s)
  ● Console

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 260 |[39m             setWatchedEpisodes(parsed [33m&&[39m [36mtypeof[39m parsed [33m===[39m [32m'object'[39m [33m&&[39m [33m![39m[33mArray[39m[33m.[39misArray(parsed) [33m?[39m parsed [33m:[39m {})[33m;[39m
     [90m 261 |[39m           } [36melse[39m {
    [31m[1m>[22m[39m[90m 262 |[39m             setWatchedEpisodes({})[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 263 |[39m           }
     [90m 264 |[39m         } [36mcatch[39m (e) {
     [90m 265 |[39m           console[33m.[39merror([32m'Failed to load watched state on focus:'[39m[33m,[39m e)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setWatchedEpisodes (src/screens/MovieDetailsScreen.js:262:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 373 |[39m       [36mif[39m (fullMeta) {
     [90m 374 |[39m         [33mLayoutAnimation[39m[33m.[39mconfigureNext([33mLayoutAnimation[39m[33m.[39m[33mPresets[39m[33m.[39measeInEaseOut)[33m;[39m
    [31m[1m>[22m[39m[90m 375 |[39m         setMeta(fullMeta)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 376 |[39m       }
     [90m 377 |[39m     } [36mcatch[39m (err) {
     [90m 378 |[39m       console[33m.[39merror([32m'Failed to load full meta:'[39m[33m,[39m err)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setMeta (src/screens/MovieDetailsScreen.js:375:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 538 |[39m       console[33m.[39mwarn([32m'loadProviderSources error'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m
     [90m 539 |[39m     } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 540 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 541 |[39m     }
     [90m 542 |[39m   }[33m;[39m
     [90m 543 |[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/MovieDetailsScreen.js:540:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to TopActorsSection inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 241 |[39m       [36mif[39m ([33m![39misTmdbKeyHydrated()) [36mawait[39m hydrateTmdbApiKey()[33m;[39m
     [90m 242 |[39m       [36mif[39m (cancelled [33m||[39m [33m![39misTmdbConfigured()) {
    [31m[1m>[22m[39m[90m 243 |[39m         setActors([])[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 244 |[39m         setLoading([36mfalse[39m)[33m;[39m
     [90m 245 |[39m         [36mreturn[39m[33m;[39m
     [90m 246 |[39m       }[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setActors (src/components/TopActorsSection.js:243:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to TopActorsSection inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 242 |[39m       [36mif[39m (cancelled [33m||[39m [33m![39misTmdbConfigured()) {
     [90m 243 |[39m         setActors([])[33m;[39m
    [31m[1m>[22m[39m[90m 244 |[39m         setLoading([36mfalse[39m)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 245 |[39m         [36mreturn[39m[33m;[39m
     [90m 246 |[39m       }
     [90m 247 |[39m       setLoading([36mtrue[39m)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoading (src/components/TopActorsSection.js:244:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 260 |[39m             setWatchedEpisodes(parsed [33m&&[39m [36mtypeof[39m parsed [33m===[39m [32m'object'[39m [33m&&[39m [33m![39m[33mArray[39m[33m.[39misArray(parsed) [33m?[39m parsed [33m:[39m {})[33m;[39m
     [90m 261 |[39m           } [36melse[39m {
    [31m[1m>[22m[39m[90m 262 |[39m             setWatchedEpisodes({})[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 263 |[39m           }
     [90m 264 |[39m         } [36mcatch[39m (e) {
     [90m 265 |[39m           console[33m.[39merror([32m'Failed to load watched state on focus:'[39m[33m,[39m e)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setWatchedEpisodes (src/screens/MovieDetailsScreen.js:262:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 373 |[39m       [36mif[39m (fullMeta) {
     [90m 374 |[39m         [33mLayoutAnimation[39m[33m.[39mconfigureNext([33mLayoutAnimation[39m[33m.[39m[33mPresets[39m[33m.[39measeInEaseOut)[33m;[39m
    [31m[1m>[22m[39m[90m 375 |[39m         setMeta(fullMeta)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 376 |[39m       }
     [90m 377 |[39m     } [36mcatch[39m (err) {
     [90m 378 |[39m       console[33m.[39merror([32m'Failed to load full meta:'[39m[33m,[39m err)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setMeta (src/screens/MovieDetailsScreen.js:375:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 538 |[39m       console[33m.[39mwarn([32m'loadProviderSources error'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m
     [90m 539 |[39m     } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 540 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 541 |[39m     }
     [90m 542 |[39m   }[33m;[39m
     [90m 543 |[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/MovieDetailsScreen.js:540:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 260 |[39m             setWatchedEpisodes(parsed [33m&&[39m [36mtypeof[39m parsed [33m===[39m [32m'object'[39m [33m&&[39m [33m![39m[33mArray[39m[33m.[39misArray(parsed) [33m?[39m parsed [33m:[39m {})[33m;[39m
     [90m 261 |[39m           } [36melse[39m {
    [31m[1m>[22m[39m[90m 262 |[39m             setWatchedEpisodes({})[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 263 |[39m           }
     [90m 264 |[39m         } [36mcatch[39m (e) {
     [90m 265 |[39m           console[33m.[39merror([32m'Failed to load watched state on focus:'[39m[33m,[39m e)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setWatchedEpisodes (src/screens/MovieDetailsScreen.js:262:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 373 |[39m       [36mif[39m (fullMeta) {
     [90m 374 |[39m         [33mLayoutAnimation[39m[33m.[39mconfigureNext([33mLayoutAnimation[39m[33m.[39m[33mPresets[39m[33m.[39measeInEaseOut)[33m;[39m
    [31m[1m>[22m[39m[90m 375 |[39m         setMeta(fullMeta)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 376 |[39m       }
     [90m 377 |[39m     } [36mcatch[39m (err) {
     [90m 378 |[39m       console[33m.[39merror([32m'Failed to load full meta:'[39m[33m,[39m err)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setMeta (src/screens/MovieDetailsScreen.js:375:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 538 |[39m       console[33m.[39mwarn([32m'loadProviderSources error'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m
     [90m 539 |[39m     } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 540 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 541 |[39m     }
     [90m 542 |[39m   }[33m;[39m
     [90m 543 |[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/MovieDetailsScreen.js:540:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 260 |[39m             setWatchedEpisodes(parsed [33m&&[39m [36mtypeof[39m parsed [33m===[39m [32m'object'[39m [33m&&[39m [33m![39m[33mArray[39m[33m.[39misArray(parsed) [33m?[39m parsed [33m:[39m {})[33m;[39m
     [90m 261 |[39m           } [36melse[39m {
    [31m[1m>[22m[39m[90m 262 |[39m             setWatchedEpisodes({})[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 263 |[39m           }
     [90m 264 |[39m         } [36mcatch[39m (e) {
     [90m 265 |[39m           console[33m.[39merror([32m'Failed to load watched state on focus:'[39m[33m,[39m e)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setWatchedEpisodes (src/screens/MovieDetailsScreen.js:262:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 373 |[39m       [36mif[39m (fullMeta) {
     [90m 374 |[39m         [33mLayoutAnimation[39m[33m.[39mconfigureNext([33mLayoutAnimation[39m[33m.[39m[33mPresets[39m[33m.[39measeInEaseOut)[33m;[39m
    [31m[1m>[22m[39m[90m 375 |[39m         setMeta(fullMeta)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 376 |[39m       }
     [90m 377 |[39m     } [36mcatch[39m (err) {
     [90m 378 |[39m       console[33m.[39merror([32m'Failed to load full meta:'[39m[33m,[39m err)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setMeta (src/screens/MovieDetailsScreen.js:375:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 538 |[39m       console[33m.[39mwarn([32m'loadProviderSources error'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m
     [90m 539 |[39m     } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 540 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 541 |[39m     }
     [90m 542 |[39m   }[33m;[39m
     [90m 543 |[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/MovieDetailsScreen.js:540:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 260 |[39m             setWatchedEpisodes(parsed [33m&&[39m [36mtypeof[39m parsed [33m===[39m [32m'object'[39m [33m&&[39m [33m![39m[33mArray[39m[33m.[39misArray(parsed) [33m?[39m parsed [33m:[39m {})[33m;[39m
     [90m 261 |[39m           } [36melse[39m {
    [31m[1m>[22m[39m[90m 262 |[39m             setWatchedEpisodes({})[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 263 |[39m           }
     [90m 264 |[39m         } [36mcatch[39m (e) {
     [90m 265 |[39m           console[33m.[39merror([32m'Failed to load watched state on focus:'[39m[33m,[39m e)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setWatchedEpisodes (src/screens/MovieDetailsScreen.js:262:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 373 |[39m       [36mif[39m (fullMeta) {
     [90m 374 |[39m         [33mLayoutAnimation[39m[33m.[39mconfigureNext([33mLayoutAnimation[39m[33m.[39m[33mPresets[39m[33m.[39measeInEaseOut)[33m;[39m
    [31m[1m>[22m[39m[90m 375 |[39m         setMeta(fullMeta)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 376 |[39m       }
     [90m 377 |[39m     } [36mcatch[39m (err) {
     [90m 378 |[39m       console[33m.[39merror([32m'Failed to load full meta:'[39m[33m,[39m err)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setMeta (src/screens/MovieDetailsScreen.js:375:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to MovieDetailsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 538 |[39m       console[33m.[39mwarn([32m'loadProviderSources error'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m
     [90m 539 |[39m     } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 540 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 541 |[39m     }
     [90m 542 |[39m   }[33m;[39m
     [90m 543 |[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/MovieDetailsScreen.js:540:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      loadFullMeta called without item ID

    [0m [90m 366 |[39m     [36mconst[39m fetchType [33m=[39m t [33m||[39m mediaType [33m||[39m [32m'movie'[39m[33m;[39m
     [90m 367 |[39m     [36mif[39m ([33m![39mitem[33m?[39m[33m.[39mid) {
    [31m[1m>[22m[39m[90m 368 |[39m       console[33m.[39mwarn([32m'loadFullMeta called without item ID'[39m)[33m;[39m
     [90m     |[39m               [31m[1m^[22m[39m
     [90m 369 |[39m       [36mreturn[39m[33m;[39m
     [90m 370 |[39m     }
     [90m 371 |[39m     [36mtry[39m {[0m

      at warn (src/screens/MovieDetailsScreen.js:368:15)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at apply (src/screens/MovieDetailsScreen.js:365:21)
      at loadFullMeta (src/screens/MovieDetailsScreen.js:362:10)
      at Object.react_stack_bottom_frame (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:15755:20)
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at commitHookEffectListMount (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:9530:29)
      at commitHookPassiveMountEffects (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:9617:11)
      at commitPassiveMountOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:11205:13)
      at recursivelyTraversePassiveMountEffects (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:11160:11)
      at commitPassiveMountOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:11240:11)
      at flushPendingEffects (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14086:11)
      at performWorkOnRootViaSchedulerTask (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2896:11)
      at flushActQueue (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:566:34)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:859:10)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at renderWithAct (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/render-act.ts:12:11)
      at renderInternal (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/render.tsx:81:33)
      at renderInternal (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/render.tsx:44:10)
      at __tests__/unit/movieBannerTapAndDetailsMount.test.js:154:13
      at Object.<anonymous> (node_modules/.pnpm/expect@29.7.0/node_modules/expect/build/toThrowMatchers.js:74:11)
      at Object.throwingMatcher [as toThrow] (node_modules/.pnpm/expect@29.7.0/node_modules/expect/build/index.js:320:21)
      at Object.toThrow (__tests__/unit/movieBannerTapAndDetailsMount.test.js:155:12)

PASS __tests__/unit/wifiLoopbackAndTimeoutResilience.test.js (5.395 s)
  ● Console

    console.warn
      [ProviderManager] Sandbox unavailable (Provider sandbox is unavailable), executing in-process fallback for drive

    [0m [90m 236 |[39m           [36mthrow[39m blocked[33m;[39m
     [90m 237 |[39m         }
    [31m[1m>[22m[39m[90m 238 |[39m         console[33m.[39mwarn([32m`[ProviderManager] Sandbox unavailable (${msg}), executing in-process fallback for ${providerValue}`[39m)[33m;[39m
     [90m     |[39m                 [31m[1m^[22m[39m
     [90m 239 |[39m         [36mreturn[39m [36mawait[39m [36mthis[39m[33m.[39mexecuteModuleInProcess(
     [90m 240 |[39m           moduleCode[33m,[39m
     [90m 241 |[39m           providerValue[33m,[39m[0m

      at ProviderManager.warn (src/utils/ProviderManager.js:238:17)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

    console.log
      [Provider] search posts function offline/blocked: World4u search posts failed: HTTP 404

      at log (src/utils/ProviderManager.js:75:13)
          at Generator.throw (<anonymous>)

    console.log
      [Provider] search posts function offline/blocked: AnimeTsu search posts failed: Unable to resolve host "animetsu.net"

      at log (src/utils/ProviderManager.js:75:13)
          at Generator.throw (<anonymous>)

PASS __tests__/unit/playerPhase2Fixes.test.js (5.396 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '2:1',
        isAutoNext: true,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '2:1',
        isAutoNext: true,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '2:1',
        prevInfoHash: null,
        prevFileIdx: null,
        nextInfoHash: null,
        nextFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '2:1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s2e1-addon.mp4'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen] loadProgress: new episode 2:1 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

PASS __tests__/unit/episodeSwitchingLifecycle.test.js (6.802 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0'
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '1:2',
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0',
        nextInfoHash: '2222222222222222222222222222222222222222',
        nextFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=1'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen] loadProgress: new episode 1:2 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=1',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=1'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:3',
        isAutoNext: false,
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0'
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '1:3',
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0',
        nextInfoHash: '2222222222222222222222222222222222222222',
        nextFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:3',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: null,
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen] loadProgress: new episode 1:3 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e3',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: null,
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:s1:e3',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: null,
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/torrentStreamerRangePrioritization.test.js
PASS __tests__/unit/playerMidPlayBufferingVegaParity.test.js (7.11 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 128s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error

    [0m [90m 4340 |[39m                 [36mreturn[39m[33m;[39m
     [90m 4341 |[39m             }
    [31m[1m>[22m[39m[90m 4342 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error'[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 4343 |[39m             startErrorDebounce([35m500[39m)[33m;[39m
     [90m 4344 |[39m             [36mreturn[39m[33m;[39m
     [90m 4345 |[39m         }[0m

      at warn (src/screens/PlayerScreen.js:4342:21)
      at handleResumeStall (src/screens/PlayerScreen.js:4453:21)
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error

    [0m [90m 4340 |[39m                 [36mreturn[39m[33m;[39m
     [90m 4341 |[39m             }
    [31m[1m>[22m[39m[90m 4342 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error'[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 4343 |[39m             startErrorDebounce([35m500[39m)[33m;[39m
     [90m 4344 |[39m             [36mreturn[39m[33m;[39m
     [90m 4345 |[39m         }[0m

      at warn (src/screens/PlayerScreen.js:4342:21)
      at handleResumeStall (src/screens/PlayerScreen.js:4453:21)
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error

    [0m [90m 4340 |[39m                 [36mreturn[39m[33m;[39m
     [90m 4341 |[39m             }
    [31m[1m>[22m[39m[90m 4342 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error'[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 4343 |[39m             startErrorDebounce([35m500[39m)[33m;[39m
     [90m 4344 |[39m             [36mreturn[39m[33m;[39m
     [90m 4345 |[39m         }[0m

      at warn (src/screens/PlayerScreen.js:4342:21)
      at handleResumeStall (src/screens/PlayerScreen.js:4453:21)
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error

    [0m [90m 4340 |[39m                 [36mreturn[39m[33m;[39m
     [90m 4341 |[39m             }
    [31m[1m>[22m[39m[90m 4342 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error'[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 4343 |[39m             startErrorDebounce([35m500[39m)[33m;[39m
     [90m 4344 |[39m             [36mreturn[39m[33m;[39m
     [90m 4345 |[39m         }[0m

      at warn (src/screens/PlayerScreen.js:4342:21)
      at handleResumeStall (src/screens/PlayerScreen.js:4453:21)
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:372:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerMidPlayBufferingVegaParity.test.js:370:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/uiScreensFixes.test.js (7.503 s)
PASS __tests__/unit/providerSecurityAndServicesFixes.test.js
  ● Console

    console.warn
      [ProviderManager] Sandbox unavailable (Provider sandbox failed to start), executing in-process fallback for drive

    [0m [90m 236 |[39m           [36mthrow[39m blocked[33m;[39m
     [90m 237 |[39m         }
    [31m[1m>[22m[39m[90m 238 |[39m         console[33m.[39mwarn([32m`[ProviderManager] Sandbox unavailable (${msg}), executing in-process fallback for ${providerValue}`[39m)[33m;[39m
     [90m     |[39m                 [31m[1m^[22m[39m
     [90m 239 |[39m         [36mreturn[39m [36mawait[39m [36mthis[39m[33m.[39mexecuteModuleInProcess(
     [90m 240 |[39m           moduleCode[33m,[39m
     [90m 241 |[39m           providerValue[33m,[39m[0m

      at ProviderManager.warn (src/utils/ProviderManager.js:238:17)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

    console.warn
      [ProviderManager] Sandbox unavailable (Provider sandbox failed to start), executing in-process fallback for drive

    [0m [90m 236 |[39m           [36mthrow[39m blocked[33m;[39m
     [90m 237 |[39m         }
    [31m[1m>[22m[39m[90m 238 |[39m         console[33m.[39mwarn([32m`[ProviderManager] Sandbox unavailable (${msg}), executing in-process fallback for ${providerValue}`[39m)[33m;[39m
     [90m     |[39m                 [31m[1m^[22m[39m
     [90m 239 |[39m         [36mreturn[39m [36mawait[39m [36mthis[39m[33m.[39mexecuteModuleInProcess(
     [90m 240 |[39m           moduleCode[33m,[39m
     [90m 241 |[39m           providerValue[33m,[39m[0m

      at ProviderManager.warn (src/utils/ProviderManager.js:238:17)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

    console.warn
      [AppUpdateService] Update server sent no verifiable MD5 checksum; relying on size + Android signature check

    [0m [90m 284 |[39m     }
     [90m 285 |[39m     [36mif[39m ([33m![39mexpectedMd5) {
    [31m[1m>[22m[39m[90m 286 |[39m         console[33m.[39mwarn([32m'[AppUpdateService] Update server sent no verifiable MD5 checksum; relying on size + Android signature check'[39m)[33m;[39m
     [90m     |[39m                 [31m[1m^[22m[39m
     [90m 287 |[39m     }
     [90m 288 |[39m     [36mreturn[39m [36mtrue[39m[33m;[39m
     [90m 289 |[39m }[33m;[39m[0m

      at warn (src/utils/AppUpdateService.js:286:17)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [fetchAddonManifest] HTTP 500 for https://addon.example/manifest.json

    [0m [90m 252 |[39m                 }
     [90m 253 |[39m                 [36mif[39m ([33m![39mresponse[33m.[39mok) {
    [31m[1m>[22m[39m[90m 254 |[39m                     console[33m.[39mwarn([32m`[fetchAddonManifest] HTTP ${response.status} for ${sanitizeUrlForLogging(manifestUrl)}`[39m)[33m;[39m
     [90m     |[39m                             [31m[1m^[22m[39m
     [90m 255 |[39m                     [36mreturn[39m [36mnull[39m[33m;[39m
     [90m 256 |[39m                 }
     [90m 257 |[39m                 [36mconst[39m data [33m=[39m [36mawait[39m response[33m.[39mjson()[33m;[39m[0m

      at warn (src/utils/addons.js:254:29)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal crash test { fatal: true }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/SettingsScreen.test.js
  ● Console

    console.error
      An update to SettingsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 211 |[39m   }))[33m;[39m
     [90m 212 |[39m   useEffect(() [33m=>[39m {
    [31m[1m>[22m[39m[90m 213 |[39m     [36mconst[39m listener [33m=[39m (next) [33m=>[39m setSnap(next)[33m;[39m
     [90m     |[39m                                [31m[1m^[22m[39m
     [90m 214 |[39m     listeners[33m.[39madd(listener)[33m;[39m
     [90m 215 |[39m     [36mif[39m ([33m![39mstate[33m.[39mhydrated) {
     [90m 216 |[39m       [36mvoid[39m hydrateProfiles()[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setSnap (src/utils/profiles.js:213:32)
      at fn (src/utils/profiles.js:42:11)
          at Set.forEach (<anonymous>)
      at forEach (src/utils/profiles.js:41:13)
      at notify (src/utils/profiles.js:115:3)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to SettingsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 451 |[39m           [36mif[39m ([33m![39mactive) [36mreturn[39m[33m;[39m
     [90m 452 |[39m           [36mconst[39m next [33m=[39m key [33m||[39m [32m''[39m[33m;[39m
    [31m[1m>[22m[39m[90m 453 |[39m           setSavedTmdbKey(next)[33m;[39m
     [90m     |[39m           [31m[1m^[22m[39m
     [90m 454 |[39m           setTmdbKeyInput(next)[33m;[39m
     [90m 455 |[39m         })
     [90m 456 |[39m         [33m.[39m[36mcatch[39m(() [33m=>[39m {})[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setSavedTmdbKey (src/screens/SettingsScreen.js:453:11)

    console.error
      An update to SettingsScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 452 |[39m           [36mconst[39m next [33m=[39m key [33m||[39m [32m''[39m[33m;[39m
     [90m 453 |[39m           setSavedTmdbKey(next)[33m;[39m
    [31m[1m>[22m[39m[90m 454 |[39m           setTmdbKeyInput(next)[33m;[39m
     [90m     |[39m           [31m[1m^[22m[39m
     [90m 455 |[39m         })
     [90m 456 |[39m         [33m.[39m[36mcatch[39m(() [33m=>[39m {})[33m;[39m
     [90m 457 |[39m       [90m// Defer the cache-size scan + gateway probe slightly after interactions so[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setTmdbKeyInput (src/screens/SettingsScreen.js:454:11)


ReferenceError: You are trying to `import` a file after the Jest environment has been torn down. From __tests__/unit/SettingsScreen.test.js.

    [0m [90m 277 |[39m     [36mtry[39m {
     [90m 278 |[39m       [90m// 1. Check Native Android AppStorage module first for OS-level accuracy[39m
    [31m[1m>[22m[39m[90m 279 |[39m       [36mif[39m ([33mPlatform[39m[33m.[39m[33mOS[39m [33m===[39m [32m'android'[39m [33m&&[39m [33mNativeModules[39m[33m?[39m[33m.[39m[33mAppStorage[39m[33m?[39m[33m.[39mgetTotalStorageSize) {
     [90m     |[39m           [31m[1m^[22m[39m
     [90m 280 |[39m         [36mtry[39m {
     [90m 281 |[39m           [36mconst[39m nativeStorage [33m=[39m [36mawait[39m [33mNativeModules[39m[33m.[39m[33mAppStorage[39m[33m.[39mgetTotalStorageSize()[33m;[39m
     [90m 282 |[39m           [36mif[39m (nativeStorage [33m&&[39m [36mtypeof[39m nativeStorage[33m.[39mtotalBytes [33m===[39m [32m'number'[39m [33m&&[39m nativeStorage[33m.[39mtotalBytes [33m>[39m [35m0[39m) {[0m

      at Object.get Platform [as Platform] (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/index.js:200:12)
      at Platform (src/screens/SettingsScreen.js:279:11)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at apply (src/screens/SettingsScreen.js:275:25)
      at Timeout.computeCacheSize [as _onTimeout] (src/screens/SettingsScreen.js:462:11)
PASS __tests__/unit/moviePlotExpandFix.test.js
PASS __tests__/unit/SeeAllScreen.test.js
PASS __tests__/unit/brandedSplashMotion.test.js
PASS __tests__/unit/subtitleCwAndClipFixes.test.js
  ● Console

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [videoClipService] FFmpegTrimmer primary failed, falling back to VideoTrimmer: Trim timed out - the video source may be too slow or unsupported.

    [0m [90m 219 |[39m         [36mif[39m (info[33m.[39mexists) [36mawait[39m [33mFileSystem[39m[33m.[39mdeleteAsync(destinationUri[33m,[39m { idempotent[33m:[39m [36mtrue[39m })[33m;[39m
     [90m 220 |[39m       } [36mcatch[39m (_) {}
    [31m[1m>[22m[39m[90m 221 |[39m       console[33m.[39mwarn([32m'[videoClipService] FFmpegTrimmer primary failed, falling back to VideoTrimmer:'[39m[33m,[39m ffmpegErr[33m?[39m[33m.[39mmessage [33m||[39m ffmpegErr)[33m;[39m
     [90m     |[39m               [31m[1m^[22m[39m
     [90m 222 |[39m     } [36mfinally[39m {
     [90m 223 |[39m       [36mif[39m (ffmpegTimer) {
     [90m 224 |[39m         clearTimeout(ffmpegTimer)[33m;[39m[0m

      at warn (src/utils/videoClipService.js:221:15)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 239 |[39m     [36mlet[39m progressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 240 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 241 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m([33mNativeModules[39m[33m.[39m[33mVideoTrimmer[39m)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 242 |[39m       progressSub [33m=[39m emitter[33m.[39maddListener([32m'VideoTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 243 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m requestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 244 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m99[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m''[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:241:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 239 |[39m     [36mlet[39m progressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 240 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 241 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m([33mNativeModules[39m[33m.[39m[33mVideoTrimmer[39m)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 242 |[39m       progressSub [33m=[39m emitter[33m.[39maddListener([32m'VideoTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 243 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m requestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 244 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m99[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m''[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:241:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [videoClipService] FFmpegTrimmer primary failed, falling back to VideoTrimmer: FFmpeg failed

    [0m [90m 219 |[39m         [36mif[39m (info[33m.[39mexists) [36mawait[39m [33mFileSystem[39m[33m.[39mdeleteAsync(destinationUri[33m,[39m { idempotent[33m:[39m [36mtrue[39m })[33m;[39m
     [90m 220 |[39m       } [36mcatch[39m (_) {}
    [31m[1m>[22m[39m[90m 221 |[39m       console[33m.[39mwarn([32m'[videoClipService] FFmpegTrimmer primary failed, falling back to VideoTrimmer:'[39m[33m,[39m ffmpegErr[33m?[39m[33m.[39mmessage [33m||[39m ffmpegErr)[33m;[39m
     [90m     |[39m               [31m[1m^[22m[39m
     [90m 222 |[39m     } [36mfinally[39m {
     [90m 223 |[39m       [36mif[39m (ffmpegTimer) {
     [90m 224 |[39m         clearTimeout(ffmpegTimer)[33m;[39m[0m

      at warn (src/utils/videoClipService.js:221:15)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [videoClipService] saveClipToMediaLibrary: permission not granted

    [0m [90m 64 |[39m       }
     [90m 65 |[39m     } [36melse[39m {
    [31m[1m>[22m[39m[90m 66 |[39m       console[33m.[39mwarn([32m'[videoClipService] saveClipToMediaLibrary: permission not granted'[39m)[33m;[39m
     [90m    |[39m               [31m[1m^[22m[39m
     [90m 67 |[39m     }
     [90m 68 |[39m   } [36mcatch[39m (e) {
     [90m 69 |[39m     console[33m.[39mwarn([32m'[videoClipService] saveClipToMediaLibrary warning:'[39m[33m,[39m e[33m?[39m[33m.[39mmessage [33m||[39m e)[33m;[39m[0m

      at warn (src/utils/videoClipService.js:66:15)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/playerScreenMountCrash.test.js
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/episode1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/episode1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/torrentioAddon.test.js
PASS __tests__/unit/StreamListScreenMount.test.js
  ● Console

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 701 |[39m     [36mif[39m (queued[33m.[39mlength [33m===[39m [35m0[39m) [36mreturn[39m[33m;[39m
     [90m 702 |[39m
    [31m[1m>[22m[39m[90m 703 |[39m     setStreams(prev [33m=>[39m {
     [90m     |[39m     [31m[1m^[22m[39m
     [90m 704 |[39m       [36mconst[39m existingSet [33m=[39m [36mnew[39m [33mSet[39m(prev[33m.[39mmap(s [33m=>[39m getStreamDedupKey(s)))[33m;[39m
     [90m 705 |[39m       [36mconst[39m uniqueNew [33m=[39m queued[33m.[39mfilter(s [33m=>[39m {
     [90m 706 |[39m         [36mconst[39m key [33m=[39m getStreamDedupKey(s)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setStreams (src/screens/StreamListScreen.js:703:5)
      at flushQueuedStreams (src/screens/StreamListScreen.js:719:7)
      at queueStreams (src/screens/StreamListScreen.js:832:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 831 |[39m           [36mif[39m ([33mArray[39m[33m.[39misArray(fetched) [33m&&[39m fetched[33m.[39mlength [33m>[39m [35m0[39m) {
     [90m 832 |[39m             queueStreams(fetched[33m,[39m signal)[33m;[39m
    [31m[1m>[22m[39m[90m 833 |[39m             setActiveAddonTab(targetProviderName [33m||[39m targetProvider)[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 834 |[39m             setFailedSourceIds(prev [33m=>[39m {
     [90m 835 |[39m               [36mif[39m ([33m![39mprev[33m.[39mhas(targetProvider)) [36mreturn[39m prev[33m;[39m
     [90m 836 |[39m               [36mconst[39m next [33m=[39m [36mnew[39m [33mSet[39m(prev)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setActiveAddonTab (src/screens/StreamListScreen.js:833:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 832 |[39m             queueStreams(fetched[33m,[39m signal)[33m;[39m
     [90m 833 |[39m             setActiveAddonTab(targetProviderName [33m||[39m targetProvider)[33m;[39m
    [31m[1m>[22m[39m[90m 834 |[39m             setFailedSourceIds(prev [33m=>[39m {
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 835 |[39m               [36mif[39m ([33m![39mprev[33m.[39mhas(targetProvider)) [36mreturn[39m prev[33m;[39m
     [90m 836 |[39m               [36mconst[39m next [33m=[39m [36mnew[39m [33mSet[39m(prev)[33m;[39m
     [90m 837 |[39m               next[33m.[39m[36mdelete[39m(targetProvider)[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setFailedSourceIds (src/screens/StreamListScreen.js:834:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 845 |[39m           setFailedSourceIds(prev [33m=>[39m [36mnew[39m [33mSet[39m(prev)[33m.[39madd(targetProvider))[33m;[39m
     [90m 846 |[39m         } [36mfinally[39m {
    [31m[1m>[22m[39m[90m 847 |[39m           setLoadingSourceIds(prev [33m=>[39m {
     [90m     |[39m           [31m[1m^[22m[39m
     [90m 848 |[39m             [36mconst[39m next [33m=[39m [36mnew[39m [33mSet[39m(prev)[33m;[39m
     [90m 849 |[39m             next[33m.[39m[36mdelete[39m(targetProvider)[33m;[39m
     [90m 850 |[39m             [36mreturn[39m next[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingSourceIds (src/screens/StreamListScreen.js:847:11)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 851 |[39m           })[33m;[39m
     [90m 852 |[39m           [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) {
    [31m[1m>[22m[39m[90m 853 |[39m             setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m             [31m[1m^[22m[39m
     [90m 854 |[39m           }
     [90m 855 |[39m         }
     [90m 856 |[39m       } [36melse[39m [36mif[39m (hasTargetAddn) {[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/StreamListScreen.js:853:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      An update to StreamListScreen inside a test was not wrapped in act(...).
      
      When testing, code that causes React state updates should be wrapped into act(...):
      
      act(() => {
        /* fire events that update state */
      });
      /* assert on the output */
      
      This ensures that you're testing the behavior the user would see in the browser. Learn more at https://react.dev/link/wrap-tests-with-act

    [0m [90m 962 |[39m     } [36mfinally[39m {
     [90m 963 |[39m       [36mif[39m ([33m![39msignal[33m?[39m[33m.[39maborted) {
    [31m[1m>[22m[39m[90m 964 |[39m         setLoadingStreams([36mfalse[39m)[33m;[39m
     [90m     |[39m         [31m[1m^[22m[39m
     [90m 965 |[39m       }
     [90m 966 |[39m     }
     [90m 967 |[39m   }[33m,[39m [addons[33m,[39m queueStreams[33m,[39m meta[33m,[39m streamType[33m,[39m id[33m,[39m season[33m,[39m episode[33m,[39m targetProvider[33m,[39m targetProviderName[33m,[39m targetPostLink[33m,[39m targetPostTitle[33m,[39m targetAltPostLinks[33m,[39m targetSource[33m,[39m initialSources[33m,[39m targetAddon[33m,[39m targetAddonId[33m,[39m targetAddonName[33m,[39m targetSourceCard])[33m;[39m[0m

      at node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14402:19
      at runWithFiberInDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:2315:13)
      at warnIfUpdatesNotWrappedWithActDEV (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:14401:9)
      at scheduleUpdateOnFiber (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:12086:9)
      at dispatchSetStateInternal (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6208:13)
      at dispatchSetState (node_modules/.pnpm/react-test-renderer@19.2.8_react@19.1.0/node_modules/react-test-renderer/cjs/react-test-renderer.development.js:6165:7)
      at setLoadingStreams (src/screens/StreamListScreen.js:964:9)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/errorCapture.test.js
  ● Console

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.error
      Something exploded { code: 42 }

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply (src/utils/errorCapture.js:101:12)
      at Object.error (__tests__/unit/errorCapture.test.js:38:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.warn
      Just a warning

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply [as warn] (src/utils/errorCapture.js:101:12)
      at Object.warn (__tests__/unit/errorCapture.test.js:50:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.error
      Same failure

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply (src/utils/errorCapture.js:101:12)
      at Object.error (__tests__/unit/errorCapture.test.js:62:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.error
      Same failure

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply (src/utils/errorCapture.js:101:12)
      at Object.error (__tests__/unit/errorCapture.test.js:63:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.error
      [ERROR] logger mirrored message

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply (src/utils/errorCapture.js:101:12)
      at Object.error (__tests__/unit/errorCapture.test.js:73:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.warn
      [WARNING] logger mirrored message

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply [as warn] (src/utils/errorCapture.js:101:12)
      at Object.warn (__tests__/unit/errorCapture.test.js:74:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Fatal render failure {
        source: 'global',
        fatal: true,
        stack: 'Error: Fatal render failure\n    at FakeComponent'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      to be cleared

    [0m [90m  99 |[39m [36mconst[39m patchConsoleMethod [33m=[39m (original[33m,[39m logFn) [33m=>[39m [36mfunction[39m patchedConsole([33m...[39margs) {
     [90m 100 |[39m   [90m// Preserve the platform console behaviour exactly.[39m
    [31m[1m>[22m[39m[90m 101 |[39m   original[33m.[39mapply([36mthis[39m[33m,[39m args)[33m;[39m
     [90m     |[39m            [31m[1m^[22m[39m
     [90m 102 |[39m   [36mif[39m (capturing) [36mreturn[39m[33m;[39m
     [90m 103 |[39m   [36mif[39m (shouldSkip(logFn [33m===[39m logError [33m?[39m [32m'error'[39m [33m:[39m [32m'warn'[39m[33m,[39m args)) [36mreturn[39m[33m;[39m
     [90m 104 |[39m   [36mconst[39m errorArg [33m=[39m firstErrorArg(args)[33m;[39m[0m

      at console.apply (src/utils/errorCapture.js:101:12)
      at Object.error (__tests__/unit/errorCapture.test.js:127:13)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at Object.<anonymous> (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12)

    console.log
      [INFO] App started { source: 'lifecycle', dev: true }

      at log (src/utils/logger.js:254:25)

PASS __tests__/unit/themeDesignSystemV9.test.js
PASS __tests__/unit/securityAndBackupFeatures.test.js
  ● Console

    console.warn
      WebTorrent: uTP not supported

    [0m [90m 1 |[39m [36mconst[39m http [33m=[39m require([32m'http'[39m)[33m;[39m
    [31m[1m>[22m[39m[90m 2 |[39m [36mconst[39m [33mWebTorrent[39m [33m=[39m require([32m'webtorrent'[39m)[33m;[39m
     [90m   |[39m                    [31m[1m^[22m[39m
     [90m 3 |[39m [36mconst[39m fs [33m=[39m require([32m'fs'[39m)[33m;[39m
     [90m 4 |[39m [36mconst[39m path [33m=[39m require([32m'path'[39m)[33m;[39m
     [90m 5 |[39m [36mconst[39m pump [33m=[39m require([32m'pump'[39m)[33m;[39m[0m

      at nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:5:13
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:8:3)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/conn-pool.js:6:13)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/index.js:20:18)
      at Object.require (nodejs-assets/nodejs-project/torrent-gateway.js:2:20)
      at Object.require (__tests__/unit/securityAndBackupFeatures.test.js:22:17)

PASS __tests__/unit/ErrorBoundary.test.js
PASS __tests__/unit/animationMaxConditions.test.js
PASS __tests__/unit/playerResetAspectAndSeekFixes.test.js (10.308 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 651.5s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-a',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-a'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://server-b.example.com/movie-720p.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerResetAspectAndSeekFixes.test.js:563:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerResetAspectAndSeekFixes.test.js:562:18)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 1/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b',
        retryKey: 2
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://server-b.example.com/movie-720p.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerResetAspectAndSeekFixes.test.js:563:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerResetAspectAndSeekFixes.test.js:562:18)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 2/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b',
        retryKey: 3
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://server-b.example.com/movie-720p.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerResetAspectAndSeekFixes.test.js:570:26)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerResetAspectAndSeekFixes.test.js:569:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-b'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-a',
        retryKey: 4
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 427s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'http://127.0.0.1:45555/stream-a'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/playerAndSandboxConnectionResilience.test.js
  ● Console

    console.warn
      WebTorrent: uTP not supported

    [0m [90m 1 |[39m [36mconst[39m http [33m=[39m require([32m'http'[39m)[33m;[39m
    [31m[1m>[22m[39m[90m 2 |[39m [36mconst[39m [33mWebTorrent[39m [33m=[39m require([32m'webtorrent'[39m)[33m;[39m
     [90m   |[39m                    [31m[1m^[22m[39m
     [90m 3 |[39m [36mconst[39m fs [33m=[39m require([32m'fs'[39m)[33m;[39m
     [90m 4 |[39m [36mconst[39m path [33m=[39m require([32m'path'[39m)[33m;[39m
     [90m 5 |[39m [36mconst[39m pump [33m=[39m require([32m'pump'[39m)[33m;[39m[0m

      at nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:5:13
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:8:3)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/conn-pool.js:6:13)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/index.js:20:18)
      at Object.require (nodejs-assets/nodejs-project/torrent-gateway.js:2:20)
      at Object.require (__tests__/unit/playerAndSandboxConnectionResilience.test.js:22:5)

PASS __tests__/unit/startupPhase1Fixes.test.js
PASS __tests__/unit/uiPolishSmoke.test.js
PASS __tests__/unit/playerModulesAndUiBugfixes.test.js
PASS __tests__/unit/animatedSheetModalAndTransitions.test.js
PASS __tests__/unit/uiAuditEnhancements.test.js
PASS __tests__/unit/seekDesyncAndNextEpisodeFixes.test.js (10.518 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '1:2',
        prevInfoHash: null,
        prevFileIdx: null,
        nextInfoHash: null,
        nextFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:2',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e2-1080.mp4'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen] loadProgress: new episode 1:2 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e2-1080.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e2-1080.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:3',
        isAutoNext: false,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '1:3',
        prevInfoHash: null,
        prevFileIdx: null,
        nextInfoHash: null,
        nextFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:3',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e3-1080.mp4'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen] loadProgress: new episode 1:3 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0'
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next {
        targetEpisodeKey: '1:2',
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0',
        nextInfoHash: '2222222222222222222222222222222222222222',
        nextFileIdx: '0'
      }

      at log (src/screens/PlayerScreen.js:6560:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen] loadProgress: new episode 1:2 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=0',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: '2222222222222222222222222222222222222222',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: '1111111111111111111111111111111111111111',
        prevFileIdx: '0'
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Stream resolved & ready {
        targetEpisodeKey: '1:2',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=1'
      }

      at log (src/screens/PlayerScreen.js:6648:37)

    console.log
      [PlayerScreen] loadProgress: new episode 1:2 starts from the beginning

      at log (src/screens/PlayerScreen.js:1896:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=1',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e2',
        infoHash: '1111111111111111111111111111111111111111',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=1111111111111111111111111111111111111111&fileIdx=1'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/playerSeekOverlayNextEpFixes.test.js
PASS __tests__/unit/securityAndReliabilityHardening.test.js
  ● Console

    console.warn
      [WARNING] transient warning { step: 1 }

    [0m [90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
    [31m[1m>[22m[39m[90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 253 |[39m       } [36melse[39m {
     [90m 254 |[39m         platformConsole[33m.[39mlog(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 255 |[39m       }[0m

      at warn (src/utils/logger.js:252:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [AppUpdateService] No compatible APK for device ABI "armeabi-v7a"

    [0m [90m 216 |[39m             [36mconst[39m abiFile [33m=[39m resolvedAbi [33m?[39m data[33m.[39mfiles[resolvedAbi] [33m:[39m [36mnull[39m[33m;[39m
     [90m 217 |[39m             [36mif[39m ([33m![39mabiFile) {
    [31m[1m>[22m[39m[90m 218 |[39m                 console[33m.[39mwarn([32m`[AppUpdateService] No compatible APK for device ABI "${abi}"`[39m)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 219 |[39m                 [36mreturn[39m [36mnull[39m[33m;[39m
     [90m 220 |[39m             }
     [90m 221 |[39m             [90m// Prioritize primary direct server URL, fallback to abi-specific fallback_url[39m[0m

      at warn (src/utils/AppUpdateService.js:218:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/discoverContinueWatching.test.js
PASS __tests__/unit/androidTvProviderResilience.test.js
  ● Console

    console.warn
      [ProviderManager] Sandbox unavailable (Provider sandbox failed to start), executing in-process fallback for test-provider

    [0m [90m 236 |[39m           [36mthrow[39m blocked[33m;[39m
     [90m 237 |[39m         }
    [31m[1m>[22m[39m[90m 238 |[39m         console[33m.[39mwarn([32m`[ProviderManager] Sandbox unavailable (${msg}), executing in-process fallback for ${providerValue}`[39m)[33m;[39m
     [90m     |[39m                 [31m[1m^[22m[39m
     [90m 239 |[39m         [36mreturn[39m [36mawait[39m [36mthis[39m[33m.[39mexecuteModuleInProcess(
     [90m 240 |[39m           moduleCode[33m,[39m
     [90m 241 |[39m           providerValue[33m,[39m[0m

      at ProviderManager.warn (src/utils/ProviderManager.js:238:17)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

PASS __tests__/unit/vegaParityPlayerAndProviderFixes.test.js
  ● Console

    console.log
      [wafResolver] Reusing existing cf_clearance cookie for auto-bg-waf.example

      at log (src/utils/wafResolver.js:119:17)

PASS __tests__/unit/discoverAndProviderPhase4Fixes.test.js
  ● Console

    console.log
      [ExtensionManager] Provider module prefetch complete

      at ExtensionManager.log (src/utils/ExtensionManager.js:1154:15)

PASS __tests__/unit/downloadContextFixes.test.js
  ● Console

    console.debug
      [probe] probing https://example.com/preflight-pause.mp4

      at debug (src/context/DownloadContext.js:1067:15)
          at Array.map (<anonymous>)

    console.debug
      [probe] result https://example.com/preflight-pause.mp4 HEAD 200

      at debug (src/context/DownloadContext.js:1090:17)

    console.debug
      [probe] probing https://example.com/preflight-cancel.mp4

      at debug (src/context/DownloadContext.js:1067:15)
          at Array.map (<anonymous>)

    console.debug
      [probe] result https://example.com/preflight-cancel.mp4 HEAD 200

      at debug (src/context/DownloadContext.js:1090:17)

    console.debug
      [probe] probing https://example.com/movie1.mp4

      at debug (src/context/DownloadContext.js:1067:15)
          at Array.map (<anonymous>)

    console.debug
      [probe] result https://example.com/movie1.mp4 HEAD 200

      at debug (src/context/DownloadContext.js:1090:17)

PASS __tests__/unit/nextEpisodePrefetchAndCaching.test.js
  ● Console

    console.log
      [ExtensionManager] Background prefetching streams for 4khdhub S1E2...

      at log (src/utils/ExtensionManager.js:727:17)

PASS __tests__/unit/storageMaintenance.test.js
  ● Console

    console.log
      [INFO] Storage maintenance: removed 2 stale keys (~8 KB freed) {
        source: 'maintenance',
        keys: [ '@adm_installed_providers_v1', '@adm_manifest_cache_vega-org' ]
      }

      at log (src/utils/logger.js:254:25)

    console.log
      [INFO] Storage maintenance: removed 1 stale keys (~0 KB freed) { source: 'maintenance', keys: [ '@adm_installed_providers_v1' ] }

      at log (src/utils/logger.js:254:25)

    console.log
      [INFO] Storage maintenance: removed 2 stale keys (~0 KB freed) {
        source: 'maintenance',
        keys: [ '@cinemeta_popular:series:0', '@cinemeta_search:broken' ]
      }

      at log (src/utils/logger.js:254:25)

PASS __tests__/unit/discoverFiltersAndCwResilience.test.js
PASS __tests__/unit/videoClipService.test.js
  ● Console

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 239 |[39m     [36mlet[39m progressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 240 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 241 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m([33mNativeModules[39m[33m.[39m[33mVideoTrimmer[39m)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 242 |[39m       progressSub [33m=[39m emitter[33m.[39maddListener([32m'VideoTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 243 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m requestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 244 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m99[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m''[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:241:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 239 |[39m     [36mlet[39m progressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 240 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 241 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m([33mNativeModules[39m[33m.[39m[33mVideoTrimmer[39m)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 242 |[39m       progressSub [33m=[39m emitter[33m.[39maddListener([32m'VideoTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 243 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m requestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 244 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m99[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m''[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:241:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `addListener` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:74:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method.

    [0m [90m 148 |[39m     [36mlet[39m ffmpegProgressSub [33m=[39m [36mnull[39m[33m;[39m
     [90m 149 |[39m     [36mtry[39m {
    [31m[1m>[22m[39m[90m 150 |[39m       [36mconst[39m emitter [33m=[39m [36mnew[39m [33mNativeEventEmitter[39m(ffmpegTrimmer)[33m;[39m
     [90m     |[39m                       [31m[1m^[22m[39m
     [90m 151 |[39m       ffmpegProgressSub [33m=[39m emitter[33m.[39maddListener([32m'FFmpegTrimmerProgress'[39m[33m,[39m (evt) [33m=>[39m {
     [90m 152 |[39m         [36mif[39m (evt[33m?[39m[33m.[39mrequestId [33m===[39m ffmpegRequestId [33m&&[39m [36mtypeof[39m evt[33m.[39mpercent [33m===[39m [32m'number'[39m) {
     [90m 153 |[39m           onProgress([33mMath[39m[33m.[39mmax([35m4[39m[33m,[39m [33mMath[39m[33m.[39mmin([35m94[39m[33m,[39m [33mMath[39m[33m.[39mround(evt[33m.[39mpercent)))[33m,[39m evt[33m.[39mphase [33m||[39m [32m'Cutting clip…'[39m)[33m;[39m[0m

      at new warn (node_modules/.pnpm/react-native@0.81.5_@babel+_161b4061e07d5426db0732b3180b19f0/node_modules/react-native/Libraries/EventEmitter/NativeEventEmitter.js:79:17)
      at src/utils/videoClipService.js:150:23
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/newFeaturesAndFixes.test.js
PASS __tests__/unit/torrentStreamerCliEsm.test.js
PASS __tests__/unit/appUpdateServiceAndMoreDeduplication.test.js
PASS __tests__/unit/playerEpisodeSwitchingFix.test.js
PASS __tests__/unit/logger.test.js
  ● Console

    console.error
      [ERROR] Dev test error {
        stack: 'Error: Dev test error\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\__tests__\\unit\\logger.test.js:37:19)\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12)\n' +
          '    at Promise.then.completed (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:298:28)\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at callAsyncCircusFn (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:231:10)\n' +
          '    at _callCircusTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:316:40)\n' +
          '    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n' +
          '    at _runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:252:3)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:126:9)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:121:9)\n' +
          '    at run (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:71:3)\n' +
          '    at runAndTransformResultsToJestFormat (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapterInit.js:122:21)\n' +
          '    at jestAdapter (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapter.js:79:19)\n' +
          '    at runTestInternal (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:367:16)\n' +
          '    at runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:444:34)\n' +
          '    at Object.worker (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\testWorker.js:106:12)',
        extraKey: 'devValue'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Prod test error {
        stack: 'Error: Prod test error\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\__tests__\\unit\\logger.test.js:58:19)\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12)\n' +
          '    at Promise.then.completed (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:298:28)\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at callAsyncCircusFn (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:231:10)\n' +
          '    at _callCircusTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:316:40)\n' +
          '    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n' +
          '    at _runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:252:3)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:126:9)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:121:9)\n' +
          '    at run (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:71:3)\n' +
          '    at runAndTransformResultsToJestFormat (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapterInit.js:122:21)\n' +
          '    at jestAdapter (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapter.js:79:19)\n' +
          '    at runTestInternal (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:367:16)\n' +
          '    at runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:444:34)\n' +
          '    at Object.worker (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\testWorker.js:106:12)',
        env: 'production'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Sentry error test {
        stack: 'Error: Sentry error test\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\__tests__\\unit\\logger.test.js:81:19)\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12)\n' +
          '    at Promise.then.completed (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:298:28)\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at callAsyncCircusFn (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:231:10)\n' +
          '    at _callCircusTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:316:40)\n' +
          '    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n' +
          '    at _runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:252:3)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:126:9)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:121:9)\n' +
          '    at run (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:71:3)\n' +
          '    at runAndTransformResultsToJestFormat (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapterInit.js:122:21)\n' +
          '    at jestAdapter (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapter.js:79:19)\n' +
          '    at runTestInternal (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:367:16)\n' +
          '    at runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:444:34)\n' +
          '    at Object.worker (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\testWorker.js:106:12)',
        scope: 'unit-test'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] Crashlytics error test {
        stack: 'Error: Crashlytics error test\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\__tests__\\unit\\logger.test.js:100:19)\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12)\n' +
          '    at Promise.then.completed (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:298:28)\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at callAsyncCircusFn (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:231:10)\n' +
          '    at _callCircusTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:316:40)\n' +
          '    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n' +
          '    at _runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:252:3)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:126:9)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:121:9)\n' +
          '    at run (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:71:3)\n' +
          '    at runAndTransformResultsToJestFormat (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapterInit.js:122:21)\n' +
          '    at jestAdapter (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapter.js:79:19)\n' +
          '    at runTestInternal (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:367:16)\n' +
          '    at runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:444:34)\n' +
          '    at Object.worker (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\testWorker.js:106:12)',
        feature: 'player'
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.error
      [ERROR] String error message {
        stack: 'Error: String error message\n' +
          '    at D:\\streamer\\adm\\src\\utils\\logger.js:436:53\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12\n' +
          '    at apply (D:\\streamer\\adm\\src\\utils\\logger.js:434:25)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\__tests__\\unit\\logger.test.js:113:22)\n' +
          '    at Generator.next (<anonymous>)\n' +
          '    at asyncGeneratorStep (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:3:17)\n' +
          '    at _next (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:17:9)\n' +
          '    at D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:22:7\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at Object.<anonymous> (D:\\streamer\\adm\\node_modules\\.pnpm\\@babel+runtime@7.29.7\\node_modules\\@babel\\runtime\\helpers\\asyncToGenerator.js:14:12)\n' +
          '    at Promise.then.completed (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:298:28)\n' +
          '    at new Promise (<anonymous>)\n' +
          '    at callAsyncCircusFn (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\utils.js:231:10)\n' +
          '    at _callCircusTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:316:40)\n' +
          '    at processTicksAndRejections (node:internal/process/task_queues:95:5)\n' +
          '    at _runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:252:3)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:126:9)\n' +
          '    at _runTestsForDescribeBlock (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:121:9)\n' +
          '    at run (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\run.js:71:3)\n' +
          '    at runAndTransformResultsToJestFormat (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapterInit.js:122:21)\n' +
          '    at jestAdapter (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-circus@29.7.0_supports-color@8.1.1\\node_modules\\jest-circus\\build\\legacy-code-todo-rewrite\\jestAdapter.js:79:19)\n' +
          '    at runTestInternal (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:367:16)\n' +
          '    at runTest (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\runTest.js:444:34)\n' +
          '    at Object.worker (D:\\streamer\\adm\\node_modules\\.pnpm\\jest-runner@29.7.0_supports-color@8.1.1\\node_modules\\jest-runner\\build\\testWorker.js:106:12)',
        param: 1
      }

    [0m [90m 248 |[39m       [36mconst[39m safeMeta [33m=[39m entry[33m.[39mmetadata[33m;[39m
     [90m 249 |[39m       [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mERROR[39m) {
    [31m[1m>[22m[39m[90m 250 |[39m         platformConsole[33m.[39merror(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m     |[39m                         [31m[1m^[22m[39m
     [90m 251 |[39m       } [36melse[39m [36mif[39m (level [33m===[39m [33mLogLevel[39m[33m.[39m[33mWARNING[39m) {
     [90m 252 |[39m         platformConsole[33m.[39mwarn(consoleMessage[33m,[39m safeMeta)[33m;[39m
     [90m 253 |[39m       } [36melse[39m {[0m

      at error (src/utils/logger.js:250:25)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

PASS __tests__/unit/playerNextEpisodeAndIntro.test.js
PASS __tests__/preservation/appStartup.test.js
PASS __tests__/unit/nativeGatewayStorageFixes.test.js
PASS __tests__/preservation/permissionRequest.test.js
PASS __tests__/unit/onDemandStreams.test.js
PASS __tests__/unit/providerResilienceAndVlcSafety.test.js
PASS __tests__/unit/releaseStatusAndResumeResolution.test.js
PASS __tests__/unit/continueWatching.test.js
PASS __tests__/unit/playerSeekingAndProviderConcurrency.test.js
PASS __tests__/unit/updateProviders.test.js
  ● Console

    console.warn
      [UpdateProviders] Error checking for updates: network down

    [0m [90m 45 |[39m             })[33m;[39m
     [90m 46 |[39m         } [36mcatch[39m (error) {
    [31m[1m>[22m[39m[90m 47 |[39m             console[33m.[39mwarn([32m'[UpdateProviders] Error checking for updates:'[39m[33m,[39m error[33m?[39m[33m.[39mmessage [33m||[39m error)[33m;[39m
     [90m    |[39m                     [31m[1m^[22m[39m
     [90m 48 |[39m             [36mreturn[39m [][33m;[39m
     [90m 49 |[39m         }
     [90m 50 |[39m     }[0m

      at UpdateProvidersService.warn (src/utils/UpdateProviders.js:47:21)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

    console.log
      [UpdateProviders] 1 provider update(s) available: movieBoxWeb@1.4

      at UpdateProvidersService.log (src/utils/UpdateProviders.js:110:21)

    console.warn
      [UpdateProviders] Failed to update B: 404

    [0m [90m 77 |[39m                     updated[33m.[39mpush(provider)[33m;[39m
     [90m 78 |[39m                 } [36mcatch[39m (error) {
    [31m[1m>[22m[39m[90m 79 |[39m                     console[33m.[39mwarn([32m`[UpdateProviders] Failed to update ${provider.display_name || provider.value}:`[39m[33m,[39m error[33m?[39m[33m.[39mmessage [33m||[39m error)[33m;[39m
     [90m    |[39m                             [31m[1m^[22m[39m
     [90m 80 |[39m                     failed[33m.[39mpush(provider)[33m;[39m
     [90m 81 |[39m                 }
     [90m 82 |[39m             }[0m

      at UpdateProvidersService.warn (src/utils/UpdateProviders.js:79:29)
          at Generator.throw (<anonymous>)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _throw (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:20:9)

PASS __tests__/unit/playerEnhancementsV1270.test.js
PASS __tests__/unit/playerPlaybackBugfixes.test.js
PASS __tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
PASS __tests__/preservation/torrentStreaming.test.js
PASS __tests__/unit/addonStreamCapability.test.js
PASS __tests__/preservation/playerControls.test.js
PASS __tests__/unit/providerModuleCache.test.js
  ● Console

    console.warn
      [ExtensionManager] Background module refresh failed for vega, keeping previous code: Request failed with status code 404

    [0m [90m 1585 |[39m     [36mreturn[39m [36mthis[39m[33m.[39mdownloadProviderModules(src[33m,[39m author[33m,[39m providerValue[33m,[39m expectedVersion)
     [90m 1586 |[39m       [33m.[39m[36mcatch[39m((err) [33m=>[39m {
    [31m[1m>[22m[39m[90m 1587 |[39m         console[33m.[39mwarn([32m`[ExtensionManager] Background module refresh failed for ${providerValue}, keeping previous code:`[39m[33m,[39m err[33m?[39m[33m.[39mmessage [33m||[39m err)[33m;[39m
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 1588 |[39m       })
     [90m 1589 |[39m       [33m.[39m[36mfinally[39m(() [33m=>[39m [36mthis[39m[33m.[39m_refreshingModules[33m.[39m[36mdelete[39m(providerValue))[33m;[39m
     [90m 1590 |[39m   }[0m

      at warn (src/utils/ExtensionManager.js:1587:17)

    console.log
      [ExtensionManager] Refreshing provider modules for vega (repo version changed)

      at ExtensionManager.log (src/utils/ExtensionManager.js:1564:19)

PASS __tests__/unit/targetedStreamsAndWorld4uPatch.test.js
PASS __tests__/unit/playerModalLockCwTransitionsFixes.test.js
PASS __tests__/unit/terminalListMatchTest.test.js
PASS __tests__/unit/tabTransitionThemeAndBannerCrashFixes.test.js
PASS __tests__/unit/torrentGatewayFileSelection.test.js
  ● Console

    console.warn
      WebTorrent: uTP not supported

    [0m [90m 1 |[39m [36mconst[39m http [33m=[39m require([32m'http'[39m)[33m;[39m
    [31m[1m>[22m[39m[90m 2 |[39m [36mconst[39m [33mWebTorrent[39m [33m=[39m require([32m'webtorrent'[39m)[33m;[39m
     [90m   |[39m                    [31m[1m^[22m[39m
     [90m 3 |[39m [36mconst[39m fs [33m=[39m require([32m'fs'[39m)[33m;[39m
     [90m 4 |[39m [36mconst[39m path [33m=[39m require([32m'path'[39m)[33m;[39m
     [90m 5 |[39m [36mconst[39m pump [33m=[39m require([32m'pump'[39m)[33m;[39m[0m

      at nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:5:13
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/utp.js:8:3)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/lib/conn-pool.js:6:13)
      at Object.<anonymous> (nodejs-assets/nodejs-project/node_modules/.pnpm/webtorrent@1.9.7_supports-color@7.2.0/node_modules/webtorrent/index.js:20:18)
      at Object.require (nodejs-assets/nodejs-project/torrent-gateway.js:2:20)
      at Object.<anonymous> (__tests__/unit/torrentGatewayFileSelection.test.js:4:66)

PASS __tests__/unit/playerSingleLineAndDiscoverTabSwitch.test.js
PASS __tests__/unit/playerStutterAndPrematureNextEpFixes.test.js
PASS __tests__/unit/playerLoadingAndNextEpisodeRobustness.test.js
PASS __tests__/unit/extensionManagerSandbox.test.js
PASS __tests__/unit/playerClassicRedesign.test.js
PASS __tests__/unit/extensionTitleMatching.test.js
PASS __tests__/preservation/debridServices.test.js
PASS __tests__/unit/playerSleepTimer.test.js
PASS __tests__/preservation/addonIntegration.test.js
PASS __tests__/unit/playerQualityAudioCwFixes.test.js
PASS __tests__/unit/playerSeasonEpisodeDrawer.test.js
PASS __tests__/unit/providerStreamLinkGuard.test.js
PASS __tests__/unit/playbackQuality.test.js
PASS __tests__/unit/gatewayAndConfigRobustness.test.js
PASS __tests__/unit/playerVegaLowerButtonsV1271.test.js
PASS __tests__/unit/playerLoadingIntroCwFixes.test.js
PASS __tests__/unit/themeAndTogglePolish.test.js
PASS __tests__/unit/smoothnessAndTransitions.test.js
PASS __tests__/unit/downloadPublicStorageAndPlayback.test.js
PASS __tests__/unit/playerSeekLoopAndBufferingFixes.test.js
PASS __tests__/unit/formatters.test.js
PASS __tests__/preservation/downloadManagement.test.js
PASS __tests__/unit/playerVolumeBrightnessHud.test.js
PASS __tests__/unit/playerContinueWatchingRefresh.test.js
PASS __tests__/unit/playerLocalFileFastPath.test.js
PASS __tests__/unit/playerClassicSeekEffect.test.js
PASS __tests__/preservation/navigation.test.js
PASS __tests__/unit/cinemetaCache.test.js
PASS __tests__/unit/playerAuditFixes.test.js
PASS __tests__/unit/gatewayReady.test.js
PASS __tests__/unit/playerSeekLivenessDismissal.test.js
PASS __tests__/unit/storageUtils.test.js
PASS __tests__/preservation/videoPlayback.test.js
PASS __tests__/unit/pauseResumeLifecycle.test.js
PASS __tests__/unit/movieOnDemandProviderFlow.test.js
PASS __tests__/unit/streamTileAndVegaResolution.test.js
PASS __tests__/unit/torrentStreamerSecurity.test.js
PASS __tests__/unit/playerAndTrackFixes.test.js (14.233 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:322:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at __tests__/unit/playerAndTrackFixes.test.js:321:18
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at apply (__tests__/unit/playerAndTrackFixes.test.js:319:32)
      at Object.exhaustInitialRetries (__tests__/unit/playerAndTrackFixes.test.js:330:11)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 1/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:322:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at __tests__/unit/playerAndTrackFixes.test.js:321:18
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 2/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        retryKey: 2
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:332:24)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerAndTrackFixes.test.js:331:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Initial stream failed/expired, attempting automatic stream refresh (1/2)

      at Object.log [as onError] (src/screens/PlayerScreen.js:4025:21)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen] Successfully refreshed stream URL: https://cdn.example.com/broken-initial.mp4

      at log (src/screens/PlayerScreen.js:3838:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        retryKey: 3
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:339:24)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerAndTrackFixes.test.js:338:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Initial stream failed/expired, attempting automatic stream refresh (2/2)

      at Object.log [as onError] (src/screens/PlayerScreen.js:4025:21)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen] Successfully refreshed stream URL: https://cdn.example.com/broken-token-2.mp4

      at log (src/screens/PlayerScreen.js:3838:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-initial.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        retryKey: 4
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:322:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at __tests__/unit/playerAndTrackFixes.test.js:321:18
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at apply (__tests__/unit/playerAndTrackFixes.test.js:319:32)
      at Object.exhaustInitialRetries (__tests__/unit/playerAndTrackFixes.test.js:345:11)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 1/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        retryKey: 5
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:322:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at __tests__/unit/playerAndTrackFixes.test.js:321:18
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] Auto-retrying VLC stream connection (attempt 2/2)

      at log (src/screens/PlayerScreen.js:3983:25)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        retryKey: 6
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerAndTrackFixes.test.js:347:24)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerAndTrackFixes.test.js:346:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerAndTrackFixes.test.js:348:12)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerAndTrackFixes.test.js:346:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt7777777:broken-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/broken-token-2.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:torrent-movie',
        infoHash: '0123456789abcdef0123456789abcdef01234567',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=0123456789abcdef0123456789abcdef01234567&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:torrent-movie',
        infoHash: '0123456789abcdef0123456789abcdef01234567',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/api/stream?infoHash=0123456789abcdef0123456789abcdef01234567&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt3333333:short-clip',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/active-clip.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt3333333:short-clip',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/active-clip.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1234567:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie-1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

PASS __tests__/unit/playerBugfixRegression18.test.js (18.115 s)
  ● Console

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 1200s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/720p.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] Loaded saved progress for tt9999999: 150s / 7200s

      at log (src/screens/PlayerScreen.js:1938:33)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 150s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/720p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/1080p.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 1800s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/1080p.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen] Mount: Initial stream URL missing, auto-fetching stream from provider/addons

      at log (src/screens/PlayerScreen.js:3913:21)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen] Successfully refreshed stream URL: https://cdn.example.com/refreshed.mp4

      at log (src/screens/PlayerScreen.js:3838:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt1111111:resume-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/refreshed.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt1111111:resume-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/refreshed.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen] Mount: Initial stream URL missing, auto-fetching stream from provider/addons

      at log (src/screens/PlayerScreen.js:3913:21)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'local_1:offline-movie',
        infoHash: null,
        fileIdx: null,
        url: 'file:///storage/emulated/0/Download/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'local_1:offline-movie',
        infoHash: null,
        fileIdx: null,
        url: 'file:///storage/emulated/0/Download/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerBugfixRegression18.test.js:501:26)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:500:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] onVlcError: Mid-play error detected, scheduling watchdog debounce

      at Object.log [as onError] (src/screens/PlayerScreen.js:3939:21)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerBugfixRegression18.test.js:504:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:503:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen] Successfully refreshed stream URL: https://cdn.example.com/fresh-link.mp4

      at log (src/screens/PlayerScreen.js:3838:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/fresh-link.mp4',
        retryKey: 2
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/fresh-link.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at 60s of 3600s. Auto-recovering stream...

    [0m [90m 7268 |[39m                 [36mreturn[39m[33m;[39m
     [90m 7269 |[39m             }
    [31m[1m>[22m[39m[90m 7270 |[39m             console[33m.[39mwarn([32m`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 7271 |[39m             [36mif[39m (routeId [33m&&[39m ct [33m>[39m [35m2[39m) {
     [90m 7272 |[39m                 saveCurrentProgressRef[33m.[39mcurrent[33m?[39m[33m.[39m(ct[33m,[39m dur)[33m;[39m
     [90m 7273 |[39m             }[0m

      at Object.warn [as onEnd] (src/screens/PlayerScreen.js:7270:21)
      at onEnd (__tests__/unit/playerBugfixRegression18.test.js:533:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:532:18)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at 60s of 3600s. Auto-recovering stream...

    [0m [90m 7268 |[39m                 [36mreturn[39m[33m;[39m
     [90m 7269 |[39m             }
    [31m[1m>[22m[39m[90m 7270 |[39m             console[33m.[39mwarn([32m`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 7271 |[39m             [36mif[39m (routeId [33m&&[39m ct [33m>[39m [35m2[39m) {
     [90m 7272 |[39m                 saveCurrentProgressRef[33m.[39mcurrent[33m?[39m[33m.[39m(ct[33m,[39m dur)[33m;[39m
     [90m 7273 |[39m             }[0m

      at Object.warn [as onEnd] (src/screens/PlayerScreen.js:7270:21)
      at onEnd (__tests__/unit/playerBugfixRegression18.test.js:533:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:532:18)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 2
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at 60s of 3600s. Auto-recovering stream...

    [0m [90m 7268 |[39m                 [36mreturn[39m[33m;[39m
     [90m 7269 |[39m             }
    [31m[1m>[22m[39m[90m 7270 |[39m             console[33m.[39mwarn([32m`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 7271 |[39m             [36mif[39m (routeId [33m&&[39m ct [33m>[39m [35m2[39m) {
     [90m 7272 |[39m                 saveCurrentProgressRef[33m.[39mcurrent[33m?[39m[33m.[39m(ct[33m,[39m dur)[33m;[39m
     [90m 7273 |[39m             }[0m

      at Object.warn [as onEnd] (src/screens/PlayerScreen.js:7270:21)
      at onEnd (__tests__/unit/playerBugfixRegression18.test.js:533:28)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:532:18)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 3
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen] onVlcEnd exceeded 3 premature end retries at 60s of 3600s; escalating to playback error

    [0m [90m 7260 |[39m             lastPrematureEndCtRef[33m.[39mcurrent [33m=[39m ct[33m;[39m
     [90m 7261 |[39m             [36mif[39m (prematureEndCountRef[33m.[39mcurrent [33m>[39m [33mMAX_PREMATURE_END_RETRIES[39m) {
    [31m[1m>[22m[39m[90m 7262 |[39m                 console[33m.[39mwarn([32m`[PlayerScreen] onVlcEnd exceeded ${MAX_PREMATURE_END_RETRIES} premature end retries at ${ct}s of ${dur}s; escalating to playback error`[39m)[33m;[39m
     [90m      |[39m                         [31m[1m^[22m[39m
     [90m 7263 |[39m                 [36mif[39m (prematureEndTimerRef[33m.[39mcurrent) {
     [90m 7264 |[39m                     clearTimeout(prematureEndTimerRef[33m.[39mcurrent)[33m;[39m
     [90m 7265 |[39m                     prematureEndTimerRef[33m.[39mcurrent [33m=[39m [36mnull[39m[33m;[39m[0m

      at Object.warn [as onEnd] (src/screens/PlayerScreen.js:7262:25)
      at onEnd (__tests__/unit/playerBugfixRegression18.test.js:545:26)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:544:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerBugfixRegression18.test.js:548:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:547:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Teardown start {
        fromEpisode: 's1e1',
        toEpisode: '1:2',
        isAutoNext: true,
        prevInfoHash: null,
        prevFileIdx: null
      }

      at log (src/screens/PlayerScreen.js:6245:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/s1e1.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/shared.m3u8',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/shared.m3u8'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/shared.m3u8',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/shared.m3u8'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 600s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.warn
      [PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at 1800s of 3600s. Auto-recovering stream...

    [0m [90m 7268 |[39m                 [36mreturn[39m[33m;[39m
     [90m 7269 |[39m             }
    [31m[1m>[22m[39m[90m 7270 |[39m             console[33m.[39mwarn([32m`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`[39m)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 7271 |[39m             [36mif[39m (routeId [33m&&[39m ct [33m>[39m [35m2[39m) {
     [90m 7272 |[39m                 saveCurrentProgressRef[33m.[39mcurrent[33m?[39m[33m.[39m(ct[33m,[39m dur)[33m;[39m
     [90m 7273 |[39m             }[0m

      at Object.warn [as onEnd] (src/screens/PlayerScreen.js:7270:21)
      at onEnd (__tests__/unit/playerBugfixRegression18.test.js:808:26)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:807:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 1800s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: 'deadbeef',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/stream?infoHash=deadbeef&fileIdx=0',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 600s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: 'deadbeef',
        fileIdx: '0',
        url: 'http://127.0.0.1:3045/stream?infoHash=deadbeef&fileIdx=0'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: 'deadbeef',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/stream?infoHash=deadbeef&fileIdx=1',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: 'deadbeef',
        fileIdx: '1',
        url: 'http://127.0.0.1:3045/stream?infoHash=deadbeef&fileIdx=1'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.warn
      [PlayerScreen][EpisodeSwitch] VLC playback error {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        error: null
      }

    [0m [90m 3926 |[39m         }
     [90m 3927 |[39m         [36mconst[39m errSession [33m=[39m getGatewaySessionFromUrl(safeUrl)[33m;[39m
    [31m[1m>[22m[39m[90m 3928 |[39m         console[33m.[39mwarn([32m'[PlayerScreen][EpisodeSwitch] VLC playback error'[39m[33m,[39m {
     [90m      |[39m                 [31m[1m^[22m[39m
     [90m 3929 |[39m             episodeKey[33m,[39m
     [90m 3930 |[39m             infoHash[33m:[39m errSession[33m?[39m[33m.[39minfoHash [33m||[39m [36mnull[39m[33m,[39m
     [90m 3931 |[39m             fileIdx[33m:[39m errSession[33m?[39m[33m.[39mfileIdx [33m?[39m[33m?[39m [36mnull[39m[33m,[39m[0m

      at Object.warn [as onError] (src/screens/PlayerScreen.js:3928:17)
      at onError (__tests__/unit/playerBugfixRegression18.test.js:966:26)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:965:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen] onVlcError: Mid-play error detected, scheduling watchdog debounce

      at Object.log [as onError] (src/screens/PlayerScreen.js:3939:21)

    console.log
      [PlayerScreen] Resume stall detected (forceRemount=false), recovering playback...

      at log (src/screens/PlayerScreen.js:4248:17)

    console.warn
      [PlayerScreen] Playback error: VLC could not play this stream. Try opening in an external player.

    [0m [90m 1804 |[39m
     [90m 1805 |[39m             [36mif[39m ([33m![39misMountedRef[33m.[39mcurrent) [36mreturn[39m[33m;[39m
    [31m[1m>[22m[39m[90m 1806 |[39m             console[33m.[39mwarn([32m'[PlayerScreen] Playback error:'[39m[33m,[39m errMessage)[33m;[39m
     [90m      |[39m                     [31m[1m^[22m[39m
     [90m 1807 |[39m             setIsGatewayError(actualGatewayOffline)[33m;[39m
     [90m 1808 |[39m             errorMsgRef[33m.[39mcurrent [33m=[39m errMessage[33m;[39m
     [90m 1809 |[39m             setErrorMsg(errMessage)[33m;[39m[0m

      at warn (src/screens/PlayerScreen.js:1806:21)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callTimer (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:744:24)
      at doTickInner (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1312:29)
      at doTick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1393:20)
      at Object.tick (node_modules/.pnpm/@sinonjs+fake-timers@10.3.0/node_modules/@sinonjs/fake-timers/src/fake-timers-src.js:1401:20)
      at FakeTimers.advanceTimersByTime (node_modules/.pnpm/@jest+fake-timers@29.7.0/node_modules/@jest/fake-timers/build/modernFakeTimers.js:94:19)
      at advanceTimersByTime (__tests__/unit/playerBugfixRegression18.test.js:969:14)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:22:7
      at node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:14:12
      at callback (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:31:24)
      at Object.<anonymous>.process.env.NODE_ENV.exports.act (node_modules/.pnpm/react@19.1.0/node_modules/react/cjs/react.development.js:789:22)
      at actImplementation (node_modules/.pnpm/@testing-library+react-nati_c4cd7fcaa22c47740bad37207cb48565/node_modules/@testing-library/react-native/src/act.ts:30:25)
      at Object.<anonymous> (__tests__/unit/playerBugfixRegression18.test.js:968:16)
      at asyncGeneratorStep (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:3:17)
      at _next (node_modules/.pnpm/@babel+runtime@7.29.7/node_modules/@babel/runtime/helpers/asyncToGenerator.js:17:9)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 1
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] Auto-refreshing stream from provider/addon: {
        provider: 'moviesdrive',
        addonId: undefined,
        streamType: 'movie',
        targetS: null,
        targetE: null
      }

      at log (src/screens/PlayerScreen.js:3739:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 2
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen] onVlcLoad: Seeked to saved progress 1800s

      at Object.log [as onLoad] (src/screens/PlayerScreen.js:3129:29)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'file:///storage/emulated/0/Shows/s1e1.mkv',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt5555555:s1:e1',
        infoHash: null,
        fileIdx: null,
        url: 'file:///storage/emulated/0/Shows/s1e1.mkv'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

    console.log
      [PlayerScreen][EpisodeSwitch] Mounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4',
        retryKey: 0
      }

      at log (src/screens/PlayerScreen.js:7392:17)

    console.log
      [PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer {
        episodeKey: 'tt9999999:test-movie',
        infoHash: null,
        fileIdx: null,
        url: 'https://cdn.example.com/movie.mp4'
      }

      at log (src/screens/PlayerScreen.js:7400:21)

A worker process has failed to exit gracefully and has been force exited. This is likely caused by tests leaking due to improper teardown. Try running with --detectOpenHandles to find leaks. Active timers can also cause this, ensure that .unref() was called on them.

Test Suites: 108 passed, 108 total
Tests:       1054 passed, 1054 total
Snapshots:   0 total
Time:        20.334 s
Ran all test suites.
Force exiting Jest: Have you considered using `--detectOpenHandles` to detect async operations that kept running after all tests finished?
```

### 4.5 `Set-Location android; .\gradlew.bat :app:compileDebugKotlin --no-daemon`

**EXIT_CODE=0**

```text
To honour the JVM settings for this build a single-use Daemon process will be forked. For more on this, please refer to https://docs.gradle.org/8.14.3/userguide/gradle_daemon.html#sec:disabling_the_daemon in the Gradle documentation.
Daemon will be stopped at the end of the build 
> Task :gradle-plugin:settings-plugin:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :gradle-plugin:shared:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :gradle-plugin:settings-plugin:pluginDescriptors UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:pluginDescriptors UP-TO-DATE
> Task :gradle-plugin:settings-plugin:processResources UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:processResources UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:compileKotlin UP-TO-DATE
> Task :gradle-plugin:shared:compileKotlin UP-TO-DATE
> Task :gradle-plugin:shared:compileJava NO-SOURCE
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:compileJava NO-SOURCE
> Task :gradle-plugin:shared:processResources NO-SOURCE
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:processResources NO-SOURCE
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:classes UP-TO-DATE
> Task :gradle-plugin:shared:classes UP-TO-DATE
> Task :gradle-plugin:shared:jar UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin-shared:jar UP-TO-DATE
> Task :gradle-plugin:settings-plugin:compileKotlin UP-TO-DATE
> Task :gradle-plugin:settings-plugin:compileJava NO-SOURCE
> Task :gradle-plugin:settings-plugin:classes UP-TO-DATE
> Task :gradle-plugin:settings-plugin:jar UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:compileKotlin UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:compileJava NO-SOURCE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:classes UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-settings-plugin:jar UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :gradle-plugin:react-native-gradle-plugin:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-module-gradle-plugin:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-module-gradle-plugin:pluginDescriptors UP-TO-DATE
> Task :expo-module-gradle-plugin:processResources UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:compileKotlin UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:compileJava NO-SOURCE
> Task :expo-gradle-plugin:expo-autolinking-plugin:pluginDescriptors UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:processResources UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:classes UP-TO-DATE
> Task :gradle-plugin:react-native-gradle-plugin:compileKotlin UP-TO-DATE
> Task :expo-gradle-plugin:expo-autolinking-plugin:jar UP-TO-DATE
> Task :gradle-plugin:react-native-gradle-plugin:compileJava NO-SOURCE
> Task :gradle-plugin:react-native-gradle-plugin:pluginDescriptors UP-TO-DATE
> Task :gradle-plugin:react-native-gradle-plugin:processResources UP-TO-DATE
> Task :gradle-plugin:react-native-gradle-plugin:classes UP-TO-DATE
> Task :gradle-plugin:react-native-gradle-plugin:jar UP-TO-DATE
> Task :expo-module-gradle-plugin:compileKotlin UP-TO-DATE
> Task :expo-module-gradle-plugin:compileJava NO-SOURCE
> Task :expo-module-gradle-plugin:classes UP-TO-DATE
> Task :expo-module-gradle-plugin:jar UP-TO-DATE

> Configure project :
[32m[ExpoRootProject][0m Using the following versions:
  - buildTools:  [32m35.0.0[0m
  - minSdk:      [32m24[0m
  - compileSdk:  [32m36[0m
  - targetSdk:   [32m36[0m
  - ndk:         [32m27.1.12297006[0m
  - kotlin:      [32m2.0.21[0m
  - ksp:         [32m2.0.21-1.0.28[0m

> Configure project :app
React Native Bundle Configuration:
  - bundleCommand: extension 'react' property 'bundleCommand'
  - entryFile: extension 'react' property 'entryFile'

> Configure project :expo-modules-core
[cxx-short-path] expo-modules-core: redirected buildStagingDirectory to D:\cxx\expo-modules-core

> Configure project :expo

Using expo modules
  - [32mexpo-constants[0m (18.0.14)
  - [32mexpo-modules-core[0m (3.0.30)
  - [33m[?][0m [32mexpo-asset[0m (12.0.13)
  - [33m[?][0m [32mexpo-av[0m (16.0.8)
  - [33m[?][0m [32mexpo-brightness[0m (14.0.8)
  - [33m[?][0m [32mexpo-clipboard[0m (8.0.8)
  - [33m[?][0m [32mexpo-crypto[0m (15.0.9)
  - [33m[?][0m [32mexpo-document-picker[0m (14.0.8)
  - [33m[?][0m [32mexpo-file-system[0m (19.0.24)
  - [33m[?][0m [32mexpo-font[0m (14.0.12)
  - [33m[?][0m [32mexpo-image[0m (3.0.11)
  - [33m[?][0m [32mexpo-intent-launcher[0m (13.0.8)
  - [33m[?][0m [32mexpo-keep-awake[0m (15.0.8)
  - [33m[?][0m [32mexpo-linear-gradient[0m (15.0.8)
  - [33m[?][0m [32mexpo-media-library[0m (18.2.1)
  - [33m[?][0m [32mexpo-navigation-bar[0m (5.0.10)
  - [33m[?][0m [32mexpo-network[0m (8.0.8)
  - [33m[?][0m [32mexpo-screen-orientation[0m (9.0.9)
  - [33m[?][0m [32mexpo-sharing[0m (14.0.8)


> Configure project :nodejs-mobile-react-native
[cxx-short-path] nodejs-mobile-react-native: redirected buildStagingDirectory to D:\cxx\nodejs-mobile-react-native

> Configure project :notifee_react-native
:notifee_react-native @notifee/react-native found at D:\streamer\adm\node_modules\.pnpm\@notifee+react-native@9.1.8_40d96991143aa6d03c0e10cf0d457487\node_modules\@notifee\react-native
:notifee_react-native package.json found at D:\streamer\adm\node_modules\.pnpm\@notifee+react-native@9.1.8_40d96991143aa6d03c0e10cf0d457487\node_modules\@notifee\react-native\package.json
:notifee_react-native:version set from package.json: 9.1.8 (9,1,8 - 9001008)
:notifee_react-native:android.compileSdk using custom value: 36
:notifee_react-native:android.targetSdk using custom value: 36
:notifee_react-native:android.minSdk using custom value: 24
:notifee_react-native:reactNativeAndroidDir D:\streamer\adm\node_modules\react-native

> Configure project :react-native-screens
[cxx-short-path] react-native-screens: redirected buildStagingDirectory to D:\cxx\react-native-screens

> Task :ffmpeg-kit-react-native:preBuild UP-TO-DATE
> Task :react-native-vector-icons:preBuild UP-TO-DATE
> Task :react-native-safe-area-context:preBuild UP-TO-DATE
> Task :react-native-gesture-handler:preBuild UP-TO-DATE
> Task :react-native-screens:preBuild UP-TO-DATE
> Task :app:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :react-native-async-storage_async-storage:preBuild UP-TO-DATE
> Task :expo-modules-core:preBuild UP-TO-DATE
> Task :notifee_react-native:preBuild UP-TO-DATE
> Task :ffmpeg-kit-react-native:preDebugBuild UP-TO-DATE
> Task :notifee_react-native:preDebugBuild UP-TO-DATE
> Task :expo-modules-core:preDebugBuild UP-TO-DATE
> Task :react-native-gesture-handler:preDebugBuild UP-TO-DATE
> Task :react-native-vlc-media-player:preBuild UP-TO-DATE
> Task :react-native-webview:preBuild UP-TO-DATE
> Task :shopify_flash-list:preBuild UP-TO-DATE
> Task :react-native-async-storage_async-storage:preDebugBuild UP-TO-DATE
> Task :react-native-safe-area-context:preDebugBuild UP-TO-DATE
> Task :react-native-vector-icons:preDebugBuild UP-TO-DATE
> Task :react-native-screens:preDebugBuild UP-TO-DATE
> Task :react-native-vector-icons:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-gesture-handler:writeDebugAarMetadata UP-TO-DATE
> Task :expo-modules-core:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-safe-area-context:writeDebugAarMetadata UP-TO-DATE
> Task :notifee_react-native:writeDebugAarMetadata UP-TO-DATE
> Task :ffmpeg-kit-react-native:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-async-storage_async-storage:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-screens:writeDebugAarMetadata UP-TO-DATE
> Task :expo:generatePackagesList UP-TO-DATE
> Task :react-native-vlc-media-player:preDebugBuild UP-TO-DATE
> Task :react-native-webview:preDebugBuild UP-TO-DATE
> Task :shopify_flash-list:preDebugBuild UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateCodegenSchemaFromJavaScript UP-TO-DATE
> Task :expo:preBuild UP-TO-DATE
> Task :expo:preDebugBuild UP-TO-DATE
> Task :react-native-gesture-handler:generateDebugResValues UP-TO-DATE
> Task :react-native-vlc-media-player:writeDebugAarMetadata UP-TO-DATE
> Task :expo-modules-core:generateDebugResValues UP-TO-DATE
> Task :react-native-async-storage_async-storage:generateDebugResValues UP-TO-DATE
> Task :ffmpeg-kit-react-native:generateDebugResValues UP-TO-DATE
> Task :react-native-webview:writeDebugAarMetadata UP-TO-DATE
> Task :notifee_react-native:generateDebugResValues UP-TO-DATE
> Task :shopify_flash-list:writeDebugAarMetadata UP-TO-DATE
> Task :expo:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-async-storage_async-storage:generateDebugResources UP-TO-DATE
> Task :react-native-safe-area-context:generateDebugResValues UP-TO-DATE
> Task :ffmpeg-kit-react-native:generateDebugResources UP-TO-DATE
> Task :expo-modules-core:generateDebugResources UP-TO-DATE
> Task :react-native-gesture-handler:generateDebugResources UP-TO-DATE
> Task :react-native-screens:generateDebugResValues UP-TO-DATE
> Task :react-native-vector-icons:generateDebugResValues UP-TO-DATE
> Task :expo:generateDebugResValues UP-TO-DATE
> Task :notifee_react-native:generateDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateCodegenArtifactsFromSchema UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:preBuild UP-TO-DATE
> Task :react-native-safe-area-context:generateDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:preDebugBuild UP-TO-DATE
> Task :react-native-vector-icons:generateDebugResources UP-TO-DATE
> Task :expo:generateDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:writeDebugAarMetadata UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateDebugResValues UP-TO-DATE
> Task :react-native-screens:generateDebugResources UP-TO-DATE
> Task :react-native-safe-area-context:packageDebugResources UP-TO-DATE
> Task :notifee_react-native:packageDebugResources UP-TO-DATE
> Task :ffmpeg-kit-react-native:packageDebugResources UP-TO-DATE
> Task :react-native-gesture-handler:packageDebugResources UP-TO-DATE
> Task :expo-modules-core:packageDebugResources UP-TO-DATE
> Task :react-native-async-storage_async-storage:packageDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateDebugResources UP-TO-DATE
> Task :react-native-vector-icons:packageDebugResources UP-TO-DATE
> Task :expo:packageDebugResources UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugResValues UP-TO-DATE
> Task :react-native-webview:generateDebugResValues UP-TO-DATE
> Task :shopify_flash-list:generateDebugResValues UP-TO-DATE
> Task :notifee_react-native:extractDeepLinksDebug UP-TO-DATE
> Task :ffmpeg-kit-react-native:extractDeepLinksDebug UP-TO-DATE
> Task :expo-modules-core:extractDeepLinksDebug UP-TO-DATE
> Task :expo:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugResources UP-TO-DATE
> Task :react-native-async-storage_async-storage:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-webview:generateDebugResources UP-TO-DATE
> Task :shopify_flash-list:generateDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:packageDebugResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:extractDeepLinksDebug UP-TO-DATE
> Task :ffmpeg-kit-react-native:processDebugManifest UP-TO-DATE
> Task :notifee_react-native:processDebugManifest UP-TO-DATE
> Task :expo:processDebugManifest UP-TO-DATE
> Task :expo-modules-core:processDebugManifest UP-TO-DATE
> Task :react-native-vlc-media-player:packageDebugResources UP-TO-DATE
> Task :react-native-async-storage_async-storage:processDebugManifest UP-TO-DATE
> Task :react-native-gesture-handler:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-vector-icons:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-screens:packageDebugResources UP-TO-DATE
> Task :react-native-safe-area-context:extractDeepLinksDebug UP-TO-DATE
> Task :shopify_flash-list:packageDebugResources UP-TO-DATE
> Task :react-native-vlc-media-player:extractDeepLinksDebug UP-TO-DATE
> Task :expo-modules-core:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-webview:packageDebugResources UP-TO-DATE
> Task :expo:compileDebugLibraryResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:processDebugManifest UP-TO-DATE
> Task :react-native-screens:extractDeepLinksDebug UP-TO-DATE
> Task :shopify_flash-list:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-gesture-handler:processDebugManifest UP-TO-DATE
> Task :react-native-webview:extractDeepLinksDebug UP-TO-DATE
> Task :ffmpeg-kit-react-native:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-vector-icons:processDebugManifest UP-TO-DATE
> Task :notifee_react-native:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-safe-area-context:processDebugManifest UP-TO-DATE
> Task :react-native-vlc-media-player:processDebugManifest UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-screens:processDebugManifest UP-TO-DATE
> Task :react-native-async-storage_async-storage:compileDebugLibraryResources UP-TO-DATE
> Task :shopify_flash-list:processDebugManifest UP-TO-DATE
> Task :react-native-gesture-handler:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-webview:processDebugManifest UP-TO-DATE
> Task :ffmpeg-kit-react-native:parseDebugLocalResources UP-TO-DATE
> Task :notifee_react-native:parseDebugLocalResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:parseDebugLocalResources UP-TO-DATE
> Task :expo:parseDebugLocalResources UP-TO-DATE
> Task :react-native-safe-area-context:compileDebugLibraryResources UP-TO-DATE
> Task :expo-modules-core:parseDebugLocalResources UP-TO-DATE
> Task :react-native-screens:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-async-storage_async-storage:parseDebugLocalResources UP-TO-DATE
> Task :react-native-vector-icons:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-gesture-handler:parseDebugLocalResources UP-TO-DATE
> Task :react-native-safe-area-context:parseDebugLocalResources UP-TO-DATE
> Task :react-native-async-storage_async-storage:generateDebugRFile UP-TO-DATE
> Task :ffmpeg-kit-react-native:generateDebugRFile UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateDebugRFile UP-TO-DATE
> Task :notifee_react-native:generateDebugRFile UP-TO-DATE
> Task :react-native-screens:parseDebugLocalResources UP-TO-DATE
> Task :expo-modules-core:generateDebugRFile UP-TO-DATE
> Task :expo:generateDebugRFile UP-TO-DATE
> Task :react-native-vector-icons:parseDebugLocalResources UP-TO-DATE
> Task :react-native-gesture-handler:generateDebugRFile UP-TO-DATE
> Task :expo:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :react-native-vlc-media-player:compileDebugLibraryResources UP-TO-DATE
> Task :shopify_flash-list:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-webview:compileDebugLibraryResources UP-TO-DATE
> Task :expo-modules-core:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :ffmpeg-kit-react-native:generateDebugBuildConfig UP-TO-DATE
> Task :notifee_react-native:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-safe-area-context:generateDebugRFile UP-TO-DATE
> Task :expo:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-screens:generateDebugRFile UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :ffmpeg-kit-react-native:javaPreCompileDebug UP-TO-DATE
> Task :shopify_flash-list:parseDebugLocalResources UP-TO-DATE
> Task :react-native-vector-icons:generateDebugRFile UP-TO-DATE
> Task :react-native-gesture-handler:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-modules-core:generateDebugBuildConfig UP-TO-DATE
> Task :expo:javaPreCompileDebug UP-TO-DATE
> Task :notifee_react-native:javaPreCompileDebug UP-TO-DATE
> Task :react-native-async-storage_async-storage:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-vlc-media-player:parseDebugLocalResources UP-TO-DATE
> Task :react-native-webview:parseDebugLocalResources UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-safe-area-context:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :react-native-gesture-handler:generateDebugBuildConfig UP-TO-DATE
> Task :shopify_flash-list:generateDebugRFile UP-TO-DATE
> Task :react-native-screens:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :react-native-async-storage_async-storage:javaPreCompileDebug UP-TO-DATE
> Task :react-native-safe-area-context:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-webview:generateDebugRFile UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugRFile UP-TO-DATE
> Task :react-native-screens:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-vector-icons:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-vector-icons:javaPreCompileDebug UP-TO-DATE
> Task :react-native-vlc-media-player:javaPreCompileDebug UP-TO-DATE
> Task :ffmpeg-kit-react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-async-storage_async-storage:compileDebugJavaWithJavac UP-TO-DATE
> Task :notifee_react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-vector-icons:compileDebugJavaWithJavac UP-TO-DATE
> Task :ffmpeg-kit-react-native:bundleLibCompileToJarDebug UP-TO-DATE
> Task :notifee_react-native:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-async-storage_async-storage:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-webview:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :shopify_flash-list:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :react-native-vector-icons:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-webview:generateDebugBuildConfig UP-TO-DATE
> Task :shopify_flash-list:generateDebugBuildConfig UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:compileDebugKotlin UP-TO-DATE
> Task :react-native-safe-area-context:compileDebugKotlin UP-TO-DATE
> Task :react-native-safe-area-context:javaPreCompileDebug UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:javaPreCompileDebug UP-TO-DATE
> Task :react-native-gesture-handler:compileDebugKotlin UP-TO-DATE
> Task :react-native-webview:compileDebugKotlin UP-TO-DATE
> Task :react-native-gesture-handler:javaPreCompileDebug UP-TO-DATE
> Task :react-native-webview:javaPreCompileDebug UP-TO-DATE
> Task :react-native-screens:compileDebugKotlin UP-TO-DATE
> Task :react-native-screens:javaPreCompileDebug UP-TO-DATE
> Task :react-native-safe-area-context:compileDebugJavaWithJavac UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-gesture-handler:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-safe-area-context:bundleLibCompileToJarDebug UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-gesture-handler:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-vlc-media-player:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-vlc-media-player:bundleLibCompileToJarDebug UP-TO-DATE
> Task :shopify_flash-list:compileDebugKotlin UP-TO-DATE
> Task :react-native-screens:compileDebugJavaWithJavac UP-TO-DATE
> Task :shopify_flash-list:javaPreCompileDebug UP-TO-DATE
> Task :react-native-webview:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-screens:bundleLibCompileToJarDebug UP-TO-DATE
> Task :react-native-webview:bundleLibCompileToJarDebug UP-TO-DATE
> Task :shopify_flash-list:compileDebugJavaWithJavac UP-TO-DATE
> Task :shopify_flash-list:bundleLibCompileToJarDebug UP-TO-DATE
> Task :expo-modules-core:compileDebugKotlin UP-TO-DATE
> Task :expo-modules-core:javaPreCompileDebug UP-TO-DATE
> Task :expo-modules-core:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo-modules-core:bundleLibCompileToJarDebug UP-TO-DATE

> Task :expo-constants:createExpoConfig
The NODE_ENV environment variable is required but was not specified. Ensure the project is bundled with Expo CLI or NODE_ENV is set. Using only .env.local and .env
env: load .env
env: export GATEWAY_HOST CINEMETA_API_URL EXPO_PUBLIC_TMDB_API_KEY DEBUG_MODE LOG_LEVEL ENABLE_ANALYTICS ENABLE_CRASH_REPORTING

> Task :expo-constants:preBuild
> Task :expo-constants:preDebugBuild
> Task :expo-constants:writeDebugAarMetadata UP-TO-DATE
> Task :expo-constants:generateDebugResValues UP-TO-DATE
> Task :expo-constants:generateDebugResources UP-TO-DATE
> Task :expo-constants:packageDebugResources UP-TO-DATE
> Task :expo-constants:extractDeepLinksDebug UP-TO-DATE
> Task :expo-constants:processDebugManifest UP-TO-DATE
> Task :expo-constants:compileDebugLibraryResources UP-TO-DATE
> Task :expo-constants:parseDebugLocalResources UP-TO-DATE
> Task :expo-constants:generateDebugRFile UP-TO-DATE
> Task :expo-constants:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :expo-constants:generateDebugBuildConfig UP-TO-DATE
> Task :expo-constants:compileDebugKotlin UP-TO-DATE
> Task :expo-constants:javaPreCompileDebug UP-TO-DATE
> Task :expo-constants:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo-constants:bundleLibCompileToJarDebug UP-TO-DATE
> Task :expo:compileDebugKotlin UP-TO-DATE
> Task :app:cleanNodejsDownloads
> Task :expo:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo:bundleLibCompileToJarDebug UP-TO-DATE
> Task :app:generateAutolinkingPackageList UP-TO-DATE
> Task :app:generateCodegenSchemaFromJavaScript SKIPPED
> Task :app:generateCodegenArtifactsFromSchema SKIPPED
> Task :app:generateReactNativeEntryPoint UP-TO-DATE
> Task :nodejs-mobile-react-native:CopyNodeProjectAssetsFolder UP-TO-DATE
> Task :nodejs-mobile-react-native:GenerateNodeProjectAssetsLists UP-TO-DATE
> Task :nodejs-mobile-react-native:preBuild UP-TO-DATE
> Task :nodejs-mobile-react-native:preDebugBuild UP-TO-DATE
> Task :app:preBuild
> Task :app:preDebugBuild
> Task :nodejs-mobile-react-native:writeDebugAarMetadata UP-TO-DATE
> Task :nodejs-mobile-react-native:generateDebugResValues UP-TO-DATE
> Task :app:generateDebugBuildConfig UP-TO-DATE
> Task :nodejs-mobile-react-native:generateDebugResources UP-TO-DATE
> Task :nodejs-mobile-react-native:packageDebugResources UP-TO-DATE
> Task :nodejs-mobile-react-native:extractDeepLinksDebug UP-TO-DATE
> Task :nodejs-mobile-react-native:processDebugManifest UP-TO-DATE
> Task :nodejs-mobile-react-native:compileDebugLibraryResources UP-TO-DATE
> Task :app:checkDebugAarMetadata UP-TO-DATE
> Task :nodejs-mobile-react-native:parseDebugLocalResources UP-TO-DATE
> Task :nodejs-mobile-react-native:generateDebugRFile UP-TO-DATE
> Task :app:generateDebugResValues UP-TO-DATE
> Task :nodejs-mobile-react-native:generateDebugBuildConfig UP-TO-DATE
> Task :nodejs-mobile-react-native:javaPreCompileDebug UP-TO-DATE
> Task :nodejs-mobile-react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :nodejs-mobile-react-native:bundleLibCompileToJarDebug UP-TO-DATE
> Task :app:mapDebugSourceSetPaths UP-TO-DATE
> Task :app:generateDebugResources UP-TO-DATE
> Task :app:mergeDebugResources UP-TO-DATE
> Task :app:packageDebugResources UP-TO-DATE
> Task :app:parseDebugLocalResources UP-TO-DATE
> Task :app:createDebugCompatibleScreenManifests UP-TO-DATE
> Task :app:extractDeepLinksDebug UP-TO-DATE
> Task :app:processDebugMainManifest UP-TO-DATE
> Task :app:processDebugManifest UP-TO-DATE
> Task :app:processDebugManifestForPackage UP-TO-DATE
> Task :app:processDebugResources UP-TO-DATE
> Task :app:compileDebugKotlin UP-TO-DATE

[Incubating] Problems report is available at: file:///D:/streamer/adm/android/build/reports/problems/problems-report.html

Deprecated Gradle features were used in this build, making it incompatible with Gradle 9.0.

You can use '--warning-mode all' to show the individual deprecation warnings and determine if they come from your own scripts or plugins.

For more on this, please refer to https://docs.gradle.org/8.14.3/userguide/command_line_interface.html#sec:command_line_warnings in the Gradle documentation.

BUILD SUCCESSFUL in 37s
252 actionable tasks: 2 executed, 250 up-to-date
```
