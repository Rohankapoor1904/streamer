# TV Series Multi-Season Provider Matching, Download Public Storage, & LibVLC Local Playback Architecture (v1.2.78)

## Overview & Executive Summary
In v1.2.78 (Build 1278), three major system bottlenecks were diagnosed and resolved:
1. **TV Series Provider Search Parity with Vega App**:
   - **Root Cause**: In `ExtensionManager.js`, `extractCoreTitle` and `isExactTitleAndYearMatch` stripped movie release tags but retained TV series season/series tokens and audio channel numbers (e.g. `Season 01 – 02`, `S01-S02`, `5.1`). When comparing title numbers, `isExactTitleAndYearMatch` treated TV series posts containing season numbers as movie sequel mismatches (`sequel_number_mismatch`). For example, searching for "The Terminal List" resulted in 25 scrapers returning results that were immediately discarded by the matcher.
   - **Fix**: Upgraded `extractCoreTitle` with comprehensive TV season/series/episode patterns, ratings (`⭐ 7.9`), audio channels (`5.1`, `7.1`), and tags (`fixed`, `completed`, `primevideo`, `amazon original`). In `isExactTitleAndYearMatch`, when `streamType === 'series'`, season/channel digits are excluded from sequel comparisons, allowing the dedicated multi-season weighting logic to correctly rank and accept posts.
2. **Downloaded Video Playback Failure in LibVLC**:
   - **Root Cause**: In `scripts/patch-vlc.js` & `ReactVlcPlayerView.java`, `new Media(libvlc, Uri.parse(uriString))` was called for `content://` and `file://` URIs, which invokes `libvlc_media_new_location(instance, uri.toString())` in the native C library. LibVLC's C core does not have access to Android's ContentResolver, causing immediate playback errors (`Could not play downloaded file. The file may be incomplete, moved, or missing.`).
   - **Fix**: Patched `ReactVlcPlayerView.java` so that `content://` URIs open a native `ParcelFileDescriptor` (`context.getContentResolver().openFileDescriptor(contentUri, "r")`) and pass `pfd.getFileDescriptor()` to `new Media(libvlc, fd)` (`nativeNewFromFd`). Local `file://` URIs are stripped to clean native filesystem paths and passed to `new Media(libvlc, cleanPath)` (`nativeNewFromPath`).
3. **Download Storage Visibility & Media Sharing**:
   - **Root Cause**: On Android 10+ (API 29+), `MediaStore.MediaColumns.RELATIVE_PATH` strictly requires a trailing slash (`/`). In `AppStorageModule.kt`, `Environment.DIRECTORY_DOWNLOADS + "/ADM"` lacked the trailing slash, causing `resolver.insert` to fail on Android 14/15/16. The download manager fell back to keeping files in the private app sandbox (`/data/user/0/com.rohan.admclone/files/`), making them invisible in phone file managers (Files by Google, My Files) and impossible to share or move.
   - **Fix**: Enforced trailing slash `Environment.DIRECTORY_DOWNLOADS + "/ADM/"` in `AppStorageModule.kt`, added fallback to direct filesystem write in `Download/ADM/`, queried `MediaStore.MediaColumns.DATA` for exact resolved path, and triggered `MediaScannerConnection.scanFile`. In `CompletedScreen.js`, updated Play and Share to seamlessly handle both `contentUri` and `fileUri`.

---

## Line-Level & Cause-Level Audit Trail

### 1. `src/utils/ExtensionManager.js`
- **Location**: `extractCoreTitle`, `ALLOWED_RELEASE_TAGS`, `isExactTitleAndYearMatch`, `DEFAULT_MANIFEST`.
- **Trigger**: "The Terminal List" search returned only 7-8 providers in ADM while Vega App returned 18 providers (`hdhub4u`, `kmmovies`, `zeefliz`, `world4u`, `drive`, `mod` were all rejected as "no match").
- **Modification**:
  - `extractCoreTitle`: Added regex patterns for `seasons?|s\s*\d+`, `episodes?|e\s*\d+`, `5.1|7.1|2.0`, `amazon\s+original|primevideo|completed|fixed`, and star ratings `⭐\s*[\d.]+`.
  - `isExactTitleAndYearMatch`: When `streamType === 'series'`, if the search query itself has no numbers, extra numbers in post titles (season/channel digits) no longer trigger `sequel_number_mismatch`.
  - `DEFAULT_MANIFEST`: Re-enabled `uhd`, `katmovies`, `multi`.
- **Verification**: `terminalListMatchTest.test.js` passed all 4 test cases with 100% exact match ratio.

### 2. `scripts/patch-vlc.js` & `ReactVlcPlayerView.java`
- **Location**: `ReactVlcPlayerView.java` lines 430-460.
- **Trigger**: Downloaded files failed to play from "Completed" tab with error "Could not play downloaded file".
- **Modification**:
  - For `content://` URIs: opened `ParcelFileDescriptor` and initialized `Media` via `pfd.getFileDescriptor()` (`nativeNewFromFd`).
  - For `file://` URIs: converted to clean absolute file path and initialized `Media` via `nativeNewFromPath`.
  - Added `mCurrentPfd` field with lifecycle cleanup in `releasePlayer()`.
- **Verification**: `node scripts/patch-vlc.js` applied successfully.

### 3. `android/app/src/main/java/com/rohan/admclone/AppStorageModule.kt`
- **Location**: `saveToDownloads` method lines 360-440.
- **Trigger**: Downloaded files were trapped in private app sandbox `/data/user/0/...` and missing from device Downloads.
- **Modification**:
  - Fixed `RELATIVE_PATH` to `Environment.DIRECTORY_DOWNLOADS + "/ADM/"` (ending with `/`).
  - Added try-catch fallback to direct filesystem write in `Download/ADM/`.
  - Resolved exact `MediaStore.MediaColumns.DATA` filesystem path.
  - Triggered `MediaScannerConnection.scanFile` so downloads appear in device Files app.
- **Verification**: Clean build and compilation in release APK.

### 4. `src/screens/CompletedScreen.js`
- **Location**: `handlePlay`, `handleShare`, `handleShowInfo`.
- **Trigger**: Inability to play or share downloaded videos from the Completed screen.
- **Modification**:
  - `handlePlay`: Passes `playUri` (`contentUri || fileUri`), along with `contentUri` and `fileUri` params.
  - `handleShare`: Uses `Sharing.shareAsync` with fallback between `contentUri` and `fileUri`, and proper MIME type `video/*`.
  - `handleShowInfo`: Displays storage area (`Phone Storage (Downloads/ADM)` vs `App Storage`) and allows copying the exact public path.
- **Verification**: Clean lint, type-check, and unit test pass.

---

## Release Verification
- `npm test`: 54/54 test suites, 518/518 tests passed (100% pass rate).
- `npm run type-check`: 0 errors.
- Version: `v1.2.78` (`1278`).
- Release Build: Successful (`assembleRelease --no-daemon` in 6m 14s).
- Production Artifacts (`android/app/build/outputs/apk/release/`):
  - `app-arm64-v8a-release.apk` (70.5 MB)
  - `app-armeabi-v7a-release.apk` (75.7 MB)
  - `app-universal-release.apk` (226.8 MB)
  - `app-x86-release.apk` (67.0 MB)
  - `app-x86_64-release.apk` (73.8 MB)

