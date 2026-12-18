# Post-Seek / Forward Periodic Buffering — Deep Read-Only Audit (`POST_SEEK_BUFFERING_AUDIT.md`)

**Repository Root:** `d:\streamer\adm` (parent workspace `d:\streamer` contains `adm/`, `vega-repo/`, `seekfix-backup-2026-11-27/`, `_quick_backup/`).  
**Mode:** Strictly read-only. Zero existing files were edited or refactored; only `POST_SEEK_BUFFERING_AUDIT.md` was created.

---

## 1. Current Repo & Recent Fix State

### 1.1 `git status --short` Raw Output
```text
 M AGENTS.md
 M BRAIN.md
 M __tests__/unit/playerMidPlayBufferingVegaParity.test.js
 M __tests__/unit/playerPhase2Fixes.test.js
 M __tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js
 M __tests__/unit/streamingEnginePhase3Fixes.test.js
 M __tests__/unit/torrentStreamerRangePrioritization.test.js
 M android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt
 M android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt
 M nodejs-assets/nodejs-project/torrent-gateway.js
 M scripts/patch-vlc.js
 M src/components/InlineStreamList.js
 M src/components/ProviderSandboxHost.js
 M src/lib/sandbox/generated/sandboxRuntime.generated.js
 M src/lib/sandbox/runtime/sandboxDocument.ts
 M src/lib/sandbox/sandboxBridge.js
 M src/screens/PlayerScreen.js
 M src/screens/StreamListScreen.js
 M src/screens/player/playerHelpers.js
 M src/utils/addons.js
 M src/utils/localStreamProxy.js
 M src/utils/wafResolver.js
?? PLAYER_FIX_FINAL_CHECK.md
?? PLAYER_FIX_VERIFICATION.md
?? PLAYER_STREAM_AUDIT.md
?? __tests__/unit/playerAndSandboxConnectionResilience.test.js
```

### 1.2 `git diff --stat` Raw Output
```text
warning: in the working copy of 'BRAIN.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of '__tests__/unit/playerMidPlayBufferingVegaParity.test.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of '__tests__/unit/playerPhase2Fixes.test.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of '__tests__/unit/playerStartAndEpisodeSwitchingRobustness.test.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of '__tests__/unit/streamingEnginePhase3Fixes.test.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of '__tests__/unit/torrentStreamerRangePrioritization.test.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'src/lib/sandbox/generated/sandboxRuntime.generated.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'src/utils/localStreamProxy.js', LF will be replaced by CRLF the next time Git touches it
 AGENTS.md                                          |   2 +
 BRAIN.md                                           |  24 +
 .../unit/playerMidPlayBufferingVegaParity.test.js  |  12 +-
 __tests__/unit/playerPhase2Fixes.test.js           |   6 +-
 ...layerStartAndEpisodeSwitchingRobustness.test.js |   7 +-
 __tests__/unit/streamingEnginePhase3Fixes.test.js  |   9 +-
 .../torrentStreamerRangePrioritization.test.js     |   2 +-
 .../com/rohan/admclone/LocalStreamProxyModule.kt   | 814 +++++++++++++++++----
 .../java/com/rohan/admclone/ProviderHttpModule.kt  |  52 ++
 nodejs-assets/nodejs-project/torrent-gateway.js    | 141 +++-
 scripts/patch-vlc.js                               | 102 ++-
 src/components/InlineStreamList.js                 |   2 +-
 src/components/ProviderSandboxHost.js              |  25 +-
 .../sandbox/generated/sandboxRuntime.generated.js  |   2 +-
 src/lib/sandbox/runtime/sandboxDocument.ts         | 134 +++-
 src/lib/sandbox/sandboxBridge.js                   |  37 +-
 src/screens/PlayerScreen.js                        | 243 ++++--
 src/screens/StreamListScreen.js                    |   2 +-
 src/screens/player/playerHelpers.js                | 114 ++-
 src/utils/addons.js                                |  35 +-
 src/utils/localStreamProxy.js                      |  11 +-
 src/utils/wafResolver.js                           |   2 +-
 22 files changed, 1464 insertions(+), 314 deletions(-)
```

### 1.3 `PLAYER_FIX_FINAL_CHECK.md` Confirmation & Applied Follow-Up Fixes
- **Exists:** Yes (`d:\streamer\adm\PLAYER_FIX_FINAL_CHECK.md`, 325 lines).
- **Summary of follow-up fixes recorded as applied in `PLAYER_FIX_FINAL_CHECK.md`:**
  1. **`android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`**:
     - Added separate `val parallelCancel = AtomicBoolean(false)` and `parentCancelled = cancelled` to the fast-path `streamParallelChunks(...)` call in `proxyStreamRequestInner` so `429`/`403`/`503` parallel-chunk rejection cleanly falls back to `streamSingleRangeFallback(...)`.
     - Scoped the first `outLength` branch to `status == 206 && totalLength > 0 && expectedRequestedLen > 0` so `200 OK` responses are not truncated to `totalLength - reqStart`.
     - Hardened `isLikelyHlsUrl` to match both `.m3u8` and `/playlist\b` URL paths (case-insensitive) via `encodedPath`.
     - Replaced detached `computeIfAbsent` + `remove` on `activeLargeStreams` with atomic `activeLargeStreams.compute(entry.id)` on both insertion/pruning and `finally` cleanup.
  2. **`src/screens/PlayerScreen.js`**:
     - Guarded `onVlcStopped` against active `autoNextCancelRef.current` countdowns and legitimate near-EOF (`dur > 0 && ct >= Math.max(0, dur - 3)`).
     - Verified `autoRefreshCountRef.current += 1;` inside `handleResumeStall` (`refreshCurrentStream(true)`) was required and kept it.
  3. **`scripts/patch-vlc.js` + `ReactVlcPlayerView.java`**:
     - Guarded `vlcOut.setVideoSurface(...)` and `vlcOut.attachViews(onNewVideoLayoutListener)` inside `onHostResume()` with `!vlcOut.areViewsAttached() && getSurfaceTexture() != null`, added `targetHostResumePrevPatched` matching, and re-ran `node scripts/patch-vlc.js`.
  4. **Recorded verifications in `PLAYER_FIX_FINAL_CHECK.md`:** `node scripts/patch-vlc.js` (exit 0), `npx eslint . --quiet` (exit 0), `npm run type-check` (exit 0), `npm test` (108 suites, 1054 tests passed), and `:app:compileDebugKotlin :app:compileDebugJavaWithJavac --no-daemon` (exit 0).

---

## 2. JS Seek State Machine & Post-Seek Buffering Logic

### 2.1 Seek Functions, Guards, Tap/Scrub Handlers & Effects in `src/screens/PlayerScreen.js`

- Note on `commitSeek`: **Not found** as a separate named function in `src/screens/PlayerScreen.js`; debounced seek coalescing is implemented by `executeSeekAction` inside `seekBy` (`pendingSeekTimerRef` / `pendingSeekTargetRef`).

#### `armSeekGuard` & Seek Refs (`src/screens/PlayerScreen.js:1381-1434`)
```javascript
    // Tracks live playback position synchronously so seekBy() always compounds
    // correctly even when React state hasn't re-rendered yet (stale closure fix).
    const seekPositionRef = useRef(0);
    // Incremented on every seek so VLC always sees a changed prop value
    // (VLC ignores seek if the ratio value is exactly the same as before).
    const seekSeqRef = useRef(0);
    const currentVolumeRef = useRef(1);
    const currentBrightnessRef = useRef(0.5);
    const dragStartValueRef = useRef(0);
    const scrubStartPosRef = useRef(0);
    const scrubDeltaRef = useRef(0);
    const activeControlRef = useRef(null);
    const inactivityTimerRef = useRef(null);
    const resumeStallWatchdogRef = useRef(null);
    const resumeWatchdogStartTimeRef = useRef(0);
    const lastProgressRealTimeMsRef = useRef(Date.now());
    const lastProgressPositionRef = useRef(0);
    const isStallBufferingRef = useRef(false);
    const controlHideTimerRef = useRef(null);
    // When true, onVlcProgress ignores stale VLC positions until VLC catches up
    // to seekTargetRef â€” prevents the "seek then snap back" visual glitch.
    const isSeekingRef = useRef(false);
    const seekTargetRef = useRef(0);
    const seekStartPosRef = useRef(0);
    const seekTimeoutRef = useRef(null);
    const pendingSeekTimerRef = useRef(null);
    const pendingSeekTargetRef = useRef(null);
    const lastSeekIssuedMsRef = useRef(0);
    const seekGenerationRef = useRef(0);
    const manualSeekPerformedRef = useRef(false);
    const prevStreamSnapshotRef = useRef(null);
    const isStreamSwitchPendingRef = useRef(false);
    const revertToPreviousStreamRef = useRef(null);
    const [canRevertPreviousStream, setCanRevertPreviousStream] = useState(false);
    // Arms the seeking guard for imperative/initial seeks so pre-seek progress
    // ticks do not overwrite seekPositionRef or snap the timeline back.
    const armSeekGuard = useCallback((targetSec, startSec = 0) => {
        const nowMs = Date.now();
        seekGenerationRef.current += 1;
        const guardGen = seekGenerationRef.current;
        seekStartPosRef.current = startSec;
        seekTargetRef.current = targetSec;
        isSeekingRef.current = true;
        lastSeekIssuedMsRef.current = nowMs;
        lastProgressRealTimeMsRef.current = nowMs;
        lastBufferEventMsRef.current = nowMs;
        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = setTimeout(() => {
            if (seekGenerationRef.current === guardGen) {
                isSeekingRef.current = false;
            }
        }, SEEK_SETTLE_TIMEOUT_MS);
    }, []);
```

#### `seekBy` + Debounced `executeSeekAction` (`src/screens/PlayerScreen.js:4573-4682`)
```javascript
    const seekBy = useCallback((deltaSec, showControls = false, debounceMs = 70) => {
        const base = pendingSeekTargetRef.current !== null
            ? pendingSeekTargetRef.current
            : (seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : 0));
        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        // Critical guard for download-only / progressive streams:
        // react-native-vlc-media-player requires a relative position ratio (0.0 - 1.0)
        // and native length/seekable capability. If duration is unknown or the stream is
        // unseekable, calling vlc.seek(...) would reset playback to 0:00.
        const seekCheck = canSeekPlaybackStream({
            effectiveDuration: dur,
            nativeDuration: vlcNativeDurationRef.current,
            isSeekable: isVlcSeekableRef.current,
            isNetwork: Boolean(safeUrlRef.current && !isLocalFileRef.current),
            progressTicks: progressTicksRef.current,
            isLocalFile: isLocalFileRef.current,
        });
        if (!seekCheck.canSeek) {
            if (seekCheck.reason === 'unknown-duration') {
                console.warn('[PlayerScreen] seekBy ignored: stream duration is unknown, preventing reset to 0');
            } else {
                const nowToast = Date.now();
                if (nowToast - lastSeekBlockedToastMsRef.current >= 2500) {
                    lastSeekBlockedToastMsRef.current = nowToast;
                    showQuickToastRef.current?.('Seeking unavailable on this download host', 'alert-circle-outline');
                }
                console.warn(`[PlayerScreen] seekBy ignored (${seekCheck.reason}), preventing reset to 0`);
            }
            return false;
        }

        const maxSeekTarget = dur > 1 ? Math.max(0, dur - 1) : Math.max(0, dur - 0.25);
        const target = clamp(base + deltaSec, 0, maxSeekTarget);
        const isBurstContinuation = pendingSeekTimerRef.current !== null || pendingSeekTargetRef.current !== null || isSeekingRef.current;
        manualSeekPerformedRef.current = true;
        pendingResumeTargetRef.current = 0;
        explicitStartTimeRef.current = null;
        explicitStartConsumedRef.current = true;
        if (autoNextCancelRef.current && isSeekAwayFromEnd(target, dur)) {
            autoNextCancelRef.current();
        }
        seekGenerationRef.current += 1;
        const tapGen = seekGenerationRef.current;
        pendingSeekTargetRef.current = target;
        seekPositionRef.current = target;
        seekTargetRef.current = target;
        if (!isBurstContinuation) {
            seekStartPosRef.current = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : base;
        }
        isSeekingRef.current = true;
        lastSeekIssuedMsRef.current = Date.now();

        setCurrentTime(target);
        if (showControls) {
            setIsControlsVisible(true);
        }

        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }

        const executeSeekAction = (targetSec) => {
            if (seekGenerationRef.current !== tapGen) return;
            const currentDur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
            if (currentDur <= 0) return;
            const currentMaxTarget = currentDur > 1 ? Math.max(0, currentDur - 1) : Math.max(0, currentDur - 0.25);
            const finalPos = clamp(targetSec, 0, currentMaxTarget);
            const nowMs = Date.now();
            seekPositionRef.current = finalPos;
            isSeekingRef.current = true;
            seekTargetRef.current = finalPos;
            lastSeekIssuedMsRef.current = nowMs;
            lastProgressRealTimeMsRef.current = nowMs;

            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            seekTimeoutRef.current = setTimeout(() => {
                if (seekGenerationRef.current === tapGen) {
                    isSeekingRef.current = false;
                }
            }, SEEK_SETTLE_TIMEOUT_MS);

            seekSeqRef.current += 1;
            const ratio = computeVlcSeekRatio({
                targetSec: finalPos,
                nativeDuration: vlcNativeDurationRef.current,
                effectiveDuration: currentDur,
                seq: seekSeqRef.current,
            });
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try {
                    vlcPlayerRef.current.seek(ratio);
                } catch (_) {}
            }
        };

        const effectiveDebounceMs = debounceMs === 70 ? SEEK_COALESCE_DEBOUNCE_MS : debounceMs;
        if (effectiveDebounceMs > 0) {
            pendingSeekTimerRef.current = setTimeout(() => {
                pendingSeekTimerRef.current = null;
                const finalTarget = pendingSeekTargetRef.current !== null ? pendingSeekTargetRef.current : target;
                pendingSeekTargetRef.current = null;
                executeSeekAction(finalTarget);
            }, effectiveDebounceMs);
        } else {
            pendingSeekTargetRef.current = null;
            executeSeekAction(target);
        }
        return true;
    }, []);
```

#### `triggerRewindBtnPress` & `triggerForwardBtnPress` (`src/screens/PlayerScreen.js:4685-4841`)
```javascript
    const triggerRewindBtnPress = useCallback(() => {
        if (!seekBy(-SEEK_STEP_S)) return;
        if (Platform.OS === 'android') {
            try { Vibration.vibrate(15); } catch (_) {}
        }
        rewindBtnScale.stopAnimation();
        rewindBtnRotate.stopAnimation();
        Animated.parallel([
            Animated.sequence([
                Animated.timing(rewindBtnScale, {
                    toValue: 0.84,
                    duration: 80,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(rewindBtnScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 160,
                    useNativeDriver: true,
                }),
            ]),
            Animated.sequence([
                Animated.timing(rewindBtnRotate, {
                    toValue: -1,
                    duration: 90,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(rewindBtnRotate, {
                    toValue: 0,
                    friction: 4.5,
                    tension: 130,
                    useNativeDriver: true,
                }),
            ]),
        ]).start();

        // Accumulate burst seconds for dynamic visual feedback badge
        if (seekBurstTimerRef.current) clearTimeout(seekBurstTimerRef.current);
        const prevDirection = seekBurstCountRef.current.direction;
        const newSeconds = prevDirection === 'rewind' ? seekBurstCountRef.current.seconds + SEEK_STEP_S : SEEK_STEP_S;
        seekBurstCountRef.current = { direction: 'rewind', seconds: newSeconds };
        setSeekBurst({ direction: 'rewind', seconds: newSeconds });

        seekBurstAnim.stopAnimation();
        Animated.sequence([
            Animated.timing(seekBurstAnim, {
                toValue: 1.18,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
            Animated.spring(seekBurstAnim, {
                toValue: 1,
                friction: 4,
                tension: 160,
                useNativeDriver: true,
            }),
        ]).start();

        seekBurstTimerRef.current = setTimeout(() => {
            Animated.timing(seekBurstAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.ease),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) {
                    setSeekBurst(null);
                    seekBurstCountRef.current = { direction: null, seconds: 0 };
                    seekBurstTimerRef.current = null;
                }
            });
        }, 950);

        setLastInteraction(Date.now());
    }, [rewindBtnScale, rewindBtnRotate, seekBurstAnim, seekBy, setLastInteraction]);

    const triggerForwardBtnPress = useCallback(() => {
        if (!seekBy(SEEK_STEP_S)) return;
        if (Platform.OS === 'android') {
            try { Vibration.vibrate(15); } catch (_) {}
        }
        forwardBtnScale.stopAnimation();
        forwardBtnRotate.stopAnimation();
        Animated.parallel([
            Animated.sequence([
                Animated.timing(forwardBtnScale, {
                    toValue: 0.84,
                    duration: 80,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(forwardBtnScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 160,
                    useNativeDriver: true,
                }),
            ]),
            Animated.sequence([
                Animated.timing(forwardBtnRotate, {
                    toValue: 1,
                    duration: 90,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(forwardBtnRotate, {
                    toValue: 0,
                    friction: 4.5,
                    tension: 130,
                    useNativeDriver: true,
                }),
            ]),
        ]).start();

        // Accumulate burst seconds for dynamic visual feedback badge
        if (seekBurstTimerRef.current) clearTimeout(seekBurstTimerRef.current);
        const prevDirection = seekBurstCountRef.current.direction;
        const newSeconds = prevDirection === 'forward' ? seekBurstCountRef.current.seconds + SEEK_STEP_S : SEEK_STEP_S;
        seekBurstCountRef.current = { direction: 'forward', seconds: newSeconds };
        setSeekBurst({ direction: 'forward', seconds: newSeconds });

        seekBurstAnim.stopAnimation();
        Animated.sequence([
            Animated.timing(seekBurstAnim, {
                toValue: 1.18,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
            Animated.spring(seekBurstAnim, {
                toValue: 1,
                friction: 4,
                tension: 160,
                useNativeDriver: true,
            }),
        ]).start();

        seekBurstTimerRef.current = setTimeout(() => {
            Animated.timing(seekBurstAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.ease),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) {
                    setSeekBurst(null);
                    seekBurstCountRef.current = { direction: null, seconds: 0 };
                    seekBurstTimerRef.current = null;
                }
            });
        }, 950);

        setLastInteraction(Date.now());
    }, [forwardBtnScale, forwardBtnRotate, seekBurstAnim, seekBy, setLastInteraction]);
```

#### `seekTo` (`src/screens/PlayerScreen.js:4932-5002`)
```javascript
    const seekTo = useCallback((seconds, preSeekPos = null) => {
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;

        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        const seekCheck = canSeekPlaybackStream({
            effectiveDuration: dur,
            nativeDuration: vlcNativeDurationRef.current,
            isSeekable: isVlcSeekableRef.current,
            isNetwork: Boolean(safeUrlRef.current && !isLocalFileRef.current),
            progressTicks: progressTicksRef.current,
            isLocalFile: isLocalFileRef.current,
        });
        if (!seekCheck.canSeek) {
            if (seekCheck.reason !== 'unknown-duration') {
                const nowToast = Date.now();
                if (nowToast - lastSeekBlockedToastMsRef.current >= 2500) {
                    lastSeekBlockedToastMsRef.current = nowToast;
                    showQuickToastRef.current?.('Seeking unavailable on this download host', 'alert-circle-outline');
                }
            }
            return;
        }
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;
        const maxSeekTarget = dur > 1 ? Math.max(0, dur - 1) : Math.max(0, dur - 0.25);
        const target = clamp(seconds, 0, maxSeekTarget);
        manualSeekPerformedRef.current = true;
        pendingResumeTargetRef.current = 0;
        explicitStartTimeRef.current = null;
        explicitStartConsumedRef.current = true;
        const startPos = (preSeekPos !== undefined && preSeekPos !== null && Number.isFinite(Number(preSeekPos)))
            ? Number(preSeekPos)
            : (lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : (seekPositionRef.current || 0));
        const nowMs = Date.now();
        seekGenerationRef.current += 1;
        const seekGen = seekGenerationRef.current;
        seekStartPosRef.current = startPos;
        seekPositionRef.current = target;
        isSeekingRef.current = true;
        seekTargetRef.current = target;
        lastSeekIssuedMsRef.current = nowMs;
        lastProgressRealTimeMsRef.current = nowMs;

        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = setTimeout(() => {
            if (seekGenerationRef.current === seekGen) {
                isSeekingRef.current = false;
            }
        }, SEEK_SETTLE_TIMEOUT_MS);

        seekSeqRef.current += 1;
        const ratio = computeVlcSeekRatio({
            targetSec: target,
            nativeDuration: vlcNativeDurationRef.current,
            effectiveDuration: dur,
            seq: seekSeqRef.current,
        });
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try {
                vlcPlayerRef.current.seek(ratio);
            } catch (_) {}
        }
        setCurrentTime(target);
    }, []);
```

#### Double-Tap Forward/Rewind Handler `handleVideoTap` (`src/screens/PlayerScreen.js:5047-5169`)
```javascript
    const handleVideoTap = useCallback((side) => {
        const now = Date.now();
        const last = lastTapRef.current;
        const isChainedDoubleTap = last.side === side && (last.isDoubleTap || doubleTapFadeTimerRef.current !== null) && (now - last.time) < DOUBLE_TAP_WINDOW_MS;
        const isInitialDoubleTap = last.side === side && !last.isDoubleTap && (now - last.time) < DOUBLE_TAP_DELAY_MS;

        if (isInitialDoubleTap || isChainedDoubleTap) {
            // Cancel pending single-tap toggle — this is a double-tap / chained seek tap.
            if (singleTapTimerRef.current) {
                clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = null;
            }

            // Immediately ensure controls remain hidden during double-tap seek
            setIsControlsVisible(false);

            const delta = side === 'left' ? -SEEK_STEP_S : SEEK_STEP_S;
            if (!seekBy(delta, false)) return;

            if (isInitialDoubleTap) {
                doubleTapAmountRef.current = SEEK_STEP_S;
                setDoubleTapAmount(SEEK_STEP_S);
            } else {
                doubleTapAmountRef.current += SEEK_STEP_S;
                setDoubleTapAmount(doubleTapAmountRef.current);
            }

            // Tactile haptic pulse
            if (Platform.OS === 'android') {
                try { Vibration.vibrate(16); } catch (_) {}
            }

            // Spring scale punch on accumulated delta seconds badge (Vega-parity punch)
            doubleTapDeltaScale.stopAnimation();
            Animated.sequence([
                Animated.timing(doubleTapDeltaScale, {
                    toValue: 1.25,
                    duration: 75,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(doubleTapDeltaScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 180,
                    useNativeDriver: true,
                }),
            ]).start();

            const anim = side === 'left' ? doubleTapLeftAnim : doubleTapRightAnim;
            const otherAnim = side === 'left' ? doubleTapRightAnim : doubleTapLeftAnim;
            otherAnim.setValue(0);

            anim.stopAnimation();
            Animated.timing(anim, {
                toValue: 1,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }).start();

            if (doubleTapFadeTimerRef.current) {
                clearTimeout(doubleTapFadeTimerRef.current);
                doubleTapFadeTimerRef.current = null;
            }
            doubleTapFadeTimerRef.current = setTimeout(() => {
                Animated.timing(anim, {
                    toValue: 0,
                    duration: 250,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }).start(({ finished }) => {
                    if (finished) {
                        doubleTapAmountRef.current = SEEK_STEP_S;
                        setDoubleTapAmount(SEEK_STEP_S);
                        lastTapRef.current = { side: null, time: 0, isDoubleTap: false };
                        doubleTapFadeTimerRef.current = null;
                    }
                });
            }, 750);

            // Retain double-tap state so subsequent taps (triple/quadruple tap) continue seeking without toggling controls
            lastTapRef.current = { side, time: now, isDoubleTap: true };
        } else {
            // If user taps the opposite side while seek animation was active, clear previous side immediately
            if (last.side && last.side !== side) {
                doubleTapLeftAnim.setValue(0);
                doubleTapRightAnim.setValue(0);
                if (doubleTapFadeTimerRef.current) {
                    clearTimeout(doubleTapFadeTimerRef.current);
                    doubleTapFadeTimerRef.current = null;
                }
                doubleTapAmountRef.current = SEEK_STEP_S;
                setDoubleTapAmount(SEEK_STEP_S);
            }

            lastTapRef.current = { side, time: now, isDoubleTap: false };

            // Cancel any previously pending single-tap timer before starting a new one.
            if (singleTapTimerRef.current) {
                clearTimeout(singleTapTimerRef.current);
            }

            singleTapTimerRef.current = setTimeout(() => {
                singleTapTimerRef.current = null;
                lastTapRef.current = { side: null, time: 0, isDoubleTap: false };

                if (isLocked) {
                    flashUnlockHint();
                } else {
                    // Player options toggle ONLY on confirmed single tap!
                    setIsControlsVisible((v) => !v);
                }
            }, DOUBLE_TAP_DELAY_MS + 40);
        }
    }, [
        seekBy,
        doubleTapLeftAnim,
        doubleTapRightAnim,
        doubleTapDeltaScale,
        isLocked,
        flashUnlockHint,
    ]);
```

