const fs = require('fs');
const path = require('path');
const continueWatching = require('../../src/utils/continueWatching');

describe('Player Loading, Intro Skip, and Continue Watching Fixes (v1.2.52)', () => {
    const playerScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );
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

    describe('Issue 1: Initial Loading Screen Showcase', () => {
        test('has minimum overlay display time of 1400ms', () => {
            expect(playerScreenSrc).toContain('MIN_OVERLAY_DISPLAY_MS = 1400');
        });

        test('dismissInitialOverlay defers dismissal if MIN_OVERLAY_DISPLAY_MS has not elapsed', () => {
            expect(playerScreenSrc).toContain('const elapsed = Date.now() - overlayShownAtRef.current');
            expect(playerScreenSrc).toContain('const remaining = MIN_OVERLAY_DISPLAY_MS - elapsed');
            expect(playerScreenSrc).toContain('if (remaining > 0)');
        });

        test('onVlcPlaying gates dismissal on hasLandedAtResumeTarget()', () => {
            expect(playerScreenSrc).toMatch(/if\s*\(hasLandedAtResumeTarget\(\)\)\s*\{\s*dismissInitialOverlay\(\);/);
        });

        test('onVlcBuffer defaults undefined bufferRate to 0 (not 100)', () => {
            expect(playerScreenSrc).toContain('const bufferRate = data?.bufferRate !== undefined ? Number(data.bufferRate) : 0');
        });

        test('dismissInitialOverlay does not prematurely set hasReceivedProgressRef', () => {
            // hasReceivedProgressRef must only be set when actual progress ticks advance
            const dismissIdx = playerScreenSrc.indexOf('const dismissInitialOverlay = useCallback');
            const onVlcPlayingIdx = playerScreenSrc.indexOf('const onVlcPlaying = useCallback');
            const dismissSlice = playerScreenSrc.slice(dismissIdx, onVlcPlayingIdx);
            expect(dismissSlice).not.toContain('hasReceivedProgressRef.current = true');
        });
    });

    describe('Issue 2: Skip Intro Inaccuracy Fixes', () => {
        test('uses 90s for anime and 85s for series intro target', () => {
            expect(playerScreenSrc).toContain('introEndTime = useMemo(() => (isAnime ? 90 : 85)');
        });

        test('hasResumedPastIntro checks against introEndTime rather than a premature 10s', () => {
            expect(playerScreenSrc).toContain('hasResumedPastIntro = Boolean(startTime && Number(startTime) >= introEndTime)');
        });

        test('handleSkipIntro performs adaptive seek directly to intro end marker', () => {
            expect(playerScreenSrc).toContain('const introTarget = isAnime ? 90 : 85');
            expect(playerScreenSrc).toContain('const delta = introTarget - currentPos');
            expect(playerScreenSrc).toContain('seekBy(delta)');
        });

        test('Skip Intro button displays clean label without misleading premature seconds', () => {
            expect(playerScreenSrc).toContain("{canSkipMoreIntro ? 'Skip More (+30s)' : 'Skip Intro'}");
        });
    });

    describe('Issue 3: Continue Watching Playback Resumption', () => {
        test('continueWatching.js prunes heavy videos/episodes while preserving provider metadata', () => {
            expect(continueWatchingSrc).toContain('delete pruned.videos');
            expect(continueWatchingSrc).toContain('delete pruned.episodes');
            expect(continueWatchingSrc).toContain('delete sanitizedMeta.videos');
            expect(continueWatchingSrc).toContain('delete sanitizedMeta.episodes');
        });

        test('PlayerScreen cleans compound series IDs when fetching Cinemeta metadata', () => {
            expect(playerScreenSrc).toContain("const seriesId = String(rawSeriesId).split(':')[0]");
        });

        test('PlayerScreen normalizes baseMediaId for routeId to avoid duplicate colons', () => {
            expect(playerScreenSrc).toContain("const baseMediaId = id ? String(id).split(':')[0] : (contentSlug || 'series')");
            expect(playerScreenSrc).toContain('`${baseMediaId}:${currentSeason}:${currentEpisode}`');
        });

        test('PlayerScreen proactively refreshes stream if safeUrl is missing on mount', () => {
            expect(playerScreenSrc).toContain('// Proactively refresh stream from provider/addon if safeUrl is missing on mount');
            expect(playerScreenSrc).toContain('void refreshCurrentStream(true)');
        });

        test('DiscoverScreen and SeeAllScreen normalize id and seriesId before navigating to Player', () => {
            expect(discoverScreenSrc).toContain("const cleanId = rawId ? String(rawId).split(':')[0] : item.id");
            expect(discoverScreenSrc).toContain('seriesId: isSeries ? cleanId : undefined');
            expect(seeAllScreenSrc).toContain("const cleanId = rawId ? String(rawId).split(':')[0] : item.id");
            expect(seeAllScreenSrc).toContain('seriesId: isSeries ? cleanId : undefined');
        });
    });
});
