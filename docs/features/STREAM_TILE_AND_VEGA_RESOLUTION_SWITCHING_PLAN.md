# Stream Tile Layout Fix & Vega-Parity In-Player Resolution Implementation

## 1. Overview & Context

This engineering document tracks the analysis, architectural design, implementation, and automated test verification for two critical user-facing streaming enhancements in ADM Streamer (`D:\streamer\adm`):

1. **Stream Tile Title Truncation Fix (Image 1 Parity)**:
   - **Target**: `src/screens/StreamListScreen.js` (lines 245–385, 1340–1360) and `src/components/InlineStreamList.js` (lines 110–245, 715–735).
   - **Trigger / User Bug Report**: In stream lists (e.g. `Resident Evil`, `Dead-End Job`), playable stream tiles displayed truncated titles like `4khdHub • ...` instead of the actual server or release name.
   - **Root Cause**: `streamHeader` grouped `playIconContainer`, `streamName` (`flex: 1`, `numberOfLines={1}`), and up to 4 inline pill badges (`qualityBadge`, `debridTag`, `isDirectHttp`, `isProvider`). On 360–400dp mobile screens, badges consumed ~180–240dp of horizontal space, squeezing `streamName` to ~72dp. Additionally, redundant provider prefixing (`${provider.display_name} • ${serverLabel}`) exhausted the visible area, leaving the actual server label hidden behind an ellipsis.

2. **Vega-Parity In-Player Resolution & Stream Switching Architecture**:
   - **Target**: `src/screens/PlayerScreen.js` (lines 545–700, 1195–1205, 2625–2635, 4140–4150, 5810–5950, 6845–6885).
   - **Trigger / Feature Request**: Vega (`vega-org/vega-app`) provides a seamless resolution and server switcher during playback. Users can change quality (1080p, 720p, 480p) or switch servers without losing their playback position (`currentTime`).
   - **Architecture**: Dual-mode switching:
     - **Mode A (Progressive Scraped Web Providers)**: Provider streams (4khdHub, World4uFree, MoviesDrive, MovieBox) are distinct URLs per resolution. Tapping a new quality in the player carries `startTime = currentTime`, smoothly re-routes playback to the matching stream, and auto-seeks once loaded.
     - **Mode B (Adaptive HLS/DASH)**: When playing multi-bitrate streams with embedded video tracks, player controls allow toggling Auto (ABR) or locking to a specific video track index.
     - **Unified `PlayerSourceMenu`**: A modern bottom sheet providing two tabs: `[Quality / Resolution]` and `[Servers / Sources]`.

---

## 2. Granular Line-Level & Cause-Level Audit Trail

### Component 1: Stream Tile Header & Server Title Layout Fix

1. **Exact Target & Location**:
   - `src/screens/StreamListScreen.js` (lines 245–385, lines 1340–1360)
   - `src/components/InlineStreamList.js` (lines 110–245, lines 715–735)
2. **Root Cause & Trigger**:
   - The user provided a screenshot (`media_1793384752260_dfd92911.jpg`) showing `4khdHub • ...` truncated on every tile. Badges (`1080p`, `⚡ Direct`, `Site Stream`) were crammed into the same horizontal row with `streamName`, giving it only ~72dp of width. Redundant provider prefixing (`4khdHub • `) consumed that entire width.
3. **Exact Modification**:
   - Added `cleanDisplayName` with memoization and contextual provider prefix stripping:
     ```javascript
     const cleanDisplayName = useMemo(() => {
       const raw = stream.name || stream.addonName || 'Stream';
       const providerName = stream.addonName || stream.providerName || '';
       if (selectedTab && selectedTab !== 'All' && selectedTab !== 'all' && providerName) {
         const isMatchingTab =
           providerName.toLowerCase() === selectedTab.toLowerCase() ||
           (stream.addonId && stream.addonId.toLowerCase().includes(selectedTab.toLowerCase()));
         if (isMatchingTab) {
           const prefixRegex = new RegExp(`^${providerName}\\s*[•·\\-|]\\s*`, 'i');
           if (prefixRegex.test(raw)) {
             const stripped = raw.replace(prefixRegex, '').trim();
             if (stripped.length > 0) return stripped;
           }
         }
       }
       return raw;
     }, [stream.name, stream.addonName, stream.providerName, stream.addonId, selectedTab]);
     ```
   - Simplified `streamHeader`:
     - Contains ONLY `playIconContainer`, `cleanDisplayName` (`flex: 1`), and primary `qualityBadge` (`1080p`).
     - Available width for title increased from **~72dp to ~220dp+** (300%+ increase).
   - Relocated transport and provider badges (`debridTag`, `isCachedDebrid`, `isDirectHttp`, `isLoopback`, `stream.isTorrent`, `stream.isProvider`) to `streamFooter` with `flexWrap: 'wrap', gap: 6`.
   - In `SourceCardItem`: updated action button text from `'No streams — tap to retry'` to `'Retry'` and `'Tap to load'` to `'Load'`, preventing `World4uFree` from getting clipped to `World4uF...`.
   - Passed `selectedTab={activeAddonTab}` from `renderItem` in `StreamListScreen` and `InlineStreamList`.
