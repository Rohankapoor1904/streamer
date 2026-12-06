/**
 * Regression suite: +10s forward / rewind "stuck loop" and sticky spinner.
 *
 * 1. Gateway must keep ONE read-ahead window per session (WebTorrent serves
 *    same-priority selections round-robin, so stale pre-seek / file-start
 *    windows used to starve the playhead after every seek).
 * 2. Torrent stalls must not trigger a seek "nudge" (it rewound to the
 *    previous keyframe and re-starved -> back 2-3 s, play 2-3 s, repeat).
 * 3. The spinner must clear from progress liveness even while a seek is
 *    still settling (audio + video playing but loader visible).
 */
const {
  _setReadAheadWindowForTests: setReadAheadWindow,
  _firstMissingPieceForTests: firstMissingPiece,
} = require('../../nodejs-assets/nodejs-project/torrent-gateway');
const { readPlayerSource } = require('../helpers/readPlayerSource');
const fs = require('fs');
const path = require('path');

const makeTorrent = (pieces = 1000, have = []) => {
  const selections = [];
  const haveSet = new Set(have);
  return {
    destroyed: false,
    pieces: new Array(pieces).fill({}),
    bitfield: { get: (i) => haveSet.has(i) },
    selections,
    select(from, to, priority) {
      selections.push({ from, to, priority: Number(priority) || 0 });
    },
    deselect(from, to, priority) {
      const p = Number(priority) || 0;
      const idx = selections.findIndex((s) => s.from === from && s.to === to && s.priority === p);
      if (idx >= 0) selections.splice(idx, 1);
    },
  };
};

describe('Seek stall loop: gateway read-ahead window', () => {
  test('moving the window after a seek removes the stale pre-seek window', () => {
    const torrent = makeTorrent();
    const session = { torrent };
    setReadAheadWindow(session, 100, 145);
    setReadAheadWindow(session, 110, 155); // +10s seek
    setReadAheadWindow(session, 120, 165); // another seek
    expect(torrent.selections).toEqual([{ from: 120, to: 165, priority: 1 }]);
  });

  test('repeated identical window requests (resume pings) do not stack selections', () => {
    const torrent = makeTorrent();
    const session = { torrent };
    for (let i = 0; i < 10; i += 1) setReadAheadWindow(session, 0, 50);
    expect(torrent.selections).toHaveLength(1);
  });

  test('window is clamped to the torrent piece range', () => {
    const torrent = makeTorrent(60);
    const session = { torrent };
    setReadAheadWindow(session, 40, 500);
    expect(torrent.selections).toEqual([{ from: 40, to: 59, priority: 1 }]);
  });

  test('firstMissingPiece skips already-verified pieces to the download frontier', () => {
    const torrent = makeTorrent(100, [10, 11, 12, 13]);
    expect(firstMissingPiece(torrent, 10, 99)).toBe(14);
    expect(firstMissingPiece(torrent, 20, 99)).toBe(20);
  });
});

