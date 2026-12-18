# Video Playback Stalling & Infinite Loading State — Deep Read-Only Audit

**Repository Root:** `d:\streamer\adm` (workspace parent `d:\streamer` contains `adm/`, `vega-repo/`, `seekfix-backup-2026-11-27/`, `_quick_backup/`; git root is `d:\streamer\adm`).  
**Audit Scope:** Exact state on disk (including uncommitted working-tree edits in `PlayerScreen.js`, `playerHelpers.js`, `LocalStreamProxyModule.kt`, `ProviderHttpModule.kt`, `nodejs-assets/nodejs-project/torrent-gateway.js`, `BRAIN.md`, etc.).  
**Mode:** Strictly read-only. Zero existing source files modified.

---

## 1. Project & Dependency Snapshot

### 1.1 Architecture Overview (`BRAIN.md`, `package.json`, `app.json`)
- **App:** `adm` v`1.3.13` (React `19.1.0`, React Native `0.81.5`, Expo `~54.0.35`).
- **Media Player Engine:** Exclusively `react-native-vlc-media-player` (`^1.0.98`) backed by libVLC on Android/iOS (`src/screens/PlayerScreen.js`).
  - **`expo-av` `<Video>` fallback:** **Not found**. `expo-av` (`^16.0.8`) is imported solely for `Audio` (`Audio.setAudioModeAsync` in `App.js:68-76`, and audio ducking/playback helpers in `PlayerScreen.js`). No `<Video>` component or fallback player switcher exists anywhere in `src/` or `App.js`.
- **Android Local HTTP Stream Proxy:** `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt` bridges libVLC's header/socket limitations via `127.0.0.1:<ephemeralPort>/local-stream-proxy/<id>` using OkHttp + parallel Range workers.
- **Embedded BitTorrent Gateway:** `nodejs-assets/nodejs-project/torrent-gateway.js` running under `nodejs-mobile-react-native` (`^0.8.2`) via `nodejs-assets/nodejs-project/main.js` on `http://127.0.0.1:3045` (note legacy `:8888` references are rewritten to `:3045` in `continueWatching.js:40,452,487`).
- **Latest `BRAIN.md` Context (`BRAIN.md:5-60`):** Unreleased commits/working-tree edits through `2026-12-14` repeatedly tuned buffering thresholds, dead-socket remounts, `LocalStreamProxyModule` parallel upgrades/redirect URL persistence, and `torrent-gateway.js` dynamic read-ahead.

#### `package.json` (`adm/package.json:1-100`)
```json
{
  "name": "adm",
  "version": "1.3.13",
  "main": "index.js",
  "scripts": {
    "start": "expo start --tunnel",
    "android": "expo run:android",
    "ios": "expo run:ios",
    "web": "expo start --web",
    "start:expo": "expo start --tunnel",
    "start:lan": "expo start --lan",
    "setup:nodejs-assets": "pnpm --prefix nodejs-assets/nodejs-project install --ignore-scripts",
    "postinstall": "patch-package && node scripts/patch-vlc.js && node scripts/patch-nodejs-mobile.js && node scripts/setup-16kb-libnode.js && pnpm run setup:nodejs-assets",
    "start-streamer": "node torrent-streamer.js",
    "test": "jest --forceExit",
    "test:watch": "jest --watch",
    "test:coverage": "jest --coverage",
    "lint": "eslint .",
    "lint:fix": "eslint . --fix",
    "type-check": "tsc --noEmit",
    "type-check:watch": "tsc --noEmit --watch",
    "build:android": "eas build --platform android --profile production",
    "build:ios": "eas build --platform ios --profile production",
    "build:android:local": "cd android && ./gradlew assembleRelease && cd ..",
    "build:ios:local": "cd ios && xcodebuild -workspace ADM.xcworkspace -scheme ADM -configuration Release && cd ..",
    "analyze:bundle": "npx react-native-bundle-visualizer",
    "analyze:size": "node scripts/analyze-bundle-size.js",
    "release": "node scripts/publish_release.js",
    "release:ota": "node scripts/publish_release.js --ota-only",
    "release:dry": "node scripts/publish_release.js --dry-run",
    "optimize:images": "node scripts/optimize-images.js",
    "prebuild": "npm run lint && npm run test",
    "clean": "npm run clean:android && npm run clean:ios && npm run clean:cache",
    "clean:android": "cd android && ./gradlew clean && cd ..",
    "clean:ios": "cd ios && xcodebuild clean && rm -rf build && cd ..",
    "clean:cache": "rm -rf node_modules/.cache && npm start -- --reset-cache"
  },
  "dependencies": {
    "@babel/runtime": "^7.25.0",
    "@expo-google-fonts/inter": "^0.4.2",
    "@expo/vector-icons": "^15.0.3",
    "@notifee/react-native": "^9.1.8",
    "@preeternal/react-native-cookie-manager": "^6.4.0",
    "@react-native-async-storage/async-storage": "2.2.0",
    "@react-navigation/bottom-tabs": "^7.15.5",
    "@react-navigation/native": "^7.3.4",
    "@react-navigation/native-stack": "^7.17.6",
    "@shopify/flash-list": "^1.8.3",
    "axios": "^1.18.1",
    "babel-preset-expo": "~54.0.10",
    "buffer": "^6.0.3",
    "cheerio": "^1.2.0",
    "expo": "~54.0.35",
    "expo-av": "^16.0.8",
    "expo-brightness": "~14.0.8",
    "expo-build-properties": "~1.0.10",
    "expo-clipboard": "~8.0.8",
    "expo-constants": "~18.0.14",
    "expo-crypto": "~15.0.8",
    "expo-document-picker": "~14.0.8",
    "expo-file-system": "~19.0.21",
    "expo-font": "~14.0.12",
    "expo-image": "~3.0.11",
    "expo-intent-launcher": "~13.0.8",
    "expo-keep-awake": "~15.0.8",
    "expo-linear-gradient": "~15.0.8",
    "expo-media-library": "~18.2.1",
    "expo-navigation-bar": "~5.0.10",
    "expo-network": "~8.0.8",
    "expo-screen-orientation": "~9.0.9",
    "expo-sharing": "~14.0.8",
    "ffmpeg-kit-react-native": "6.0.2",
    "nodejs-mobile-react-native": "^0.8.2",
    "react": "19.1.0",
    "react-native": "0.81.5",
    "react-native-gesture-handler": "~2.28.0",
    "react-native-safe-area-context": "~5.6.0",
    "react-native-screens": "~4.16.0",
    "react-native-vlc-media-player": "^1.0.98",
    "react-native-webview": "^13.15.0"
  },
```

### 1.2 Patch Files Inventory (`patches/`, `nodejs-assets/.../patches/`, `scripts/patch-*.js`)
- `patches/expo-av*`: **Not found**.
- `patches/react-native-vlc-media-player*` (`.patch`): **Not found** as a `.patch` file; instead patched programmatically via `postinstall` (`scripts/patch-vlc.js`).
- **Patch File 1 — `patches/nodejs-mobile-react-native+0.8.2.patch` (lines 1–19):**
  Replaces deprecated `jcenter()` with `google()` / `mavenCentral()` and upgrades Android Gradle Plugin classpath from `2.2.3` to `8.1.0`.
```diff
diff --git a/node_modules/nodejs-mobile-react-native/android/build.gradle b/node_modules/nodejs-mobile-react-native/android/build.gradle
index c77e439..9074172 100644
--- a/node_modules/nodejs-mobile-react-native/android/build.gradle
+++ b/node_modules/nodejs-mobile-react-native/android/build.gradle
@@ -1,11 +1,12 @@
 
 buildscript {
     repositories {
-        jcenter()
+        google()
+        mavenCentral()
     }
 
     dependencies {
-        classpath 'com.android.tools.build:gradle:2.2.3'
+        classpath 'com.android.tools.build:gradle:8.1.0'
     }
 }
 
```
- **Patch File 2 — `nodejs-assets/nodejs-project/patches/webtorrent+1.9.7.patch` (lines 1–28):**
  Downgrades ES2020 `??` and `?.` syntax in `webtorrent@1.9.7` (`lib/file-stream.js`, `lib/torrent.js`) to `||` / `&&` so the embedded `nodejs-mobile` V8 runtime can parse `webtorrent`.
```diff
diff --git a/node_modules/webtorrent/lib/file-stream.js b/node_modules/webtorrent/lib/file-stream.js
index c344913..005e314 100644
--- a/node_modules/webtorrent/lib/file-stream.js
+++ b/node_modules/webtorrent/lib/file-stream.js
@@ -13,7 +13,7 @@ const debug = debugFactory('webtorrent:file-stream')
  */
 class FileStream extends Readable {
   constructor (file, opts) {
-    super(opts ?? {})
+    super(opts || {})
 
     this._torrent = file._torrent
 
diff --git a/node_modules/webtorrent/lib/torrent.js b/node_modules/webtorrent/lib/torrent.js
index cb51a12..750f76e 100644
--- a/node_modules/webtorrent/lib/torrent.js
+++ b/node_modules/webtorrent/lib/torrent.js
@@ -951,8 +951,8 @@ class Torrent extends EventEmitter {
   }
 
   removePeer (peer) {
-    const id = peer?.id || peer
-    if (peer && !peer.id) peer = this._peers?.[id]
+    const id = (peer && peer.id) || peer
+    if (peer && !peer.id) peer = this._peers && this._peers[id]
 
     if (!peer) return
     peer.destroy()
```
- **Postinstall Script 1 — `scripts/patch-vlc.js` (1041 lines):**
  Patches `node_modules/react-native-vlc-media-player/VLCPlayer.js`, `ReactVlcPlayerViewManager.java`, `ReactVlcPlayerView.java`, `VideoEventEmitter.java`, and iOS `RCTVLCPlayer.m`. Crucially, lines `110-142` fix the upstream off-by-one loop (`i < options.size() - 1` -> `i < options.size()`), meaning `--verbose=-1` appended in `playerHelpers.js:166` is **no longer dropped**:
```javascript
    const replacement1 = `            if (initOptions != null) {
                ArrayList options = initOptions.toArrayList();
                // Fixed off-by-one: was size-1, which silently dropped the last option
                for (int i = 0; i < options.size(); i++) {
                    String option = (String) options.get(i);
                    cOptions.add(option);
                }
            }`;
```
- **Postinstall Script 2 — `scripts/patch-nodejs-mobile.js` (110 lines):**
  Patches `nodejs-mobile-react-native/android/CMakeLists.txt` (16KB page-size alignment `-Wl,-z,max-page-size=16384`), `build.gradle` (`ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON`), and `rn-bridge.h` / `rn-bridge.cpp` / `native-lib.cpp` so `rn_bridge` native module registers cleanly via `napi_module_register`.

### 1.3 Recent Git History (`git -C adm log -n 10 --stat` filtered to player/stream/gateway)
Uncommitted working tree changes on top of `HEAD` (`8befee7`):
- Modified: `AGENTS.md`, `BRAIN.md`, `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`, `android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt`, `nodejs-assets/nodejs-project/torrent-gateway.js`, `src/components/ProviderSandboxHost.js`, `src/lib/sandbox/generated/sandboxRuntime.generated.js`, `src/lib/sandbox/runtime/sandboxDocument.ts`, `src/lib/sandbox/sandboxBridge.js`, `src/screens/PlayerScreen.js`, `src/screens/player/playerHelpers.js`, `src/utils/wafResolver.js`.
- Untracked: `__tests__/unit/playerAndSandboxConnectionResilience.test.js`.

Last 10 commits touching player, stream resolution, proxy, or torrent gateway:
1. `8befee7` (`2026-12-14`) — `fixed know issues and add more transtions and stabilty`: touched `ForegroundService.kt`, `LocalStreamProxyModule.kt`, `main.js`, `torrent-gateway.js`, `PlayerScreen.js`, `playerHelpers.js`, `usePlayerTracks.js`, `useVideoSettings.js`, `GatewayReady.js`, `addons.js`, `urlValidator.js`, `torrent-streamer.js`.
2. `6b1e472` (`2026-12-08`) — `fix some player issues`: touched `LocalStreamProxyModule.kt`, `PlayerScreen.js`.
3. `6b4ff1e` (`2026-12-06`) — `fixed issues in app and potential issues`: touched `LocalStreamProxyModule.kt`, `nodejs-assets/nodejs-project/sample-main.js`, `sample-package.json`, `torrent-gateway.js`, `PlayerScreen.js`, `nextEpisodeHelpers.js`, `playerHelpers.js`.
4. `48f2a3b` (`2026-12-06`) — `fixed next epriode issues`: touched `LocalStreamProxyModule.kt`, `scripts/patch-vlc.js`, `PlayerScreen.js`, `playerHelpers.js`, `playerStyles.js`, `useGatewayDeepScan.js`, `usePlayerSubtitles.js`, `usePlayerTracks.js`, `useVideoSettings.js`.
5. `beae36d` (`2026-12-06`) — `fixed some issues and fix player`: touched `torrent-gateway.js`, `PlayerScreen.js`, `nextEpisodeHelpers.js`, `playerHelpers.js`, `addons.js`, `torrent-streamer.js`.
6. `ce08fff` (`2026-12-05`) — `fixed some issues in app`: touched `LocalStreamProxyModule.kt`, `PlayerScreen.js`, `PlayerSubComponents.js`, `nextEpisodeHelpers.js`, `playerHelpers.js`, `playerStyles.js`, `useGatewayDeepScan.js`, `usePlayerSubtitles.js`, `useSleepTimer.js`, `streamPlayback.js`.
7. `9949d20` (`2026-12-04`) — `fix: harden player playback, dedupe gateway helpers, secure config/storage`: touched `PlayerScreen.js`, `playerHelpers.js`, `streamPlayback.js`.
8. `738db9f` (`2026-12-04`) — `fixed many issues and add stabilty`: touched `LocalStreamProxyModule.kt`, `torrent-gateway.js`, `scripts/patch-vlc.js`, `PlayerScreen.js`, `nextEpisodeHelpers.js`, `playerHelpers.js`, `usePlayerSubtitles.js`, `addons.js`, `localStreamProxy.js`.
9. `c68ea67` (`2026-12-01`) — `fixed starting transtion and theme and some other fixes`: touched `torrent-gateway.js`, `scripts/patch-vlc.js`, `PlayerScreen.js`, `PlayerSubComponents.js`, `playerHelpers.js`, `playerStyles.js`, `GatewayReady.js`, `addons.js`.
10. `89c640d` (`2026-11-25`) — `fix pottential issues in app`: touched `main.js`, `torrent-gateway.js`, `PlayerScreen.js`, `PlayerSubComponents.js`, `playerHelpers.js`, `playerStyles.js`, `sleepTimer.js`, `useGatewayDeepScan.js`, `usePlayerSubtitles.js`, `useSleepTimer.js`.

---

## 2. Player Screen, Hooks & State Machine (`src/`)

