const { readPlayerSource } = require('../helpers/readPlayerSource');
const { SEEK_SETTLE_TIMEOUT_MS } = require('../../src/screens/player/playerHelpers');

describe('Player Seek Liveness Spinner Dismissal', () => {
  const src = readPlayerSource();

  test('onVlcProgress dismisses buffering UI on liveProgressStreakRef >= 2 without buffer-rate-recency gating', () => {
    const progressBody = src.slice(src.indexOf('const onVlcProgress = useCallback'), src.indexOf('const onVlcBuffer = useCallback'));
    expect(progressBody).toContain('overlayDismissedRef.current &&');
    expect(progressBody).toContain('liveProgressStreakRef.current >= 2 &&');
    expect(progressBody).toContain('(isBufferingRef.current || isStallBufferingRef.current || bufferingTimerRef.current)');
    expect(progressBody).toContain('clearBufferingUi();');
    expect(progressBody).not.toContain('lastBufferEventMsRef');
  });

  test('genuine stalls and seek jumps still reset liveProgressStreakRef to 0', () => {
    expect(src).toContain('if (progressStepSec > 0.05 && progressStepSec < 2.5) {');
    expect(src).toContain('liveProgressStreakRef.current += 1;');
    expect(src).toContain('} else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {');
    expect(src).toContain('liveProgressStreakRef.current = 0;');
  });

  test('double-tap ripple appears immediately and preserves the 750ms hold / 250ms fade readability floor', () => {
    expect(src).toContain('seekBy(delta, false)');
    expect(src).toContain('toValue: 1,');
    expect(src).toContain('duration: 90,');
    expect(src).toContain('duration: 250,');
    expect(src).toContain('}, 750);');
  });

  test('SEEK_SETTLE_TIMEOUT_MS safety fallback remains 5000ms', () => {
    expect(SEEK_SETTLE_TIMEOUT_MS).toBe(5000);
  });
});
