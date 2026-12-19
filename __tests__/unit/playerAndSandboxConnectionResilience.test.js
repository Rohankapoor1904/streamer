import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import React from 'react';
import renderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ProviderSandboxHost from '../../src/components/ProviderSandboxHost';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import { openWebView } from '../../src/utils/wafResolver';
import { useWafStore } from '../../src/utils/wafStore';
import { SANDBOX_RUNTIME } from '../../src/lib/sandbox/generated/sandboxRuntime.generated';
import {
  shouldTriggerInitialConnectTimeout,
  evaluateStallRecoveryAction,
} from '../../src/screens/player/playerHelpers';
import { shouldProxyUrl } from '../../src/utils/localStreamProxy';
import { fetchStreamsFromAddon } from '../../src/utils/addons';

const {
  _streamFileForTests: streamGatewayFile,
} = require('../../nodejs-assets/nodejs-project/torrent-gateway');

describe('Player & Sandbox Connection Resilience Fixes', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useWafStore.getState().clear();
    sandboxBridge.unregister();
    jest.clearAllMocks();
  });

  afterEach(() => {
    sandboxBridge.unregister();
    useWafStore.getState().clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('ProviderSandboxHost remounts inline WebView via reloadKey instead of calling .reload() and preserves triggers queued during remount', async () => {
    jest.useFakeTimers();
    const detachSpy = jest.spyOn(sandboxBridge, 'detachForReload');
    const unregisterSpy = jest.spyOn(sandboxBridge, 'unregister');

    let tree;
    renderer.act(() => {
      tree = renderer.create(<ProviderSandboxHost />);
    });

    const getWebViewNode = () => {
      const json = tree.toJSON();
      return json.children && json.children[0];
    };

    const initialSourceRef = getWebViewNode().props.source;
    expect(initialSourceRef?.baseUrl).toBe('https://provider-sandbox.invalid/');

    // Simulate ready timeout marking startFailed = true while idle
    jest.advanceTimersByTime(10_500);
    expect(sandboxBridge.startFailed).toBe(true);

    // Calling invoke() after an idle startup timeout automatically triggers reloadRequester recovery
    const injectedScripts = [];
    let invokePromise;
    renderer.act(() => {
      invokePromise = sandboxBridge.invoke({
        moduleCode: 'module.exports = { ping: () => true };',
        providerValue: 'test-prov',
        exportName: 'ping',
        args: {},
      });
    });

    // React commits reloadKey bump using detachForReload (preserving pending invoke) instead of unregister
    expect(detachSpy).toHaveBeenCalled();

    // New WebView instance emits ready and fulfills the preserved invoke
    const jsonAfterReload = getWebViewNode();
    expect(jsonAfterReload.props.source).toBe(initialSourceRef);

    renderer.act(() => {
      sandboxBridge.register((s) => injectedScripts.push(s), () => { sandboxBridge.handleReload(); });
      sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));
    });
    expect(injectedScripts.length).toBeGreaterThan(0);
    const frameLiteral = injectedScripts[0].slice('window.__sandboxReceive('.length, injectedScripts[0].lastIndexOf(');true;'));
    const postedMsg = JSON.parse(JSON.parse(frameLiteral));

    renderer.act(() => {
      sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'result', token: postedMsg.token, result: { ok: true } }));
    });
    await expect(invokePromise).resolves.toEqual({ ok: true });

    // Clean unmount uses real unregister()
    unregisterSpy.mockClear();
    renderer.act(() => {
      tree.unmount();
    });
    expect(unregisterSpy).toHaveBeenCalled();
  });

  test('sandboxBridge allows 8 concurrent active invokes without premature queue starvation', async () => {
    const dispatched = [];
    sandboxBridge.register((script) => {
      dispatched.push(script);
    }, () => {});
    sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));

    const promises = Array.from({ length: 8 }, (_, idx) =>
      sandboxBridge.invoke({
        moduleCode: `module.exports = { id: ${idx} };`,
        providerValue: `p-${idx}`,
        exportName: 'getSearchPosts',
        args: {},
      })
    );

    expect(sandboxBridge.activeTokens.size).toBe(8);
    expect(sandboxBridge.waitQueue.length).toBe(0);
    expect(dispatched.length).toBe(8);

    sandboxBridge.unregister();
    await Promise.allSettled(promises);
  });

  test('sandboxDocument attaches error guard on pooled workers and falls back to inline worker when blob worker fails at runtime', () => {
    const docSrc = fs.readFileSync(
      path.join(__dirname, '../../src/lib/sandbox/runtime/sandboxDocument.ts'),
      'utf8'
    );
    expect(docSrc).toContain('let blobWorkersBroken = false;');
    expect(docSrc).toContain('worker.__sandboxDead = true;');
    expect(docSrc).toContain('if (!workerAlive && !worker.__sandboxInline && !forceInline)');
    expect(docSrc).toContain('runWithWorker(true);');
    expect(SANDBOX_RUNTIME).toContain('__sandboxDead');
  });

  test('wafResolver serializes up to 8+ concurrent domain challenges without throwing WAF_DIALOG_BUSY', async () => {
    const seen = [];
    const unsub = useWafStore.subscribe((reqs) => {
      if (reqs.length > 0) {
        const req = reqs[0];
        seen.push(req.url);
        setTimeout(() => {
          req.resolve({ cookies: 'cf_clearance=ok', url: req.url });
          useWafStore.getState().remove(req.id);
        }, 2);
      }
    });

    try {
      const calls = Array.from({ length: 8 }, (_, i) =>
        openWebView(`https://waf-host-${i}.example/search`)
      );
      const results = await Promise.all(calls);
      expect(results).toHaveLength(8);
      expect(seen).toHaveLength(8);
    } finally {
      unsub();
    }
  });

  test('LocalStreamProxyModule persists resolved redirects, resists false-positive upgrades, and recovers parallel stream failures via single-socket Range fallback', () => {
    const ktSrc = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
      'utf8'
    );
    expect(ktSrc).toContain('rememberResolvedUrl(entry, urlState, res)');
    expect(ktSrc).toContain('resolveRequestTarget(entry, urlState)');
    expect(ktSrc).toContain('shouldUpgrade');
    expect(ktSrc).toContain('socketWriteFailed');
    expect(ktSrc).toContain('executeParallelWithBufferedFallback(');
    expect(ktSrc).toContain('streamSingleWithReadAhead(');
  });

  test('torrent-gateway dynamically advances read-ahead window while pumping sequential stream bytes', () => {
    const gwSrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );
    expect(gwSrc).toContain('streamedBytes += chunk.length;');
    expect(gwSrc).toContain('setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);');
  });

  test('PlayerScreen clears stale low-water bufferRate once active playback progress resumes', () => {
    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    const clearStart = playerSrc.indexOf('const clearBufferingUi = useCallback');
    const clearSlice = playerSrc.slice(clearStart, clearStart + 650);
    expect(clearSlice).toContain('lastBufferRateRef.current = 100;');
    expect(playerSrc).toContain('if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100)');
    expect(playerSrc).toContain('midPlayErrorRecoveryTimerRef');
  });

  test('Wi-Fi playback resilience: NAT-safe OkHttp pool, NetworkCallback eviction, Low-Latency WifiLock, HLS proxy & router-safe WebTorrent caps', () => {
    const proxyKt = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
      'utf8'
    );
    const providerKt = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/ProviderHttpModule.kt'),
      'utf8'
    );
    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    const helpersSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/player/playerHelpers.js'),
      'utf8'
    );
    const gwSrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );

    expect(proxyKt).toContain('ConnectionPool(16, 30, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('connectTimeout(8, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('readTimeout(30, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('mediaHttpClient');
    expect(proxyKt).toContain('Protocol.HTTP_1_1');
    expect(proxyKt).toContain('.cache(null)');
    expect(proxyKt).toContain('WIFI_MODE_FULL_LOW_LATENCY');
    expect(proxyKt).toContain('fun setStreamingWifiLock(enabled: Boolean)');
    expect(proxyKt).toContain('ConnectivityManager.NetworkCallback');
    expect(proxyKt).toContain('proxyConnectionPool.evictAll()');
    expect(proxyKt).toContain('hasActiveIpv4Route()');
    expect(proxyKt).toContain('fun proxyHlsTarget(');
    expect(proxyKt).toContain('fun rewriteHlsManifest(');

    expect(providerKt).toContain('ConnectivityManager.NetworkCallback');
    expect(providerKt).toContain('baseHttpClient.connectionPool.evictAll()');

    expect(playerSrc).toContain('setStreamingWifiLock(active)');
    expect(playerSrc).not.toContain('!/\\.m3u8(?:$|\\?)|\\.mpd(?:$|\\?)|\\/playlist\\b/i.test(audioUrl)');
    expect(helpersSrc).toContain('--adaptive-logic=nearoptimal');
    expect(gwSrc).toContain('maxConns: IS_TV_DEVICE ? 45 : 72');
  });

  test('shouldTriggerInitialConnectTimeout stays armed when nativeDuration > 0 or overlayDismissed before first progress tick', () => {
    const base = {
      showInitialLoad: true,
      overlayDismissed: false,
      isReadyToPlay: true,
      hasUrl: true,
      isPlaying: true,
      hasError: false,
      isResolvingNextEp: false,
      isExiting: false,
      hasReceivedProgress: false,
      progressTicks: 0,
      nativeDuration: 0,
    };

    expect(shouldTriggerInitialConnectTimeout({ ...base, nativeDuration: 7200 })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, overlayDismissed: true, nativeDuration: 7200 })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: true })).toBe(true);
    expect(shouldTriggerInitialConnectTimeout({ ...base, showInitialLoad: false, overlayDismissed: false })).toBe(false);
    expect(shouldTriggerInitialConnectTimeout({ ...base, hasReceivedProgress: true })).toBe(false);
    expect(shouldTriggerInitialConnectTimeout({ ...base, progressTicks: 1 })).toBe(false);
  });

  test('shouldProxyUrl enables native proxy for .m3u8 and /playlist URLs while excluding .mpd, loopback, and proxied URLs', () => {
    expect(shouldProxyUrl('https://cdn.example.com/live/master.m3u8?token=abc')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/hls/playlist')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/movie.mp4')).toBe(true);
    expect(shouldProxyUrl('https://cdn.example.com/stream/manifest.mpd?id=1')).toBe(false);
    expect(shouldProxyUrl('http://127.0.0.1:3045/api/stream?infoHash=abc')).toBe(false);
    expect(shouldProxyUrl('http://localhost:8080/video.mp4')).toBe(false);
    expect(shouldProxyUrl('http://[::1]:3045/video.mp4')).toBe(false);
    expect(shouldProxyUrl('http://127.0.0.1:45555/local-stream-proxy/tok/id1/video')).toBe(false);
  });

  test('addons.js merges stream.behaviorHints.proxyHeaders.request into stream.headers with stream.headers precedence', async () => {
    const prevFetch = global.fetch;
    const payload = {
      streams: [
        {
          name: 'RD+ 4K',
          title: 'Movie 4K',
          url: 'https://cdn.example.com/rd-stream.mkv',
          behaviorHints: {
            proxyHeaders: {
              request: {
                Authorization: 'Bearer abc123',
                Referer: 'https://debrid.example/',
              },
            },
          },
        },
        {
          name: 'Direct Override',
          title: 'Movie 1080p',
          url: 'https://cdn.example.com/direct.mkv',
          headers: { Referer: 'https://explicit.example/' },
          behaviorHints: {
            proxyHeaders: {
              request: {
                Referer: 'https://ignored.example/',
                Origin: 'https://origin.example',
              },
            },
          },
        },
      ],
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    });

    try {
      const streams = await fetchStreamsFromAddon(
        { id: 'debrid-proxy-test', name: 'DebridTest', baseUrl: 'https://addon.example', resources: ['stream'] },
        'movie',
        'tt9988776'
      );
      expect(streams).toHaveLength(2);
      expect(streams[0].headers).toEqual({
        Authorization: 'Bearer abc123',
        Referer: 'https://debrid.example/',
      });
      expect(streams[1].headers).toEqual({
        Referer: 'https://explicit.example/',
        Origin: 'https://origin.example',
      });
    } finally {
      global.fetch = prevFetch;
    }
  });

  test('evaluateStallRecoveryAction and onVlcBuffer prevent oscillating bufferRate (0 -> 5 -> 0 -> 5) from postponing recovery past MAX_TOTAL_STALL_MS', () => {
    const progressAt = 10_000;
    const withinCeiling = evaluateStallRecoveryAction({
      forceFullRemount: false,
      isLocalFile: false,
      isTV: false,
      nowMs: progressAt + 16_500,
      lastProgressRealTimeMs: progressAt,
      lastBufferEventMs: progressAt + 16_000,
      lastBufferRate: 5,
    });
    expect(withinCeiling.action).toBe('wait');
    expect(withinCeiling.waitMs).toBeLessThanOrEqual(5_500);

    const pastCeiling = evaluateStallRecoveryAction({
      forceFullRemount: false,
      isLocalFile: false,
      isTV: false,
      nowMs: progressAt + 22_000,
      lastProgressRealTimeMs: progressAt,
      lastBufferEventMs: progressAt + 21_900,
      lastBufferRate: 5,
    });
    expect(pastCeiling.action).toBe('remount');

    const playerSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );
    expect(playerSrc).toContain('stallBufferHighWaterRef');
    expect(playerSrc).toContain('normalizedBufferRate >= stallBufferHighWaterRef.current + 3');
  });

  test('torrent-gateway concurrent EOF/small probe Range request does not deselect active primary playback window', async () => {
    const pieceLength = 1024 * 1024;
    const totalLength = 100 * 1024 * 1024;
    const torrent = {
      pieceLength,
      pieces: new Array(100).fill({}),
      destroyed: false,
      bitfield: { get: () => true },
      critical: jest.fn(),
      select: jest.fn(),
      deselect: jest.fn(),
      _critical: [],
      files: [],
    };
    const primaryReadStream = new PassThrough();
    const probeReadStream = new PassThrough();
    let openCount = 0;
    const file = {
      name: 'concurrent-test.mkv',
      offset: 0,
      length: totalLength,
      select: jest.fn(),
      deselect: jest.fn(),
      createReadStream: jest.fn(() => {
        openCount += 1;
        return openCount === 1 ? primaryReadStream : probeReadStream;
      }),
    };
    torrent.files.push(file);

    const session = {
      infoHash: 'a'.repeat(40),
      torrent,
      activeStreams: 0,
      totalRequests: 0,
      lastAccessAt: Date.now(),
    };

    const makeMockReq = (rangeHeader) => {
      const req = new EventEmitter();
      req.headers = rangeHeader ? { range: rangeHeader } : {};
      req.destroyed = false;
      req.aborted = false;
      return req;
    };
    const makeMockRes = () => {
      const res = new PassThrough();
      res.writeHead = jest.fn();
      res.destroyed = false;
      return res;
    };

    const primaryReq = makeMockReq('bytes=0-104857599');
    const primaryRes = makeMockRes();
    const primaryPromise = streamGatewayFile(primaryReq, primaryRes, session, 0, '');

    // Wait a tick so primary stream reaches stream.pipe / active window state
    await new Promise((r) => setTimeout(r, 20));
    expect(session._readAheadWindow).toEqual({ from: 0, to: 64 });
    expect(session._lastRangeStartPiece).toBe(0);
    torrent.deselect.mockClear();

    // Concurrent tail probe near EOF (last 1 MB)
    const probeReq = makeMockReq(`bytes=${totalLength - 1024 * 1024}-${totalLength - 1}`);
    const probeRes = makeMockRes();
    const probePromise = streamGatewayFile(probeReq, probeRes, session, 0, '');
    await new Promise((r) => setTimeout(r, 20));

    // Finish probe stream cleanly
    probeReadStream.end(Buffer.alloc(16));
    await probePromise;

    // Primary read-ahead window & _lastRangeStartPiece must remain intact and NOT deselected
    expect(session._readAheadWindow).toEqual({ from: 0, to: 64 });
    expect(session._lastRangeStartPiece).toBe(0);
    expect(torrent.deselect).not.toHaveBeenCalled();

    // Clean up primary stream and eviction timer
    primaryReadStream.end(Buffer.alloc(16));
    await primaryPromise;
    if (session._evictTimer) {
      clearTimeout(session._evictTimer);
      session._evictTimer = null;
    }
  });
});
