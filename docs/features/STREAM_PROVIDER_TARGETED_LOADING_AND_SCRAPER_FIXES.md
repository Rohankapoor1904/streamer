# Stream Provider Targeted Loading & Upstream Scraper Bug Fixes

## 1. Overview & Problem Context
In `v1.2.59`, when a user navigated to a media detail page (`MovieDetailsScreen`) and tapped a specific provider/source card (e.g. `World4uFree`), the app encountered two critical issues:
1. **Issue 1 (All Providers Re-queried on Single Provider Tap)**:
   - When the user selected a single provider from the sources list, `StreamListScreen` opened and began extracting streams for that provider, but the UI displayed `"Searching providers... Found 1 provider(s)"` along with progress indicators like `"18 found • 7 checking • 7 no match"`.
   - **Mechanism**: `loadStreams()` unconditionally launched a global provider search (`extensionManager.getProviderPosts(..., 15)`) across 20+ installed providers with `PHASE1_CONCURRENCY = 16` and auto-extracted streams on up to 15 matched providers concurrently, saturating the JS thread, rate limiters, and network sockets while the user's selected provider waited in line.
   - Additionally, `sources` state was cleared on mount (`setSources([])`), discarding the card the user had just tapped until the global scraper rediscovered it.
2. **Issue 2 (Provider Metadata Found but Stream Extraction Failed)**:
   - In the outer provider list, a provider card matched and was displayed (e.g., `World4uFree` -> `Resident Evil 2026 Hindi [Line] 1080p 720p 480p`), but upon tapping to load streams, the app reported `"No streams — tap to retry"`.
   - **Root Cause**:
     - Upstream `world4u/stream.js` prioritized `mediafire`, which currently returns HTTP 403 (Cloudflare Turnstile challenge) on live domains.
     - Upstream `world4u/stream.js` contained a hardcoded test URL (`https://photolinx.space/download/SzbPKzt6YMO`) and hardcoded expired cookie (`PHPSESSID=f2211def...`) instead of using the dynamic `url` extracted from `fastilinks` (`https://photolinx.beauty/download/...`) and capturing dynamic session cookies from the response headers.

---

## 2. Granular Line-Level Audit Trail

### A. `adm/src/screens/MovieDetailsScreen.js`
- **Location**: Lines 877–900 (`handleSourceTap`)
- **Root Cause & Trigger**: When the user tapped an individual source card in `MovieDetailsScreen`, only `targetProvider`, `targetProviderName`, `targetPostLink`, and `targetPostTitle` were passed in navigation params. Properties like `quality`, `size`, `languages`, `altPostLinks`, and the full `sources` array were discarded, causing `StreamListScreen` to lose the card context on mount.
- **Modification**:
  - Forwarded `targetQuality: source.quality`, `targetSize: source.size`, `targetLanguages: source.languages`, `targetAltPostLinks: source.altPostLinks`, `targetSource: source`, and `initialSources: sources`.
  - Added `sources` to the `useCallback` dependency array to ensure fresh references.
- **Rationale**: Preserves discovered source metadata and avoids wiping out pre-existing sources when transitioning between screens.

### B. `adm/src/screens/StreamListScreen.js`
- **Location**:
  - Route params destructuring (lines 526–552): Destructured `targetQuality`, `targetSize`, `targetLanguages`, `targetAltPostLinks`, `targetSource`, `initialSources`. Computed `hasTargetChoice` and `targetSourceCard`.
  - State initialization (lines 576–590): Initialized `sources` with `initialSources` or `[targetSourceCard]` so the tapped source card renders immediately without waiting for a re-scrape. Initialized `loadingSourceIds` with `targetProvider` or `targetAddon`.
  - Lifecycle hook (lines 615–640): Synchronized `initialSources` and `targetSourceCard` into `sources` and set `loadingSourceIds` on navigation param changes.
  - `loadStreams` (lines 645–870):
    - When `targetProvider` or `targetAddon` is present (`isSingleTargetFlow`), execute stream resolution *strictly* for the selected target.
    - Omit the background multi-provider scraper fanout (`getProviderPosts(..., 15)`) in targeted mode to prevent rate limiting, thread saturation, and redundant network calls.
    - Pass `targetAltPostLinks` into `getStreamForProvider` to try runner-up post links if the primary post has expired or changed.
  - UI Header (lines 1400–1418):
    - When `hasTargetChoice` is true, replaced the static `"Tap to load streams"` label with an interactive `"Search All Sources"` button linked to `handleSearchAllProviders`.
  - UI Loading Footer (lines 1465–1475):
    - Shows `"Loading streams from <selected source>..."` instead of `"Searching providers... Found X provider(s)"` when in single-target mode.
- **Rationale**: Guarantees sub-second stream loading for the user's explicitly tapped provider while retaining on-demand full search capability.

