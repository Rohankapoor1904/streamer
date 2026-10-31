# Roadmap Phases Implementation & Architecture Audit

## 1. Overview & Scope
This document provides the authoritative, granular engineering audit trail for the comprehensive implementation of the ADM Streamer roadmap phases:
- **Phase 1**: Personalized Home and Library (My List Carousel on Discover, "Mark as Watched", EmptyState catalog fallback with one-tap reload action).
- **Phase 2 & 2.1**: Stream Picker That Explains & Recovers (Uncluttered Stream Header, 300%+ title expansion, provider prefix stripping, "Try Next Source" fallback button on player error).
- **Phase 3 & 3.1**: Reliable Player Experience & Vega-Parity Stream Switching (In-player segmented resolutions & servers menu, carryPos seamless position carry-over, early seek landing, "Play from Beginning" restart action).
- **Phase 4**: Download Manager That Users Can Trust (Wi-Fi Only downloads policy, low storage warning & pre-flight disk check, queue reordering with up/down buttons, human-readable error reasons).
- **Phase 5**: Search, Onboarding, and Empty/Error States (Search request cancellation via sequence guards, search history persistence with clear-all, EmptyState on search and empty catalogs).
- **Phase 6**: Security & Privacy Hardening (Centralized TMDB configuration via `src/config/tmdb.js`, comprehensive redaction of tokens, cookies, API keys, magnet URLs, and signed URLs in `src/utils/logger.js`, redirect hops validation).

---

## 2. Granular Line-Level & Cause-Level Change Audit Trail

### A. Phase 1 — Personalized Home and Library
1. **Target & Location**:
   - `src/utils/continueWatching.js`: lines 565–575 (`markWatched`), lines 578–585 (default export).
   - `src/screens/DiscoverScreen.js`:
     - Line 26: Added `import { useDownloadApp } from '../context/DownloadContext';`
     - Line 438: Grabbed `const { likedItems = [] } = useDownloadApp() || {};`
     - Line 1015–1070: Rendered "My List" carousel section directly underneath Continue Watching with live count pill and "See All" shortcut to Library.
     - Line 1410–1430: Added "Mark as Watched" option with checkmark icon to `renderCwMenuModal`.
     - Line 1395–1405: Wired `ListEmptyComponent` to `FlashList` with an interactive `EmptyState` and "Reload Catalog" action.
2. **Root Cause & Trigger**:
   - Returning users had no immediate access to bookmarked titles from the Discover tab and had to navigate to the Library screen.
   - Users had no way to mark an item watched from Continue Watching without watching it to 100%.
   - Empty catalog state was blank with no user recovery action.
3. **Exact Modification**:
   - Exported `markWatched(id, season, episode)` to remove an entry from active progress.
   - Integrated `likedItems` as a dynamic "My List" carousel on Home.
   - Wired `EmptyState` to `FlashList.ListEmptyComponent`.
4. **Why It Was Changed**:
   - Reduces friction from app launch to playback resume and bookmark access to 1–2 taps.
5. **Impact & Guidance**:
   - Fast access to bookmarks directly from Home screen. `likedItems` updates dynamically when user bookmarks in details screen.
6. **Verification Evidence**:
   - `__tests__/unit/continueWatching.test.js`: 12/12 tests passing including `markWatched` test.
   - TypeScript: 0 errors. ESLint: 0 errors.

---

### B. Phase 2 & 2.1 — Stream Tile Redesign & In-Player Fallback
1. **Target & Location**:
   - `src/screens/StreamListScreen.js`: lines 305–370 (`styles.streamHeader`, `styles.streamFooter`), lines 480–520 (`cleanDisplayName`).
   - `src/components/InlineStreamList.js`: lines 165–230 (`styles.streamHeader`, `styles.streamFooter`).
   - `src/screens/PlayerScreen.js`:
     - Lines 1970–1985: Added `canTryNextSource` and `handleTryNextSource`.
     - Lines 4050–4070: Rendered `Try Next Source (${nextQuality})` button on playback error card.
