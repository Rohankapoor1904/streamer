/**
 * Pure sleep-timer helpers for PlayerScreen (deadline based, no React).
 *
 * The timer stores an absolute deadline (epoch ms) instead of counting down
 * once per second, so the remaining time stays correct when JS timers are
 * throttled (PiP, background, slow TV SoCs) and the screen only re-renders
 * when the displayed minute changes.
 */
export const SLEEP_TIMER_PRESETS = [15, 30, 45, 60, 90];
export const MAX_SLEEP_MINUTES = 180;
export const SLEEP_TICK_MS = 5000;
export const SLEEP_EXTEND_MINUTES = 15;

/** Whole minutes in 1..MAX_SLEEP_MINUTES, or 0 for "off"/invalid input. */
export const clampSleepMinutes = (minutes) => {
    const n = Math.floor(Number(minutes));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n, MAX_SLEEP_MINUTES);
};

/** Seconds left until the deadline (never negative); 0 when no deadline. */
export const getSleepRemainingSec = (deadline, now) => {
    if (!deadline) return 0;
    return Math.max(0, Math.ceil((deadline - now) / 1000));
};

/** True when both values show the same minute in the UI (no re-render needed). */
export const isSameSleepMinute = (prevSec, nextSec) => (
    typeof prevSec === 'number'
    && typeof nextSec === 'number'
    && Math.ceil(prevSec / 60) === Math.ceil(nextSec / 60)
);

/** Pushes the deadline out by `extraMinutes`, capped at MAX_SLEEP_MINUTES from now. */
export const extendSleepDeadline = (deadline, extraMinutes, now) => {
    const base = Math.max(Number(deadline) || now, now);
    const extra = clampSleepMinutes(extraMinutes) * 60000;
    return Math.min(base + extra, now + MAX_SLEEP_MINUTES * 60000);
};

/** Short label for the HUD pill: "45m", "<1m" or "End of Video". */
export const formatSleepPill = (remaining) => {
    if (remaining === 'end') return 'End of Video';
    if (typeof remaining !== 'number') return '';
    if (remaining <= 60) return '<1m';
    return `${Math.ceil(remaining / 60)}m`;
};
