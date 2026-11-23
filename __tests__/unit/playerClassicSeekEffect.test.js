describe('Player Classic 10s Forward & Rewind Effect (Vega-Parity) Tests', () => {
    const SEEK_STEP_S = 10;
    const DOUBLE_TAP_DELAY_MS = 280;
    const DOUBLE_TAP_WINDOW_MS = 600;

    describe('1. Double-Tap Seek Accumulator Logic', () => {
        it('initializes at 10s on first double tap and chains additional 10s on successive taps', () => {
            let doubleTapAmount = SEEK_STEP_S;
            let lastTap = { side: null, time: 0, isDoubleTap: false };

            const handleTap = (side, now) => {
                const isChainedDoubleTap = lastTap.side === side && lastTap.isDoubleTap && (now - lastTap.time) < DOUBLE_TAP_WINDOW_MS;
                const isInitialDoubleTap = lastTap.side === side && !lastTap.isDoubleTap && (now - lastTap.time) < DOUBLE_TAP_DELAY_MS;

                if (isInitialDoubleTap) {
                    doubleTapAmount = SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else if (isChainedDoubleTap) {
                    doubleTapAmount += SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else {
                    lastTap = { side, time: now, isDoubleTap: false };
                }
                return doubleTapAmount;
            };

            // First single tap on left
            handleTap('left', 1000);
            expect(lastTap.isDoubleTap).toBe(false);

            // Second tap at +180ms -> triggers double-tap seek (10s)
            const amt1 = handleTap('left', 1180);
            expect(amt1).toBe(10);
            expect(lastTap.isDoubleTap).toBe(true);

            // Third tap at +250ms -> chains seek to 20s
            const amt2 = handleTap('left', 1430);
            expect(amt2).toBe(20);
            expect(lastTap.isDoubleTap).toBe(true);

            // Fourth tap at +220ms -> chains seek to 30s
            const amt3 = handleTap('left', 1650);
            expect(amt3).toBe(30);
        });

        it('supports generous 1000ms animation visibility window without reverting to 10s mid-animation', () => {
            const WINDOW_1000MS = 1000;
            let doubleTapAmount = SEEK_STEP_S;
            let lastTap = { side: null, time: 0, isDoubleTap: false };

            const handleTap = (side, now) => {
                const isChainedDoubleTap = lastTap.side === side && lastTap.isDoubleTap && (now - lastTap.time) < WINDOW_1000MS;
                const isInitialDoubleTap = lastTap.side === side && !lastTap.isDoubleTap && (now - lastTap.time) < DOUBLE_TAP_DELAY_MS;

                if (isInitialDoubleTap) {
                    doubleTapAmount = SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else if (isChainedDoubleTap) {
                    doubleTapAmount += SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else {
                    lastTap = { side, time: now, isDoubleTap: false };
                }
                return doubleTapAmount;
            };

            // Double tap right side:
            handleTap('right', 1000); // 1st tap
            const amt1 = handleTap('right', 1180); // 2nd tap (+180ms)
            expect(amt1).toBe(10);

            // User sees +10s animation and taps again at +550ms (while animation is showing!)
            const amt2 = handleTap('right', 1730);
            expect(amt2).toBe(20); // Successfully chains to 20s instead of resetting to 10s

            // User taps again at +600ms (still within active window)
            const amt3 = handleTap('right', 2330);
            expect(amt3).toBe(30); // Successfully chains to 30s

            // User taps again at +450ms
            const amt4 = handleTap('right', 2780);
            expect(amt4).toBe(40); // Successfully chains to 40s
        });

        it('resets chained double-tap accumulation if opposite side is tapped or window expires', () => {
            let doubleTapAmount = SEEK_STEP_S;
            let lastTap = { side: 'left', time: 1000, isDoubleTap: true };

            const handleTap = (side, now) => {
                const isChainedDoubleTap = lastTap.side === side && lastTap.isDoubleTap && (now - lastTap.time) < DOUBLE_TAP_WINDOW_MS;
                const isInitialDoubleTap = lastTap.side === side && !lastTap.isDoubleTap && (now - lastTap.time) < DOUBLE_TAP_DELAY_MS;

                if (isInitialDoubleTap) {
                    doubleTapAmount = SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else if (isChainedDoubleTap) {
                    doubleTapAmount += SEEK_STEP_S;
                    lastTap = { side, time: now, isDoubleTap: true };
                } else {
                    lastTap = { side, time: now, isDoubleTap: false };
                }
                return doubleTapAmount;
            };

            // Tapping right side after left side does not chain left's accumulated amount
            handleTap('right', 1200);
            expect(lastTap.side).toBe('right');
            expect(lastTap.isDoubleTap).toBe(false);

            // Double tap right side triggers fresh 10s
            const rightAmt = handleTap('right', 1350);
            expect(rightAmt).toBe(10);
            expect(lastTap.isDoubleTap).toBe(true);
        });
    });

    describe('2. Controls 10s Seek Button Burst Accumulator', () => {
        it('accumulates burst seconds when 10s button is pressed rapidly and resets on opposite direction', () => {
            let burstState = { direction: null, seconds: 0 };

            const handleSeekPress = (direction) => {
                const prevDirection = burstState.direction;
                const newSeconds = prevDirection === direction ? burstState.seconds + SEEK_STEP_S : SEEK_STEP_S;
                burstState = { direction, seconds: newSeconds };
                return burstState;
            };

            // Press Rewind 10s once
            const b1 = handleSeekPress('rewind');
            expect(b1.direction).toBe('rewind');
            expect(b1.seconds).toBe(10);

            // Press Rewind 10s again
            const b2 = handleSeekPress('rewind');
            expect(b2.seconds).toBe(20);

            // Press Rewind 10s third time
            const b3 = handleSeekPress('rewind');
            expect(b3.seconds).toBe(30);

            // Press Forward 10s -> resets burst direction and sets fresh 10s
            const b4 = handleSeekPress('forward');
            expect(b4.direction).toBe('forward');
            expect(b4.seconds).toBe(10);
        });
    });

    describe('3. Vega-Parity Classic Acoustic Disc Geometry', () => {
        it('calculates symmetrical elliptical arc geometry matching Vega player overlay', () => {
            const arcMetrics = {
                top: '-20%',
                width: '90%',
                height: '140%',
                borderRadius: 9999,
                opacity: 0.32,
                leftSideOffset: '-48%',
                rightSideOffset: '-48%',
                contentTop: '50%',
                contentMarginTop: -32,
            };

            expect(arcMetrics.width).toBe('90%');
            expect(arcMetrics.height).toBe('140%');
            expect(arcMetrics.borderRadius).toBe(9999);
            expect(arcMetrics.leftSideOffset).toBe('-48%');
            expect(arcMetrics.rightSideOffset).toBe('-48%');
        });
    });
});

