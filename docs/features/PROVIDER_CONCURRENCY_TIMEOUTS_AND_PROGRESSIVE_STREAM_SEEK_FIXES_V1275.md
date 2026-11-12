# Provider Concurrency, Timeout Realignment & Progressive Stream Seek Fixes (v1.2.75)

## 1. Overview & Upstream Comparison
A deep comparative analysis between upstream `vega-app` (`https://github.com/vega-org/vega-app` at commit `073d47e`, tag `v5.3.2`) and our application `adm` revealed two fundamental root causes:
1. **Premature Provider Failures**: Providers frequently timed out during post searching and stream resolution due to aggressive concurrency and inadequate timeouts that starved the single-threaded WebView sandbox.
2. **Download-Only / Progressive Streams Seek-to-Zero Reset**: Forward (+10s) and rewind (-10s) seeks on direct progressive streams reset playback to `00:00:00` because unknown duration evaluated to a relative ratio of `0`, which dispatched `seek(0)` to the native LibVLC player.

---

## 2. Granular Audit Trail

### Issue A: Download-Only & Progressive Stream Seeking Resets to 0:00
- **Exact Target & Location**:
  - `adm/src/screens/PlayerScreen.js`
  - Lines 176–220: `buildVlcInitOptions` and new `parseDurationSeconds` helper.
  - Lines 1595–1630: `getEffectiveDuration` hook and metadata duration seeding effect.
  - Lines 2015–2040: `loadProgress` immediate seek calculation.
  - Lines 2860–2875 & 2940–2960: `onVlcLoad` and `onVlcProgress` resume seek calculations.
  - Lines 3590–3630: `seekBy` callback.
  - Lines 3805–3835: `seekTo` callback.
  - Lines 4250–4325: `onTimelineResponderGrant`, `onTimelineResponderMove`, and `onTimelineResponderRelease`.
- **Root Cause & Trigger**:
  `react-native-vlc-media-player` accepts a relative progress ratio from `0.0` to `1.0` (mapping to `libvlc_media_player_set_position`). In direct progressive downloads (MP4/MKV over HTTP) without immediate `Content-Length` or index headers, LibVLC reports duration as `0`. When `vlcDurationRef.current <= 0`, `seekBy` evaluated `const ratio = dur > 0 ? clamp(target / dur + ..., 0, 1) : 0;` which resolved to `0`, calling `vlcPlayerRef.current.seek(0)`. This commanded LibVLC to seek directly to the beginning (`00:00:00`).
- **Exact Modification (What Changed)**:
  1. Added `parseDurationSeconds(val)` supporting string runtimes (`"120 min"`, `"90m"`), numbers in minutes, and timestamps in seconds or milliseconds.
  2. Implemented `getEffectiveDuration` which cascades through `vlcDurationRef.current` -> React `duration` state -> `savedDurationRef.current` -> `route.params.meta.runtime` -> `route.params.meta.duration` -> `stream.duration`.
  3. Added an effect on mount/params change that seeds `vlcDurationRef.current` and React state `duration` with the metadata runtime if VLC duration has not yet arrived.
  4. In `seekBy`: Added a strict guard `if (dur <= 0) return;` preventing any `seek(0)` from being dispatched to the native player when duration cannot be determined.
  5. In `buildVlcInitOptions`: Injected `--http-cookies`, `--http-forward-cookies`, and `--http-continuous` into LibVLC options so HTTP progressive streams keep authorization and avoid dropping connections across byte-range seeks.
  6. Updated `onTimelineResponderGrant`, `onTimelineResponderMove`, and `onTimelineResponderRelease` to use `getEffectiveDuration()` so timeline scrubbing is responsive even on download-only streams.
- **Why It Was Changed**:
  Prevents catastrophic seek resets to 0:00, guarantees that +10s forward and -10s rewind jump by the expected delta, and keeps scrubber and duration labels properly populated.

---

### Issue B: Many Providers Failing to Fetch Search Post Lists & Streams
- **Exact Target & Location**:
  - `adm/src/utils/ExtensionManager.js`
  - Lines 24–29: `PHASE1_POSTS_TIMEOUT_MS` and `PHASE1_CONCURRENCY`.
  - Lines 1856–1868: `getMetaData` timeout in `_resolveStreamsForPost`.
  - Lines 1915–1928: `getEpisodes` timeout in `_resolveStreamsForPost`.
  - Lines 1996–2022: `TARGET_CONCURRENCY` and `getStream` timeout.
- **Root Cause & Trigger**:
  - In `adm`, `PHASE1_CONCURRENCY` was 16 and `PHASE1_POSTS_TIMEOUT_MS` was only 10,000ms (10s). Starting 16 providers at once, each checking 2–3 title variants, flooded the single-threaded WebView sandbox with up to 48 concurrent tasks. As noted in upstream Vega's `runProviderSearches.ts`, the sandbox runs invokes sequentially and enforces queues. In `adm`, by the time later providers reached execution, the 10s timer expired with `Timeout: Provider::p1-posts exceeded 10000ms`.
  - In `_resolveStreamsForPost`, `providerManager.getStream` was capped at 14,000ms (14s). Scrapers with multi-step bypasses (e.g. MoviesDrive, UHDMovies, HubCloud, GDToT, StreamWish) require 15–30s to resolve redirects, Cloudflare verification, and encrypted tokens. Upstream Vega grants 45,000ms (`useStream.ts`). At 14s, `adm` killed streams prematurely.
- **Exact Modification (What Changed)**:
  1. Reduced `PHASE1_CONCURRENCY` from 16 to 4 to prevent overwhelming the single-threaded bridge.
  2. Increased `PHASE1_POSTS_TIMEOUT_MS` from 10,000ms to 25,000ms (matching upstream Vega's 25s search timeout).
  3. Increased `getMetaData` and `getEpisodes` timeouts from 15,000ms to 25,000ms.
  4. Reduced `TARGET_CONCURRENCY` from 5 to 3 in `_resolveStreamsForPost` to prevent socket and bandwidth congestion on mobile networks.
  5. Increased `getStream` timeout from 14,000ms to 40,000ms (40s), giving complex scrapers ample time to extract streams.
- **Why It Was Changed**:
  Matches upstream Vega's tested concurrency model and timeout parameters, drastically reducing provider search failures and dropped streams.

---

## 3. Verification Evidence
- **Unit Tests**:
  - `__tests__/unit/playerSeekingAndProviderConcurrency.test.js`: Verified runtime parsing, non-zero seek ratio computation, duration fallback, and zero-duration seek guard.
  - Full Jest suite: Ran all 51 test suites, **504 / 504 tests passed**.
- **Type Check**:
  - `npm run type-check` (`tsc --noEmit`): Passed with 0 errors.

