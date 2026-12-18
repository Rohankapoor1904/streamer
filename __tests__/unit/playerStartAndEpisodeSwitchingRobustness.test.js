const fs = require('fs');
const path = require('path');
const {
    INITIAL_PROXY_FALLBACK_MS,
    getInitialConnectTimeoutMs,
    shouldTriggerInitialConnectTimeout,
} = require('../../src/screens/player/playerHelpers');

describe('Player initial start & dual episode-switching robustness', () => {
    const playerScreenPath = path.join(__dirname, '../../src/screens/PlayerScreen.js');
    const subComponentsPath = path.join(__dirname, '../../src/screens/player/PlayerSubComponents.js');
    const playerSrc = fs.readFileSync(playerScreenPath, 'utf8');
    const subSrc = fs.readFileSync(subComponentsPath, 'utf8');

    describe('1. Initial loading -> playback start robustness', () => {
        test('getInitialConnectTimeoutMs returns sensible windows by stream kind and device', () => {
            expect(getInitialConnectTimeoutMs({ isLocalFile: true })).toBe(6000);
            expect(getInitialConnectTimeoutMs({ isGatewayUrl: true, isTV: false })).toBe(24000);
            expect(getInitialConnectTimeoutMs({ isGatewayUrl: true, isTV: true })).toBe(28000);
            expect(getInitialConnectTimeoutMs({ isLocalFile: false, isGatewayUrl: false, isTV: false })).toBe(12000);
            expect(getInitialConnectTimeoutMs({ isLocalFile: false, isGatewayUrl: false, isTV: true })).toBe(16000);
        });

        test('shouldTriggerInitialConnectTimeout triggers only when silently stuck before load/progress', () => {
            const base = {
                showInitialLoad: true,
                overlayDismissed: false,
                isReadyToPlay: true,
                hasUrl: true,
                isPlaying: true,
                hasError: false,
                isResolvingNextEp: false,
                isExiting: false,
                hasReceivedProgress: false,
                progressTicks: 0,
                nativeDuration: 0,
            };

            expect(shouldTriggerInitialConnectTimeout(base)).toBe(true);
            expect(shouldTriggerInitialConnectTimeout({ ...base, overlayDismissed: true })).toBe(true);
            expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: false })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, hasUrl: false })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, isPlaying: false })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, hasError: true })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, isResolvingNextEp: true })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, hasReceivedProgress: true })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, progressTicks: 1 })).toBe(false);
            expect(shouldTriggerInitialConnectTimeout({ ...base, nativeDuration: 120 })).toBe(true);
        });

        test('guards local stream proxy registration with INITIAL_PROXY_FALLBACK_MS so VlcPlayer cannot stall unmounted', () => {
            expect(INITIAL_PROXY_FALLBACK_MS).toBeGreaterThan(0);
            expect(playerSrc).toContain('INITIAL_PROXY_FALLBACK_MS');
            expect(playerSrc).toContain('proxyFallbackTimer');
        });

        test('guards saved progress hydration race and ensures active playback on overlay dismiss / stream refresh / safeUrl switch', () => {
            expect(playerSrc).toContain('const savedProgressLoadedRef = useRef(');
            expect(playerSrc).toContain('savedProgressLoadedRef.current = true;');
            expect(playerSrc).toContain('shouldTriggerInitialConnectTimeout({');
            expect(playerSrc).toContain('// Guarantee playback is not left paused once the initial loader finishes');
        });
    });

    describe('2. Next Episode button & Episodes List selection robustness', () => {
        test('hydrates series episodes even when route seeded <= 1 episode and exposes Retry in drawer on failure', () => {
            expect(playerSrc).toContain('const hasValidEpisodes = Array.isArray(episodesList) && episodesList.length > 1;');
            expect(playerSrc).toContain('const loadSeriesEpisodes = useCallback(async () => {');
            expect(playerSrc).toContain('onPress={loadSeriesEpisodes}');
        });

        test('PlayerEpisodeItem forwards normalized numbers plus full episode metadata to handleSelectEpisode', () => {
            expect(subSrc).toContain('onSelect({ ...ep, season: epSeason, episode: epNumber, episodeNumber: epNumber, title: ep.title || ep.name })');
            expect(playerSrc).toContain('const epTitle = ep.title || ep.name || `Episode ${epNum}`;');
        });

        test('playTargetEpisode cancels stale watchdogs, preserves prevSnapshot until resolved, and tries fallback stream candidates', () => {
            const start = playerSrc.indexOf('const playTargetEpisode = useCallback');
            const end = playerSrc.indexOf('const handleSelectEpisode = useCallback', start);
            const body = playerSrc.slice(start, end);

            expect(body).toContain('cancelErrorDebounce();');
            expect(body).toContain('cancelAutoRetry();');
            expect(body).toContain('const prevSnapshot = {');
            expect(body).toContain('const applyNewEpisodeReset = () => {');
            expect(body).toContain('for (const candidate of candidateStreams)');
            expect(body).toContain('const raceProviderStep = (promise, ms = 10000)');
            expect(body).toContain('savedPositionRef.current = prevSnapshot.savedPosition;');
            expect(body).toContain('onDismiss: () => {');
        });
    });

    describe('3. Continue Watching resume, crash guards, & Wi-Fi proxy throughput', () => {
        test('does not burn initialSeekDoneRef from metadata runtime before native VLC duration is known', () => {
            expect(playerSrc).toContain('vlcNativeDurationRef.current > 0 && isVlcSeekableRef.current !== false');
            expect(playerSrc).toContain('const pendingResumeTargetRef = useRef(0);');
            expect(playerSrc).toContain('const isAwaitingResumeLanding = pendingResumeTargetRef.current > 10 &&');
            expect(playerSrc).toContain('Verify resume landing: if libVLC silently dropped an early seek');
        });

        test('hoists isMountedRef, vlcPlayerRef, autoNextIntervalRef, and autoNextCancelRef to top of PlayerScreen', () => {
            const topWindow = playerSrc.slice(
                playerSrc.indexOf('export default function PlayerScreen()'),
                playerSrc.indexOf('const initialQuality = useMemo')
            );
            expect(topWindow).toContain('const isMountedRef = useRef(true);');
            expect(topWindow).toContain('const vlcPlayerRef = useRef(null);');
            expect(topWindow).toContain('const autoNextIntervalRef = useRef(null);');
            expect(topWindow).toContain('const autoNextCancelRef = useRef(null);');
        });

        test('disables removeClippedSubviews on dynamic Android lists to prevent ReactClippingViewManager crashes', () => {
            ['src/screens/DiscoverScreen.js', 'src/screens/HomeScreen.js', 'src/screens/AddonsScreen.js'].forEach((rel) => {
                const src = fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8');
                expect(src).not.toContain("removeClippedSubviews={Platform.OS === 'android'}");
            });
        });

        test('configures LocalStreamProxyModule with Wi-Fi high-perf lock, HTTP/1.1 parallel sockets, IPv4-preferred DNS, and rolling speed upgrade', () => {
            const proxySrc = fs.readFileSync(
                path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
                'utf8'
            );
            const manifestSrc = fs.readFileSync(
                path.join(__dirname, '../../android/app/src/main/AndroidManifest.xml'),
                'utf8'
            );
            expect(manifestSrc).toContain('android.permission.ACCESS_WIFI_STATE');
            expect(manifestSrc).toContain('android.permission.WAKE_LOCK');
            expect(proxySrc).toContain('Protocol.HTTP_1_1');
            expect(proxySrc).toContain('ipv4PreferredDns');
            expect(proxySrc).toContain('acquireHighPerfWifiLock');
            expect(proxySrc).toContain('SLOW_BYTES_PER_SECOND = 650_000L');
            expect(proxySrc).toContain('MAX_CONNECTIONS = 4');
        });
    });
});
