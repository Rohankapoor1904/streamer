# Player Playback Stutter, Premature Next Episode Overlay, & Resume Seeking Fixes (v1.2.79)

## Overview & Executive Summary
In v1.2.79 (Build 1279), critical player engine bottlenecks and UX regressions in `PlayerScreen.js` were diagnosed and resolved:
1. **Video Stuttering & Freezing in Movies & Series Playback**:
   - **Root Cause**: The `--http-continuous` option in `buildVlcInitOptions` forced LibVLC's HTTP access module (`modules/access/http.c`) to ignore `Content-Length` headers and treat standard VOD streams (MP4/MKV) as unending live radio streams. This corrupted byte-range seeking, broke duration parsing, and caused constant buffer starvation and stuttering. Furthermore, `MOBILE_VLC_OPTIONS` prioritized `mediacodec_ndk` which suffers from frame dropping and deadlocks on MediaTek/Exynos chipsets, and `--network-caching=12000` (12 seconds) created massive stalls on cellular connections. Non-network downloaded files were also deprived of hardware decoding options.
   - **Fix**: Removed `--http-continuous` entirely. Reprioritized hardware codecs to `mediacodec_jni,mediacodec_ndk,all` for mobile and `mediacodec_jni,avcodec,all` for TV. Optimized network caching to 3000ms, file caching to 2000ms, and added `--drop-late-frames` and `--skip-frames` to maintain smooth 60fps playback without audio-video desync. Enabled hardware decoding and caching options for both network and local downloaded media.
2. **Premature "Next Episode" Prompt Appearing Minutes into Playback**:
   - **Root Cause A (`onVlcEnd`)**: In `onVlcEnd`, there was zero progress or duration verification. When VLC experienced a transient socket drop, buffer stall, or premature stream termination at 2–5 minutes in, `onVlcEnd` unconditionally removed the episode from Continue Watching and called `beginAutoNext()`. This immediately displayed the Next Episode card and automatically jumped to Episode 2 in 8 seconds!
   - **Root Cause B (Bogus VLC Chunk Duration)**: In `showNextEpOverlay`, VLC reported partial chunk lengths (<300s, e.g., 120s) during initial stream buffering. Evaluating `currentTime / duration >= 0.88` at minute 2 (106s / 120s = 88%) triggered the Next Episode prompt 2 minutes into a 50-minute episode.
   - **Fix**: Implemented strict legitimate ending validation in `onVlcEnd`: `dur > 60 && (ct >= dur - 30 || ct / dur >= 0.90)`. If VLC encounters a network drop at 2–5 minutes in, `beginAutoNext()` is aborted, playback progress is preserved in Continue Watching, and reconnect is debounced. Upgraded `showNextEpOverlay` with strict double-guards: `effectiveDuration >= 300 && currentTime >= 240 && currentTime / effectiveDuration >= 0.88`.
3. **Resume Seeking Resetting to 00:00 & Scrubbing Inconsistencies**:
   - **Root Cause**: In `loadProgress`, `initialSeekDoneRef.current = true` was set before VLC loaded or reported duration. When `onVlcLoad` or `onVlcProgress` fired, they skipped the initial resume seek, starting playback from `00:00:00`. Additionally, `seekTo` only called `vlcPlayerRef.current.seek(ratio)` without synchronizing `setVlcSeek(ratio)`, causing dropped seeks on some Android devices.
   - **Fix**: Only mark `initialSeekDoneRef.current = true` once duration is confirmed (>0). Synchronized `seekTo` with both `vlcPlayerRef.current.seek(ratio)` and `setVlcSeek(ratio)`. Upgraded duration parsing with human-readable string support (`"1h 45m"`, `"1 hr 45 min"`, `"2h"`, `"45 min"`, `"HH:MM:SS"`, `"MM:SS"`).

---

## Line-Level & Cause-Level Audit Trail

