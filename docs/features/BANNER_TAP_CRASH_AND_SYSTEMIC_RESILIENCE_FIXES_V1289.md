# Movie Banner Tap Crash & Systemic React Crashpoint Resilience (v1.2.89 / Build 1289)

## Executive Summary
This document provides the full root cause analysis, architecture remediation, and verification for the fatal crash encountered when tapping the movie hero banner on the `DiscoverScreen`, causing React's root `ErrorBoundary` to catch an uncaught exception and display the fallback screen ("Something went wrong"). In addition to resolving the primary crash causes, a systemic scan of the codebase was conducted to identify and eliminate all other latent React and JavaScript crashpoints.

---

## 1. Problem Description & Visual Evidence
- **User Request**: *"movie banner pr tap karne , crash page aa raha h find the issue and ffix it robsoutlhy ..... fidn out other crashpoints and fix it correctly ...."*
- **Visual Evidence**: User screenshot displayed the app's React `ErrorBoundary` fallback page with "Something went wrong. Your data is safe. Tap Retry to continue." and "Reset App Data".
- **Trigger**: Tapping the top featured movie banner on `DiscoverScreen` (or selecting "Stream Now" / "Details") calls `navigation.navigate('MovieDetails', { item, type })`. As `MovieDetailsScreen` mounts, the component threw an uncaught error during its initial render/commit lifecycle.

---

## 2. Root Cause Analysis

### Root Cause 1: Missing `DeviceEventEmitter` Import (Primary Mount Crash)
- **Location**: `src/screens/MovieDetailsScreen.js:137`
- **Issue**: During the initial `useEffect` on screen mount:
  ```javascript
  const sub = DeviceEventEmitter.addListener(WATCHED_CHANGED_EVENT, ...);
  ```
  However, `DeviceEventEmitter` was **never imported from `'react-native'`**.
- **Impact**: Threw a fatal `ReferenceError: DeviceEventEmitter is not defined` immediately on mount when entering `MovieDetailsScreen` from any card or banner tap.

### Root Cause 2: `genres.map` Type Violation (Metadata Mapping Crash)
- **Location**: `src/screens/MovieDetailsScreen.js:444` & `960`
- **Issue**:
  ```javascript
  const genres = (meta.genres || meta.genre || []).slice(0, 4);
  ```
  When Cinemeta, OMDB, or third-party providers return `genre` or `genres` as a comma-separated string (e.g. `"Action, Adventure"`), calling `.slice(0, 4)` returned a string (e.g. `"Acti"`). Later in the JSX render:
  ```javascript
  {genres.map((g, idx) => ...)}
  ```
- **Impact**: Threw `TypeError: genres.map is not a function`.

### Root Cause 3: Undefined `playerTheme` in `PlayerEpisodeItem`
- **Location**: `src/screens/PlayerScreen.js:931`
- **Issue**: `PlayerEpisodeItem` was defined outside `PlayerScreen` scope where `playerTheme` is not in scope.
- **Impact**: Threw `ReferenceError: playerTheme is not defined` whenever the episode selection sheet rendered.

### Root Cause 4: React Rules-of-Hooks Violations
- **Locations**:
  1. `src/components/InlineStreamList.js:113`: `StreamCardItem` had an early return `if (!stream) return null;` placed before `useMemo` (line 121) and `useCallback` (lines 165, 170).
  2. `src/screens/PlayerScreen.js:858`: `PlayerEpisodeItem` had an early return `if (!ep) return null;` placed before `useState(false)`.
- **Impact**: Violated React's hook call order rules, leading to runtime invariant failures: `Error: Rendered fewer hooks than expected. This may be caused by an accidental early return statement.`

### Root Cause 5: Unsafe `.split(':')` on Numeric IDs
- **Locations**:
  - `src/screens/MovieDetailsScreen.js`: `imdbId.split(':')` called on numeric TMDB IDs.
  - `src/screens/DiscoverScreen.js:898`, `1678`: `imdbId.split(':')` called on uncoerced IDs.
  - `src/screens/SeeAllScreen.js:269`: `item.id.split(':')` called without coercion or null check.
- **Impact**: Threw `TypeError: imdbId.split is not a function` for numeric IDs.

### Root Cause 6: Hermes `RangeError: Invalid time value` in Episode Dates
- **Location**: `src/screens/MovieDetailsScreen.js:1142`
- **Issue**: `new Date(ep.released).toLocaleDateString(...)` on year-only or non-ISO dates.
- **Impact**: Threw fatal RangeError in Hermes JavaScript engine.

---

## 3. Implemented Solutions

1. **`src/screens/MovieDetailsScreen.js`**:
   - Imported `DeviceEventEmitter` from `'react-native'`.
   - Refactored `genres` to a normalized `useMemo` returning `string[]`:
     ```javascript
     const genres = useMemo(() => {
       const raw = meta.genres || meta.genre;
       if (Array.isArray(raw)) return raw.map(g => (typeof g === 'object' ? g.name || '' : String(g || '')).trim()).filter(Boolean).slice(0, 4);
       if (typeof raw === 'string') return raw.split(',').map(s => s.trim()).filter(Boolean).slice(0, 4);
       return [];
     }, [meta.genres, meta.genre]);
     ```
   - Wrapped episode dates in `formatEpisodeDate(rawDate)` with `try/catch` and `!isNaN(d.getTime())`.
   - Coerced ID splits: `String(imdbId || '').split(':')[0]`.
   - Guarded `availableSeasons`, `currentSeasonEpisodes`, and `visibleEpisodes` against null entries.
   - Sanitized cast and crew arrays so plain objects are never passed directly to `<Text>`.

2. **`src/screens/PlayerScreen.js`**:
   - Moved `useState(false)` to the top of `PlayerEpisodeItem` before any conditional return.
   - Passed `accentColor={accentColor}` prop to `PlayerEpisodeItem` and replaced undefined `playerTheme` references.

3. **`src/components/InlineStreamList.js`**:
   - Reordered `StreamCardItem` to ensure all hooks (`useMemo`, `useCallback`) are called unconditionally at the top of the component before any early return.
   - Guarded against null streams in event handlers.

4. **`src/navigation/navigationRef.js` & `src/navigation/AppNavigator.js`**:
   - Attached `navigationRef` to `<NavigationContainer ref={navigationRef}>`.
   - Exported `resetToHome()` utility to safely recover navigation to `MainTabs`.

5. **`src/components/ErrorBoundary.js`**:
   - Added `Return to Home` button calling `resetToHome()` so users can recover without losing persistent data.
   - Added collapsible `Show Error Details` toggle in release builds for transparent debugging.

---

## 4. Verification

1. **Unit Tests**:
   - Added `__tests__/unit/movieBannerTapAndDetailsMount.test.js` (6 mount scenarios: standard Cinemeta, string genre, string genres, numeric TMDB ID, string director/writer, empty params).
   - Added `__tests__/unit/ErrorBoundary.test.js` (4 scenarios: normal render, crash fallback, Return to Home reset, toggle details).
   - Full test run: **60 passed, 60 total (571 passed, 571 total)**.
2. **Type Checking**:
   - `tsc --noEmit` passed with **0 errors**.
3. **Linting**:
   - Verified 0 React rules-of-hooks violations across the entire codebase.
