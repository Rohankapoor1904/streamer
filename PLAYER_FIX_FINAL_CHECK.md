# Playback Fix Follow-Up Verification (`PLAYER_FIX_FINAL_CHECK.md`)

## Summary of Follow-Up Fixes Applied
1. **`LocalStreamProxyModule.kt`**:
   - Added separate `val parallelCancel = AtomicBoolean(false)` and `parentCancelled = cancelled` on the fast-path `streamParallelChunks(...)` call (`proxyStreamRequestInner`) so `429`/`403`/`503` fallback cleanly reaches `streamSingleRangeFallback(...)`.
   - Scoped the first `outLength` branch to `status == 206 && totalLength > 0 && expectedRequestedLen > 0` so non-Range `200 OK` responses are not truncated to `totalLength - reqStart`.
   - Hardened `isLikelyHlsUrl` to match both `.m3u8` and `/playlist\b` URL paths (case-insensitive) via `encodedPath`.
   - Replaced detached `computeIfAbsent` + `remove` on `activeLargeStreams` with atomic `activeLargeStreams.compute(entry.id)` on both insertion/pruning and `finally` cleanup.
2. **`src/screens/PlayerScreen.js`**:
   - Guarded `onVlcStopped` against active `autoNextCancelRef.current` countdowns and legitimate near-EOF (`dur > 0 && ct >= Math.max(0, dur - 3)`).
   - **Checked `autoRefreshCountRef` in `refreshCurrentStream` (`lines 3676-3692`)**: `refreshCurrentStream(force = false)` only increments `autoRefreshCountRef.current` inside `if (!force)`. Because `handleResumeStall` invokes `refreshCurrentStream(true)` (`force = true`), removing line `4323` would drop the increment completely and allow unbounded retries. `autoRefreshCountRef.current += 1;` at line `4323` was verified necessary and kept.
3. **`scripts/patch-vlc.js` + `ReactVlcPlayerView.java`**:
   - Guarded `vlcOut.setVideoSurface(...)` and `vlcOut.attachViews(onNewVideoLayoutListener)` inside `onHostResume()` with `!vlcOut.areViewsAttached() && getSurfaceTexture() != null`, added `targetHostResumePrevPatched` matching so existing patched files update cleanly, and re-ran `node scripts/patch-vlc.js`.

---

## Verification Command Outputs