#### Horizontal Scrub (`panResponder` `onPanResponderRelease` in `src/screens/PlayerScreen.js:5507-5542`) & Timeline Drag/Scrub Release Handlers (`src/screens/PlayerScreen.js:5582-5739`)
```javascript
        onPanResponderRelease: () => {
            lastBoundaryHitRef.current = null;
            if (activeControlRef.current === 'zoom') {
                if (zoomScaleRef.current < 1.04) resetZoom();
                lastZoomToastMsRef.current = 0;
                isDraggingRef.current = false;
                activeControlRef.current = null;
                return;
            }
            if (isDraggingRef.current) {
                if (activeControlRef.current === 'seek' && Math.abs(scrubDeltaRef.current) > 1) {
                    seekBy(scrubDeltaRef.current);
                } else if (activeControlRef.current === 'brightness') {
                    Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {});
                } else if (activeControlRef.current === 'volume') {
                    lastVolumeGestureReleaseTimeRef.current = Date.now();
                    setVolumeState(currentVolumeRef.current);
                    setSystemVolume(currentVolumeRef.current, false).catch(() => {});
                    if (volumeSyncTimerRef.current) clearTimeout(volumeSyncTimerRef.current);
                    volumeSyncTimerRef.current = setTimeout(() => {
                        volumeSyncTimerRef.current = null;
                        if (!isMountedRef.current || isDraggingRef.current) return;
                        getSystemVolume().then((sysVol) => {
                            if (!isMountedRef.current || isDraggingRef.current || typeof sysVol !== 'number' || Number.isNaN(sysVol)) return;
                            if (Math.abs(sysVol - currentVolumeRef.current) > 0.01 || (sysVol > 0.001) !== (currentVolumeRef.current > 0.001)) {
                                currentVolumeRef.current = sysVol;
                                setVolumeState(sysVol);
                            }
                        }).catch(() => {});
                    }, 480);
                }
                clearIndicatorLater(650);
            }
            isDraggingRef.current = false;
            activeControlRef.current = null;
        },
```
```javascript
    const didPauseForDragRef = useRef(false);
    const onTimelineResponderGrant = useCallback((evt) => {
        if (timelineSeekRafRef.current !== null) {
            cancelAnimationFrame(timelineSeekRafRef.current);
            timelineSeekRafRef.current = null;
        }
        setIsControlsVisible(true);
        const pageX = evt.nativeEvent.pageX;
        const locX = evt.nativeEvent.locationX;
        // locationX is reliable in grant (touch-down moment, no movement yet).
        const startX = clamp(locX, 0, progressWidthRef.current);
        touchStartPageXRef.current = pageX;
        touchStartBarXRef.current = startX;
        touchStartSeekPosRef.current = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || currentTimeRef.current || 0);
        dragStartBarXRef.current = startX; // legacy compat

        // Defer pausing until actual scrub movement (> 4px) so simple taps
        // on the progress bar never stutter or trigger a buffer refill.
        wasPlayingBeforeDragRef.current = isPlayingRef.current;
        didPauseForDragRef.current = false;
        // Scrubbing after the credits rolled means the user wants to rewatch —
        // never auto-advance while they're dragging the timeline.
        autoNextCancelRef.current?.();

        const dur = getEffectiveDuration();
        if (dur > 0 && progressWidthRef.current > 0) {
            const ratio = startX / progressWidthRef.current;
            const targetSec = dur * ratio;

            // Immediately enter drag mode: blocks onVlcProgress from overwriting
            // currentTime and shows the drag preview tooltip.
            isDraggingTimelineRef.current = true;
            dragPreviewPositionRef.current = targetSec;
            setIsDraggingTimeline(true);
            setDragPreviewTime(targetSec);

            // Set isSeekingRef so that even the seek-recovery branch in onVlcProgress
            // does not restore the old position while the user is dragging.
            seekStartPosRef.current = touchStartSeekPosRef.current || 0;
            isSeekingRef.current = true;
            seekTargetRef.current = targetSec;
            seekPositionRef.current = targetSec;
            setCurrentTime(targetSec);
        }
    }, [getEffectiveDuration]);

    const lastTimelineMoveMsRef = useRef(0);
    const onTimelineResponderMove = useCallback((evt) => {
        // Compute current bar position from pageX delta
        const dx = evt.nativeEvent.pageX - touchStartPageXRef.current;
        if (Math.abs(dx) > 4 && wasPlayingBeforeDragRef.current && !didPauseForDragRef.current) {
            didPauseForDragRef.current = true;
            setIsPlaying(false);
        }
        const x = clamp(touchStartBarXRef.current + dx, 0, progressWidthRef.current);
        const dur = getEffectiveDuration();
        if (dur > 0 && progressWidthRef.current > 0) {
            const ratio = x / progressWidthRef.current;
            const targetSec = dur * ratio;
            seekPositionRef.current = targetSec;
            dragPreviewPositionRef.current = targetSec;

            // Throttle React state updates to ~40ms (approx 25fps) during active touch-move.
            // This prevents 60-120 full-tree re-renders per second while keeping the
            // scrubber display completely fluid and lag-free.
            const now = Date.now();
            if (now - lastTimelineMoveMsRef.current >= 40) {
                lastTimelineMoveMsRef.current = now;
                setCurrentTime(targetSec);
                setDragPreviewTime(targetSec);
            }
        }
    }, [getEffectiveDuration]);

    const finishTimelineGesture = useCallback((evt, isTerminate = false) => {
        const rawPageX = evt?.nativeEvent?.pageX;
        const hasValidCoord = Number.isFinite(rawPageX);
        const dx = hasValidCoord ? (rawPageX - touchStartPageXRef.current) : 0;
        const x = clamp(touchStartBarXRef.current + dx, 0, progressWidthRef.current);
        const w = progressWidthRef.current;
        const dur = getEffectiveDuration();

        // Exit drag mode FIRST so the next onVlcProgress tick cannot snap
        // the scrubber back before seekTo's optimistic setCurrentTime takes effect.
        isDraggingTimelineRef.current = false;
        setIsDraggingTimeline(false);

        const shouldRestorePlay = wasPlayingBeforeDragRef.current && (didPauseForDragRef.current || !isPlayingRef.current);
        didPauseForDragRef.current = false;
        wasPlayingBeforeDragRef.current = false;

        if (timelineSeekRafRef.current !== null) {
            cancelAnimationFrame(timelineSeekRafRef.current);
            timelineSeekRafRef.current = null;
        }

        if ((!isTerminate || hasValidCoord) && dur > 0 && w > 0) {
            const targetSec = dur * (x / w);
            const startPos = seekStartPosRef.current > 0
                ? seekStartPosRef.current
                : (touchStartSeekPosRef.current > 0 ? touchStartSeekPosRef.current : (lastProgressTimeRef.current || 0));
            if (Math.abs(targetSec - startPos) > 0.5) {
                seekStartPosRef.current = startPos;
                seekPositionRef.current = targetSec;
                dragPreviewPositionRef.current = targetSec;
                seekTargetRef.current = targetSec;
                isSeekingRef.current = true;
                lastSeekIssuedMsRef.current = Date.now();
                setCurrentTime(targetSec);
                setDragPreviewTime(targetSec);
                if (shouldRestorePlay) {
                    // Resume playback BEFORE applying seek so libVLC Android does not
                    // seek while paused and drift audio/video clocks.
                    isPlayingRef.current = true;
                    setIsPlaying(true);
                    timelineSeekRafRef.current = requestAnimationFrame(() => {
                        timelineSeekRafRef.current = null;
                        if (isMountedRef.current && !isClosingRef.current) {
                            seekTo(targetSec, startPos);
                        }
                    });
                } else {
                    seekTo(targetSec, startPos);
                }
            } else {
                seekPositionRef.current = startPos;
                dragPreviewPositionRef.current = startPos;
                setCurrentTime(startPos);
                isSeekingRef.current = false;
                if (shouldRestorePlay) {
                    isPlayingRef.current = true;
                    setIsPlaying(true);
                }
            }
        } else {
            // Duration not yet known or gesture terminated without coordinates:
            // clear seeking guard and restore pre-drag position so playback/UI resume cleanly.
            const startPos = touchStartSeekPosRef.current || seekStartPosRef.current || 0;
            seekPositionRef.current = startPos;
            dragPreviewPositionRef.current = startPos;
            setCurrentTime(startPos);
            isSeekingRef.current = false;
            if (shouldRestorePlay) {
                isPlayingRef.current = true;
                setIsPlaying(true);
            }
        }

        setIsControlsVisible(true);
    }, [seekTo, getEffectiveDuration]);

    const onTimelineResponderRelease = useCallback((evt) => {
        finishTimelineGesture(evt, false);
    }, [finishTimelineGesture]);

    const onTimelineResponderTerminate = useCallback((evt) => {
        finishTimelineGesture(evt, true);
    }, [finishTimelineGesture]);
```

#### Every Other Place Calling `vlcPlayerRef.current.seek(...)` in `src/screens/PlayerScreen.js`
1. **Load saved progress `useEffect` (`src/screens/PlayerScreen.js:1879-2028`):**
```javascript
    // Load watch progress on mount or routeId change
    useEffect(() => {
        let isCancelled = false;
        const loadSavedProgress = async () => {
            try {
                if (skipNextProgressLoadRef.current) {
                    skipNextProgressLoadRef.current = false;
                    return;
                }
                const epKey = `${Number(currentSeason)}:${Number(currentEpisode)}`;
                if (forceStartFromZeroKeyRef.current && forceStartFromZeroKeyRef.current === epKey) {
                    forceStartFromZeroKeyRef.current = null;
                    savedPositionRef.current = 0;
                    savedDurationRef.current = 0;
                    setSavedPosition(0);
                    setSavedDuration(0);
                    initialSeekDoneRef.current = true;
                    savedProgressLoadedRef.current = true;
                    console.log(`[PlayerScreen] loadProgress: new episode ${epKey} starts from the beginning`);
                    return;
                }
                const explicitStartVal = resolveExplicitStartTime(
                    explicitStartTimeRef.current,
                    explicitStartConsumedRef.current,
                    route.params?.startTime,
                    startTime
                );
                if (Number.isFinite(explicitStartVal) && explicitStartVal > 0) {
                    savedPositionRef.current = explicitStartVal;
                    setSavedPosition(explicitStartVal);
                    initialSeekDoneRef.current = false;
                    savedProgressLoadedRef.current = true;
                    return;
                }
                if (explicitStartVal === 0) {
                    savedPositionRef.current = 0;
                    setSavedPosition(0);
                    initialSeekDoneRef.current = true;
                    savedProgressLoadedRef.current = true;
                    return;
                }
                savedProgressLoadedRef.current = explicitStartConsumedRef.current || route.params?.startTime !== undefined;
                const matched = await ContinueWatching.getSavedProgress({
                    id: routeId,
                    season: currentSeason,
                    episode: currentEpisode,
                    url: safeUrl,
                    title: mediaTitle || title,
                });
                if (isCancelled) return;
                if (matched) {
                    const pos = Number(matched.position) || 0;
                    const dur = Number(matched.duration) || 0;
                    // Seek only if progress is > 10s and not completed (< dur - 15)
                    if (pos > 10 && (dur <= 0 || pos < dur - 15)) {
                        savedPositionRef.current = pos;
                        savedDurationRef.current = dur;
                        setSavedPosition(pos);
                        setSavedDuration(dur);
                        initialSeekDoneRef.current = false;
                        console.log(`[PlayerScreen] Loaded saved progress for ${routeId}: ${pos}s / ${dur}s`);

                        // Only seek IMMEDIATELY when native VLC has ALREADY reported a
                        // real media length (vlcNativeDurationRef > 0). Do NOT trust
                        // metadata-seeded vlcDurationRef before onVlcLoad, because calling
                        // vlc.seek() before libVLC loads is dropped with len=0 while
                        // initialSeekDoneRef=true blocks onVlcLoad/onVlcProgress from seeking!
                        // If the user already manually seeked while Continue Watching was loading,
                        // never override their manual position with a stale saved-progress seek.
                        if (manualSeekPerformedRef.current || pendingSeekTargetRef.current !== null || isSeekingRef.current) {
                            return;
                        }
                        if (vlcDurationRef.current > 0) {
                            if (vlcNativeDurationRef.current > 0 && isVlcSeekableRef.current !== false) {
                                initialSeekDoneRef.current = true;
                                pendingResumeTargetRef.current = pos;
                                resumeSeekAttemptsRef.current = 1;
                                lastResumeSeekMsRef.current = Date.now();
                                armSeekGuard(pos, 0);
                                const effectiveDur = vlcNativeDurationRef.current;
                                seekSeqRef.current += 1;
                                const ratio = computeVlcSeekRatio({
                                    targetSec: pos,
                                    nativeDuration: effectiveDur,
                                    effectiveDuration: effectiveDur,
                                    seq: seekSeqRef.current,
                                });
                                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                                    try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                                }
                                setCurrentTime(pos);
                                console.log(`[PlayerScreen] loadProgress: Immediate seek to saved progress ${pos}s (${Math.round(ratio * 100)}%)`);
                            } else {
                                // Metadata runtime seeded vlcDurationRef before VLC opened; keep timeline at
                                // saved spot and defer native seek until onVlcLoad reports actual duration.
                                pendingResumeTargetRef.current = pos;
                                setCurrentTime(pos);
                            }
                        } else {
                            // Keep timeline visually at saved spot while waiting for VLC load
                            pendingResumeTargetRef.current = pos;
                            setCurrentTime(pos);
                        }
                    } else {
                        const effectiveStartTime = resolveExplicitStartTime(
                            explicitStartTimeRef.current,
                            explicitStartConsumedRef.current,
                            route.params?.startTime,
                            startTime
                        );
                        if (!Number.isFinite(effectiveStartTime) || effectiveStartTime <= 0) {
                            savedPositionRef.current = 0;
                            savedDurationRef.current = 0;
                            setSavedPosition(0);
                            setSavedDuration(0);
                            initialSeekDoneRef.current = true;
                        }
                    }
                } else {
                    const effectiveStartTime = resolveExplicitStartTime(
                        explicitStartTimeRef.current,
                        explicitStartConsumedRef.current,
                        route.params?.startTime,
                        startTime
                    );
                    if (!Number.isFinite(effectiveStartTime) || effectiveStartTime <= 0) {
                        savedPositionRef.current = 0;
                        savedDurationRef.current = 0;
                        setSavedPosition(0);
                        setSavedDuration(0);
                        initialSeekDoneRef.current = true;
                    }
                }
            } catch (e) {
                console.error('[PlayerScreen] Failed to load saved watch progress:', e);
            } finally {
                if (!isCancelled) {
                    savedProgressLoadedRef.current = true;
                }
            }
        };
        void loadSavedProgress();
        return () => {
            isCancelled = true;
        };
        // NOTE: getEffectiveDuration must NOT be a dependency here. Its identity
        // changes on every `duration` / route.params update, which re-ran this
        // effect mid-playback, re-read Continue Watching progress and issued a
        // second seek — causing episodes to jump back to a stale position right
        // after starting (especially next-episode / resume flows).
    }, [routeId, currentSeason, currentEpisode, safeUrl, title, mediaTitle]);
```

