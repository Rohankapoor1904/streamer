# Player Quality Selection, Audio Synchronization, and Continue Watching Resume Fixes (v1.2.53)

## Overview & Executive Summary
In v1.2.53, three critical playback and player issues reported by users are addressed with robust, production-grade solutions:
1. **Dynamic Quality Resolution Display & Provider Stream Switcher**: When a user selected a stream (e.g. 1080p), the player controls displayed "Auto" instead of the active resolution. Furthermore, opening the Quality menu only displayed static dummy options (`['Auto', '4K', '1080p', '720p', '480p']`) that set a local state variable without changing the stream. In v1.2.53, the player displays the real resolution badge (e.g., 1080p, 720p), dynamically queries all available resolutions/servers from the active provider, displays them with file size and checkmarks, and allows the user to switch resolutions seamlessly during playback, resuming at the exact playback position (`currentTime`).
2. **Audio/Video Frame Synchronization during Initial Loading**: During initial stream startup, VLC would begin outputting decoded audio through the hardware speakers while the loading screen overlay was still displayed (`MIN_OVERLAY_DISPLAY_MS = 1400`) and the video hardware decoder was still processing keyframes. This caused sound to be heard 1.5–2 seconds before the picture became visible. In v1.2.53, the VLC audio stream is strictly muted (`muted={muted || isMutedSeeking || isInitialLoading || !isFirstFrameRendered || volume <= 0.001}`) until the first video frame is decoded and rendered, ensuring audio and picture start in perfect unison.
3. **Continue Watching Playback Error Resolution (Legacy Port 8888 & Stream Refresh)**: Resuming movies or series from Continue Watching frequently failed with "Playback Error: VLC could not play this stream. Try opening in an external player." Investigation identified two root causes: legacy Continue Watching records stored the defunct port `:8888` (instead of embedded gateway `:3045`), and when direct HTTP streams expired, cold launches failed to query installed addons because the React `addons` state was empty. In v1.2.53, all legacy `:8888` URLs are automatically sanitized to `:3045` on load and resume, and `refreshCurrentStream` automatically reads `@adm_addons_v1` from AsyncStorage and includes inbuilt addons, successfully refreshing expired streams and resuming playback seamlessly.

---

## Detailed Line-Level Audit Trail

### 1. Player Quality Selection & Resolution Switcher

- **Exact Targets & Locations**:
  - `src/screens/PlayerScreen.js`: Lines 815–824 (initial quality extraction), Lines 839–897 (background stream hydration), Lines 3958–3970 (`activeQualityLabel`), Lines 3971–4035 (`currentStream`, `currentProviderName`, `availableQualityOptions`), Lines 4036–4065 (`handleSwitchStream` timestamp carryover & quality update), Lines 4066–4080 (`handleSelectQualityOption`), Lines 5685–5725 (Quality Modal layout).
  - `src/screens/StreamListScreen.js`: Lines 334–346, 380–392 (forwarding `quality`, `stream`, `selectedStream` to Player).
- **Root Cause & Trigger**:
  - `StreamListScreen` passed only `url` without `quality` or `stream` params to `PlayerScreen`.
  - `qualityIndex` was initialized to 0 (`QUALITY_OPTIONS[0]` = 'Auto').
  - The Quality modal previously mapped static chips that merely executed `setQualityIndex(idx)`, never initiating a stream switch or listing the provider's alternative resolutions.
- **Exact Modification**:
  - Extracted quality using `extractQualityFromText` and route params (`route.params?.quality || route.params?.stream?.quality`).
  - Added background hydration `useEffect` when streams are missing on cold resume.
  - Computed `activeQualityLabel`: returns `selectedQuality` first, then real decoder height, then `initialQuality`, falling back to 'Auto'.
  - Derived `availableQualityOptions` filtered by `currentProviderName` (with server name, badge, and file size).
  - Replaced static chip grid in Quality Modal with interactive `trackButton` list with checkmark for active stream.
  - Updated `handleSwitchStream` to save `carryPos` to `savedPositionRef.current`, `setSavedPosition(carryPos)`, and set `selectedQuality(newStream.quality)`.