### 1. `node scripts/patch-vlc.js` (`EXIT_CODE=0`)
```text
ReactVlcPlayerViewManager.java already patched or target not found
Successfully patched ReactVlcPlayerView.java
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

### 4. `npm test` (`EXIT_CODE=0` on clean run)
> Note: An initial concurrent test run hit a 5000 ms cold-require timeout in `__tests__/unit/uiScreensFixes.test.js` (`SettingsScreen`, 46.594 s, 107/108 suites); the clean run immediately afterward passed all suites in 20.05 s.

```text
Test Suites: 108 passed, 108 total
Tests:       1054 passed, 1054 total
Snapshots:   0 total
Time:        20.05 s, estimated 44 s
Ran all test suites.
Force exiting Jest: Have you considered using `--detectOpenHandles` to detect async operations that kept running after all tests finished?
```

### 5. `cd android && .\gradlew.bat :app:compileDebugKotlin :app:compileDebugJavaWithJavac --no-daemon` (`EXIT_CODE=0`)
```text
> Task :react-native-vlc-media-player:preBuild UP-TO-DATE
> Task :react-native-vlc-media-player:preDebugBuild UP-TO-DATE
> Task :react-native-vlc-media-player:writeDebugAarMetadata UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugResValues UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugResources UP-TO-DATE
> Task :react-native-vlc-media-player:packageDebugResources UP-TO-DATE
> Task :react-native-vlc-media-player:extractDeepLinksDebug UP-TO-DATE
> Task :react-native-vlc-media-player:processDebugManifest UP-TO-DATE
> Task :react-native-vlc-media-player:compileDebugLibraryResources UP-TO-DATE
> Task :react-native-vlc-media-player:parseDebugLocalResources UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugRFile UP-TO-DATE
> Task :react-native-vlc-media-player:generateDebugBuildConfig UP-TO-DATE
> Task :react-native-vlc-media-player:javaPreCompileDebug UP-TO-DATE
> Task :react-native-async-storage_async-storage:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-vector-icons:compileDebugJavaWithJavac UP-TO-DATE
> Task :notifee_react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :ffmpeg-kit-react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-safe-area-context:compileDebugKotlin UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:compileDebugKotlin UP-TO-DATE
> Task :react-native-webview:compileDebugKotlin UP-TO-DATE
> Task :react-native-gesture-handler:compileDebugKotlin UP-TO-DATE
> Task :react-native-safe-area-context:compileDebugJavaWithJavac UP-TO-DATE
> Task :preeternal_react-native-cookie-manager:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo-modules-core:compileDebugKotlin UP-TO-DATE
> Task :react-native-webview:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-gesture-handler:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo-modules-core:compileDebugJavaWithJavac UP-TO-DATE
> Task :shopify_flash-list:compileDebugKotlin UP-TO-DATE
> Task :react-native-screens:compileDebugKotlin UP-TO-DATE
> Task :shopify_flash-list:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-screens:compileDebugJavaWithJavac UP-TO-DATE
> Task :nodejs-mobile-react-native:compileDebugJavaWithJavac UP-TO-DATE
> Task :expo-constants:compileDebugKotlin UP-TO-DATE
> Task :expo-constants:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-vlc-media-player:compileDebugJavaWithJavac
> Task :expo:compileDebugKotlin UP-TO-DATE
> Task :expo:compileDebugJavaWithJavac UP-TO-DATE
> Task :react-native-vlc-media-player:bundleLibCompileToJarDebug
> Task :app:compileDebugKotlin
w: file:///D:/streamer/adm/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt:2008:18 This declaration overrides a deprecated member but is not marked as deprecated itself. Add the '@Deprecated' annotation or suppress the diagnostic.
> Task :app:compileDebugJavaWithJavac
BUILD SUCCESSFUL in 2m 4s
254 actionable tasks: 6 executed, 248 up-to-date
```

---

## Follow-Up Pass Unified Diffs

### `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`
```diff
diff --git a/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt b/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
index 4e17d83..ccb406b 100644
--- a/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
+++ b/android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
@@ -583,8 +583,9 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
     }
 
     private fun isLikelyHlsUrl(url: String): Boolean {
-        val path = url.substringBefore('?').lowercase(Locale.US)
-        return path.endsWith(".m3u8")
+        val cleanUrl = url.substringBefore('?').substringBefore('#')
+        val path = (url.toHttpUrlOrNull()?.encodedPath ?: cleanUrl).lowercase(Locale.US)
+        return path.endsWith(".m3u8") || Regex("""(?:^|/)playlist\b""").containsMatchIn(path)
     }
 
     private fun isHlsManifestResponse(finalUrl: HttpUrl, contentType: String): Boolean {
@@ -963,29 +964,28 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
             Long.MAX_VALUE
         }
         val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
