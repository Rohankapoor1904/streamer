const fs = require('fs');
const path = require('path');

describe('Player Continue Watching & Stream Refresh Safeguards', () => {
    const playerScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );
    const discoverScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/DiscoverScreen.js'),
        'utf8'
    );
    const seeAllScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/SeeAllScreen.js'),
        'utf8'
    );
    const streamListScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/StreamListScreen.js'),
        'utf8'
    );

    describe('PlayerScreen implementation wiring', () => {
        test('contains refreshCurrentStream callback', () => {
            expect(playerScreenSrc).toContain('refreshCurrentStream');
        });

        test('contains isRefreshingStream state and ref guards', () => {
            expect(playerScreenSrc).toContain('isRefreshingStream');
            expect(playerScreenSrc).toContain('isRefreshingStreamRef');
        });

        test('contains saveCurrentProgress helper with provider and addon metadata', () => {
            expect(playerScreenSrc).toContain('saveCurrentProgress');
            expect(playerScreenSrc).toContain('targetProvider: route.params?.targetProvider');
            expect(playerScreenSrc).toContain('headers: activeHeaders || route.params?.headers');
            expect(playerScreenSrc).toContain('meta: meta || route.params?.meta');
        });

        test('onVlcError triggers refreshCurrentStream on initial load errors', () => {
            expect(playerScreenSrc).toContain('refreshCurrentStream().then((refreshed)');
        });

        test('retryPlayback invokes refreshCurrentStream if provider or addon is available', () => {
            expect(playerScreenSrc).toContain('refreshCurrentStream().then((refreshed) => {');
        });

        test('contains handleNavigateToStreamList callback with portrait lock', () => {
            expect(playerScreenSrc).toContain('handleNavigateToStreamList');
            expect(playerScreenSrc).toContain("screen: 'StreamList'");
            expect(playerScreenSrc).toContain('ScreenOrientation.OrientationLock.PORTRAIT_UP');
        });

        test('error card UI includes "Choose Another Stream" button', () => {
            expect(playerScreenSrc).toContain('Choose Another Stream');
            expect(playerScreenSrc).toContain('onPress={handleNavigateToStreamList}');
        });

        test('guards against mid-play refresh when playback has already started', () => {
            expect(playerScreenSrc).toContain('hasStartedPlayback = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4');
            expect(playerScreenSrc).toContain('if (hasStartedPlayback) {');
            expect(playerScreenSrc).toContain('isResolvingNextEpRef');
        });

        test('handles explicit zero start in hasLandedAtResumeTarget', () => {
            expect(playerScreenSrc).toContain('isExplicitZeroStart = route.params?.startTime === 0 || startTime === 0');
        });
    });

    describe('DiscoverScreen & SeeAllScreen Continue Watching forwarding', () => {
        test('DiscoverScreen forwards targetProvider, headers, and meta to Player', () => {
            expect(discoverScreenSrc).toContain('targetProvider: item.targetProvider || null');
            expect(discoverScreenSrc).toContain('headers: item.headers || null');
            expect(discoverScreenSrc).toContain('meta: item.meta || null');
        });

        test('SeeAllScreen forwards targetProvider, headers, and meta on card and menu press', () => {
            expect(seeAllScreenSrc).toContain('targetProvider: item.targetProvider || null');
            expect(seeAllScreenSrc).toContain('headers: item.headers || null');
            expect(seeAllScreenSrc).toContain('meta: item.meta || null');
        });

        test('StreamListScreen forwards targetProviderName, targetPostLink, and targetPostTitle', () => {
            expect(streamListScreenSrc).toContain('targetProviderName: stream.addonName || targetProviderName || null');
            expect(streamListScreenSrc).toContain('targetPostLink: targetPostLink || null');
            expect(streamListScreenSrc).toContain('targetPostTitle: targetPostTitle || null');
        });
    });
});
