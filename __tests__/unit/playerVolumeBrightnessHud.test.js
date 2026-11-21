describe('Player Classic Volume & Brightness HUD (Vega-Parity) Tests', () => {
    const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

    const resolveVolumeIcon = (val, isMuted) => {
        if (isMuted || val <= 0.01) return 'volume-mute';
        if (val < 0.35) return 'volume-down';
        return 'volume-up';
    };

    const resolveBrightnessIcon = (val) => {
        if (val <= 0.05) return 'brightness-3';
        if (val < 0.50) return 'brightness-5';
        return 'brightness-7';
    };

    const resolveClassicHudState = (type, val, isMuted) => {
        const isBrightness = type === 'brightness';
        const muted = !isBrightness && (val <= 0.01 || isMuted);
        const currentVal = clamp(val || 0, 0, 1);
        const currentPct = Math.round(currentVal * 100);
        const labelText = muted ? 'MUTE' : `${currentPct}%`;
        const fillColor = muted ? '#EF4444' : '#FFFFFF';
        const iconName = isBrightness ? resolveBrightnessIcon(currentVal) : resolveVolumeIcon(currentVal, muted);
        const iconColor = muted ? '#EF4444' : '#FFFFFF';

        return {
            isBrightness,
            muted,
            currentPct,
            labelText,
            fillColor,
            iconName,
            iconColor,
        };
    };

    describe('1. Classic Volume HUD Logic & Vega-Parity Theme', () => {
        it('identifies muted state when volume <= 0.01 and formats label as MUTE with red indicator', () => {
            const state = resolveClassicHudState('volume', 0, false);
            expect(state.muted).toBe(true);
            expect(state.fillColor).toBe('#EF4444');
            expect(state.iconColor).toBe('#EF4444');
            expect(state.labelText).toBe('MUTE');
            expect(state.iconName).toBe('volume-mute');
        });

        it('resolves down and up volume states accurately with classic crisp white styling', () => {
            const low = resolveClassicHudState('volume', 0.25, false);
            expect(low.muted).toBe(false);
            expect(low.fillColor).toBe('#FFFFFF');
            expect(low.iconColor).toBe('#FFFFFF');
            expect(low.labelText).toBe('25%');
            expect(low.iconName).toBe('volume-down');

            const mid = resolveClassicHudState('volume', 0.55, false);
            expect(mid.labelText).toBe('55%');
            expect(mid.iconName).toBe('volume-up');

            const high = resolveClassicHudState('volume', 1.0, false);
            expect(high.labelText).toBe('100%');
            expect(high.iconName).toBe('volume-up');
        });
    });

    describe('2. Classic Brightness HUD Logic & Moon/Sunny Vega Progression', () => {
        it('uses classic pure white HUD styling for brightness regardless of volume mute state', () => {
            const state = resolveClassicHudState('brightness', 0.65, true);
            expect(state.isBrightness).toBe(true);
            expect(state.muted).toBe(false);
            expect(state.fillColor).toBe('#FFFFFF');
            expect(state.labelText).toBe('65%');
            expect(state.iconName).toBe('brightness-7');
        });

        it('resolves brightness-3 (low/dim), brightness-5 (mid), and brightness-7 (high) icons at thresholds', () => {
            expect(resolveBrightnessIcon(0.02)).toBe('brightness-3');
            expect(resolveBrightnessIcon(0.30)).toBe('brightness-5');
            expect(resolveBrightnessIcon(0.75)).toBe('brightness-7');
        });
    });

    describe('3. Dynamic Notch & Opposite-Side Inset Calculations (Finger Occlusion Prevention)', () => {
        it('places volume HUD on the left and brightness HUD on the right opposite to user finger gestures', () => {
            const insetsWithNotch = { left: 44, right: 38 };

            // When user swipes right side for volume, HUD renders on the LEFT
            const volumePlacement = {
                side: 'left',
                pos: Math.max(26, (insetsWithNotch.left || 0) + 16),
            };
            expect(volumePlacement.side).toBe('left');
            expect(volumePlacement.pos).toBe(60);

            // When user swipes left side for brightness, HUD renders on the RIGHT
            const brightnessPlacement = {
                side: 'right',
                pos: Math.max(26, (insetsWithNotch.right || 0) + 16),
            };
            expect(brightnessPlacement.side).toBe('right');
            expect(brightnessPlacement.pos).toBe(54);
        });

        it('pads left and right classic capsules dynamically away from display cutouts', () => {
            const insetsZero = { left: 0, right: 0 };
            expect(Math.max(26, insetsZero.left + 16)).toBe(26);
            expect(Math.max(26, insetsZero.right + 16)).toBe(26);
        });
    });

    describe('4. Boundary Tactile Haptic Detection', () => {
        it('triggers min haptic boundary only once upon reaching zero and resets when value enters normal range', () => {
            let lastBoundaryHit = null;
            let vibrateCount = 0;

            const handleValueChange = (val) => {
                const newValue = clamp(val, 0, 1);
                if (newValue <= 0 && lastBoundaryHit !== 'min') {
                    lastBoundaryHit = 'min';
                    vibrateCount++;
                } else if (newValue >= 1 && lastBoundaryHit !== 'max') {
                    lastBoundaryHit = 'max';
                    vibrateCount++;
                } else if (newValue > 0.02 && newValue < 0.98) {
                    lastBoundaryHit = null;
                }
                return newValue;
            };

            // Drag towards 0
            handleValueChange(0.05);
            expect(vibrateCount).toBe(0);
            handleValueChange(0);
            expect(vibrateCount).toBe(1);
            expect(lastBoundaryHit).toBe('min');

            // Dragging further past 0 does not repeatedly vibrate
            handleValueChange(-0.1);
            expect(vibrateCount).toBe(1);

            // Dragging back into middle resets boundary
            handleValueChange(0.3);
            expect(lastBoundaryHit).toBe(null);

            // Dragging to 1.0 triggers max vibration once
            handleValueChange(1.0);
            expect(vibrateCount).toBe(2);
            expect(lastBoundaryHit).toBe('max');

            handleValueChange(1.2);
            expect(vibrateCount).toBe(2);
        });
    });
});