2. **`onVlcPlaying`, `onVlcLoad`, `onVlcProgress`, `onVlcBuffer` (`src/screens/PlayerScreen.js:2982-3599`):**
```javascript
    const onVlcPlaying = useCallback(() => {
        // Do NOT mark the first frame here. VLC fires onPlaying when the playback
        // clock starts (audio), which can be 0.5–2s before the first video frame
        // is decoded. Marking it here dismissed the cinematic overlay early and
        // exposed a blank surface plus the mid-play spinner. First-frame marking
        // lives in onVlcProgress where the position genuinely advances.
        cancelErrorDebounce();
        cancelAutoRetry();
        const nowPlayingMs = Date.now();
        lastProgressRealTimeMsRef.current = nowPlayingMs;
        lastBufferEventMsRef.current = nowPlayingMs;
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, nowPlayingMs);
        clearBufferingUi();
        // If VLC dropped the initial onLoad seek (or waited for playback clock start),
        // issue/re-issue the resume seek right as playback starts, respecting network cache delay.
        const resumeRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (
            !manualSeekPerformedRef.current &&
            pendingSeekTimerRef.current === null &&
            pendingResumeTargetRef.current > 10 &&
            vlcNativeDurationRef.current > 0 &&
            isVlcSeekableRef.current !== false &&
            lastProgressTimeRef.current < pendingResumeTargetRef.current - 15 &&
            resumeSeekAttemptsRef.current < 5 &&
            (Date.now() - lastResumeSeekMsRef.current) >= resumeRetryCooldownMs
        ) {
            const targetPos = pendingResumeTargetRef.current;
            seekSeqRef.current += 1;
            const ratio = computeVlcSeekRatio({
                targetSec: targetPos,
                nativeDuration: vlcNativeDurationRef.current,
                effectiveDuration: vlcNativeDurationRef.current,
                seq: seekSeqRef.current,
            });
            resumeSeekAttemptsRef.current += 1;
            lastResumeSeekMsRef.current = Date.now();
            initialSeekDoneRef.current = true;
            armSeekGuard(targetPos, lastProgressTimeRef.current || 0);
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
            }
            setCurrentTime(targetPos);
        }
        // Safety net: some VLC builds report "playing" but never emit progress.
        // Keep a fallback so the cinematic overlay can never get stuck on screen.
        if (!overlayDismissedRef.current && !overlayFallbackTimerRef.current) {
            const playingFallbackMs = isLocalFileRef.current ? 1500 : (Platform.isTV ? 12000 : 9000);
            overlayFallbackTimerRef.current = setTimeout(() => {
                overlayFallbackTimerRef.current = null;
                dismissInitialOverlay();
            }, playingFallbackMs);
        }
        if (hasLandedAtResumeTarget()) {
            dismissInitialOverlay();
        }
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, hasLandedAtResumeTarget, dismissInitialOverlay]);

    const onVlcLoad = useCallback((meta) => {
        // FIX[7]: a fast errorâ†’load sequence (e.g. VLC re-probing) must cancel
        // any pending error debounce so the error card never flashes briefly.
        cancelErrorDebounce();
        cancelAutoRetry();
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
        if (typeof meta?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = meta.isSeekable;
        }
        const durMs = meta?.duration || 0;
        const dur = durMs / 1000; // VLC always reports duration in milliseconds
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
            setDuration(dur);
        } else if (metaDur > 0 && durationRef.current <= 0) {
            setDuration(metaDur);
        }
        const h = meta?.videoHeight || meta?.videoSize?.height || 0;
        const w = meta?.videoWidth || meta?.videoSize?.width || 0;
        if (h > 0 || w > 0) {
            setActiveVideoSize({ width: w, height: h });
            const stdH = standardHeight({ width: w, height: h });
            const finalHeight = stdH > 0 ? stdH : h;
            setActiveVideoHeight(finalHeight);
            console.log(`[PlayerScreen] onVlcLoad: Resolution ${w}x${h} classified as standard ${finalHeight}p`);
        }
        // Only keep initial loading visible if the overlay hasn't already been
        // dismissed. Without this guard, a late onLoad (fired after the first
        // progress tick) would re-enable the spinner while audio is already playing.
        if (!overlayDismissedRef.current) {
            setIsBuffering(true);
            // Start a wall-clock fallback from the moment metadata loads.
            // This is only a last-resort guard against a permanently stuck
            // overlay (e.g. a VLC build that never fires onBuffering or a
            // usable onProgress). Dismissing just 2s after metadata used to
            // reveal a blank player while VLC was still buffering/seeking to
            // the resume point — the overlay must stay until frames actually
            // render, which is handled by the gated dismiss paths above.
            if (!overlayFallbackTimerRef.current) {
                // TV hardware decoders and slower networks need more time;
                // local files open near-instantly so they use a short safety fallback.
                const loadFallbackMs = isLocalFileRef.current
                    ? 1500
                    : (Platform.isTV ? 12000 : 9000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, loadFallbackMs);
            }
        }
        const fitRestore = contentFitRestorePosRef.current;
        if (fitRestore && fitRestore.pos > 2 && Date.now() <= fitRestore.expiresAt) {
            contentFitRestorePosRef.current = { pos: 0, expiresAt: 0 };
            if (explicitStartTimeRef.current === null || explicitStartTimeRef.current === undefined) {
                explicitStartTimeRef.current = fitRestore.pos;
                explicitStartConsumedRef.current = false;
                savedPositionRef.current = fitRestore.pos;
                initialSeekDoneRef.current = false;
            }
        }
        const effectiveStartTime = resolveExplicitStartTime(
            explicitStartTimeRef.current,
            explicitStartConsumedRef.current,
            route.params?.startTime,
            startTime
        );
        const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
            ? effectiveStartTime
            : (savedPositionRef.current || 0);

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0) {
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcLoad: Seeked to saved progress ${targetPos}s`);
                } else {
                    // Defer actual native seek until libVLC reports a non-zero length
                    armSeekGuard(targetPos, 0);
                    resumeSeekAttemptsRef.current = 0;
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
            }
        }
        syncLoadedTracks(meta);
    }, [startTime, effectiveVlcUrl, safeUrl, cancelErrorDebounce, cancelAutoRetry, dismissInitialOverlay, settings, resolveMetaDurationSeconds, syncLoadedTracks]);


    const onVlcProgress = useCallback((data) => {
        // Stream is delivering data — cancel any pending error debounce.
        cancelErrorDebounce();
        cancelAutoRetry();
        progressTicksRef.current += 1;

        // If playback is clearly running mid-video again (user seeked back
        // after the episode ended), abort any pending auto-next countdown.
        const liveDurSec = ((data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000)) / 1000;
        if (pendingSeekTimerRef.current === null && autoNextCancelRef.current && isSeekAwayFromEnd((data?.currentTime || 0) / 1000, liveDurSec)) {
            autoNextCancelRef.current();
        }

        const rawCtMs = Number(data?.currentTime);
        const ctMs = Number.isFinite(rawCtMs) && rawCtMs > 0 ? rawCtMs : 0;
        const durMs = (data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000);
        // VLC native layer always emits currentTime and duration in milliseconds.
        const ct = ctMs / 1000;
        const dur = durMs / 1000;
        // Guard against bogus ct <= 0 reset ticks from libVLC mid-playback or during a seek rebuffer.
        const priorLivePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (
            ct <= 0 &&
            hasReceivedProgressRef.current &&
            priorLivePos > 2 &&
            (!isSeekingRef.current || (seekTargetRef.current || 0) > 2)
        ) {
            if (dur > 0) {
                vlcNativeDurationRef.current = dur;
                vlcDurationRef.current = dur;
                setDuration(dur);
            }
            return;
        }
        const prevProgressPos = lastProgressPositionRef.current;
        const prevProgressTime = lastProgressTimeRef.current;

        const progressStepSec = ct - prevProgressPos;
        const lastAdvanceMs = lastProgressRealTimeMsRef.current;
        if (Math.abs(ct - prevProgressPos) > 0.05) {
            lastProgressPositionRef.current = ct;
            lastProgressRealTimeMsRef.current = Date.now();
            stallBufferHighWaterRef.current = 0;
            if (
                (isStallBufferingRef.current ||
                    (overlayDismissedRef.current &&
                        ct > prevProgressPos + 0.05 &&
                        (isBufferingRef.current || bufferingTimerRef.current))) &&
                !isSeekingRef.current &&
                pendingSeekTimerRef.current === null
            ) {
                clearBufferingUi();
            }
        }

        // SEEK FIX (sticky spinner): liveness-driven dismissal that runs BEFORE the
        // pending-seek / isSeeking early returns below. Previously those branches
        // returned early, so after a forward/rewind the spinner stayed on screen
        // for seconds while audio + video were clearly playing. Two consecutive
        // ticks advancing by a normal playback step (not a seek jump) prove
        // genuine playback -> hide spinner immediately without gating on
        // buffer-rate recency (native VLC can emit bufferRate < 100 every few
        // hundred ms on progressive/torrent streams during smooth playback).
        if (progressStepSec > 0.05 && progressStepSec < 2.5) {
            liveProgressStreakRef.current += 1;
            if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100) {
                lastBufferRateRef.current = 100;
            }
        } else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {
            // Seek landing / time jump, or position frozen for real -> not live.
            liveProgressStreakRef.current = 0;
        }
        if (
            overlayDismissedRef.current &&
            liveProgressStreakRef.current >= 2 &&
            (isBufferingRef.current || isStallBufferingRef.current || bufferingTimerRef.current)
        ) {
            clearBufferingUi();
        }

        // Immediate liveness mark: As soon as VLC emits progress (ct > 0 or ticks >= 2),
        // mark hasReceivedProgressRef = true immediately so error handlers know playback is active!
        if (ct > 0 || progressTicksRef.current >= 2) {
            hasReceivedProgressRef.current = true;
            isFirstFrameRenderedRef.current = true;
            isStreamSwitchPendingRef.current = false;
            playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
            if (ct > 2 || progressTicksRef.current >= 4) {
                autoRefreshCountRef.current = 0;
            }
            if (progressTicksRef.current >= 4 && prevStreamSnapshotRef.current) {
                prevStreamSnapshotRef.current = null;
                setCanRevertPreviousStream((prev) => (prev ? false : prev));
            }
        }
        if (typeof data?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = data.isSeekable;
        }
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
        }

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current) {
            const effectiveStartTime = resolveExplicitStartTime(
                explicitStartTimeRef.current,
                explicitStartConsumedRef.current,
                route.params?.startTime,
                startTime
            );
            const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || 0);
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcProgress: Seeked to saved progress ${targetPos}s`);
                } else {
                    armSeekGuard(targetPos, 0);
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            }
        }

        // Verify resume landing: if libVLC silently dropped an early seek and started
        // playing near 0:00, re-issue the seek now that native duration and decoder are active.
        const resumeProgressRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (!manualSeekPerformedRef.current && pendingSeekTimerRef.current === null && pendingResumeTargetRef.current > 10 && ct > 0) {
            const resumeTarget = pendingResumeTargetRef.current;
            if (ct >= resumeTarget - 15) {
                pendingResumeTargetRef.current = 0;
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            } else if (
                dur > 0 &&
                isVlcSeekableRef.current !== false &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - lastResumeSeekMsRef.current) >= resumeProgressRetryCooldownMs
            ) {
                seekSeqRef.current += 1;
                const retryRatio = computeVlcSeekRatio({
                    targetSec: resumeTarget,
                    nativeDuration: dur,
                    effectiveDuration: dur,
                    seq: seekSeqRef.current,
                });
                resumeSeekAttemptsRef.current += 1;
                lastResumeSeekMsRef.current = Date.now();
                armSeekGuard(resumeTarget, ct);
                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                    try { vlcPlayerRef.current.seek(retryRatio); } catch (_) {}
                }
                setCurrentTime(resumeTarget);
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        } else if (pendingResumeTargetRef.current > 0 && pendingResumeTargetRef.current <= 10 && initialSeekDoneRef.current && ct > 0) {
            pendingResumeTargetRef.current = 0;
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }
        if (initialSeekDoneRef.current && pendingResumeTargetRef.current <= 0 && explicitStartTimeRef.current !== null && ct > 0) {
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }

        if (pendingSeekTimerRef.current !== null) {
            // Seek debounce in progress — VLC hasn't received the seek command yet.
            // Discard progress ticks so UI stays locked at optimistic target.
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isDraggingTimelineRef.current) {
            // User is actively scrubbing the timeline: keep VLC's live progress ref
            // updated for accurate pre-seek startPos without overwriting drag preview.
            lastProgressTimeRef.current = ct;
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isSeekingRef.current) {
            // VLC is catching up to seekTargetRef — release promptly once it
            // lands on target or its preceding GOP keyframe so progress doesn't
            // freeze and snap back later, and buffering can dismiss when frames play.
            const elapsedSinceSeekMs = lastSeekIssuedMsRef.current > 0 ? (Date.now() - lastSeekIssuedMsRef.current) : 0;
            const arrival = evaluateSeekArrival({
                currentTime: ct,
                targetTime: seekTargetRef.current,
                startTime: seekStartPosRef.current || 0,
                elapsedSinceSeekMs,
                playbackRate: SPEED_OPTIONS[speedIndexRef.current] || 1,
            });

            if (arrival.arrived) {
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                lastProgressRealTimeMsRef.current = Date.now();
                clearBufferingUi();
                if (!isDraggingTimelineRef.current) {
                    setCurrentTime(ct);
                    lastProgressUpdateMsRef.current = Date.now();
                }
            } else {
                // Stale pre-seek position — discard to keep UI at optimistic value
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        }

        if (!overlayDismissedRef.current) {
            // VLC is delivering playback data — dismiss the initial loading overlay
            // immediately so video frames reveal without delaying while audio plays.
            if (progressTicksRef.current === 1 && !overlayFallbackTimerRef.current) {
                // FIX[9]: Local files don't suffer network/torrent startup stalls,
                // so cap the initial overlay fallback at 1200ms instead of 5s/8s.
                const progressFallbackMs = isLocalFileRef.current
                    ? 1200
                    : (Platform.isTV ? 8000 : 5000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, progressFallbackMs);
            }
            const isAwaitingResumeLanding = pendingResumeTargetRef.current > 10 &&
                ct < pendingResumeTargetRef.current - 15 &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - overlayShownAtRef.current) < 8000;
            if (
                !isAwaitingResumeLanding &&
                (
                    (ct > 0 && !isSeekingRef.current && hasLandedAtResumeTarget()) ||
                    (progressTicksRef.current >= 8 && ct > 0)
                )
            ) {
                dismissInitialOverlay();
            }
        } else {
            // Playback step forward in either direction (including after a rewind or
            // keyframe seek) proves audio & video frames are actively decoding, so clear
            // any sticky buffering spinner and cancel pending buffering timers.
            const isForwardStepAfterSeek = ct > prevProgressPos + 0.05 && (ct - prevProgressPos) < 3.0;
            if (ct > prevProgressTime + 0.05 || isForwardStepAfterSeek || (ct > prevProgressPos + 0.05 && data?.isPlaying !== false)) {
                clearBufferingUi();
            }
        }

        // Always keep the position ref in sync (used for seeking, saving, etc.)
        // This must happen every tick regardless of the throttle below.
        lastProgressTimeRef.current = ct;
        seekPositionRef.current = ct;
        if (prematureEndCountRef.current > 0 && progressTicksRef.current >= 15 && ct > lastPrematureEndCtRef.current + 15) {
            prematureEndCountRef.current = 0;
        }
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
        }

        // FIX[8]: if a previous error card was shown but the stream self-recovered
        // (e.g. HLS reconnected), automatically clear the error so playback
        // continues without requiring a manual Retry tap.
        if (errorMsgRef.current) {
            errorMsgRef.current = '';
            setErrorMsg('');
        }

        // Throttle React state updates: 500ms on TV, 250ms on Mobile when controls are visible.
        // VLC emits progress events 4-8x per second. Throttling prevents massive
        // JS thread re-render storms while keeping scrubber animation smooth.
        //
        // DRAG FIX: if the user is actively dragging the timeline, do NOT overwrite
        // currentTime with VLC's reported position — this causes the scrubber dot to
        // snap back to the real playback position mid-drag.
        const nowMs = Date.now();
        if (!isDraggingTimelineRef.current) {
            const isControlsOpen = isControlsVisibleRef.current;
            const baseThrottle = Platform.isTV ? TV_PROGRESS_THROTTLE_MS : MOBILE_PROGRESS_THROTTLE_MS;
            // Adaptive throttling:
            // When controls are visible, keep fast 250ms updates for buttery-smooth timeline scrubbing.
            // When controls are hidden (the vast majority of playback time), relax updates to 1000ms.
            // This slashes React tree re-renders by 75% (from 14,400 to ~3,600 renders/hour),
            // dramatically lowering CPU usage, preventing phone heating, and saving battery.
            const throttleMs = isControlsOpen ? baseThrottle : 1000;
            const shouldUpdate = nowMs - lastProgressUpdateMsRef.current >= throttleMs;
            if (shouldUpdate) {
                lastProgressUpdateMsRef.current = nowMs;
                setCurrentTime(ct);
                if (dur > 0) {
                    setDuration(dur);
                } else if (metaDur > 0 && durationRef.current <= 0) {
                    setDuration(metaDur);
                }
            }
        }

        // Trigger background next-episode prefetch from progress without adding
        // `currentTime` to a React useEffect dependency array.
        maybePrefetchNextEpisodeRef.current?.(ct);

        // Persist continue-watching position. Use setTimeout(0) to yield the JS
        // event loop so AsyncStorage I/O never blocks the progress callback, which
        // is critical on TV where memory pressure can make storage writes slow.
        if (routeId && !isResolvingNextEpRef.current && ct > 5 && (dur <= 0 || ct < dur - 8) && nowMs - lastSavedRef.current > 15000) {
            lastSavedRef.current = nowMs;
            setTimeout(() => {
                saveCurrentProgressRef.current?.(ct, dur, true);
            }, 0);
        }
    }, [routeId, safeUrl, effectiveVlcUrl, title, mediaTitle, poster, finalBackground, currentSeason, currentEpisode, isSeries, startTime, cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget, resolveMetaDurationSeconds]);

    const onVlcBuffer = useCallback((data) => {
        // VLC sends { bufferRate: float(0-100) } — NOT an isBuffering bool.
        const prevBufferRate = lastBufferRateRef.current;
        const bufferRate = data?.bufferRate !== undefined ? Number(data.bufferRate) : 0;
        const normalizedBufferRate = Number.isFinite(bufferRate)
            ? clamp(bufferRate, 0, 100)
            : prevBufferRate;
        const buffering = normalizedBufferRate < 100;
        lastBufferRateRef.current = normalizedBufferRate;

        // Only cancel error watchdog / auto-retry when buffer is actually full;
        // cancelling while bufferRate < 100 on initial load kills retries on dead streams.
        if (!buffering) {
            cancelErrorDebounce();
            cancelAutoRetry();
        }

        const nowBufMs = Date.now();
        if (normalizedBufferRate >= 100) {
            stallBufferHighWaterRef.current = 100;
            lastBufferEventMsRef.current = nowBufMs;
        } else if (normalizedBufferRate >= stallBufferHighWaterRef.current + 3) {
            stallBufferHighWaterRef.current = normalizedBufferRate;
            lastBufferEventMsRef.current = nowBufMs;
        }

        const roundedBufferRate = Math.round(normalizedBufferRate);
        const shouldCommitLoadProgress =
            roundedBufferRate !== lastCommittedLoadProgressRef.current &&
            (!overlayDismissedRef.current || isControlsVisibleRef.current) &&
            (roundedBufferRate === 0 || roundedBufferRate === 100 || (nowBufMs - lastLoadProgressEmitMsRef.current) >= 150);
        if (shouldCommitLoadProgress) {
            lastCommittedLoadProgressRef.current = roundedBufferRate;
            lastLoadProgressEmitMsRef.current = nowBufMs;
            setLoadProgress(roundedBufferRate);
        }

        if (!buffering && pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }

        // Once the overlay is dismissed, only show mid-play spinner if progress has
        // genuinely stalled (not while audio & video are advancing cleanly post-seek,
        // and not when bufferRate briefly flutters between 90-100 during playback).
        if (overlayDismissedRef.current) {
            if (!resumeStallWatchdogRef.current) {
                if (buffering) {
                    // FIX[9]: On local files, skip the first transient buffering event
                    // after mount/open (e.g. initial resume seek settle) and use a short
                    // debounce (180ms) on later events so genuine slow-storage stalls still
                    // surface without paying the full network BUFFERING_DEBOUNCE_MS.
                    if (isLocalFileRef.current && !localInitialBufferSkippedRef.current) {
                        localInitialBufferSkippedRef.current = true;
                        return;
                    }
                    // Ignore minor high-water dips (90-99%) while playback progress is advancing
                    // so isBuffering never toggles rapidly on normal cache jitter.
                    if (
                        normalizedBufferRate >= MINOR_BUFFER_DIP_THRESHOLD &&
                        (nowBufMs - lastProgressRealTimeMsRef.current) < 2500
                    ) {
                        return;
                    }
                    if (!bufferingTimerRef.current && pendingSeekTimerRef.current === null && !isSeekingRef.current) {
                        const sinceLastSeekMs = lastSeekIssuedMsRef.current > 0
                            ? Math.max(0, nowBufMs - lastSeekIssuedMsRef.current)
                            : Infinity;
                        if (sinceLastSeekMs < SEEK_BUFFER_GRACE_MS) {
                            return;
                        }
                        const bufferingDebounceMs = isLocalFileRef.current ? 180 : BUFFERING_DEBOUNCE_MS;
                        bufferingTimerRef.current = setTimeout(() => {
                            bufferingTimerRef.current = null;
                            if (shouldShowMidPlayBuffering({
                                overlayDismissed: overlayDismissedRef.current,
                                isBufferingSignal: lastBufferRateRef.current < 100,
                                lastBufferRate: lastBufferRateRef.current,
                                hasResumeWatchdog: Boolean(resumeStallWatchdogRef.current),
                                isSeeking: isSeekingRef.current,
                                pendingSeekActive: pendingSeekTimerRef.current !== null,
                                nowMs: Date.now(),
                                lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
                                isPlaying: isPlayingRef.current,
                                overlayDismissedAtMs: overlayDismissedAtRef.current,
                                postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS,
                            })) {
                                setIsBuffering(true);
                            }
                        }, bufferingDebounceMs);
                    }
                } else if (
                    isBufferingRef.current ||
                    isStallBufferingRef.current ||
                    bufferingTimerRef.current ||
                    pausedSeekBufferTimeoutRef.current
                ) {
                    clearBufferingUi();
                }
            } else if (!buffering && !isStallBufferingRef.current) {
                // SEEK FIX: buffer refilled while a resume watchdog is armed.
                // Drop the buffer-driven spinner now (the watchdog stays armed)
                // instead of leaving it on screen while playback is already
                // running. Stall-driven spinners are cleared by progress liveness.
                if (bufferingTimerRef.current) {
                    clearTimeout(bufferingTimerRef.current);
                    bufferingTimerRef.current = null;
                }
                setIsBuffering(false);
            }
            return;
        }

        // Buffer full (rate >= 100): VLC's decoder is ready or starting output.
        // Synchronize dismissal strictly with first rendered frame & resume target landing
        if (!buffering) {
            if (isFirstFrameRenderedRef.current && hasLandedAtResumeTarget()) {
                dismissInitialOverlay();
            }
            return;
        }

        // Still in initial load phase with buffer not full — keep spinner.
        setIsBuffering(true);
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget]);
```

3. **`handleResumeStall`, `startResumeStallWatchdog`, and `stallInterval` `useEffect` (`src/screens/PlayerScreen.js:4257-4471`):**
```javascript
    const handleResumeStall = useCallback((forceFullRemount = false) => {
        console.log(`[PlayerScreen] Resume stall detected (forceRemount=${forceFullRemount}), recovering playback...`);
        setIsBuffering(true);

        const isGatewayStream = isLocalGatewayStreamUrl(safeUrl);
        if (isGatewayStream) {
            resumeGatewaySession(safeUrl).catch(() => {});
        }

        const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;
        const stallDecision = evaluateStallRecoveryAction({
            forceFullRemount,
            isLocalFile: isLocalFileRef.current,
            isTV: Platform.isTV,
            nowMs: Date.now(),
            lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
            lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
            lastBufferEventMs: lastBufferEventMsRef.current || 0,
            lastBufferRate: lastBufferRateRef.current,
        });

        if (stallDecision.action === 'wait') {
            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = setTimeout(() => {
                resumeStallWatchdogRef.current = null;
                if (!isMountedRef.current || !isPlayingRef.current) return;
                const checkNowMs = Date.now();
                const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
                const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
                    checkSinceProgressMs < 2500;
                if (hasAdvanced || checkSinceProgressMs < 2500) {
                    clearBufferingUi();
                    return;
                }
                const nextDecision = evaluateStallRecoveryAction({
                    forceFullRemount: false,
                    isLocalFile: isLocalFileRef.current,
                    isTV: Platform.isTV,
                    nowMs: checkNowMs,
                    lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                    lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
                    lastBufferEventMs: lastBufferEventMsRef.current || 0,
                    lastBufferRate: lastBufferRateRef.current,
                });
                if (nextDecision.action === 'wait') {
                    // Buffer is making monotonic refill progress below ceiling — stay alive without remounting.
                    handleResumeStall(false);
                    return;
                }
                handleResumeStall(true);
            }, stallDecision.waitMs);
            return;
        }

        // Socket is genuinely dead (or hit the hard wall-clock stall ceiling):
        // perform at most one controlled remount at the exact preserved timestamp per 60s
        // of stable playback, then try a forced URL refresh before surfacing an error.
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        const remountResumePos = Math.max(
            0,
            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
        );
        const streamIdentity = effectiveVlcUrl || safeUrl;
        const recovery = decideVlcPlaybackRecovery(playbackRetryRef.current, streamIdentity, Date.now());
        if (recovery.action !== 'retry') {
            const isGatewayTarget = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
            const hasRefreshSource = Boolean(
                route.params?.targetProvider ||
                route.params?.targetAddonId ||
                (addons && addons.length > 0) ||
                getInbuiltAddons().length > 0
            );
            if (!isLocalFileRef.current && !isGatewayTarget && hasRefreshSource && autoRefreshCountRef.current < MAX_AUTO_REFRESHES) {
                autoRefreshCountRef.current += 1;
                if (remountResumePos > 2) {
                    savedPositionRef.current = remountResumePos;
                    explicitStartTimeRef.current = remountResumePos;
                    explicitStartConsumedRef.current = false;
                    seekPositionRef.current = remountResumePos;
                }
                console.log('[PlayerScreen] Dead-stream remount budget exhausted; forcing stream URL refresh');
                refreshCurrentStream(true).then((refreshed) => {
                    if (!refreshed && isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                }).catch(() => {
                    if (isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                });
                return;
            }
            console.warn('[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error');
            startErrorDebounce(500);
            return;
        }
        playbackRetryRef.current = recovery.state;

        savedPositionRef.current = remountResumePos;
        if (remountResumePos > 2) {
            explicitStartTimeRef.current = remountResumePos;
            explicitStartConsumedRef.current = false;
            pendingResumeTargetRef.current = remountResumePos;
            seekPositionRef.current = remountResumePos;
            seekTargetRef.current = remountResumePos;
        } else if (explicitStartConsumedRef.current || explicitStartTimeRef.current === null) {
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
        }
        initialSeekDoneRef.current = remountResumePos <= 2;
        hasReceivedProgressRef.current = false;
        progressTicksRef.current = 0;
        vlcNativeDurationRef.current = 0;
        isFirstFrameRenderedRef.current = false;
        isSeekingRef.current = false;
        liveProgressStreakRef.current = 0;
        lastBufferRateRef.current = 100;
        stallBufferHighWaterRef.current = 0;
        lastSeekIssuedMsRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce, refreshCurrentStream, route.params, addons]);
    handleResumeStallRef.current = handleResumeStall;

    const startResumeStallWatchdog = useCallback(() => {
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
        }
        resumeWatchdogStartTimeRef.current = Date.now();
        const recordedProgressTime = lastProgressTimeRef.current;

        resumeStallWatchdogRef.current = setTimeout(() => {
            resumeStallWatchdogRef.current = null;
            if (!isMountedRef.current || !isPlayingRef.current) return;
            // If currentTime has not advanced since resuming, hand off to stall handler
            // (which will wait patiently if VLC is actively refilling its buffer).
            if (lastProgressTimeRef.current <= recordedProgressTime + 0.05) {
                handleResumeStall(false);
            }
        }, 6000);
    }, [handleResumeStall]);

    // Active playback stall watchdog: monitors playback liveness during active playback.
    // Surfaces the buffering spinner after 2.5s of freeze, but treats the stream as alive
    // while bufferRate events are advancing — only triggers recovery when BOTH playback
    // progress and buffer refill are completely frozen for 16s (mobile) / 20s (TV).
    useEffect(() => {
        if (!isPlaying || isExiting) return;

        const startedAtMs = Date.now();
        lastProgressRealTimeMsRef.current = startedAtMs;
        lastBufferEventMsRef.current = startedAtMs;

        const stallInterval = setInterval(() => {
            const nowMs = Date.now();
            const stallGuardArgs = {
                isMounted: isMountedRef.current,
                overlayDismissed: overlayDismissedRef.current,
                isSeeking: isSeekingRef.current,
                pendingSeekActive: pendingSeekTimerRef.current !== null,
                isDraggingTimeline: isDraggingTimelineRef.current,
                isResolvingNextEp: isResolvingNextEpRef.current,
                trimActive: trimActiveRef.current,
                isPlaying,
                nowMs,
            };
            // Hard suppression (seeking, dragging, not playing...) - ignore entirely.
            if (shouldSuppressStallRecovery({ ...stallGuardArgs, lastSeekIssuedMs: 0 })) {
                lastProgressRealTimeMsRef.current = nowMs;
                lastBufferEventMsRef.current = nowMs;
                return;
            }
            const inPostSeekCooldown = shouldSuppressStallRecovery({
                ...stallGuardArgs,
                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
            });

            const stalledDurationMs = nowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
            const bufferFrozenMs = nowMs - Math.max(
                lastBufferEventMsRef.current || 0,
                lastProgressRealTimeMsRef.current,
                lastSeekIssuedMsRef.current || 0
            );
            const recoveryThresholdMs = isLocalFileRef.current ? 6000 : (Platform.isTV ? 20000 : 16000);

            if (stalledDurationMs >= 2500 && (lastBufferRateRef.current < 100 || stalledDurationMs >= 4500)) {
                if (!isStallBufferingRef.current) {
                    isStallBufferingRef.current = true;
                    setIsBuffering(true);
                }

                if (
                    !inPostSeekCooldown &&
                    !resumeStallWatchdogRef.current &&
                    stalledDurationMs >= recoveryThresholdMs &&
                    bufferFrozenMs >= recoveryThresholdMs
                ) {
                    resumeWatchdogStartTimeRef.current = nowMs;
                    handleResumeStall(false);
                }
            }
        }, 1000);

        return () => {
            clearInterval(stallInterval);
        };
    }, [isPlaying, isExiting, handleResumeStall]);
```