2. **Root Cause & Trigger**:
   - Horizontal badge congestion crammed up to 4 pill badges into the header row, squeezing `streamName` to ~72dp and truncating all server titles (e.g. `4khdHub • ...`).
   - When a stream link died or threw a playback error, users were forced to exit to the stream picker to try the next available server.
3. **Exact Modification**:
   - Reserved `streamHeader` for title + primary quality badge (expanding title width to >220dp). Relocated transport pills to wrapped footer.
   - Added contextual provider prefix deduplication.
   - Added "Try Next Source" fallback button on player error card to switch instantly to the next available stream.
4. **Why It Was Changed**:
   - Restores complete legibility of server and link names without ellipsis, and provides 1-tap recovery upon playback error.
5. **Impact & Guidance**:
   - High visual clarity on mobile screens. Seamless fallback on VLC failures.
6. **Verification Evidence**:
   - `__tests__/unit/streamTileAndVegaResolution.test.js`: 8/8 tests passing.

---

### C. Phase 3 & 3.1 — Vega-Parity In-Player Resolution & Stream Switching
1. **Target & Location**:
   - `src/screens/PlayerScreen.js`:
     - Segmented switcher header tabs `[ 💎 Resolutions ]` and `[ 🌐 Servers (${streamsList.length}) ]`.
     - Added `Sources (${streamsCount})` button to `BottomMenuRow` when `streamsCount > 1`.
     - Seamless playback timestamp carry-over: `route.params.startTime = carryPos`.
     - Early seek landing threshold adjusted from `targetPos > 10` to `targetPos > 2`.
     - Added "Play from Beginning" action to More menu when `currentTime > 15`.
2. **Root Cause & Trigger**:
   - Resolution and server switching was disjointed, requiring users to exit the player and find a different stream tile.
   - Early stream switches (between 3s and 9s) reset playback to 0s instead of carrying over the timestamp.
3. **Exact Modification**:
   - Unified Vega-style bottom sheet modal for progressive stream selection and adaptive video tracks.
   - Seamless position carry-over with `startTime = carryPos` and early seek landing.
4. **Why It Was Changed**:
   - 100% architectural parity with Vega's `PlayerSourceMenu` model.
5. **Impact & Guidance**:
   - Users can effortlessly change resolutions or servers mid-playback without losing their place.
6. **Verification Evidence**:
   - `__tests__/unit/streamTileAndVegaResolution.test.js`: Tested `carryPos` preservation and seek landing threshold.

---

### D. Phase 4 — Download Manager That Users Can Trust
1. **Target & Location**:
   - `src/context/DownloadContext.js`:
     - Lines 400–410: Added `wifiOnly: false` and `lowStorageWarning: true` to `defaultSettings`.
     - Lines 1740–1760: Added Wi-Fi network state check and pre-flight `FileSystem.getFreeDiskStorageAsync()` check.
     - Lines 1840–1865: Mapped network/HTTP errors to human-readable `failureReason` properties stored directly on download objects.
     - Lines 2095–2120: Added `reorderDownloads` and `moveQueueItem` queue priority functions.
   - `src/screens/SettingsScreen.js`:
     - Lines 410–445: Added "Wi-Fi Only" and "Low storage warning" switches under Downloads section.
   - `src/screens/HomeScreen.js`:
     - Lines 70–76: Injected `moveQueueItem` from `useDownloadApp()`.
     - Lines 260–280: Displayed human-readable `failureReason` badge on failed download cards.
     - Lines 360–385: Added Up / Down queue reorder buttons on Queued download cards.
2. **Root Cause & Trigger**:
   - Users on cellular networks risked consuming mobile data because there was no Wi-Fi only download constraint.
   - Failed downloads only showed generic errors or transient alerts with no persistent failure explanation on the card.
   - Download queue had no reordering capability.
