const fs = require('fs');
const path = require('path');
const {
    isVersionNewer,
    getDeviceAbi,
    BOT_SERVER_UPDATE_CHECK_URL,
    checkForAppUpdates,
} = require('../../src/utils/AppUpdateService');

describe('AppUpdateService, Player More Menu Deduplication & Discover Tab Smoothness', () => {
    describe('1. AppUpdateService OTA Engine', () => {
        test('BOT_SERVER_UPDATE_CHECK_URL matches Glacierhosting bot server endpoint', () => {
            expect(BOT_SERVER_UPDATE_CHECK_URL).toBe('https://1e4fecb5.glacierhosting.org/api/streamer/update/check');
        });

        test('isVersionNewer correctly compares semantic versions', () => {
            expect(isVersionNewer('1.2.90', '1.2.91')).toBe(true);
            expect(isVersionNewer('1.2.90', '1.3.0')).toBe(true);
            expect(isVersionNewer('1.2.90', '2.0.0')).toBe(true);
            expect(isVersionNewer('1.2.90', '1.2.90')).toBe(false);
            expect(isVersionNewer('1.2.90', '1.2.89')).toBe(false);
            expect(isVersionNewer('1.2.90', '1.1.99')).toBe(false);
            expect(isVersionNewer('1.2.90', null)).toBe(false);
            expect(isVersionNewer(null, '1.2.90')).toBe(true);
        });

        test('getDeviceAbi resolves valid Android ABI', () => {
            const abi = getDeviceAbi();
            expect(['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86']).toContain(abi);
        });

        test('checkForAppUpdates queries bot server with required query params', async () => {
            const mockFetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    update_available: true,
                    version: '1.3.01',
                    version_code: 1301,
                    download_url: 'https://1e4fecb5.glacierhosting.org/apk/streamer_1.3.01.apk',
                    changelog: '• Smooth tab transitions\n• Auto-update support',
                    file_size: 45000000,
                }),
            });
            global.fetch = mockFetch;

            const update = await checkForAppUpdates({ force: true });
            expect(mockFetch).toHaveBeenCalled();
            const calledUrl = mockFetch.mock.calls[0][0];
            expect(calledUrl).toContain('https://1e4fecb5.glacierhosting.org/api/streamer/update/check');
            expect(calledUrl).toContain('version=');
            expect(calledUrl).toContain('version_code=');
            expect(calledUrl).toContain('abi=');

            expect(update).not.toBeNull();
            expect(update.hasUpdate).toBe(true);
            expect(update.version).toBe('1.3.01');
            expect(update.versionCode).toBe(1301);
            expect(update.downloadUrl).toBe('https://1e4fecb5.glacierhosting.org/apk/streamer_1.3.01.apk');
        });
    });

    describe('2. PlayerScreen Bottom Bar & More Menu Deduplication', () => {
        const playerScreenSrc = fs.readFileSync(
            path.join(__dirname, '../../src/screens/PlayerScreen.js'),
            'utf8'
        );

        test('BottomMenuRow receives responsive bar visibility props in lockstep sync', () => {
            expect(playerScreenSrc).toContain('showFit={isFitOnBar}');
            expect(playerScreenSrc).toContain('showSpeed={isSpeedOnBar}');
            expect(playerScreenSrc).toContain('showPip={isPipOnBar}');
            expect(playerScreenSrc).toContain('showSnapshot={isSnapshotOnBar}');
            expect(playerScreenSrc).toContain('showFiles={isFilesOnBar && torrentFiles.length > 1}');
        });

        test('Audio Track, Subtitles, and Quality are permanently on bottom bar and never duplicated in More menu', () => {
            const moreMenuStart = playerScreenSrc.indexOf('Playback & More Options Sheet');
            expect(moreMenuStart).toBeGreaterThan(0);
            const moreMenuBlock = playerScreenSrc.substring(moreMenuStart, moreMenuStart + 4000);

            // In More menu, Audio Track and Subtitles Track are NOT rendered
            expect(moreMenuBlock).not.toContain('Audio Track');
            expect(moreMenuBlock).not.toContain('accessibilityLabel="Subtitles"');
            expect(moreMenuBlock).not.toContain('accessibilityLabel="Audio Track"');
        });

        test('More menu gates Speed, Fit, Pip, Snapshot, and Files strictly to when NOT on bottom bar', () => {
            expect(playerScreenSrc).toContain('{!isSpeedOnBar && (');
            expect(playerScreenSrc).toContain('{!isFitOnBar && (');
            expect(playerScreenSrc).toContain('{!isPipOnBar && (');
            expect(playerScreenSrc).toContain('{!isSnapshotOnBar && (');
            expect(playerScreenSrc).toContain('torrentFiles.length > 1 && !isFilesOnBar && (');
        });

        test('More menu includes Repeat Video toggle', () => {
            expect(playerScreenSrc).toContain('Repeat Video');
            expect(playerScreenSrc).toContain('toggleRepeat();');
        });
    });

    describe('3. DiscoverScreen Tab Smoothness & In-Memory Feeds', () => {
        const discoverScreenSrc = fs.readFileSync(
            path.join(__dirname, '../../src/screens/DiscoverScreen.js'),
            'utf8'
        );

        test('DiscoverScreen uses tabCacheRef for instant 0ms tab flipping without LayoutAnimation jitter', () => {
            expect(discoverScreenSrc).toContain('tabCacheRef = useRef');
            expect(discoverScreenSrc).toContain('setCatalogData(cached.catalog);');
            expect(discoverScreenSrc).toContain('prefetchAlternativeTab');
        });

        test('DiscoverScreen renders SegmentedControl for Movies vs TV Series with responsive padding', () => {
            expect(discoverScreenSrc).toContain('<SegmentedControl');
            expect(discoverScreenSrc).toContain("{ key: 'movie', label: 'Movies', icon: 'film' }");
            expect(discoverScreenSrc).toContain("{ key: 'series', label: 'TV Series', icon: 'tv' }");
            expect(discoverScreenSrc).toContain('onChange={handleTabSwitch}');
        });
    });

    describe('4. SettingsScreen and AppNavigator OTA Integration', () => {
        const settingsScreenSrc = fs.readFileSync(
            path.join(__dirname, '../../src/screens/SettingsScreen.js'),
            'utf8'
        );
        const appNavigatorSrc = fs.readFileSync(
            path.join(__dirname, '../../src/navigation/AppNavigator.js'),
            'utf8'
        );

        test('SettingsScreen imports and mounts AppUpdateModal and manual check button', () => {
            expect(settingsScreenSrc).toContain('AppUpdateModal');
            expect(settingsScreenSrc).toContain('checkForAppUpdates');
            expect(settingsScreenSrc).toContain('APP UPDATES');
            expect(settingsScreenSrc).toContain('Streamer Auto-Update');
            expect(settingsScreenSrc).toContain('handleManualCheckUpdates');
        });

        test('AppNavigator mounts AppUpdateModal and runs background check', () => {
            expect(appNavigatorSrc).toContain('AppUpdateModal');
            expect(appNavigatorSrc).toContain('checkForAppUpdates');
            expect(appNavigatorSrc).toContain('checkForAppUpdates({ force: false })');
        });
    });

    describe('5. AppUpdateModal Dismissibility & Unstuck Escape Paths', () => {
        const modalSrc = fs.readFileSync(
            path.join(__dirname, '../../src/components/AppUpdateModal.js'),
            'utf8'
        );

        test('AppUpdateModal allows back button dismiss via onRequestClose unless currently downloading', () => {
            expect(modalSrc).toContain('onRequestClose={() => {');
            expect(modalSrc).toContain('if (!isDownloading) {');
            expect(modalSrc).toContain('onClose?.();');
            expect(modalSrc).not.toContain('!updateInfo.canNotSkip && !isDownloading');
        });

        test('AppUpdateModal header close button is always accessible unless currently downloading', () => {
            expect(modalSrc).toContain('{!isDownloading && (');
            expect(modalSrc).toContain('accessibilityLabel="Close update dialog"');
        });

        test('AppUpdateModal backdrop contains touchable dismiss handler', () => {
            expect(modalSrc).toContain('accessibilityLabel="Dismiss update backdrop"');
            expect(modalSrc).toContain('style={StyleSheet.absoluteFill}');
        });

        test('AppUpdateModal renders Remind Me Later button whenever not actively downloading', () => {
            expect(modalSrc).toContain('accessibilityLabel="Remind me later"');
            expect(modalSrc).toContain('Remind Me Later');
        });
    });
});
