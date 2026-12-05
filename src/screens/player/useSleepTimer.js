import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
    SLEEP_TICK_MS,
    SLEEP_EXTEND_MINUTES,
    MAX_SLEEP_MINUTES,
    clampSleepMinutes,
    getSleepRemainingSec,
    isSameSleepMinute,
    extendSleepDeadline,
} from './sleepTimer';

/**
 * Deadline-based sleep timer hook for PlayerScreen.
 * Computes remaining time from Date.now() so throttled JS timers (PiP/background/TV)
 * never drift, and only updates state when the displayed minute changes.
 */
export const useSleepTimer = ({ onExpireRef, showQuickToast }) => {
    const [sleepTimerMinutes, setSleepTimerMinutes] = useState(null);
    const [sleepRemainingSec, setSleepRemainingSec] = useState(null);
    const [sleepModalOpen, setSleepModalOpen] = useState(false);
    const sleepTimerIntervalRef = useRef(null);
    const sleepDeadlineRef = useRef(null);

    const clearSleepInterval = useCallback(() => {
        if (sleepTimerIntervalRef.current) {
            clearInterval(sleepTimerIntervalRef.current);
            sleepTimerIntervalRef.current = null;
        }
    }, []);

    const checkSleepTimer = useCallback(() => {
        const deadline = sleepDeadlineRef.current;
        if (!deadline) return;
        const remaining = getSleepRemainingSec(deadline, Date.now());
        if (remaining <= 0) {
            sleepDeadlineRef.current = null;
            clearSleepInterval();
            setSleepTimerMinutes(null);
            setSleepRemainingSec(null);
            onExpireRef?.current?.();
            return;
        }
        setSleepRemainingSec((prev) => (isSameSleepMinute(prev, remaining) ? prev : remaining));
    }, [clearSleepInterval, onExpireRef]);

    const startSleepCountdown = useCallback((deadline) => {
        clearSleepInterval();
        sleepDeadlineRef.current = deadline;
        setSleepRemainingSec(getSleepRemainingSec(deadline, Date.now()));
        sleepTimerIntervalRef.current = setInterval(checkSleepTimer, SLEEP_TICK_MS);
    }, [clearSleepInterval, checkSleepTimer]);

    const handleSetSleepTimer = useCallback((min) => {
        setSleepModalOpen(false);
        clearSleepInterval();
        sleepDeadlineRef.current = null;
        if (min === 'end') {
            setSleepTimerMinutes('end');
            setSleepRemainingSec('end');
            showQuickToast('Sleep timer: End of video', 'moon');
            return;
        }
        const minutes = clampSleepMinutes(min);
        if (!minutes) {
            setSleepTimerMinutes(null);
            setSleepRemainingSec(null);
            showQuickToast('Sleep timer turned off', 'moon-outline');
            return;
        }
        setSleepTimerMinutes(minutes);
        startSleepCountdown(Date.now() + minutes * 60000);
        showQuickToast(`Sleep timer: ${minutes} min`, 'moon');
    }, [clearSleepInterval, startSleepCountdown, showQuickToast]);

    const handleExtendSleepTimer = useCallback(() => {
        const deadline = sleepDeadlineRef.current;
        if (!deadline) return;
        const now = Date.now();
        const baseDeadline = Math.max(Number(deadline) || now, now);
        const next = extendSleepDeadline(deadline, SLEEP_EXTEND_MINUTES, now);
        const addedMinutes = Math.max(0, Math.round((next - baseDeadline) / 60000));
        setSleepModalOpen(false);
        setSleepTimerMinutes(Math.ceil((next - now) / 60000));
        startSleepCountdown(next);
        if (addedMinutes <= 0) {
            showQuickToast(`Max sleep timer: ${MAX_SLEEP_MINUTES} min`, 'moon');
        } else {
            showQuickToast(`Sleep timer: +${addedMinutes} min`, 'moon');
        }
    }, [startSleepCountdown, showQuickToast]);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') checkSleepTimer();
        });
        return () => {
            try { sub?.remove?.(); } catch (_) { }
        };
    }, [checkSleepTimer]);

    useEffect(() => () => {
        clearSleepInterval();
    }, [clearSleepInterval]);

    return {
        sleepTimerMinutes,
        setSleepTimerMinutes,
        sleepRemainingSec,
        setSleepRemainingSec,
        sleepModalOpen,
        setSleepModalOpen,
        handleSetSleepTimer,
        handleExtendSleepTimer,
    };
};