describe('Seek stall loop: player recovery & spinner', () => {
  const src = readPlayerSource();

  test('torrent gateway stalls wait for data instead of seek-nudging', () => {
    const start = src.indexOf('const handleResumeStall = useCallback');
    const body = src.slice(start, src.indexOf('const startResumeStallWatchdog', start));
    const gatewayBranch = body.indexOf('if (!forceFullRemount && isGatewayStream)');
    const nudgeBranch = body.indexOf('// Step 1: Soft seek nudge');
    expect(gatewayBranch).toBeGreaterThan(-1);
    expect(nudgeBranch).toBeGreaterThan(gatewayBranch);
    const gatewaySlice = body.slice(gatewayBranch, nudgeBranch);
    expect(gatewaySlice).not.toContain('.seek(');
    expect(gatewaySlice).toContain('handleResumeStall(true)');
  });

  test('gateway /api/resume is only pinged on a paused -> playing transition', () => {
    expect(src).toContain('const prevIsPlayingForGatewayRef = useRef(isPlaying);');
    expect(src).toMatch(/if \(!wasPlaying\) \{\s*resumeGatewaySession\(safeUrl\)/);
  });

  test('spinner liveness check runs before the seek early-returns in onVlcProgress', () => {
    const start = src.indexOf('const onVlcProgress = useCallback');
    const body = src.slice(start, src.indexOf('const onVlcBuffer = useCallback', start));
    const liveness = body.indexOf('liveProgressStreakRef.current >= 2');
    const pendingReturn = body.indexOf('if (pendingSeekTimerRef.current !== null) {');
    const seekingReturn = body.indexOf('if (isSeekingRef.current) {');
    expect(liveness).toBeGreaterThan(-1);
    expect(liveness).toBeLessThan(pendingReturn);
    expect(liveness).toBeLessThan(seekingReturn);
  });

  test('post-seek cooldown blocks recovery but not the stall spinner', () => {
    expect(src).toContain('const inPostSeekCooldown = shouldSuppressStallRecovery(');
    expect(src).toContain('if (!inPostSeekCooldown && stalledDurationMs >= 4500 && !resumeStallWatchdogRef.current)');
  });
});

describe('Next episode, zoom & provider speed fixes', () => {
  const src = readPlayerSource();
  const em = fs.readFileSync(path.join(__dirname, '../../src/utils/ExtensionManager.js'), 'utf8');

  test('switching episodes forces the new episode to start from 0:00', () => {
    expect(src).toContain('forceStartFromZeroKeyRef.current = `${targetS}:${targetE}`;');
    const load = src.slice(src.indexOf('const loadSavedProgress = async () => {'));
    const guard = load.indexOf('forceStartFromZeroKeyRef.current === epKey');
    const lookup = load.indexOf('ContinueWatching.getSavedProgress(');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(lookup);
  });

  test('auto-save is skipped while the next episode is resolving', () => {
    expect(src).toContain('if (routeId && !isResolvingNextEpRef.current && ct > 5');
  });

  test('pinch zoom is clamped to 1x-3x and wraps the video surface', () => {
    expect(src).toMatch(/clamp\(pinchStartScaleRef\.current \* \(pinchDist \/ Math\.max\(1, pinchStartDistRef\.current\)\), 1, 3\)/);
    expect(src).toContain('transform: [{ scale: zoomScaleAnim }]');
  });

  test('bottom control row spreads buttons evenly inside a count-based width', () => {
    const m = src.match(/bottomMenuRow:\s*\{([\s\S]*?)\}/);
    expect(m[1]).toContain("justifyContent: 'space-evenly'");
    expect(m[1]).not.toContain("justifyContent: 'space-between'");
    expect(src).toContain('const rowMaxWidth = Math.max(360, visibleButtonCount * 118);');
  });

  test('zoom pill updates in place instead of re-popping', () => {
    expect(src).toContain("{ live: true, hideAfterMs: 1200 }");
    expect(src).toContain('if (!(live && isQuickToastVisibleRef.current)) {');
  });

  test('provider search fans out to all providers without shortening any timeout', () => {
    expect(em).toContain('const PHASE1_CONCURRENCY = 16;');
    expect(em).toContain('const PHASE1_POSTS_TIMEOUT_MS = 25000;');
    expect(em).not.toContain('PHASE1_FALLBACK_TIMEOUT_MS');
    // getStream keeps its full 40 s budget
    expect(em).toMatch(/providerManager\.getStream\([\s\S]*?\),\s*40000,/);
    // Transport/timeout/403/5xx errors skip remaining query variants instead of burning 3x retries
    expect(em).toContain('if (isTransportOrHttpAbortError(e)) break;');
  });

  test('streams are emitted progressively per server and episode lists load in parallel', () => {
    expect(em).toContain('const onPartial = onStreamFound');
    expect(em).toContain('const partial = mapToUi(enriched);');
    expect(em).toContain('const validMapped = mapToUi(resolvedStreams);');
    expect(em).toContain('seasonTargetLists = await Promise.all(activeSeasons.map(collectSeason));');
  });

  test('every server target is resolved, best quality first', () => {
    expect(em).toContain('let targetPhases = [streamTargets];');
    expect(em).toContain('const activeTargets = targetPhases[phaseIdx];');
    expect(em).not.toContain('streamTargets.slice(0, 10)');
    expect(em).toContain("const QUALITY_RANK = { '4k': 0, '1080p': 1, '720p': 2, '480p': 3, '360p': 4 };");
  });

  test('provider tap no longer waits on the TMDB lookup (addons only)', () => {
    const sl = fs.readFileSync(path.join(__dirname, '../../src/screens/StreamListScreen.js'), 'utf8');
    expect(sl).toContain("if (source.isAddon && !String(effectiveStreamId).startsWith('tt')) {");
    expect(sl).toContain('onPartialStreams,');
  });
});

describe('Provider sandbox transport speed', () => {
  const { sandboxBridge } = require('../../src/lib/sandbox/sandboxBridge');
  const { bytesToBase64, base64ToBytes } = require('../../src/lib/sandbox/base64');

  test('frames are injected as a JSON string literal (no base64) and round-trip exactly', () => {
    const scripts = [];
    sandboxBridge.register((script) => scripts.push(script), () => {});
    sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));
    const message = { type: 'rpc-result', token: 't1', id: 1, result: { body: 'a "q" \\ </script> \u2028\u2029 🎬' } };
    sandboxBridge.post(message);
    const script = scripts[scripts.length - 1];
    expect(script.startsWith('window.__sandboxReceive("')).toBe(true);
    expect(script).not.toMatch(/[\u2028\u2029]/);
    const literal = script.slice('window.__sandboxReceive('.length, script.lastIndexOf(');true;'));
    const frame = JSON.parse(literal);
    expect(frame.trim().startsWith('{')).toBe(true);
    expect(JSON.parse(frame)).toEqual(message);
    sandboxBridge.unregister();
  });

  test('fast base64 path is byte-exact', () => {
    const bytes = new Uint8Array(20000).map((_, i) => (i * 37) % 256);
    const enc = bytesToBase64(bytes);
    expect(enc).toBe(Buffer.from(bytes).toString('base64'));
    expect(Array.from(base64ToBytes(enc))).toEqual(Array.from(bytes));
  });

  test('sandbox document keeps a warm worker pool (fresh worker per invoke)', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../../src/lib/sandbox/runtime/sandboxDocument.ts'), 'utf8');
    const gen = fs.readFileSync(path.join(__dirname, '../../src/lib/sandbox/generated/sandboxRuntime.generated.js'), 'utf8');
    expect(doc).toContain('const WARM_POOL_SIZE = 3;');
    expect(gen).toMatch(/([A-Za-z_$][\w$]*)=3,([A-Za-z_$][\w$]*)=\[\].*for\(;\2\.length<(?:3|\1);?\)\2\.push\(/);
  });
});

