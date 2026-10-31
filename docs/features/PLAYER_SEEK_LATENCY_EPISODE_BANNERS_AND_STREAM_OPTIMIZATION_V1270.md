# Player Seek Latency, Episode Banner Loading, HUD Borderless Refactor, & Progressive Streams (v1.2.70)

## Overview & User Problem Statement
In `v1.2.69`, user testing highlighted 5 critical regressions and usability issues:
1. **Volume & Brightness HUD Boxy Look**: The volume and brightness bars had a noticeable outline box (`borderWidth: 1`, `borderColor: rgba(255, 255, 255, 0.14)`, `elevation: 12`) that felt boxy and heavy instead of sleek, borderless, and floating (Vega parity).
2. **Player Seek Latency (1-2s Hold/Wait & False Buffering Spinner)**: Tapping forward or backward 10s resulted in a 1-2s hold/wait, audio cutting out completely, and the center buffering spinner flashing on screen before resuming.
3. **App Lag / Sluggishness**: Background playback progress ticks (4-8x/sec) triggered constant re-renders across unmemoized modals (episodes modal, settings modal) and redundant state updaters (`setErrorMsg((prev) => prev ? '' : prev)`).
4. **Episode List Modal Banners Not Loading**: Opening the episode drawer inside the player showed empty dark gray boxes for episodes (e.g. S1 E1, E3, E4, E5 in *Nightmares and Daydreams*) because Cinemeta lacked individual thumbnails, `http://` images were blocked by Android cleartext policies, and no fallback to series backdrop/poster existed.
5. **Slow Provider & Stream Loading**: Providers and streams took too long to appear due to 25s search query timeouts on hanging/dead provider domains, random provider concurrency ordering without prioritization, and artificial batch flush debouncing.

---

## Root Causes & Technical Breakdown

### 1. Volume & Brightness HUD Boxy Outline
- **Location**: `src/screens/PlayerScreen.js` (`classicControlOverlayLeft`, `classicControlOverlayRight`).
- **Root Cause**: Explicit `borderWidth: 1`, `borderColor: 'rgba(255, 255, 255, 0.14)'`, and heavy `elevation: 12` gave the pill a boxed frame.
- **Solution**: Removed borders (`borderWidth: 0`, `borderColor: 'transparent'`), eliminated Android elevation (`elevation: 0`), reduced width from 56 to 52, increased pill radius to 20, and applied a frosted background `rgba(18, 18, 22, 0.72)` with a soft drop shadow (`shadowRadius: 8, shadowOpacity: 0.25`).

### 2. Player Seek Latency & Buffering Spinner False Positives
- **Location**: `src/screens/PlayerScreen.js` (`seekBy`, `seekTo`, `isMidPlayBuffering`, `vlcPlayerRef`).
- **Root Cause**:
  1. `setIsMutedSeeking(true)` was muting audio stream via `muted={muted || isMutedSeeking || volume <= 0.001}` with a hardcoded 2000ms delay.
  2. `setIsBuffering(true)` was forced on every 10s seek button tap.
  3. `isMidPlayBuffering` evaluated `(isBuffering || isSeekingRef.current) && !showInitialLoad;`, forcing the center loading spinner to mount on screen for the entire 2000ms seeking guard.
  4. Seeking only updated React state `setVlcSeek(ratio)`, waiting for React reconciliation instead of dispatching immediately to native VLC.
- **Solution**:
  - Removed `setIsMutedSeeking(true)` and deleted the dead `isMutedSeeking` state.
  - Removed artificial `setIsBuffering(true)` calls on seeks; VLC natively reports actual buffer starvation via `onBuffering`.
  - Changed `isMidPlayBuffering = isBuffering && !showInitialLoad;` so seeking never triggers a loading spinner.
  - Dispatched immediate native seek via `vlcPlayerRef.current?.seek(ratio)` (`setNativeProps({ seek: ratio })`).
  - Reduced `seekTimeoutRef` from 2000ms to 400ms.