4. **`handlePlayFromBeginning` (`src/screens/PlayerScreen.js:5943-5958`):**
```javascript
    const handlePlayFromBeginning = useCallback(() => {
        pendingResumeTargetRef.current = 0;
        resumeSeekAttemptsRef.current = 0;
        explicitStartTimeRef.current = 0;
        explicitStartConsumedRef.current = false;
        savedPositionRef.current = 0;
        setSavedPosition(0);
        armSeekGuard(0, seekPositionRef.current || lastProgressTimeRef.current || 0);
        lastProgressTimeRef.current = 0;
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try { vlcPlayerRef.current.seek(1e-8); } catch (_) {}
        }
        setCurrentTime(0);
        navigation.setParams({ startTime: 0 });
        showQuickToast('Playing from beginning', 'play-back');
    }, [armSeekGuard, showQuickToast, navigation]);
```

---

### 2.2 Seek & Mid-Play Buffering Helpers & Constants in `src/screens/player/playerHelpers.js`

#### Constants, `TV_VLC_OPTIONS`, `MOBILE_VLC_OPTIONS`, `buildVlcInitOptions` (`src/screens/player/playerHelpers.js:9-164`)
```javascript
const CONTROL_HIDE_MS = 3500;
const SEEK_STEP_S = 10;
const DOUBLE_TAP_DELAY_MS = 300;
const DOUBLE_TAP_WINDOW_MS = 1000;
const INDICATOR_HIDE_MS = 1100;
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
// Progress event throttling: on TV the JS thread is slower so we throttle React state
// updates from VLC to 500ms; on Mobile we throttle to 250ms (4x/sec) instead of every raw tick,
// which prevents flooding the JS thread and starving VLC bridge event handling.
const TV_PROGRESS_THROTTLE_MS = 500;
const MOBILE_PROGRESS_THROTTLE_MS = 250;
const BUFFERING_DEBOUNCE_MS = 1500;
const SEEK_COALESCE_DEBOUNCE_MS = 180;
const SEEK_BUFFER_GRACE_MS = 450;
const SEEK_SETTLE_TIMEOUT_MS = 5000;
const POST_SEEK_STALL_COOLDOWN_MS = 12000;
const PROGRESS_LIVENESS_WINDOW_MS = 1400;
const MINOR_BUFFER_DIP_THRESHOLD = 90;
const PLAYBACK_RETRY_RESET_MS = 60000;
// Minimum gap between setLastInteraction calls on TV (prevents cascade re-renders from
// rapid D-pad key repeats triggering the CONTROL_HIDE_MS effect chain repeatedly).
const TV_INTERACTION_DEBOUNCE_MS = 300;
const QUALITY_OPTIONS = ['Auto', '4K', '1080p', '720p', '480p'];
const CONTENT_FIT_MODES = ['contain', 'cover', 'fill', 'cinema'];
const CONTENT_FIT_LABELS = { contain: 'Fit', cover: 'Fill', fill: 'Stretch', cinema: '2.35:1' };
const EXTERNAL_PLAYER_PACKAGES = [
    'org.videolan.vlc',
    'com.mxtech.videoplayer.pro',
    'com.mxtech.videoplayer.ad',
];

// How long to wait before surfacing an error to the user.
// Initial load gets 10 s (gateway / torrent metadata time).
// Mid-play errors (stream was already running) get 20 s to self-recover.
const ERROR_DEBOUNCE_INITIAL_MS = 10000;
const ERROR_DEBOUNCE_MIDPLAY_MS = 20000;

// The cinematic intro (title/logo wipe over the backdrop) is the first thing
// the user sees when opening a video. Guarantee it a minimum showcase window (1400ms)
// before the overlay fades out to reveal playback, while also gating dismissal on
// first decoded frames and resume target arrival.
const MIN_OVERLAY_DISPLAY_MS = 1400;

// After the cinematic overlay fades out, VLC often still reports bufferRate < 100
// for another 1–3s while the video decoder warms up. Suppress the mid-play spinner
// during this window so users never see "title loading → round spinner → video".
const MIDPLAY_SPINNER_GRACE_MS = 2500;

// Default UA used when a stream does not carry its own User-Agent header.
const DEFAULT_VLC_USER_AGENT =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

// TV: skip the NDK mediacodec path - it is often blocklisted on Android TV
// devices and causes VLC to stall silently in decoder init, never firing
// onProgress. Use the JNI path + avcodec SW fallback which is universally
// available on TV SoCs. Remote streams use 5000ms network caching so minor CDN
// jitter never empties the read-ahead buffer while keeping start & seek recovery
// responsive. Aggressive frame-skipping / clock-jitter flags are omitted so
// variable-bitrate streams and seeks never drop keyframes.
const TV_VLC_OPTIONS = [
    '--codec=mediacodec_jni,avcodec,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
// Remote streams use 5000ms network caching; loopback proxy streams use lighter caching
// (2500-3500ms) since LocalStreamProxyModule already maintains a native read-ahead queue,
// and local gateway streams tune caching to 3000-3500ms for responsive HTTP Range seeks.
const MOBILE_VLC_OPTIONS = [
    '--codec=mediacodec_jni,mediacodec_ndk,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// react-native-vlc-media-player has no `headers` passthrough, so per-stream HTTP
// headers must be injected as libVLC init options. Scraper providers commonly
// gate their CDNs on Referer/User-Agent and return 403 without them.
const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
    const h = headers && typeof headers === 'object' ? headers : {};
    const pick = (...names) => {
        for (const name of names) {
            const key = Object.keys(h).find(k => k.toLowerCase() === name);
            if (key && h[key]) return String(h[key]);
        }
        return '';
    };

    const isLocalProxy = Boolean(
        extra && typeof extra === 'object' && extra.isLocalProxy
    );
    const isLocalhost = Boolean(
        extra && typeof extra === 'object' ? (extra.isLocalhost || isLocalProxy) : extra
    );
    const referer = pick('referer', 'referrer');
    const userAgent = pick('user-agent', 'useragent') || DEFAULT_VLC_USER_AGENT;
    const cookie = pick('cookie');

    const base = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
    const loopbackNetworkCaching = isLocalProxy
        ? (Platform.isTV ? '3500' : '2500')
        : (Platform.isTV ? '3500' : '3000');
    const loopbackFileCaching = isLocalProxy
        ? (Platform.isTV ? '2000' : '1500')
        : (Platform.isTV ? '2000' : '1500');
    const loopbackPrefetchBuffer = isLocalProxy ? '8192' : '16384';
    const loopbackPrefetchRead = isLocalProxy ? '524288' : '1048576';

    const options = isLocalhost
        ? base.map((opt) => {
            if (opt.startsWith('--network-caching=')) {
                return `--network-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--live-caching=')) {
                return `--live-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--file-caching=')) {
                return `--file-caching=${loopbackFileCaching}`;
            }
            if (opt.startsWith('--prefetch-buffer-size=')) {
                return `--prefetch-buffer-size=${loopbackPrefetchBuffer}`;
            }
            if (opt.startsWith('--prefetch-read-size=')) {
                return `--prefetch-read-size=${loopbackPrefetchRead}`;
            }
            return opt;
        })
        : base;

    if (isNetwork) {
        options.push('--http-reconnect');
        options.push('--adaptive-logic=nearoptimal');
        // Native LocalStreamProxyModule injects upstream headers directly; avoid
        // sending external Referer/Cookie/User-Agent flags to loopback.
        if (!isLocalProxy) {
            if (referer) {
                options.push('--http-referrer=' + referer);
            }
            options.push('--http-user-agent=' + userAgent);
            if (cookie) {
                options.push('--http-cookies=' + cookie);
                options.push('--http-forward-cookies');
            }
        }
    }

    return options;
};
```

#### `evaluateSeekArrival`, `shouldShowMidPlayBuffering`, `shouldSuppressStallRecovery`, `computeVlcSeekRatio` (`src/screens/player/playerHelpers.js:817-954, 1002-1074`)
```javascript
const evaluateSeekArrival = ({
    currentTime,
    targetTime,
    startTime = 0,
    elapsedSinceSeekMs = 0,
    playbackRate = 1,
}) => {
    const ct = Number(currentTime);
    const target = Number(targetTime);
    const start = Number(startTime) || 0;
    if (!Number.isFinite(ct) || !Number.isFinite(target)) {
        return { arrived: false, reason: 'invalid-time' };
    }

    const diff = Math.abs(ct - target);
    if (diff <= 1.5) {
        return { arrived: true, reason: 'within-tolerance' };
    }

    const elapsedSec = Math.max(0, Number(elapsedSinceSeekMs) || 0) / 1000;
    const rate = Number.isFinite(Number(playbackRate)) && Number(playbackRate) > 0 ? Number(playbackRate) : 1;
    // Normal unseeked playback advances roughly at playbackRate * elapsedSec from `start`.
    // Reject settling on slow network seeks when forward movement only reflects unseeked drift.
    const exceededLinearPlayback = ct < start - 2.0 || (ct - start) > (elapsedSec * rate + 0.8);

    const delta = target - start;
    if (delta >= 0) {
        if (target > 0 && ct >= target - 0.5) {
            return { arrived: true, reason: 'reached-forward-target' };
        }
        // On forward seeks (e.g. +10s), libVLC commonly snaps to the nearest
        // preceding GOP keyframe 2-5s before `target`. Once `ct` jumps ahead
        // of `start` into the target keyframe neighborhood (faster than passive
        // linear playback), accept arrival so progress doesn't freeze or snap backward.
        const minJumpFromStart = Math.min(3.5, Math.max(1.5, delta * 0.45));
        const maxKeyframeUndershoot = Math.min(6.0, Math.max(1.5, delta * 0.55));
        if (
            delta >= 3 &&
            ct >= start + minJumpFromStart &&
            ct <= target + 2.5 &&
            (target - ct) <= maxKeyframeUndershoot &&
            (delta >= 6 || elapsedSec < 0.9 || exceededLinearPlayback)
        ) {
            return { arrived: true, reason: 'forward-keyframe-snap' };
        }
        const movedTowardForwardTarget = delta <= 30
            ? (ct > start + 2.0 && exceededLinearPlayback)
            : (ct > start + 2.0 && exceededLinearPlayback && (target - ct) <= Math.max(15, delta * 0.5));
        if (elapsedSinceSeekMs >= 700 && movedTowardForwardTarget) {
            return { arrived: true, reason: 'forward-settled' };
        }
        // Fallback safety settle: on short-jump long-GOP encodes (8-10s keyframe spacing),
        // fast-seeking +10s can land before `start` and not cross `ct > start + 2`.
        // Require real position movement (> 2s from start) that is NOT mere unseeked
        // linear playback drift, and proximity toward target on large jumps.
        const hasMovedFromStart = Math.abs(ct - start) > 2.0 && exceededLinearPlayback;
        const withinLargeSeekSettlement = delta <= 30 || (target - ct) <= Math.max(15, delta * 0.5);
        if (elapsedSinceSeekMs >= 1600 && hasMovedFromStart && withinLargeSeekSettlement) {
            return { arrived: true, reason: 'forward-settled' };
        }
        return { arrived: false, reason: 'pending-forward' };
    }

    // Backward / rewind seek: VLC lands at or just before target keyframe.
    if (ct <= target + 1.5) {
        return { arrived: true, reason: 'reached-backward-target' };
    }
    const absDelta = start - target;
    if (
        absDelta >= 4 &&
        ct <= start - Math.min(3.0, absDelta * 0.45) &&
        (ct - target) <= 4.0
    ) {
        return { arrived: true, reason: 'backward-keyframe-snap' };
    }
    // SEEK FIX (rewind late-response): settle after 700ms only when position actually
    // moved backward toward target (and near target for large rewinds).
    const movedTowardBackwardTarget = absDelta <= 30
        ? ct < start - 2.0
        : (ct < start - 2.0 && (ct - target) <= Math.max(15, absDelta * 0.5));
    if (elapsedSinceSeekMs >= 700 && movedTowardBackwardTarget) {
        return { arrived: true, reason: 'backward-settled' };
    }
    const hasRewoundFromStart = ct < start - 2.0;
    const withinLargeRewindSettlement = absDelta <= 30 || (ct - target) <= Math.max(15, absDelta * 0.5);
    if (elapsedSinceSeekMs >= 1600 && hasRewoundFromStart && withinLargeRewindSettlement) {
        return { arrived: true, reason: 'backward-settled' };
    }
    return { arrived: false, reason: 'pending-backward' };
};

/**
 * Determines whether the delayed mid-play buffering spinner should appear.
 * Suppresses spinner when progress ticks are actively advancing (audio+video
 * playing) or during the brief post-seek cache refill window.
 */
const shouldShowMidPlayBuffering = ({
    overlayDismissed,
    isBufferingSignal,
    lastBufferRate,
    hasResumeWatchdog,
    isSeeking,
    pendingSeekActive,
    nowMs,
    lastProgressRealTimeMs,
    lastSeekIssuedMs = 0,
    isPlaying = true,
    overlayDismissedAtMs = 0,
    postDismissGraceMs = 0,
}) => {
    if (!isPlaying || !overlayDismissed || !isBufferingSignal || lastBufferRate >= 100) {
        return false;
    }
    if (
        postDismissGraceMs > 0 &&
        overlayDismissedAtMs > 0 &&
        (nowMs - overlayDismissedAtMs) < postDismissGraceMs
    ) {
        return false;
    }
    if (hasResumeWatchdog || pendingSeekActive) {
        return false;
    }
    const sinceProgressMs = Math.max(0, nowMs - (lastProgressRealTimeMs || 0));
    if (sinceProgressMs < PROGRESS_LIVENESS_WINDOW_MS) {
        return false;
    }
    // Ignore minor bufferRate dips (90-99%) while playback was recently active
    // so normal cache-headroom jitter never flickers the mid-play spinner.
    if (lastBufferRate >= MINOR_BUFFER_DIP_THRESHOLD && sinceProgressMs < 2500) {
        return false;
    }
    const sinceSeekMs = lastSeekIssuedMs > 0 ? Math.max(0, nowMs - lastSeekIssuedMs) : Infinity;
    if (isSeeking || sinceSeekMs < PROGRESS_LIVENESS_WINDOW_MS) {
        return false;
    }
    return true;
};
```
```javascript
/**
 * Prevents the active playback stall watchdog from firing duplicate seek
 * nudges or remounts while a user seek is still refilling VLC's buffer.
 */
const shouldSuppressStallRecovery = ({
    isMounted,
    overlayDismissed,
    isSeeking,
    pendingSeekActive,
    isDraggingTimeline,
    isResolvingNextEp,
    trimActive,
    isPlaying,
    nowMs,
    lastSeekIssuedMs = 0,
}) => {
    if (
        !isMounted ||
        !overlayDismissed ||
        isSeeking ||
        pendingSeekActive ||
        isDraggingTimeline ||
        isResolvingNextEp ||
        trimActive ||
        !isPlaying
    ) {
        return true;
    }
    if (lastSeekIssuedMs > 0 && (nowMs - lastSeekIssuedMs) < POST_SEEK_STALL_COOLDOWN_MS) {
        return true;
    }
    return false;
};

/**
 * Checks whether a loaded stream can be seeked safely without libVLC
 * restarting unseekable or lengthless download-only links back to 0:00.
 */
const canSeekPlaybackStream = ({
    effectiveDuration = 0,
    nativeDuration = 0,
    isSeekable = true,
    isNetwork = true,
    progressTicks = 0,
    isLocalFile = false,
}) => {
    if (!Number.isFinite(effectiveDuration) || effectiveDuration <= 0) {
        return { canSeek: false, reason: 'unknown-duration' };
    }
    if (isSeekable === false) {
        return { canSeek: false, reason: 'unseekable-stream' };
    }
    if (isNetwork && !isLocalFile && progressTicks >= 4 && (!Number.isFinite(nativeDuration) || nativeDuration <= 0)) {
        return { canSeek: false, reason: 'missing-native-duration' };
    }
    return { canSeek: true, reason: 'seekable' };
};

/**
 * Computes the normalized libVLC seek ratio [0, 1] using VLC's reported
 * container duration when available so metadata runtime mismatches don't skew seeks.
 */
const computeVlcSeekRatio = ({
    targetSec = 0,
    nativeDuration = 0,
    effectiveDuration = 0,
    seq = 0,
    stepEpsilon = 1e-7,
}) => {
    const safeTarget = Number.isFinite(Number(targetSec)) ? Math.max(0, Number(targetSec)) : 0;
    const validNative = Number.isFinite(nativeDuration) && nativeDuration > 0 ? nativeDuration : 0;
    const validEffective = Number.isFinite(effectiveDuration) && effectiveDuration > 0 ? effectiveDuration : 0;
    const useEffectiveOverPartialNative = validNative > 0 && validNative < 300 && validEffective >= 300;
    const baseDur = (validNative > 0 && !useEffectiveOverPartialNative) ? validNative : validEffective;
    if (baseDur <= 0) return 0;
    return clamp(safeTarget / baseDur + (seq % 10) * stepEpsilon, 0, 1);
};
```

---

### 2.3 Post-Seek Interaction Checks (`src/screens/PlayerScreen.js`)

1. **Trace of `onVlcBuffer` & `onVlcProgress` after a forward seek lands:**
   - When `seekBy` (`4641-4666`) or `seekTo` (`4972-5000`) fires `vlcPlayerRef.current.seek(ratio)`:
     - `isSeekingRef.current = true`, `lastSeekIssuedMsRef.current = nowMs`, `seekTargetRef.current = finalPos`, `seekStartPosRef.current = startPos`, `lastProgressRealTimeMsRef.current = nowMs`, and `seekTimeoutRef` clears `isSeekingRef.current` after `SEEK_SETTLE_TIMEOUT_MS` (`5000 ms`).
   - On subsequent `onVlcProgress` ticks (`3144-3472`):
     - While `isSeekingRef.current` is `true`, `evaluateSeekArrival` (`3349-3355`) evaluates `ct` against `seekTargetRef.current` and `seekStartPosRef.current`.
     - Once `arrival.arrived` is `true` (`3357-3365`): `isSeekingRef.current` flips to `false`, `seekTimeoutRef` is cleared, `lastProgressRealTimeMsRef.current` is updated to `Date.now()`, and `clearBufferingUi()` resets `isStallBufferingRef.current = false`, `lastBufferRateRef.current = 100`, `stallBufferHighWaterRef.current = 0`, and `setIsBuffering(false)`.
     - On normal advancing ticks (`0.05 < progressStepSec < 2.5`), `liveProgressStreakRef.current` increments (`3207-3211`) and clears buffering at `>= 2` (`3216-3222`). On large jumps or stalls `> 700 ms`, `liveProgressStreakRef.current` resets to `0` (`3212-3215`).
   - On subsequent `onVlcBuffer` events (`3474-3599`):
     - `lastBufferRateRef.current` is updated (`3482`). `lastBufferEventMsRef.current` only updates if `bufferRate >= 100` or increases by `>= 3%` above `stallBufferHighWaterRef.current` (`3492-3498`).
     - If `bufferRate < 100` and `isSeekingRef.current === false` and `pendingSeekTimerRef.current === null`:
       - `SEEK_BUFFER_GRACE_MS` (`450 ms`) only suppresses events within 450 ms of `lastSeekIssuedMsRef.current` (`3539-3544`).
       - Otherwise, if `bufferRate < MINOR_BUFFER_DIP_THRESHOLD` (`90`) (or `nowBufMs - lastProgressRealTimeMsRef >= 2500`), `bufferingTimerRef` is armed for `BUFFERING_DEBOUNCE_MS` (`1500 ms` network, `180 ms` local) (`3545-3564`), and `shouldShowMidPlayBuffering` (`913-954`) sets `isBuffering = true` once `sinceProgressMs >= PROGRESS_LIVENESS_WINDOW_MS` (`1400 ms`) and `sinceSeekMs >= 1400 ms`.
     - Concurrently, `stallInterval` (`4418-4466`, 1s interval):
       - Suppresses `handleResumeStall` for `POST_SEEK_STALL_COOLDOWN_MS` (`12000 ms`, `4437-4440, 4457`), **but does NOT suppress setting `isStallBufferingRef.current = true` and `setIsBuffering(true)`** whenever `stalledDurationMs >= 2500 && (lastBufferRateRef.current < 100 || stalledDurationMs >= 4500)` (`4450-4454`).
       - Note also: when `onVlcProgress` returns early at `3369` while `evaluateSeekArrival` is still `pending-forward`, `lastProgressRealTimeMsRef` is NOT updated past `3185` (`Math.abs(ct - prevProgressPos) > 0.05` still fires on pre-seek linear ticks, masking stall until `isSeekingRef` clears).
