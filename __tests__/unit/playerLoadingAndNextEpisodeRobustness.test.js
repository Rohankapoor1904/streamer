import {
    MIDPLAY_SPINNER_GRACE_MS,
    shouldShowMidPlayBuffering,
} from '../../src/screens/player/playerHelpers';
import { readPlayerSource } from '../helpers/readPlayerSource';

describe('Player loading & next-episode robustness fixes', () => {
    const playerScreenSrc = readPlayerSource();

    describe('Double-loading: post-dismiss spinner grace', () => {
        test('exports a 2500ms mid-play spinner grace constant', () => {
            expect(MIDPLAY_SPINNER_GRACE_MS).toBe(2500);
        });

        test('suppresses the mid-play spinner inside the grace window', () => {
            const base = {
                overlayDismissed: true,
                isBufferingSignal: true,
                lastBufferRate: 40,
                hasResumeWatchdog: false,
                isSeeking: false,
                pendingSeekActive: false,
                nowMs: 100000,
                lastProgressRealTimeMs: 90000, // stale progress
                lastSeekIssuedMs: 0,
                isPlaying: true,
            };

            // Inside grace -> never show even though progress is stale.
            expect(shouldShowMidPlayBuffering({
                ...base,
                overlayDismissedAtMs: 99000,
                postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS,
            })).toBe(false);

            // Past grace -> spinner is allowed again.
            expect(shouldShowMidPlayBuffering({
                ...base,
                overlayDismissedAtMs: 90000,
                postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS,
            })).toBe(true);
        });

        test('defaults preserve legacy behavior when grace params are omitted', () => {
            expect(shouldShowMidPlayBuffering({
                overlayDismissed: true,
                isBufferingSignal: true,
                lastBufferRate: 40,
                hasResumeWatchdog: false,
                isSeeking: false,
                pendingSeekActive: false,
                nowMs: 100000,
                lastProgressRealTimeMs: 90000,
                isPlaying: true,
            })).toBe(true);
        });

        test('onVlcPlaying no longer marks the first frame; progress does', () => {
            const playingStart = playerScreenSrc.indexOf('const onVlcPlaying = useCallback');
            const playingEnd = playerScreenSrc.indexOf('const onVlcLoad = useCallback', playingStart);
            expect(playerScreenSrc.slice(playingStart, playingEnd))
                .not.toContain('isFirstFrameRenderedRef.current = true;');
        });

        test('dismissal timestamp is tracked and reset per episode', () => {
            expect(playerScreenSrc).toContain('const overlayDismissedAtRef = useRef(0);');
            expect(playerScreenSrc).toContain('overlayDismissedAtRef.current = Date.now();');
            expect(playerScreenSrc).toContain('overlayDismissedAtRef.current = 0;');
            expect(playerScreenSrc).toContain('postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS');
        });
    });

    describe('Next episode: no mid-playback re-seek from saved progress', () => {
        test('load-progress effect does not depend on getEffectiveDuration', () => {
            const start = playerScreenSrc.indexOf('// Load watch progress on mount or routeId change');
            const end = playerScreenSrc.indexOf('const saveCurrentProgress = useCallback', start);
            const body = playerScreenSrc.slice(start, end);
            expect(body).toContain('[routeId, currentSeason, currentEpisode, safeUrl, title, mediaTitle]');
            expect(body).not.toContain('mediaTitle, getEffectiveDuration]');
        });

        test('playTargetEpisode dependency array includes the state it reads', () => {
            const start = playerScreenSrc.indexOf('const playTargetEpisode = useCallback');
            const end = playerScreenSrc.indexOf('const handleSelectEpisode = useCallback', start);
            const body = playerScreenSrc.slice(start, end);
            expect(body).toContain('sortedEpisodes,');
            expect(body).toContain('streamsList,');
            expect(body).toContain('selectedStreamIndex,');
            expect(body).toContain('selectedQuality,');
            expect(body).toContain('resetSubtitles,');
            expect(body).toContain('saveCurrentProgress,');
        });

        test('season/episode state is deferred until the target stream resolves', () => {
            const start = playerScreenSrc.indexOf('const playTargetEpisode = useCallback');
            const tryIdx = playerScreenSrc.indexOf('try {', start);
            const preTry = playerScreenSrc.slice(start, tryIdx);
            // The early unconditional assignment must be gone; success paths
            // (after try) still apply it.
            expect(preTry).not.toMatch(/setCurrentSeason\(targetS\);/);
            const afterTry = playerScreenSrc.slice(tryIdx);
            expect(afterTry).toContain('setCurrentSeason(targetS);');
        });

        test('clears the start-from-zero marker on fallback', () => {
            const start = playerScreenSrc.indexOf('// 4. Fallback: dismiss loading overlay gracefully');
            const body = playerScreenSrc.slice(start, start + 400);
            expect(body).toContain('forceStartFromZeroKeyRef.current = null;');
        });
    });

    describe('Next episode: route param sync & unknown-duration end', () => {
        test('syncs currentSeason/currentEpisode when route params change', () => {
            expect(playerScreenSrc).toContain('prevRouteSeasonEpisodeRef');
            expect(playerScreenSrc).toContain('if (Number.isFinite(propSeason)) setCurrentSeason(propSeason);');
            expect(playerScreenSrc).toContain('if (Number.isFinite(propEpisode)) setCurrentEpisode(propEpisode);');
        });

        test('treats onEnd as legitimate when duration is unknown but playback progressed', () => {
            expect(playerScreenSrc).toContain('isLegitimateEnd = ct > 30;');
            expect(playerScreenSrc).toContain('} else if (dur > 0) {');
        });
    });
});