Files involved in video playback:
- `src/screens/PlayerScreen.js` (9577 lines) — primary playback screen, `<VlcPlayer>` mount, buffering/stall/error state machine, gestures/controls.
- `src/screens/player/playerHelpers.js` (1184 lines) — libVLC option builders, buffering/seek constants, `prepareGatewayTorrentStream`, `shouldShowMidPlayBuffering`, `shouldSuppressStallRecovery`, `decideVlcPlaybackRecovery`.
- `src/screens/player/usePlayerTracks.js` (198 lines) — audio & subtitle track coordinator (`vlcAudioTrackProp`, `audioUrl`, `syncLoadedTracks`).
- `src/screens/player/usePlayerSubtitles.js` (277 lines) — embedded/external subtitle management.
- `src/screens/player/useVideoSettings.js` (58 lines) — `contentFit` & playback speed persistence.
- `src/screens/player/useGatewayDeepScan.js` (84 lines) — `/api/status` file list poller for multi-file torrents.
- `node_modules/react-native-vlc-media-player/VLCPlayer.js` (308 lines) and Android native `ReactVlcPlayerView.java` (1200 lines).

### 2.1 Player Mount, Memoization & Props

#### `vlcSource` Memo & Mount Guard (`src/screens/PlayerScreen.js:7304-7344`)
```javascript
    const isVlcMounted = Boolean(VlcPlayer) && Boolean(safeUrl) && isReadyToPlay && Boolean(effectiveVlcUrl) && !isResolvingNextEp;

    const isNetworkStream = Boolean(audioUrl && !audioUrl.startsWith('file://') && !audioUrl.startsWith('/') && !audioUrl.startsWith('content://'));
    const isLocalUri = Boolean(audioUrl && (audioUrl.startsWith('file://') || audioUrl.startsWith('content://')));
    const isLocalProxy = isLocalProxyUrl(effectiveVlcUrl);
    const isLocalGateway = isLocalGatewayStreamUrl(effectiveVlcUrl);
    const isLoopbackStream = isLocalGateway || isLocalProxy || isLoopbackStreamUrl(effectiveVlcUrl);

    useEffect(() => {
        if (Platform.OS !== 'android') return undefined;
        const mod = NativeModules?.LocalStreamProxyModule;
        if (typeof mod?.setStreamingWifiLock !== 'function') return undefined;
        const active = Boolean(isPlaying && isNetworkStream && !isClosingRef.current);
        try { mod.setStreamingWifiLock(active); } catch (_) {}
        return () => {
            try { mod.setStreamingWifiLock(false); } catch (_) {}
        };
    }, [isPlaying, isNetworkStream]);
    const vlcSource = useMemo(() => {
        const vlcInitOptions = isLoopbackStream
            ? buildVlcInitOptions(activeHeaders, isNetworkStream, { isLocalhost: true, isLocalProxy })
            : buildVlcInitOptions(activeHeaders, isNetworkStream);
        const vlcSourceKey = `${effectiveVlcUrl || ''}|${isNetworkStream || isLocalUri ? 1 : 0}|${vlcInitOptions.join('\u0001')}`;
        if (!vlcSourceCacheRef.current || vlcSourceCacheRef.current.key !== vlcSourceKey) {
            vlcSourceCacheRef.current = {
                key: vlcSourceKey,
                value: {
                    uri: effectiveVlcUrl,
                    isNetwork: isNetworkStream || isLocalUri,
                    initType: 2,
                    initOptions: vlcInitOptions,
                },
            };
        }
        return vlcSourceCacheRef.current.value;
    }, [effectiveVlcUrl, isNetworkStream, isLocalUri, isLoopbackStream, isLocalProxy, headersSignature]);
```

#### Exact `<VlcPlayer>` JSX (`src/screens/PlayerScreen.js:7417-7443`)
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
                            onEnd={onVlcEnd}
                            onError={onVlcError}
                        />
                        </Animated.View>
                    </View>
                )}
```
- **Re-render / Reference Stability Check:** `vlcSource` is cached by `vlcSourceCacheRef` on `vlcSourceKey` (`PlayerScreen.js:7328-7341`), and `VLCPlayer.js:201-222` also caches `this._memoizedSrcPair` by `memoKey`. Thus normal state updates (`currentTime`, `isBuffering`, controls visibility) do **not** recreate `source` or `initOptions`. However:
  1. When `needsLocalProxy` resolves (async) or falls back after `proxyTimeoutMs`, `effectiveVlcUrl` changes from `""` -> proxy URL -> raw URL, which changes `VlcPlayer.key` and mounts/remounts native VLC.
  2. `<VlcPlayer>` omits `onStopped` and `onOpen` props (`PlayerScreen.js:7434-7440`), even though `VLCPlayer.js:128-133` handles native `onVideoStopped`!

### 2.2 VLC Options, Caching & Buffering Constants (`src/screens/player/playerHelpers.js:18-168`)
```javascript
const TV_PROGRESS_THROTTLE_MS = 500;
const MOBILE_PROGRESS_THROTTLE_MS = 250;
const BUFFERING_DEBOUNCE_MS = 1500;
const SEEK_COALESCE_DEBOUNCE_MS = 180;
const SEEK_BUFFER_GRACE_MS = 450;
const SEEK_SETTLE_TIMEOUT_MS = 5000;
const POST_SEEK_STALL_COOLDOWN_MS = 12000;
const PROGRESS_LIVENESS_WINDOW_MS = 1400;
const MINOR_BUFFER_DIP_THRESHOLD = 90;
const PLAYBACK_RETRY_RESET_MS = 60000;
// Minimum gap between setLastInteraction calls on TV (prevents cascade re-renders from
// rapid D-pad key repeats triggering the CONTROL_HIDE_MS effect chain repeatedly).
const TV_INTERACTION_DEBOUNCE_MS = 300;
const QUALITY_OPTIONS = ['Auto', '4K', '1080p', '720p', '480p'];
const CONTENT_FIT_MODES = ['contain', 'cover', 'fill', 'cinema'];
const CONTENT_FIT_LABELS = { contain: 'Fit', cover: 'Fill', fill: 'Stretch', cinema: '2.35:1' };
const EXTERNAL_PLAYER_PACKAGES = [
    'org.videolan.vlc',
    'com.mxtech.videoplayer.pro',
    'com.mxtech.videoplayer.ad',
];

// How long to wait before surfacing an error to the user.
// Initial load gets 10 s (gateway / torrent metadata time).
// Mid-play errors (stream was already running) get 20 s to self-recover.
const ERROR_DEBOUNCE_INITIAL_MS = 10000;
const ERROR_DEBOUNCE_MIDPLAY_MS = 20000;

// The cinematic intro (title/logo wipe over the backdrop) is the first thing
// the user sees when opening a video. Guarantee it a minimum showcase window (1400ms)
// before the overlay fades out to reveal playback, while also gating dismissal on
// first decoded frames and resume target arrival.
const MIN_OVERLAY_DISPLAY_MS = 1400;

// After the cinematic overlay fades out, VLC often still reports bufferRate < 100
// for another 1–3s while the video decoder warms up. Suppress the mid-play spinner
// during this window so users never see "title loading → round spinner → video".
const MIDPLAY_SPINNER_GRACE_MS = 2500;

// Default UA used when a stream does not carry its own User-Agent header.
const DEFAULT_VLC_USER_AGENT =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