2. **Does `onVlcProgress` or `onVlcPlaying` ever re-issue a seek after a manual forward seek?**
   - **During normal manual forward seek (`seekBy` / `seekTo`):**
     - `seekBy` (`4607-4610`) and `seekTo` (`4965-4968`) both set `manualSeekPerformedRef.current = true`, `pendingResumeTargetRef.current = 0`, `explicitStartTimeRef.current = null`, and `explicitStartConsumedRef.current = true`.
     - Both `onVlcPlaying` (`2999`) and `onVlcProgress` (`3247`, `3289`) check `!manualSeekPerformedRef.current`, so neither re-issues a resume seek after `seekBy`/`seekTo`.
   - **Two edge-case gaps observed:**
     - `onVlcLoad` (`3111-3139`) checks `if (!initialSeekDoneRef.current && effectiveDur > 0)` **without** checking `!manualSeekPerformedRef.current`, and neither `seekBy` nor `seekTo` sets `initialSeekDoneRef.current = true` nor clears `savedPositionRef.current`. If `onVlcLoad` fires again on the same stream while `initialSeekDoneRef.current` is still `false` (e.g., user manually seeked before `onVlcLoad` ran or after `updateVideoInfo` changed), `onVlcLoad:3108` falls back to `savedPositionRef.current`.
     - Conversely, when `handleResumeStall` remounts `<VlcPlayer>` via `setRetryKey((k) => k + 1)` (`4358-4385`), it sets `pendingResumeTargetRef.current = remountResumePos`, `initialSeekDoneRef.current = remountResumePos <= 2`, and `explicitStartTimeRef.current = remountResumePos`, **without** resetting `manualSeekPerformedRef.current = false`. Consequently, if `onVlcLoad` sees `dur === 0`, the fallback resume-retry paths in `onVlcPlaying:2999` and `onVlcProgress:3247,3289` are skipped.
3. **Does `setCurrentTime` / timeline / subtitle sync / audio track sync trigger any effect or prop change on `<VlcPlayer>` after seeking?**
   - **`setCurrentTime`:** Re-renders `PlayerScreen` (`endsAtBucket` every 30s at `2484`, timeline UI at `7993-8110`), but does **not** change `<VlcPlayer>` `source` (`vlcSource` memoized by `vlcSourceCacheRef` at `7379-7397` and `VLCPlayer.js` `_memoizedSrcPair` at `203-222`), `key`, `paused`, `rate`, `textTrack`, `audioTrack`, or `subtitleUri`.
   - **Timeline drag (`onTimelineResponderMove` + `finishTimelineGesture`, `5629-5731`):** Dragging `> 4 px` calls `setIsPlaying(false)` (`5634`), changing `<VlcPlayer paused={true} />` -> `mMediaPlayer.pause()` (`ReactVlcPlayerView.java:712`), and releasing calls `setIsPlaying(true)` (`5696`) -> `<VlcPlayer paused={false} />` -> `mMediaPlayer.play()`, which **also** triggers:
     - `useEffect` at `2353-2387`: `if (!wasPlaying) resumeGatewaySession(safeUrl)` (`/api/resume` HTTP call to `torrent-gateway.js`)
     - `useEffect` at `4411-4471`: restarts `stallInterval`
     - `useEffect` at `7369-7378`: toggles `LocalStreamProxyModule.setStreamingWifiLock(false)` -> `(true)`.
   - **Subtitle / Audio track sync (`onVlcLoad` -> `syncLoadedTracks` at `3140`, `usePlayerTracks.js:138-160`, `usePlayerSubtitles.js:146-160`):** Only runs when `ReactVlcPlayerView.updateVideoInfo()` detects a hash change (`EVENT_ON_LOAD`). On `isBuffering` toggling `true` on torrent URLs, `useEffect` at `2835-2873` polls `/api/status?infoHash=...` every `1500 ms` and updates `torrentStats` and `loadProgress`.

---

## 3. Native VLC Seek & Buffering Behavior

### 3.1 `node_modules/react-native-vlc-media-player/VLCPlayer.js`

#### `setNativeProps`, `seek`, `_onBuffering`, `_onProgress`, `_onStopped`, `_onPlaying`, `render` (`VLCPlayer.js:35-37, 72-74, 92-96, 116-145, 170-245`)
```javascript
  setNativeProps(nativeProps) {
    this._root.setNativeProps(nativeProps);
  }
```
```javascript
  seek(pos) {
    this.setNativeProps({ seek: pos });
  }
```
```javascript
  _onBuffering(event) {
    if (this.props.onBuffering) {
      this.props.onBuffering(event.nativeEvent);
    }
  }
```
```javascript
  _onProgress(event) {
    if (this.props.onProgress) {
      this.props.onProgress(event.nativeEvent);
    }
  }

  _onEnded(event) {
    if (this.props.onEnd) {
      this.props.onEnd(event.nativeEvent);
    }
  }

  _onStopped() {
    this.setNativeProps({ paused: true });
    if (this.props.onStopped) {
      this.props.onStopped();
    }
  }

  _onPaused(event) {
    if (this.props.onPaused) {
      this.props.onPaused(event.nativeEvent);
    }
  }

  _onPlaying(event) {
    if (this.props.onPlaying) {
      this.props.onPlaying(event.nativeEvent);
    }
  }
```
```javascript
  render() {
    const resolvedSource = resolveAssetSource(this.props.source) || {};

    let uri = resolvedSource.uri || "";
    if (uri && uri.match(/^\//)) {
      uri = `file://${uri}`;
    }

    let isNetwork = !!(uri && uri.match(/^https?:/));
    const isAsset = !!(
      uri && uri.match(/^(assets-library|file|content|ms-appx|ms-appdata):/)
    );
    if (!isAsset) {
      isNetwork = true;
    }
    if (uri && uri.match(/^\//)) {
      isNetwork = false;
    }

    const baseInitOptions = Array.isArray(resolvedSource.initOptions)
      ? resolvedSource.initOptions
      : [];
    const initOptions = this.props.repeat && !baseInitOptions.find(item => item.startsWith('--repeat') || item.startsWith('--input-repeat'))
      ? [...baseInitOptions, "--repeat"]
      : baseInitOptions;

    const initType = resolvedSource.initType;
    const type = resolvedSource.type || "";
    const mainVer = resolvedSource.mainVer || 0;
    const patchVer = resolvedSource.patchVer || 0;
    const autoplay = this.props.autoplay;
    const memoKey = `${uri}|${isNetwork ? 1 : 0}|${isAsset ? 1 : 0}|${autoplay ? 1 : 0}|${initType ?? ''}|${type}|${mainVer}|${patchVer}|${initOptions.join('\u0001')}`;

    if (!this._memoizedSrcPair || this._memoizedSrcPair.key !== memoKey) {
      this._memoizedSrcPair = {
        key: memoKey,
        source: {
          ...resolvedSource,
          uri,
          isNetwork,
          autoplay,
          initOptions,
        },
        src: {
          uri,
          isNetwork,
          isAsset,
          type,
          mainVer,
          patchVer,
        },
      };
    }

    const nativeProps = Object.assign({}, this.props, {
      style: [styles.base, this.props.style],
      source: this._memoizedSrcPair.source,
      src: this._memoizedSrcPair.src,
      onVideoLoadStart: this._onLoadStart,
      onVideoOpen: this._onOpen,
      onVideoError: this._onError,
      onVideoProgress: this._onProgress,
      onVideoEnded: this._onEnded,
      onVideoEnd: this._onEnded,
      onVideoPlaying: this._onPlaying,
      onVideoPaused: this._onPaused,
      onVideoStopped: this._onStopped,
      onVideoBuffering: this._onBuffering,
      onVideoLoad: this._onLoad,
      onRecordingState: this._onRecordingState,
      onSnapshot: this._onSnapshot,
      progressUpdateInterval: this.props.onProgress ? 250 : 0,
    });

    return <RCTVLCPlayer ref={this._assignRoot} {...nativeProps} />;
  }
```

### 3.2 `node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java`

- Note on `seekTo(...)` / `setTime(...)` methods on `ReactVlcPlayerView`: **Not found** as public view methods (`ReactVlcPlayerViewManager.setSeek` at `ReactVlcPlayerViewManager.java:120-123` calls `videoView.setPosition(seek)`).

#### `setPosition(float position)` (`ReactVlcPlayerView.java:569-596`)
```java
    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                try {
                    if (mMediaPlayer.isReleased()) {
                        return;
                    }
                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();
                    if (len <= 0 || !seekable) {
                        Log.w("ReactVlcPlayerView", "Ignoring seek on unseekable/lengthless media: len=" + len + " seekable=" + seekable);
                        return;
                    }
                    if (position > 1e-5f) {
                        long targetTimeMs = Math.min(Math.max(0L, len - 250L), (long) (position * (double) len));
                        if (mMediaPlayer.setTime(targetTimeMs, true) < 0) {
                            mMediaPlayer.setPosition(position, true);
                        }
                    } else {
                        // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                        mMediaPlayer.setPosition(position, true);
                    }
                } catch (Throwable t) {
                    Log.w("ReactVlcPlayerView", "Error seeking media player", t);
                }
            }
        }
    }
```

#### `mPlayerListener.onEvent(MediaPlayer.Event event)` (`ReactVlcPlayerView.java:253-322`)
```java
    private MediaPlayer.EventListener mPlayerListener = new MediaPlayer.EventListener() {
        long currentTime = 0;
        long totalLength = 0;

        @Override
        public void onEvent(MediaPlayer.Event event) {
            boolean isPlaying = mMediaPlayer.isPlaying();
            currentTime = mMediaPlayer.getTime();
            float position = mMediaPlayer.getPosition();
            totalLength = mMediaPlayer.getLength();
            WritableMap map = Arguments.createMap();
            map.putBoolean("isPlaying", isPlaying);
            map.putDouble("position", position);
            map.putDouble("currentTime", currentTime);
            map.putDouble("duration", totalLength);

            switch (event.type) {
                case MediaPlayer.Event.EndReached:
                    map.putString("type", "Ended");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_END);
                    break;
                case MediaPlayer.Event.Playing:
                    map.putString("type", "Playing");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_IS_PLAYING);
                    break;
                case MediaPlayer.Event.Opening:
                    map.putString("type", "Opening");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_OPEN);
                    break;
                case MediaPlayer.Event.Paused:
                    map.putString("type", "Paused");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_PAUSED);
                    break;
                case MediaPlayer.Event.Buffering:

                    map.putDouble("bufferRate", event.getBuffering());
                    map.putString("type", "Buffering");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_VIDEO_BUFFERING);
                    break;
                case MediaPlayer.Event.Stopped:
                    map.putString("type", "Stopped");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_VIDEO_STOPPED);
                    break;
                case MediaPlayer.Event.EncounteredError:
                    map.putString("type", "Error");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_ON_ERROR);

                    break;
                case MediaPlayer.Event.TimeChanged:
                    map.putString("type", "TimeChanged");
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_SEEK);
                    break;
                case MediaPlayer.Event.RecordChanged:
                    map.putString("type", "RecordingPath");
                    map.putBoolean("isRecording", event.getRecording());
                    // Record started emits and event with the record path (but no file).
                    // Only want to emit when recording has stopped and the recording is created.
                    if(!event.getRecording() && event.getRecordPath() != null) {
                        map.putString("recordPath", event.getRecordPath());
                    }
                    eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_RECORDING_STATE);
                    break;
                default:
                    map.putString("type", event.type + "");
                    eventEmitter.onVideoStateChange(map);
                    break;
            }

        }
    };
```
*(Note: `MediaPlayer.Event.SeekableChanged` is not matched in `switch (event.type)`, so it falls into `default:` and dispatches `eventEmitter.onVideoStateChange(map)`; `PositionChanged` is likewise not matched in `switch (event.type)`.)*

#### `setProgressUpdateRunnable()` & Surface/Player Lifecycle (`ReactVlcPlayerView.java:183-221, 544-562, 662-667, 943-1003`)
```java
    private void setProgressUpdateRunnable() {
        if (mProgressUpdateRunnable != null) {
            mProgressUpdateHandler.removeCallbacks(mProgressUpdateRunnable);
            mProgressUpdateRunnable = null;
        }
        if (mMediaPlayer != null && mProgressUpdateInterval > 0) {
            mProgressUpdateRunnable = new Runnable() {
                @Override
                public void run() {
                    if (mMediaPlayer != null && !isPaused) {
                        try {
                            if (!mMediaPlayer.isReleased()) {
                                boolean isPlaying = mMediaPlayer.isPlaying();
                                long currentTime = mMediaPlayer.getTime();
                                float position = mMediaPlayer.getPosition();
                                long totalLength = mMediaPlayer.getLength();
                                boolean seekable = true;
                                try {
                                    seekable = mMediaPlayer.isSeekable();
                                } catch (Throwable ignored) {}
                                WritableMap map = Arguments.createMap();
                                map.putBoolean("isPlaying", isPlaying);
                                map.putBoolean("isSeekable", seekable);
                                map.putDouble("position", position);
                                map.putDouble("currentTime", currentTime);
                                map.putDouble("duration", totalLength);
                                updateVideoInfo();
                                eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_PROGRESS);
                            }
                        } catch (Throwable ignored) {}
                    }
                    if (mProgressUpdateRunnable == this) {
                        mProgressUpdateHandler.postDelayed(this, Math.round(mProgressUpdateInterval));
                    }
                }
            };
            mProgressUpdateHandler.postDelayed(mProgressUpdateRunnable, 0);
        }
    }
```
```java
    private void releasePlayer() {
        if (libvlc == null)
            return;

        if (mMediaPlayer != null) {
            final IVLCVout vout = mMediaPlayer.getVLCVout();
            vout.removeCallback(callback);
            vout.detachViews();
            mMediaPlayer.release();
            mMediaPlayer = null;
        }
        libvlc.release();
        libvlc = null;
        mActiveSourceKey = null;

        if(mProgressUpdateRunnable != null){
            mProgressUpdateHandler.removeCallbacks(mProgressUpdateRunnable);
        }
    }
```
```java
    public void setmProgressUpdateInterval(float interval) {
        mProgressUpdateInterval = interval;
        if (mMediaPlayer != null && libvlc != null) {
            setProgressUpdateRunnable();
        }
    }
```
```java
    @Override
    public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
        mViewWidth = width;
        mViewHeight = height;
        if (mVideoWidth <= 0) mVideoWidth = width;
        if (mVideoHeight <= 0) mVideoHeight = height;
        surfaceVideo = new Surface(surface);
        if (mMediaPlayer != null && libvlc != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached()) {
                        vlcOut.addCallback(callback);
                        vlcOut.setVideoSurface(surface);
                        vlcOut.attachViews(onNewVideoLayoutListener);
                    }
                    vlcOut.setWindowSize(width, height);
                    isSurfaceViewDestory = false;
                    applyResizeMode();
                    if (!isPaused) {
                        mMediaPlayer.play();
                    }
                    return;
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error reattaching surface to existing player", t);
            }
        }
        createPlayer(true, false);
    }

    @Override
    public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
        mViewWidth = width;
        mViewHeight = height;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    mMediaPlayer.getVLCVout().setWindowSize(width, height);
                    applyResizeMode();
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (vlcOut.areViewsAttached()) {
                        vlcOut.detachViews();
                    }
                    vlcOut.removeCallback(callback);
                }
            } catch (Throwable ignored) {}
        }
        isSurfaceViewDestory = true;
        return true;
    }
```
*(No surface or decoder teardown/recreation is triggered inside `setPosition`; `setPosition` only calls `mMediaPlayer.setTime(targetTimeMs, true)` or `mMediaPlayer.setPosition(position, true)`.)*

### 3.3 `scripts/patch-vlc.js` — Seek Patch Section (`scripts/patch-vlc.js:371-424, 934-943`)
```javascript
    const targetFastSeek = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                mMediaPlayer.setPosition(position);
            }
        }
    }`;

    const targetFastSeekPrev = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                mMediaPlayer.setPosition(position, true);
            }
        }
    }`;

    const replacementFastSeek = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                try {
                    if (mMediaPlayer.isReleased()) {
                        return;
                    }
                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();
                    if (len <= 0 || !seekable) {
                        Log.w("ReactVlcPlayerView", "Ignoring seek on unseekable/lengthless media: len=" + len + " seekable=" + seekable);
                        return;
                    }
                    if (position > 1e-5f) {
                        long targetTimeMs = Math.min(Math.max(0L, len - 250L), (long) (position * (double) len));
                        if (mMediaPlayer.setTime(targetTimeMs, true) < 0) {
                            mMediaPlayer.setPosition(position, true);
                        }
                    } else {
                        // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                        mMediaPlayer.setPosition(position, true);
                    }
                } catch (Throwable t) {
                    Log.w("ReactVlcPlayerView", "Error seeking media player", t);
                }
            }
        }
    }`;

    const targetFastSeekPatchedPrev = `                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();`;
    const replacementFastSeekGuard = `                    if (mMediaPlayer.isReleased()) {
                        return;
                    }
                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();`;
```
```javascript
    if (content.includes(targetFastSeek)) {
        content = content.replace(targetFastSeek, replacementFastSeek);
        updated = true;
    } else if (content.includes(targetFastSeekPrev)) {
        content = content.replace(targetFastSeekPrev, replacementFastSeek);
        updated = true;
    } else if (content.includes(targetFastSeekPatchedPrev) && !content.includes('if (mMediaPlayer.isReleased()) {\n                        return;\n                    }\n                    long len = mMediaPlayer.getLength();')) {
        content = content.replace(targetFastSeekPatchedPrev, replacementFastSeekGuard);
        updated = true;
    }
```

---

## 4. Android `LocalStreamProxyModule.kt` Post-Seek Range & Concurrency Path

All verbatim blocks below are from `android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt`.

### 4.1 `parseRangeHeader` (`LocalStreamProxyModule.kt:893-913`)
```kotlin
    private fun parseRangeHeader(rangeHeader: String?, totalLength: Long): Pair<Long, Long?> {
        if (rangeHeader.isNullOrBlank()) return 0L to null
        val trimmed = rangeHeader.trim()
        if (!trimmed.startsWith("bytes=", ignoreCase = true)) return 0L to null
        val spec = trimmed.substring(6).substringBefore(',').trim()
        val dash = spec.indexOf('-')
        if (dash < 0) return 0L to null
        val startStr = spec.substring(0, dash).trim()
        val endStr = spec.substring(dash + 1).trim()
        if (startStr.isEmpty() && endStr.isNotEmpty()) {
            val suffix = endStr.toLongOrNull() ?: return 0L to null
            if (totalLength > 0 && suffix > 0) {
                val start = maxOf(0L, totalLength - suffix)
                return start to (totalLength - 1)
            }
            return 0L to null
        }
        val start = startStr.toLongOrNull() ?: 0L
        val end = if (endStr.isNotEmpty()) endStr.toLongOrNull() else null
        return maxOf(0L, start) to end
    }
```

### 4.2 `proxyStreamRequest` (`LocalStreamProxyModule.kt:948-1015`)
```kotlin
    private fun proxyStreamRequest(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        method: String,
        rawRangeHeader: String?
    ) {
        val cancelled = AtomicBoolean(false)
        val streamHandle = ActiveStreamHandle(cancelled)
        val urlState = getOrCreateUrlState(entry.url)
        val (reqStart, reqEnd) = parseRangeHeader(rawRangeHeader, urlState.totalLength)
        val remainingEstimate = if (reqEnd != null) {
            reqEnd - reqStart + 1
        } else if (urlState.totalLength > 0) {
            urlState.totalLength - reqStart
        } else {
            Long.MAX_VALUE
        }
        val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES
        if (isLargeStreamRequest) {
            val nowNs = System.nanoTime()
            activeLargeStreams.compute(entry.id) { _, existing ->
                val list = existing ?: mutableListOf()
                synchronized(list) {
                    val iter = list.iterator()
                    while (iter.hasNext()) {
                        val h = iter.next()
                        if (h.cancelled.get()) {
                            iter.remove()
                        } else if (list.size >= 2 && (nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS) {
                            h.cancelled.set(true)
                            iter.remove()
                        }
                    }
                    while (list.size >= MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY) {
                        val oldest = list.removeAt(0)
                        oldest.cancelled.set(true)
                    }
                    list.add(streamHandle)
                }
                list
            }
        }
        try {
            proxyStreamRequestInner(
                socket = socket,
                output = output,
                entry = entry,
                method = method,
                rawRangeHeader = rawRangeHeader,
                urlState = urlState,
                reqStart = reqStart,
                reqEnd = reqEnd,
                cancelled = cancelled,
                streamHandle = streamHandle
            )
        } finally {
            if (isLargeStreamRequest) {
                activeLargeStreams.compute(entry.id) { _, existing ->
                    if (existing == null) return@compute null
                    synchronized(existing) {
                        existing.remove(streamHandle)
                        if (existing.isEmpty()) null else existing
                    }
                }
            }
        }
    }
```

