const fs = require('fs');
const path = require('path');
const {
    fetchStreamsFromAddon,
    INBUILT_DEFAULT_ADDON,
    INBUILT_ADDON_REGISTRY,
    getInbuiltAddons
} = require('../../src/utils/addons');

describe('Player Episode Drawer & Stream Switching Fixes', () => {
    const playerScreenSrc = fs.readFileSync(
        path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );

    describe('Inbuilt Addon Registry & Fetching Architecture', () => {
        it('eagerly registers INBUILT_DEFAULT_ADDON and known aliases in INBUILT_ADDON_REGISTRY', () => {
            expect(INBUILT_ADDON_REGISTRY['inapp.streamer']).toBeDefined();
            expect(INBUILT_ADDON_REGISTRY['addon.torrentio']).toBeDefined();
            expect(INBUILT_ADDON_REGISTRY['Torrentio']).toBeDefined();
            expect(INBUILT_ADDON_REGISTRY['addon.vidsrc']).toBeDefined();
            expect(INBUILT_ADDON_REGISTRY['VidSrc']).toBeDefined();
            expect(typeof INBUILT_ADDON_REGISTRY['inapp.streamer'].resolver).toBe('function');
        });

        it('getInbuiltAddons returns INBUILT_DEFAULT_ADDON with valid resolver', () => {
            const addons = getInbuiltAddons();
            expect(Array.isArray(addons)).toBe(true);
            expect(addons.length).toBeGreaterThan(0);
            expect(addons[0].id).toBe('inapp.streamer');
            expect(typeof addons[0].resolver).toBe('function');
        });

        it('fetchStreamsFromAddon executes resolver when addon has no baseUrl but is registered in INBUILT_ADDON_REGISTRY', async () => {
            // Mock resolver to test resolution without live network calls
            const mockResolver = jest.fn().mockResolvedValue([
                {
                    title: 'Episode Stream Test',
                    name: '[Torrentio] 1080p',
                    addonId: 'addon.torrentio',
                    addonName: 'Torrentio',
                    isTorrent: true,
                    infoHash: 'abcdef1234567890abcdef1234567890abcdef12',
                }
            ]);

            const testAddon = {
                id: 'inapp.test_addon',
                name: 'Test Addon',
                resolver: mockResolver,
            };

            const streams = await fetchStreamsFromAddon(testAddon, 'series', 'tt0903747', 1, 2);
            expect(mockResolver).toHaveBeenCalledWith(expect.objectContaining({
                type: 'series',
                id: 'tt0903747',
                season: 1,
                episode: 2,
            }));
            expect(streams).toHaveLength(1);
            expect(streams[0].title).toBe('Episode Stream Test');
        });

        it('fetchStreamsFromAddon looks up resolver by id in INBUILT_ADDON_REGISTRY if addon.resolver was stripped by AsyncStorage', async () => {
            const strippedAddon = {
                id: 'addon.torrentio',
                name: 'Torrentio',
                // No resolver function here (simulating AsyncStorage deserialization)
            };

            // Spy on INBUILT_DEFAULT_ADDON.resolver
            const origResolver = INBUILT_DEFAULT_ADDON.resolver;
            const mockResolver = jest.fn().mockResolvedValue([
                { title: 'Recovered Stream', addonId: 'addon.torrentio' }
            ]);
            INBUILT_DEFAULT_ADDON.resolver = mockResolver;

            try {
                const streams = await fetchStreamsFromAddon(strippedAddon, 'series', 'tt0903747', 2, 3);
                expect(mockResolver).toHaveBeenCalled();
                expect(streams).toHaveLength(1);
                expect(streams[0].title).toBe('Recovered Stream');
            } finally {
                INBUILT_DEFAULT_ADDON.resolver = origResolver;
            }
        });
    });

    describe('PlayerScreen playTargetEpisode Safeguards', () => {
        it('clears languageUrls and languages when switching multi-file torrent episodes', () => {
            expect(playerScreenSrc).toContain('languageUrls: null');
            expect(playerScreenSrc).toContain('languages: null');
        });

        it('cycles isReadyToPlay for clean native VLC reloading on episode switch', () => {
            expect(playerScreenSrc).toContain('setIsReadyToPlay(false);');
            expect(playerScreenSrc).toContain('setTimeout(() => setIsReadyToPlay(true), 60);');
        });

        it('merges getInbuiltAddons with addons to restore stripped resolvers in effectiveAddons', () => {
            expect(playerScreenSrc).toContain('const inbuilts = getInbuiltAddons();');
            expect(playerScreenSrc).toContain('const effectiveAddons = [...userAddons];');
            expect(playerScreenSrc).toContain('effectiveAddons[existingIdx] = { ...effectiveAddons[existingIdx], ...ib, resolver: ib.resolver };');
        });

        it('validates currentTargetProvider against installedProviders to avoid querying extensions with addon IDs', () => {
            expect(playerScreenSrc).toContain("!rawTargetProvider.startsWith('addon.')");
            expect(playerScreenSrc).toContain('extensionManager.installedProviders?.some(');
        });

        it('maps Torrentio/VidSrc/Streamer in-app addon IDs correctly in fast addon path', () => {
            expect(playerScreenSrc).toContain("currentTargetAddonId === 'addon.torrentio'");
            expect(playerScreenSrc).toContain("currentTargetAddonId === 'addon.vidsrc'");
            expect(playerScreenSrc).toContain("a.id === 'inapp.streamer'");
        });

        it('pre-warms DHT and peer discovery for next episode torrent streams before VLC connects', () => {
            expect(playerScreenSrc).toContain("playableNextUrl.replace('/api/stream?', '/api/prewarm?')");
        });

        it('does NOT freeze with a black screen on resolution failure, resetting loading state and alerting the user', () => {
            // Must NOT have the old broken pattern of animating exitOpacity to 1 on failure
            expect(playerScreenSrc).not.toContain("Animated.timing(exitOpacity, {\n                toValue: 1,\n                duration: 250");
            expect(playerScreenSrc).toContain('setInitialLoadComplete(true);');
            expect(playerScreenSrc).toContain("'Episode Not Found'");
            expect(playerScreenSrc).toContain("'Stay in Player'");
            expect(playerScreenSrc).toContain("'Choose Stream'");
        });

        it('unlocks orientation and calls navigation.goBack() when user chooses to select stream from list', () => {
            expect(playerScreenSrc).toContain('navigation.goBack();');
            expect(playerScreenSrc).toContain('ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)');
        });
    });
});