-        val handles = if (isLargeStreamRequest) {
-            activeLargeStreams.computeIfAbsent(entry.id) { mutableListOf() }
-        } else {
-            null
-        }
-        if (handles != null) {
+        if (isLargeStreamRequest) {
             val nowNs = System.nanoTime()
-            synchronized(handles) {
-                val iter = handles.iterator()
-                while (iter.hasNext()) {
-                    val h = iter.next()
-                    if (h.cancelled.get()) {
-                        iter.remove()
-                    } else if (handles.size >= 2 && (nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
-                        h.cancelled.set(true)
-                        iter.remove()
+            activeLargeStreams.compute(entry.id) { _, existing ->
+                val list = existing ?: mutableListOf()
+                synchronized(list) {
+                    val iter = list.iterator()
+                    while (iter.hasNext()) {
+                        val h = iter.next()
+                        if (h.cancelled.get()) {
+                            iter.remove()
+                        } else if (list.size >= 2 && (nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
+                            h.cancelled.set(true)
+                            iter.remove()
+                        }
                     }
+                    while (list.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
+                        val oldest = list.removeAt(0)
+                        oldest.cancelled.set(true)
+                    }
+                    list.add(streamHandle)
                 }
-                while (handles.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
-                    val oldest = handles.removeAt(0)
-                    oldest.cancelled.set(true)
-                }
-                handles.add(streamHandle)
+                list
             }
         }
         try {
@@ -1002,11 +1002,12 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                 streamHandle = streamHandle
             )
         } finally {
-            if (handles != null) {
-                synchronized(handles) {
-                    handles.remove(streamHandle)
-                    if (handles.isEmpty()) {
-                        activeLargeStreams.remove(entry.id, handles)
+            if (isLargeStreamRequest) {
+                activeLargeStreams.compute(entry.id) { _, existing ->
+                    if (existing == null) return@compute null
+                    synchronized(existing) {
+                        existing.remove(streamHandle)
+                        if (existing.isEmpty()) null else existing
                     }
                 }
             }
@@ -1054,6 +1055,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     contentLength = remaining
                 )
                 touchClientWrite()
+                val parallelCancel = AtomicBoolean(false)
                 val parallelCursor = AtomicLong(reqStart)
                 val socketWriteFailed = AtomicBoolean(false)
                 try {
@@ -1064,7 +1066,8 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                         startPos = reqStart,
                         endInclusive = endInclusive,
                         urlState = urlState,
-                        cancelled = cancelled,
+                        cancelled = parallelCancel,
+                        parentCancelled = cancelled,
                         deliveredPos = parallelCursor,
                         socketWriteFailed = socketWriteFailed,
                         onBeforeFirstWrite = touchClientWrite,
@@ -1275,7 +1278,7 @@ class LocalStreamProxyModule(reactContext: ReactApplicationContext) :
                     urlState.boundedChunkBytes = respLen.coerceIn(FIRST_CHUNK_BYTES.toLong(), 8L * 1024L * 1024L)
                 }
                 val outLength = when {
-                    totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
+                    status == 206 && totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
                     status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
                     (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
                     rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
```

### `src/screens/PlayerScreen.js`
```diff
diff --git a/src/screens/PlayerScreen.js b/src/screens/PlayerScreen.js
index 2a66bc8..5d535fc 100644
--- a/src/screens/PlayerScreen.js
+++ b/src/screens/PlayerScreen.js
@@ -4038,7 +4038,17 @@ export default function PlayerScreen() {
     }, [safeUrl, episodeKey, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons, resetInitialLoadState]);
 
     const onVlcStopped = useCallback(() => {
-        if (isClosingRef.current || isResolvingNextEpRef.current || !isPlayingRef.current) {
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
             return;
         }
         console.warn('[PlayerScreen] VLC emitted Stopped unexpectedly while playing; recovering playback');
```

### `scripts/patch-vlc.js`
```diff
diff --git a/scripts/patch-vlc.js b/scripts/patch-vlc.js
index 6e664a1..bd1bd2a 100644
--- a/scripts/patch-vlc.js
+++ b/scripts/patch-vlc.js
@@ -218,7 +218,7 @@ if (fs.existsSync(viewPath)) {
         }
     }`;
 
-    const replacementHostResume = `    @Override
+    const targetHostResumePrevPatched = `    @Override
     public void onHostResume() {
         if (mMediaPlayer != null && isHostPaused) {
             try {
@@ -243,6 +243,29 @@ if (fs.existsSync(viewPath)) {
         }
     }`;
 
+    const replacementHostResume = `    @Override
+    public void onHostResume() {
+        if (mMediaPlayer != null && isHostPaused) {
+            try {
+                if (!mMediaPlayer.isReleased()) {
+                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
+                    if (!vlcOut.areViewsAttached() && getSurfaceTexture() != null) {
+                        vlcOut.setVideoSurface(getSurfaceTexture());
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
@@ -893,6 +916,9 @@ if (fs.existsSync(viewPath)) {
     if (content.includes(targetHostResume)) {
         content = content.replace(targetHostResume, replacementHostResume);
         updated = true;
+    } else if (content.includes(targetHostResumePrevPatched)) {
+        content = content.replace(targetHostResumePrevPatched, replacementHostResume);
+        updated = true;
     }
     if (content.includes(target4)) {
         content = content.replace(target4, replacement4);
```

---

## Final `onHostResume()` on Disk (`node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java:127-148`)
```java
    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isHostPaused) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached() && getSurfaceTexture() != null) {
                        vlcOut.setVideoSurface(getSurfaceTexture());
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
```
