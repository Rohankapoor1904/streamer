# Vega App Player Resolution & Server Handling Architecture & Parity Implementation

## 1. Overview & Context

This engineering document records the complete architecture analysis of **Vega App** (`https://github.com/vega-org/vega-app`) regarding how it determines, shows, and handles video player resolution and servers, and details the parity implementation integrated into ADM Streamer (`D:\streamer\adm`).

---

## 2. Vega App Architecture Breakdown: How Vega Handles Resolution & Servers

From our source-code investigation of `vega-org/vega-app` (`src/components/PlayerSourceMenu.tsx`, `src/lib/player/playbackQuality.ts`, `src/lib/hooks/useStream.ts`, `src/lib/hooks/useStreamResumePosition.ts`, and `src/screens/home/Player.tsx`):

### A. Intelligent Resolution Classification (`playbackQuality.ts`)
1. **Cinematic Widescreen Cropped Aspect Classification**:
   - High-definition and 4K films are frequently cropped to 2.35:1 or 2.40:1 letterbox (e.g. `1920x800`, `1920x808`, `3840x1600`, `1280x534`).
   - A naive check on raw height (`height >= 1080`) would mistakenly classify `1920x800` as `720p` (since 800 < 1080).
   - Vega calculates:
     $$\text{resolution} = \text{width} ? \max(\min(\text{width}, \text{height}), \frac{\max(\text{width}, \text{height}) \times 9}{16}) : \text{height}$$
   - This scales $1920 \times 9 / 16 = 1080$, and nearest standard candidate from `[144, 240, 360, 480, 576, 720, 1080, 1440, 2160, 4320]` resolves accurately to **1080p** (and $3840 \times 9 / 16 = 2160$ to **4K**).
2. **Priority Hierarchy**:
   - **Priority 1**: Explicitly selected video track height (if multi-track ABR / HLS).
   - **Priority 2**: Decoded video frame dimensions reported by media engine (`decodedSize`).
   - **Priority 3**: Fallback regex parsing of stream title / quality metadata (`\b\d{3,4}p\b`, `\b\d+x\d+\b`, `2K`, `4K`, `8K`).
3. **Quality Glyph Mapping (`getQualityIconName`)**:
   - 4K / 2160p+ $\rightarrow$ `'sparkles'`
   - 2K / 1440p $\rightarrow$ `'sparkles-outline'`
   - 1080p / 720p / SD $\rightarrow$ `'film-outline'`
   - Auto / ABR $\rightarrow$ `'options-outline'`

### B. In-Player Display & Interaction Design
1. **Loading / Buffering Screen Server Quick Switcher**:
   - When a video is in its warm-up/buffering state (`isInitialLoading`), Vega renders an interactive server pill under the loader:
     `[Server Icon] {server_title} [Quality Pill] [>]`
   - If a server hangs, is dead, or slow, users can tap this button directly from the loading screen without needing to exit the player.
2. **Bottom Menu Bar Controls**:
   - Shows active playback quality badge (`1080p`, `4K`, `720p`, `Auto`) with the corresponding icon.
   - Shows `Sources (${streamsCount})` for direct 1-tap access to server list.
3. **Dual-Tab Source & Resolution Menu (`PlayerSourceMenu`)**:
   - **Servers Tab**: Lists available streams with redundant provider prefix deduplication (`cleanServerTitle`), quality tags, language badges, and file sizes.
   - **Resolutions Tab**: Segmented tab allowing resolution selection (`Auto`, `4K`, `1080p`, `720p`, `480p`) mapped to corresponding streams or tracks.

### C. Seamless State & Progress Carry-Over (`useStreamResumePosition`)
- When switching servers:
  - Carries `carriedPosition = livePosition > 5 ? livePosition : state.carriedPosition`.
  - When the new stream finishes loading, seeks immediately to `carriedPosition`.
  - Flushes old video dimensions and track state to avoid stale metadata bleeding into the new source.

