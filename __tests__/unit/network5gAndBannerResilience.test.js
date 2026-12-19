import fs from 'fs';
import path from 'path';
import React from 'react';
import renderer from 'react-test-renderer';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import { buildHeroImageCandidates, useImageRetry } from '../../src/utils/useImageRetry';

const ROOT = path.resolve(__dirname, '..', '..');

describe('5G Network, Sandbox, Banner & Player Resilience Fixes', () => {
  beforeEach(() => {
    sandboxBridge.unregister();
    jest.clearAllMocks();
  });

  afterEach(() => {
    sandboxBridge.unregister();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('NetworkResilienceHelper, MainApplication, ProviderHttpModule, and LocalStreamProxyModule enforce 5G/CGNAT/464XLAT resilience', () => {
    const helperKt = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'NetworkResilienceHelper.kt'),
      'utf8',
    );
    const mainAppKt = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'MainApplication.kt'),
      'utf8',
    );
    const providerKt = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'ProviderHttpModule.kt'),
      'utf8',
    );
    const proxyKt = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'LocalStreamProxyModule.kt'),
      'utf8',
    );

    // Adaptive 464XLAT/IPv4-first + RFC 8305 Happy Eyeballs warmHostFamily, singleton DiskLruCache,
    // no aggressive HTTP/2 pingInterval disconnects, and IP-change-filtered eviction
    expect(helperKt).toContain('fun isClatIpv4Address(');
    expect(helperKt).toContain('fun warmHostFamily(');
    expect(helperKt).toContain('fun isWifiTransportActive(');
    expect(helperKt).toContain('fun hasNativeIpv4Route(');
    expect(helperKt).toContain('lp.routes');
    expect(helperKt).toContain('class NetworkChangeFilter(');
    expect(helperKt).toContain('shouldEvictOnLinkPropertiesChanged(');
    expect(helperKt).toContain('fun createEventListenerFactory(');
    expect(helperKt).toContain('rnSharedCache');
    expect(helperKt).toContain('installReactNativeHttpFactory(');
    expect(helperKt).toContain('installGlideHttpClient(');
    expect(helperKt).toContain('ConnectionPool(16, 45, TimeUnit.SECONDS)');
    expect(helperKt).not.toContain('.pingInterval(');

    // MainApplication wires RN OkHttpClientFactory + Glide OkHttpClient
    expect(mainAppKt).toContain('NetworkResilienceHelper.installReactNativeHttpFactory(this)');
    expect(mainAppKt).toContain('NetworkResilienceHelper.installGlideHttpClient(this)');

    // ProviderHttpModule avoids 3-min CGNAT stale pools, warms dual-stack family, and uses NetworkChangeFilter
    expect(providerKt).toContain('ConnectionPool(16, 30, TimeUnit.SECONDS)');
    expect(providerKt).not.toContain('.pingInterval(');
    expect(providerKt).toContain('NetworkResilienceHelper.warmHostFamily(');
    expect(providerKt).toContain('NetworkResilienceHelper.orderAddressesForNetwork(');
    expect(providerKt).toContain('NetworkResilienceHelper.createNetworkChangeFilter(');
    expect(providerKt).toContain('shouldEvictOnLinkPropertiesChanged(');

    // LocalStreamProxyModule: 32 MB byte-bounded read-ahead, 4s/8s media timeouts, host-level parallel learning,
    // 4 MB parallel chunks, bounded-range parallel support, buffered fallback, and Wi-Fi-only lock
    expect(proxyKt).toContain('.cache(null)');
    expect(proxyKt).toContain('private val mediaHttpClient: OkHttpClient by lazy');
    expect(proxyKt).toContain('.connectTimeout(4, TimeUnit.SECONDS)');
    expect(proxyKt).toContain('.readTimeout(8, TimeUnit.SECONDS)');
    expect(proxyKt).not.toContain('.pingInterval(');
    expect(proxyKt).toContain('READ_AHEAD_MAX_BYTES = 32L * 1024L * 1024L');
    expect(proxyKt).toContain('val queuedBytes = AtomicLong(0L)');
    expect(proxyKt).toContain('STALE_LARGE_STREAM_NANOS = 3_000_000_000L');
    expect(proxyKt).toContain('MEASURE_MIN_NANOS = 1_000_000_000L');
    expect(proxyKt).toContain('FORCE_SAMPLE_NANOS = 2_000_000_000L');
    expect(proxyKt).toContain('MAX_PARALLEL_CHUNK_BYTES = 4 * 1024 * 1024');
    expect(proxyKt).toContain('slowParallelHosts');
    expect(proxyKt).toContain('executeParallelWithBufferedFallback(');
    expect(proxyKt).toContain('effectiveMaxChunk');
    expect(proxyKt).toContain('NetworkResilienceHelper.warmHostFamily(');
    expect(proxyKt).toContain('NetworkResilienceHelper.isWifiTransportActive(');
    expect(proxyKt).toContain('NetworkResilienceHelper.hasNativeIpv4Route(');
    expect(proxyKt).toContain('shouldEvictOnLinkPropertiesChanged(');
  });

  test('sandboxBridge runs 16 concurrent invokes without queue starvation and does not reload an active WebView on slow-provider timeouts', () => {
    jest.useFakeTimers();
    const reloadSpy = jest.fn();
    const dispatched = [];
    sandboxBridge.register((s) => dispatched.push(s), reloadSpy);
    sandboxBridge.handleSandboxMessage(JSON.stringify({ type: 'ready' }));

    const promises = Array.from({ length: 16 }, (_, i) =>
      sandboxBridge.invoke({
        moduleCode: `module.exports = { id: ${i} };`,
        providerValue: `prov-${i}`,
        exportName: 'getSearchPosts',
        args: {},
      }),
    );

    expect(sandboxBridge.activeTokens.size).toBe(16);
    expect(sandboxBridge.waitQueue.length).toBe(0);
    expect(dispatched).toHaveLength(16);

    // Simulate active RPC activity from one healthy provider at t=40s, then 3 slow providers timing out at t=47s
    jest.advanceTimersByTime(40_000);
    const frame0 = JSON.parse(
      JSON.parse(dispatched[0].slice('window.__sandboxReceive('.length, dispatched[0].lastIndexOf(');true;'))),
    );
    sandboxBridge.handleSandboxMessage(
      JSON.stringify({ type: 'log', level: 'log', token: frame0.token, message: 'alive' }),
    );
    jest.advanceTimersByTime(8_000);

    // Slow timeouts must NOT trigger a collateral reload while WebView activity was recent
    expect(reloadSpy).not.toHaveBeenCalled();

    sandboxBridge.unregister();
    return Promise.allSettled(promises);
  });

  test('WafWebViewDialog fails fast on background WebView errors and non-challenge HTTP errors', () => {
    const wafSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'WafWebViewDialog.js'), 'utf8');
    expect(wafSrc).toContain('onError={() => {');
    expect(wafSrc).toContain('onHttpError={(syntheticEvent) => {');
    expect(wafSrc).toContain('statusCode !== 403');
    expect(wafSrc).toContain('statusCode !== 429');
    expect(wafSrc).toContain('statusCode !== 503');
  });

  test('buildHeroImageCandidates builds ordered fallback chain and useImageRetry retries bounded times', () => {
    const candidates = buildHeroImageCandidates({
      id: 'tt1375666',
      background: 'http://image.tmdb.org/t/p/original/bg.jpg',
      poster: 'http://image.tmdb.org/t/p/original/poster.jpg',
    });
    expect(candidates).toEqual([
      'https://image.tmdb.org/t/p/w780/bg.jpg',
      'https://images.metahub.space/background/medium/tt1375666/img',
      'https://image.tmdb.org/t/p/w342/poster.jpg',
    ]);

    jest.useFakeTimers();
    let hookState = null;
    function Harness({ uri }) {
      hookState = useImageRetry(uri, 2);
      return null;
    }

    let tree;
    renderer.act(() => {
      tree = renderer.create(<Harness uri="https://cdn.example/img.jpg" />);
    });
    expect(hookState.retryCount).toBe(0);
    expect(hookState.canRetry).toBe(true);

    let onRetryCalled = 0;
    renderer.act(() => {
      expect(hookState.scheduleRetry(() => { onRetryCalled += 1; })).toBe(true);
    });
    renderer.act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(onRetryCalled).toBe(1);
    expect(hookState.retryCount).toBe(1);

    renderer.act(() => {
      expect(hookState.scheduleRetry(() => { onRetryCalled += 1; })).toBe(true);
    });
    renderer.act(() => {
      jest.advanceTimersByTime(2300);
    });
    expect(onRetryCalled).toBe(2);
    expect(hookState.retryCount).toBe(2);
    expect(hookState.canRetry).toBe(false);
    expect(hookState.scheduleRetry(() => {})).toBe(false);

    renderer.act(() => {
      tree.unmount();
    });
  });

  test('PlayerScreen mid-play error recovery only forces remount when buffer is also frozen', () => {
    const playerSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens', 'PlayerScreen.js'), 'utf8');
    expect(playerSrc).toContain('const isBufferRefilling = lastBufferEventMsRef.current >= errorAtMs;');
    expect(playerSrc).toContain('handleResumeStallRef.current?.(!isBufferRefilling);');
  });
});
