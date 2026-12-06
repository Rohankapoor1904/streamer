const fs = require('fs');
const path = require('path');
const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('Player Quality Selection, Audio Sync, and Continue Watching Resume Fixes (v1.2.53)', () => {
    const playerScreenSrc = readPlayerSource();
    const continueWatchingSrc = fs.readFileSync(
        path.join(__dirname, '../../src/utils/continueWatching.js'),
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

    describe('Issue 1: Player Quality Display & Provider Resolution Switcher', () => {
        test('initialQuality extracts resolution from route params, stream, or title', () => {
            expect(playerScreenSrc).toContain('route.params?.quality');
            expect(playerScreenSrc).toContain('route.params?.stream?.quality');
            expect(playerScreenSrc).toContain('extractQualityFromText');
        });

        test('activeQualityLabel displays selectedQuality or initialQuality before falling back to Auto', () => {
            expect(playerScreenSrc).toContain('if (selectedQuality && selectedQuality !== \'Auto\') return selectedQuality;');
            expect(playerScreenSrc).toContain('if (initialQuality && initialQuality !== \'Auto\') return initialQuality;');
        });

        test('availableQualityOptions filters streams for current provider and displays resolution options', () => {
            expect(playerScreenSrc).toContain('const availableQualityOptions = useMemo');
            expect(playerScreenSrc).toContain('const currentProviderName = useMemo');
            expect(playerScreenSrc).toContain('handleSelectQualityOption');
        });

        test('handleSwitchStream accurately carries over playback position without mutating route.params and updates selectedQuality', () => {
            expect(playerScreenSrc).toContain('const carryPos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || 0);');
            expect(playerScreenSrc).toContain('explicitStartTimeRef.current = carryPos;');
            expect(playerScreenSrc).not.toContain('route.params.startTime =');
            expect(playerScreenSrc).toContain('setSelectedQuality(newStream.quality);');
        });

        test('Quality modal renders interactive resolution track buttons with checkmark', () => {
            expect(playerScreenSrc).toContain('availableQualityOptions.map((opt)');
            expect(playerScreenSrc).toContain('handleSelectQualityOption(opt)');
            expect(playerScreenSrc).toContain('checkmark-circle');
        });

        test('StreamListScreen passes quality and stream object when navigating to Player', () => {
            expect(streamListScreenSrc).toContain('quality: stream.quality || undefined');
            expect(streamListScreenSrc).toContain('stream: stream');
            expect(streamListScreenSrc).toContain('selectedStream: stream');
        });
    });

    describe('Issue 2: Audio & Video Frame Synchronization during Initial Loading', () => {
        test('isFirstFrameRendered is tracked via ref without write-only state', () => {
            expect(playerScreenSrc).toContain('const isFirstFrameRenderedRef = useRef(false);');
            expect(playerScreenSrc).not.toContain('setIsFirstFrameRendered');
        });

        test('VLC muted prop reliably handles mute state without permanent silencing from async load state', () => {
            expect(playerScreenSrc).toContain('muted={muted || volume <= 0.001}');
        });

        test('first-frame ref is marked on real progress, not on onVlcPlaying', () => {
            const playingStart = playerScreenSrc.indexOf('const onVlcPlaying = useCallback');
            const playingEnd = playerScreenSrc.indexOf('const onVlcLoad = useCallback', playingStart);
            const playingBody = playerScreenSrc.slice(playingStart, playingEnd);
            expect(playingBody).not.toContain('isFirstFrameRenderedRef.current = true;');

            const progressStart = playerScreenSrc.indexOf('const onVlcProgress = useCallback');
            const progressEnd = playerScreenSrc.indexOf('const onVlcBuffer = useCallback', progressStart);
            const progressBody = playerScreenSrc.slice(progressStart, progressEnd);
            expect(progressBody).toContain('isFirstFrameRenderedRef.current = true;');
        });
    });

    describe('Issue 3: Continue Watching Playback Error & Port 8888 Fixes', () => {
        test('continueWatching.js sanitizes legacy port 8888 to 3045 on load and resume', () => {
            expect(continueWatchingSrc).toContain("item.url.replace(':8888', ':3045')");
            expect(continueWatchingSrc).toContain('@adm_gateway_host_v1');
            expect(continueWatchingSrc).toContain('\'127.0.0.1:3045\'');
        });

        test('DiscoverScreen sanitizes continue watching URLs on both card click and menu modal', () => {
            expect(discoverScreenSrc).toContain('item.url.replace(\':8888\', \':3045\')');
            expect(discoverScreenSrc).toContain('quality: item.quality || undefined');
        });

        test('SeeAllScreen sanitizes continue watching URLs on both card click and menu modal', () => {
            expect(seeAllScreenSrc).toContain('item.url.replace(\':8888\', \':3045\')');
            expect(seeAllScreenSrc).toContain('quality: item.quality || undefined');
        });

        test('PlayerScreen refreshCurrentStream uses AsyncStorage @adm_addons_v1 and getInbuiltAddons()', () => {
            expect(playerScreenSrc).toContain('AsyncStorage.getItem(\'@adm_addons_v1\')');
            expect(playerScreenSrc).toContain('getInbuiltAddons()');
        });
    });
});

