# Downloaded Movie Public Storage & Playback Fixes (v1.2.76)

## 1. Exact Target & Location
- **`android/app/src/main/java/com/rohan/admclone/AppStorageModule.kt`**:
  - Lines 334–474: Added `@ReactMethod fun saveToDownloads(...)` and `@ReactMethod fun deleteDownload(...)` for direct MediaStore `MediaStore.Downloads` and filesystem export to the phone's public `Download/ADM/` directory.
- **`node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java`** and **`scripts/patch-vlc.js`**:
  - Lines 425–432: Added URI scheme detection (`content://`, `file://`, `http://`, `https://`) so that LibVLC parses `Uri.parse(uriString)` and creates `Media(libvlc, uri)` instead of treating `content://` as a raw POSIX path.
- **`src/context/DownloadContext.js`**:
  - Lines 7: Added `NativeModules` import.
  - Lines 1366–1440: Implemented `saveFileToDownloads(localUri, filename)` using `NativeModules.AppStorage.saveToDownloads` with `MediaLibrary.createAssetAsync` fallback.
  - Lines 1640–1660 & 1830–1855: Updated finished torrent and HTTP download pipelines to save to the public Downloads folder, clean up internal temporary sandbox files, and register public paths.
  - Lines 1968–2020: Updated `completeDownload` to record `fileUri`, `contentUri`, and `publicPath`, and updated `cancelDownload` to invoke `NativeModules.AppStorage.deleteDownload`.
  - Lines 2145–2160: Added `saveFileToDownloads` to `actionsRef.current`.
- **`src/screens/PlayerScreen.js`**:
  - Lines 1924–1935: Added `isLocalTarget` check in `startErrorDebounce` to provide helpful download failure messaging instead of false gateway offline error.
  - Lines 3375–3390 & 3410–3420: Guarded `onVlcError` and `retryPlayback` so local file playback errors do not trigger online addon stream refresh requests.
  - Lines 5132–5165: Added `isLocalUri` check (`file://` or `content://`) and passed `isNetwork: isNetworkStream || isLocalUri` to `VlcPlayer` so VLC initializes `Media(libvlc, Uri)`.
- **`src/screens/CompletedScreen.js`**, **`src/screens/HomeScreen.js`**, **`src/screens/LibraryScreen.js`**:
  - Updated `handlePlay` to pass `isLocalFile: true`, `mediaTitle`, and `url`.
  - Updated `CompletedScreen` copy path to copy `item.publicPath || item.fileUri` (`/storage/emulated/0/Download/ADM/...`).
- **`__tests__/unit/downloadPublicStorageAndPlayback.test.js`**:
  - Comprehensive unit test suite covering public downloads storage, MediaStore indexing, VLC URI handling, and player error guards.

---

## 2. Root Cause & Trigger
1. **Downloaded Movie Playback Error**:
   - When a movie completed downloading, `DownloadContext` previously called `MediaLibrary.createAssetAsync`, which returned an Android ContentProvider URI (`content://media/external/video/media/...`).
   - When the user tapped Play from Completed/Downloads, `PlayerScreen.js` saw `audioUrl.startsWith('content://')` and set `isNetworkStream = false`.
   - In `ReactVlcPlayerView.java`:
     ```java
     if (isNetwork) {
         Uri uri = Uri.parse(uriString);
         m = new Media(libvlc, uri);
     } else {
         m = new Media(libvlc, uriString);
     }
     ```
     Because `isNetwork` was `false`, it called `new Media(libvlc, uriString)`. LibVLC's string constructor treats the URI as a raw POSIX filesystem path (`open("content://...", O_RDONLY)`). That path does not exist on disk, causing LibVLC to immediately fire native errors and display the player error card.
   - For `file://` URIs, LibVLC's raw path constructor also failed to parse `file:///...` prefixes without decoding.
2. **Downloaded Movie Not Shown in Phone Storage "Downloads" Folder**:
   - `DownloadContext.js` previously downloaded files to `FileSystem.documentDirectory` (`/data/user/0/com.streamer.adm/files/...`), which is an app-private sandbox completely hidden from file managers.
   - `MediaLibrary.createAssetAsync()` moved files into `DCIM/Streamer` or `Pictures/Streamer`, completely bypassing the standard Android `/storage/emulated/0/Download` directory. Users checking their device's default File Manager -> "Downloads" tab found nothing.