### 4.3 `proxyStreamRequestInner` (`LocalStreamProxyModule.kt:1017-1378`)
```kotlin
    private fun proxyStreamRequestInner(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        method: String,
        rawRangeHeader: String?,
        urlState: UrlProbeState,
        reqStart: Long,
        reqEnd: Long?,
        cancelled: AtomicBoolean,
        streamHandle: ActiveStreamHandle
    ) {
        val touchClientWrite: () -> Unit = { streamHandle.lastWriteAtNs.set(System.nanoTime()) }
        // If a previous open already detected slow single-socket throttling on this URL,
        // start large range requests in parallel right away.
        val limit = hostLimitFor(entry.url).get()
        val unsuitableNow = isUnsuitable(urlState)
        if (
            method == "GET" &&
            urlState.totalLength > 0 &&
            (urlState.requiresBoundedRanges || (!unsuitableNow && urlState.parallel && limit > 1))
        ) {
            val clampedEnd = minOf(reqEnd ?: (urlState.totalLength - 1), urlState.totalLength - 1)
            val endInclusive = clampedEnd
            if (reqStart >= urlState.totalLength || reqStart > endInclusive) {
                writeRangeNotSatisfiable(output, urlState.totalLength)
                return
            }
            val remaining = endInclusive - reqStart + 1
            val outStatus = if (rawRangeHeader != null) 206 else 200
            if (!unsuitableNow && urlState.parallel && limit > 1 && remaining >= MIN_PARALLEL_BYTES) {
                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = urlState.contentType,
                    start = reqStart,
                    endInclusive = endInclusive,
                    totalLength = urlState.totalLength,
                    contentLength = remaining
                )
                touchClientWrite()
                val parallelCancel = AtomicBoolean(false)
                val parallelCursor = AtomicLong(reqStart)
                val socketWriteFailed = AtomicBoolean(false)
                try {
                    streamParallelChunks(
                        socket = socket,
                        output = output,
                        entry = entry,
                        startPos = reqStart,
                        endInclusive = endInclusive,
                        urlState = urlState,
                        cancelled = parallelCancel,
                        parentCancelled = cancelled,
                        deliveredPos = parallelCursor,
                        socketWriteFailed = socketWriteFailed,
                        onBeforeFirstWrite = touchClientWrite,
                        onClientWrite = touchClientWrite
                    )
                    return
                } catch (t: Throwable) {
                    if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                        if (!socket.isClosed && !cancelled.get()) {
                            markUnsuitable(urlState)
                        }
                        if (t is IOException) throw t
                        throw IOException("Parallel stream failed", t)
                    }
                    // Recover seamlessly from the exact last byte flushed to VLC instead of dropping the socket.
                    markUnsuitable(urlState)
                    val resumePos = parallelCursor.get()
                    if (resumePos <= endInclusive) {
                        streamSingleRangeFallback(socket, output, entry, resumePos, endInclusive, cancelled, urlState, touchClientWrite)
                    }
                    return
                }
            }
            if (urlState.requiresBoundedRanges) {
                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = urlState.contentType,
                    start = reqStart,
                    endInclusive = endInclusive,
                    totalLength = urlState.totalLength,
                    contentLength = remaining
                )
                touchClientWrite()
                streamBoundedChunks(
                    socket = socket,
                    output = output,
                    entry = entry,
                    startPos = reqStart,
                    endInclusive = endInclusive,
                    cancelled = cancelled,
                    urlState = urlState,
                    onClientWrite = touchClientWrite
                )
                return
            }
        }

        // Initial request: ask for the requested range (or full stream from 0- if non-HLS GET)
        val (initUrl, initHeaders) = resolveRequestTarget(entry, urlState)
        val effectiveRange = rawRangeHeader ?: if (method == "GET" && !isLikelyHlsUrl(initUrl)) "bytes=0-" else null
        var call: Call? = null
        var headersSent = false
        try {
            val req = buildUpstreamRequest(initUrl, initHeaders, method, effectiveRange)
            call = httpClient.newCall(req)
            var response = call.execute()
            if ((response.code == 401 || response.code == 403 || response.code == 404 || response.code == 410) && initUrl != entry.url) {
                response.close()
                urlState.resolvedUrl = null
                val retryReq = buildUpstreamRequest(entry.url, entry.headers, method, effectiveRange)
                call = httpClient.newCall(retryReq)
                response = call.execute()
            }
            var probedBoundedOnOpen = false

            // Vega RangeFallback parity: if open-ended bytes=0- is rejected with 403, probe
            // bounded Range first so seeks stay range-capable; only drop Range if bounded fails too.
            if (response.code == 403 && effectiveRange == "bytes=0-") {
                response.close()
                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                val boundedReq = buildUpstreamRequest(
                    targetUrl,
                    targetHeaders,
                    method,
                    "bytes=0-${MAX_CHUNK_BYTES - 1}"
                )
                call = httpClient.newCall(boundedReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                } else if (response.code == 403) {
                    response.close()
                    val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, null)
                    call = httpClient.newCall(fallbackReq)
                    response = call.execute()
                }
            } else if (response.code == 403 && effectiveRange == null) {
                response.close()
                val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                val fallbackReq = buildUpstreamRequest(targetUrl, targetHeaders, method, "bytes=0-${MAX_CHUNK_BYTES - 1}")
                call = httpClient.newCall(fallbackReq)
                response = call.execute()
                if (response.code == 206) {
                    probedBoundedOnOpen = true
                }
            }

            response.use { res ->
                rememberResolvedUrl(entry, urlState, res)
                val status = res.code
                val ct = res.header("Content-Type") ?: "video/mp4"
                if (method == "GET" && status in 200..299 && rawRangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
                    urlState.contentType = "application/vnd.apple.mpegurl"
                    headersSent = true
                    serveHlsManifestResponse(output, entry, res)
                    return
                }
                urlState.contentType = ct
                val body = res.body
                val respLen = body?.contentLength() ?: -1L
                val crHeader = res.header("Content-Range")
                val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
                val totalLength = parseTotalLength(crHeader, respLen, reqStart, status)
                if (totalLength > 0) {
                    urlState.totalLength = totalLength
                }

                if (probedBoundedOnOpen && status == 206 && totalLength > 0) {
                    urlState.requiresBoundedRanges = true
                }

                // Download-only hosts that ignore Range and return HTTP 200 OK from byte 0
                // would silently restart playback at 0:00 if forwarded raw. Skip small forward
                // seeks (+10s / +30s) cleanly to serve 206, or reject huge skips with 416.
                if (method == "GET" && rawRangeHeader != null && reqStart > 0 && status == 200) {
                    urlState.rangeUnsupported = true
                    markUnsuitable(urlState)
                    if (reqStart > MAX_NON_RANGE_SKIP_BYTES || body == null) {
                        writeRangeNotSatisfiable(output, totalLength)
                        return
                    }
                    val stream = body.byteStream()
                    val buffer = ByteArray(IO_BUFFER_BYTES)
                    var remainingSkip = reqStart
                    while (remainingSkip > 0L && !cancelled.get() && !socket.isClosed) {
                        val toRead = minOf(remainingSkip, buffer.size.toLong()).toInt()
                        val skipped = stream.read(buffer, 0, toRead)
                        if (skipped < 0) {
                            writeRangeNotSatisfiable(output, reqStart - remainingSkip)
                            return
                        }
                        remainingSkip -= skipped
                    }
                    val effectiveEnd = when {
                        reqEnd != null -> if (totalLength > 0) minOf(reqEnd, totalLength - 1) else reqEnd
                        totalLength > reqStart -> totalLength - 1
                        respLen > reqStart -> respLen - 1
                        else -> -1L
                    }
                    if (effectiveEnd in 0 until reqStart) {
                        writeRangeNotSatisfiable(output, totalLength)
                        return
                    }
                    val effectiveOutLen = if (effectiveEnd >= reqStart) effectiveEnd - reqStart + 1 else -1L
                    writeResponseHeaders(
                        output = output,
                        status = 206,
                        contentType = ct,
                        start = reqStart,
                        endInclusive = effectiveEnd,
                        totalLength = totalLength,
                        contentLength = effectiveOutLen,
                        acceptRanges = true,
                        rawContentRange = null
                    )
                    var leftToCopy = effectiveOutLen
                    val flushTracker = BufferedFlushTracker()
                    while (!cancelled.get() && !socket.isClosed) {
                        val maxRead = if (leftToCopy >= 0) minOf(leftToCopy, buffer.size.toLong()).toInt() else buffer.size
                        if (maxRead == 0) break
                        val read = stream.read(buffer, 0, maxRead)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        if (leftToCopy >= 0) leftToCopy -= read
                    }
                    output.flush()
                    return
                }

                // Never emit unsolicited 206 Partial Content for a non-Range GET request.
                val outStatus = when {
                    rawRangeHeader == null && status == 206 -> 200
                    rawRangeHeader != null && status == 206 -> 206
                    else -> status
                }
                val rawEndClamped = reqEnd != null && totalLength > 0 && reqEnd >= totalLength
                val computedEnd = when {
                    reqEnd != null -> if (totalLength > 0) minOf(reqEnd, totalLength - 1) else reqEnd
                    totalLength > 0 -> totalLength - 1
                    respLen > 0 -> reqStart + respLen - 1
                    else -> -1L
                }
                if (rawRangeHeader != null && totalLength > 0 && (reqStart >= totalLength || (computedEnd in 0 until reqStart))) {
                    writeRangeNotSatisfiable(output, totalLength)
                    return
                }
                val expectedRequestedLen = if (computedEnd >= reqStart) (computedEnd - reqStart + 1) else -1L
                val unexpectedBounded206 =
                    status == 206 &&
                    totalLength > reqStart &&
                    respLen > 0 &&
                    expectedRequestedLen > 0 &&
                    respLen < expectedRequestedLen
                if ((probedBoundedOnOpen || unexpectedBounded206) && status == 206 && totalLength > 0 && respLen > 0) {
                    urlState.requiresBoundedRanges = true
                    urlState.boundedChunkBytes = respLen.coerceIn(FIRST_CHUNK_BYTES.toLong(), 8L * 1024L * 1024L)
                }
                val outLength = when {
                    status == 206 && totalLength > 0 && expectedRequestedLen > 0 -> expectedRequestedLen
                    status == 200 && totalLength <= 0 && respLen >= 0 -> respLen
                    (probedBoundedOnOpen || urlState.requiresBoundedRanges || unexpectedBounded206) && expectedRequestedLen > 0 -> expectedRequestedLen
                    rawEndClamped && expectedRequestedLen > 0 -> expectedRequestedLen
                    respLen >= 0 -> respLen
                    expectedRequestedLen > 0 -> expectedRequestedLen
                    else -> -1L
                }

                if (status == 200 && rawRangeHeader == null && !acceptRanges) {
                    urlState.rangeUnsupported = true
                }

                writeResponseHeaders(
                    output = output,
                    status = outStatus,
                    contentType = ct,
                    start = reqStart,
                    endInclusive = computedEnd,
                    totalLength = totalLength,
                    contentLength = outLength,
                    acceptRanges = acceptRanges,
                    rawContentRange = if (outStatus == 206 && !probedBoundedOnOpen && !unexpectedBounded206 && !urlState.requiresBoundedRanges && !rawEndClamped) crHeader else null
                )
                headersSent = true
                touchClientWrite()

                if (method == "HEAD" || body == null || status >= 400) {
                    return
                }

                val streamEnd = if (outLength > 0) (reqStart + outLength - 1) else computedEnd
                val upgradePos = streamSingleWithReadAhead(
                    socket = socket,
                    output = output,
                    entry = entry,
                    initialCall = call,
                    initialResponse = res,
                    startPos = reqStart,
                    computedEnd = streamEnd,
                    totalLength = totalLength,
                    contentType = ct,
                    acceptRanges = acceptRanges,
                    urlState = urlState,
                    cancelled = cancelled,
                    onClientWrite = touchClientWrite
                )
                if (upgradePos != null && !cancelled.get() && !socket.isClosed && streamEnd >= upgradePos) {
                    val parallelCancel = AtomicBoolean(false)
                    val parallelCursor = AtomicLong(upgradePos)
                    val socketWriteFailed = AtomicBoolean(false)
                    try {
                        streamParallelChunks(
                            socket = socket,
                            output = output,
                            entry = entry,
                            startPos = upgradePos,
                            endInclusive = streamEnd,
                            urlState = urlState,
                            cancelled = parallelCancel,
                            parentCancelled = cancelled,
                            deliveredPos = parallelCursor,
                            socketWriteFailed = socketWriteFailed,
                            onBeforeFirstWrite = {
                                urlState.parallel = true
                                touchClientWrite()
                                output.flush()
                            },
                            onClientWrite = touchClientWrite
                        )
                        return
                    } catch (t: Throwable) {
                        if (socketWriteFailed.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown) {
                            if (!socket.isClosed && !cancelled.get()) {
                                markUnsuitable(urlState)
                            }
                            if (t is IOException) throw t
                            throw IOException("Parallel upgrade stream failed", t)
                        }
                        // Recover seamlessly from the last byte delivered to VLC on a single Range socket.
                        markUnsuitable(urlState)
                        val resumePos = parallelCursor.get()
                        if (resumePos <= streamEnd) {
                            streamSingleRangeFallback(socket, output, entry, resumePos, streamEnd, cancelled, urlState, touchClientWrite)
                        }
                        return
                    }
                }
                output.flush()
            }
        } catch (ioe: IOException) {
            cancelled.set(true)
            try { call?.cancel() } catch (_: Throwable) {}
            if (!headersSent && !socket.isClosed) {
                try { writeSimpleError(output, 502, "Bad Gateway") } catch (_: Throwable) {}
            }
        }
    }
```

### 4.4 `streamSingleWithReadAhead` (`LocalStreamProxyModule.kt:1393-1637`)
```kotlin
    private fun streamSingleWithReadAhead(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        initialCall: Call?,
        initialResponse: okhttp3.Response,
        startPos: Long,
        computedEnd: Long,
        totalLength: Long,
        contentType: String,
        acceptRanges: Boolean,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        onClientWrite: (() -> Unit)? = null
    ): Long? {
        val queue = LinkedBlockingQueue<ReadAheadItem>(READ_AHEAD_MAX_CHUNKS)
        val producerCancelled = AtomicBoolean(false)
        val activeCallRef = java.util.concurrent.atomic.AtomicReference<Call?>(initialCall)

        fun isStopped(): Boolean =
            producerCancelled.get() || cancelled.get() || socket.isClosed || socket.isOutputShutdown

        fun enqueueItem(item: ReadAheadItem): Boolean {
            while (!isStopped()) {
                if (queue.offer(item, 200, TimeUnit.MILLISECONDS)) {
                    return true
                }
            }
            return false
        }

        val producerFuture = connectionExecutor.submit {
            var activeResp: okhttp3.Response? = initialResponse
            var producerPos = startPos
            var measuredBytes = 0L
            var activeReadNanos = 0L
            var consecutiveSlowWindows = 0
            var reconnects = 0
            var terminalSent = false
            val buffer = ByteArray(IO_BUFFER_BYTES)

            try {
                while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                    val resp = activeResp
                    if (resp == null) {
                        val boundedCap = minOf(MAX_CHUNK_BYTES.toLong(), urlState.boundedChunkBytes)
                        val rangeSpec = if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                            val chunkEnd = minOf(computedEnd, producerPos + boundedCap - 1)
                            "bytes=$producerPos-$chunkEnd"
                        } else if (computedEnd >= producerPos) {
                            "bytes=$producerPos-$computedEnd"
                        } else {
                            "bytes=$producerPos-"
                        }
                        val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
                        val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", rangeSpec)
                        val nextCall = httpClient.newCall(req)
                        activeCallRef.set(nextCall)
                        var nextResp = nextCall.execute()
                        if ((nextResp.code == 401 || nextResp.code == 403 || nextResp.code == 404 || nextResp.code == 410) && targetUrl != entry.url) {
                            nextResp.close()
                            urlState.resolvedUrl = null
                            val fallbackReq = buildUpstreamRequest(entry.url, entry.headers, "GET", rangeSpec)
                            val fallbackCall = httpClient.newCall(fallbackReq)
                            activeCallRef.set(fallbackCall)
                            nextResp = fallbackCall.execute()
                        }
                        if (nextResp.code != 206 && !(producerPos == 0L && nextResp.code == 200)) {
                            val code = nextResp.code
                            nextResp.close()
                            throw IOException("Upstream reconnect failed with status $code")
                        }
                        rememberResolvedUrl(entry, urlState, nextResp)
                        activeResp = nextResp
                        continue
                    }

                    val bodyStream = resp.body?.byteStream()
                    if (bodyStream == null) {
                        resp.close()
                        activeResp = null
                        if (reconnects >= MAX_UPSTREAM_RECONNECTS || computedEnd < producerPos || (!urlState.requiresBoundedRanges && (!acceptRanges || totalLength <= 0))) {
                            if (computedEnd >= producerPos && totalLength > 0) {
                                throw IOException("Empty body while streaming range ($producerPos/$computedEnd)")
                            }
                            break
                        }
                        reconnects += 1
                        continue
                    }

                    var shouldReconnect = false
                    var boundedChunkContinue = false
                    var pendingError: IOException? = null
                    try {
                        while (!isStopped() && (computedEnd < 0 || producerPos <= computedEnd)) {
                            val maxRead = if (computedEnd >= 0) {
                                minOf(buffer.size.toLong(), computedEnd - producerPos + 1).toInt()
                            } else {
                                buffer.size
                            }
                            if (maxRead <= 0) break

                            // Measure strictly upstream network read() latency (excluding queue backpressure).
                            val readStartNs = System.nanoTime()
                            val read = bodyStream.read(buffer, 0, maxRead)
                            val readElapsedNs = System.nanoTime() - readStartNs
                            if (read < 0) {
                                if (urlState.requiresBoundedRanges && computedEnd >= producerPos) {
                                    boundedChunkContinue = true
                                } else if (
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    computedEnd >= producerPos
                                ) {
                                    if (reconnects < MAX_UPSTREAM_RECONNECTS) {
                                        shouldReconnect = true
                                    } else {
                                        pendingError = IOException("Upstream truncated early at $producerPos of $computedEnd")
                                    }
                                }
                                break
                            }
                            if (read == 0) continue

                            val copy = buffer.copyOf(read)
                            if (!enqueueItem(ReadAheadItem.Data(copy))) {
                                return@submit
                            }
                            producerPos += read
                            reconnects = 0

                            if (queue.size <= 4) {
                                measuredBytes += read
                                activeReadNanos += readElapsedNs
                            } else {
                                measuredBytes = 0L
                                activeReadNanos = 0L
                                consecutiveSlowWindows = 0
                            }

                            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
                            val canUpgradeNow =
                                !isUnsuitable(urlState) &&
                                    !urlState.requiresBoundedRanges &&
                                    acceptRanges &&
                                    totalLength > 0 &&
                                    isMediaStreamSuitableForParallel(contentType, totalLength) &&
                                    computedEnd >= producerPos &&
                                    (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES &&
                                    hostLimitFor(hostKeyUrl).get() > 1

                            if (canUpgradeNow && measuredBytes >= MEASURE_MIN_BYTES && activeReadNanos >= MEASURE_MIN_NANOS) {
                                val bytesPerSec = (measuredBytes * 1_000_000_000L) / maxOf(1L, activeReadNanos)
                                val bufferHeadroomLow = queue.size <= 4
                                val severelyStarved = bytesPerSec < SEVERELY_STARVED_BYTES_PER_SECOND && queue.size <= 2
                                if (bytesPerSec < SLOW_BYTES_PER_SECOND && bufferHeadroomLow) {
                                    consecutiveSlowWindows += 1
                                } else {
                                    consecutiveSlowWindows = 0
                                }
                                if ((consecutiveSlowWindows >= 3 || severelyStarved) && (computedEnd - producerPos + 1) >= MIN_PARALLEL_BYTES) {
                                    try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
                                    terminalSent = enqueueItem(ReadAheadItem.UpgradeParallel(producerPos))
                                    return@submit
                                }
                                measuredBytes = 0L
                                activeReadNanos = 0L
                            }
                        }
                    } catch (ioe: IOException) {
                        if (!isStopped() && acceptRanges && totalLength > 0 && computedEnd >= producerPos && reconnects < MAX_UPSTREAM_RECONNECTS) {
                            shouldReconnect = true
                        } else {
                            pendingError = ioe
                        }
                    } finally {
                        try { resp.close() } catch (_: Throwable) {}
                        activeResp = null
                    }

                    if (pendingError != null) {
                        throw pendingError
                    }
                    if (boundedChunkContinue && !isStopped()) {
                        continue
                    }
                    if (shouldReconnect && !isStopped()) {
                        if (!urlState.requiresBoundedRanges) {
                            reconnects += 1
                            try { Thread.sleep(250L * reconnects) } catch (_: InterruptedException) { break }
                        }
                        continue
                    }
                    break
                }
                if (!isStopped() && !terminalSent) {
                    terminalSent = enqueueItem(ReadAheadItem.Eof)
                }
            } catch (t: Throwable) {
                if (!isStopped() && !terminalSent) {
                    val ioErr = (t as? IOException) ?: IOException("Upstream producer failed: ${t.message}", t)
                    terminalSent = enqueueItem(ReadAheadItem.Error(ioErr))
                }
            } finally {
                try { activeResp?.close() } catch (_: Throwable) {}
                if (!terminalSent && !isStopped()) {
                    enqueueItem(ReadAheadItem.Eof)
                }
            }
        }

        val flushTracker = BufferedFlushTracker(onClientWrite)
        try {
            while (!cancelled.get() && !socket.isClosed && !socket.isOutputShutdown) {
                val item = queue.poll(250, TimeUnit.MILLISECONDS)
                if (item == null) {
                    if (producerFuture.isDone && queue.isEmpty()) break
                    continue
                }
                when (item) {
                    is ReadAheadItem.Data -> {
                        flushTracker.writeAndMaybeFlush(output, item.bytes, item.bytes.size)
                    }
                    is ReadAheadItem.UpgradeParallel -> {
                        output.flush()
                        return item.nextPos
                    }
                    is ReadAheadItem.Error -> {
                        throw item.error
                    }
                    is ReadAheadItem.Eof -> {
                        output.flush()
                        return null
                    }
                }
            }
            return null
        } finally {
            producerCancelled.set(true)
            try { activeCallRef.get()?.cancel() } catch (_: Throwable) {}
            producerFuture.cancel(true)
            queue.clear()
        }
    }
```

### 4.5 `writeResponseHeaders` (`LocalStreamProxyModule.kt:1639-1681`)
```kotlin
    private fun writeResponseHeaders(
        output: OutputStream,
        status: Int,
        contentType: String,
        start: Long,
        endInclusive: Long,
        totalLength: Long,
        contentLength: Long,
        acceptRanges: Boolean = true,
        rawContentRange: String? = null
    ) {
        val statusText = when (status) {
            200 -> "OK"
            206 -> "Partial Content"
            403 -> "Forbidden"
            404 -> "Not Found"
            416 -> "Range Not Satisfiable"
            else -> "Error"
        }
        val sb = StringBuilder(256)
        sb.append("HTTP/1.1 ").append(status).append(' ').append(statusText).append("\r\n")
        sb.append("Content-Type: ").append(contentType).append("\r\n")
        if (acceptRanges) {
            sb.append("Accept-Ranges: bytes\r\n")
        } else {
            sb.append("Accept-Ranges: none\r\n")
        }
        if (status == 206) {
            if (!rawContentRange.isNullOrBlank()) {
                sb.append("Content-Range: ").append(rawContentRange).append("\r\n")
            } else if (endInclusive >= start) {
                val totalPart = if (totalLength > 0) totalLength.toString() else "*"
                sb.append("Content-Range: bytes ").append(start).append('-').append(endInclusive)
                    .append('/').append(totalPart).append("\r\n")
            }
        }
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n")
        }
        sb.append("Connection: close\r\n\r\n")
        output.write(sb.toString().toByteArray(Charsets.US_ASCII))
        output.flush()
    }
```

### 4.6 `streamBoundedChunks` (`LocalStreamProxyModule.kt:1694-1748`)
```kotlin
    private fun streamBoundedChunks(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        cancelled: AtomicBoolean,
        urlState: UrlProbeState? = null,
        onClientWrite: (() -> Unit)? = null
    ) {
        var cursor = startPos
        val buffer = ByteArray(IO_BUFFER_BYTES)
        val flushTracker = BufferedFlushTracker(onClientWrite)
        val chunkCap = urlState?.boundedChunkBytes?.let { minOf(MAX_CHUNK_BYTES.toLong(), it) } ?: MAX_CHUNK_BYTES.toLong()
        while (cursor <= endInclusive && !cancelled.get() && !socket.isClosed) {
            val chunkEnd = minOf(endInclusive, cursor + chunkCap - 1)
            val (targetUrl, targetHeaders) = if (urlState != null) resolveRequestTarget(entry, urlState) else (entry.url to entry.headers)
            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$cursor-$chunkEnd")
            var call = httpClient.newCall(req)
            try {
                var res = call.execute()
                if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && urlState != null && targetUrl != entry.url) {
                    res.close()
                    urlState.resolvedUrl = null
                    call = httpClient.newCall(buildUpstreamRequest(entry.url, entry.headers, "GET", "bytes=$cursor-$chunkEnd"))
                    res = call.execute()
                }
                res.use { activeRes ->
                    if (activeRes.code != 206) {
                        throw IOException("Bounded range chunk failed with status ${activeRes.code}")
                    }
                    if (urlState != null) rememberResolvedUrl(entry, urlState, activeRes)
                    val stream = activeRes.body?.byteStream() ?: throw IOException("Empty bounded chunk body")
                    var remainingInChunk = chunkEnd - cursor + 1
                    while (remainingInChunk > 0 && !cancelled.get() && !socket.isClosed) {
                        val toRead = minOf(remainingInChunk, buffer.size.toLong()).toInt()
                        val read = stream.read(buffer, 0, toRead)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                        cursor += read
                        remainingInChunk -= read
                    }
                    if (remainingInChunk > 0) {
                        throw IOException("Bounded chunk truncated early")
                    }
                }
            } catch (e: IOException) {
                cancelled.set(true)
                try { call.cancel() } catch (_: Throwable) {}
                throw e
            }
        }
        output.flush()
    }
```