### C. `adm/src/utils/ExtensionManager.js`
- **Location**: Lines 1000–1035 (`_patchProviderStreamModule`), 1063–1066 (`downloadProviderModules`), 1163–1167 (`getProviderModules`)
- **Root Cause & Trigger**: Upstream provider module for `world4u` had defective code for `photolinx` and prioritized Cloudflare-blocked `mediafire`.
- **Modification**:
  - Created `_patchProviderStreamModule(providerValue, streamCode)`:
    1. Reorders `fastiLinks` link extraction to prefer `photolinx` over `mediafire` (`$$$('a:contains("photolinx")').attr("href")||$$$('a:contains("mediafire")').attr("href")`).
    2. Replaces hardcoded dummy test URL `"https://photolinx.space/download/SzbPKzt6YMO"` with dynamic `url`.
    3. Replaces static expired cookie with dynamic cookie extraction from the response headers (`cookie:(photolinxRes&&photolinxRes.headers&&photolinxRes.headers.get("set-cookie"))||""`).
  - Integrated into both `getProviderModules` (local cache read) and `downloadProviderModules` (remote fetch) so existing and newly downloaded modules are automatically patched.
- **Rationale**: Fixes the `"No streams — tap to retry"` failure for World4uFree and provides a reusable runtime patching pattern for upstream provider defects.

---

## 3. Verification & Evidence
1. **Unit Tests**:
   - `npm test -- --forceExit`:
     - **39/39 test suites passed** (100%).
     - **404/404 tests passed**.
     - Includes new dedicated test suite `__tests__/unit/targetedStreamsAndWorld4uPatch.test.js` validating the patcher and altPostLinks fallback.
2. **TypeScript Compilation**:
   - `npm run type-check`: 0 errors.
3. **Android Gradle Compilation**:
   - `compileDebugKotlin`: Completed successfully with Kotlin 2.0.21.
4. **Version Bump**:
   - `v1.2.60` (versionCode `1260`) across `package.json`, `app.json`, and `android/app/build.gradle`.



---

## 4. Hotfix: Error Boundary Triggered Upon Selecting Provider (v1.2.61)

### Problem Statement & Symptom
Immediately after tapping any provider or addon card from `MovieDetailsScreen`, the app opened `StreamListScreen` and crashed into the ErrorBoundary recovery screen:
> "Something went wrong"
> "Your data is safe. Tap Retry to continue."

### Root Cause
1. **Missing `useMemo` Import in `StreamListScreen.js`**:
   - `const targetSourceCard = useMemo(...)` was introduced at line 549 of `StreamListScreen.js`.
   - However, line 1 of `StreamListScreen.js` imported `{ useEffect, useRef, useState, useCallback } from 'react'`, omitting `useMemo`.
   - During the initial render of `StreamListScreen`, JavaScript threw an immediate `ReferenceError: Property 'useMemo' doesn't exist` (or `useMemo is not defined`), aborting render before any JSX was returned.
   - `ErrorBoundary` caught the unhandled render exception and displayed the "Something went wrong" screen.
2. **Navigation Parameter Serialization**:
   - In `MovieDetailsScreen.js`, `sources` and `source` were passed directly without stripping complex non-serializable object properties (such as nested Stremio addon manifest structures).

### Modifications
1. **`StreamListScreen.js`**:
   - Updated line 1 import to include `useMemo`:
     ```javascript
     import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
     ```
   - Stabilized `useEffect` dependencies by removing mutable object references (`initialSources`, `targetSourceCard`) and keeping primitive route params `[id, season, episode, targetProvider, targetPostLink, targetAddonId]`.
2. **`MovieDetailsScreen.js`**:
   - Mapped `targetSource` and `initialSources` to pure plain serializable objects containing only string/boolean/primitive properties:
     ```javascript
     targetSource: source ? { providerValue: source.providerValue, providerName: source.providerName, postLink: source.postLink, altPostLinks: Array.isArray(source.altPostLinks) ? source.altPostLinks : [], postTitle: source.postTitle, quality: source.quality, languages: Array.isArray(source.languages) ? source.languages : [], size: source.size, isTorrent: !!source.isTorrent, isAddon: !!source.isAddon, isProvider: !!source.isProvider } : null,
     initialSources: Array.isArray(sources) ? sources.map(s => ({ providerValue: s.providerValue, providerName: s.providerName, postLink: s.postLink, altPostLinks: Array.isArray(s.altPostLinks) ? s.altPostLinks : [], postTitle: s.postTitle, quality: s.quality, languages: Array.isArray(s.languages) ? s.languages : [], size: s.size, isTorrent: !!s.isTorrent, isAddon: !!s.isAddon, isProvider: !!s.isProvider })) : [],
     ```
3. **Automated Mount Verification**:
   - Added unit test `__tests__/unit/StreamListScreenMount.test.js` rendering `StreamListScreen` with mocked navigation and targeted parameters, validating that it renders `World4uFree`, post titles, and controls with zero exceptions.


---

## 5. Live Stream Extraction Fix & Upstream Sandbox TDZ Resolution (v1.2.62)