describe('Remembered provider + resolution & fast next episode', () => {
  const src = readPlayerSource();
  const em = fs.readFileSync(path.join(__dirname, '../../src/utils/ExtensionManager.js'), 'utf8');
  const cw = fs.readFileSync(path.join(__dirname, '../../src/utils/continueWatching.js'), 'utf8');
  const { pickPreferredStream, qualityBucket } = require('../../src/utils/playbackQuality');

  test('pickPreferredStream keeps server + resolution, then resolution, then first', () => {
    const streams = [
      { server: 'GDrive', quality: '720p', url: 'a' },
      { server: 'HubCloud', quality: '480p', url: 'b' },
      { server: 'HubCloud', quality: '1080p', url: 'c' },
      { server: 'GDrive', quality: '1080p', url: 'd' },
    ];
    expect(pickPreferredStream(streams, { server: 'HubCloud', quality: '1080p' }).url).toBe('c');
    expect(pickPreferredStream(streams, { server: 'Unknown', quality: 'FHD' }).url).toBe('c');
    expect(pickPreferredStream(streams, null).url).toBe('a');
    expect(qualityBucket('Movie 2160p HDR')).toBe('2160');
  });

  test('next episode uses the remembered choice and the fast preferred path', () => {
    expect(src).toContain('const topStream = pickPreferredStream(foundStreams, preferredStream) || foundStreams[0];');
    expect(src).toContain('fastPreferred: true,');
    expect(src).toContain('const ensureStreamId = async () => {');
  });

  test('stream refresh (expired link / resume) keeps provider + resolution', () => {
    expect(src).toContain('const topStream = pickPreferredStream(freshStreams, preferredStream) || freshStreams[0];');
    expect(src).toContain('setSelectedStreamIndex(topIndex);');
  });

  test('continue watching passes the remembered quality + server to the player', () => {
    expect(cw).toContain('quality: item.quality || undefined,');
    expect(cw).toContain('server: item.server || undefined,');
  });

  test('extension manager: fast preferred phases, no partial caching, server field, preferred provider first', () => {
    expect(em).toContain("const fastQ = meta?.fastPreferred ? qualityKeyOf(meta?.preferredQuality || meta?.quality) : '';");
    expect(em).toContain('if (streamResults.length > 0 && !streamResults._partial) {');
    expect(em).toContain('server: serverLabel,');
    expect(em).toContain('if (preferredProviderKey && v === preferredProviderKey) return -1;');
  });
});