- **Why It Was Changed**:
  - Users expect to see their selected quality (e.g. "1080p") and be able to switch to 720p or 4K on the fly without exiting to the stream list.

---

### 2. Audio & Video Synchronization on Initial Loading

- **Exact Targets & Locations**:
  - `src/screens/PlayerScreen.js`: Line 1440 (`const [isFirstFrameRendered, setIsFirstFrameRendered] = useState(false);`), Line 2523 (`onVlcPlaying`), Line 4610 (`<VlcPlayer ... muted={...} />`).
- **Root Cause & Trigger**:
  - VLC audio decoders initialize and push PCM audio packets almost instantaneously (~150ms).
  - Video hardware decoders take 500–1500ms to parse keyframes and configure Android Surface textures.
  - The cinematic loading overlay is held for `MIN_OVERLAY_DISPLAY_MS = 1400` for smooth UI presentation.
  - Because `<VlcPlayer>` had `muted={muted || isMutedSeeking || volume <= 0.001}`, audio leaked into device speakers while the loading screen was still visible.
- **Exact Modification**:
  - Destructured `isFirstFrameRendered` state.
  - Updated `<VlcPlayer>` muted prop:
    ```jsx
    muted={muted || isMutedSeeking || isInitialLoading || !isFirstFrameRendered || volume <= 0.001}
    ```
  - `onVlcPlaying` sets `setIsFirstFrameRendered(true)` upon receiving the first rendered frame.
- **Why It Was Changed**:
  - Eliminates jarring premature dialogue/music leakage before the video frame is displayed, providing a synchronized cinematic playback start.

---

### 3. Continue Watching Playback Error Resolution

- **Exact Targets & Locations**:
  - `src/utils/continueWatching.js`: Lines 22–26 (sanitizing URLs in `load()`), Lines 488–492 (replacing `@adm_gateway_host` with `@adm_gateway_host_v1` and default `'127.0.0.1:3045'`).
  - `src/screens/DiscoverScreen.js`: Lines 329–355 (CWCard click), Lines 1463–1487 (CW menu modal resume).
  - `src/screens/SeeAllScreen.js`: Lines 58–84 (SeeAll CWCard click), Lines 274–298 (SeeAll CW menu modal resume).
  - `src/screens/PlayerScreen.js`: Lines 798 (sanitizing incoming url), Lines 2855–2885 (`refreshCurrentStream` reading `@adm_addons_v1` and `getInbuiltAddons()`).
- **Root Cause & Trigger**:
  - Historical Continue Watching records contained `http://127.0.0.1:8888/api/stream...`. The local gateway server operates on port `3045`. Connecting to `8888` threw immediate connection refused errors, triggering the "Playback Error" dialog.
  - When direct HTTP streams expired, `refreshCurrentStream` in `PlayerScreen` failed on cold start because the React `addons` prop was empty `[]`.
- **Exact Modification**:
  - Replaced all occurrences of `:8888` with `:3045` across `continueWatching.js`, `DiscoverScreen.js`, `SeeAllScreen.js`, and `PlayerScreen.js`.
  - Updated `refreshCurrentStream` to fall back to AsyncStorage `@adm_addons_v1` and `getInbuiltAddons()`.
  - Passed `resumePosition` when navigating to `StreamList` so the user never loses progress even if fallback is required.
- **Why It Was Changed**:
  - Prevents fatal VLC playback errors when resuming items from Continue Watching and ensures seamless playback.

---

## Verification & Testing Evidence

1. **TypeScript Type Check**:
   - Command: `npx tsc --noEmit`
   - Result: Exit code 0, 0 type errors.
2. **Full Unit Test Suite**:
   - Command: `npm test`
   - Result: 37 test suites passed, 388 tests passed.
3. **Dedicated Fix Unit Tests**:
   - File: `__tests__/unit/playerQualityAudioCwFixes.test.js`
   - Command: `npx jest __tests__/unit/playerQualityAudioCwFixes.test.js`
   - Result: 13 tests passed, 1 suite passed.