### 1. `src/screens/PlayerScreen.js`
- **Location**:
  - Lines 60–115: `MOBILE_VLC_OPTIONS`, `TV_VLC_OPTIONS`, `buildVlcInitOptions`
  - Lines 120–175: `parseDurationSeconds`
  - Lines 360–440: `vlcDurationRef`, `getEffectiveDuration`, duration seeding hook, `showNextEpOverlay`, `useNextEpisodePrefetch`
  - Lines 490–550: `loadProgress`, `initialSeekDoneRef`
  - Lines 650–710: `onVlcEnd`, `isLegitimateEnd` guard
  - Lines 730–800: `seekTo` dual synchronization (`vlcPlayerRef.current.seek` + `setVlcSeek`)
  - Lines 860–930: `handleToggleOrientation`
  - Lines 1040–1070: `panResponder` horizontal seek scrubbing
- **Trigger**:
  - User reported: movies/series stutter and freeze during playback; "Next Episode" button appears within the first few minutes of starting an episode; seeking sometimes resets to 00:00.
- **Modification**:
  - `buildVlcInitOptions`: Removed `--http-continuous`. Added `isNetworkStream` parameter so hardware decoding and caching options are provided for both local and network files, while HTTP header options are applied to network streams.
  - `MOBILE_VLC_OPTIONS`: Changed codec priority to `--codec=mediacodec_jni,mediacodec_ndk,all`. Network caching tuned to 3000ms, file caching to 2000ms. Added `--drop-late-frames` and `--skip-frames`.
  - `TV_VLC_OPTIONS`: Updated codec priority to `--codec=mediacodec_jni,avcodec,all`.
  - `parseDurationSeconds`: Upgraded to handle human-readable formats (`"1h 45m"`, `"1 hr 45 min"`, `"2h"`, `"45 min"`, `"HH:MM:SS"`, `"MM:SS"`) and raw numeric ranges.
  - `getEffectiveDuration`: Resolves episode duration from metadata/route/VLC, prioritizing reliable metadata durations (>=300s) over bogus partial VLC chunk lengths (<300s).
  - `showNextEpOverlay`: Enforced `effectiveDuration >= 300 && currentTime >= 240 && currentTime / effectiveDuration >= 0.88`.
  - `onVlcEnd`: Added `isLegitimateEnd` check (`dur > 60 && (ct >= dur - 30 || ct / dur >= 0.90)`). Early stream drops no longer wipe progress or trigger auto-skip to the next episode.
  - `loadProgress`: Only sets `initialSeekDoneRef.current = true` if `vlcDurationRef.current > 0`, allowing `onVlcLoad` / `onVlcProgress` to seek accurately when VLC opens.
  - `seekTo`: Dispatches both `vlcPlayerRef.current.seek(ratio)` and `setVlcSeek(ratio)`.
  - `panResponder`: Scrubbing delta calculation uses `getEffectiveDuration()`.
  - `handleToggleOrientation`: Toggles between landscape and portrait dynamically.
- **Verification**:
  - Dedicated unit tests in `__tests__/unit/playerStutterAndPrematureNextEpFixes.test.js` (17/17 passed).
  - Full test suite passed (55 suites, 535 tests passed).

### 2. Versioning & Manifest Synchronization
- **Target Files**:
  - `adm/package.json`: Version bumped `1.2.78` -> `1.2.79`.
  - `adm/app.json`: Version bumped `1.2.78` -> `1.2.79`, `versionCode`: `1276` -> `1279`.
  - `adm/android/app/build.gradle`: `versionCode 1279`, `versionName "1.2.79"`.
- **Trigger**: New production release build containing player engine stability and UX fixes.
- **Modification**: Synchronized semantic versions and build codes across all Android and Expo manifests.
- **Verification**: Clean TypeScript check and test pass.

---

## Release Verification
- `npm test`: 55/55 test suites, 535/535 tests passed (100% pass rate).
- `npm run type-check`: 0 errors (`tsc --noEmit`).
- Version: `v1.2.79` (`1279`).
- Release Build: Successful (`assembleRelease --no-daemon` completed cleanly).
- Production Artifacts (`android/app/build/outputs/apk/release/`):
  - `app-arm64-v8a-release.apk` (67.27 MB)
  - `app-armeabi-v7a-release.apk` (72.24 MB)
  - `app-universal-release.apk` (216.38 MB)
  - `app-x86-release.apk` (63.99 MB)
  - `app-x86_64-release.apk` (70.44 MB)