### 4.7 `streamParallelChunks` & `fetchChunkBytes` (`LocalStreamProxyModule.kt:1853-2004`)
```kotlin
    private fun streamParallelChunks(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        startPos: Long,
        endInclusive: Long,
        urlState: UrlProbeState,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean? = null,
        deliveredPos: AtomicLong? = null,
        socketWriteFailed: AtomicBoolean? = null,
        onBeforeFirstWrite: (() -> Unit)? = null,
        onClientWrite: (() -> Unit)? = null
    ) {
        if (startPos > endInclusive) return
        deliveredPos?.set(startPos)
        val inFlightCalls = ConcurrentHashMap.newKeySet<Call>()
        val futures = ArrayDeque<Future<ByteArray>>()
        var nextChunkStart = startPos
        var chunkSize = FIRST_CHUNK_BYTES

        fun isAborted(): Boolean =
            cancelled.get() || (parentCancelled?.get() == true) || socket.isClosed || socket.isOutputShutdown

        fun submitNextChunk() {
            if (isAborted() || nextChunkStart > endInclusive) return
            val cStart = nextChunkStart
            val cEnd = minOf(endInclusive, cStart + chunkSize - 1)
            nextChunkStart = cEnd + 1
            chunkSize = minOf(MAX_CHUNK_BYTES, chunkSize * 2)

            val fut = workerExecutor.submit(Callable {
                fetchChunkBytes(entry, cStart, cEnd, cancelled, parentCancelled, inFlightCalls, urlState)
            })
            futures.addLast(fut)
        }

        try {
            // Start conservatively (up to 2 workers) so rapid seeks never flood upstream CDNs
            // with concurrent Range bursts before the first chunk succeeds.
            val hostKeyUrl = resolveRequestTarget(entry, urlState).first
            val initialConcurrency = maxOf(1, minOf(2, hostLimitFor(hostKeyUrl).get()))
            for (i in 0 until initialConcurrency) {
                submitNextChunk()
            }
            var firstWriteDone = false
            while (futures.isNotEmpty() && !isAborted()) {
                val fut = futures.removeFirst()
                var bytes: ByteArray? = null
                while (!isAborted()) {
                    try {
                        bytes = fut.get(250, TimeUnit.MILLISECONDS)
                        break
                    } catch (_: TimeoutException) {
                        // Poll cancellation every 250ms so superseded seeks cancel promptly.
                    }
                }
                if (bytes == null || isAborted()) break
                try {
                    if (!firstWriteDone) {
                        firstWriteDone = true
                        onBeforeFirstWrite?.invoke()
                    }
                    output.write(bytes)
                    onClientWrite?.invoke()
                    output.flush()
                    deliveredPos?.addAndGet(bytes.size.toLong())
                } catch (writeErr: IOException) {
                    socketWriteFailed?.set(true)
                    throw writeErr
                }
                // Keep sliding window topped up only while host hasn't been throttled to 1
                val limit = maxOf(1, hostLimitFor(resolveRequestTarget(entry, urlState).first).get())
                while (futures.size < limit && nextChunkStart <= endInclusive) {
                    submitNextChunk()
                }
            }
            try {
                output.flush()
            } catch (writeErr: IOException) {
                socketWriteFailed?.set(true)
                throw writeErr
            }
        } catch (t: Throwable) {
            cancelled.set(true)
            throw t
        } finally {
            cancelled.set(true)
            inFlightCalls.forEach { try { it.cancel() } catch (_: Throwable) {} }
            futures.forEach { try { it.cancel(true) } catch (_: Throwable) {} }
        }
    }

    private fun fetchChunkBytes(
        entry: StreamEntry,
        start: Long,
        end: Long,
        cancelled: AtomicBoolean,
        parentCancelled: AtomicBoolean?,
        inFlightCalls: MutableSet<Call>,
        urlState: UrlProbeState
    ): ByteArray {
        val expectedLen = (end - start + 1).toInt()
        var lastErr: IOException? = null
        fun isReqCancelled(): Boolean = cancelled.get() || (parentCancelled?.get() == true)
        for (attempt in 1..MAX_CHUNK_ATTEMPTS) {
            if (isReqCancelled()) throw IOException("Proxy request cancelled")
            val (targetUrl, targetHeaders) = resolveRequestTarget(entry, urlState)
            val req = buildUpstreamRequest(targetUrl, targetHeaders, "GET", "bytes=$start-$end")
            val call = parallelHttpClient.newCall(req)
            inFlightCalls.add(call)
            try {
                call.execute().use { res ->
                    if ((res.code == 401 || res.code == 403 || res.code == 404 || res.code == 410) && targetUrl != entry.url) {
                        urlState.resolvedUrl = null
                        throw IOException("Resolved CDN URL rejected (${res.code}), retrying origin")
                    }
                    if (res.code == 429 || res.code == 503 || res.code == 403) {
                        disableParallelForHost(targetUrl, urlState)
                        throw ParallelFallbackException("Upstream rejected parallel chunk (${res.code})")
                    }
                    if (res.code != 206) {
                        if (res.code == 200) {
                            markUnsuitable(urlState)
                        }
                        throw IOException("Unexpected range status ${res.code}")
                    }
                    rememberResolvedUrl(entry, urlState, res)
                    val body = res.body ?: throw IOException("Empty chunk body")
                    val bytes = body.bytes()
                    if (bytes.size < expectedLen) {
                        throw IOException("Truncated chunk: received ${bytes.size} of $expectedLen bytes")
                    }
                    if (bytes.size > expectedLen) {
                        return bytes.copyOfRange(0, expectedLen)
                    }
                    return bytes
                }
            } catch (pfe: ParallelFallbackException) {
                throw pfe
            } catch (e: IOException) {
                lastErr = e
                if (isReqCancelled()) throw e
                if (attempt < MAX_CHUNK_ATTEMPTS) {
                    try { Thread.sleep(250L * attempt) } catch (_: InterruptedException) { throw e }
                }
            } finally {
                inFlightCalls.remove(call)
            }
        }
        throw lastErr ?: IOException("Chunk download failed")
    }
```

### 4.8 `proxyHlsTarget` (`LocalStreamProxyModule.kt:714-776`)
```kotlin
    private fun proxyHlsTarget(
        socket: Socket,
        output: OutputStream,
        entry: StreamEntry,
        targetUrl: String,
        method: String,
        rangeHeader: String?
    ) {
        val headers = buildHlsTargetHeaders(entry, targetUrl)
        var lastIo: IOException? = null
        for (attempt in 1..2) {
            val req = buildUpstreamRequest(targetUrl, headers, method, rangeHeader)
            val call = httpClient.newCall(req)
            try {
                call.execute().use { res ->
                    val status = res.code
                    val ct = res.header("Content-Type") ?: "video/mp2t"
                    if (method == "GET" && status in 200..299 && rangeHeader == null && isHlsManifestResponse(res.request.url, ct)) {
                        serveHlsManifestResponse(output, entry, res)
                        return
                    }
                    val body = res.body
                    val respLen = body?.contentLength() ?: -1L
                    val crHeader = res.header("Content-Range")
                    val acceptRanges = res.header("Accept-Ranges")?.lowercase(Locale.US) == "bytes" || status == 206
                    writeResponseHeaders(
                        output = output,
                        status = status,
                        contentType = ct,
                        start = 0L,
                        endInclusive = -1L,
                        totalLength = -1L,
                        contentLength = respLen,
                        acceptRanges = acceptRanges,
                        rawContentRange = if (status == 206) crHeader else null
                    )
                    if (method == "HEAD" || body == null || status >= 400) {
                        return
                    }
                    val stream = body.byteStream()
                    val buffer = ByteArray(IO_BUFFER_BYTES)
                    val flushTracker = BufferedFlushTracker()
                    while (!socket.isClosed && !socket.isOutputShutdown) {
                        val read = stream.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        flushTracker.writeAndMaybeFlush(output, buffer, read)
                    }
                    output.flush()
                    return
                }
            } catch (ioe: IOException) {
                lastIo = ioe
                try { call.cancel() } catch (_: Throwable) {}
                if (attempt == 1 && !socket.isClosed) {
                    proxyConnectionPool.evictAll()
                    continue
                }
                throw ioe
            }
        }
        if (lastIo != null) throw lastIo
    }
```

---

## 5. Embedded BitTorrent Gateway & WebTorrent Internals

### 5.1 `nodejs-assets/nodejs-project/torrent-gateway.js`

#### `setReadAheadWindow`, `releaseReadAheadWindow`, `clearReadAheadWindow`, `clearHeadTailRanges`, `clearCriticalRange`, `ensureStreamFileSelected` (`torrent-gateway.js:519-652`)
```javascript
const setReadAheadWindow = (session, startPiece, forwardWindow, streamId = '__default__') => {
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !torrent.pieces || !torrent.pieces.length) return;
  const lastPiece = torrent.pieces.length - 1;
  startPiece = Math.max(0, Math.min(startPiece, lastPiece));
  forwardWindow = Math.max(startPiece, Math.min(forwardWindow, lastPiece));
  if (!session._streamWindows) {
    session._streamWindows = new Map();
  }
  const key = streamId || '__default__';
  const prev = session._streamWindows.get(key) || (key === '__default__' ? session._readAheadWindow : null);
  if (prev && prev.from === startPiece && prev.to === forwardWindow) return;
  try {
    session.torrent.select(startPiece, forwardWindow, true);
    const nextWindow = { from: startPiece, to: forwardWindow };
    session._streamWindows.set(key, nextWindow);
    session._readAheadWindow = nextWindow;
  } catch (_) { }
  if (prev) {
    try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
  }
};

const releaseReadAheadWindow = (session, streamId) => {
  if (!session || !streamId || !session._streamWindows) return;
  const prev = session._streamWindows.get(streamId);
  if (!prev) return;
  session._streamWindows.delete(streamId);
  try {
    if (session.torrent && !session.torrent.destroyed) {
      session.torrent.deselect(prev.from, prev.to, true);
    }
  } catch (_) { }
  let latest = null;
  for (const w of session._streamWindows.values()) {
    latest = w;
  }
  session._readAheadWindow = latest;
};

const clearReadAheadWindow = (session) => {
  if (!session) return;
  const windows = [];
  if (session._streamWindows && session._streamWindows.size > 0) {
    for (const w of session._streamWindows.values()) {
      windows.push(w);
    }
    session._streamWindows.clear();
  } else if (session._readAheadWindow) {
    windows.push(session._readAheadWindow);
  }
  session._readAheadWindow = null;
  try {
    if (session.torrent && !session.torrent.destroyed) {
      for (const w of windows) {
        try { session.torrent.deselect(w.from, w.to, true); } catch (_) { }
      }
    }
  } catch (_) { }
};

const clearHeadTailRanges = (session) => {
  const ranges = session && session._headTailRanges;
  if (!Array.isArray(ranges) || ranges.length === 0) return;
  session._headTailRanges = [];
  if (!session.torrent || session.torrent.destroyed) return;
  for (const r of ranges) {
    try { session.torrent.deselect(r.from, r.to, true); } catch (_) { }
  }
};

const clearCriticalRange = (session) => {
  const prev = session && session._criticalRange;
  if (!prev) return;
  session._criticalRange = null;
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !Array.isArray(torrent._critical)) return;
  for (let i = prev.from; i <= prev.to; i += 1) {
    torrent._critical[i] = false;
  }
};

// Select the stream file (whole file, background priority) plus its head/tail
// pieces (MP4 moov / MKV cues) ONCE per file instead of on every Range request.
// Re-running this per request pushed duplicate selections every seek.
const ensureStreamFileSelected = (session, file) => {
  if (!session || !file || session._selectedFile === file) return;
  if (session._selectedFile && session._selectedFile !== file) {
    clearReadAheadWindow(session);
    clearHeadTailRanges(session);
    clearCriticalRange(session);
  }
  // Deselect all OTHER files so WebTorrent focuses bandwidth on the target file only.
  // Then explicitly select the chosen file so its pieces are actively downloaded.
  try {
    if (Array.isArray(session.torrent.files)) {
      session.torrent.files.forEach((f) => {
        if (f && f !== file && typeof f.deselect === 'function') {
          f.deselect();
        }
      });
    }
    if (typeof file.select === 'function') {
      file.select();
    }
  } catch (_) { }

  // Prioritize first and last pieces for fast MOOV atom access
  const pieceLength = session.torrent.pieceLength;
  const headTailRanges = [];
  if (pieceLength && file.length > 0) {
    const startPiece = Math.floor(file.offset / pieceLength);
    const endPiece = Math.ceil((file.offset + file.length) / pieceLength) - 1;
    // Fix [TV-6]: Cap critical pieces at 6 and 8 MB max.
    const MAX_CRITICAL_BYTES = 8 * 1024 * 1024; // 8 MB
    const MAX_CRITICAL_PIECES = 6;
    const twentyMBPieces = Math.min(MAX_CRITICAL_PIECES, Math.ceil(MAX_CRITICAL_BYTES / pieceLength));
    const piecesToSelect = Math.min(twentyMBPieces, endPiece - startPiece + 1);
    try {
      if (startPiece <= endPiece) {
        const headEnd = Math.min(endPiece, startPiece + piecesToSelect - 1);
        session.torrent.select(startPiece, headEnd, true);
        headTailRanges.push({ from: startPiece, to: headEnd });
      }
      if (endPiece >= startPiece + piecesToSelect) {
        const tailStart = Math.max(startPiece, endPiece - piecesToSelect + 1);
        session.torrent.select(tailStart, endPiece, true);
        headTailRanges.push({ from: tailStart, to: endPiece });
      }
    } catch (_) { }
  }
  session._headTailRanges = headTailRanges;
  session._selectedFile = file;
};
```

#### `streamFile` (`torrent-gateway.js:664-911`)
```javascript
const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
  log(`[Gateway] streamFile requested for ${session.infoHash} fileIdx=${fileIdx}`);
  const file = chooseStreamFile(session.torrent, fileIdx);
  if (!file) {
    sendJson(res, 404, { error: 'NO_VIDEO_FILE' }, reqOrigin);
    return;
  }

  // File + head/tail selection happens once per file (see ensureStreamFileSelected).
  ensureStreamFileSelected(session, file);
  const pieceLength = session.torrent.pieceLength;

  touchSession(session);
  session.totalRequests += 1;
  const streamId = `stream_${session.totalRequests}`;
  session.activeStreams += 1;
  let streamFinished = false;
  let isConcurrentProbe = false;
  const finishStream = () => {
    if (streamFinished) return;
    streamFinished = true;
    if (!isConcurrentProbe) {
      releaseReadAheadWindow(session, streamId);
    }
    cleanupStreamSession(session);
  };
  session.lastFile = file;
  session.lastFileIdx = fileIdx;
  session.isPaused = false;

  // Cancel any pending eviction timer: a new stream has started for this session
  if (session._evictTimer) {
    clearTimeout(session._evictTimer);
    session._evictTimer = null;
  }

  try {
    const commonHeaders = withCors({
      'Accept-Ranges': 'bytes',
      'Content-Type': guessContentType(file.name),
      'Cache-Control': 'no-cache, no-store, must-revalidate, no-transform',
      'X-Accel-Buffering': 'no',
      'Connection': 'keep-alive',
      'Keep-Alive': 'timeout=600',
    }, reqOrigin);

    const total = Number(file.length || 0);
    const range = req.headers.range;

    let start = 0;
    let end = total - 1;

    if (range) {
      const clean = String(range).replace(/bytes=/i, '').split(',')[0].trim();
      const dashIdx = clean.indexOf('-');
      const rawStart = dashIdx >= 0 ? clean.slice(0, dashIdx).trim() : clean;
      const rawEnd = dashIdx >= 0 ? clean.slice(dashIdx + 1).trim() : '';

      if (dashIdx < 0 || (rawStart === '' && rawEnd === '')) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }

      if (rawStart === '' && rawEnd !== '') {
        // Suffix byte range: bytes=-N requests the last N bytes
        const suffix = parseInt(rawEnd, 10);
        if (isNaN(suffix) || suffix <= 0 || total <= 0) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        start = Math.max(0, total - suffix);
        end = total - 1;
      } else {
        start = parseInt(rawStart, 10);
        end = rawEnd ? parseInt(rawEnd, 10) : total - 1;
        if (isNaN(start) || start < 0 || (rawEnd && (isNaN(end) || end < 0))) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        if (end >= total) end = total - 1;
      }

      if (start > end || start >= total) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }
    }

    // Mark the first needed piece as critical so the engine fetches it ASAP.
    // Clear prior critical pieces first so rapid seeks don't accumulate stale blocks.
    const globalStart = file.offset + start;
    const firstPiece = pieceLength ? Math.floor(globalStart / pieceLength) : 0;
    const fileEndPiece = pieceLength && file.length > 0
      ? Math.max(firstPiece, Math.ceil((file.offset + file.length) / pieceLength) - 1)
      : firstPiece;
    const rangeLen = end - start + 1;
    const isSmallOrTailProbe = Boolean(range) && (
      rangeLen <= 4 * 1024 * 1024 ||
      (total > 16 * 1024 * 1024 && start >= total - 8 * 1024 * 1024 && session.activeStreams > 1)
    );
    const hasActivePrimaryWindow = Boolean(
      session._readAheadWindow ||
      (session._streamWindows && session._streamWindows.size > 0)
    );
    isConcurrentProbe = isSmallOrTailProbe && hasActivePrimaryWindow;

    if (isConcurrentProbe) {
      try {
        session.torrent.critical(firstPiece, Math.min(fileEndPiece, firstPiece + 2));
      } catch (_) { }
    } else {
      // Fix [TV-6]: cap critical pieces at 6 max. numCritical used to be 12 which
      // at 4 MB pieceLength = 48 MB burst priority, stalling large-file streams on TV.
      const numCritical = pieceLength ? Math.min(IS_TV_DEVICE ? 6 : 8, Math.ceil((8 * 1024 * 1024) / pieceLength)) : 4;
      const critEnd = Math.min(fileEndPiece, firstPiece + numCritical);
      clearCriticalRange(session);
      try {
        session.torrent.critical(firstPiece, critEnd);
        session._criticalRange = { from: firstPiece, to: critEnd };
      } catch (_) { }
      if (pieceLength) {
        const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
        // Prioritize a forward sliding window (up to 64 pieces on mobile / 25 on TV)
        // so consecutive playback buffer pieces arrive cleanly in sequence.
        const forwardWindow = Math.min(rangeEndPiece, firstPiece + (IS_TV_DEVICE ? 25 : 64));
        setReadAheadWindow(session, firstPiece, forwardWindow, streamId);
        if (session._streamWindows && session._streamWindows.has('__default__')) {
          releaseReadAheadWindow(session, '__default__');
        }
        session._lastRangeStartPiece = firstPiece;
      }
    }

    // Send HTTP response headers IMMEDIATELY so the media player (VLC, etc.) does
    // not timeout waiting for a response and trigger a playback error.  The socket
    // stays open while we wait for the first verified piece; the player will simply
    // buffer until data starts flowing.
    if (range) {
      const chunkSize = end - start + 1;
      log(`[Gateway] serving range start=${start} end=${end} chunk=${chunkSize}`);
      res.writeHead(206, withCors({
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': chunkSize,
      }, reqOrigin));
    } else {
      log('[Gateway] serving full file');
      res.writeHead(200, withCors({
        ...commonHeaders,
        'Content-Length': total,
      }, reqOrigin));
    }

    // Wait up to 12 s for the first piece to be verified AND present on disk.
    // Resolves immediately if the client aborts/closes the Range request.
    await new Promise((resolve) => {
      const WAIT_MS = 12000;
      const deadline = Date.now() + WAIT_MS;
      const isLargeFile = file.length > 2 * 1024 * 1024 * 1024;
      const POLL_INTERVAL = (IS_TV_DEVICE || isLargeFile) ? 300 : 120;
      let timer = null;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        req.removeListener('aborted', finish);
        req.removeListener('close', finish);
        res.removeListener('close', finish);
        resolve();
      };

      req.once('aborted', finish);
      req.once('close', finish);
      res.once('close', finish);

      const check = () => {
        if (settled || req.destroyed || res.destroyed || req.aborted) { finish(); return; }
        try {
          const bf = session.torrent && session.torrent.bitfield;
          if (bf && typeof bf.get === 'function' && bf.get(firstPiece)) {
            finish();
            return;
          }
        } catch (_) { /* bitfield not ready yet */ }
        if (Date.now() >= deadline) { finish(); return; }
        timer = setTimeout(check, POLL_INTERVAL);
      };
      check();
    });

    if (req.destroyed || res.destroyed || req.aborted) {
      finishStream();
      return;
    }

    const destroyReadStream = (stream) => {
      try {
        if (stream && typeof stream.destroy === 'function' && !stream.destroyed) {
          stream.destroy();
        }
      } catch (_) { }
    };

    const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
    if (pieceLength && !isConcurrentProbe) {
      let streamedBytes = 0;
      let currentWindowStartPiece = firstPiece;
      const windowSize = IS_TV_DEVICE ? 25 : 64;
      const stepThreshold = Math.max(2, Math.floor(windowSize / 4));
      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
      stream.on('data', (chunk) => {
        if (!chunk || !chunk.length) return;
        streamedBytes += chunk.length;
        const currentPiece = Math.floor((globalStart + streamedBytes) / pieceLength);
        if (currentPiece >= currentWindowStartPiece + stepThreshold) {
          currentWindowStartPiece = currentPiece;
          session._lastRangeStartPiece = currentPiece;
          setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);
        }
      });
    }
    req.once('aborted', () => destroyReadStream(stream));
    req.once('close', () => destroyReadStream(stream));
    res.once('close', () => destroyReadStream(stream));
    pump(stream, res, (error) => {
      if (error && error.message !== 'premature close') {
        log(`[Gateway] stream pump error (${range ? 'range' : 'full'}): ${(error && error.message) || error}`);
      }
      finishStream();
    });
  } catch (streamErr) {
    finishStream();
    throw streamErr;
  }
};
```

### 5.2 WebTorrent Internals (`nodejs-assets/nodejs-project/node_modules/webtorrent/lib/`)

- Note on `lib/selections.js`: **Not found** in `nodejs-assets/nodejs-project/node_modules/webtorrent/lib/` (directory contents: `conn-pool.js`, `file-stream.js`, `file.js`, `peer.js`, `rarity-map.js`, `server.js`, `torrent.js`, `utp.js`, `webconn.js`, `worker-server.js`, `worker.js`).

