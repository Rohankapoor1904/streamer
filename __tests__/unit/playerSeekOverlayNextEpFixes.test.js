/**
 * Regression tests for v1.3.08 player fixes:
 *   1. Seek lag — fast keyframe seek (libVLC setPosition(pos, true) + --input-fast-seek),
 *      70ms debounce without redundant setVlcSeek re-render, and 700ms/1600ms seek settlement
 *   2. Loading still showing while playing — resume target fallback without duration,
 *      live progress dismissal, clear buffering on >3s playback steps, deferred resume spinner
 *   3. Next episode stuck mid-process — resetInitialLoadState no longer cancels readyToPlayTimerRef,
 *      hoisted AbortController + 20s deadline across TMDB/addons/providers, and non-hanging
 *      searchAllAddons abort handling
 */

import fs from 'fs';
import path from 'path';
import {
    evaluateSeekArrival,
    buildVlcInitOptions,
} from '../../src/screens/player/playerHelpers';
import { searchAllAddons } from '../../src/utils/addons';
import { readPlayerSource } from '../helpers/readPlayerSource';

const readRepoFile = (relPath) =>
    fs.readFileSync(path.join(__dirname, '../..', relPath), 'utf8').replace(/\r\n/g, '\n');

// ─────────────────────────────────────────────────────────────────────────────
// 1. 10s SEEK LAG & LATE RESPONSE
// ─────────────────────────────────────────────────────────────────────────────
describe('1. 10s Forward/Rewind Seek Responsiveness & Arrival', () => {
    const playerSrc = readPlayerSource();
    const patchVlcSrc = readRepoFile('scripts/patch-vlc.js');

    it('arrives after 700ms via forward-settled when ct > start + 2.0 outside keyframe snap range', () => {
        // start=15, target=30 -> minJumpFromStart=3.5 (18.5). At ct=18.0 it passed start+2.0 (17)
        // cleanly without reaching 18.5; settles once 700ms elapsed.
        const result = evaluateSeekArrival({
            currentTime: 18,
            targetTime: 30,
            startTime: 15,
            elapsedSinceSeekMs: 700,
        });
        expect(result.arrived).toBe(true);
        expect(result.reason).toBe('forward-settled');
    });

    it('does NOT settle prematurely before 700ms when outside keyframe neighborhood', () => {
        const result = evaluateSeekArrival({
            currentTime: 18,
            targetTime: 30,
            startTime: 15,
            elapsedSinceSeekMs: 400,
        });
        expect(result.arrived).toBe(false);
    });

    it('releases at 1600ms even if fast keyframe seek snapped slightly behind startTime', () => {
        const result = evaluateSeekArrival({
            currentTime: 12,
            targetTime: 25,
            startTime: 15,
            elapsedSinceSeekMs: 1600,
        });
        expect(result.arrived).toBe(true);
        expect(result.reason).toBe('forward-settled');
    });

    it('arrives immediately when ct is within 1.5s of target', () => {
        const result = evaluateSeekArrival({
            currentTime: 29,
            targetTime: 30,
            startTime: 15,
            elapsedSinceSeekMs: 50,
        });
        expect(result.arrived).toBe(true);
        expect(result.reason).toBe('within-tolerance');
    });

    it('arrives after 700ms on rewind via backward-settled', () => {
        const result = evaluateSeekArrival({
            currentTime: 32,
            targetTime: 20,
            startTime: 50,
            elapsedSinceSeekMs: 700,
        });
        expect(result.arrived).toBe(true);
        expect(result.reason).toBe('backward-settled');
    });

    it('does NOT arrive before 700ms on rewind landing far from target', () => {
        const result = evaluateSeekArrival({
            currentTime: 38,
            targetTime: 20,
            startTime: 50,
            elapsedSinceSeekMs: 300,
        });
        expect(result.arrived).toBe(false);
    });

    it('returns within-tolerance (arrived=true) on rewind 1s away from target', () => {
        const result = evaluateSeekArrival({
            currentTime: 21,
            targetTime: 20,
            startTime: 50,
            elapsedSinceSeekMs: 100,
        });
        expect(result.arrived).toBe(true);
        expect(result.reason).toBe('within-tolerance');
    });

    it('enables --input-fast-seek in VLC init options and fast keyframe seek in patch-vlc.js', () => {
        const opts = buildVlcInitOptions({}, true);
        expect(opts).toContain('--input-fast-seek');
        expect(patchVlcSrc).toContain('mMediaPlayer.setPosition(position, true);');
        expect(patchVlcSrc).toContain('if (mMediaPlayer != null && libvlc != null) {\n            setProgressUpdateRunnable();');
    });

    it('reduces seekBy debounce to 70ms and removes redundant setVlcSeek re-render inside seekBy', () => {
        expect(playerSrc).toContain('const seekBy = useCallback((deltaSec, showControls = false, debounceMs = 70)');
        const seekByStart = playerSrc.indexOf('const seekBy = useCallback');
        const seekBySlice = playerSrc.slice(seekByStart, playerSrc.indexOf('const triggerRewindBtnPress', seekByStart));
        expect(seekBySlice).toContain('vlcPlayerRef.current.seek(ratio);');
        expect(seekBySlice).not.toContain('setVlcSeek(ratio);');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. LOADING OVERLAY / SPINNER STUCK WHILE MOVIE IS PLAYING
// ─────────────────────────────────────────────────────────────────────────────
describe('2. Loading Dismissal & Mid-Play Spinner Cleanup', () => {
    const playerSrc = readPlayerSource();

    it('unblocks hasLandedAtResumeTarget when live ticks arrive without duration metadata', () => {
        const start = playerSrc.indexOf('const hasLandedAtResumeTarget = useCallback');
        const fnBody = playerSrc.slice(start, playerSrc.indexOf('useEffect(() => {', start));
        expect(fnBody).toContain('progressTicksRef.current >= 6 && lastProgressTimeRef.current > 0');
    });

    it('dismisses initial overlay once 8 continuous playback ticks arrive and preserves fade guard', () => {
        expect(playerSrc).toContain('(progressTicksRef.current >= 8 && ct > 0)');
        expect(playerSrc).toContain('if (finished && overlayDismissedRef.current) {');
        expect(playerSrc).toContain('}, 500);');
    });

    it('clears mid-play buffering UI on any active forward step and resets isBuffering if refreshCurrentStream fails', () => {
        expect(playerSrc).toContain('if (ct > prevProgressTime + 0.05 || isForwardStepAfterSeek || (ct > prevProgressPos + 0.05 && data?.isPlaying !== false)) {');
        const refreshStart = playerSrc.indexOf('const refreshCurrentStream = useCallback');
        const refreshTail = playerSrc.slice(refreshStart, playerSrc.indexOf('const onVlcError = useCallback', refreshStart));
        expect(refreshTail).toContain('if (hasReceivedProgressRef.current || progressTicksRef.current >= 2) {');
        expect(refreshTail).toContain('setIsBuffering(false);');
    });

    it('defers unpause buffering spinner in togglePlayPause instead of flashing immediately', () => {
        const toggleStart = playerSrc.indexOf('const togglePlayPause = useCallback');
        const toggleBody = playerSrc.slice(toggleStart, playerSrc.indexOf('const startBoost = useCallback', toggleStart));
        expect(toggleBody).toContain('setTimeout(() => {');
        expect(toggleBody).toContain('}, 350);');
        expect(toggleBody).toContain('startResumeStallWatchdog();');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. NEXT EPISODE STUCK MID-PROCESS
// ─────────────────────────────────────────────────────────────────────────────
describe('3. Next Episode Resolution & Remount Safety', () => {
    const playerSrc = readPlayerSource();
    const extSrc = readRepoFile('src/utils/ExtensionManager.js');

    it('resetInitialLoadState NEVER clears readyToPlayTimerRef (prevents permanent VLC unmount freeze)', () => {
        const resetStart = playerSrc.indexOf('const resetInitialLoadState = useCallback');
        const resetEnd = playerSrc.indexOf('}, [overlayOpacity, progressAnim]);', resetStart);
        const resetBody = playerSrc.slice(resetStart, resetEnd);
        expect(resetBody).not.toContain('readyToPlayTimerRef');
    });

    it('playTargetEpisode propagates AbortController across providers/addons/TMDB and restores state on fallback', () => {
        const nextEpStart = playerSrc.indexOf('const playTargetEpisode = useCallback');
        const nextEpEnd = playerSrc.indexOf('const handleSelectEpisode = useCallback', nextEpStart);
        const body = playerSrc.slice(nextEpStart, nextEpEnd);

        // Hoisted before try{} so early return (multi-file torrent) & finally never hit TDZ
        expect(body.indexOf('const clearNextEpTimeout =')).toBeLessThan(body.indexOf('try {'));
        expect(body).toContain('nextEpAbortCtrl?.signal');
        expect(body).toContain('fastPreferred: false');
        expect(body).toContain('overlayDismissedRef.current = true;');
        expect(body).toContain('setCurrentSeason(prevSeason);');
        expect(body).toContain('setCurrentEpisode(prevEpisode);');
    });

    it('ExtensionManager propagates abortSignal to metaController and epController', () => {
        expect(extSrc).toContain('onMetaAbort = () => metaController.abort();');
        expect(extSrc).toContain('onEpAbort = () => epController.abort();');
    });

    it('searchAllAddons resolves cleanly when aborted instead of hanging on cleared timers', async () => {
        const ctrl = new AbortController();
        const neverEndingAddon = {
            id: 'addon.hanging',
            name: 'Hanging Addon',
            resolver: () => new Promise(() => {}),
        };

        const searchPromise = searchAllAddons([neverEndingAddon], 'series', 'tt0903747', 1, 2, null, ctrl.signal);
        setTimeout(() => ctrl.abort(), 25);

        const result = await searchPromise;
        expect(result).toEqual([]);
    });
});
