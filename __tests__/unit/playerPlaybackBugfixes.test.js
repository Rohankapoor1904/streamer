import {
    parseDurationSeconds,
    evaluateSeekArrival,
    LOCAL_GATEWAY_HOST_PATTERN,
    GATEWAY_URL_PATTERN,
    safeParseUrl,
    getGatewaySessionFromUrl,
    isLocalGatewayStreamUrl,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
} from '../../src/screens/player/playerHelpers';
import { readPlayerSource } from '../helpers/readPlayerSource';

describe('Player Playback & Lifecycle Bugfixes (14 issues)', () => {
    const playerSrc = readPlayerSource();

    describe('1. Auto stream-refresh ref never sticks true', () => {
        test('refreshCurrentStream tracks activeRefreshRequestIdRef and clears flag in finally', () => {
            expect(playerSrc).toContain('activeRefreshRequestIdRef');
            expect(playerSrc).toContain('if (activeRefreshRequestIdRef.current === requestId)');
            expect(playerSrc).toContain('isRefreshingStreamRef.current = false;');
        });

        test('handleSwitchStream and selectFile reset isRefreshingStreamRef and state', () => {
            const switchStart = playerSrc.indexOf('const handleSwitchStream = useCallback');
            const switchHead = playerSrc.slice(switchStart, switchStart + 300);
            expect(switchHead).toContain('isRefreshingStreamRef.current = false;');
            expect(switchHead).toContain('setIsRefreshingStream(false);');

            const selectStart = playerSrc.indexOf('const selectFile = useCallback');
            const selectHead = playerSrc.slice(selectStart, selectStart + 250);
            expect(selectHead).toContain('isRefreshingStreamRef.current = false;');
            expect(selectHead).toContain('setIsRefreshingStream(false);');
        });
    });

    describe('2 & 3. Auto-retry timer isolation, pre-timer counting, and non-gateway retries', () => {
        test('uses dedicated autoRetryTimerRef and increments autoRetryCountRef before setTimeout', () => {
            const onErrStart = playerSrc.indexOf('const onVlcError = useCallback');
            const onErrEnd = playerSrc.indexOf('const retryPlayback = useCallback', onErrStart);
            const onErrBody = playerSrc.slice(onErrStart, onErrEnd);

            expect(onErrBody).toContain('if (autoRetryTimerRef.current) return;');
            expect(onErrBody).toContain('autoRetryCountRef.current += 1;');
            expect(onErrBody.indexOf('autoRetryCountRef.current += 1;')).toBeLessThan(
                onErrBody.indexOf('autoRetryTimerRef.current = setTimeout')
            );
            // Non-gateway streams are not blocked from retrying
            expect(onErrBody).not.toContain('if (isGatewayUrl && !hasStartedPlayback');
            expect(onErrBody).toContain('const MAX_AUTO_RETRIES = isGatewayUrl ? 5 : 2;');
        });

        test('onVlcBuffer only cancels errorDebounce/autoRetry when buffer is full (!buffering)', () => {
            const bufStart = playerSrc.indexOf('const onVlcBuffer = useCallback');
            const bufSlice = playerSrc.slice(bufStart, bufStart + 1100);
            expect(bufSlice).toContain('if (!buffering) {');
            expect(bufSlice).toContain('cancelErrorDebounce();');
            expect(bufSlice).toContain('cancelAutoRetry();');
            expect(bufSlice).not.toContain('if (!buffering || !hasReceivedProgressRef.current)');
        });
    });

    describe('4. evaluateSeekArrival prevents premature arrival on large seeks & NaN ticks', () => {
        test('returns arrived=false on NaN / non-finite currentTime or targetTime', () => {
            expect(evaluateSeekArrival({ currentTime: NaN, targetTime: 300, startTime: 0, elapsedSinceSeekMs: 2000 })).toEqual({
                arrived: false,
                reason: 'invalid-time',
            });
            expect(evaluateSeekArrival({ currentTime: 100, targetTime: NaN, startTime: 0, elapsedSinceSeekMs: 2000 })).toEqual({
                arrived: false,
                reason: 'invalid-time',
            });
        });

        test('does NOT declare +10 min forward seek arrived at 1600ms if VLC is still at pre-seek position', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 101.2,
                    targetTime: 700,
                    startTime: 100,
                    elapsedSinceSeekMs: 1600,
                }).arrived
            ).toBe(false);

            expect(
                evaluateSeekArrival({
                    currentTime: 103.0,
                    targetTime: 700,
                    startTime: 100,
                    elapsedSinceSeekMs: 1800,
                }).arrived
            ).toBe(false);
        });

        test('does NOT declare -10 min backward seek arrived at 1600ms if VLC has not rewound toward target', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 697.0,
                    targetTime: 100,
                    startTime: 700,
                    elapsedSinceSeekMs: 1600,
                }).arrived
            ).toBe(false);

            expect(
                evaluateSeekArrival({
                    currentTime: 701.5,
                    targetTime: 100,
                    startTime: 700,
                    elapsedSinceSeekMs: 1600,
                }).arrived
            ).toBe(false);
        });

        test('does NOT declare short forward seek arrived at 1600ms if ct has not moved > 2s from start', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 101.0,
                    targetTime: 110,
                    startTime: 100,
                    elapsedSinceSeekMs: 1600,
                }).arrived
            ).toBe(false);
        });
    });

    describe('5 & 13. Timeline terminate handling and tap without pause/seek', () => {
        test('wires dedicated onTimelineResponderTerminate and guards seekTo on > 0.5s delta', () => {
            expect(playerSrc).toContain('const onTimelineResponderTerminate = useCallback');
            expect(playerSrc).toContain('onResponderTerminate={onTimelineResponderTerminate}');
            expect(playerSrc).toContain('if (Math.abs(targetSec - startPos) > 0.5)');
        });

        test('onTimelineResponderGrant does not pause playback immediately on touch-down', () => {
            const grantStart = playerSrc.indexOf('const onTimelineResponderGrant = useCallback');
            const grantEnd = playerSrc.indexOf('const lastTimelineMoveMsRef', grantStart);
            const grantBody = playerSrc.slice(grantStart, grantEnd);
            expect(grantBody).not.toContain('setIsPlaying(false)');
        });
    });

    describe('6. parseDurationSeconds requires explicit durationIsMinutes flag', () => {
        test('treats bare numbers 10..360 as seconds by default (clips/trailers/shorts)', () => {
            expect(parseDurationSeconds(45)).toBe(45);
            expect(parseDurationSeconds(120)).toBe(120);
            expect(parseDurationSeconds(300)).toBe(300);
            expect(parseDurationSeconds('120')).toBe(120);
            expect(parseDurationSeconds('45s')).toBe(45);
        });

        test('multiplies by 60 when durationIsMinutes=true or explicit minute unit is present', () => {
            expect(parseDurationSeconds(45, { durationIsMinutes: true })).toBe(2700);
            expect(parseDurationSeconds('120', { durationIsMinutes: true })).toBe(7200);
            expect(parseDurationSeconds('45 min')).toBe(2700);
            expect(parseDurationSeconds('90m')).toBe(5400);
            expect(parseDurationSeconds('1h 45m')).toBe(6300);
            expect(parseDurationSeconds('01:30:00')).toBe(5400);
            expect(parseDurationSeconds(2700000)).toBe(2700);
        });
    });

    describe('7, 8, 9. AppState stale isPlaying, unmount-only cleanup, and volume listener leak', () => {
        test('AppState listener reads live isPlayingRef.current and lifecycle effect uses empty deps', () => {
            expect(playerSrc).toContain('wasPlayingBeforeBackgroundRef.current = isPlayingRef.current;');
            const appStateIdx = playerSrc.indexOf("AppState.addEventListener('change'");
            const effectEnd = playerSrc.indexOf('}, []); // eslint-disable-line react-hooks/exhaustive-deps', appStateIdx);
            expect(effectEnd).toBeGreaterThan(appStateIdx);
        });

        test('volume listener registration checks isCancelled before and after addVolumeListener', () => {
            const volIdx = playerSrc.indexOf('addVolumeListener((');
            const beforeSlice = playerSrc.slice(volIdx - 180, volIdx + 40);
            const afterSlice = playerSrc.slice(volIdx, volIdx + 700);
            expect(beforeSlice).toContain('if (isCancelled) return;');
            expect(afterSlice).toContain('if (isCancelled) {');
        });
    });

    describe('10. Resume stall watchdog exceeds 3000ms network-caching', () => {
        test('startResumeStallWatchdog uses 6000ms timeout instead of 2800ms', () => {
            const start = playerSrc.indexOf('const startResumeStallWatchdog = useCallback');
            const end = playerSrc.indexOf('useEffect(() => {', start);
            const body = playerSrc.slice(start, end);
            expect(body).toContain('}, 6000);');
            expect(body).not.toContain('2800');
        });
    });

    describe('11. enrichStills avoids infinite fetch loops and uses AbortController', () => {
        test('tracks enrichedSeasonsRef, scopes missingThumbs to currentSeason, depends on episodesList.length, and aborts on cleanup', () => {
            const start = playerSrc.indexOf('// Robust Episode Thumbnail Enricher:');
            const end = playerSrc.indexOf('const sortedEpisodes = useMemo', start);
            const block = playerSrc.slice(start, end);
            expect(block).toContain('enrichedSeasonsRef.current');
            expect(block).toContain('new AbortController()');
            expect(block).toContain('controller?.abort()');
            expect(block).toContain('episodesList.length');
            expect(block).not.toMatch(/\},\s*\[isSeries,\s*episodesList,/);
        });
    });

    describe('12. Audio track switch does not reset position', () => {
        test('source reset effect does not depend on selectedAudioIndex', () => {
            const marker = '// Reset initial-frame loading gate when source URL changes.';
            const start = playerSrc.indexOf(marker);
            const end = playerSrc.indexOf('prevAudioUrlRef', start);
            const block = playerSrc.slice(start, end);
            expect(block).toContain('}, [safeUrl, cancelErrorDebounce, cancelAutoRetry]);');
            expect(block).not.toContain('selectedAudioIndex');
        });
    });

    describe('14. IPv6 localhost [::1] gateway detection', () => {
        test('matches bracketed and unbracketed ::1 in patterns and URL helpers', () => {
            const v6Url = 'http://[::1]:3045/api/stream?infoHash=abcdef123456&fileIdx=2';
            expect(LOCAL_GATEWAY_HOST_PATTERN.test('[::1]')).toBe(true);
            expect(LOCAL_GATEWAY_HOST_PATTERN.test('::1')).toBe(true);
            expect(GATEWAY_URL_PATTERN.test(v6Url)).toBe(true);
            expect(isLocalGatewayStreamUrl(v6Url)).toBe(true);
            expect(getGatewaySessionFromUrl(v6Url)).toEqual({
                infoHash: 'abcdef123456',
                fileIdx: '2',
                origin: 'http://[::1]:3045',
            });

            const target = parseGatewayTarget('http://[::1]:3045');
            expect(target).toEqual({ host: '[::1]', port: 3045 });
            expect(buildGatewayTorrentUrl({ host: '::1', port: 3045 }, 'abc', 0)).toBe(
                'http://[::1]:3045/api/stream?infoHash=abc&fileIdx=0'
            );

            // Regex fallback when global URL is temporarily absent
            const origURL = global.URL;
            try {
                // @ts-ignore
                global.URL = undefined;
                const parsed = safeParseUrl(v6Url);
                expect(parsed.hostname).toBe('[::1]');
                expect(parsed.port).toBe('3045');
                expect(getGatewaySessionFromUrl(v6Url)).toEqual({
                    infoHash: 'abcdef123456',
                    fileIdx: '2',
                    origin: 'http://[::1]:3045',
                });
            } finally {
                global.URL = origURL;
            }
        });
    });
});
