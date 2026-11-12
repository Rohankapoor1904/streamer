const fs = require('fs');
const path = require('path');

describe('Downloaded Movie Storage & Local Playback Verification', () => {
  const downloadContextSrc = fs.readFileSync(
    path.join(__dirname, '../../src/context/DownloadContext.js'),
    'utf8'
  );
  const playerScreenSrc = fs.readFileSync(
    path.join(__dirname, '../../src/screens/PlayerScreen.js'),
    'utf8'
  );
  const completedScreenSrc = fs.readFileSync(
    path.join(__dirname, '../../src/screens/CompletedScreen.js'),
    'utf8'
  );
  const homeScreenSrc = fs.readFileSync(
    path.join(__dirname, '../../src/screens/HomeScreen.js'),
    'utf8'
  );
  const libraryScreenSrc = fs.readFileSync(
    path.join(__dirname, '../../src/screens/LibraryScreen.js'),
    'utf8'
  );
  const patchVlcSrc = fs.readFileSync(
    path.join(__dirname, '../../scripts/patch-vlc.js'),
    'utf8'
  );
  const appStorageModuleSrc = fs.readFileSync(
    path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/AppStorageModule.kt'),
    'utf8'
  );

  test('DownloadContext implements saveFileToDownloads with NativeModules.AppStorage and MediaLibrary fallback', () => {
    expect(downloadContextSrc).toContain('saveFileToDownloads');
    expect(downloadContextSrc).toContain('NativeModules?.AppStorage?.saveToDownloads');
    expect(downloadContextSrc).toContain('saveResult.fileUri');
    expect(downloadContextSrc).toContain('newUriOrResult.publicPath');
  });

  test('AppStorageModule.kt includes saveToDownloads and deleteDownload ReactMethods', () => {
    expect(appStorageModuleSrc).toContain('fun saveToDownloads(');
    expect(appStorageModuleSrc).toContain('MediaStore.Downloads.getContentUri');
    expect(appStorageModuleSrc).toContain('Environment.DIRECTORY_DOWNLOADS + "/ADM"');
    expect(appStorageModuleSrc).toContain('fun deleteDownload(');
    expect(appStorageModuleSrc).toContain('MediaScannerConnection.scanFile');
  });

  test('PlayerScreen passes isNetwork: isNetworkStream || isLocalUri to VlcPlayer for content:// and file:// playback', () => {
    expect(playerScreenSrc).toContain('const isLocalUri = Boolean(audioUrl && (audioUrl.startsWith(\'file://\') || audioUrl.startsWith(\'content://\')));');
    expect(playerScreenSrc).toContain('isNetwork: isNetworkStream || isLocalUri');
  });

  test('PlayerScreen watchdog and error handlers properly protect local file playback', () => {
    expect(playerScreenSrc).toContain('const isLocalTarget = Boolean(safeUrl && (safeUrl.startsWith(\'file://\') || safeUrl.startsWith(\'/\') || safeUrl.startsWith(\'content://\')));');
    expect(playerScreenSrc).toContain('Could not play downloaded file. The file may be incomplete, moved, or missing.');
    expect(playerScreenSrc).toContain('if (!isLocalTarget && !hasStartedPlayback');
    expect(playerScreenSrc).toContain('if (!isLocalTargetRetry &&');
  });

  test('patch-vlc.js patches ReactVlcPlayerView.java for content:// and file:// URI parsing', () => {
    expect(patchVlcSrc).toContain('uriString.startsWith("content://")');
    expect(patchVlcSrc).toContain('uriString.startsWith("file://")');
    expect(patchVlcSrc).toContain('m = new Media(libvlc, uri);');
  });

  test('CompletedScreen, HomeScreen, and LibraryScreen pass isLocalFile: true when playing downloaded media', () => {
    expect(completedScreenSrc).toContain("isLocalFile: true");
    expect(homeScreenSrc).toContain("isLocalFile: true");
    expect(libraryScreenSrc).toContain("isLocalFile: true");
  });

  test('CompletedScreen copies publicPath over internal URI when user copies file path', () => {
    expect(completedScreenSrc).toContain('item.publicPath || item.fileUri');
  });
});
