# Post-Seek / Forward Periodic Buffering Fixes — Verification (`POST_SEEK_FIX_VERIFICATION.md`)

## Summary of Fixes Applied

### Phase 1: `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`
- **Routed `requiresBoundedRanges` through `streamSingleWithReadAhead`:** Added default `initialCall: Call? = null, initialResponse: okhttp3.Response? = null` parameters to `streamSingleWithReadAhead` and removed synchronous `streamBoundedChunks` so bounded-range hosts use the 16 MB async `LinkedBlockingQueue` read-ahead without chunk-boundary stalls.
- **Removed eager `urlState.parallel` fast-path on post-seek requests:** Range seeks now always open via `streamSingleWithReadAhead` first and upgrade to `streamParallelChunks` mid-stream only if the single socket genuinely starves.
- **Tuned `streamParallelChunks`:** Added `MAX_PARALLEL_CHUNK_BYTES = 1024 * 1024` (1 MB cap instead of 2 MB) and moved sliding-window top-up immediately after `futures.removeFirst()` before blocking on `fut.get(...)` / `output.write(bytes)`.
- **Tightened stale large-stream pruning:** Set `MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 2` and `STALE_LARGE_STREAM_NANOS = 1_000_000_000L` (1 s), removed the `list.size >= 2` precondition, and ensured `activeCallRef.get()?.cancel()` runs when `isStopped()` terminates `streamSingleWithReadAhead` producer loops.
- **Hardened `proxyHlsTarget`:** Tracked `headersSent` and `clientWriteFailed`, prevented retries after headers/writes or socket closure, and removed `proxyConnectionPool.evictAll()` from segment error handling.

### Phase 2: `nodejs-assets/nodejs-project/torrent-gateway.js`
- **Full `_critical` reset & `headTailRanges` cleanup on seeks:** `clearCriticalRange` now resets the entire `torrent._critical` array (`fill(false)`), and non-probe seeks with `start > 0` clear `headTailRanges` and release any lingering `'__default__'` window.
- **Single non-overlapping `priority: 1` window:** `setReadAheadWindow` deselects `prev` before selecting the new `[startPiece .. forwardWindow]` window.
- **Stale wire request cancellation:** On non-probe seeks jumping `> 8` pieces from `_lastRangeStartPiece`, cancels out-of-window requests (`wire.cancel(piece, offset, length)`) across active wires.
- **Post-seek 2-piece cushion:** On non-probe `start > 0` seeks with `pieceLength < 4 MB`, waits up to `2500 ms` extra (within `WAIT_MS = 12000`) for `firstPiece + 1` after `firstPiece` verifies.
- **Responsive window sliding & lookahead criticality:** Tightened `stepThreshold` to `Math.max(1, Math.floor(windowSize / 8))`, clears `_critical` flags behind `currentPiece`, and marks missing immediate lookahead pieces (`currentPiece + 1 .. currentPiece + 3`) critical.
- **`/api/resume` safety:** Skips creating a `'__default__'` read-ahead window when `session.activeStreams > 0` or `session._streamWindows.size > 0`.

### Phase 3: `src/screens/player/playerHelpers.js` & `src/screens/PlayerScreen.js`
- **Loopback caching & post-seek grace (`playerHelpers.js`):** Increased `SEEK_BUFFER_GRACE_MS` to `1200`; restored loopback caching to `4000 ms` mobile / `4500 ms` TV (`file-caching` `2000`/`2500`) and full prefetch (`16384` / `1048576`) for both local proxy and torrent gateway streams.
- **Gated `/api/resume` & Wi-Fi lock (`PlayerScreen.js`):** Added `gatewaySessionPausedRef` so `resumeGatewaySession` is only called when resuming a session paused by the 60 s grace timer (preventing timeline scrubs `> 4 px` and short pauses from hitting `/api/resume`), and kept `setStreamingWifiLock` active while `isDraggingTimeline` is true.
- **Seek state edge cases (`PlayerScreen.js`):** Set `initialSeekDoneRef.current = true` in `seekBy`/`seekTo`, guarded `onVlcLoad` with `!manualSeekPerformedRef.current`, and reset `manualSeekPerformedRef.current = false` on `handleResumeStall` remounts.

### Phase 4: Tests
- Updated affected expectations in `__tests__/unit/playerMidPlayBufferingVegaParity.test.js`, `__tests__/unit/playerPhase2Fixes.test.js`, `__tests__/unit/torrentStreamerRangePrioritization.test.js`, `__tests__/unit/playerSeekStallLoopFix.test.js`, and `__tests__/unit/playerAndSandboxConnectionResilience.test.js`.
- Added `__tests__/unit/postSeekBufferingFixes.test.js` (9 tests covering Phases 1–3).

---

## Verification Command Outputs

### 1. `node scripts/patch-vlc.js` (`EXIT_CODE=0`)
```text
ReactVlcPlayerViewManager.java already patched or target not found
ReactVlcPlayerView.java already patched or targets not found
VLCPlayer.js already patched or target not found
```

### 2. `npx eslint . --quiet` (`EXIT_CODE=0`)
```text
(0 errors, clean output with --quiet)
```

### 3. `npm run type-check` (`EXIT_CODE=0`)
```text
> adm@1.3.13 type-check
> tsc --noEmit
```

### 4. `npm test` (`EXIT_CODE=0`)
```text
> adm@1.3.13 test
> jest --forceExit

Test Suites: 109 passed, 109 total
Tests:       1063 passed, 1063 total
Snapshots:   0 total
Time:        26.221 s, estimated 55 s
Ran all test suites.
Force exiting Jest: Have you considered using `--detectOpenHandles` to detect async operations that kept running after all tests finished?
```

### 5. `cd android && .\gradlew.bat :app:compileDebugKotlin :app:compileDebugJavaWithJavac --no-daemon` (`EXIT_CODE=0`)
```text
> Task :app:compileDebugKotlin
w: file:///D:/streamer/adm/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:1954:18 This declaration overrides a deprecated member but is not marked as deprecated itself. Add the '@Deprecated' annotation or suppress the diagnostic.

> Task :app:compileDebugJavaWithJavac UP-TO-DATE

BUILD SUCCESSFUL in 2m 31s
254 actionable tasks: 5 executed, 249 up-to-date
```

---

## Unified Diff of Tracked Files Edited in This Pass (`git diff --ignore-cr-at-eol -- <edited tracked files>`)

> Note: Includes pre-existing uncommitted working-tree changes vs `HEAD` on `LocalStreamProxyModule.kt`, `torrent-gateway.js`, `playerHelpers.js`, and `PlayerScreen.js`. New test file `__tests__/unit/postSeekBufferingFixes.test.js` is untracked; `__tests__/unit/playerPhase2Fixes.test.js` has zero diff vs `HEAD` after updating expectations; `__tests__/unit/playerAndSandboxConnectionResilience.test.js` is untracked (updated line 170–172 to remove the deleted `urlState.parallel` fast-path fallback line assertion).