// TV: skip the NDK mediacodec path - it is often blocklisted on Android TV
// devices and causes VLC to stall silently in decoder init, never firing
// onProgress. Use the JNI path + avcodec SW fallback which is universally
// available on TV SoCs. Remote streams use 8000ms network caching (matching
// Vega's minBufferMs: 8000 cushion) so minor CDN jitter never empties the
// read-ahead buffer. Aggressive frame-skipping / clock-jitter flags are omitted
// so variable-bitrate streams and seeks never drop keyframes.
const TV_VLC_OPTIONS = [
    '--codec=mediacodec_jni,avcodec,all',
    '--network-caching=8000',
    '--live-caching=8000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
// Remote streams use 8000ms network caching (matching Vega's minBufferMs: 8000 cushion);
// loopback proxy / local gateway streams tune caching to 3000-5000ms in buildVlcInitOptions
// to balance deep read-ahead against responsive HTTP Range seeks.
const MOBILE_VLC_OPTIONS = [
    '--codec=mediacodec_jni,mediacodec_ndk,all',
    '--network-caching=8000',
    '--live-caching=8000',
    '--file-caching=3000',
    '--prefetch-buffer-size=32768',
    '--prefetch-read-size=2097152',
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
        ? (Platform.isTV ? '5000' : '4000')
        : (Platform.isTV ? '3500' : '3000');
    const loopbackFileCaching = isLocalProxy
        ? (Platform.isTV ? '2500' : '2000')
        : (Platform.isTV ? '2000' : '1500');
    const loopbackPrefetchBuffer = isLocalProxy ? '16384' : '16384';
    const loopbackPrefetchRead = isLocalProxy ? '1048576' : '1048576';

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

    // The VLC library has an off-by-one bug (it loops size-1 times) so the real
    // last option is always dropped. This sacrificial entry keeps every option
    // above effective without patching the library source.
    options.push('--verbose=-1');
    return options;
};
```
Also `INITIAL_PROXY_FALLBACK_MS = 2500` (`playerHelpers.js:1080`) and initial-connect watchdog (`playerHelpers.js:1086-1113`):
```javascript
const INITIAL_PROXY_FALLBACK_MS = 2500;

/**
 * Computes the silent initial-connect watchdog timeout before escalating
 * a stalled initial load to recovery/retry.
 */
const getInitialConnectTimeoutMs = ({ isLocalFile = false, isGatewayUrl = false, isTV = false } = {}) => {
    if (isLocalFile) return 6000;
    if (isGatewayUrl) return isTV ? 28000 : 24000;
    return isTV ? 16000 : 12000;
};

/**
 * Returns true only when VLC has been actively attempting to start initial playback
 * with no metadata duration, no progress ticks, and no active error or switch lock.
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
    nativeDuration = 0,
} = {}) => {
    if (!showInitialLoad || overlayDismissed || !isReadyToPlay || !hasUrl || !isPlaying) return false;
    if (hasError || isResolvingNextEp || isExiting) return false;
    if (hasReceivedProgress || progressTicks > 0 || nativeDuration > 0) return false;
    return true;
};
```

### 2.3 Loading / Buffering State Machine & Every Transition

#### Core State & Refs (`PlayerScreen.js:829-843, 859-862, 1396, 1455-1474, 1628-1629, 2688-2691`)
```javascript
    // Playback state
    const [isPlaying, setIsPlaying] = useState(true);
    const isPlayingRef = useRef(isPlaying);
    isPlayingRef.current = isPlaying;
    const [isBuffering, setIsBuffering] = useState(true);
    const bufferingTimerRef = useRef(null);
    const lastBufferRateRef = useRef(100);
    const lastBufferEventMsRef = useRef(0);
    const playbackRetryRef = useRef(NO_VLC_RETRY_STATE);
    // SEEK FIX: mirrors of buffering state readable synchronously inside VLC
    // callbacks, used by the liveness-driven spinner dismissal in onVlcProgress.
    const isBufferingRef = useRef(true);
    const liveProgressStreakRef = useRef(0);
    useEffect(() => {
        isBufferingRef.current = isBuffering;
    }, [isBuffering]);
```
```javascript
    const isStallBufferingRef = useRef(false);
```
```javascript
    const hasReceivedProgressRef = useRef(false);
    const isFirstFrameRenderedRef = useRef(false);
    const overlayDismissedRef = useRef(false);
    const overlayDismissedAtRef = useRef(0);
    const overlayFallbackTimerRef = useRef(null);
    const overlayShownAtRef = useRef(Date.now());
    const overlayDismissTimerRef = useRef(null);
    const [showInitialLoad, setShowInitialLoad] = useState(true);
    const setInitialLoadComplete = useCallback((complete) => { setShowInitialLoad(!complete); }, []);
```
```javascript
    const [retryKey, setRetryKey] = useState(0);
    const [isReadyToPlay, setIsReadyToPlay] = useState(true);
```
```javascript
    const isInitialLoading = showInitialLoad;
    // Buffering spinner only shows when VLC actually signals buffer starvation, NOT on seeks
    const isMidPlayBuffering = isBuffering && !showInitialLoad;
    const isLoadingActive = (isInitialLoading || isMidPlayBuffering) && !errorMsg;
```

#### Exhaustive Map of Loading / Buffering / Playing Transitions in `PlayerScreen.js`
- `setIsBuffering(true)`:
  - Line `2227`: `playTargetEpisode` reset before mounting next episode.
  - Line `2418`: `selectFile` (torrent file switch).
  - Line `2918`: `dismissInitialOverlay` when `!(hasReceivedProgressRef.current || lastBufferRateRef.current >= 100)` (fallback dismiss before first progress tick!).
  - Line `3067`: `onVlcLoad` when `!overlayDismissedRef.current`.
  - Line `3557`: `onVlcBuffer` deferred timer when `shouldShowMidPlayBuffering(...)` returns `true`.
  - Line `3593`: `onVlcBuffer` during initial load while `buffering === true` (`normalizedBufferRate < 100`).
  - Line `3730`: `refreshCurrentStream` after locating candidate addons/providers.
  - Line `3936`: `onVlcError` mid-play if `(Date.now() - lastProgressRealTimeMsRef.current) >= 1500`.
  - Line `4001`: `onVlcError` initial auto-retry remount.
  - Line `4088`: `retryPlayback` manual retry.
  - Line `4225`: `audioUrl` change (language switch on same `safeUrl`).
  - Line `4234` & `4330`: `handleResumeStall` entry and forced remount.
  - Line `4400`: `stallInterval` after `stalledDurationMs >= 2500` and `(lastBufferRateRef.current < 100 || stalledDurationMs >= 4500)`.
  - Line `4460`: `togglePlayPause` on resume (350ms timer if `lastBufferRateRef.current < 100`).
  - Lines `6012, 6064, 6255, 6295, 6387`: stream switching / reverting handlers.
  - Lines `7188, 7232`: `onVlcEnd` repeat replay and premature-end recovery.
- `setIsBuffering(false)`:
  - Line `1807`: `startErrorDebounce` timeout when surfacing error card (`setErrorMsg`).
  - Line `2915` & `2947`: `dismissInitialOverlay` when `hasReceivedProgressRef.current || lastBufferRateRef.current >= 100`.
  - Line `2975`: `clearBufferingUi()` (called by `onVlcPlaying`, `onVlcProgress`, `onVlcBuffer` when `bufferRate >= 100`, `handleResumeStall` upon resumed progress).
  - Line `3578`: `onVlcBuffer` when `resumeStallWatchdogRef.current` is armed and `!buffering && !isStallBufferingRef.current`.
  - Line `3877`: `refreshCurrentStream` exit if progress already received.
  - Line `4444`: `togglePlayPause` when pausing.
  - Line `6895`: `handleClose`.
- `setShowInitialLoad(true/false)`:
  - `1474`: `setInitialLoadComplete` (`useCallback` helper, unused directly by callbacks).
  - `1548`: `setShowInitialLoad(true)` inside `resetInitialLoadState()`.
  - `2938, 2953`: `setShowInitialLoad(false)` inside `dismissInitialOverlay()`.
  - `6896`: `setShowInitialLoad(false)` inside `handleClose()`.

#### `dismissInitialOverlay` & `clearBufferingUi` (`PlayerScreen.js:2877-2976`)
```javascript
        // Guarantee the intro logo/title wipe a minimum showcase window (1400ms).
        // If VLC is ready sooner, defer the dismiss until the window elapses
        // instead of cutting the animation off before it was visible.
        const elapsed = Date.now() - overlayShownAtRef.current;
        const remaining = MIN_OVERLAY_DISPLAY_MS - elapsed;
        if (remaining > 0) {
            if (overlayDismissTimerRef.current) return; // dismissal already scheduled
            overlayDismissTimerRef.current = setTimeout(() => {
                overlayDismissTimerRef.current = null;
                dismissInitialOverlay();
            }, remaining + 20);
            return;
        }

        overlayDismissedRef.current = true;
        overlayDismissedAtRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();

        if (overlayDismissTimerRef.current) {
            clearTimeout(overlayDismissTimerRef.current);
            overlayDismissTimerRef.current = null;
        }
        if (overlayFallbackTimerRef.current) {
            clearTimeout(overlayFallbackTimerRef.current);
            overlayFallbackTimerRef.current = null;
        }

        // Guarantee playback is not left paused once the initial loader finishes
        if (appStateRef.current === 'active' && !isClosingRef.current && !isResolvingNextEpRef.current && !isPlayingRef.current) {
            isPlayingRef.current = true;
            setIsPlaying(true);
        }

        // Complete the title/logo wipe smoothly, then fade the overlay out natively
        progressAnim.stopAnimation();
        if (hasReceivedProgressRef.current || lastBufferRateRef.current >= 100) {
            setIsBuffering(false);
        } else {
            // Dismissed via fallback before frame 1 arrived — keep spinner active until first progress tick
            setIsBuffering(true);
        }

        Animated.parallel([
            Animated.timing(progressAnim, {
                toValue: 1,
                duration: 280,
                easing: Easing.out(Easing.ease),
                useNativeDriver: true,
            }),
            Animated.timing(overlayOpacity, {
                toValue: 0,
                duration: 350,
                delay: 80,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (!isMountedRef.current) return;
            if (finished && overlayDismissedRef.current) {
                setShowInitialLoad(false);
            }
        });

        // Hard safety net: ensure overlay is unmounted even if animation callback drops
        overlayDismissTimerRef.current = setTimeout(() => {
            overlayDismissTimerRef.current = null;
            if (!isMountedRef.current || !overlayDismissedRef.current) return;
            if (hasReceivedProgressRef.current || lastBufferRateRef.current >= 100) {
                setIsBuffering(false);
            }
            if (appStateRef.current === 'active' && !isClosingRef.current && !isResolvingNextEpRef.current && !isPlayingRef.current) {
                isPlayingRef.current = true;
                setIsPlaying(true);
            }
            setShowInitialLoad(false);
        }, 500);
    }, [progressAnim, overlayOpacity]);

    const clearBufferingUi = useCallback(() => {
        if (bufferingTimerRef.current) {
            clearTimeout(bufferingTimerRef.current);
            bufferingTimerRef.current = null;
        }
        isStallBufferingRef.current = false;
        // Native VLC frequently emits bufferRate < 100 (e.g. 85-95) without a
        // trailing 100 event when playback flows cleanly; clear stale low-water
        // state whenever buffering finishes or live progress confirms playback.
        lastBufferRateRef.current = 100;
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        if (pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }
        setIsBuffering(false);
    }, []);
```

### 2.4 All Player Callbacks (Verbatim)

#### `onVlcPlaying` (`src/screens/PlayerScreen.js:2978-3033`)
```javascript
    const onVlcPlaying = useCallback(() => {
        // Do NOT mark the first frame here. VLC fires onPlaying when the playback
        // clock starts (audio), which can be 0.5–2s before the first video frame
        // is decoded. Marking it here dismissed the cinematic overlay early and
        // exposed a blank surface plus the mid-play spinner. First-frame marking
        // lives in onVlcProgress where the position genuinely advances.
        cancelErrorDebounce();
        cancelAutoRetry();
        const nowPlayingMs = Date.now();
        lastProgressRealTimeMsRef.current = nowPlayingMs;
        lastBufferEventMsRef.current = nowPlayingMs;
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, nowPlayingMs);
        clearBufferingUi();
        // If VLC dropped the initial onLoad seek (or waited for playback clock start),
        // issue/re-issue the resume seek right as playback starts, respecting network cache delay.
        const resumeRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (
            !manualSeekPerformedRef.current &&
            pendingSeekTimerRef.current === null &&
            pendingResumeTargetRef.current > 10 &&
            vlcNativeDurationRef.current > 0 &&
            isVlcSeekableRef.current !== false &&
            lastProgressTimeRef.current < pendingResumeTargetRef.current - 15 &&
            resumeSeekAttemptsRef.current < 5 &&
            (Date.now() - lastResumeSeekMsRef.current) >= resumeRetryCooldownMs
        ) {
            const targetPos = pendingResumeTargetRef.current;
            seekSeqRef.current += 1;
            const ratio = computeVlcSeekRatio({
                targetSec: targetPos,
                nativeDuration: vlcNativeDurationRef.current,
                effectiveDuration: vlcNativeDurationRef.current,
                seq: seekSeqRef.current,
            });
            resumeSeekAttemptsRef.current += 1;
            lastResumeSeekMsRef.current = Date.now();
            initialSeekDoneRef.current = true;
            armSeekGuard(targetPos, lastProgressTimeRef.current || 0);
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
            }
            setCurrentTime(targetPos);
        }
        // Safety net: some VLC builds report "playing" but never emit progress.
        // Keep a fallback so the cinematic overlay can never get stuck on screen.
        if (!overlayDismissedRef.current && !overlayFallbackTimerRef.current) {
            const playingFallbackMs = isLocalFileRef.current ? 1500 : (Platform.isTV ? 12000 : 9000);
            overlayFallbackTimerRef.current = setTimeout(() => {
                overlayFallbackTimerRef.current = null;
                dismissInitialOverlay();
            }, playingFallbackMs);
        }
        if (hasLandedAtResumeTarget()) {
            dismissInitialOverlay();
        }
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, hasLandedAtResumeTarget, dismissInitialOverlay]);
```

#### `onVlcLoad` (`src/screens/PlayerScreen.js:3035-3137`)
```javascript
    const onVlcLoad = useCallback((meta) => {
        // FIX[7]: a fast error→load sequence (e.g. VLC re-probing) must cancel
        // any pending error debounce so the error card never flashes briefly.
        cancelErrorDebounce();
        cancelAutoRetry();
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
        if (typeof meta?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = meta.isSeekable;
        }
        const durMs = meta?.duration || 0;
        const dur = durMs / 1000; // VLC always reports duration in milliseconds
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
            setDuration(dur);
        } else if (metaDur > 0 && durationRef.current <= 0) {
            setDuration(metaDur);
        }
        const h = meta?.videoHeight || meta?.videoSize?.height || 0;
        const w = meta?.videoWidth || meta?.videoSize?.width || 0;
        if (h > 0 || w > 0) {
            setActiveVideoSize({ width: w, height: h });
            const stdH = standardHeight({ width: w, height: h });
            const finalHeight = stdH > 0 ? stdH : h;
            setActiveVideoHeight(finalHeight);
            console.log(`[PlayerScreen] onVlcLoad: Resolution ${w}x${h} classified as standard ${finalHeight}p`);
        }
        // Only keep initial loading visible if the overlay hasn't already been
        // dismissed. Without this guard, a late onLoad (fired after the first
        // progress tick) would re-enable the spinner while audio is already playing.
        if (!overlayDismissedRef.current) {
            setIsBuffering(true);
            // Start a wall-clock fallback from the moment metadata loads.
            // This is only a last-resort guard against a permanently stuck
            // overlay (e.g. a VLC build that never fires onBuffering or a
            // usable onProgress). Dismissing just 2s after metadata used to
            // reveal a blank player while VLC was still buffering/seeking to
            // the resume point — the overlay must stay until frames actually
            // render, which is handled by the gated dismiss paths above.
            if (!overlayFallbackTimerRef.current) {
                // TV hardware decoders and slower networks need more time;
                // local files open near-instantly so they use a short safety fallback.
                const loadFallbackMs = isLocalFileRef.current
                    ? 1500
                    : (Platform.isTV ? 12000 : 9000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, loadFallbackMs);
            }
        }
        const fitRestore = contentFitRestorePosRef.current;
        if (fitRestore && fitRestore.pos > 2 && Date.now() <= fitRestore.expiresAt) {
            contentFitRestorePosRef.current = { pos: 0, expiresAt: 0 };
            if (explicitStartTimeRef.current === null || explicitStartTimeRef.current === undefined) {
                explicitStartTimeRef.current = fitRestore.pos;
                explicitStartConsumedRef.current = false;
                savedPositionRef.current = fitRestore.pos;
                initialSeekDoneRef.current = false;
            }
        }
        const effectiveStartTime = resolveExplicitStartTime(
            explicitStartTimeRef.current,
            explicitStartConsumedRef.current,
            route.params?.startTime,
            startTime
        );
        const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
            ? effectiveStartTime
            : (savedPositionRef.current || 0);

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0) {
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcLoad: Seeked to saved progress ${targetPos}s`);
                } else {
                    // Defer actual native seek until libVLC reports a non-zero length
                    armSeekGuard(targetPos, 0);
                    resumeSeekAttemptsRef.current = 0;
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
            }
        }
        syncLoadedTracks(meta);
    }, [startTime, effectiveVlcUrl, safeUrl, cancelErrorDebounce, cancelAutoRetry, dismissInitialOverlay, settings, resolveMetaDurationSeconds, syncLoadedTracks]);
```

#### `onVlcProgress` (`src/screens/PlayerScreen.js:3140-3467`)
```javascript
    const onVlcProgress = useCallback((data) => {
        // Stream is delivering data — cancel any pending error debounce.
        cancelErrorDebounce();
        cancelAutoRetry();
        progressTicksRef.current += 1;

        // If playback is clearly running mid-video again (user seeked back
        // after the episode ended), abort any pending auto-next countdown.
        const liveDurSec = ((data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000)) / 1000;
        if (pendingSeekTimerRef.current === null && autoNextCancelRef.current && isSeekAwayFromEnd((data?.currentTime || 0) / 1000, liveDurSec)) {
            autoNextCancelRef.current();
        }

        const rawCtMs = Number(data?.currentTime);
        const ctMs = Number.isFinite(rawCtMs) && rawCtMs > 0 ? rawCtMs : 0;
        const durMs = (data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000);
        // VLC native layer always emits currentTime and duration in milliseconds.
        const ct = ctMs / 1000;
        const dur = durMs / 1000;
        // Guard against bogus ct <= 0 reset ticks from libVLC mid-playback or during a seek rebuffer.
        const priorLivePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (
            ct <= 0 &&
            hasReceivedProgressRef.current &&
            priorLivePos > 2 &&
            (!isSeekingRef.current || (seekTargetRef.current || 0) > 2)
        ) {
            if (dur > 0) {
                vlcNativeDurationRef.current = dur;
                vlcDurationRef.current = dur;
                setDuration(dur);
            }
            return;
        }
        const prevProgressPos = lastProgressPositionRef.current;
        const prevProgressTime = lastProgressTimeRef.current;

        const progressStepSec = ct - prevProgressPos;
        const lastAdvanceMs = lastProgressRealTimeMsRef.current;
        if (Math.abs(ct - prevProgressPos) > 0.05) {
            lastProgressPositionRef.current = ct;
            lastProgressRealTimeMsRef.current = Date.now();
            if (
                (isStallBufferingRef.current ||
                    (overlayDismissedRef.current &&
                        ct > prevProgressPos + 0.05 &&
                        (isBufferingRef.current || bufferingTimerRef.current))) &&
                !isSeekingRef.current &&
                pendingSeekTimerRef.current === null
            ) {
                clearBufferingUi();
            }
        }

        // SEEK FIX (sticky spinner): liveness-driven dismissal that runs BEFORE the
        // pending-seek / isSeeking early returns below. Previously those branches
        // returned early, so after a forward/rewind the spinner stayed on screen
        // for seconds while audio + video were clearly playing. Two consecutive
        // ticks advancing by a normal playback step (not a seek jump) prove
        // genuine playback -> hide spinner immediately without gating on
        // buffer-rate recency (native VLC can emit bufferRate < 100 every few
        // hundred ms on progressive/torrent streams during smooth playback).
        if (progressStepSec > 0.05 && progressStepSec < 2.5) {
            liveProgressStreakRef.current += 1;
            if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100) {
                lastBufferRateRef.current = 100;
            }
        } else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {
            // Seek landing / time jump, or position frozen for real -> not live.
            liveProgressStreakRef.current = 0;
        }
        if (
            overlayDismissedRef.current &&
            liveProgressStreakRef.current >= 2 &&
            (isBufferingRef.current || isStallBufferingRef.current || bufferingTimerRef.current)
        ) {
            clearBufferingUi();
        }

        // Immediate liveness mark: As soon as VLC emits progress (ct > 0 or ticks >= 2),
        // mark hasReceivedProgressRef = true immediately so error handlers know playback is active!
        if (ct > 0 || progressTicksRef.current >= 2) {
            hasReceivedProgressRef.current = true;
            isFirstFrameRenderedRef.current = true;
            isStreamSwitchPendingRef.current = false;
            playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
            if (ct > 2 || progressTicksRef.current >= 4) {
                autoRefreshCountRef.current = 0;
            }
            if (progressTicksRef.current >= 4 && prevStreamSnapshotRef.current) {
                prevStreamSnapshotRef.current = null;
                setCanRevertPreviousStream((prev) => (prev ? false : prev));
            }
        }
        if (typeof data?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = data.isSeekable;
        }
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
        }

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current) {
            const effectiveStartTime = resolveExplicitStartTime(
                explicitStartTimeRef.current,
                explicitStartConsumedRef.current,
                route.params?.startTime,
                startTime
            );
            const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || 0);
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcProgress: Seeked to saved progress ${targetPos}s`);
                } else {
                    armSeekGuard(targetPos, 0);
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            }
        }

        // Verify resume landing: if libVLC silently dropped an early seek and started
        // playing near 0:00, re-issue the seek now that native duration and decoder are active.
        const resumeProgressRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (!manualSeekPerformedRef.current && pendingSeekTimerRef.current === null && pendingResumeTargetRef.current > 10 && ct > 0) {
            const resumeTarget = pendingResumeTargetRef.current;
            if (ct >= resumeTarget - 15) {
                pendingResumeTargetRef.current = 0;
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            } else if (
                dur > 0 &&
                isVlcSeekableRef.current !== false &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - lastResumeSeekMsRef.current) >= resumeProgressRetryCooldownMs
            ) {
                seekSeqRef.current += 1;
                const retryRatio = computeVlcSeekRatio({
                    targetSec: resumeTarget,
                    nativeDuration: dur,
                    effectiveDuration: dur,
                    seq: seekSeqRef.current,
                });
                resumeSeekAttemptsRef.current += 1;
                lastResumeSeekMsRef.current = Date.now();
                armSeekGuard(resumeTarget, ct);
                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                    try { vlcPlayerRef.current.seek(retryRatio); } catch (_) {}
                }
                setCurrentTime(resumeTarget);
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        } else if (pendingResumeTargetRef.current > 0 && pendingResumeTargetRef.current <= 10 && initialSeekDoneRef.current && ct > 0) {
            pendingResumeTargetRef.current = 0;
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }
        if (initialSeekDoneRef.current && pendingResumeTargetRef.current <= 0 && explicitStartTimeRef.current !== null && ct > 0) {
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }

        if (pendingSeekTimerRef.current !== null) {
            // Seek debounce in progress — VLC hasn't received the seek command yet.
            // Discard progress ticks so UI stays locked at optimistic target.
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isDraggingTimelineRef.current) {
            // User is actively scrubbing the timeline: keep VLC's live progress ref
            // updated for accurate pre-seek startPos without overwriting drag preview.
            lastProgressTimeRef.current = ct;
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isSeekingRef.current) {
            // VLC is catching up to seekTargetRef — release promptly once it
            // lands on target or its preceding GOP keyframe so progress doesn't
            // freeze and snap back later, and buffering can dismiss when frames play.
            const elapsedSinceSeekMs = lastSeekIssuedMsRef.current > 0 ? (Date.now() - lastSeekIssuedMsRef.current) : 0;
            const arrival = evaluateSeekArrival({
                currentTime: ct,
                targetTime: seekTargetRef.current,
                startTime: seekStartPosRef.current || 0,
                elapsedSinceSeekMs,
                playbackRate: SPEED_OPTIONS[speedIndexRef.current] || 1,
            });

            if (arrival.arrived) {
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                lastProgressRealTimeMsRef.current = Date.now();
                clearBufferingUi();
                if (!isDraggingTimelineRef.current) {
                    setCurrentTime(ct);
                    lastProgressUpdateMsRef.current = Date.now();
                }
            } else {
                // Stale pre-seek position — discard to keep UI at optimistic value
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        }

        if (!overlayDismissedRef.current) {
            // VLC is delivering playback data — dismiss the initial loading overlay
            // immediately so video frames reveal without delaying while audio plays.
            if (progressTicksRef.current === 1 && !overlayFallbackTimerRef.current) {
                // FIX[9]: Local files don't suffer network/torrent startup stalls,
                // so cap the initial overlay fallback at 1200ms instead of 5s/8s.
                const progressFallbackMs = isLocalFileRef.current
                    ? 1200
                    : (Platform.isTV ? 8000 : 5000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, progressFallbackMs);
            }
            const isAwaitingResumeLanding = pendingResumeTargetRef.current > 10 &&
                ct < pendingResumeTargetRef.current - 15 &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - overlayShownAtRef.current) < 8000;
            if (
                !isAwaitingResumeLanding &&
                (
                    (ct > 0 && !isSeekingRef.current && hasLandedAtResumeTarget()) ||
                    (progressTicksRef.current >= 8 && ct > 0)
                )
            ) {
                dismissInitialOverlay();
            }
        } else {
            // Playback step forward in either direction (including after a rewind or
            // keyframe seek) proves audio & video frames are actively decoding, so clear
            // any sticky buffering spinner and cancel pending buffering timers.
            const isForwardStepAfterSeek = ct > prevProgressPos + 0.05 && (ct - prevProgressPos) < 3.0;
            if (ct > prevProgressTime + 0.05 || isForwardStepAfterSeek || (ct > prevProgressPos + 0.05 && data?.isPlaying !== false)) {
                clearBufferingUi();
            }
        }

        // Always keep the position ref in sync (used for seeking, saving, etc.)
        // This must happen every tick regardless of the throttle below.
        lastProgressTimeRef.current = ct;
        seekPositionRef.current = ct;
        if (prematureEndCountRef.current > 0 && progressTicksRef.current >= 15 && ct > lastPrematureEndCtRef.current + 15) {
            prematureEndCountRef.current = 0;
        }
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
        }

        // FIX[8]: if a previous error card was shown but the stream self-recovered
        // (e.g. HLS reconnected), automatically clear the error so playback
        // continues without requiring a manual Retry tap.
        if (errorMsgRef.current) {
            errorMsgRef.current = '';
            setErrorMsg('');
        }

        // Throttle React state updates: 500ms on TV, 250ms on Mobile when controls are visible.
        // VLC emits progress events 4-8x per second. Throttling prevents massive
        // JS thread re-render storms while keeping scrubber animation smooth.
        //
        // DRAG FIX: if the user is actively dragging the timeline, do NOT overwrite
        // currentTime with VLC's reported position — this causes the scrubber dot to
        // snap back to the real playback position mid-drag.
        const nowMs = Date.now();
        if (!isDraggingTimelineRef.current) {
            const isControlsOpen = isControlsVisibleRef.current;
            const baseThrottle = Platform.isTV ? TV_PROGRESS_THROTTLE_MS : MOBILE_PROGRESS_THROTTLE_MS;
            // Adaptive throttling:
            // When controls are visible, keep fast 250ms updates for buttery-smooth timeline scrubbing.
            // When controls are hidden (the vast majority of playback time), relax updates to 1000ms.
            // This slashes React tree re-renders by 75% (from 14,400 to ~3,600 renders/hour),
            // dramatically lowering CPU usage, preventing phone heating, and saving battery.
            const throttleMs = isControlsOpen ? baseThrottle : 1000;
            const shouldUpdate = nowMs - lastProgressUpdateMsRef.current >= throttleMs;
            if (shouldUpdate) {
                lastProgressUpdateMsRef.current = nowMs;
                setCurrentTime(ct);
                if (dur > 0) {
                    setDuration(dur);
                } else if (metaDur > 0 && durationRef.current <= 0) {
                    setDuration(metaDur);
                }
            }
        }

        // Trigger background next-episode prefetch from progress without adding
        // `currentTime` to a React useEffect dependency array.
        maybePrefetchNextEpisodeRef.current?.(ct);

        // Persist continue-watching position. Use setTimeout(0) to yield the JS
        // event loop so AsyncStorage I/O never blocks the progress callback, which
        // is critical on TV where memory pressure can make storage writes slow.
        if (routeId && !isResolvingNextEpRef.current && ct > 5 && (dur <= 0 || ct < dur - 8) && nowMs - lastSavedRef.current > 15000) {
            lastSavedRef.current = nowMs;
            setTimeout(() => {
                saveCurrentProgressRef.current?.(ct, dur, true);
            }, 0);
        }
    }, [routeId, safeUrl, effectiveVlcUrl, title, mediaTitle, poster, finalBackground, currentSeason, currentEpisode, isSeries, startTime, cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget, resolveMetaDurationSeconds]);
```

#### `onVlcBuffer` (`src/screens/PlayerScreen.js:3469-3594`)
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
        if (
            normalizedBufferRate > prevBufferRate ||
            (normalizedBufferRate !== prevBufferRate && prevBufferRate >= 100) ||
            normalizedBufferRate >= 100
        ) {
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

        // Once the overlay is dismissed, only show mid-play spinner if progress has
        // genuinely stalled (not while audio & video are advancing cleanly post-seek,
        // and not when bufferRate briefly flutters between 90-100 during playback).
        if (overlayDismissedRef.current) {
            if (!resumeStallWatchdogRef.current) {
                if (buffering) {
                    // FIX[9]: On local files, skip the first transient buffering event
                    // after mount/open (e.g. initial resume seek settle) and use a short
                    // debounce (180ms) on later events so genuine slow-storage stalls still
                    // surface without paying the full network BUFFERING_DEBOUNCE_MS.
                    if (isLocalFileRef.current && !localInitialBufferSkippedRef.current) {
                        localInitialBufferSkippedRef.current = true;
                        return;
                    }
                    // Ignore minor high-water dips (90-99%) while playback progress is advancing
                    // so isBuffering never toggles rapidly on normal cache jitter.
                    if (
                        normalizedBufferRate >= MINOR_BUFFER_DIP_THRESHOLD &&
                        (nowBufMs - lastProgressRealTimeMsRef.current) < 2500
                    ) {
                        return;
                    }
                    if (!bufferingTimerRef.current && pendingSeekTimerRef.current === null && !isSeekingRef.current) {
                        const sinceLastSeekMs = lastSeekIssuedMsRef.current > 0
                            ? Math.max(0, nowBufMs - lastSeekIssuedMsRef.current)
                            : Infinity;
                        if (sinceLastSeekMs < SEEK_BUFFER_GRACE_MS) {
                            return;
                        }
                        const bufferingDebounceMs = isLocalFileRef.current ? 180 : BUFFERING_DEBOUNCE_MS;
                        bufferingTimerRef.current = setTimeout(() => {
                            bufferingTimerRef.current = null;
                            if (shouldShowMidPlayBuffering({
                                overlayDismissed: overlayDismissedRef.current,
                                isBufferingSignal: lastBufferRateRef.current < 100,
                                lastBufferRate: lastBufferRateRef.current,
                                hasResumeWatchdog: Boolean(resumeStallWatchdogRef.current),
                                isSeeking: isSeekingRef.current,
                                pendingSeekActive: pendingSeekTimerRef.current !== null,
                                nowMs: Date.now(),
                                lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
                                isPlaying: isPlayingRef.current,
                                overlayDismissedAtMs: overlayDismissedAtRef.current,
                                postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS,
                            })) {
                                setIsBuffering(true);
                            }
                        }, bufferingDebounceMs);
                    }
                } else if (
                    isBufferingRef.current ||
                    isStallBufferingRef.current ||
                    bufferingTimerRef.current ||
                    pausedSeekBufferTimeoutRef.current
                ) {
                    clearBufferingUi();
                }
            } else if (!buffering && !isStallBufferingRef.current) {
                // SEEK FIX: buffer refilled while a resume watchdog is armed.
                // Drop the buffer-driven spinner now (the watchdog stays armed)
                // instead of leaving it on screen while playback is already
                // running. Stall-driven spinners are cleared by progress liveness.
                if (bufferingTimerRef.current) {
                    clearTimeout(bufferingTimerRef.current);
                    bufferingTimerRef.current = null;
                }
                setIsBuffering(false);
            }
            return;
        }

        // Buffer full (rate >= 100): VLC's decoder is ready or starting output.
        // Synchronize dismissal strictly with first rendered frame & resume target landing
        if (!buffering) {
            if (isFirstFrameRenderedRef.current && hasLandedAtResumeTarget()) {
                dismissInitialOverlay();
            }
            return;
        }

        // Still in initial load phase with buffer not full — keep spinner.
        setIsBuffering(true);
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget]);
```
- **Finding on `onBuffering`:** Native `ReactVlcPlayerView.java:277-282` fires `EVENT_ON_VIDEO_BUFFERING` on every libVLC `MediaPlayer.Event.Buffering` event with `bufferRate` (`0..100`). As noted in `PlayerScreen.js:2963-2965` and `3199-3201`, libVLC regularly emits `bufferRate < 100` (including repeated `0 -> 5 -> ...` or `85-95` jitter) without necessarily following with `100`!

#### `onVlcError` (`src/screens/PlayerScreen.js:3913-4033`)
```javascript
    const onVlcError = useCallback((errEvent) => {
        if (isClosingRef.current || isResolvingNextEpRef.current) {
            console.log('[PlayerScreen][EpisodeSwitch] Ignoring VLC error during teardown/transition', {
                episodeKey,
                isClosing: isClosingRef.current,
                isResolvingNextEp: isResolvingNextEpRef.current,
            });
            return;
        }
        const errSession = getGatewaySessionFromUrl(safeUrl);
        console.warn('[PlayerScreen][EpisodeSwitch] VLC playback error', {
            episodeKey,
            infoHash: errSession?.infoHash || null,
            fileIdx: errSession?.fileIdx ?? null,
            url: safeUrl,
            error: errEvent?.nativeEvent || errEvent || null,
        });
        // Stream has already delivered playback data — this is a mid-play warning/error, NOT an initial link failure!
        const hasStartedPlayback = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;

        if (hasStartedPlayback) {
            console.log('[PlayerScreen] onVlcError: Mid-play error detected, scheduling watchdog debounce');
            if ((Date.now() - lastProgressRealTimeMsRef.current) >= 1500) {
                setIsBuffering(true);
            }
            startErrorDebounce();
            const isLocalErrTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
            if (!isLocalErrTarget && !midPlayErrorRecoveryTimerRef.current) {
                const errorAtMs = Date.now();
                midPlayErrorRecoveryTimerRef.current = setTimeout(() => {
                    midPlayErrorRecoveryTimerRef.current = null;
                    if (!isMountedRef.current || isClosingRef.current || isResolvingNextEpRef.current) return;
                    if (lastProgressRealTimeMsRef.current < errorAtMs) {
                        handleResumeStallRef.current?.(true);
                    }
                }, 3500);
            }
            return;
        }

        const isLocalTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
        // Detect if this is a local gateway URL (127.0.0.1 / localhost / [::1]).
        const isGatewayUrl = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);

        // Silently retry transient connection failures before refreshing/surfacing an error card:
        // up to 5 attempts (5s apart) for local torrent gateway warm-up, and 2 attempts (2s apart)
        // for direct HTTP/HLS streams.
        const MAX_AUTO_RETRIES = isGatewayUrl ? 5 : 2;
        if (safeUrl && !isLocalTarget && !hasStartedPlayback && autoRetryCountRef.current < MAX_AUTO_RETRIES) {
            if (autoRetryTimerRef.current) return;
            autoRetryCountRef.current += 1;
            const attemptNum = autoRetryCountRef.current;

            if (isGatewayUrl) {
                // Proactively verify/restart gateway if it went down
                try {
                    const { verifyAndRestartPolling } = require('../utils/GatewayReady');
                    verifyAndRestartPolling().catch(() => {});
                } catch (_) {}
            }

            const retryDelayMs = isGatewayUrl ? 5000 : 2000;
            autoRetryTimerRef.current = setTimeout(() => {
                autoRetryTimerRef.current = null;
                if (!isMountedRef.current) return;
                console.log(`[PlayerScreen] Auto-retrying VLC stream connection (attempt ${attemptNum}/${MAX_AUTO_RETRIES})`);
                const carryPos = Math.max(
                    0,
                    seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || savedPositionRef.current || 0
                );
                // Full VLC remount — identical to what retryPlayback() does, preserving position if already progressed.
                resetInitialLoadState();
                if (Number.isFinite(carryPos) && carryPos > 2) {
                    savedPositionRef.current = carryPos;
                    explicitStartTimeRef.current = carryPos;
                    explicitStartConsumedRef.current = false;
                    initialSeekDoneRef.current = false;
                    pendingResumeTargetRef.current = carryPos;
                    seekPositionRef.current = carryPos;
                } else {
                    seekPositionRef.current = 0;
                }
                lastProgressTimeRef.current = 0;
                seekTargetRef.current = carryPos > 2 ? carryPos : 0;
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                setIsGatewayError(false);
                setErrorMsg('');
                setIsBuffering(true);
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
            }, retryDelayMs);
            return;
        }

        // If a server/quality switch never started playing after auto-retries,
        // automatically revert to the previous working stream at the preserved timestamp.
        if (isStreamSwitchPendingRef.current && !hasStartedPlayback && prevStreamSnapshotRef.current) {
            if (revertToPreviousStreamRef.current?.()) {
                return;
            }
        }

        // If the stream never started playing (e.g. expired direct link from Continue Watching),
        // automatically attempt to refresh the stream link from provider/addons (capped at MAX_AUTO_REFRESHES)!
        if (!isLocalTarget && !hasStartedPlayback && autoRefreshCountRef.current < MAX_AUTO_REFRESHES && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            cancelErrorDebounce();
            console.log(`[PlayerScreen] Initial stream failed/expired, attempting automatic stream refresh (${autoRefreshCountRef.current + 1}/${MAX_AUTO_REFRESHES})`);
            refreshCurrentStream().then((refreshed) => {
                if (!refreshed) {
                    startErrorDebounce();
                }
            }).catch(() => {
                startErrorDebounce();
            });
            return;
        }

        // Mid-play/initial errors get scheduled through the watchdog helper
        startErrorDebounce();
    }, [safeUrl, episodeKey, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons, resetInitialLoadState]);
```

#### `onVlcEnd` (`src/screens/PlayerScreen.js:7157-7302`)
```javascript
    const onVlcEnd = useCallback(() => {
        if (isClosingRef.current || isResolvingNextEpRef.current) return;
        // "End of Video" sleep timer wins over repeat mode (otherwise it loops all night).
        if (isRepeat && sleepTimerMinutes !== 'end') {
            // Replay from beginning: reset progress/seek/initial-seek state and remount VlcPlayer
            // because libVLC stops accepting seek(0) after EndReached and native setRepeatModifier is a no-op.
            cancelErrorDebounce();
            cancelAutoRetry();
            if (seekTimeoutRef.current) {
                clearTimeout(seekTimeoutRef.current);
                seekTimeoutRef.current = null;
            }
            if (pendingSeekTimerRef.current) {
                clearTimeout(pendingSeekTimerRef.current);
                pendingSeekTimerRef.current = null;
            }
            pendingSeekTargetRef.current = null;
            resetInitialLoadState();
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
            savedPositionRef.current = 0;
            initialSeekDoneRef.current = true;
            prematureEndCountRef.current = 0;
            lastPrematureEndCtRef.current = 0;
            lastProgressTimeRef.current = 0;
            lastProgressPositionRef.current = 0;
            lastProgressRealTimeMsRef.current = Date.now();
            seekPositionRef.current = 0;
            seekTargetRef.current = 0;
            isSeekingRef.current = false;
            setCurrentTime(0);
            setIsBuffering(true);
            isPlayingRef.current = true;
            setIsPlaying(true);
            setRetryKey((k) => k + 1);
            showQuickToast('Replaying video (Repeat mode)', 'repeat');
            return;
        }
        const dur = getEffectiveDurationRef.current();
        const ct = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0, currentTimeRef.current || 0);
        const isActiveNonEndSeek = (isSeekingRef.current || pendingSeekTimerRef.current !== null) &&
            (dur <= 0 || (seekTargetRef.current || 0) < Math.max(0, dur - 5));
        // A video is truly finished only if playback is near the end. When the
        // duration is unknown (dur <= 0 — common for progressive/partial streams
        // that never report a length), an onEnd after real playback is the real
        // end; treating it as premature caused a remount loop that never advanced
        // to the next episode.
        let isLegitimateEnd;
        if (isActiveNonEndSeek) {
            isLegitimateEnd = false;
        } else if (dur > 60) {
            isLegitimateEnd = ct >= dur - 30 || ct / dur >= 0.90;
        } else if (dur > 0) {
            isLegitimateEnd = ct >= Math.max(0, dur - 3) || ct / dur >= 0.90;
        } else {
            isLegitimateEnd = ct > 30;
        }

        if (!isLegitimateEnd) {
            prematureEndCountRef.current += 1;
            lastPrematureEndCtRef.current = ct;
            if (prematureEndCountRef.current > MAX_PREMATURE_END_RETRIES) {
                console.warn(`[PlayerScreen] onVlcEnd exceeded ${MAX_PREMATURE_END_RETRIES} premature end retries at ${ct}s of ${dur}s; escalating to playback error`);
                if (prematureEndTimerRef.current) {
                    clearTimeout(prematureEndTimerRef.current);
                    prematureEndTimerRef.current = null;
                }
                startErrorDebounce(500);
                return;
            }
            console.warn(`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`);
            if (routeId && ct > 2) {
                saveCurrentProgressRef.current?.(ct, dur);
            }
            // Immediately show buffering spinner so screen never freezes blankly
            setIsBuffering(true);
            const resumePos = ct > 2 ? ct : (savedPositionRef.current || 0);
            savedPositionRef.current = resumePos;
            if (resumePos > 2) {
                seekPositionRef.current = resumePos;
                explicitStartTimeRef.current = resumePos;
                explicitStartConsumedRef.current = false;
            } else if (explicitStartConsumedRef.current) {
                explicitStartTimeRef.current = 0;
                explicitStartConsumedRef.current = false;
            }
            initialSeekDoneRef.current = resumePos <= 2;
            if (isLocalGatewayStreamUrl(safeUrl)) {
                resumeGatewaySession(safeUrl).catch(() => {});
            }
            if (prematureEndTimerRef.current) {
                clearTimeout(prematureEndTimerRef.current);
            }
            prematureEndTimerRef.current = setTimeout(() => {
                prematureEndTimerRef.current = null;
                if (!isMountedRef.current) return;
                hasReceivedProgressRef.current = false;
                progressTicksRef.current = 0;
                vlcNativeDurationRef.current = 0;
                isFirstFrameRenderedRef.current = false;
                isSeekingRef.current = false;
                liveProgressStreakRef.current = 0;
                lastBufferRateRef.current = 100;
                setRetryKey((k) => k + 1);
            }, 1200);
            return;
        }
```
(Lines `7265-7302` finish `ContinueWatching` updates, `sleepTimerMinutes === 'end'`, and `beginAutoNext()`.)

- **`onPaused`, `onStopped`, `onOpen`, `onLoadStart`:** **Not passed** in `<VlcPlayer>` JSX (`PlayerScreen.js:7417-7443`), although `VLCPlayer.js:110-145, 228-242` wires them natively! Notice especially `VLCPlayer.js:128-133`:
```javascript
  _onStopped() {
    this.setNativeProps({ paused: true });
    if (this.props.onStopped) {
      this.props.onStopped();
    }
  }
```
When libVLC emits `MediaPlayer.Event.Stopped` (`ReactVlcPlayerView.java:283-286`), `VLCPlayer.js` sets native `paused: true`, leaving `PlayerScreen`'s JS `isPlaying` as `true`.

### 2.5 Side Effects, Watchdogs & Track Hooks (`PlayerScreen.js`, `usePlayerTracks.js`)

#### Initial-Connect Watchdog & `safeUrl` Reset (`PlayerScreen.js:4109-4197`)
```javascript
    useEffect(() => {
        if (!safeUrl && isResolvingNextEpRef.current) {
            return;
        }
        if (skipNextSafeUrlResetRef.current) {
            skipNextSafeUrlResetRef.current = false;
            return;
        }
        // Reset initial-frame loading gate when source URL changes.
        resetInitialLoadState();
        const preservedStartPos = (
            explicitStartTimeRef.current !== null &&
            !explicitStartConsumedRef.current &&
            explicitStartTimeRef.current > 2
        ) ? explicitStartTimeRef.current : 0;
        initialSeekDoneRef.current = preservedStartPos <= 2 && (
            explicitStartTimeRef.current === 0 ||
            (!explicitStartConsumedRef.current && explicitStartTimeRef.current === null && route.params?.startTime === 0)
        );
        pendingResumeTargetRef.current = preservedStartPos;
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = preservedStartPos > 0 ? preservedStartPos : 0;
        seekTargetRef.current = preservedStartPos > 0 ? preservedStartPos : 0;
        isSeekingRef.current = false;
        manualSeekPerformedRef.current = false;
        autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
        playbackRetryRef.current = NO_VLC_RETRY_STATE;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        exitProgressPersistedRef.current = false;
        errorMsgRef.current = '';
        setErrorMsg('');
        setIsGatewayError(false);
        setIsBuffering(Boolean(safeUrl));
        if (safeUrl && !isClosingRef.current && !isResolvingNextEpRef.current && appStateRef.current === 'active') {
            isPlayingRef.current = true;
            setIsPlaying(true);
        }
        cancelErrorDebounce();
        cancelAutoRetry();
    }, [safeUrl, cancelErrorDebounce, cancelAutoRetry]);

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
            nativeDuration: vlcNativeDurationRef.current,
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
                nativeDuration: vlcNativeDurationRef.current,
            })) {
                return;
            }
            console.warn(`[PlayerScreen] Initial connect timed out after ${timeoutMs}ms; escalating to stream recovery`);
            onVlcError();
        }, timeoutMs);
        return () => clearTimeout(watchdogTimer);
    }, [showInitialLoad, isReadyToPlay, effectiveVlcUrl, isPlaying, errorMsg, isResolvingNextEp, isExiting, safeUrl, retryKey, onVlcError]);
```

#### Mid-Play Stall Watchdog & `handleResumeStall` (`PlayerScreen.js:4232-4418`)
```javascript
    const handleResumeStall = useCallback((forceFullRemount = false) => {
        console.log(`[PlayerScreen] Resume stall detected (forceRemount=${forceFullRemount}), recovering playback...`);
        setIsBuffering(true);

        const isGatewayStream = isLocalGatewayStreamUrl(safeUrl);
        if (isGatewayStream) {
            resumeGatewaySession(safeUrl).catch(() => {});
        }

        const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;
        const stallRecoveryThresholdMs = isLocalFileRef.current ? 6000 : (Platform.isTV ? 20000 : 16000);

        if (!forceFullRemount) {
            // Never interrupt active libVLC downloads with a soft seek nudge (which flushes
            // libVLC's buffer and tears down the active HTTP socket). While bufferRate < 100
            // or buffer events are still advancing, let libVLC refill cleanly and only reload
            // if BOTH playback progress AND buffer refill stay completely frozen.
            const nowStallMs = Date.now();
            const sinceProgressMs = nowStallMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
            const lastBufMs = lastBufferEventMsRef.current > 0
                ? lastBufferEventMsRef.current
                : Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
            const sinceBufferMs = nowStallMs - lastBufMs;
            const bufferActivelyRefilling = lastBufferRateRef.current < 100 && sinceBufferMs < stallRecoveryThresholdMs;

            if (bufferActivelyRefilling || sinceProgressMs < stallRecoveryThresholdMs || sinceBufferMs < stallRecoveryThresholdMs) {
                const remainingProgressMs = Math.max(0, stallRecoveryThresholdMs - sinceProgressMs);
                const remainingBufferMs = Math.max(0, stallRecoveryThresholdMs - sinceBufferMs);
                const waitMs = Math.max(2500, Math.min(stallRecoveryThresholdMs, Math.max(remainingProgressMs, remainingBufferMs)));
                if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
                resumeStallWatchdogRef.current = setTimeout(() => {
                    resumeStallWatchdogRef.current = null;
                    if (!isMountedRef.current || !isPlayingRef.current) return;
                    const checkNowMs = Date.now();
                    const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
                    const checkSinceBufferMs = checkNowMs - (lastBufferEventMsRef.current || lastProgressRealTimeMsRef.current);
                    const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
                        checkSinceProgressMs < 2500;
                    if (hasAdvanced || checkSinceProgressMs < 2500) {
                        clearBufferingUi();
                        return;
                    }
                    if (lastBufferRateRef.current < 100 && checkSinceBufferMs < stallRecoveryThresholdMs) {
                        // Buffer is still actively filling — stay alive without remounting.
                        handleResumeStall(false);
                        return;
                    }
                    handleResumeStall(true);
                }, waitMs);
                return;
            }
        }

        // Socket is genuinely dead (both playback progress and buffer refill have been frozen
        // for the full sustained window): apply Vega's decidePlaybackError discipline so we
        // perform at most one controlled remount at the exact preserved timestamp per 60s
        // of stable playback, never looping infinitely on a dead stream.
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        const streamIdentity = effectiveVlcUrl || safeUrl;
        const recovery = decideVlcPlaybackRecovery(playbackRetryRef.current, streamIdentity, Date.now());
        if (recovery.action !== 'retry') {
            console.warn('[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error');
            startErrorDebounce(500);
            return;
        }
        playbackRetryRef.current = recovery.state;

        const remountResumePos = Math.max(
            0,
            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
        );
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
        lastSeekIssuedMsRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce]);
```
```javascript
    // Surfaces the buffering spinner after 2.5s of freeze, but treats the stream as alive
    // while bufferRate events are advancing — only triggers recovery when BOTH playback
    // progress and buffer refill are completely frozen for 16s (mobile) / 20s (TV).
    useEffect(() => {
        if (!isPlaying || isExiting) return;

        const startedAtMs = Date.now();
        lastProgressRealTimeMsRef.current = startedAtMs;
        lastBufferEventMsRef.current = startedAtMs;

        const stallInterval = setInterval(() => {
            const nowMs = Date.now();
            const stallGuardArgs = {
                isMounted: isMountedRef.current,
                overlayDismissed: overlayDismissedRef.current,
                isSeeking: isSeekingRef.current,
                pendingSeekActive: pendingSeekTimerRef.current !== null,
                isDraggingTimeline: isDraggingTimelineRef.current,
                isResolvingNextEp: isResolvingNextEpRef.current,
                trimActive: trimActiveRef.current,
                isPlaying,
                nowMs,
            };
            // Hard suppression (seeking, dragging, not playing...) - ignore entirely.
            if (shouldSuppressStallRecovery({ ...stallGuardArgs, lastSeekIssuedMs: 0 })) {
                lastProgressRealTimeMsRef.current = nowMs;
                lastBufferEventMsRef.current = nowMs;
                return;
            }
            const inPostSeekCooldown = shouldSuppressStallRecovery({
                ...stallGuardArgs,
                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
            });

            const stalledDurationMs = nowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
            const bufferFrozenMs = nowMs - Math.max(
                lastBufferEventMsRef.current || 0,
                lastProgressRealTimeMsRef.current,
                lastSeekIssuedMsRef.current || 0
            );
            const recoveryThresholdMs = isLocalFileRef.current ? 6000 : (Platform.isTV ? 20000 : 16000);

            if (stalledDurationMs >= 2500 && (lastBufferRateRef.current < 100 || stalledDurationMs >= 4500)) {
                if (!isStallBufferingRef.current) {
                    isStallBufferingRef.current = true;
                    setIsBuffering(true);
                }

                if (
                    !inPostSeekCooldown &&
                    !resumeStallWatchdogRef.current &&
                    stalledDurationMs >= recoveryThresholdMs &&
                    bufferFrozenMs >= recoveryThresholdMs
                ) {
                    resumeWatchdogStartTimeRef.current = nowMs;
                    handleResumeStall(false);
                }
            }
        }, 1000);

        return () => {
            clearInterval(stallInterval);
        };
    }, [isPlaying, isExiting, handleResumeStall]);
```

#### Torrent Gateway Pause/Resume Lifecycle (`PlayerScreen.js:2350-2384`)
```javascript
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
            }, 20_000);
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

#### Audio Language Switch (`PlayerScreen.js:4203-4228`) & `usePlayerTracks.js` (`113-179`)
```javascript
    useEffect(() => {
        const safeUrlChanged = prevSafeUrlForAudioRef.current !== safeUrl;
        prevSafeUrlForAudioRef.current = safeUrl;
        if (prevAudioUrlRef.current === audioUrl) return;
        prevAudioUrlRef.current = audioUrl;
        if (safeUrlChanged) return;

        const resumePos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || 0);
        if (resumePos > 2) {
            savedPositionRef.current = resumePos;
            initialSeekDoneRef.current = false;
            explicitStartTimeRef.current = resumePos;
            explicitStartConsumedRef.current = false;
            if (route.params?.startTime !== undefined) {
                navigation.setParams({ startTime: resumePos });
            }
        }
        resetInitialLoadState();
        lastProgressTimeRef.current = 0;
        isSeekingRef.current = false;
        autoRetryCountRef.current = 0;
        setErrorMsg('');
        setIsBuffering(true);
        cancelErrorDebounce();
        cancelAutoRetry();
    }, [audioUrl, safeUrl, resetInitialLoadState, route.params?.startTime, navigation, cancelErrorDebounce, cancelAutoRetry]);
```

#### Progress Saving
Progress persistence runs inline inside throttled `onVlcProgress` every 15s via `setTimeout(() => saveCurrentProgressRef.current?.(ct, dur, true), 0)` (`PlayerScreen.js:3461-3466`) and on navigation `beforeRemove` (`PlayerScreen.js:2324-2345`).

#### Auto-Hide Controls Dependency on `isBuffering` (`PlayerScreen.js:2630-2681`)
`isBuffering` is included in the `controlHideTimerRef` effect dependencies (`2650, 2678`), keeping the HUD open while buffering, and `lastInteraction` uses `TV_INTERACTION_DEBOUNCE_MS = 300`.

---

## 3. Stream Resolution, Headers & Debrid / Addon Pipeline (`src/`)

### 3.1 Addon / Debrid Resolution (`src/utils/addons.js`, `StreamListScreen.js`, `InlineStreamList.js`, `continueWatching.js`)
Real-Debrid, AllDebrid, and Premiumize streams arrive pre-resolved via Stremio addons (`urlValidator.js:26-29` whitelists `'real-debrid.com'`, `'alldebrid.com'`, `'premiumize.me'`) or provider modules (`ExtensionManager.js`, `ProviderManager.js`).

#### Stremio Addon Mapping (`src/utils/addons.js:540-583`)
```javascript
                        ...stream,
                        url: isMagnet ? null : url,
                        isTorrent: true,
                        infoHash,
                        fileIdx: stream.fileIdx,
                        trackers,
                    });
                } else if (url) {
                    url = rewriteLoopbackStreamUrl(url, gatewayHost);
                    parsedStreams.push({ ...stream, url, isTorrent: false });
                }
            });

            // Tag every playable stream with the addon name so the UI can tab/filter them.
            const mappedStreams = parsedStreams.map((stream, idx) => ({
                ...stream,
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
            }));
```
Notice `addons.js` **never promotes `stream.behaviorHints?.proxyHeaders?.request` to `stream.headers`**, yet:
- `StreamListScreen.js:1256` passes `headers: stream.headers || null` to `Player`,
- `InlineStreamList.js:486` passes `headers: stream.headers || null` to `Player`,
- `PlayerScreen.js:269` initializes `activeHeaders` from `route.params?.headers || null`,
- whereas `continueWatching.js:477` explicitly checks `headers: bestStream.behaviorHints?.proxyHeaders?.request || item.headers || null`!

### 3.2 Scraper Providers & Jar Cookies (`src/utils/ProviderManager.js:817-854`)
```javascript
      const parsedStreams = this.requireArray(streams, providerValue, 'getStream');
      await ensureJarHydrated(author);
      return this.withJarCookies(author, parsedStreams);
...
  withJarCookies(author, streams) {
    if (!Array.isArray(streams)) return [];
    return streams.map(stream => {
      const headers =
        stream.headers && typeof stream.headers === 'object'
          ? stream.headers
          : {};
      const candidateUrl = stream?.link || stream?.url || stream?.file || stream?.stream || '';
      if (
        !/^https?:/i.test(candidateUrl) ||
        Object.keys(headers).some(k => k.toLowerCase() === 'cookie')
      ) {
        return stream;
      }
      const cookie = getJarCookieHeader(author, candidateUrl);
      return cookie
        ? { ...stream, headers: { ...headers, Cookie: cookie } }
        : stream;
    });
  }
```

### 3.3 Torrent Gateway URL Readiness & Prewarm (`src/screens/player/playerHelpers.js:524-635`)
```javascript
const prepareGatewayTorrentStream = async (
    rawUrl,
    {
        prewarmUrl = null,
        season = null,
        episode = null,
        signal = null,
        timeoutMs = 12000,
        zeroPeerTimeoutMs = 0,
        pollIntervalMs = 250,
    } = {}
) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) {
        return { ok: true, ready: true, url: rawUrl, infoHash: null, fileIdx: null };
    }
    if (signal?.aborted) {
        return { ok: false, ready: false, url: rawUrl, reason: 'aborted', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }
    ...
    // 1. Verify the local gateway HTTP server is healthy (and restart polling if needed).
    let healthOk = false;
    try {
        const hRes = await fetchWithTimeout(`${session.origin}/api/health`, 2000);
        healthOk = Boolean(hRes && hRes.ok);
    } catch (_) {
        healthOk = false;
    }

    if (!healthOk && !signal?.aborted) {
        try {
            const { verifyAndRestartPolling, waitForGatewayReady } = require('../../utils/GatewayReady');
            await verifyAndRestartPolling();
            healthOk = Boolean(await waitForGatewayReady(Math.min(10000, timeoutMs)));
        } catch (_) {
            healthOk = false;
        }
        ...
    }
    if (!healthOk) {
        return { ok: false, ready: false, url: rawUrl, reason: 'gateway-offline', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }

    // 2. Pre-warm the torrent session AFTER previous teardown.
    const effectivePrewarmUrl = prewarmUrl || rawUrl.replace('/api/stream?', '/api/prewarm?');
    try {
        await fetchWithTimeout(effectivePrewarmUrl, 3000);
    } catch (_) {}
```

### 3.4 Local Stream Proxy JS Bridge vs `PlayerScreen.js` (`src/utils/localStreamProxy.js` vs `PlayerScreen.js:1164-1226`)

#### `src/utils/localStreamProxy.js:1-47`
```javascript
import { NativeModules, Platform } from 'react-native';

const PROXY_PATH_SEGMENT = '/local-stream-proxy/';

export const isLocalProxyUrl = (rawUrl) =>
  typeof rawUrl === 'string' && rawUrl.includes(PROXY_PATH_SEGMENT);

const shouldProxyUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Already proxied, loopback (torrent gateway), or playlist manifest (relative segments).
  if (isLocalProxyUrl(trimmed)) return false;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(trimmed)) return false;
  if (/\.m3u8(?:$|\?)|\.mpd(?:$|\?)|\/playlist\b/i.test(trimmed)) return false;
  return true;
};

export const registerProxiedStream = async (url, headers = null) => {
  if (Platform.OS !== 'android' || !shouldProxyUrl(url)) {
    return url;
  }
  const mod = NativeModules?.LocalStreamProxyModule;
  if (!mod || typeof mod.registerStream !== 'function') {
    return url;
  }
  try {
    const cleanHeaders = headers && typeof headers === 'object' ? headers : null;
    const proxied = await mod.registerStream(url, cleanHeaders);
    return typeof proxied === 'string' && proxied ? proxied : url;
  } catch (_) {
    return url;
  }
};
```

#### `PlayerScreen.js:1164-1226`
```javascript
    const needsLocalProxy = Boolean(
        Platform.OS === 'android' &&
        NativeModules?.LocalStreamProxyModule?.registerStream &&
        audioUrl &&
        /^https?:\/\//i.test(audioUrl) &&
        !/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(audioUrl) &&
        !/\.mpd(?:$|\?)/i.test(audioUrl)
    );
    const [proxiedStreamState, setProxiedStreamState] = useState({ rawKey: '', proxyUrl: '' });
    const proxyKey = `${audioUrl || ''}::${headersSignature}`;
    useEffect(() => {
        if (!needsLocalProxy || !audioUrl) {
            if (activeProxyUrlRef.current) {
                unregisterProxiedStream(activeProxyUrlRef.current);
                activeProxyUrlRef.current = '';
            }
            return undefined;
        }
        let cancelled = false;
        let settled = false;
        let registeredProxy = '';
        const hasCriticalHeaders = Boolean(
            activeHeadersRef.current &&
            Object.keys(activeHeadersRef.current).some((k) => /^(authorization|cookie|referer|origin)$/i.test(k))
        );
        const proxyTimeoutMs = hasCriticalHeaders ? 6500 : INITIAL_PROXY_FALLBACK_MS;
        const proxyFallbackTimer = setTimeout(() => {
            if (!cancelled && !settled) {
                settled = true;
                setProxiedStreamState((prev) => (prev.rawKey === proxyKey ? prev : { rawKey: proxyKey, proxyUrl: audioUrl }));
            }
        }, proxyTimeoutMs);
        registerProxiedStream(audioUrl, activeHeadersRef.current).then((resolved) => {
            if (cancelled || settled) {
                if (resolved && isLocalProxyUrl(resolved)) unregisterProxiedStream(resolved);
                return;
            }
            settled = true;
            clearTimeout(proxyFallbackTimer);
            registeredProxy = resolved && isLocalProxyUrl(resolved) ? resolved : '';
            activeProxyUrlRef.current = registeredProxy;
            setProxiedStreamState({ rawKey: proxyKey, proxyUrl: resolved || audioUrl });
        }).catch(() => {
            if (!cancelled && !settled) {
                settled = true;
                clearTimeout(proxyFallbackTimer);
                setProxiedStreamState((prev) => (prev.rawKey === proxyKey ? prev : { rawKey: proxyKey, proxyUrl: audioUrl }));
            }
        });
        return () => {
            cancelled = true;
            clearTimeout(proxyFallbackTimer);
            if (registeredProxy) {
                unregisterProxiedStream(registeredProxy);
                if (activeProxyUrlRef.current === registeredProxy) {
                    activeProxyUrlRef.current = '';
                }
            }
        };
    }, [needsLocalProxy, audioUrl, proxyKey]);
    const effectiveVlcUrl = needsLocalProxy
        ? (proxiedStreamState.rawKey === proxyKey ? proxiedStreamState.proxyUrl : '')
        : audioUrl;
```
**Critical Mismatch:** `PlayerScreen.js:1170` intentionally removed `.m3u8` exclusion so HLS streams would route through `LocalStreamProxyModule.kt`'s manifest rewriter (`602-751`), but `src/utils/localStreamProxy.js:15` still rejects `/\.m3u8(?:$|\?)|\.mpd(?:$|\?)|\/playlist\b/i`, bypassing the native proxy completely for HLS URLs!

### 3.5 SSRF / URL Validation (`src/utils/urlValidator.js:98-163`)
```javascript
export const validateStreamUrl = (url, options = {}) => {
  const {
    allowPrivateIPs = false,
    requireHTTPS = false,
  } = options;
  
  try {
    // Basic validation
    if (!url || typeof url !== 'string') {
      return { valid: false, error: 'Invalid URL format', sanitizedUrl: null };
    }
    
    const trimmedUrl = url.trim();
    
    // Check for dangerous protocols
    const dangerousProtocols = ['javascript:', 'data:', 'file:', 'vbscript:'];
    if (dangerousProtocols.some(proto => trimmedUrl.toLowerCase().startsWith(proto))) {
      return { valid: false, error: 'Dangerous protocol detected', sanitizedUrl: null };
    }
    
    // Parse URL
    let parsedUrl;
    try {
      parsedUrl = new URL(trimmedUrl);
    } catch (e) {
      return { valid: false, error: 'Malformed URL', sanitizedUrl: null };
    }
    
    // Check protocol
    const protocol = parsedUrl.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
      return { valid: false, error: 'Only HTTP/HTTPS protocols allowed', sanitizedUrl: null };
    }
    
    // Check HTTPS requirement
    if (requireHTTPS && protocol !== 'https:' && !(allowPrivateIPs && isLocalhost(parsedUrl.hostname))) {
      return { valid: false, error: 'HTTPS required for non-localhost URLs', sanitizedUrl: null };
    }
    
    // Check for private IPs (SSRF prevention)
    if (!allowPrivateIPs && isPrivateIP(parsedUrl.hostname)) {
      return { valid: false, error: 'Private IP addresses not allowed', sanitizedUrl: null };
    }
```

### 3.6 Expired / Mid-Play URL Refresh (`PlayerScreen.js:3671-3687`)
```javascript
    const refreshCurrentStream = useCallback(async (force = false) => {
        if (isRefreshingStreamRef.current) return false;
        if (!force && autoRefreshCountRef.current >= MAX_AUTO_REFRESHES) {
            console.log(`[PlayerScreen] refreshCurrentStream: Auto-refresh limit (${MAX_AUTO_REFRESHES}) reached, surfacing error`);
            return false;
        }
        const requestId = streamRefreshRequestRef.current + 1;
        streamRefreshRequestRef.current = requestId;
        // GUARD: If playback has already started and is active, DO NOT refresh and interrupt the user!
        const hasPlaybackStarted = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;
        if (!force && hasPlaybackStarted && isPlayingRef.current) {
            console.log('[PlayerScreen] refreshCurrentStream: Playback is already active, ignoring refresh request');
            return false;
        }
```
When a Debrid/CDN signed link expires *mid-play* (after `hasPlaybackStarted === true`), `onVlcError` triggers `handleResumeStall(true)` which remounts the **same expired URL** (`setRetryKey`), and `refreshCurrentStream()` is never called mid-play (and even if called without `force=true`, lines `3680-3684` refuse to refresh).

---

## 4. Embedded Node.js BitTorrent Gateway (`torrent-streamer.js`, `nodejs-assets/`, `start-gateway.js`)

### 4.1 Sync Check: Root `torrent-streamer.js` vs `nodejs-assets/nodejs-project/torrent-gateway.js`
Note the filename itself is different (`torrent-streamer.js` in repo root vs `nodejs-assets/nodejs-project/torrent-gateway.js`; there is NO `torrent-streamer.js` inside `nodejs-assets/`). The two files are **completely divergent codebases**:
- **Root `torrent-streamer.js` (819 lines):** Standalone Express 5 (`express@^5.2.1`) + `range-parser` + dynamic `import('webtorrent')` (`^2.8.5` ESM) CLI server on port `9999` (`npm run start-streamer`), using `readStream.pipe(res)` without waiting for first verified piece or explicit HTTP server timeout overrides.
- **Embedded `nodejs-assets/nodejs-project/torrent-gateway.js` (1503 lines):** Raw Node `http.createServer` + CJS `webtorrent@1.9.7` (with `patches/webtorrent+1.9.7.patch`) on `127.0.0.1:3045`, required by BOTH `nodejs-assets/nodejs-project/main.js` and `start-gateway.js`!

#### `start-gateway.js` (`adm/start-gateway.js:1-24`)
```javascript
const os   = require('os');
const path = require('path');

// Redirect downloads to a temp folder so they NEVER land inside nodejs-assets
// (which gets bundled into the APK on every build).
process.env.TORRENT_DOWNLOADS_DIR = path.join(os.tmpdir(), 'adm-gateway-downloads');

const { startGateway } = require(path.join(__dirname, 'nodejs-assets', 'nodejs-project', 'torrent-gateway'));

startGateway({
  port: 3045,
  host: '127.0.0.1',
  onLog: (msg) => console.log('[gateway]', msg),
})
  .then(() => console.log('[gateway] Running at http://127.0.0.1:3045'))
  .catch((err) => { console.error('[gateway] Failed to start:', err); process.exit(1); });
```

### 4.2 HTTP Server, `HEAD` Probe, `Range` Parsing, Piping & Read-Ahead (`nodejs-assets/nodejs-project/torrent-gateway.js`)

#### HTTP Server Timeouts & WebTorrent Client Config (`torrent-gateway.js:1358-1388`)
```javascript
    if (!client) {

      client = new WebTorrent({
        // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
        maxConns: IS_TV_DEVICE ? 45 : 72,
        dht: true,
        tracker: true,
        utp: true,
        lsd: false,
        uploadLimit: getUploadLimitBytes(),
      });

      client.on('error', (error) => {
        log(`[Gateway] client error: ${(error && error.message) || error}`);
      });
    }

    server = http.createServer((req, res) => {
      Promise.resolve(requestHandler(req, res)).catch((error) => {
        sendJson(res, 500, { error: (error && error.message) || 'UNHANDLED_ERROR' });
      });
    });

    server.keepAliveTimeout = 600000;
    server.headersTimeout = 610000;
    server.requestTimeout = 0;

    // Bind loopback only. Every in-app consumer (RN fetch, ExoPlayer, VLC,
    // external players on the same phone) reaches the gateway via 127.0.0.1.
    // LAN exposure is opt-in for debugging only (ADM_GATEWAY_ALLOW_LAN=1).
    const bindHost = ALLOW_LAN ? '0.0.0.0' : serverHost;
```

#### Security / `HEAD` / `OPTIONS` Handler (`torrent-gateway.js:1060-1109`)
```javascript
const requestHandler = async (req, res) => {
  const rejection = getRequestRejection(req);
  if (rejection) {
    log(`[Gateway] rejected ${req.method} ${String(req.url || '').split('?')[0]} (${rejection})`);
    sendJson(res, 403, { error: rejection }, '');
    return;
  }
  const rawOrigin = req.headers && req.headers.origin;
  const reqOrigin = isLoopbackOrigin(rawOrigin) ? rawOrigin : '';

  // ExoPlayer sends HEAD /api/stream?infoHash=... to probe Accept-Ranges before
  // opening the actual stream. Return real metadata if the session is already
  // ready in memory; otherwise respond immediately with synthetic 200 headers.
  if (req.method === 'HEAD') {
    const urlObjH = new URL(req.url || '/', 'http://127.0.0.1');
    if (urlObjH.pathname === '/api/stream' || urlObjH.pathname.startsWith('/api/stream/')) {
      const rawIh = urlObjH.pathname.startsWith('/api/stream/')
        ? urlObjH.pathname.replace('/api/stream/', '').trim()
        : (urlObjH.searchParams.get('infoHash') || urlObjH.searchParams.get('hash'));
      const ih = normalizeInfoHash(rawIh);
      const readySession = ih ? sessions.get(ih) : null;
      if (readySession && readySession.torrent && readySession.torrent.ready) {
        const file = chooseStreamFile(readySession.torrent, urlObjH.searchParams.get('fileIdx'));
        if (file) {
          res.writeHead(200, withCors({
            'Accept-Ranges': 'bytes',
            'Content-Type': guessContentType(file.name),
            'Content-Length': Number(file.length || 0),
            'Cache-Control': 'no-cache, no-store',
          }, reqOrigin));
          res.end();
          return;
        }
      }
      res.writeHead(200, withCors({
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-cache, no-store',
      }, reqOrigin));
      res.end();
      return;
    }
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, withCors({}, reqOrigin));
    res.end();
    return;
  }
```

#### `streamFile` — Range Parsing, Critical/ReadAhead Window, Bitfield Wait & Piping (`torrent-gateway.js:632-854`)
```javascript
const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
  log(`[Gateway] streamFile requested for ${session.infoHash} fileIdx=${fileIdx}`);
  const file = chooseStreamFile(session.torrent, fileIdx);
  if (!file) {
    sendJson(res, 404, { error: 'NO_VIDEO_FILE' }, reqOrigin);
    return;
  }

  // File + head/tail selection happens once per file (see ensureStreamFileSelected).
  ensureStreamFileSelected(session, file);
  const pieceLength = session.torrent.pieceLength;

  touchSession(session);
  session.totalRequests += 1;
  session.activeStreams += 1;
  let streamFinished = false;
  const finishStream = () => {
    if (streamFinished) return;
    streamFinished = true;
    cleanupStreamSession(session);
  };
  session.lastFile = file;
  session.lastFileIdx = fileIdx;
  session.isPaused = false;

  // Cancel any pending eviction timer: a new stream has started for this session
  if (session._evictTimer) {
    clearTimeout(session._evictTimer);
    session._evictTimer = null;
  }

  try {
    const commonHeaders = withCors({
      'Accept-Ranges': 'bytes',
      'Content-Type': guessContentType(file.name),
      'Cache-Control': 'no-cache, no-store, must-revalidate, no-transform',
      'X-Accel-Buffering': 'no',
      'Connection': 'keep-alive',
      'Keep-Alive': 'timeout=600',
    }, reqOrigin);

    const total = Number(file.length || 0);
    const range = req.headers.range;

    let start = 0;
    let end = total - 1;

    if (range) {
      const clean = String(range).replace(/bytes=/i, '').split(',')[0].trim();
      const dashIdx = clean.indexOf('-');
      const rawStart = dashIdx >= 0 ? clean.slice(0, dashIdx).trim() : clean;
      const rawEnd = dashIdx >= 0 ? clean.slice(dashIdx + 1).trim() : '';

      if (dashIdx < 0 || (rawStart === '' && rawEnd === '')) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }

      if (rawStart === '' && rawEnd !== '') {
        // Suffix byte range: bytes=-N requests the last N bytes
        const suffix = parseInt(rawEnd, 10);
        if (isNaN(suffix) || suffix <= 0 || total <= 0) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        start = Math.max(0, total - suffix);
        end = total - 1;
      } else {
        start = parseInt(rawStart, 10);
        end = rawEnd ? parseInt(rawEnd, 10) : total - 1;
        if (isNaN(start) || start < 0 || (rawEnd && (isNaN(end) || end < 0))) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        if (end >= total) end = total - 1;
      }

      if (start > end || start >= total) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }
    }

    // Mark the first needed piece as critical so the engine fetches it ASAP.
    // Clear prior critical pieces first so rapid seeks don't accumulate stale blocks.
    const globalStart = file.offset + start;
    const firstPiece = pieceLength ? Math.floor(globalStart / pieceLength) : 0;
    const fileEndPiece = pieceLength && file.length > 0
      ? Math.max(firstPiece, Math.ceil((file.offset + file.length) / pieceLength) - 1)
      : firstPiece;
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
      setReadAheadWindow(session, firstPiece, forwardWindow);
      session._lastRangeStartPiece = firstPiece;
    }

    // Send HTTP response headers IMMEDIATELY so the media player (VLC, etc.) does
    // not timeout waiting for a response and trigger a playback error.  The socket
    // stays open while we wait for the first verified piece; the player will simply
    // buffer until data starts flowing.
    if (range) {
      const chunkSize = end - start + 1;
      log(`[Gateway] serving range start=${start} end=${end} chunk=${chunkSize}`);
      res.writeHead(206, withCors({
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': chunkSize,
      }, reqOrigin));
    } else {
      log('[Gateway] serving full file');
      res.writeHead(200, withCors({
        ...commonHeaders,
        'Content-Length': total,
      }, reqOrigin));
    }

    // Wait up to 12 s for the first piece to be verified AND present on disk.
    // Resolves immediately if the client aborts/closes the Range request.
    await new Promise((resolve) => {
      const WAIT_MS = 12000;
      const deadline = Date.now() + WAIT_MS;
      const isLargeFile = file.length > 2 * 1024 * 1024 * 1024;
      const POLL_INTERVAL = (IS_TV_DEVICE || isLargeFile) ? 300 : 120;
      let timer = null;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        req.removeListener('aborted', finish);
        req.removeListener('close', finish);
        res.removeListener('close', finish);
        resolve();
      };

      req.once('aborted', finish);
      req.once('close', finish);
      res.once('close', finish);

      const check = () => {
        if (settled || req.destroyed || res.destroyed || req.aborted) { finish(); return; }
        try {
          const bf = session.torrent && session.torrent.bitfield;
          if (bf && typeof bf.get === 'function' && bf.get(firstPiece)) {
            finish();
            return;
          }
        } catch (_) { /* bitfield not ready yet */ }
        if (Date.now() >= deadline) { finish(); return; }
        timer = setTimeout(check, POLL_INTERVAL);
      };
      check();
    });

    if (req.destroyed || res.destroyed || req.aborted) {
      finishStream();
      return;
    }

    const destroyReadStream = (stream) => {
      try {
        if (stream && typeof stream.destroy === 'function' && !stream.destroyed) {
          stream.destroy();
        }
      } catch (_) { }
    };

    const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
    if (pieceLength) {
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
          setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize));
        }
      });
    }
    req.once('aborted', () => destroyReadStream(stream));
    req.once('close', () => destroyReadStream(stream));
    res.once('close', () => destroyReadStream(stream));
    pump(stream, res, (error) => {
      if (error && error.message !== 'premature close') {
        log(`[Gateway] stream pump error (${range ? 'range' : 'full'}): ${(error && error.message) || error}`);
      }
      finishStream();
    });
  } catch (streamErr) {
    finishStream();
    throw streamErr;
  }
};
```

#### Read-Ahead Window & Pause/Resume Piece Manipulation (`torrent-gateway.js:519-546, 1228-1314`)
```javascript
const setReadAheadWindow = (session, startPiece, forwardWindow) => {
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !torrent.pieces || !torrent.pieces.length) return;
  const lastPiece = torrent.pieces.length - 1;
  startPiece = Math.max(0, Math.min(startPiece, lastPiece));
  forwardWindow = Math.max(startPiece, Math.min(forwardWindow, lastPiece));
  const prev = session._readAheadWindow;
  if (prev && prev.from === startPiece && prev.to === forwardWindow) return;
  if (prev) {
    try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
    session._readAheadWindow = null;
  }
  try {
    session.torrent.select(startPiece, forwardWindow, true);
    session._readAheadWindow = { from: startPiece, to: forwardWindow };
  } catch (_) { }
};
```
And `/api/pause` + `/api/resume` (`torrent-gateway.js:1228-1301`):
```javascript
  if (pathname === '/api/pause') {
    const infoHash = normalizeInfoHash(urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash'));
    if (infoHash) {
      const session = sessions.get(infoHash);
      if (session && session.torrent) {
        session.isPaused = true;
        touchSession(session);
        try {
          if (session.torrent.files && Array.isArray(session.torrent.files)) {
            session.torrent.files.forEach((f) => {
              if (f && typeof f.deselect === 'function') f.deselect();
            });
          }
          if (typeof session.torrent.deselect === 'function' && session.torrent.pieces) {
            session.torrent.deselect(0, session.torrent.pieces.length - 1, false);
          }
          clearReadAheadWindow(session);
          clearHeadTailRanges(session);
          clearCriticalRange(session);
          // file.deselect() above removed the whole-file selection; re-arm on resume.
          session._selectedFile = null;
        } catch (_) {}
        log(`[Gateway] paused stream piece downloading for ${infoHash} (zero background data/storage usage)`);
      }
      sendJson(res, 200, { ok: true, paused: true }, reqOrigin);
    } else {
      sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    }
    return;
  }
```
```javascript
                const lastServed = session._lastRangeStartPiece;
                const anchorPiece = Number.isInteger(lastServed) && lastServed >= fileStartPiece && lastServed <= endPiece
                  ? lastServed
                  : fileStartPiece;
                const startPiece = firstMissingPiece(session.torrent, anchorPiece, endPiece);
                // Forward buffer window (up to 50 pieces ~100MB on mobile, 25 pieces on TV)
                const forwardWindow = Math.min(endPiece, startPiece + (IS_TV_DEVICE ? 25 : 50));
                if (startPiece <= forwardWindow) {
                  setReadAheadWindow(session, startPiece, forwardWindow);
                }
```

### 4.3 Gateway Lifecycle (`nodejs-assets/nodejs-project/main.js`, `App.js`, `GatewayReady.js`)
- `nodejs-assets/nodejs-project/main.js:1-124` wraps `startGateway` with `boot()` (`MAX_BOOT_RETRIES = 4`, backoff `4s/8s/12s`), listens to `rnBridge.channel` (`gatewayStatus`, `gatewayStop`, `gatewayStart`, `setDeviceConfig`), and emits `gatewayReady` / `gatewayError`.
- `App.js:105-117` sends `{ type: 'gatewayStart' }` and calls `verifyAndRestartPolling()` on every `AppState` transition to `'active'`, and calls `stopGatewayHealthPolling()` when `'background'`.
- `src/utils/GatewayReady.js:120-148`: if `/api/health` fails on foreground return (`2000ms` timeout), resets `_ready = false`, posts `{ type: 'gatewayStart' }`, and restarts 800ms health polling (capped at `MAX_POLL_ATTEMPTS = 35`).

---

## 5. Android Native, Network Security & Background Constraints (`android/`)

### 5.1 `network_security_config.xml` & `AndroidManifest.xml`
`android/app/src/main/res/xml/network_security_config.xml:1-17` (lines 18–121 are commented pinning templates):
```xml
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- Default configuration for all connections -->
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <!-- Trust system certificate authorities -->
            <certificates src="system" />
        </trust-anchors>
    </base-config>
    
    <!-- Allow cleartext traffic only for localhost (development/embedded gateway) -->
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">::1</domain>
    </domain-config>
```
`android/app/src/main/AndroidManifest.xml:1-49`:
```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
  <uses-sdk tools:overrideLibrary="com.yuanzhou.vlc"/>
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.ACCESS_WIFI_STATE"/>
  <uses-permission android:name="android.permission.WAKE_LOCK"/>
  <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS"/>
...
  <application android:name=".MainApplication" android:label="@string/app_name" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round" android:banner="@drawable/banner" android:allowBackup="false" android:theme="@style/AppTheme" android:supportsRtl="true" android:enableOnBackInvokedCallback="false" android:usesCleartextTraffic="true" android:requestLegacyExternalStorage="true" android:largeHeap="true">
...
    <service android:name=".ForegroundService" android:exported="false" android:foregroundServiceType="mediaPlayback"/>
```
- **Observation:** `AndroidManifest.xml:44` does **NOT** reference `android:networkSecurityConfig="@xml/network_security_config"`; it relies solely on `android:usesCleartextTraffic="true"`, leaving `network_security_config.xml` completely inactive.

### 5.2 `ForegroundService.kt` (`1-63`)
```kotlin
  override fun onCreate() {
    super.onCreate()
    if (!promoteToForeground()) {
      stopSelf()
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!promoteToForeground()) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    return START_STICKY
  }
```
Supports keeping the Node.js torrent gateway alive when backgrounded or handing off to external players (`mediaPlayback` foreground service type).

### 5.3 Custom Native Stream Proxy (`LocalStreamProxyModule.kt`)

#### Timeouts, Pool & Constants (`LocalStreamProxyModule.kt:65-88, 157, 341-364, 514-518`)
```kotlin
    companion object {
        private const val PATH_PREFIX = "/local-stream-proxy/"
        private const val MAX_REGISTERED_STREAMS = 32
        private const val MAX_URL_STATES = 64
        private const val MAX_CONNECTIONS = 4
        private const val WORKER_POOL_THREADS = 12
        private const val SLOW_BYTES_PER_SECOND = 1_800_000L
        private const val MEASURE_MIN_NANOS = 2_000_000_000L
        private const val MEASURE_MIN_BYTES = 512L * 1024L
        private const val MIN_PARALLEL_BYTES = 12L * 1024L * 1024L
        private const val FIRST_CHUNK_BYTES = 512 * 1024
        private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024
        private const val IO_BUFFER_BYTES = 128 * 1024
        private const val OUTPUT_BUFFER_BYTES = 64 * 1024
        private const val FLUSH_SMALL_READ_BYTES = 16 * 1024
        private const val READ_AHEAD_MAX_CHUNKS = 128
        private const val MAX_UPSTREAM_RECONNECTS = 5
        private const val MAX_CHUNK_ATTEMPTS = 4
        private const val MAX_NON_RANGE_SKIP_BYTES = 48L * 1024L * 1024L
```
- `proxyConnectionPool = ConnectionPool(16, 30, TimeUnit.SECONDS)` (`157`).
- `httpClient`: `connectTimeout(8s)`, `readTimeout(15s)`, `writeTimeout(15s)`, `pingInterval(10s)`, `parallelHttpClient` forced to `Protocol.HTTP_1_1` (`348-364`).
- `ServerSocket` accept loop sets `client.soTimeout = 30_000` (`516`).

#### Concurrent Large-Stream Self-Cancellation (`LocalStreamProxyModule.kt:937-943`)
```kotlin
        val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
        if (isLargeStreamRequest) {
            val prev = activeLargeStreams.put(entry.id, cancelled)
            if (prev != null && prev !== cancelled) {
                prev.set(true)
            }
        }
```

#### Unsolicited `Range: bytes=0-`, Bounded 403 Fallback & `outLength` Calculation (`LocalStreamProxyModule.kt:1058-1130, 1190-1230`)
```kotlin
        val (initUrl, initHeaders) = resolveRequestTarget(entry, urlState)
        val effectiveRange = rawRangeHeader ?: if (method == "GET" && !isLikelyHlsUrl(initUrl)) "bytes=0-" else null
```
```kotlin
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
                val outLength = when {
                    (probedBoundedOnOpen || urlState.requiresBoundedRanges) && totalLength > reqStart && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
                    rawEndClamped && computedEnd >= reqStart -> (computedEnd - reqStart + 1)
                    respLen >= 0 -> respLen
                    computedEnd >= reqStart -> (computedEnd - reqStart + 1)
                    else -> -1L
                }
```

#### Single-Stream Read-Ahead & Mid-Stream Parallel Upgrade (`LocalStreamProxyModule.kt:1330-1461`)
```kotlin
                            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                            val canUpgradeNow =
                                !isUnsuitable(urlState) &&
                                    !urlState.requiresBoundedRanges &&
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    isMediaStreamSuitableForParallel(contentType, totalLength) &&
                                    (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
                                    hostLimitFor(hostKeyUrl).get() > 1

                            if (canUpgradeNow && measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) {
                                val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
                                val bufferHeadroomLow = queue.size < 16
                                val severelyStarved = bytesPerSec < 450_000L && queue.size < 8
                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && bufferHeadroomLow) {
                                    consecutiveSlowWindows += 1
                                } else {
                                    consecutiveSlowWindows = 0
                                }
                                if ((consecutiveSlowWindows >= 2 || severelyStarved) && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
                                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                                    terminalSent = enqueueItem(ReadAheadItem.UpgradeParallel(producerPos))
                                    return@submit
                                }
                                measuredBytes = 0L
                                activeReadNanos = 0L
                            }
```

#### Parallel Range Buffering (`LocalStreamProxyModule.kt:1750-1868`)
- `chunkSize` scales from `512 KB` up to `2 MB`, and `fetchChunkBytes` materializes the full chunk into heap via `val bytes = body.bytes()` (`1861`) before `output.write(bytes)` (`1795`) can emit a single byte for that chunk.

### 5.4 Patched `ReactVlcPlayerView.java` (`127-212, 244-286`)
```java
    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isSurfaceViewDestory && isHostPaused) {
            IVLCVout vlcOut = mMediaPlayer.getVLCVout();
            if (!vlcOut.areViewsAttached()) {
                // vlcOut.setVideoSurface(this.getHolder().getSurface(), this.getHolder());
                vlcOut.attachViews(onNewVideoLayoutListener);
                isSurfaceViewDestory = false;
                isPaused = false;
                // this.getHolder().setKeepScreenOn(true);
                mMediaPlayer.play();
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
- `onAudioFocusChange` (`171-172`) is an empty stub and never calls `requestAudioFocus`.
- `updateVideoInfo()` — the **only** emitter of `onLoad` (`EVENT_ON_LOAD`) — is called **only inside `setProgressUpdateRunnable()`** (`ReactVlcPlayerView.java:200`), which stops firing if `isPaused == true`.

---

## 6. Initial Findings & Red-Flag Summary

### A. Player / VLC State & Re-Render Bugs (Direct Drivers of Infinite Loading / Buffering)
1. **Recursive Infinite Buffering Loop in `handleResumeStall` (`src/screens/PlayerScreen.js:4255-4282`, `3487-3493`, `4397-4411`):**
   - `onVlcBuffer` refreshes `lastBufferEventMsRef` whenever `normalizedBufferRate > prevBufferRate` (line `3488`), e.g. oscillating `0 -> 5` or creeping `12 -> 13` even when stalled or unable to fill the cache.
   - `handleResumeStall(false)` (`4255, 4274-4277`) keeps `setIsBuffering(true)` and recursively schedules `handleResumeStall(false)` forever whenever `lastBufferRateRef.current < 100 && checkSinceBufferMs < stallRecoveryThresholdMs`, **never escalating to `handleResumeStall(true)`** even when `lastProgressTimeRef` has not moved for minutes!
2. **Initial-Connect Watchdog Blinded as Soon as Metadata Parses + Fallback Exposes Infinite Mid-Play Spinner (`src/screens/PlayerScreen.js:4155-4195`, `3047-3084`, `2914-2919`; `playerHelpers.js:1111`):**
   - `shouldTriggerInitialConnectTimeout` (`playerHelpers.js:1111`) aborts as soon as `nativeDuration > 0`. The moment `onVlcLoad` receives container metadata (`vlcNativeDurationRef.current = dur` at `PlayerScreen.js:3048`), the initial-connect watchdog (`4154-4197`) cleans up and **disarms**, even if `hasReceivedProgressRef.current === false` and 0 frames/bytes arrive!
   - `overlayFallbackTimerRef` (`3078-3083`) then fires after `9000ms`/`12000ms`, calls `dismissInitialOverlay()`, sets `overlayDismissedRef.current = true`, and hits `2917-2918` (`setIsBuffering(true)` because `!hasReceivedProgressRef.current`), stranding the user on a perpetual mid-play spinner.
3. **Native `Stopped` Event & `onHostResume` Desync (`node_modules/react-native-vlc-media-player/VLCPlayer.js:128-133`; `ReactVlcPlayerView.java:127-160`; `PlayerScreen.js:7417-7443`):**
   - `<VlcPlayer>` does not pass an `onStopped` prop (`7434-7440`). When libVLC emits `MediaPlayer.Event.Stopped` (e.g. decoder/access error or pause timeout), `VLCPlayer._onStopped()` calls `this.setNativeProps({ paused: true })` silently while `PlayerScreen`'s `isPlaying` stays `true`.
   - Likewise, `ReactVlcPlayerView.onHostPause()` (`143-160`) sets native `isPaused = true` without syncing JS `isPlaying`, and `onHostResume()` (`128`) refuses to resume unless `isSurfaceViewDestory` happened to become `true`!
4. **Mid-Play Stream URL Expiry Never Refreshes (`src/screens/PlayerScreen.js:3680-3684`, `3933-3951`):**
   - When an upstream signed URL (Real-Debrid, CDN token, scraper stream) expires mid-playback, `hasStartedPlayback` is `true`, so `onVlcError` (`3946`) calls `handleResumeStall(true)` (which remounts the stale URL once via `decideVlcPlaybackRecovery`), and `refreshCurrentStream()` (`3680-3684`) explicitly refuses non-forced refreshes once playback started.

### B. VLC Caching / Network Flag Issues
5. **Double Buffering & Over-Aggressive Remote Cache (`src/screens/player/playerHelpers.js:68-90, 116-144`):**
   - Remote HTTP/HLS uses `--network-caching=8000` + `--live-caching=8000` + `--prefetch-buffer-size=32768` (32 MB mobile) / `16384` (16 MB TV) + `--prefetch-read-size=2097152`. Even loopback proxy (`4000-5000ms` + 16 MB prefetch) stacks libVLC's buffer on top of `LocalStreamProxyModule`'s 16 MB `READ_AHEAD_MAX_CHUNKS` queue or `torrent-gateway`'s bitfield wait.
6. **Direct HTTP `onVlcError` Drops `Authorization` & `Origin` Headers (`src/screens/player/playerHelpers.js:146-160` vs `localStreamProxy.js:15`):**
   - `buildVlcInitOptions` only passes `--http-referrer`, `--http-user-agent`, and `--http-cookies` when `!isLocalProxy`. If `LocalStreamProxyModule` registration times out (`2500ms`/`6500ms` at `PlayerScreen.js:1189`) or is skipped by `localStreamProxy.js:15` (all `.m3u8` and `/playlist` streams!), `Authorization`, `Origin`, and custom `X-*` headers are completely lost when libVLC connects directly.
7. **`--verbose=-1` No Longer Dropped After `patch-vlc.js` Fix (`src/screens/player/playerHelpers.js:163-166` vs `scripts/patch-vlc.js:121`):**
   - `buildVlcInitOptions` appends `--verbose=-1` assuming `ReactVlcPlayerView.java` still drops the last option; `scripts/patch-vlc.js:121` fixed that loop (`i < options.size()`), so libVLC now receives `--verbose=-1`.

### C. HTTP Range / `LocalStreamProxyModule.kt` & Node.js Gateway Bottlenecks
8. **Concurrent Range Requests Overwrite Each Other's Torrent Piece Window (`nodejs-assets/nodejs-project/torrent-gateway.js:527-533`, `734-746`, `830-838`):**
   - Whenever VLC opens a concurrent Range request (e.g., probing MKV `Cues` or MP4 `moov` near EOF alongside sequential playback from offset `0`), `streamFile` unconditionally executes `clearCriticalRange(session)` (`734`), resets `session.torrent.critical(firstPiece, critEnd)` (`736`), and calls `setReadAheadWindow(session, firstPiece, forwardWindow)` (`744`), which **deselects (`torrent.deselect(prev.from, prev.to, true)`) the active main playback socket's read-ahead window** (`527-530`)!
   - Furthermore, `streamFile` sends `206 Partial Content` / `200 OK` headers immediately (`752-766`) and can stall for up to `12000ms` polling `bitfield.get(firstPiece)` (`770-808`) before pushing byte 0, followed by `pump` waiting for uncached pieces while VLC's `15s`/`30s` read timeout or `8s` buffer drains.
9. **Torrent Gateway `/api/pause` Deselects Entire File (`nodejs-assets/nodejs-project/torrent-gateway.js:1236-1248`; `PlayerScreen.js:2357-2364`):**
   - Pausing for `> 20s` invokes `/api/pause`, which runs `f.deselect()`, `torrent.deselect(0, pieces.length - 1, false)`, and sets `session._selectedFile = null`. Resuming must re-arm piece selections and race peers back up.
10. **`LocalStreamProxyModule.kt` Cancels Healthy `>= 12 MB` Streams & Thrashing Single->Parallel Upgrade (`LocalStreamProxyModule.kt:71, 348-351, 937-943, 1444-1457, 1795, 1861`):**
    - `activeLargeStreams` (`937-943`): any concurrent `GET` with `remainingEstimate >= 12 MB` (such as a second VLC seek/probe socket before the first socket finishes closing) sets `prev.set(true)`, **killing the active upstream stream**!
    - `SLOW_BYTES_PER_SECOND = 1_800_000L` (`1.8 MB/s` = ~14.4 Mbps, `line 71`) triggers at `bytesPerSec < 1_800_000L` when `queue.size < 16`, canceling the healthy single TCP/HTTP2 socket (`1454`) to switch into `streamParallelChunks`, which forces `HTTP/1.1` and buffers full `512 KB–2 MB` chunks into heap via `body.bytes()` (`1861`) before writing (`1795`), risking CDN 429/connection-reset stalls on single-stream CDNs.
    - `httpClient` sets tight `readTimeout(15s)` / `writeTimeout(15s)` (`349-350`), and server socket sets `soTimeout = 30_000` (`516`) — if VLC pauses for >30s without closing the loopback TCP socket (e.g. user paused while loopback socket is open), `socket.soTimeout` can raise `SocketTimeoutException` during reads/writes if blocked on full TCP send buffer!
11. **`LocalStreamProxyModule.kt` Unexpected Bounded `206` `Content-Length` Mismatch (`LocalStreamProxyModule.kt:1197-1213`):**
    - For a request without explicit `reqEnd` where upstream unexpectedly replies with a smaller bounded `206` (e.g. CDN caps each `206` to 5–10 MB when asked `bytes=0-`) without having triggered `probedBoundedOnOpen`, `computedEnd` evaluates to `totalLength - 1`, `Content-Range` is forwarded raw (`crHeader`), yet `outLength` (`1210`) sends `respLen`! Conversely, in single-stream reconnect (`1410-1420`), if `computedEnd >= producerPos`, upstream reconnects beyond the declared `Content-Length` if `respLen` was smaller than `totalLength - reqStart`.
12. **Root `torrent-streamer.js` Out of Sync (`adm/torrent-streamer.js` vs `nodejs-assets/nodejs-project/torrent-gateway.js`):**
    - Completely separate server implementations (`express` + `webtorrent@2.8.5` port `9999` vs raw `http` + `webtorrent@1.9.7` port `3045`), risking dev/prod discrepancies.

### D. Debrid / Header / Proxy / Android Network Issues
13. **JS Proxy Gate Blocks Native HLS Proxy (`src/utils/localStreamProxy.js:15` vs `PlayerScreen.js:1170` vs `LocalStreamProxyModule.kt:602-751`):**
    - `PlayerScreen.js:1164-1171` enables `needsLocalProxy` for `.m3u8`, and `LocalStreamProxyModule.kt:602-751` implements full HLS manifest rewriting (`rewriteHlsManifest`, `serveHlsManifestResponse`, `proxyHlsTarget`), **but `src/utils/localStreamProxy.js:15` returns `false` for `.m3u8` and `/playlist`**, rendering native HLS proxying completely dead code.
14. **Stremio Addon `proxyHeaders.request` Dropped on Play (`src/utils/addons.js:554-582`, `StreamListScreen.js:1256`, `InlineStreamList.js:486`):**
    - Streams from Stremio/Debrid addons carrying `stream.behaviorHints.proxyHeaders.request` do not get mapped into `stream.headers` when launched from `StreamListScreen` or `InlineStreamList` (only `continueWatching.js:477` reads `behaviorHints.proxyHeaders.request`).
15. **`network_security_config.xml` Unused & `AudioFocus` Stubbed (`android/app/src/main/AndroidManifest.xml:44`, `ReactVlcPlayerView.java:171-172`):**
    - `AndroidManifest.xml:44` lacks `android:networkSecurityConfig="@xml/network_security_config"`, relying globally on `android:usesCleartextTraffic="true"`.
    - `ReactVlcPlayerView.java:171-172` leaves `onAudioFocusChange` empty and never requests Android `AudioManager` focus (`App.js:68-76` only configures `expo-av` `Audio`).