describe('Navigation smoothness', () => {
  const nav = fs.readFileSync(path.join(__dirname, '../../src/navigation/AppNavigator.js'), 'utf8');
  const settings = fs.readFileSync(path.join(__dirname, '../../src/screens/SettingsScreen.js'), 'utf8');
  test('secondary tabs are lazy-mounted on demand, frozen when hidden, and animate in', () => {
    expect(nav).toContain("const SettingsTab = makeTabScreen(() => require('../screens/SettingsScreen').default);");
    expect(nav).toContain("const AddonsTab = makeTabScreen(() => require('../screens/AddonsScreen').default);");
    expect(nav).toContain('lazy: true,');
    expect(nav).toContain('freezeOnBlur: true,');
    expect(nav).toContain("animation: 'none'");
  });
  test('settings focus work is deferred until after the transition', () => {
    expect(settings).toContain('const task = InteractionManager.runAfterInteractions(() => {');
  });
});

describe('Calibrated theme palettes', () => {
  const { getTheme, ACCENT_PALETTES } = require('../../src/styles/theme');
  test('every accent has dark + light tones and modes use them', () => {
    Object.values(ACCENT_PALETTES).forEach((p) => {
      expect(p.tones.dark).toMatch(/^#[0-9A-F]{6}$/i);
      expect(p.tones.light).toMatch(/^#[0-9A-F]{6}$/i);
      expect(getTheme({ mode: 'dark', accent: p.id }).colors.primary).toBe(p.tones.dark);
      expect(getTheme({ mode: 'pureBlack', accent: p.id }).colors.primary).toBe(p.tones.dark);
      expect(getTheme({ mode: 'light', accent: p.id }).colors.primary).toBe(p.tones.light);
    });
  });
  test('text on accent fills always keeps at least 3:1 contrast', () => {
    const { contrastRatio } = require('../../src/styles/theme');
    ['dark', 'pureBlack', 'light'].forEach((mode) => {
      Object.keys(ACCENT_PALETTES).forEach((accent) => {
        const c = getTheme({ mode, accent }).colors;
        expect(contrastRatio(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(3);
      });
    });
  });

  test('AMOLED keeps true black but avoids pure-white text', () => {
    const oled = getTheme({ mode: 'pureBlack', accent: 'violet' });
    expect(oled.colors.background).toBe('#000000');
    expect(oled.colors.text).not.toBe('#FFFFFF');
    expect(getTheme({ mode: 'dark' }).colors.background).toBe('#07090E');
  });
});