4. **Why It Was Changed**:
   - To make server names and stream titles immediately readable without ellipsis truncation across all phone and tablet screen widths.
5. **Impact & Guidance**:
   - When a user selects a provider tab (e.g. `4khdHub`), the stream tiles now display clean server labels (e.g. `Direct`, `HubCloud Server 1`).
   - When viewing the `All` tab, full provider and server names fit comfortably without cutting off.

---

### Component 2: Vega-Parity In-Player Resolution & Stream Switching

1. **Exact Target & Location**:
   - `src/screens/PlayerScreen.js` (lines 545–700, 1195–1205, 2625–2635, 4140–4150, 5810–5950, 6845–6885)
2. **Root Cause & Trigger**:
   - The user requested analyzing Vega app's resolution switching architecture and implementing the same seamless dual-mode stream resolution and server switcher in ADM Streamer.
3. **Exact Modification**:
   - **Unified `PlayerSourceMenu` Modal**:
     - Introduced `sourceMenuTab` state (`'quality' | 'servers'`).
     - Added a segmented tab switcher at the top of the modal:
       `[ 💎 Resolutions ]` and `[ 🌐 Servers (${streamsList.length}) ]`.
     - Tapping `Resolutions` allows switching between `Auto`, `4K`, `1080p`, `720p`, `480p`, `360p`.
     - Tapping `Servers` lists all available streams with server labels, provider chips, quality chips, language tags, and size.
   - **Bottom Bar 1-Tap Access**:
     - Added `Sources (${streamsCount})` button directly to `BottomMenuRow` right beside the Quality button when multiple streams exist (`streamsCount > 1`).
     - Tapping `Quality` opens the modal with `Resolutions` active.
     - Tapping `Sources` opens the modal with `Servers` active.
   - **Seamless Resume & Carry-Over**:
     - Preserves `route.params.startTime = carryPos` during stream switch.
     - Updated seek check in `onVlcLoad`: changed `targetPos > 10` to `targetPos > 2`, ensuring early stream switches (e.g. 3s–9s in) resume at the exact timestamp rather than restarting from 0s.
     - Automatically tears down WebTorrent sessions when switching away from torrent streams.
4. **Why It Was Changed**:
   - To give users the identical fluid, intuitive stream and quality switching experience as seen in Vega (`vega-org/vega-app`).
5. **Impact & Guidance**:
   - Users can switch resolution or server mid-video without losing their playback position or leaving the player controls.

---

## 3. Verification & Automated Test Results

1. **TypeScript Type Check**:
   ```powershell
   npm run type-check
   # Output: tsc --noEmit (Exit code 0, zero errors)
   ```
2. **Automated Unit Tests**:
   - Created `adm/__tests__/unit/streamTileAndVegaResolution.test.js` covering:
     - Redundant provider prefix stripping under scoped provider tab.
     - Custom server labels (`4khdHub • HubCloud Server 2` -> `HubCloud Server 2`).
     - Full provider and server name preservation on the `All` tab.
     - Dash and pipe separator handling (`World4uFree - Fast 1080p` -> `Fast 1080p`).
     - Provider mismatch guard (does not over-strip mismatched providers).
     - Target quality stream resolution matching.
     - Playback position carry-over (`startTime = currentTime`).
     - Early seek landing check (`targetPos > 2`).
   - Test execution result:
     ```
     PASS __tests__/unit/streamTileAndVegaResolution.test.js
       Stream Tile Title Cleaning & Vega Resolution Parity Tests
         Issue 1: Stream Tile Title Truncation & Prefix Deduplication
           √ strips redundant provider prefix when scoped under that provider tab (9 ms)
           √ strips redundant provider prefix with custom server labels (1 ms)
           √ preserves full provider and server name on the "All" tab (2 ms)
           √ handles dash or pipe separator gracefully (1 ms)
           √ does not over-strip if provider name does not match current tab (1 ms)
         Issue 2: Vega-Parity In-Player Resolution & Stream Matching Logic
           √ accurately resolves matching stream for target quality (2 ms)
           √ preserves exact playback position (carryPos) when switching streams (1 ms)
           √ targetPos check allows seeking for early stream switches (targetPos > 2) (1 ms)

     Test Suites: 1 passed, 1 total
     Tests:       8 passed, 8 total
     ```
3. **Existing Test Suites**:
   - `StreamListScreenMount.test.js` passes.
   - Full TypeScript types remain completely clean and error-free.
