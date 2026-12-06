const fs = require('fs');
const path = require('path');
const { readPlayerSource } = require('../helpers/readPlayerSource');
const { formatBytes } = require('../../src/screens/player/playerHelpers');
const { findSameServer, pickPreferredStream } = require('../../src/utils/playbackQuality');

describe('Player Modal Layout, Lock Direct Unlock, Splash, CW Server/Quality & Transition Sync Fixes', () => {
    const playerSrc = readPlayerSource();
    const stylesSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/player/playerStyles.js'),
        'utf8'
    );
    const splashSrc = fs.readFileSync(
        path.join(__dirname, '../../src/components/BrandedSplash.js'),
        'utf8'
    );
    const navSrc = fs.readFileSync(
        path.join(__dirname, '../../src/navigation/AppNavigator.js'),
        'utf8'
    );
    const extSrc = fs.readFileSync(
        path.join(__dirname, '../../src/utils/ExtensionManager.js'),
        'utf8'
    );

    describe('1. Resolution/Server modal Done button layout & NaN GB size guard', () => {
        test('formatBytes handles pre-formatted size strings and invalid "?" / NaN inputs without returning NaN GB', () => {
            expect(formatBytes('1.5 GB')).toBe('1.5 GB');
            expect(formatBytes('850 MB')).toBe('850 MB');
            expect(formatBytes('?')).toBe('0 B');
            expect(formatBytes('NaN GB')).toBe('0 B');
            expect(formatBytes(null)).toBe('0 B');
            expect(formatBytes(1073741824)).toBe('1.00 GB');
        });

        test('PlayerScreen filters out sentinel 0 B / ? / NaN sizes in availableQualityOptions', () => {
            expect(playerSrc).toContain("const rawSizeStr = st.size ? formatBytes(st.size) : (st.formattedSize || '');");
            expect(playerSrc).toContain("rawSizeStr !== '0 B'");
        });

        test('Quality/Servers ScrollViews shrink in landscape and Done button keeps flexShrink: 0', () => {
            expect(stylesSrc).toContain('closeSettingsBtn: { flexShrink: 0,');
            expect(playerSrc).toContain("style={[styles.modalCard, { maxHeight: '88%' }]}");
            expect(playerSrc).toContain('style={{ flexShrink: 1, maxHeight: 260, marginTop: 4 }}');
        });
    });

    describe('2. Startup loading splash black-screen elimination', () => {
        test('BrandedSplash starts stageOpacity visible immediately at 1', () => {
            expect(splashSrc).toContain('const stageOpacity = useRef(new Animated.Value(1)).current;');
        });

        test('AppNavigator coordinates BrandedSplash handoff via handoffReady & onExitComplete without scaling RootStack', () => {
            expect(navSrc).toContain('handoffReady');
            expect(navSrc).toContain('splashMounted');
            expect(navSrc).toContain('handleSplashExitComplete');
            expect(navSrc).toContain('isReady={handoffReady}');
            expect(navSrc).toContain('onExitComplete={handleSplashExitComplete}');
            expect(navSrc).not.toContain('contentScale');
        });
    });

    describe('3. Continue Watching remembered server & resolution persistence', () => {
        test('findSameServer prefers exact server match over bare addonId match with same provider', () => {
            const streams = [
                { addonId: 'provider.moviesdrive', name: 'MoviesDrive • HubCloud', server: 'HubCloud', quality: '1080p', url: 'http://a/1' },
                { addonId: 'provider.moviesdrive', name: 'MoviesDrive • Pixeldrain', server: 'Pixeldrain', quality: '720p', url: 'http://a/2' },
            ];
            const picked = pickPreferredStream(streams, {
                addonId: 'provider.moviesdrive',
                server: 'Pixeldrain',
                quality: '720p',
            });
            expect(picked.url).toBe('http://a/2');

            // Even if same server only has 1080p today, exact server match still ranks above different server in findSameServer
            const byServer = findSameServer(
                [
                    { addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '720p', url: 'http://a/1' },
                    { addonId: 'provider.moviesdrive', server: 'Pixeldrain', quality: '1080p', url: 'http://a/2' },
                ],
                { addonId: 'provider.moviesdrive', server: 'MoviesDrive • Pixeldrain', quality: '720p' }
            );
            expect(byServer.url).toBe('http://a/2');
        });

        test('PlayerScreen initializes and hydrates selectedStreamIndex and syncs route params on stream switch', () => {
            expect(playerSrc).toContain('preferredServer: paramsSnapshot?.server || paramsSnapshot?.selectedStream?.server || undefined');
            expect(playerSrc).toContain('if (matchedIdx >= 0) setSelectedStreamIndex(matchedIdx);');
            expect(playerSrc).toContain('setQualityMenuOpen(false);');
            expect(extSrc).toContain('preferredServer');
        });
    });

    describe('4. Player lock icon unlocks on tap', () => {
        test('lockBadgePill renders as TouchableOpacity wired directly to unlockPlayer', () => {
            expect(playerSrc).toContain('accessibilityLabel="Unlock player"');
            expect(playerSrc).toContain('onPress={unlockPlayer}');
        });
    });

    describe('5. Synchronized player enter/dismiss/exit transitions', () => {
        test('dismissInitialOverlay only unmounts overlay when fade finishes and overlay remains dismissed', () => {
            expect(playerSrc).toContain('if (finished && overlayDismissedRef.current) {');
            expect(playerSrc).toContain('const exitNavTimerRef = useRef(null);');
            expect(playerSrc).toContain('const readyToPlayTimerRef = useRef(null);');
        });
    });
});