---

## 3. Granular Line-Level & Cause-Level Audit Trail

### Target 1: `src/utils/playbackQuality.js` (New Engine)
1. **Exact Target & Location**:
   - `src/utils/playbackQuality.js` (lines 1–170).
2. **Root Cause & Trigger**:
   - Widescreen letterbox movie files (e.g. `1920x800`) were misclassified as `720p` instead of `1080p`, and `3840x1600` was misclassified as `1440p` instead of `4K`. Redundant provider prefixes (`4khdHub • 4khdHub • Server 1`) caused visual noise and truncation.
3. **Exact Modification**:
   - Implemented `standardHeight(size)` with Vega's 16:9 retained-width normalization formula.
   - Implemented `getPlaybackQuality(decodedSize, sourceQuality, tracks)` adhering to priority order.
   - Implemented `getQualityIconName(height, fallbackQuality)`.
   - Implemented `cleanServerTitle(stream, selectedProvider)` to remove repetitive prefixing.
4. **Why It Was Changed**:
   - To match Vega's accurate resolution detection and clean server title presentation.
5. **Impact & Guidance**:
   - Centralized, fully unit-tested resolution logic reusable across player and list screens.

### Target 2: `src/screens/PlayerScreen.js`
1. **Exact Target & Location**:
   - `src/screens/PlayerScreen.js` (lines 75–83, 1165–1172, 1565–1575, 2625–2645, 4060–4080, 4155–4170, 5425–5455, 6005–6030, 7050–7090).
2. **Root Cause & Trigger**:
   - Missing quick server switcher on the initial loading screen forced users to exit the player on slow/dead servers; decoded dimensions were only storing height without width, breaking widescreen letterbox detection; server list in modal suffered from double-prefixing.
3. **Exact Modification**:
   - Added `activeVideoSize` state (`{ width: 0, height: 0 }`) and reset it in `resetInitialLoadState()`.
   - Updated `onVlcLoad` to capture both `videoWidth` and `videoHeight` from VLC metadata and resolve standard height via `standardHeight({ width: w, height: h })`.
   - Updated `activeQualityLabel` to use `getPlaybackQuality(activeVideoSize, selectedQuality || initialQuality)`.
   - Updated `qualityIconName` to use `getQualityIconName`.
   - Added Vega-parity `loadingServerSwitcherBtn` under the animated title on `stremioLoaderContainer`.
   - Integrated `cleanServerTitle` in the server list items and on the loading button.
4. **Why It Was Changed**:
   - To provide the exact UX and handling mechanism used in Vega.
5. **Impact & Guidance**:
   - Users can now switch servers right from the loading screen without backing out.
   - Widescreen 1080p and 4K streams now accurately display `1080p` and `4K`.

---

## 4. Verification & Automated Test Evidence

1. **TypeScript Type Check**:
   ```powershell
   npm run type-check
   # Output: tsc --noEmit (Exit code 0, zero errors)
   ```
2. **Automated Unit Tests**:
   - Created `adm/__tests__/unit/playbackQuality.test.js`:
     - 16:9 standard resolution checks (1920x1080, 1280x720, 3840x2160, 854x480, 640x360).
     - Cinematic widescreen letterbox tests (1920x800 -> 1080p, 1920x808 -> 1080p, 3840x1600 -> 2160p/4K, 1280x534 -> 720p).
     - Decoded frame size priority over source quality labels.
     - Fallback quality string parsing and icon resolution.
     - Redundant provider prefix stripping and fallback server naming.
   - Combined Test Execution:
     ```
     PASS __tests__/unit/playbackQuality.test.js
     PASS __tests__/unit/streamTileAndVegaResolution.test.js
     PASS __tests__/unit/playerQualityAudioCwFixes.test.js
     PASS __tests__/unit/playerLoadingIntroCwFixes.test.js

     Test Suites: 4 passed, 4 total
     Tests:       48 passed, 48 total
     ```

