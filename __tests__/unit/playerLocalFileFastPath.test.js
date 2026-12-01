const fs = require('fs');
const path = require('path');
const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('Player Local File Fast Path (isLocalFile)', () => {
  const src = readPlayerSource();
  const completedSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/CompletedScreen.js'), 'utf8');
  const librarySrc = fs.readFileSync(path.join(__dirname, '../../src/screens/LibraryScreen.js'), 'utf8');
  const homeSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/HomeScreen.js'), 'utf8');

  test('PlayerScreen derives isLocalFile and isLocalFileRef from route.params?.isLocalFile with fileUri/local URI fallback', () => {
    expect(src).toContain('route.params?.isLocalFile || route.params?.fileUri');
    expect(src).toContain("safeUrl.startsWith('file://')");
    expect(src).toContain('const isLocalFileRef = useRef(isLocalFile);');
  });

  test('PlayerScreen uses isLocalFileRef to shorten overlay fallback timers', () => {
    expect(src).toContain('const loadFallbackMs = isLocalFileRef.current');
    expect(src).toContain('const progressFallbackMs = isLocalFileRef.current');
    expect(src).toContain('? 1200');
    expect(src).toContain('? 1500');
  });

  test('PlayerScreen skips the first initial buffering event and uses a shorter debounce for local files while keeping stall detection', () => {
    expect(src).toContain('if (isLocalFileRef.current && !localInitialBufferSkippedRef.current) {');
    expect(src).toContain('localInitialBufferSkippedRef.current = true;');
    expect(src).toContain('const bufferingDebounceMs = isLocalFileRef.current ? 180 : BUFFERING_DEBOUNCE_MS;');
    expect(src).toContain('}, bufferingDebounceMs);');
    expect(src).toContain('shouldShowMidPlayBuffering({');
  });

  test('CompletedScreen, LibraryScreen, and HomeScreen still pass isLocalFile: true to Player', () => {
    expect(completedSrc).toContain('isLocalFile: true,');
    expect(librarySrc).toContain('isLocalFile: true,');
    expect(homeSrc).toContain('isLocalFile: true,');
  });
});
