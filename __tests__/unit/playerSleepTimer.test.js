/**
 * Player sleep timer: deadline-based helpers + PlayerScreen wiring.
 */
import {
  SLEEP_TICK_MS,
  MAX_SLEEP_MINUTES,
  clampSleepMinutes,
  getSleepRemainingSec,
  isSameSleepMinute,
  extendSleepDeadline,
  formatSleepPill,
} from '../../src/screens/player/sleepTimer';

const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('sleepTimer helpers', () => {
  test('clampSleepMinutes', () => {
    expect(clampSleepMinutes(30)).toBe(30);
    expect(clampSleepMinutes('45')).toBe(45);
    expect(clampSleepMinutes(null)).toBe(0);
    expect(clampSleepMinutes(-5)).toBe(0);
    expect(clampSleepMinutes(10000)).toBe(MAX_SLEEP_MINUTES);
  });

  test('getSleepRemainingSec is computed from the deadline, never negative', () => {
    const now = 1_000_000;
    expect(getSleepRemainingSec(now + 90_500, now)).toBe(91);
    expect(getSleepRemainingSec(now - 1, now)).toBe(0);
    expect(getSleepRemainingSec(null, now)).toBe(0);
  });

  test('isSameSleepMinute suppresses re-renders inside one displayed minute', () => {
    expect(isSameSleepMinute(1800, 1750)).toBe(true); // both "30m"
    expect(isSameSleepMinute(1800, 1740)).toBe(false); // "30m" -> "29m"
    expect(isSameSleepMinute('end', 1740)).toBe(false);
  });

  test('extendSleepDeadline adds minutes and caps at the max', () => {
    const now = 0;
    expect(extendSleepDeadline(10 * 60000, 15, now)).toBe(25 * 60000);
    expect(extendSleepDeadline(now - 5000, 15, now)).toBe(15 * 60000); // expired deadline extends from now
    expect(extendSleepDeadline(170 * 60000, 15, now)).toBe(MAX_SLEEP_MINUTES * 60000);
  });

  test('formatSleepPill', () => {
    expect(formatSleepPill('end')).toBe('End of Video');
    expect(formatSleepPill(45 * 60)).toBe('45m');
    expect(formatSleepPill(61)).toBe('2m');
    expect(formatSleepPill(60)).toBe('<1m');
    expect(formatSleepPill(null)).toBe('');
  });

  test('ticks are coarse (not once per second)', () => {
    expect(SLEEP_TICK_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe('PlayerScreen sleep timer wiring', () => {
  const src = readPlayerSource();

  test('uses a deadline instead of a per-second countdown', () => {
    expect(src).toContain('sleepDeadlineRef');
    expect(src).toContain('setInterval(checkSleepTimer, SLEEP_TICK_MS)');
    expect(src).not.toContain('return prev - 1;');
  });

  test('expiry saves the resume position and cancels auto-next', () => {
    const block = src.slice(src.indexOf('sleepExpireRef.current = () => {'), src.indexOf('const checkSleepTimer = useCallback'));
    expect(block).toContain('autoNextCancelRef.current?.()');
    expect(block).toContain('saveCurrentProgress(pos, dur)');
    expect(block).toContain('setIsPlaying(false)');
  });

  test('"End of Video" beats repeat and runs after the premature-end guard', () => {
    const onEnd = src.slice(src.indexOf('const onVlcEnd = useCallback'), src.indexOf('// No URL guard'));
    expect(onEnd).toContain("if (isRepeat && sleepTimerMinutes !== 'end')");
    expect(onEnd.indexOf('if (!isLegitimateEnd)')).toBeLessThan(onEnd.indexOf("if (sleepTimerMinutes === 'end')"));
    expect(onEnd.indexOf("if (sleepTimerMinutes === 'end')")).toBeLessThan(onEnd.indexOf('beginAutoNext();'));
  });

  test('More button receives the sleep state', () => {
    expect(src).toContain('sleepTimerMinutes={sleepTimerMinutes}');
  });
});
