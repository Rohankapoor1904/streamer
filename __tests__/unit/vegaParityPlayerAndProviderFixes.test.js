import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AUTO_NEXT_COUNTDOWN_SECONDS,
  AUTO_NEXT_SEEK_BACK_SECONDS,
  WATCHED_FRACTION,
  getNextEpisodeItem,
  getResumePosition,
  isDescendingEpisodeOrder,
  isSeekAwayFromEnd,
  normalizeAndSortEpisodes,
  shouldShowManualNextButton,
} from '../../src/screens/player/nextEpisodeHelpers';
import ContinueWatching, { advanceContinueEpisode } from '../../src/utils/continueWatching';
import { openWebView } from '../../src/utils/wafResolver';
import { useWafStore } from '../../src/utils/wafStore';
import { ProviderManager } from '../../src/utils/ProviderManager';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import {
  ensureJarHydrated,
  getJarCookieHeader,
  storeJarCookies,
  clearAllJarCookies,
} from '../../src/lib/sandbox/providerCookieJar';
import { DomainRateLimiter } from '../../src/lib/sandbox/rateLimiter';
import {
  buildVlcInitOptions,
  shouldShowMidPlayBuffering,
  canSeekPlaybackStream,
  computeVlcSeekRatio,
} from '../../src/screens/player/playerHelpers';
import { isLocalProxyUrl } from '../../src/utils/localStreamProxy';