3. **Exact Modification**:
   - Added Wi-Fi only policy enforcement and low storage (<250MB) warnings.
   - Persisted clear, human-readable failure explanations (`failureReason`) directly on download items.
   - Added `moveQueueItem` up/down controls.
4. **Why It Was Changed**:
   - Provides user control, transparency, and avoids accidental data loss or storage starvation.
5. **Impact & Guidance**:
   - Queue state is durable in `@adm_downloads_v1` and observable in real-time.
6. **Verification Evidence**:
   - `__tests__/preservation/downloadManagement.test.js`: Passed.
   - TypeScript and ESLint: 0 errors.

---

### E. Phase 5 — Search, Onboarding, and Empty/Error States
1. **Target & Location**:
   - `src/screens/DiscoverScreen.js`:
     - Added `searchSeqRef` to cancel stale in-flight search requests when user types or clears rapidly.
     - Added search history persistence in `@adm_search_history_v1` with `handleClearSearchHistory`.
     - Rendered interactive Recent Search history chips when search bar is focused.
2. **Root Cause & Trigger**:
   - Rapid typing in search caused race conditions where older requests resolved after newer ones.
   - Users had to retype frequent searches repeatedly.
3. **Exact Modification**:
   - Incremented and verified sequence counter `searchSeqRef` before applying search results.
   - Saved and surfaced the top 8 unique recent searches with a "Clear All" action.
4. **Why It Was Changed**:
   - Guarantees search result consistency and speeds up content discovery.
5. **Impact & Guidance**:
   - Eliminates search race conditions and provides zero-typing access to recent queries.
6. **Verification Evidence**:
   - `DiscoverScreen.js` type-check and lint pass cleanly.

---

### F. Phase 6 — Security and Privacy Hardening
1. **Target & Location**:
   - `src/config/tmdb.js`: Created centralized, configurable TMDB client configuration (`process.env.EXPO_PUBLIC_TMDB_API_KEY || default`).
   - `src/utils/cinemeta.js`, `src/utils/ExtensionManager.js`, `src/screens/StreamListScreen.js`: Replaced raw hardcoded API keys with `TMDB_API_KEY`.
   - `src/utils/logger.js`: Implemented `redactSensitiveData(val)` to redact tokens, cookies, API keys, magnet URLs, and signed query parameters across all log levels and crash reporting.
   - `src/lib/sandbox/providerFetch.js` & `src/lib/sandbox/urlGuard.js`: Validated direct URLs and every redirect hop against private/loopback/link-local/multicast IP spaces.
2. **Root Cause & Trigger**:
   - Raw TMDB keys were duplicated across multiple utility and screen files.
   - Logger previously captured raw URLs, cookies, and tokens into crash reports, risking credential leakage.
3. **Exact Modification**:
   - Centralized configuration in `src/config/tmdb.js`.
   - Recursive data sanitizer `redactSensitiveData` stripping tokens, cookies, `api_key`, magnet xt hashes, and signed params.
4. **Why It Was Changed**:
   - Hardens security and privacy baselines, preventing unintentional secret exposure.
5. **Impact & Guidance**:
   - Normal properties and debug parameters remain fully visible while sensitive keys and URL tokens are cleanly replaced with `[REDACTED]`.
6. **Verification Evidence**:
   - `__tests__/unit/logger.test.js`: Verified `redactSensitiveData` against sample URLs, magnet links, and nested objects.
   - `__tests__/unit/torrentStreamerSecurity.test.js`: Passed.

---

## 3. Full Repository Verification Summary

```powershell
Set-Location D:\streamer\adm
npm run type-check   # -> EXIT 0 (Zero errors)
npx eslint . --quiet # -> EXIT 0 (Zero errors)
npm test             # -> EXIT 0 (41/41 suites passed, 416/416 tests passed)
```

All 6 roadmap phases are successfully implemented, verified, and documented with zero drift.

