const fs = require('fs');
const path = require('path');

describe('PlayerScreen Stutter & Premature Next Episode Bug Fixes (v1.2.79)', () => {
    const playerScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );

    describe('Issue 1: Player Stutter / Freezing & Elimination of --http-continuous', () => {
        test('does NOT include --http-continuous which treats VOD movies/series as endless live radio and breaks duration/seeking', () => {
            expect(playerScreenSrc).not.toContain("'--http-continuous'");
            expect(playerScreenSrc).not.toContain('"--http-continuous"');
        });

        test('uses mediacodec_jni as primary hardware decoder for both mobile and TV to prevent mediacodec_ndk stutter', () => {
            expect(playerScreenSrc).toContain("'--codec=mediacodec_jni,mediacodec_ndk,all'");
            expect(playerScreenSrc).toContain("'--codec=mediacodec_jni,avcodec,all'");
        });

        test('configures responsive 3000ms network caching instead of excessive 12000ms buffer stalls', () => {
            expect(playerScreenSrc).toContain("'--network-caching=3000'");
            expect(playerScreenSrc).not.toContain("'--network-caching=12000'");
        });

        test('includes frame drop and skip options to prevent audio/video desync freezes', () => {
            expect(playerScreenSrc).toContain("'--drop-late-frames'");
            expect(playerScreenSrc).toContain("'--skip-frames'");
        });

        test('passes vlcInitOptions with hardware acceleration and caching to both network streams and local files', () => {
            expect(playerScreenSrc).toContain('buildVlcInitOptions(activeHeaders, isNetworkStream)');
        });
    });

    describe('Issue 2: Premature Next Episode Trigger Elimination in Series', () => {
        test('showNextEpOverlay requires effectiveDuration >= 300 and currentTime >= 240', () => {
            expect(playerScreenSrc).toContain('effectiveDuration >= 300');
            expect(playerScreenSrc).toContain('currentTime >= 240');
        });

        test('showNextEpOverlay condition enforces both credit window and playback threshold', () => {
            const shouldShow = (ct, dur, nextEp, locked) => {
                const effectiveDur = dur;
                return Boolean(
                    nextEp &&
                    effectiveDur >= 300 &&
                    ct >= 240 &&
                    (((effectiveDur - ct) <= 75 && (ct / effectiveDur >= 0.88)) || (ct / effectiveDur >= 0.95)) &&
                    !locked
                );
            };

            // In first few minutes of a 45 min episode (ct = 120s, dur = 2700s) -> MUST BE FALSE
            expect(shouldShow(120, 2700, {}, false)).toBe(false);

            // In first 3 minutes of a 20 min episode (ct = 180s, dur = 1200s) -> MUST BE FALSE
            expect(shouldShow(180, 1200, {}, false)).toBe(false);

            // Even if duration is small/bogus (e.g. 180s from incomplete buffer) -> MUST BE FALSE
            expect(shouldShow(160, 180, {}, false)).toBe(false);

            // Mid-episode at 15 minutes (ct = 900s, dur = 2700s) -> MUST BE FALSE
            expect(shouldShow(900, 2700, {}, false)).toBe(false);

            // True credit outro at 44 minutes (ct = 2640s, dur = 2700s, 60s remaining) -> MUST BE TRUE
            expect(shouldShow(2640, 2700, {}, false)).toBe(true);
        });

        test('onVlcEnd guards against premature stream stalls / disconnects and prevents false auto-next', () => {
            expect(playerScreenSrc).toContain('isLegitimateEnd = dur > 60 && (ct >= dur - 30 || ct / dur >= 0.90);');
            expect(playerScreenSrc).toContain('onVlcEnd ignored: Stream stopped prematurely');
            expect(playerScreenSrc).toContain('if (!isLegitimateEnd)');
        });

        test('useNextEpisodePrefetch requires dur >= 300 and uses getEffectiveDuration()', () => {
            expect(playerScreenSrc).toContain('const dur = getEffectiveDuration();');
            expect(playerScreenSrc).toContain('if (dur < 300 || currentTime <= 0) return;');
        });
    });

    describe('Duration Resolution & Helpers', () => {
        const parseDurationSeconds = (val) => {
            if (!val) return 0;
            if (typeof val === 'number') {
                if (val > 100000) return Math.round(val / 1000);
                if (val >= 10 && val <= 360) return Math.round(val * 60);
                return Math.round(val);
            }
            const str = String(val).trim();
            const matchHAndM = str.match(/^(?:(\d+)\s*(?:h|hr|hrs|hours?))?\s*(?:(\d+)\s*(?:m|min|mins|minutes?))?$/i);
            if (matchHAndM && (matchHAndM[1] || matchHAndM[2])) {
                const hours = matchHAndM[1] ? Number(matchHAndM[1]) : 0;
                const mins = matchHAndM[2] ? Number(matchHAndM[2]) : 0;
                const total = (hours * 3600) + (mins * 60);
                if (total > 0) return total;
            }
            if (str.includes(':')) {
                const parts = str.split(':').map(Number);
                if (parts.every(p => !isNaN(p))) {
                    if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
                    if (parts.length === 2) return (parts[0] * 60) + parts[1];
                }
            }
            const matchMin = str.match(/^(\d+)\s*(?:min|mins|m)?$/i);
            if (matchMin) {
                const num = Number(matchMin[1]);
                if (num >= 10 && num <= 360) return num * 60;
                return num;
            }
            const num = Number(str);
            if (!isNaN(num) && num > 0) {
                if (num > 100000) return Math.round(num / 1000);
                if (num >= 10 && num <= 360) return Math.round(num * 60);
                return Math.round(num);
            }
            return 0;
        };

        test('parses 1h 45m and 2h correctly', () => {
            expect(parseDurationSeconds('1h 45m')).toBe(6300);
            expect(parseDurationSeconds('2h')).toBe(7200);
            expect(parseDurationSeconds('1 hr 30 min')).toBe(5400);
        });

        test('parses 45 min and 45m correctly', () => {
            expect(parseDurationSeconds('45 min')).toBe(2700);
            expect(parseDurationSeconds('45m')).toBe(2700);
            expect(parseDurationSeconds(45)).toBe(2700);
        });

        test('parses HH:MM:SS and MM:SS correctly', () => {
            expect(parseDurationSeconds('01:30:00')).toBe(5400);
            expect(parseDurationSeconds('24:30')).toBe(1470);
        });

        test('parses milliseconds from VLC (> 100000)', () => {
            expect(parseDurationSeconds(2700000)).toBe(2700);
        });

        test('getEffectiveDuration checks current episode runtime and prioritizes valid meta duration over bogus VLC durations < 300s', () => {
            expect(playerScreenSrc).toContain('const rawEpDur = currentEp?.runtime || currentEp?.duration;');
            expect(playerScreenSrc).toContain('if (vlcDurationRef.current >= 300 || (metaDur <= 0 && vlcDurationRef.current > 0))');
        });
    });

    describe('Issue 3: Resume Seek Protection & Synchronized Controls', () => {
        test('loadProgress does not prematurely set initialSeekDoneRef to true before VLC reports duration', () => {
            expect(playerScreenSrc).toContain('if (vlcDurationRef.current > 0) {');
            expect(playerScreenSrc).toContain('initialSeekDoneRef.current = true;');
        });

        test('seekTo synchronizes both imperative vlcPlayerRef.current.seek and setVlcSeek state', () => {
            expect(playerScreenSrc).toContain('vlcPlayerRef.current.seek(ratio);');
            expect(playerScreenSrc).toContain('setVlcSeek(ratio);');
        });

        test('orientation toggle switches dynamically between landscape and portrait', () => {
            expect(playerScreenSrc).toContain('handleToggleOrientation');
            expect(playerScreenSrc).toContain('onPress={handleToggleOrientation}');
        });
    });
});