```diff
diff --git a/__tests__/unit/playerMidPlayBufferingVegaParity.test.js b/__tests__/unit/playerMidPlayBufferingVegaParity.test.js
index 41edba1..680c74d 100644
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
@@ -210,17 +210,17 @@ describe('PlayerScreen Mid-Play Buffering & Vega Parity Fixes', () => {
       expect(opts.some((o) => o.startsWith('--clock-jitter'))).toBe(false);
     });
 
-    test('tunes local proxy and gateway loopback streams to 3000-5000ms without dropping read-ahead', () => {
+    test('tunes local proxy and gateway loopback streams to 4000-4500ms with full read-ahead', () => {
       const proxyOpts = buildVlcInitOptions({ Referer: 'https://cdn.example/' }, true, {
         isLocalhost: true,
         isLocalProxy: true,
       });
       const gatewayOpts = buildVlcInitOptions({}, true, { isLocalhost: true, isLocalProxy: false });
 
-      expect(proxyOpts).toContain(Platform.isTV ? '--network-caching=5000' : '--network-caching=4000');
-      expect(proxyOpts).toContain(Platform.isTV ? '--live-caching=5000' : '--live-caching=4000');
+      expect(proxyOpts).toContain(Platform.isTV ? '--network-caching=4500' : '--network-caching=4000');
+      expect(proxyOpts).toContain(Platform.isTV ? '--live-caching=4500' : '--live-caching=4000');
       expect(proxyOpts).toContain('--http-reconnect');
-      expect(gatewayOpts).toContain(Platform.isTV ? '--network-caching=3500' : '--network-caching=3000');
+      expect(gatewayOpts).toContain(Platform.isTV ? '--network-caching=4500' : '--network-caching=4000');
     });
   });
 
diff --git a/__tests__/unit/playerSeekStallLoopFix.test.js b/__tests__/unit/playerSeekStallLoopFix.test.js
index baec5c2..f3cfd1e 100644
--- a/__tests__/unit/playerSeekStallLoopFix.test.js
+++ b/__tests__/unit/playerSeekStallLoopFix.test.js
@@ -78,9 +78,10 @@ describe('Seek stall loop: player recovery & spinner', () => {
     expect(body).toContain('decideVlcPlaybackRecovery(');
   });
 
-  test('gateway /api/resume is only pinged on a paused -> playing transition', () => {
+  test('gateway /api/resume is only pinged when resuming a previously paused gateway session', () => {
     expect(src).toContain('const prevIsPlayingForGatewayRef = useRef(isPlaying);');
-    expect(src).toMatch(/if \(!wasPlaying\) \{\s*resumeGatewaySession\(safeUrl\)/);
+    expect(src).toContain('const gatewaySessionPausedRef = useRef(false);');
+    expect(src).toMatch(/if \(!wasPlaying && gatewaySessionPausedRef\.current\) \{\s*gatewaySessionPausedRef\.current = false;\s*resumeGatewaySession\(safeUrl\)/);
   });
 
   test('spinner liveness check runs before the seek early-returns in onVlcProgress', () => {
diff --git a/__tests__/unit/torrentStreamerRangePrioritization.test.js b/__tests__/unit/torrentStreamerRangePrioritization.test.js
index 6f20b12..18e2757 100644
--- a/__tests__/unit/torrentStreamerRangePrioritization.test.js
+++ b/__tests__/unit/torrentStreamerRangePrioritization.test.js
@@ -259,9 +259,9 @@ describe('Torrent Gateway Seek Prioritization, VLC Options & Episode Resolution
       const remoteOpts = buildVlcInitOptions({}, true);
       const localOpts = buildVlcInitOptions({}, true, { isLocalhost: true });
 
-      expect(remoteOpts).toContain('--network-caching=8000');
-      expect(localOpts).toContain('--network-caching=3000');
-      expect(localOpts).toContain('--file-caching=1500');
+      expect(remoteOpts).toContain('--network-caching=5000');
+      expect(localOpts).toContain('--network-caching=4000');
+      expect(localOpts).toContain('--file-caching=2000');
 
       [remoteOpts, localOpts].forEach((opts) => {
         expect(opts).not.toContain('--drop-late-frames');
diff --git a/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt b/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
index eea7ff9..6f79b1b 100644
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
@@ -61,12 +68,16 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         private const val MAX_URL_STATES = 64
         private const val MAX_CONNECTIONS = 4
         private const val WORKER_POOL_THREADS = 12
-        private const val SLOW_BYTES_PER_SECOND = 1_800_000L
+        private const val MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 2
+        private const val STALE_LARGE_STREAM_NANOS = 1_000_000_000L
+        private const val SLOW_BYTES_PER_SECOND = 650_000L
+        private const val SEVERELY_STARVED_BYTES_PER_SECOND = 300_000L
         private const val MEASURE_MIN_NANOS = 2_000_000_000L
         private const val MEASURE_MIN_BYTES = 512L * 1024L
         private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
-        private const val FIRST_CHUNK_BYTES = 512 * 1024
+        private const val FIRST_CHUNK_BYTES = 256 * 1024
         private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
+        private const val MAX_PARALLEL_CHUNK_BYTES = 1024 * 1024
         private const val IO_BUFFER_BYTES = 128 * 1024
         private const val OUTPUT_BUFFER_BYTES = 64 * 1024
         private const val FLUSH_SMALL_READ_BYTES = 16 * 1024
@@ -76,6 +87,10 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
         private const val HOST_LIMIT_RECOVERY_NANOS = 60_000_000_000L
         private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L
+        private const val DNS_CACHE_TTL_NANOS = 45_000_000_000L
+        private const val MAX_DNS_CACHE_ENTRIES = 128
+        private const val MAX_HLS_MANIFEST_BYTES = 8 * 1024 * 1024
+        private val HLS_URI_ATTR_REGEX = Regex("""URI="([^"]+)"""")
 
         private val HOP_BY_HOP_REQUEST_HEADERS = setOf(
             "host", "connection", "keep-alive", "proxy-authenticate",
@@ -95,11 +110,20 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -107,12 +131,15 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -129,11 +156,21 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
 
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
@@ -148,19 +185,51 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
             }
-            if (v4.isEmpty() || v6.isEmpty()) return all
-            return v4 + v6
+            if (dnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
+                dnsCache.clear()
+            }
+            dnsCache[key] = DnsCacheEntry(ordered, nowNs)
+            return ordered
         }
     }
 
@@ -193,6 +262,35 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -210,15 +308,62 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -239,8 +384,13 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -263,9 +413,25 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -334,14 +500,19 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -385,11 +556,17 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -406,6 +583,245 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         return hostOnly == "127.0.0.1" || hostOnly == "localhost" || hostOnly == "::1" || hostOnly == "[::1]"
     }
 
+    private fun isLikelyHlsUrl(url: String): Boolean {
+        val cleanUrl = url.substringBefore('?').substringBefore('#')
+        val path = (url.toHttpUrlOrNull()?.encodedPath ?: cleanUrl).lowercase(Locale.US)
+        return path.endsWith(".m3u8") || Regex("""(?:^|/)playlist\b""").containsMatchIn(path)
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
+            var headersSent = false
+            var clientWriteFailed = false
+            try {
+                call.execute().use { res ->
+                    val status = res.code
+                    val ct = res.header("Content-Type") ?: "video/mp2t"
+                    if (method == "GET" && status in 200..299 && rangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
+                        val body = res.body
+                        val rawBytes = if (body != null) readBoundedBytes(body.byteStream(), MAX_HLS_MANIFEST_BYTES) else ByteArray(0)
+                        val rawText = String(rawBytes, Charsets.UTF_8)
+                        val payloadBytes = if (rawText.trimStart().startsWith("#EXTM3U")) {
+                            rewriteHlsManifest(rawText, res.request.url, entry).toByteArray(Charsets.UTF_8)
+                        } else {
+                            rawBytes
+                        }
+                        val outType = if (rawText.trimStart().startsWith("#EXTM3U")) {
+                            "application/vnd.apple.mpegurl; charset=utf-8"
+                        } else {
+                            res.header("Content-Type") ?: "application/octet-stream"
+                        }
+                        val hdr = "HTTP/1.1 200 OK\r\n" +
+                            "Content-Type: $outType\r\n" +
+                            "Content-Length: ${payloadBytes.size}\r\n" +
+                            "Accept-Ranges: none\r\n" +
+                            "Cache-Control: no-cache\r\n" +
+                            "Connection: close\r\n\r\n"
+                        try {
+                            headersSent = true
+                            output.write(hdr.toByteArray(Charsets.US_ASCII))
+                            if (payloadBytes.isNotEmpty()) {
+                                output.write(payloadBytes)
+                            }
+                            output.flush()
+                        } catch (writeErr: IOException) {
+                            clientWriteFailed = true
+                            throw writeErr
+                        }
+                        return
+                    }
+                    val body = res.body
+                    val respLen = body?.contentLength() ?: -1L
+                    val crHeader = res.header("Content-Range")
+                    val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
+                    try {
+                        headersSent = true
+                        writeResponseHeaders(
+                            output = output,
+                            status = status,
+                            contentType = ct,
+                            start = 0L,
+                            endInclusive = -1L,
+                            totalLength = -1L,
+                            contentLength = respLen,
+                            acceptRanges = acceptRanges,
+                            rawContentRange = if (status == 206) crHeader else null
+                        )
+                    } catch (writeErr: IOException) {
+                        clientWriteFailed = true
+                        throw writeErr
+                    }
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
+                        try {
+                            flushTracker.writeAndMaybeFlush(output, buffer, read)
+                        } catch (writeErr: IOException) {
+                            clientWriteFailed = true
+                            throw writeErr
+                        }
+                    }
+                    try {
+                        output.flush()
+                    } catch (writeErr: IOException) {
+                        clientWriteFailed = true
+                        throw writeErr
+                    }
+                    return
+                }
+            } catch (ioe: IOException) {
+                lastIo = ioe
+                try { call.cancel() } catch (_: Throwable) {}
+                if (attempt == 1 && !headersSent && !clientWriteFailed && !socket.isClosed && !socket.isOutputShutdown) {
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
@@ -416,7 +832,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 val parts = requestLine.split(' ')
                 if (parts.size < 2) return
                 val method = parts[0].uppercase(Locale.US)
-                val rawPath = parts[1].substringBefore('?')
+                val fullTarget = parts[1]
+                val rawPath = fullTarget.substringBefore('?')
+                val rawQuery = fullTarget.substringAfter('?', "")
 
                 val reqHeaders = HashMap<String, String>()
                 while (true) {
@@ -428,6 +846,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                             line.substring(colon + 1).trim()
                     }
                 }
+                // Timeout applies only while reading HTTP request headers; a paused
+                // playback socket must not trigger SocketTimeoutException mid-pause.
+                try { sock.soTimeout = 0 } catch (_: Throwable) {}
 
                 if (!isValidLoopbackHost(reqHeaders["host"])) {
                     writeSimpleError(output, 403, "Forbidden")
@@ -466,6 +887,17 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -568,6 +1000,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         rawRangeHeader: String?
     ) {
         val cancelled = AtomicBoolean(false)
+        val streamHandle = ActiveStreamHandle(cancelled)
         val urlState = getOrCreateUrlState(entry.url)
         val (reqStart, reqEnd) = parseRangeHeader(rawRangeHeader, urlState.totalLength)
         val remainingEstimate = if (reqEnd != null) {
@@ -579,9 +1012,27 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         }
         val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
         if (isLargeStreamRequest) {
-            val prev = activeLargeStreams.put(entry.id, cancelled)
-            if (prev != null && prev !== cancelled) {
-                prev.set(true)
+            val nowNs = System.nanoTime()
+            activeLargeStreams.compute(entry.id) { _, existing ->
+                val list = existing ?: mutableListOf()
+                synchronized(list) {
+                    val iter = list.iterator()
+                    while (iter.hasNext()) {
+                        val h = iter.next()
+                        if (h.cancelled.get()) {
+                            iter.remove()
+                        } else if ((nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
+                            h.cancelled.set(true)
+                            iter.remove()
+                        }
+                    }
+                    while (list.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
+                        val oldest = list.removeAt(0)
+                        oldest.cancelled.set(true)
+                    }
+                    list.add(streamHandle)
+                }
+                list
             }
         }
         try {
@@ -594,11 +1045,18 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 urlState = urlState,
                 reqStart = reqStart,
                 reqEnd = reqEnd,
-                cancelled = cancelled
+                cancelled = cancelled,
+                streamHandle = streamHandle
             )
         } finally {
             if (isLargeStreamRequest) {
-                activeLargeStreams.remove(entry.id, cancelled)
+                activeLargeStreams.compute(entry.id) { _, existing ->
+                    if (existing == null) return@compute null
+                    synchronized(existing) {
+                        existing.remove(streamHandle)
+                        if (existing.isEmpty()) null else existing
+                    }
+                }
             }
         }
     }
@@ -612,17 +1070,14 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         urlState: UrlProbeState,
         reqStart: Long,
         reqEnd: Long?,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        streamHandle: ActiveStreamHandle
     ) {
-        // If a previous open already detected slow single-socket throttling on this URL,
-        // start large range requests in parallel right away.
-        val limit = hostLimitFor(entry.url).get()
-        val unsuitableNow = isUnsuitable(urlState)
-        if (
-            method == "GET" &&
-            urlState.totalLength > 0 &&
-            (urlState.requiresBoundedRanges || (!unsuitableNow && urlState.parallel && limit > 1))
-        ) {
+        val touchClientWrite: () -> Unit = { streamHandle.lastWriteAtNs.set(System.nanoTime()) }
+        // Route hosts requiring bounded Range chunks through the 16 MB async read-ahead
+        // queue so chunk boundaries never stall VLC synchronously. Normal Range seeks always
+        // open via streamSingleWithReadAhead first and upgrade to parallel only if starved.
+        if (method == "GET" && urlState.totalLength > 0 && urlState.requiresBoundedRanges) {
             val clampedEnd = minOf(reqEnd ?: (urlState.totalLength - 1), urlState.totalLength - 1)
             val endInclusive = clampedEnd
             if (reqStart >= urlState.totalLength || reqStart > endInclusive) {
@@ -631,82 +1086,61 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             }
             val remaining = endInclusive - reqStart + 1
             val outStatus = if (rawRangeHeader != null) 206 else 200
-            if (!unsuitableNow && urlState.parallel && limit > 1 && remaining >= MIN_PARALLEL_BYTES) {
-                writeResponseHeaders(
-                    output = output,
-                    status = outStatus,
-                    contentType = urlState.contentType,
-                    start = reqStart,
-                    endInclusive = endInclusive,
-                    totalLength = urlState.totalLength,
-                    contentLength = remaining
-                )
-                var wroteParallel = false
-                try {
-                    streamParallelChunks(
-                        socket = socket,
-                        output = output,
-                        entry = entry,
-                        startPos = reqStart,
-                        endInclusive = endInclusive,
-                        urlState = urlState,
-                        cancelled = cancelled,
-                        onBeforeFirstWrite = { wroteParallel = true }
-                    )
-                    return
-                } catch (t: Throwable) {
-                    if (cancelled.get() || socket.isClosed || wroteParallel) {
-                        if (!socket.isClosed && !cancelled.get()) {
-                            markUnsuitable(urlState)
-                        }
-                        if (t is IOException) throw t
-                        throw IOException("Parallel stream failed", t)
-                    }
-                    // First parallel chunk failed before any bytes were sent � fall back to single-socket Range.
-                    markUnsuitable(urlState)
-                    streamSingleRangeFallback(socket, output, entry, reqStart, endInclusive, cancelled)
-                    return
-                }
-            }
-            if (urlState.requiresBoundedRanges) {
-                writeResponseHeaders(
-                    output = output,
-                    status = outStatus,
-                    contentType = urlState.contentType,
-                    start = reqStart,
-                    endInclusive = endInclusive,
-                    totalLength = urlState.totalLength,
-                    contentLength = remaining
-                )
-                streamBoundedChunks(
-                    socket = socket,
-                    output = output,
-                    entry = entry,
-                    startPos = reqStart,
-                    endInclusive = endInclusive,
-                    cancelled = cancelled
-                )
-                return
-            }
+            writeResponseHeaders(
+                output = output,
+                status = outStatus,
+                contentType = urlState.contentType,
+                start = reqStart,
+                endInclusive = endInclusive,
+                totalLength = urlState.totalLength,
+                contentLength = remaining
+            )
+            touchClientWrite()
+            streamSingleWithReadAhead(
+                socket = socket,
+                output = output,
+                entry = entry,
+                initialCall = null,
+                initialResponse = null,
+                startPos = reqStart,
+                computedEnd = endInclusive,
+                totalLength = urlState.totalLength,
+                contentType = urlState.contentType,
+                acceptRanges = true,
+                urlState = urlState,
+                cancelled = cancelled,
+                onClientWrite = touchClientWrite
+            )
+            output.flush()
+            return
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
@@ -716,13 +1150,14 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -731,8 +1166,15 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -823,11 +1265,24 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
+                    status == 206 && totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
+                    status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
+                    (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
+                    rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
                     respLen >= 0 -> respLen
-                    computedEnd >= reqStart -> (computedEnd - reqStart + 1)
+                    expectedRequestedLen > 0 -> expectedRequestedLen
                     else -> -1L
                 }
 
@@ -844,14 +1299,16 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -859,51 +1316,55 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -932,15 +1393,16 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         socket: Socket,
         output: OutputStream,
         entry: StreamEntry,
-        initialCall: Call?,
-        initialResponse: okhttp3.Response,
+        initialCall: Call? = null,
+        initialResponse: okhttp3.Response? = null,
         startPos: Long,
         computedEnd: Long,
         totalLength: Long,
         contentType: String,
         acceptRanges: Boolean,
         urlState: UrlProbeState,
-        cancelled: AtomicBoolean
+        cancelled: AtomicBoolean,
+        onClientWrite: (() -> Unit)? = null
     ): Long? {
         val queue = LinkedBlockingQueue<ReadAheadItem>(READ_AHEAD_MAX_CHUNKS)
         val producerCancelled = AtomicBoolean(false)
@@ -963,31 +1425,43 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -996,7 +1470,10 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1004,23 +1481,34 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1031,22 +1519,38 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1069,6 +1573,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     if (pendingError != null) {
                         throw pendingError
                     }
+                    if (boundedChunkContinue && !isStopped()) {
+                        continue
+                    }
                     if (shouldReconnect && !isStopped()) {
                         if (!urlState.requiresBoundedRanges) {
                             reconnects += 1
@@ -1087,6 +1594,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     terminalSent = enqueueItem(ReadAheadItem.Error(ioErr))
                 }
             } finally {
+                if (isStopped()) {
+                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
+                }
                 try { activeResp?.close() } catch (_: Throwable) {}
                 if (!terminalSent && !isStopped()) {
                     enqueueItem(ReadAheadItem.Eof)
@@ -1094,7 +1604,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             }
         }
 
-        val flushTracker = BufferedFlushTracker()
+        val flushTracker = BufferedFlushTracker(onClientWrite)
         try {
             while (!cancelled.get() && !socket.isClosed && !socket.isOutputShutdown) {
                 val item = queue.poll(250, TimeUnit.MILLISECONDS)
@@ -1183,50 +1693,6 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         output.flush()
     }
 
-    private fun streamBoundedChunks(
-        socket: Socket,
-        output: OutputStream,
-        entry: StreamEntry,
-        startPos: Long,
-        endInclusive: Long,
-        cancelled: AtomicBoolean
-    ) {
-        var cursor = startPos
-        val buffer = ByteArray(IO_BUFFER_BYTES)
-        val flushTracker = BufferedFlushTracker()
-        while (cursor <= endInclusive && !cancelled.get() && !socket.isClosed) {
-            val chunkEnd = minOf(endInclusive, cursor + MAX_CHUNK_BYTES - 1)
-            val req = buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$cursor-$chunkEnd")
-            val call = httpClient.newCall(req)
-            try {
-                call.execute().use { res ->
-                    if (res.code != 206) {
-                        throw IOException("Bounded range chunk failed with status ${res.code}")
-                    }
-                    val stream = res.body?.byteStream() ?: throw IOException("Empty bounded chunk body")
-                    var remainingInChunk = chunkEnd - cursor + 1
-                    while (remainingInChunk > 0 && !cancelled.get() && !socket.isClosed) {
-                        val toRead = minOf(remainingInChunk, buffer.size.toLong()).toInt()
-                        val read = stream.read(buffer, 0, toRead)
-                        if (read < 0) break
-                        if (read == 0) continue
-                        flushTracker.writeAndMaybeFlush(output, buffer, read)
-                        cursor += read
-                        remainingInChunk -= read
-                    }
-                    if (remainingInChunk > 0) {
-                        throw IOException("Bounded chunk truncated early")
-                    }
-                }
-            } catch (e: IOException) {
-                cancelled.set(true)
-                try { call.cancel() } catch (_: Throwable) {}
-                throw e
-            }
-        }
-        output.flush()
-    }
-
     private fun hostLimitFor(url: String): AtomicInteger {
         val host = url.toHttpUrlOrNull()?.host?.lowercase(Locale.US) ?: "unknown"
         val atom = hostLimits.getOrPut(host) { AtomicInteger(MAX_CONNECTIONS) }
@@ -1242,16 +1708,12 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1260,24 +1722,49 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1289,6 +1776,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     output.flush()
                     return
                 }
+                if (urlState?.requiresBoundedRanges == true) {
+                    continue
+                }
                 if (reconnects >= MAX_UPSTREAM_RECONNECTS) {
                     throw IOException("Fallback range truncated at $cursor of $endInclusive")
                 }
@@ -1315,9 +1805,13 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1331,7 +1825,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             val cStart = nextChunkStart
             val cEnd = minOf(endInclusive, cStart + chunkSize - 1)
             nextChunkStart = cEnd + 1
-            chunkSize = minOf(MAX_CHUNK_BYTES, chunkSize * 2)
+            chunkSize = minOf(MAX_PARALLEL_CHUNK_BYTES, chunkSize * 2)
 
             val fut = workerExecutor.submit(Callable {
                 fetchChunkBytes(entry, cStart, cEnd, cancelled, parentCancelled, inFlightCalls, urlState)
@@ -1342,13 +1836,19 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
         try {
             // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
             // with concurrent Range bursts before the first chunk succeeds.
-            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(entry.url).get()))
+            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
+            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(hostKeyUrl).get()))
             for (i in 0 until initialConcurrency) {
                 submitNextChunk()
             }
             var firstWriteDone = false
             while (futures.isNotEmpty() && !isAborted()) {
                 val fut = futures.removeFirst()
+                // Top up sliding window immediately before blocking on fut.get/output.write
+                val limit = maxOf(1, hostLimitFor(resolveRequestTarget(entry, urlState).first).get())
+                while (futures.size < limit && nextChunkStart <= endInclusive) {
+                    submitNextChunk()
+                }
                 var bytes: ByteArray? = null
                 while (!isAborted()) {
                     try {
@@ -1359,19 +1859,26 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
+            }
+            try {
                 output.flush()
-                // Keep sliding window topped up only while host hasn't been throttled to 1
-                val limit = maxOf(1, hostLimitFor(entry.url).get())
-                while (futures.size < limit && nextChunkStart <= endInclusive) {
-                    submitNextChunk()
-                }
+            } catch (writeErr: IOException) {
+                socketWriteFailed?.set(true)
+                throw writeErr
             }
-            output.flush()
         } catch (t: Throwable) {
             cancelled.set(true)
             throw t
@@ -1396,15 +1903,19 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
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
@@ -1412,6 +1923,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                         }
                         throw IOException("Unexpected range status ${res.code}")
                     }
+                    rememberResolvedUrl(entry, urlState, res)
                     val body = res.body ?: throw IOException("Empty chunk body")
                     val bytes = body.bytes()
                     if (bytes.size < expectedLen) {
@@ -1422,6 +1934,8 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     }
                     return bytes
                 }
+            } catch (pfe: ParallelFallbackException) {
+                throw pfe
             } catch (e: IOException) {
                 lastErr = e
                 if (isReqCancelled()) throw e
diff --git a/nodejs-assets/nodejs-project/torrent-gateway.js b/nodejs-assets/nodejs-project/torrent-gateway.js
index 3d42e6f..699c6c0 100644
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
@@ -516,31 +516,65 @@ const cleanupStreamSession = (session) => {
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
   if (prev) {
     try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
-    session._readAheadWindow = null;
   }
   try {
     session.torrent.select(startPiece, forwardWindow, true);
-    session._readAheadWindow = { from: startPiece, to: forwardWindow };
+    const nextWindow = { from: startPiece, to: forwardWindow };
+    session._streamWindows.set(key, nextWindow);
+    session._readAheadWindow = nextWindow;
+  } catch (_) {
+    session._streamWindows.delete(key);
+  }
+};
+
+const releaseReadAheadWindow = (session, streamId) => {
+  if (!session || !streamId || !session._streamWindows) return;
+  const prev = session._streamWindows.get(streamId);
+  if (!prev) return;
+  session._streamWindows.delete(streamId);
+  try {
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
@@ -557,12 +591,17 @@ const clearHeadTailRanges = (session) => {
 
 const clearCriticalRange = (session) => {
   const prev = session && session._criticalRange;
-  if (!prev) return;
-  session._criticalRange = null;
+  if (session) {
+    session._criticalRange = null;
+  }
   const torrent = session && session.torrent;
   if (!torrent || torrent.destroyed || !Array.isArray(torrent._critical)) return;
-  for (let i = prev.from; i <= prev.to; i += 1) {
-    torrent._critical[i] = false;
+  if (torrent._critical.length > 0) {
+    torrent._critical.fill(false);
+  } else if (prev) {
+    for (let i = prev.from; i <= prev.to; i += 1) {
+      torrent._critical[i] = false;
+    }
   }
 };
 
@@ -643,11 +682,16 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
 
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
@@ -727,22 +771,58 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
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
+      if (start > 0) {
+        clearHeadTailRanges(session);
+      }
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
+        const prevAnchorPiece = session._lastRangeStartPiece;
+        if (session._streamWindows && session._streamWindows.has('__default__')) {
+          releaseReadAheadWindow(session, '__default__');
+        }
+        setReadAheadWindow(session, firstPiece, forwardWindow, streamId);
+        if (Number.isInteger(prevAnchorPiece) && Math.abs(firstPiece - prevAnchorPiece) > 8 && Array.isArray(session.torrent.wires)) {
+          for (const wire of session.torrent.wires) {
+            if (!wire || !Array.isArray(wire.requests) || typeof wire.cancel !== 'function') continue;
+            for (const reqItem of wire.requests.slice()) {
+              if (reqItem && (reqItem.piece < firstPiece || reqItem.piece > forwardWindow)) {
+                try {
+                  wire.cancel(reqItem.piece, reqItem.offset, reqItem.length);
+                } catch (_) { }
+              }
+            }
+          }
+        }
+        session._lastRangeStartPiece = firstPiece;
+      }
     }
 
     // Send HTTP response headers IMMEDIATELY so the media player (VLC, etc.) does
@@ -792,13 +872,25 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
       req.once('close', finish);
       res.once('close', finish);
 
+      const targetReadyPieces = (!isConcurrentProbe && start > 0 && pieceLength && firstPiece < fileEndPiece && pieceLength < 4 * 1024 * 1024) ? 2 : 1;
+      let cushionDeadline = null;
+
       const check = () => {
         if (settled || req.destroyed || res.destroyed || req.aborted) { finish(); return; }
         try {
           const bf = session.torrent && session.torrent.bitfield;
           if (bf && typeof bf.get === 'function' && bf.get(firstPiece)) {
-            finish();
-            return;
+            if (targetReadyPieces < 2 || bf.get(firstPiece + 1)) {
+              finish();
+              return;
+            }
+            if (cushionDeadline === null) {
+              cushionDeadline = Math.min(deadline, Date.now() + 2500);
+            }
+            if (Date.now() >= cushionDeadline) {
+              finish();
+              return;
+            }
           }
         } catch (_) { /* bitfield not ready yet */ }
         if (Date.now() >= deadline) { finish(); return; }
@@ -821,6 +913,40 @@ const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
     };
 
     const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
+    if (pieceLength && !isConcurrentProbe) {
+      let streamedBytes = 0;
+      let currentWindowStartPiece = firstPiece;
+      let lastTrackedPiece = firstPiece;
+      const windowSize = IS_TV_DEVICE ? 25 : 64;
+      const stepThreshold = Math.max(1, Math.floor(windowSize / 8));
+      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
+      stream.on('data', (chunk) => {
+        if (!chunk || !chunk.length) return;
+        streamedBytes += chunk.length;
+        const currentPiece = Math.floor((globalStart + streamedBytes) / pieceLength);
+        if (currentPiece > lastTrackedPiece) {
+          if (Array.isArray(session.torrent._critical)) {
+            const clearFrom = Math.max(firstPiece, currentPiece - 4);
+            for (let p = clearFrom; p < currentPiece; p += 1) {
+              session.torrent._critical[p] = false;
+            }
+          }
+          const bf = session.torrent && session.torrent.bitfield;
+          const lookaheadEnd = Math.min(rangeEndPiece, currentPiece + 3);
+          for (let p = currentPiece + 1; p <= lookaheadEnd; p += 1) {
+            if (bf && typeof bf.get === 'function' && !bf.get(p)) {
+              try { session.torrent.critical(p, p); } catch (_) { }
+            }
+          }
+          lastTrackedPiece = currentPiece;
+        }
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
@@ -927,8 +1053,8 @@ const handleDownloadRequest = async (req, res, urlObj, reqOrigin = '') => {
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
@@ -1273,7 +1399,8 @@ const requestHandler = async (req, res) => {
                 const startPiece = firstMissingPiece(session.torrent, anchorPiece, endPiece);
                 // Forward buffer window (up to 50 pieces ~100MB on mobile, 25 pieces on TV)
                 const forwardWindow = Math.min(endPiece, startPiece + (IS_TV_DEVICE ? 25 : 50));
-                if (startPiece <= forwardWindow) {
+                const hasActiveStreamWindow = session.activeStreams > 0 || (session._streamWindows && session._streamWindows.size > 0);
+                if (startPiece <= forwardWindow && !hasActiveStreamWindow) {
                   setReadAheadWindow(session, startPiece, forwardWindow);
                 }
               }
@@ -1341,8 +1468,8 @@ const startGateway = ({ port = 3045, host = '127.0.0.1', onLog: logger } = {}) =
     if (!client) {
 
       client = new WebTorrent({
-        // Scale connections for mobile vs TV while preventing OOM.
-        maxConns: IS_TV_DEVICE ? 60 : 120,
+        // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
+        maxConns: IS_TV_DEVICE ? 45 : 72,
         dht: true,
         tracker: true,
         utp: true,
@@ -1480,6 +1607,9 @@ module.exports._getInternalClientForTests = () => client;
 module.exports._chooseStreamFileForTests = chooseStreamFile;
 module.exports._parseFileIndexForTests = parseFileIndex;
 module.exports._setReadAheadWindowForTests = setReadAheadWindow;
+module.exports._releaseReadAheadWindowForTests = releaseReadAheadWindow;
+module.exports._clearReadAheadWindowForTests = clearReadAheadWindow;
+module.exports._streamFileForTests = streamFile;
 module.exports._firstMissingPieceForTests = firstMissingPiece;
 module.exports._getRequestRejectionForTests = getRequestRejection;
 module.exports._resolveSafeDownloadDirForTests = resolveSafeDownloadDir;
diff --git a/src/screens/PlayerScreen.js b/src/screens/PlayerScreen.js
index 2a1055f..7977dc8 100644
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
 
     // Loading intro animations (pulse + controls � see effects below)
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
@@ -2167,6 +2187,7 @@ export default function PlayerScreen() {
 
                 // Pause torrent piece downloads to guarantee ZERO background internet data & ZERO disk storage usage
                 if (isLocalGatewayStreamUrl(activeUrl) && !trimModalOpenRef.current && !trimActiveRef.current) {
+                    gatewaySessionPausedRef.current = true;
                     pauseGatewaySession(activeUrl);
                 }
 
@@ -2175,6 +2196,7 @@ export default function PlayerScreen() {
                 backgroundGraceTimerRef.current = setTimeout(() => {
                     if (!trimModalOpenRef.current && !trimActiveRef.current) {
                         console.log('[PlayerScreen] Background grace period expired (10m), evicting gateway session');
+                        gatewaySessionPausedRef.current = false;
                         destroyGatewaySession(safeUrlRef.current);
                     }
                 }, 10 * 60 * 1000);
@@ -2200,6 +2222,7 @@ export default function PlayerScreen() {
 
                 // Resume gateway stream if local torrent
                 if (isLocalGatewayStreamUrl(activeUrl)) {
+                    gatewaySessionPausedRef.current = false;
                     resumeGatewaySession(activeUrl).catch(() => {});
                 }
 
@@ -2245,7 +2268,10 @@ export default function PlayerScreen() {
             // not rip the torrent session out from under the native trimmer.
             const unmountUrl = safeUrlRef.current;
             const unmountRouteId = routeIdRef.current;
-            if (!trimActiveRef.current && !externalPlayLaunchedRef.current) destroyGatewaySession(unmountUrl);
+            if (!trimActiveRef.current && !externalPlayLaunchedRef.current) {
+                gatewaySessionPausedRef.current = false;
+                destroyGatewaySession(unmountUrl);
+            }
             // FIX[1]: clear ALL timers on unmount � including errorDebounceRef
             // which was previously the only one not cleaned up.
             cancelErrorDebounce();
@@ -2327,9 +2353,10 @@ export default function PlayerScreen() {
         return unsubscribe;
     }, [navigation]);
 
-    // Inactivity gateway cleanup (20s pause grace before deselecting torrent pieces, 10m destroy)
+    // Inactivity gateway cleanup (60s pause grace before deselecting torrent pieces, 10m destroy)
     const prevIsPlayingForGatewayRef = useRef(isPlaying);
     const pauseGraceTimerRef = useRef(null);
+    const gatewaySessionPausedRef = useRef(false);
     useEffect(() => {
         const wasPlaying = prevIsPlayingForGatewayRef.current;
         prevIsPlayingForGatewayRef.current = isPlaying;
@@ -2342,11 +2369,15 @@ export default function PlayerScreen() {
             pauseGraceTimerRef.current = setTimeout(() => {
                 pauseGraceTimerRef.current = null;
                 if (!isPlayingRef.current && isMountedRef.current) {
+                    gatewaySessionPausedRef.current = true;
                     pauseGatewaySession(safeUrl);
                 }
-            }, 20_000);
+            }, 60_000);
             if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
-            inactivityTimerRef.current = setTimeout(() => destroyGatewaySession(safeUrl), 10 * 60 * 1000);
+            inactivityTimerRef.current = setTimeout(() => {
+                gatewaySessionPausedRef.current = false;
+                destroyGatewaySession(safeUrl);
+            }, 10 * 60 * 1000);
         } else if (isPlaying) {
             if (pauseGraceTimerRef.current) {
                 clearTimeout(pauseGraceTimerRef.current);
@@ -2356,7 +2387,8 @@ export default function PlayerScreen() {
                 clearTimeout(inactivityTimerRef.current);
                 inactivityTimerRef.current = null;
             }
-            if (!wasPlaying) {
+            if (!wasPlaying && gatewaySessionPausedRef.current) {
+                gatewaySessionPausedRef.current = false;
                 resumeGatewaySession(safeUrl).catch(() => {});
             }
         }
@@ -2943,6 +2975,11 @@ export default function PlayerScreen() {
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
@@ -3083,7 +3120,7 @@ export default function PlayerScreen() {
             : (savedPositionRef.current || 0);
 
         const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
-        if (!initialSeekDoneRef.current && effectiveDur > 0) {
+        if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current) {
             if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                 pendingResumeTargetRef.current = targetPos;
                 if (dur > 0 && isVlcSeekableRef.current !== false) {
@@ -3158,6 +3195,7 @@ export default function PlayerScreen() {
         if (Math.abs(ct - prevProgressPos) > 0.05) {
             lastProgressPositionRef.current = ct;
             lastProgressRealTimeMsRef.current = Date.now();
+            stallBufferHighWaterRef.current = 0;
             if (
                 (isStallBufferingRef.current ||
                     (overlayDismissedRef.current &&
@@ -3180,6 +3218,9 @@ export default function PlayerScreen() {
         // hundred ms on progressive/torrent streams during smooth playback).
         if (progressStepSec > 0.05 && progressStepSec < 2.5) {
             liveProgressStreakRef.current += 1;
+            if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100) {
+                lastBufferRateRef.current = 100;
+            }
         } else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {
             // Seek landing / time jump, or position frozen for real -> not live.
             liveProgressStreakRef.current = 0;
@@ -3460,11 +3501,11 @@ export default function PlayerScreen() {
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
 
@@ -3591,6 +3632,7 @@ export default function PlayerScreen() {
         if (overlayFallbackTimerRef.current) { clearTimeout(overlayFallbackTimerRef.current); overlayFallbackTimerRef.current = null; }
         if (overlayDismissTimerRef.current) { clearTimeout(overlayDismissTimerRef.current); overlayDismissTimerRef.current = null; }
         if (readyToPlayTimerRef.current) { clearTimeout(readyToPlayTimerRef.current); readyToPlayTimerRef.current = null; }
+        gatewaySessionPausedRef.current = false;
         destroyGatewaySession(safeUrl);
         setIsExiting(true);
         Animated.timing(exitOpacity, {
@@ -3808,6 +3850,7 @@ export default function PlayerScreen() {
                 if (newPlayableUrl) {
                     console.log('[PlayerScreen] Successfully refreshed stream URL:', newPlayableUrl);
                     if (safeUrl !== newPlayableUrl) {
+                        gatewaySessionPausedRef.current = false;
                         destroyGatewaySession(safeUrl);
                     }
                     prematureEndCountRef.current = 0;
@@ -3912,6 +3955,17 @@ export default function PlayerScreen() {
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
 
@@ -3997,6 +4051,28 @@ export default function PlayerScreen() {
         startErrorDebounce();
     }, [safeUrl, episodeKey, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons, resetInitialLoadState]);
 
+    const onVlcStopped = useCallback(() => {
+        if (
+            isClosingRef.current ||
+            isResolvingNextEpRef.current ||
+            !isPlayingRef.current ||
+            Boolean(autoNextCancelRef.current)
+        ) {
+            return;
+        }
+        const dur = getEffectiveDurationRef.current();
+        const ct = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
+        if (dur > 0 && ct >= Math.max(0, dur - 3)) {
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
@@ -4010,6 +4086,10 @@ export default function PlayerScreen() {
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
@@ -4092,6 +4172,7 @@ export default function PlayerScreen() {
         seekTargetRef.current = preservedStartPos > 0 ? preservedStartPos : 0;
         isSeekingRef.current = false;
         manualSeekPerformedRef.current = false;
+        gatewaySessionPausedRef.current = false;
         autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
         playbackRetryRef.current = NO_VLC_RETRY_STATE;
         prematureEndCountRef.current = 0;
@@ -4124,7 +4205,6 @@ export default function PlayerScreen() {
             isExiting,
             hasReceivedProgress: hasReceivedProgressRef.current,
             progressTicks: progressTicksRef.current,
-            nativeDuration: vlcNativeDurationRef.current,
         })) {
             return undefined;
         }
@@ -4147,7 +4227,6 @@ export default function PlayerScreen() {
                 isExiting,
                 hasReceivedProgress: hasReceivedProgressRef.current,
                 progressTicks: progressTicksRef.current,
-                nativeDuration: vlcNativeDurationRef.current,
             })) {
                 return;
             }
@@ -4200,70 +4279,97 @@ export default function PlayerScreen() {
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
-                        // Buffer is still actively filling � stay alive without remounting.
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
+                    // Buffer is making monotonic refill progress below ceiling � stay alive without remounting.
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
@@ -4276,6 +4382,15 @@ export default function PlayerScreen() {
             explicitStartConsumedRef.current = false;
         }
         initialSeekDoneRef.current = remountResumePos <= 2;
+        manualSeekPerformedRef.current = false;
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
@@ -4284,7 +4399,8 @@ export default function PlayerScreen() {
         setIsBuffering(true);
         setIsPlaying(true);
         setRetryKey((k) => k + 1);
-    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce]);
+    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce, refreshCurrentStream, route.params, addons]);
+    handleResumeStallRef.current = handleResumeStall;
 
     const startResumeStallWatchdog = useCallback(() => {
         if (resumeStallWatchdogRef.current) {
@@ -4505,6 +4621,7 @@ export default function PlayerScreen() {
         const target = clamp(base + deltaSec, 0, maxSeekTarget);
         const isBurstContinuation = pendingSeekTimerRef.current !== null || pendingSeekTargetRef.current !== null || isSeekingRef.current;
         manualSeekPerformedRef.current = true;
+        initialSeekDoneRef.current = true;
         pendingResumeTargetRef.current = 0;
         explicitStartTimeRef.current = null;
         explicitStartConsumedRef.current = true;
@@ -4863,6 +4980,7 @@ export default function PlayerScreen() {
         const maxSeekTarget = dur > 1 ? Math.max(0, dur - 1) : Math.max(0, dur - 0.25);
         const target = clamp(seconds, 0, maxSeekTarget);
         manualSeekPerformedRef.current = true;
+        initialSeekDoneRef.current = true;
         pendingResumeTargetRef.current = 0;
         explicitStartTimeRef.current = null;
         explicitStartConsumedRef.current = true;
@@ -5111,6 +5229,7 @@ export default function PlayerScreen() {
             clearTimeout(resumeStallWatchdogRef.current);
             resumeStallWatchdogRef.current = null;
         }
+        gatewaySessionPausedRef.current = false;
         destroyGatewaySession(safeUrl);
 
         // Animate exit to black, lock back to portrait + restore bars before navigating back
@@ -5222,6 +5341,7 @@ export default function PlayerScreen() {
                     // Keep the local gateway session alive for the external player rather than racing /api/destroy against /api/stream
                     externalPlayLaunchedRef.current = true;
                 } else if (isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl)) {
+                    gatewaySessionPausedRef.current = false;
                     destroyGatewaySession(safeUrl);
                 }
             }
@@ -5894,6 +6014,7 @@ export default function PlayerScreen() {
             isStreamSwitchPendingRef.current = true;
             setCanRevertPreviousStream(true);
             if (!isSameGatewayTorrentSession(safeUrl, streamUrl)) {
+                gatewaySessionPausedRef.current = false;
                 destroyGatewaySession(safeUrl);
             }
         }
@@ -5980,6 +6101,7 @@ export default function PlayerScreen() {
         }
         setProxiedStreamState({ rawKey: '', proxyUrl: '' });
         if (safeUrl && safeUrl !== snap.url && !isSameGatewayTorrentSession(safeUrl, snap.url)) {
+            gatewaySessionPausedRef.current = false;
             destroyGatewaySession(safeUrl);
         }
         const carryPos = Math.max(
@@ -6175,6 +6297,10 @@ export default function PlayerScreen() {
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
@@ -7199,6 +7325,13 @@ export default function PlayerScreen() {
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
@@ -7252,6 +7385,19 @@ export default function PlayerScreen() {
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
+        const active = Boolean((isPlaying || isDraggingTimeline) && isNetworkStream && !isClosingRef.current);
+        try { mod.setStreamingWifiLock(active); } catch (_) {}
+        return () => {
+            try { mod.setStreamingWifiLock(false); } catch (_) {}
+        };
+    }, [isPlaying, isDraggingTimeline, isNetworkStream]);
     const vlcSource = useMemo(() => {
         const vlcInitOptions = isLoopbackStream
             ? buildVlcInitOptions(activeHeaders, isNetworkStream, { isLocalhost: true, isLocalProxy })
@@ -7364,6 +7510,7 @@ export default function PlayerScreen() {
                             onLoad={onVlcLoad}
                             onProgress={onVlcProgress}
                             onBuffering={onVlcBuffer}
+                            onStopped={onVlcStopped}
                             onEnd={onVlcEnd}
                             onError={onVlcError}
                         />
diff --git a/src/screens/player/playerHelpers.js b/src/screens/player/playerHelpers.js
index 47a22d1..129510f 100644
--- a/src/screens/player/playerHelpers.js
+++ b/src/screens/player/playerHelpers.js
@@ -19,7 +19,7 @@ const TV_PROGRESS_THROTTLE_MS = 500;
 const MOBILE_PROGRESS_THROTTLE_MS = 250;
 const BUFFERING_DEBOUNCE_MS = 1500;
 const SEEK_COALESCE_DEBOUNCE_MS = 180;
-const SEEK_BUFFER_GRACE_MS = 450;
+const SEEK_BUFFER_GRACE_MS = 1200;
 const SEEK_SETTLE_TIMEOUT_MS = 5000;
 const POST_SEEK_STALL_COOLDOWN_MS = 12000;
 const PROGRESS_LIVENESS_WINDOW_MS = 1400;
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
 
@@ -113,14 +113,10 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
     const cookie = pick('cookie');
 
     const base = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
-    const loopbackNetworkCaching = isLocalProxy
-        ? (Platform.isTV ? '5000' : '4000')
-        : (Platform.isTV ? '3500' : '3000');
-    const loopbackFileCaching = isLocalProxy
-        ? (Platform.isTV ? '2500' : '2000')
-        : (Platform.isTV ? '2000' : '1500');
-    const loopbackPrefetchBuffer = isLocalProxy ? '16384' : '16384';
-    const loopbackPrefetchRead = isLocalProxy ? '1048576' : '1048576';
+    const loopbackNetworkCaching = Platform.isTV ? '4500' : '4000';
+    const loopbackFileCaching = Platform.isTV ? '2500' : '2000';
+    const loopbackPrefetchBuffer = '16384';
+    const loopbackPrefetchRead = '1048576';
 
     const options = isLocalhost
         ? base.map((opt) => {
@@ -145,6 +141,7 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
 
     if (isNetwork) {
         options.push('--http-reconnect');
+        options.push('--adaptive-logic=nearoptimal');
         // Native LocalStreamProxyModule injects upstream headers directly; avoid
         // sending external Referer/Cookie/User-Agent flags to loopback.
         if (!isLocalProxy) {
@@ -159,10 +156,6 @@ const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
         }
     }
 
-    // The VLC library has an off-by-one bug (it loops size-1 times) so the real
-    // last option is always dropped. This sacrificial entry keeps every option
-    // above effective without patching the library source.
-    options.push('--verbose=-1');
     return options;
 };
 
@@ -1090,7 +1083,10 @@ const getInitialConnectTimeoutMs = ({ isLocalFile = false, isGatewayUrl = false,
 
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
@@ -1103,14 +1099,77 @@ const shouldTriggerInitialConnectTimeout = ({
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
@@ -1180,4 +1239,5 @@ export {
     INITIAL_PROXY_FALLBACK_MS,
     getInitialConnectTimeoutMs,
     shouldTriggerInitialConnectTimeout,
+    evaluateStallRecoveryAction,
 };
```