#### `Torrent.prototype.select`, `deselect`, `critical` (`webtorrent/lib/torrent.js:971-1021`)
```javascript
  select (start, end, priority, notify) {
    if (this.destroyed) throw new Error('torrent is destroyed')

    if (start < 0 || end < start || this.pieces.length <= end) {
      throw new Error(`invalid selection ${start} : ${end}`)
    }
    priority = Number(priority) || 0

    this._debug('select %s-%s (priority %s)', start, end, priority)

    this._selections.push({
      from: start,
      to: end,
      offset: 0,
      priority,
      notify: notify || noop
    })

    this._selections.sort((a, b) => b.priority - a.priority)

    this._updateSelections()
  }

  deselect (start, end, priority) {
    if (this.destroyed) throw new Error('torrent is destroyed')

    priority = Number(priority) || 0
    this._debug('deselect %s-%s (priority %s)', start, end, priority)

    for (let i = 0; i < this._selections.length; ++i) {
      const s = this._selections[i]
      if (s.from === start && s.to === end && s.priority === priority) {
        this._selections.splice(i, 1)
        break
      }
    }

    this._updateSelections()
  }

  critical (start, end) {
    if (this.destroyed) throw new Error('torrent is destroyed')

    this._debug('critical %s-%s', start, end)

    for (let i = start; i <= end; ++i) {
      this._critical[i] = true
    }

    this._updateSelections()
  }
```

#### `Torrent.prototype._updateSelections`, `_gcSelections`, `_updateInterest`, `_update`, `_updateWire` (`webtorrent/lib/torrent.js:1240-1506`)
```javascript
  _updateSelections () {
    if (!this.ready || this.destroyed) return

    queueMicrotask(() => {
      this._gcSelections()
    })
    this._updateInterest()
    this._update()
  }

  /**
   * Garbage collect selections with respect to the store's current state.
   */
  _gcSelections () {
    for (let i = 0; i < this._selections.length; ++i) {
      const s = this._selections[i]
      const oldOffset = s.offset

      // check for newly downloaded pieces in selection
      while (this.bitfield.get(s.from + s.offset) && s.from + s.offset < s.to) {
        s.offset += 1
      }

      if (oldOffset !== s.offset) s.notify()
      if (s.to !== s.from + s.offset) continue
      if (!this.bitfield.get(s.from + s.offset)) continue

      this._selections.splice(i, 1) // remove fully downloaded selection
      i -= 1 // decrement i to offset splice

      s.notify()
      this._updateInterest()
    }

    if (!this._selections.length) this.emit('idle')
  }

  /**
   * Update interested status for all peers.
   */
  _updateInterest () {
    const prev = this._amInterested
    this._amInterested = !!this._selections.length

    this.wires.forEach(wire => this._updateWireInterest(wire))

    if (prev === this._amInterested) return
    if (this._amInterested) this.emit('interested')
    else this.emit('uninterested')
  }

  _updateWireInterest (wire) {
    let interested = false
    for (let index = 0; index < this.pieces.length; ++index) {
      if (this.pieces[index] && wire.peerPieces.get(index)) {
        interested = true
        break
      }
    }

    if (interested) wire.interested()
    else wire.uninterested()
  }

  /**
   * Heartbeat to update all peers and their requests.
   */
  _update () {
    if (this.destroyed) return

    // update wires in random order for better request distribution
    const ite = randomIterate(this.wires)
    let wire
    while ((wire = ite())) {
      this._updateWireWrapper(wire)
    }
  }

  _updateWireWrapper (wire) {
    const self = this

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => { self._updateWire(wire) }, { timeout: 250 })
    } else {
      self._updateWire(wire)
    }
  }

  /**
   * Attempts to update a peer's requests
   */
  _updateWire (wire) {
    if (wire.destroyed) return false
    // to allow function hoisting
    const self = this

    const minOutstandingRequests = getBlockPipelineLength(wire, PIPELINE_MIN_DURATION)
    if (wire.requests.length >= minOutstandingRequests) return
    const maxOutstandingRequests = getBlockPipelineLength(wire, PIPELINE_MAX_DURATION)

    if (wire.peerChoking) {
      if (wire.hasFast && wire.peerAllowedFastSet.length > 0 &&
        !this._hasMorePieces(wire.peerAllowedFastSet.length - 1)) {
        requestAllowedFastSet()
      }
      return
    }

    if (!wire.downloaded) return validateWire()

    trySelectWire(false) || trySelectWire(true)

    function requestAllowedFastSet () {
      if (wire.requests.length >= maxOutstandingRequests) return false

      for (const piece of wire.peerAllowedFastSet) {
        if (wire.peerPieces.get(piece) && !self.bitfield.get(piece)) {
          while (self._request(wire, piece, false) &&
            wire.requests.length < maxOutstandingRequests) {
            // body intentionally empty
            // request all non-reserved blocks in this piece
          }
        }

        if (wire.requests.length < maxOutstandingRequests) continue

        return true
      }

      return false
    }

    function genPieceFilterFunc (start, end, tried, rank) {
      return i => i >= start && i <= end && !(i in tried) && wire.peerPieces.get(i) && (!rank || rank(i))
    }

    // TODO: Do we need both validateWire and trySelectWire?
    function validateWire () {
      if (wire.requests.length) return

      let i = self._selections.length
      while (i--) {
        const next = self._selections[i]
        let piece
        if (self.strategy === 'rarest') {
          const start = next.from + next.offset
          const end = next.to
          const len = end - start + 1
          const tried = {}
          let tries = 0
          const filter = genPieceFilterFunc(start, end, tried)

          while (tries < len) {
            piece = self._rarityMap.getRarestPiece(filter)
            if (piece < 0) break
            if (self._request(wire, piece, false)) return
            tried[piece] = true
            tries += 1
          }
        } else {
          for (piece = next.to; piece >= next.from + next.offset; --piece) {
            if (!wire.peerPieces.get(piece)) continue
            if (self._request(wire, piece, false)) return
          }
        }
      }

      // TODO: wire failed to validate as useful; should we close it?
      // probably not, since 'have' and 'bitfield' messages might be coming
    }

    function speedRanker () {
      const speed = wire.downloadSpeed() || 1
      if (speed > SPEED_THRESHOLD) return () => true

      const secs = Math.max(1, wire.requests.length) * Piece.BLOCK_LENGTH / speed
      let tries = 10
      let ptr = 0

      return index => {
        if (!tries || self.bitfield.get(index)) return true

        let missing = self.pieces[index].missing

        for (; ptr < self.wires.length; ptr++) {
          const otherWire = self.wires[ptr]
          const otherSpeed = otherWire.downloadSpeed()

          if (otherSpeed < SPEED_THRESHOLD) continue
          if (otherSpeed <= speed) continue
          if (!otherWire.peerPieces.get(index)) continue
          if ((missing -= otherSpeed * secs) > 0) continue

          tries--
          return false
        }

        return true
      }
    }

    function shufflePriority (i) {
      let last = i
      for (let j = i; j < self._selections.length && self._selections[j].priority; j++) {
        last = j
      }
      const tmp = self._selections[i]
      self._selections[i] = self._selections[last]
      self._selections[last] = tmp
    }

    function trySelectWire (hotswap) {
      if (wire.requests.length >= maxOutstandingRequests) return true
      const rank = speedRanker()

      for (let i = 0; i < self._selections.length; i++) {
        const next = self._selections[i]

        let piece
        if (self.strategy === 'rarest') {
          const start = next.from + next.offset
          const end = next.to
          const len = end - start + 1
          const tried = {}
          let tries = 0
          const filter = genPieceFilterFunc(start, end, tried, rank)

          while (tries < len) {
            piece = self._rarityMap.getRarestPiece(filter)
            if (piece < 0) break

            while (self._request(wire, piece, self._critical[piece] || hotswap) &&
              wire.requests.length < maxOutstandingRequests) {
              // body intentionally empty
              // request all non-reserved blocks in this piece
            }

            if (wire.requests.length < maxOutstandingRequests) {
              tried[piece] = true
              tries++
              continue
            }

            if (next.priority) shufflePriority(i)
            return true
          }
        } else {
          for (piece = next.from + next.offset; piece <= next.to; piece++) {
            if (!wire.peerPieces.get(piece) || !rank(piece)) continue

            while (self._request(wire, piece, self._critical[piece] || hotswap) &&
              wire.requests.length < maxOutstandingRequests) {
              // body intentionally empty
              // request all non-reserved blocks in piece
            }

            if (wire.requests.length < maxOutstandingRequests) continue

            if (next.priority) shufflePriority(i)
            return true
          }
        }
      }

      return false
    }
  }
```

#### `FileStream` (`webtorrent/lib/file-stream.js:1-103`)
```javascript
const { Readable } = require('streamx')
const debugFactory = require('debug')

const debug = debugFactory('webtorrent:file-stream')

/**
 * Readable stream of a torrent file
 *
 * @param {File} file
 * @param {Object} opts
 * @param {number} opts.start stream slice of file, starting from this byte (inclusive)
 * @param {number} opts.end stream slice of file, ending with this byte (inclusive)
 */
class FileStream extends Readable {
  constructor (file, opts) {
    super(opts ?? {})

    this._torrent = file._torrent

    const start = (opts && opts.start) || 0
    const end = (opts && opts.end && opts.end < file.length)
      ? opts.end
      : file.length - 1

    const pieceLength = file._torrent.pieceLength

    this._startPiece = (start + file.offset) / pieceLength | 0
    this._endPiece = (end + file.offset) / pieceLength | 0

    this._piece = this._startPiece
    this._offset = (start + file.offset) - (this._startPiece * pieceLength)

    this._missing = end - start + 1
    this._reading = false
    this._notifying = false
    this._criticalLength = Math.min((1024 * 1024 / pieceLength) | 0, 2)

    this._torrent.select(this._startPiece, this._endPiece, true, () => {
      this._notify()
    })
  }

  _read (cb) {
    if (this._reading) return
    this._reading = true
    this._notify(cb)
  }

  _notify (cb = () => {}) {
    if (!this._reading || this._missing === 0) return cb()
    if (!this._torrent.bitfield.get(this._piece)) {
      cb()
      return this._torrent.critical(this._piece, this._piece + this._criticalLength)
    }

    if (this._notifying) return cb()
    this._notifying = true

    if (this._torrent.destroyed) return this.destroy(new Error('Torrent removed'))

    const p = this._piece

    const getOpts = {}
    // Specify length for the last piece in case it is zero-padded
    if (p === this._torrent.pieces.length - 1) {
      getOpts.length = this._torrent.lastPieceLength
    }
    this._torrent.store.get(p, getOpts, (err, buffer) => {
      this._notifying = false
      if (this.destroyed) return
      debug('read %s (length %s) (err %s)', p, buffer && buffer.length, err && err.message)

      if (err) return this.destroy(err)

      if (this._offset) {
        buffer = buffer.slice(this._offset)
        this._offset = 0
      }

      if (this._missing < buffer.length) {
        buffer = buffer.slice(0, this._missing)
      }
      this._missing -= buffer.length

      debug('pushing buffer of length %s', buffer.length)
      this._reading = false
      this.push(buffer)

      if (this._missing === 0) this.push(null)
      cb()
    })
    this._piece += 1
  }

  _destroy (cb, err) {
    if (!this._torrent.destroyed) {
      this._torrent.deselect(this._startPiece, this._endPiece, true)
    }
    cb(err)
  }
}

module.exports = FileStream
```

#### Specific Check: Does `setReadAheadWindow` (`torrent.select(...)` BEFORE `torrent.deselect(prev.from, prev.to, true)`) delete `[startPiece .. prev.to]`?
- **No — in `webtorrent@1.9.7` (`torrent.js:994-1009`), `deselect` does NOT delete `[startPiece .. prev.to]` from the new selection object:**
  - `this._selections` stores individual objects `{ from, to, offset, priority, notify }`.
  - `Torrent.prototype.deselect(start, end, priority)` (`torrent.js:1000-1006`) checks exact equality (`s.from === start && s.to === end && s.priority === priority`) and splices out only the single matching `prev` object (`break`).
  - Because `setReadAheadWindow` (`torrent-gateway.js:530`) returns early when `prev.from === startPiece && prev.to === forwardWindow`, the newly pushed `{ from: startPiece, to: forwardWindow, priority: 1 }` entry has distinct bounds and survives `deselect(prev.from, prev.to, true)`.
- **However, the ordering still triggers redundant work:** calling `select()` first (`532`) runs `_updateSelections()` -> `_update()` while `prev` is still in `_selections`, and `deselect()` (`538`) immediately runs `_updateSelections()` -> `_update()` a second time.

---

## 6. Initial Post-Seek Root-Cause Red Flags

### 6.1 JS Player / Seek State Machine
1. **`SEEK_BUFFER_GRACE_MS` (`450 ms`) & `PROGRESS_LIVENESS_WINDOW_MS` (`1400 ms`) vs `stallInterval` `2500 ms` spinner trigger (`src/screens/player/playerHelpers.js:22, 24-25`; `src/screens/PlayerScreen.js:3538-3564, 4437-4455`):**
   - `POST_SEEK_STALL_COOLDOWN_MS` (`12000 ms`) only suppresses `handleResumeStall(false)` at `PlayerScreen.js:4457`. It does **not** suppress `setIsBuffering(true)` in `stallInterval` (`PlayerScreen.js:4450-4454`) once `stalledDurationMs >= 2500`, and `onVlcBuffer` arms `BUFFERING_DEBOUNCE_MS` (`1500 ms`) as soon as `sinceLastSeekMs >= 450 ms` (`PlayerScreen.js:3539-3564`) and `sinceProgressMs >= 1400 ms` (`playerHelpers.js:940-952`). After `--input-fast-seek` lands on a keyframe with an almost empty `--network-caching` buffer (`2500-3500 ms` on loopback), every 1.4–2.5s stall waiting on the next chunk/piece surfaces the loading spinner.
2. **Timeline scrub > 4 px pauses & unpauses VLC and triggers `/api/resume` (`src/screens/PlayerScreen.js:5632-5635, 5692-5703, 2379-2381`):**
   - `onTimelineResponderMove` calls `setIsPlaying(false)` -> `<VlcPlayer paused={true} />` -> `mMediaPlayer.pause()` (`ReactVlcPlayerView.java:712`), and `finishTimelineGesture` flips `isPlaying` back to `true`, which triggers `resumeGatewaySession(safeUrl)` (`/api/resume`) via `useEffect` (`PlayerScreen.js:2379-2381`), restarts `stallInterval` (`4411`), and toggles `setStreamingWifiLock` (`7369`).
3. **`initialSeekDoneRef` / `savedPositionRef` vs `manualSeekPerformedRef` mismatch (`src/screens/PlayerScreen.js:3111-3139, 4358-4369, 4607-4610, 4965-4968`):**
   - `seekBy` and `seekTo` set `manualSeekPerformedRef.current = true`, but leave `initialSeekDoneRef.current` unchanged and do not clear `savedPositionRef.current`; `onVlcLoad` (`3111`) does not check `!manualSeekPerformedRef.current`. Conversely, `handleResumeStall` remounts (`4358-4385`) without resetting `manualSeekPerformedRef.current = false`, disabling `onVlcPlaying:2999` and `onVlcProgress:3247,3289` resume retries if `onVlcLoad` fires with `dur === 0`.

### 6.2 Native VLC Seek / `--input-fast-seek`
1. **Fast keyframe seeking (`fast=true` + `--input-fast-seek`) starts decoding before buffer headroom is rebuilt (`src/screens/player/playerHelpers.js:75, 89, 117-123`; `ReactVlcPlayerView.java:582-590`):**
   - `setPosition` calls `mMediaPlayer.setTime(targetTimeMs, true)` with `--input-fast-seek` enabled and reduced loopback caching (`--network-caching=2500` proxy / `3000` gateway on mobile; `3500` on TV; `--prefetch-buffer-size=8192` / `--prefetch-read-size=524288` on proxy). Starting playback immediately at the snapped keyframe with near-zero post-seek buffer depth makes libVLC hit `Buffering (< 100%)` repeatedly whenever upstream chunk/piece latency exceeds ~2.5s.
2. **250 ms `updateVideoInfo()` polling on UI thread (`ReactVlcPlayerView.java:183-221, 1032-1118`):**
   - `setProgressUpdateRunnable()` queries `getAudioTracks()`, `getSpuTracks()`, and `getCurrentVideoTrack()` on the main thread every `250 ms` (`VLCPlayer.js:241`), and any hash change re-emits `EVENT_ON_LOAD` (`onVlcLoad`).

### 6.3 Android `LocalStreamProxyModule.kt` (HTTP/Debrid/HLS Post-Seek)
1. **Post-seek fast-path bypasses the 16 MB read-ahead queue (`LocalStreamProxyModule.kt:1034-1117, 1345`):**
   - At `0:00`, `urlState.parallel` and `urlState.requiresBoundedRanges` are `false`, so playback runs through **`streamSingleWithReadAhead`** (`1393-1637`), which maintains an async **16 MB `LinkedBlockingQueue` (`128 * 128 KB`)** decoupled from VLC backpressure.
   - Once `urlState.parallel` becomes `true` (e.g., after a slow read window at `1554-1556` -> `1345`), **every post-seek `Range: bytes=X-` request** enters the early fast-path (`1047-1092`) into **`streamParallelChunks`**, completely skipping the 16 MB read-ahead queue.
2. **`streamParallelChunks` + `fetchChunkBytes` buffers whole 2 MB chunks with `body.bytes()` and head-of-line blocks (`LocalStreamProxyModule.kt:79, 1853-2004`):**
   - `chunkSize` ramps `256 KB -> 512 KB -> 1 MB -> 2 MB` (`MAX_CHUNK_BYTES = 2 * 1024 * 1024`), `initialConcurrency` is capped at `minOf(2, hostLimitFor(...))` (`1894`), and `fetchChunkBytes:1982` calls **`body.bytes()`** — holding the entire 2 MB chunk in memory before returning a single byte to VLC. If any single worker stalls (or retries up to `4` times with `250ms * attempt` sleep at `1996-1998`), `futures.removeFirst()` (`1900`) blocks all output to VLC every 2 MB chunk boundary.
3. **`streamBoundedChunks` does synchronous blocking `call.execute()` with zero read-ahead (`LocalStreamProxyModule.kt:1094-1116, 1694-1748`):**
   - When `urlState.requiresBoundedRanges == true` (set at `1190` or `1277`), post-seek requests hit the fast-path (`1094-1116`) into **`streamBoundedChunks`**, which has **no producer thread and no queue** — after every `boundedChunkBytes` (up to `2 MB`), it stalls output to VLC while executing a synchronous `httpClient.newCall(req).execute()` round-trip.
4. **Old pre-seek `streamSingleWithReadAhead` producer lingers until `queue` fills (`16 MB`) or `activeLargeStreams` prunes (`LocalStreamProxyModule.kt:71-72, 966-990, 1412-1422, 1607-1612`):**
   - `socket.isClosed` only becomes `true` when the proxy closes the socket locally, not when VLC closes its peer half while `queue.poll(250ms)` is waiting on an empty queue (`1607-1612`). The old producer thread continues downloading up to 16 MB or competes for CDN connection slots (`activeLargeStreams` allows up to `MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 3`, and `STALE_LARGE_STREAM_NANOS = 2_000_000_000L` can also cancel a paused/full primary stream after just 2s if a new large open-ended Range request arrives).
5. **HLS post-seek pool eviction & zero segment prefetch (`LocalStreamProxyModule.kt:714-776, 1678`):**
   - `writeResponseHeaders` always sends `Connection: close` (`1678`), `proxyHlsTarget` fetches segments synchronously one-by-one with no next-segment read-ahead, and any single segment `IOException` triggers `proxyConnectionPool.evictAll()` (`769`), tearing down all pooled upstream connections.

### 6.4 Embedded Torrent Gateway + WebTorrent `select/deselect` (Torrent Post-Seek)
1. **Forward seeks start streaming after ONLY 1 verified piece (`firstPiece`), with zero pre-seek cushion (`torrent-gateway.js:827-865`):**
   - Normal playback from `0:00` benefits from prewarm + initial overlay warm-up (`15–20+` pieces queued ahead). After a forward seek to `firstPiece = P`, `streamFile` unblocks the instant `bf.get(firstPiece)` is `true` (`856`) — just 1 piece (typically 1–4 MB = ~1–3s of video), while `P+1, P+2, ...` are not yet downloaded. `FileStream._notify()` (`file-stream.js:51-54`) reads strictly sequentially (`this._piece += 1`) and stalls the HTTP response every time the next piece is still in flight on a slower peer.
2. **`FileStream` pushes an unbounded `priority: 1` selection `[P .. fileEndPiece]` that competes with `setReadAheadWindow` via `shufflePriority()` (`file-stream.js:38`; `torrent-gateway.js:643-647, 797, 880`; `torrent.js:1441-1500`):**
   - `streamFile` calls `setReadAheadWindow(session, firstPiece, forwardWindow, streamId)` (`priority: 1`) AND `file.createReadStream({ start, end })`, whose `FileStream` constructor (`file-stream.js:38`) pushes a **second** `priority: 1` selection `[this._startPiece .. this._endPiece]` spanning to the end of the file, while `ensureStreamFileSelected` (`643-647`) also left `tailStart .. endPiece` at `priority: 1` (`headTailRanges`).
   - Whenever any wire fills `maxOutstandingRequests`, `trySelectWire` (`torrent.js:1483, 1498`) invokes `shufflePriority(i)`, rotating `priority: 1` selections round-robin — causing peers to spend bandwidth on `tail` or unfiltered `FileStream` pieces instead of keeping `[currentPiece .. currentPiece + windowSize]` sequentially filled.
3. **`torrent.deselect()` does NOT cancel already-pipelined pre-seek block requests on peer wires (`torrent.js:994-1009, 1336-1337, 1654`):**
   - When seeking forward, `deselect` removes the old selection from `this._selections`, but `_updateWire` (`torrent.js:1337`) returns early whenever `wire.requests.length >= minOutstandingRequests`, and existing `wire.request(...)` calls for old pre-seek pieces are never cancelled. Peers finish their old block pipelines before picking up `firstPiece..forwardWindow`.
4. **Unbounded `torrent._critical[i] = true` leaks across seeks & triggers duplicate endgame block requests (`torrent-gateway.js:590-599, 778-781`; `file-stream.js:51-54`; `torrent.js:1011-1021, 1490`):**
   - `clearCriticalRange` (`590-599`) only clears `session._criticalRange`. Every missing piece encountered by `FileStream._notify()` (`file-stream.js:53`) and every `isConcurrentProbe` (`torrent-gateway.js:780`) calls `torrent.critical(...)` without recording it in `session._criticalRange`. Those `_critical[i]` flags stay `true` permanently and pass `hotswap = true` into `self._request(wire, piece, true)` (`torrent.js:1490`), wasting pipeline slots on duplicate block requests for stale pieces.
5. **Dual `priority: 1` windows on `/api/resume` (`streamId = '__default__'`) + `validateWire()` requesting from file end (`torrent-gateway.js:1351`; `torrent.js:1348, 1400`):**
   - `PlayerScreen.js:2380` / `4263` calls `resumeGatewaySession(safeUrl)` -> `/api/resume`, where `torrent-gateway.js:1351` calls `setReadAheadWindow(session, startPiece, forwardWindow)` without `streamId` (`'__default__'`). If this runs after `streamFile` starts, `'__default__'` creates a second persistent `priority: 1` window that `finishStream` (`686`) never releases. Meanwhile, newly connected peers with `!wire.downloaded` hit `validateWire()` (`torrent.js:1348, 1400-1404`), which walks `self._selections` backward from `next.to` (`fileEndPiece`) on `file.select()` (`priority: 0`).