### Problem Statement & User Report
On the detail page (`MovieDetailsScreen`), the user tapped `World4uFree` -> `Resident Evil 2026 Hindi [Line] 1080p 720p 480p`. `StreamListScreen` opened, but stream loading failed and displayed:
> `World4uF... 1080p ! No streams — tap to retry`
> `Tap any provider or addon above to load streams`

### Root Cause & Investigation
Deep diagnostic tracing and live endpoint testing revealed three interrelated issues:
1. **Temporal Dead Zone (TDZ) ReferenceError in Sandbox WebView**:
   - In `ExtensionManager._patchProviderStreamModule`, the patch attempted to forward the `set-cookie` header by replacing `cookie:"PHPSESSID=f2211def..."` with:
     ```javascript
     'cookie:(photolinxRes&&photolinxRes.headers&&photolinxRes.headers.get("set-cookie"))||""'
     ```
   - In upstream `world4u/stream.js`, `cookie:"PHPSESSID=f2211def..."` appears **twice**:
     - 1st occurrence: in the options for `const photolinxRes = yield fetch(...)`.
     - 2nd occurrence: in the options for `const photolinxRes2 = yield fetch(`${photolinxBaseUrl}/action`, ...)`.
   - JavaScript's `.replace(string, ...)` only replaces the **first** occurrence.
   - This evaluated `photolinxRes` inside the argument expression of `fetch()` *before* `const photolinxRes` was initialized, throwing a fatal `ReferenceError: Cannot access 'photolinxRes' before initialization` in the sandbox WebView on every extraction attempt.
2. **Session Cookie Mismatch & "Invalid access token"**:
   - The initial GET request to Photolinx contained a hardcoded dummy cookie (`PHPSESSID=f2211def...`), which prevented PHP from issuing a fresh session cookie (`Set-Cookie: null`).
   - The second request (`/action`) then lacked a valid matching PHP session, causing the endpoint to respond with `{ error: 'Invalid access token' }` and 0 streams.
   - Removing the static cookie from the first GET allows the server to issue a fresh session cookie, which is stored in `providerCookieJar` and passed to `/action`.
3. **Dead Seed URL Mirror**:
   - In `ExtensionManager.getSeedUrls()`, `world4u` / `w4u` was seeded with `https://world4ufree.farm`, which is dead (`fetch failed`). The active live mirror in upstream `urls.json` is `https://world4ufree.center`.

### Exact Modifications (v1.2.62)
1. **`adm/src/utils/ExtensionManager.js`**:
   - **Lines 522–524 (`getSeedUrls`)**:
     Updated seed URLs for `w4u`, `world4u`, and `world4ufree` from `https://world4ufree.farm` to `https://world4ufree.center`.
   - **Lines 1003–1060 (`_patchProviderStreamModule`)**:
     - **Fastilinks prioritization**: Reorders `fastilinksLink` to prefer `photolinx` over `mediafire` (`$$$('a:contains("photolinx")').attr("href") || $$$('a:contains("mediafire")').attr("href")`).
     - **Dynamic Photolinx URL**: Replaces `"https://photolinx.space/download/SzbPKzt6YMO"` with dynamic `url`.
     - **Clean initial GET**: Strips the hardcoded `cookie:"PHPSESSID=..."` and any previously cached TDZ string from the first fetch, ensuring no `ReferenceError` and allowing the server to issue a fresh session.
     - **Forward real session cookie to `/action`**: Replaces the second fetch's cookie with `cookie:((photolinxRes&&photolinxRes.headers&&(photolinxRes.headers.get("x-set-cookie")||photolinxRes.headers.get("set-cookie")))||""),Referer:url`.
2. **`adm/__tests__/unit/targetedStreamsAndWorld4uPatch.test.js`**:
   - Added unit test verifying that real minified upstream `stream.js` code is patched without TDZ errors.
   - Added unit test verifying that stale/corrupted cached bundles in AsyncStorage are repaired on read.
3. **Version Bump**:
   - Bumped to `v1.2.62` / `versionCode 1262` across `package.json`, `app.json`, and `android/app/build.gradle`.

### Verification Evidence
1. **Live Scraping Test (`Resident Evil 2026 Hindi [Line]`)**:
   - `1080p` (`https://w4links.space/113306/`) -> `https://...workers.dev/download/m_m5_sbfp3r` (`200 OK`, `video/mkv`, 1.77 GB).
   - `720p` (`https://w4links.space/113310/`) -> `https://...workers.dev/download/57qYc-Wn5E8` (`200 OK`, `video/mkv`).
   - `480p` (`https://w4links.space/113317/`) -> `https://...workers.dev/download/-aEgSOmD8w9` (`200 OK`, `video/mkv`).
2. **Full Automated Test Suite**:
   - `npm test -- --forceExit`: **40/40 suites passed**, **406/406 tests passed**.
3. **Static Analysis**:
   - `npm run type-check`: 0 errors.
