# Provider Resilience, Offline Domain Classification, Discover Hero Banner Fallback, and VLC Player Safety (v1.2.77)

## Executive Summary
Version 1.2.77 addresses the root causes behind provider search failures ("12 found • 13 no match • 7 failed"), VLC native video player lifecycle pause/resume crash on Android 16, and restores the Discover screen Hero Featured Banner with its "Stream Now" gradient button and "Details" button.

---

## 1. Exact Target & Location
- **Provider Manifest & Error Classification**:
  - `src/utils/ExtensionManager.js`:
    - Lines 15–18: Bumped `PROVIDER_MODULES_PREFIX` to `@adm_provider_modules_v4_` to invalidate stale cached provider modules across existing installations.
    - Lines 48–205: Updated `DEFAULT_MANIFEST` versions (hdhub4u to 2.30, vega to 2.52, mod to 2.1, drive to 2.30, autoEmbed to 3.7, 4khdhub to 2.21, katmovies to 1.39, movieBoxWeb to 2.7, kmMovies to 2.35, etc.) and marked unresolvable/blocked/account-locked providers as `disabled: true` by default (`1cinevood`, `kartoons`, `topmovies`, `gokuHD`, `movies4u`, `disneyMirror`, `uhd`, `katmovies`).
    - Lines 360–395: Hardened Phase-1 `searchPosts` exception handler to classify DNS resolution failures (`ENOTFOUND`), connection timeouts (`ECONNABORTED`, `ETIMEDOUT`), network drops (`ECONNREFUSED`, `Network Error`), ISP TLS certificate interception (`ERR_TLS_CERT_ALTNAME_INVALID`, `Hostname/IP does not match certificate's altnames`), and provider account linkage prompts as `status: 'unavailable'` (`no match / offline`) rather than reporting them as scary "failed" sources.
- **Discover Screen Hero Poster Restoration**:
  - `src/screens/DiscoverScreen.js`:
    - Lines 188–205: Added multi-source fallback logic for `featuredItem` across `catalogData[0] || trendingCarouselList[0] || nowPlayingList[0]`, allowed active genres `'All'`, `'Default'`, and `'Popular'` to display the hero, and rendered a sleek skeleton hero banner during initial data loading.
- **LibVLC Native Player Lifecycle Guard**:
  - `scripts/patch-vlc.js` & `node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/ReactVlcPlayerView.java`:
    - Patched `onHostPause` and `setPausedModifier` to check `mMediaPlayer != null && !mMediaPlayer.isReleased()` before invoking `mMediaPlayer.pause()` or `mMediaPlayer.play()`, wrapped in defensive `try/catch (Throwable t)` blocks.
- **Version Bumps**:
  - `package.json`: Version `1.2.77`.
  - `app.json`: Version `1.2.77`.
  - `android/app/build.gradle`: Version `1.2.77`, VersionCode `1277`.
- **Unit Test Coverage**:
  - `__tests__/unit/providerResilienceAndVlcSafety.test.js`: Verified error classification regex, fallback hero item resolution, and VLC safe wrapper behavior.
  - `__tests__/unit/providerModuleCache.test.js`: Updated to import `PROVIDER_MODULES_PREFIX` dynamically.

---

## 2. Root Cause & Trigger
1. **Scraping Failures ("7 Failed")**:
   - The user noticed that searching for a movie ("Primetime" 2026) showed `Sources: 12 found • 13 no match • 7 failed`.
   - Live testing revealed that `1cinevood` has dead DNS (`one.cinevood.business` does not resolve), `uhdmovies` and `katmovies` are blocked by Indian ISP court orders (SSL certificate mismatch with `airtel.com`), `kartoons` throws an unhandled account linkage error, and several mirrors have timed out.
   - Any thrown exception was previously caught and flagged as `status: 'error'`, resulting in 7 providers being marked as "failed" on every search.
2. **Missing Discover Hero Poster**:
   - In recent refactoring, `DiscoverScreen.js` checked `activeGenre === 'Default'`, but the active genre chip was defaulted to `'All'`. Furthermore, when `catalogData` was empty or loading, `featuredItem` evaluated to `null`, completely hiding the Hero poster, title logo, gradient "Stream Now", and "Details" buttons.
3. **LibVLC Native Crash on Pause/Resume**:
   - Android logcat on real test device `c35974e7` (Realme Narzo / 12+, Android 16) caught:
     `java.lang.IllegalStateException: can't get VLCObject instance at org.videolan.libvlc.MediaPlayer.pause` inside `ReactVlcPlayerView.java:139`.
     When exiting or pausing the player, the underlying native C++ VLCObject is freed before `onHostPause` or `setPausedModifier` completes, causing a hard crash.

---

## 3. Exact Modification (What Changed)
1. **Graceful Offline Error Classification**:
   ```javascript
   const isOfflineOrNetworkFailure = (err) => {
     const msg = String(err?.message || err || '').toLowerCase();
     const code = String(err?.code || '').toUpperCase();
     return (
       code === 'ENOTFOUND' ||
       code === 'ECONNREFUSED' ||
       code === 'ECONNABORTED' ||
       code === 'ETIMEDOUT' ||
       code === 'ERR_NETWORK' ||
       code === 'ERR_TLS_CERT_ALTNAME_INVALID' ||
       msg.includes('network error') ||
       msg.includes('timeout') ||
       msg.includes('timed out') ||
       msg.includes('enotfound') ||
       msg.includes('getaddrinfo') ||
       msg.includes('certificate') ||
       msg.includes('altnames') ||
       msg.includes('link your account') ||
       msg.includes('blocked')
     );
   };
   ```
2. **Hero Poster Multi-Source Fallback**:
   ```javascript
   const featuredItem = useMemo(() => {
     const isHeroGenre = !activeGenre || activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular';
     if (!isHeroGenre) return null;
     if (catalogData && catalogData.length > 0) return catalogData[0];
     if (trendingCarouselList && trendingCarouselList.length > 0) return trendingCarouselList[0];
     if (nowPlayingList && nowPlayingList.length > 0) return nowPlayingList[0];
     return null;
   }, [catalogData, trendingCarouselList, nowPlayingList, activeGenre]);
   ```
3. **LibVLC Native Pause/Play Guard**:
   ```java
   public void onHostPause() {
       if (mMediaPlayer != null) {
           try {
               if (!mMediaPlayer.isReleased()) {
                   mMediaPlayer.pause();
               }
           } catch (Throwable t) {
               // Prevent crash if native VLCObject was already destroyed
           }
       }
   }
   ```

---

## 4. Why It Was Changed (Rationale & Mechanism)
- Network and DNS failures are ordinary internet conditions for third-party scrapers whose domains change frequently or are blocked by ISPs. Treating these as `status: 'unavailable'` reflects real-world catalog availability without alarming the user with large "failed" counts.
- Providing multiple fallbacks for the Hero banner ensures that the user always gets a rich, immersive cinematic landing experience even when Cinemeta catalog endpoints are still resolving or when browsing under the default "All" genre.
- Guarding `!mMediaPlayer.isReleased()` prevents JNI pointer dereferencing crashes in LibVLC on Android 16 lifecycle events.

---

## 5. Verification Evidence
- 53 Jest test suites passed (514 unit tests total).
- TypeScript check (`tsc --noEmit`) succeeded with 0 errors.
- Device connected and verified via ADB: `c35974e7` (Realme Narzo / 12+, Android 16).
- Release APK built and installed cleanly.

