import {
    BUFFERING_DEBOUNCE_MS,
    SEEK_SETTLE_TIMEOUT_MS,
    POST_SEEK_STALL_COOLDOWN_MS,
    PROGRESS_LIVENESS_WINDOW_MS,
    evaluateSeekArrival,
    shouldShowMidPlayBuffering,
    shouldSuppressStallRecovery,
} from '../../src/screens/player/playerHelpers';
import { readPlayerSource } from '../helpers/readPlayerSource';

describe('Player Seek Loop & Sticky Buffering Regression Suite', () => {
    describe('1. Forward Seek Keyframe Settlement (Eliminates 2-3s Snap-Back Loop)', () => {
        test('rejects stale pre-seek ticks immediately after +10s forward seek', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 100.5,
                    targetTime: 110,
                    startTime: 100,
                    elapsedSinceSeekMs: 200,
                }).arrived
            ).toBe(false);

            expect(
                evaluateSeekArrival({
                    currentTime: 102.0,
                    targetTime: 110,
                    startTime: 100,
                    elapsedSinceSeekMs: 400,
                }).arrived
            ).toBe(false);
        });

        test('accepts preceding GOP keyframe (2-4s early) on +10s forward seek instead of stalling', () => {
            const at107 = evaluateSeekArrival({
                currentTime: 107.0,
                targetTime: 110,
                startTime: 100,
                elapsedSinceSeekMs: 450,
            });
            expect(at107.arrived).toBe(true);
            expect(at107.reason).toBe('forward-keyframe-snap');

            const at106 = evaluateSeekArrival({
                currentTime: 106.2,
                targetTime: 110,
                startTime: 100,
                elapsedSinceSeekMs: 600,
            });
            expect(at106.arrived).toBe(true);
        });

        test('does not confuse stale pre-seek ticks with long timeline scrub (+100s) destination', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 104.5,
                    targetTime: 200,
                    startTime: 100,
                    elapsedSinceSeekMs: 300,
                }).arrived
            ).toBe(false);

            expect(
                evaluateSeekArrival({
                    currentTime: 195.0,
                    targetTime: 200,
                    startTime: 100,
                    elapsedSinceSeekMs: 500,
                }).arrived
            ).toBe(true);
        });

        test('accepts backward/rewind keyframe landings cleanly', () => {
            expect(
                evaluateSeekArrival({
                    currentTime: 188.0,
                    targetTime: 190,
                    startTime: 200,
                    elapsedSinceSeekMs: 350,
                }).arrived
            ).toBe(true);

            expect(
                evaluateSeekArrival({
                    currentTime: 199.2,
                    targetTime: 190,
                    startTime: 200,
                    elapsedSinceSeekMs: 250,
                }).arrived
            ).toBe(false);
        });
    });

    describe('2. Sticky Loading Suppression When Audio & Video Are Playing', () => {
        test('suppresses buffering spinner when progress ticks are actively advancing despite bufferRate < 100', () => {
            const now = 50_000;
            expect(
                shouldShowMidPlayBuffering({
                    overlayDismissed: true,
                    isBufferingSignal: true,
                    lastBufferRate: 65,
                    hasResumeWatchdog: false,
                    isSeeking: false,
                    pendingSeekActive: false,
                    nowMs: now,
                    lastProgressRealTimeMs: now - 250,
                    lastSeekIssuedMs: now - 2000,
                })
            ).toBe(false);
        });

        test('suppresses spinner during brief post-seek cache refill (< 1400ms)', () => {
            const now = 50_000;
            expect(
                shouldShowMidPlayBuffering({
                    overlayDismissed: true,
                    isBufferingSignal: true,
                    lastBufferRate: 40,
                    hasResumeWatchdog: false,
                    isSeeking: true,
                    pendingSeekActive: false,
                    nowMs: now,
                    lastProgressRealTimeMs: now - 1000,
                    lastSeekIssuedMs: now - 800,
                })
            ).toBe(false);
        });

        test('shows spinner only after genuine playback stall with bufferRate < 100', () => {
            const now = 50_000;
            expect(
                shouldShowMidPlayBuffering({
                    overlayDismissed: true,
                    isBufferingSignal: true,
                    lastBufferRate: 30,
                    hasResumeWatchdog: false,
                    isSeeking: false,
                    pendingSeekActive: false,
                    nowMs: now,
                    lastProgressRealTimeMs: now - (PROGRESS_LIVENESS_WINDOW_MS + 600),
                    lastSeekIssuedMs: now - 5000,
                })
            ).toBe(true);
        });
    });

    describe('3. Post-Seek Stall Watchdog Cooldown (Prevents Repeated Seek-Back Loop)', () => {
        test('suppresses watchdog recovery seek/remount while user seek is settling within cooldown', () => {
            const now = 100_000;
            expect(
                shouldSuppressStallRecovery({
                    isMounted: true,
                    overlayDismissed: true,
                    isSeeking: false,
                    pendingSeekActive: false,
                    isDraggingTimeline: false,
                    isResolvingNextEp: false,
                    trimActive: false,
                    isPlaying: true,
                    nowMs: now,
                    lastSeekIssuedMs: now - 4000,
                })
            ).toBe(true);

            expect(
                shouldSuppressStallRecovery({
                    isMounted: true,
                    overlayDismissed: true,
                    isSeeking: false,
                    pendingSeekActive: false,
                    isDraggingTimeline: false,
                    isResolvingNextEp: false,
                    trimActive: false,
                    isPlaying: true,
                    nowMs: now,
                    lastSeekIssuedMs: now - (POST_SEEK_STALL_COOLDOWN_MS + 500),
                })
            ).toBe(false);
        });

        test('seek settle timeout exceeds 3000ms network caching and buffering debounce filters micro-glitches', () => {
            expect(SEEK_SETTLE_TIMEOUT_MS).toBeGreaterThanOrEqual(5000);
            expect(POST_SEEK_STALL_COOLDOWN_MS).toBeGreaterThan(SEEK_SETTLE_TIMEOUT_MS);
            expect(BUFFERING_DEBOUNCE_MS).toBeGreaterThanOrEqual(500);
        });
    });

    describe('4. PlayerScreen Source Integration & Stabilized VLC Props', () => {
        const playerSrc = readPlayerSource();

        test('clears pending buffering timers cleanly via clearBufferingUi on progress and playing events', () => {
            expect(playerSrc).toContain('const clearBufferingUi = useCallback(() => {');
            expect(playerSrc).toContain('isForwardStepAfterSeek = ct > prevProgressPos + 0.05 && (ct - prevProgressPos) < 3.0');
            expect(playerSrc).toContain('clearBufferingUi();');
        });

        test('wires evaluateSeekArrival, shouldShowMidPlayBuffering, and shouldSuppressStallRecovery', () => {
            expect(playerSrc).toContain('evaluateSeekArrival({');
            expect(playerSrc).toContain('shouldShowMidPlayBuffering({');
            expect(playerSrc).toContain('shouldSuppressStallRecovery({');
        });

        test('caches vlcSource object across unrelated UI renders so native VLC does not churn', () => {
            expect(playerSrc).toContain('vlcSourceCacheRef');
            expect(playerSrc).toContain('source={vlcSource}');
        });

        test('stall recovery tracks actual lastProgressTimeRef and verifies genuine stall before remount', () => {
            expect(playerSrc).toContain('const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;');
            expect(playerSrc).toContain('if (hasAdvanced || checkSinceProgressMs < 2500) {');
        });
    });
});
