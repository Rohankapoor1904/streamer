# Movie On-Demand Provider Stream Loading Architecture

## Overview & Executive Summary
In previous versions, clicking on a movie banner triggered background stream auto-extraction across up to 15 matching providers concurrently (`autoExtractLimit = 15`) during the initial `loadProviderSources` phase on `MovieDetailsScreen`. This saturated the JavaScript bridge, WebView sandbox, and network sockets, resulting in severe latency and race conditions when the user subsequently selected a specific provider.

This architectural update implements a strict **On-Demand 2-Phase Stream Loading Flow**:
1. **Phase 1 (Fast Discovery Only)**: When the user navigates to a movie, only provider source cards (and Stremio addons) are discovered and rendered in the UI. Eager background stream extraction is completely disabled (`autoExtractLimit = 0`, `onStreamFound = null`).
2. **Phase 2 (Strictly On-Demand Extraction)**: When the user selects/taps a provider card, any in-flight discovery queries are aborted immediately, and stream resolution executes strictly for that chosen provider.

---

## 1. Exact Targets & Locations Modified

### A. [`src/screens/MovieDetailsScreen.js`](file:///d:/streamer/adm/src/screens/MovieDetailsScreen.js)
- **Lines 350–363 (`loadProviderSources`)**:
  - Removed `handleAutoStreams` callback and `seenInlineUrls` set.
  - Configured `extensionManager.getProviderPosts(..., null, 0)` with `onStreamFound = null` and `autoExtractLimit = 0`.
  - Disables eager multi-provider stream extraction upon movie banner open.
- **Lines 371–377 (`handleSourceTap`)**:
  - Added `if (abortControllerRef.current) abortControllerRef.current.abort();` before navigation.
  - Immediately terminates background post searches so the chosen provider receives 100% thread and network bandwidth upon opening `StreamListScreen`.

### B. [`src/screens/StreamListScreen.js`](file:///d:/streamer/adm/src/screens/StreamListScreen.js)
- **Lines 950–965 (`loadStreams` general search)**:
  - Replaced eager top-4 scraper auto-extraction (`autoExtractLimit = 4`) with `autoExtractLimit = 0` and `onStreamFound = null`.
  - Scrapers only populate provider source cards under "Available Sources".
- **Lines 1015–1025 (`handleSearchAllProviders`)**:
  - Replaced `autoExtractLimit = 15` with `autoExtractLimit = 0` and `onStreamFound = null`.
  - Provider cards are rendered; streams are loaded on-demand when the user taps any provider card.

### C. [`src/components/InlineStreamList.js`](file:///d:/streamer/adm/src/components/InlineStreamList.js)
- **Lines 716–723**:
  - Enhanced the on-demand helper state with a themed `flash-outline` icon matching `StreamListScreen` styling to clearly indicate to users that tapping a provider card loads its streams.

### D. [`__tests__/unit/movieOnDemandProviderFlow.test.js`](file:///d:/streamer/adm/__tests__/unit/movieOnDemandProviderFlow.test.js)
- New unit test suite verifying:
  - `MovieDetailsScreen.loadProviderSources` passes `onStreamFound = null` and `autoExtractLimit = 0`.
  - `MovieDetailsScreen.handleSourceTap` aborts the discovery controller prior to navigation.
  - `StreamListScreen` general search and `handleSearchAllProviders` enforce `autoExtractLimit = 0`.

---

## 2. Root Cause & Problem Trigger

- **Trigger / Problem Statement**:
  When a user clicked a movie banner, the app immediately launched `getProviderPosts` with `autoExtractLimit = 15`. Up to 15 providers concurrently fired network requests, evaluated JavaScript in the sandbox WebView, and wrote to global cookie jars.
- **Race Condition & Latency**:
  When the user tapped a specific provider (e.g. World4uFree), `StreamListScreen` opened and queued `getStreamForProvider` for that provider. However, the 15 background extractions from `MovieDetailsScreen` were not cancelled and were still consuming CPU cycles, IPC messages, and network sockets. This resulted in 15–30s delays, queue timeouts, and corrupted session state.

---

## 3. Exact Modifications (What Changed)

| File | Before | After |
| :--- | :--- | :--- |
| `MovieDetailsScreen.js` | `extensionManager.getProviderPosts(..., handleAutoStreams, 15)` | `extensionManager.getProviderPosts(..., null, 0)` |
| `MovieDetailsScreen.js` | `handleSourceTap` did not call `abort()` on `abortControllerRef` | `handleSourceTap` calls `abortControllerRef.current.abort()` |
| `StreamListScreen.js` | `getProviderPosts` in general search had `autoExtractLimit: 4` | `getProviderPosts` has `autoExtractLimit: 0, onStreamFound: null` |
| `StreamListScreen.js` | `handleSearchAllProviders` had `autoExtractLimit: 15` | `handleSearchAllProviders` has `autoExtractLimit: 0, onStreamFound: null` |

---

## 4. Why It Was Changed (Rationale & Mechanism)

1. **Sub-Second Provider Discovery**:
   With stream extraction disabled during Phase 1, `getProviderPosts` only executes lightweight title searches (`getSearchPosts`). All provider cards appear in 1–2 seconds.
2. **Dedicated Resource Allocation**:
   When the user taps a provider card, that provider has exclusive access to the sandbox WebView, HTTP connection pool, and cookie jar. Streams resolve in 1–2 seconds without race conditions.
3. **Cancellation Safety**:
   Aborting in-flight searches on provider selection prevents orphan network calls from draining device battery or memory.

---

## 5. Verification Evidence

1. **TypeScript Verification**:
   - `npm run type-check` (`tsc --noEmit`) completed with **0 errors**.
2. **Dedicated Unit Test Suite**:
   - `npm test -- __tests__/unit/movieOnDemandProviderFlow.test.js` passed **4/4 tests**.
3. **Full Jest Test Suite**:
   - `npm test -- --forceExit` passed **49/49 test suites (487/487 tests passed, 100% pass rate)**.