---

## 3. Exact Modification (What Changed)
1. **Public Downloads Storage via Native Module**:
   - Added native `saveToDownloads` in `AppStorageModule.kt`. On Android 10+ (API 29+), it utilizes `MediaStore.Downloads.EXTERNAL_CONTENT_URI` with relative path `Environment.DIRECTORY_DOWNLOADS + "/ADM"`. On Android 9 and lower, it writes directly to `Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS) + "/ADM/"`.
   - Automatically runs `MediaScannerConnection.scanFile` so device video players, Gallery apps, and File Managers (Files by Google, Samsung My Files, etc.) immediately register the file.
   - Returns human-readable `filePath`, `fileUri`, and `contentUri`.
2. **Local Media VLC Playback Engine Fix**:
   - Patched `ReactVlcPlayerView.java` in `scripts/patch-vlc.js`: if `uriString` starts with `content://`, `file://`, `http://`, or `https://`, it automatically parses `Uri.parse(uriString)` and creates `Media(libvlc, uri)`.
   - In `PlayerScreen.js`, defined `isLocalUri = Boolean(audioUrl && (audioUrl.startsWith('file://') || audioUrl.startsWith('content://')))` and passed `isNetwork: isNetworkStream || isLocalUri`. This allows LibVLC Android's `Media(ILibVLC, Uri)` to open `content://` via `ContentResolver.openFileDescriptor` or `file://` via `nativeNewFromLocation`.
3. **Local Player Watchdog & Retry Isolation**:
   - In `PlayerScreen.js`, guarded `onVlcError`, `retryPlayback`, and `startErrorDebounce` with `isLocalTarget`. Local files no longer trigger online Stremio/provider stream refreshes or display false "local torrent gateway is not running" alerts.
4. **Downloads UI & Management Parity**:
   - `CompletedScreen.js`, `HomeScreen.js`, and `LibraryScreen.js` now pass `isLocalFile: true` and clean titles to `PlayerScreen`.
   - "Copy Path" in `CompletedScreen` now copies the actual device path (`/storage/emulated/0/Download/ADM/<filename>`).
   - Deleting a download invokes `NativeModules.AppStorage.deleteDownload` to cleanly remove both the public file and MediaStore entry.

---

## 4. Why It Was Changed (Rationale & Mechanism)
- **Scoped Storage Compliance**: Direct POSIX writing to shared storage on Android 10+ causes permission violations. `MediaStore.Downloads` is the sanctioned Android platform API for writing files to the public `Download` directory without requesting broad all-files access permissions.
- **LibVLC Android Architecture**: LibVLC's JNI layer requires an Android `android.net.Uri` object to access files through `ContentResolver`. Passing string paths to `content://` always triggers POSIX `ENOENT`. Parsing with `Uri.parse()` satisfies LibVLC's internal `nativeNewFromFd` and `nativeNewFromLocation` pathways.

---

## 5. Impact & Guidance
- **User Impact**: Downloaded movies appear directly in the phone's native "Downloads" folder and File Manager, and play instantaneously in the app's player without playback error dialogs.
- **Compatibility**: Supports Android 7 through Android 15 (minSdk 24, compileSdk/targetSdk 36).
- **Storage Footprint**: Deletes intermediate sandbox files in `documentDirectory` after copying to public downloads, preventing duplicate disk consumption.

---

## 6. Verification Evidence
1. **Kotlin Native Compilation**:
   - `cd adm/android && .\gradlew.bat compileDebugKotlin compileDebugJavaWithJavac` succeeded in `3m 22s` with 0 errors.
2. **TypeScript & Linter**:
   - `npm run type-check` passed with 0 errors.
3. **Automated Unit Testing**:
   - All 52 test suites (511 unit tests) passed cleanly with 100% success rate:
     ```
     PASS __tests__/unit/playerEnhancementsV1270.test.js
     PASS __tests__/unit/downloadPublicStorageAndPlayback.test.js
     PASS __tests__/unit/continueWatching.test.js
     ...
     Test Suites: 52 passed, 52 total
     Tests:       511 passed, 511 total
     ```