### 3. App Lag / Sluggishness Reduction
- **Location**: `src/screens/PlayerScreen.js` (`onVlcProgress`, `episodesModalOpen`).
- **Root Cause**:
  1. `onVlcProgress` called `setErrorMsg((prev) => prev ? '' : prev)` on every single tick (4-8 times a second), keeping the React state queue constantly active.
  2. The Episodes modal (`<Modal visible={episodesModalOpen}>`) mapped all 50+ episodes on every render even when closed.
- **Solution**:
  - Replaced redundant `setErrorMsg` call with `if (errorMsgRef.current) { errorMsgRef.current = ''; setErrorMsg(''); }`.
  - Conditioned modal rendering on `{episodesModalOpen && (<Modal ...>)}`.
  - Extracted individual episode cards into a memoized `PlayerEpisodeItem` component (`React.memo`).

### 4. Episode List Modal Banners Loading
- **Location**: `src/screens/PlayerScreen.js`, `src/utils/cinemeta.js`.
- **Root Cause**:
  1. Cinemeta frequently lacks episode thumbnails or provides `http://` links that Android 9+ blocks.
  2. `ep.still_path` in TMDB lacked uniform normalization (leading slash mismatch).
  3. No fallback mechanism to series backdrop/poster (`finalBackground || poster || meta?.background || meta?.poster`) existed; missing thumbnails fell back to empty gray boxes.
  4. In `cinemeta.js`, `needsEpisodeFallback` did not check `!v.thumbnail`.
- **Solution**:
  - Built `PlayerEpisodeItem` with multi-tier image resolution:
    - Normalizes `http://` to `https://`.
    - Normalizes relative TMDB paths: `https://image.tmdb.org/t/p/w300/${raw.replace(/^\/+/, '')}`.
    - Fallback: On error or missing still, automatically displays `fallbackUri` (series backdrop/poster).
    - Added overlay pill badge: `E${epNumber}` on the thumbnail so every card is clearly distinguished.
  - Added background TMDB Season Episode Enricher:
    - Queries `https://api.tmdb.org/3/tv/{tmdbId}/season/{season}` to retrieve official TMDB episode stills and enrich `episodesList`.
  - Updated `cinemeta.js` line 520 to include `!v.thumbnail` in `needsEpisodeFallback`.

### 5. Fast Provider & Streams Progressive Loading
- **Location**: `src/utils/ExtensionManager.js`, `src/screens/StreamListScreen.js`.
- **Root Cause**:
  1. `PHASE1_POSTS_TIMEOUT_MS = 25000;` hung worker concurrency slots on unresponsive mirrors for nearly half a minute.
  2. Providers were iterated in arbitrary order instead of prioritizing fast, high-yield scrapers.
  3. `queueStreams` in `StreamListScreen` delayed the first batch by 100ms.
- **Solution**:
  - Reduced `PHASE1_POSTS_TIMEOUT_MS` to `10000;` (10s fail-fast).
  - Reduced `getStream` timeout from 30s to 14s.
  - Prioritized `HIGH_YIELD_PROVIDERS` (`world4ufree`, `vega`, `cinema`, `moviesdrive`, `moviesmod`, `topmovies`, `bollyflix`, `multistream`, `autoembed`) so fast scrapers run in the first wave.
  - In `StreamListScreen.js`, `queueStreams` flushes immediately on the first batch (`if (streams.length === 0) flushQueuedStreams(signal)`), yielding 0ms initial presentation delay.
  - Resolved `effectiveStreamId` (IMDb ID) in `playTargetEpisode` before querying Stremio addons to prevent next-episode timeouts.

---

## Verification Evidence
1. `tsc --noEmit`: 0 errors.
2. `npx eslint`: 0 errors across `PlayerScreen.js`, `StreamListScreen.js`, `ExtensionManager.js`, `cinemeta.js`.
3. `jest --forceExit`: 47 test suites passed, 474 unit tests passed (including `playerEnhancementsV1270.test.js`).

