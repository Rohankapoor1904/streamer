import { useCallback, useRef, useState } from 'react';
import { CONTENT_FIT_LABELS, CONTENT_FIT_MODES } from './playerHelpers';

/**
 * Decouples visual playback settings (`contentFit`, speed, repeat) from
 * stream/source identity so cycling aspect ratio or speed never remounts VlcPlayer.
 */
export const useVideoSettings = ({
    initialContentFit = 'cover',
    initialSpeedIndex = 2,
    showQuickToast,
    onBeforeContentFitChange,
} = {}) => {
    const [contentFit, setContentFit] = useState(initialContentFit);
    const contentFitRef = useRef(contentFit);
    contentFitRef.current = contentFit;
    const [speedIndex, setSpeedIndex] = useState(initialSpeedIndex);
    const speedIndexRef = useRef(speedIndex);
    speedIndexRef.current = speedIndex;

    const [isRepeat, setIsRepeat] = useState(false);
    const contentFitRestorePosRef = useRef({ pos: 0, expiresAt: 0 });

    const cycleContentFit = useCallback((livePosSec = 0) => {
        const livePos = Number(livePosSec) || 0;
        if (livePos > 2) {
            contentFitRestorePosRef.current = { pos: livePos, expiresAt: Date.now() + 4000 };
        }
        onBeforeContentFitChange?.();
        const nextIdx = (CONTENT_FIT_MODES.indexOf(contentFitRef.current) + 1) % CONTENT_FIT_MODES.length;
        const nextMode = CONTENT_FIT_MODES[nextIdx];
        contentFitRef.current = nextMode;
        setContentFit(nextMode);
        const label = CONTENT_FIT_LABELS[nextMode] || nextMode;
        showQuickToast?.(`Aspect: ${label}`, 'expand');
    }, [onBeforeContentFitChange, showQuickToast]);

    const toggleRepeat = useCallback(() => {
        setIsRepeat((prev) => {
            const next = !prev;
            showQuickToast?.(next ? 'Repeat Mode: ON' : 'Repeat Mode: OFF', next ? 'repeat' : 'repeat-outline');
            return next;
        });
    }, [showQuickToast]);

    return {
        contentFit,
        setContentFit,
        contentFitRestorePosRef,
        cycleContentFit,
        speedIndex,
        setSpeedIndex,
        speedIndexRef,
        isRepeat,
        setIsRepeat,
        toggleRepeat,
    };
};
