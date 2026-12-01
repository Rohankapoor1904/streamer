const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('Player Deep Inspection Fixes', () => {
  const src = readPlayerSource();

  test('resume seeks and handlePlayFromBeginning arm the seek guard so pre-seek ticks do not snap back', () => {
    expect(src).toContain('const armSeekGuard = useCallback((targetSec, startSec = 0) => {');
    expect(src).toContain('armSeekGuard(pos, 0);');
    expect(src).toContain('armSeekGuard(targetPos, 0);');
    expect(src).toContain('armSeekGuard(0, seekPositionRef.current || lastProgressTimeRef.current || 0);');
  });

  test('external subtitle remount preserves current playback position before VlcPlayer remounts', () => {
    expect(src).toContain('const prevExternalSubRef = useRef(externalSubtitleUri);');
    expect(src).toContain('savedPositionRef.current = resumePos;');
  });

  test('TV left D-pad ripple animates doubleTapLeftAnim back to 0', () => {
    expect(src).toContain('Animated.timing(doubleTapLeftAnim, { toValue: 1, duration: 180, useNativeDriver: true }),');
    expect(src).toContain('Animated.timing(doubleTapLeftAnim, { toValue: 0, duration: 300, useNativeDriver: true }),');
  });

  test('BottomMenuRow does not receive inline arrow props that defeat React.memo', () => {
    expect(src).not.toContain('onSleepOpen={() => setSleepModalOpen(true)}');
  });

  test('togglePlayPause reads isPlayingRef without side effects inside setIsPlaying updater', () => {
    expect(src).toContain('const isPlayingRef = useRef(isPlaying);');
    expect(src).toContain('const next = !isPlayingRef.current;');
    expect(src).toContain('setIsPlaying(next);');
  });

  test('seekBy returns boolean and double-tap / burst buttons guard feedback on seekBy', () => {
    expect(src).toContain('if (!seekBy(delta, false)) return;');
    expect(src).toContain('if (!seekBy(-SEEK_STEP_S)) return;');
    expect(src).toContain('if (!seekBy(SEEK_STEP_S)) return;');
  });

  test('handleNavigateToStreamList stops playback and sets isClosingRef before exit fade', () => {
    const start = src.indexOf('const handleNavigateToStreamList = useCallback');
    const body = src.slice(start, start + 300);
    expect(body).toContain('isClosingRef.current = true;');
    expect(body).toContain('setIsPlaying(false);');
  });
});