describe('Vega parity fixes for Next Episode, VLC speed/buffering, WAF, and ProviderManager', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await clearAllJarCookies();
    useWafStore.getState().clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('normalizeAndSortEpisodes reverses descending episode lists and never hallucinates finale + 1', () => {
    const newestFirst = [
      { title: 'Episode 3 - Finale', link: 'https://p.test/e3' },
      { title: 'Episode 2 - Middle', link: 'https://p.test/e2' },
      { title: 'Episode 1 - Pilot', link: 'https://p.test/e1' },
    ];
    expect(isDescendingEpisodeOrder(newestFirst)).toBe(true);

    const chronological = normalizeAndSortEpisodes(newestFirst);
    expect(chronological.map((e) => e.episode)).toEqual([1, 2, 3]);
    expect(getNextEpisodeItem(chronological, 1, 1, chronological[0])?.link).toBe('https://p.test/e2');
    expect(getNextEpisodeItem(chronological, 1, 3, chronological[2])).toBeNull();
  });

  test('Vega AutoNext constants, seek-back cancel, manual Next button, and resume threshold', () => {
    expect(AUTO_NEXT_COUNTDOWN_SECONDS).toBe(10);
    expect(AUTO_NEXT_SEEK_BACK_SECONDS).toBe(3);
    expect(WATCHED_FRACTION).toBe(0.85);

    expect(isSeekAwayFromEnd(96, 100)).toBe(true);
    expect(isSeekAwayFromEnd(98, 100)).toBe(false);
    expect(shouldShowManualNextButton({ hasNextEpisode: true, hasProgress: true, position: 820, duration: 1000 })).toBe(true);
    expect(shouldShowManualNextButton({ hasNextEpisode: false, hasProgress: true, position: 950, duration: 1000 })).toBe(false);
    expect(getResumePosition(4, 1000)).toBe(0);
    expect(getResumePosition(400, 1000)).toBe(400);
    expect(getResumePosition(900, 1000)).toBe(0);
  });

  test('advanceContinueEpisode advances series Continue Watching card to next episode instead of deleting it', async () => {
    await ContinueWatching.saveContinuePosition({
      id: 'tt9990001:1:1',
      title: 'Test Show',
      mediaTitle: 'Test Show',
      mediaType: 'series',
      season: 1,
      episode: 1,
      position: 2200,
      duration: 2400,
      url: 'https://old-ep.test/s1e1.mp4',
    });

    await advanceContinueEpisode({
      id: 'tt9990001',
      finishedSeason: 1,
      finishedEpisode: 1,
      nextEpisode: { season: 1, episode: 2, title: 'Episode Two' },
      title: 'Test Show',
      mediaType: 'series',
    });

    const list = await ContinueWatching.getContinueList();
    expect(list).toHaveLength(1);
    expect(list[0].season).toBe(1);
    expect(list[0].episode).toBe(2);
    expect(list[0].episodeTitle).toBe('Episode Two');
    expect(list[0].url).toBe('');
  });

  test('openWebView defaults isBackground to true and reuses solved jar cookies without re-opening WebView', async () => {
    let seenCount = 0;
    let seenIsBackground = null;
    const unsub = useWafStore.subscribe((reqs) => {
      if (reqs.length > 0) {
        seenCount += 1;
        seenIsBackground = reqs[0].isBackground;
        reqs[0].resolve({
          cookies: 'cf_clearance=auto_bg_123',
          cookieMap: { cf_clearance: 'auto_bg_123' },
          url: reqs[0].url,
        });
        useWafStore.getState().remove(reqs[0].id);
      }
    });

    try {
      const first = await openWebView('https://auto-bg-waf.example/search', {});
      expect(seenIsBackground).toBe(true);
      expect(seenCount).toBe(1);
      expect(first.cookie).toBe('cf_clearance=auto_bg_123');

      // Second call (even without waitForCookie) reuses the resolved session without enqueueing another dialog.
      const second = await openWebView('https://auto-bg-waf.example/episode/2', {});
      expect(seenCount).toBe(1);
      expect(second.url).toBe('https://auto-bg-waf.example/episode/2');
    } finally {
      unsub();
    }
  });

  test('ensureJarHydrated preserves existing domain cookies when hydrating storage', async () => {
    storeJarCookies('vega-org', 'https://hub.example/a', [
      { name: 'persisted', value: 'p1', domain: 'hub.example', path: '/' },
    ]);
    await ensureJarHydrated('vega-org');
    expect(getJarCookieHeader('vega-org', 'https://hub.example/b')).toContain('persisted=p1');
  });

  test('ProviderManager does not trigger in-process fallback solely because sandboxBridge.ready is false on non-infra errors', async () => {
    const manager = new ProviderManager();
    const prevReady = sandboxBridge.ready;
    sandboxBridge.ready = false;

    jest.spyOn(sandboxBridge, 'invoke').mockRejectedValueOnce(new Error('HTTP 403 Forbidden'));
    const inProcessSpy = jest.spyOn(manager, 'executeModuleInProcess');

    try {
      await expect(
        manager.executeModule('module.exports = {};', 'drive', 'getStream', {}, null, 'vega-org'),
      ).rejects.toThrow(/403/);
      expect(inProcessSpy).not.toHaveBeenCalled();
    } finally {
      sandboxBridge.ready = prevReady;
    }
  });

  test('buildVlcInitOptions configures reconnect/prefetch without --http-continuous, and shouldShowMidPlayBuffering respects pause', () => {
    const opts = buildVlcInitOptions({ Referer: 'https://cdn.example/' }, true);
    expect(opts).toContain('--http-reconnect');
    expect(opts.some((o) => o.startsWith('--prefetch-buffer-size='))).toBe(true);
    expect(opts.some((o) => o.startsWith('--prefetch-read-size='))).toBe(true);
    expect(opts).not.toContain('--http-continuous');

    expect(
      shouldShowMidPlayBuffering({
        overlayDismissed: true,
        isBufferingSignal: true,
        lastBufferRate: 20,
        hasResumeWatchdog: false,
        isSeeking: false,
        pendingSeekActive: false,
        nowMs: 10_000,
        lastProgressRealTimeMs: 1000,
        lastSeekIssuedMs: 0,
        isPlaying: false,
      }),
    ).toBe(false);
  });

  test('DomainRateLimiter isolates public-suffix domains and isLocalProxyUrl distinguishes local proxy URLs', () => {
    const limiter = new DomainRateLimiter();
    expect(limiter.getBucketKey('a.siteone.co.uk')).toBe('siteone.co.uk');
    expect(limiter.getBucketKey('b.sitetwo.co.uk')).toBe('sitetwo.co.uk');
    expect(isLocalProxyUrl('http://127.0.0.1:41234/local-stream-proxy/tok/s1/video')).toBe(true);
    expect(isLocalProxyUrl('http://127.0.0.1:3045/api/stream?infoHash=abc')).toBe(false);
  });

  test('canSeekPlaybackStream blocks unseekable/lengthless download hosts and computeVlcSeekRatio prefers nativeDuration', () => {
    expect(
      canSeekPlaybackStream({
        effectiveDuration: 2700,
        nativeDuration: 0,
        isSeekable: false,
        isNetwork: true,
        progressTicks: 10,
      }),
    ).toEqual({ canSeek: false, reason: 'unseekable-stream' });

    expect(
      canSeekPlaybackStream({
        effectiveDuration: 2700,
        nativeDuration: 0,
        isSeekable: true,
        isNetwork: true,
        progressTicks: 5,
        isLocalFile: false,
      }),
    ).toEqual({ canSeek: false, reason: 'missing-native-duration' });

    expect(
      canSeekPlaybackStream({
        effectiveDuration: 2700,
        nativeDuration: 2400,
        isSeekable: true,
        isNetwork: true,
        progressTicks: 5,
      }),
    ).toEqual({ canSeek: true, reason: 'seekable' });

    const ratio = computeVlcSeekRatio({
      targetSec: 1200,
      nativeDuration: 2400,
      effectiveDuration: 2700,
      seq: 0,
    });
    expect(ratio).toBeCloseTo(0.5, 5);
  });
});
