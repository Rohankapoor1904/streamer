import React from 'react';
import { Alert } from 'react-native';
import { act, render } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';

import styles from '../../src/screens/player/playerStyles';
import {
  findTorrentFileForEpisode,
  parseDurationSeconds,
  shouldShowMidPlayBuffering,
  evaluateSeekArrival,
} from '../../src/screens/player/playerHelpers';
import { normalizeAndSortEpisodes } from '../../src/screens/player/nextEpisodeHelpers';
import { usePlayerSubtitles } from '../../src/screens/player/usePlayerSubtitles';
import { useGatewayDeepScan } from '../../src/screens/player/useGatewayDeepScan';
import { useSleepTimer } from '../../src/screens/player/useSleepTimer';
import {
  ChipButton,
  BottomMenuRow,
  PlayerEpisodeItem,
} from '../../src/screens/player/PlayerSubComponents';
import {
  searchOnlineSubtitles,
  downloadSubtitleToCache,
} from '../../src/utils/subtitleSearch';

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

jest.mock('../../src/utils/subtitleSearch', () => ({
  SUBTITLE_LANGUAGES: [{ id: 'eng', label: 'English' }, { id: 'spa', label: 'Spanish' }],
  searchOnlineSubtitles: jest.fn(() => Promise.resolve([])),
  downloadSubtitleToCache: jest.fn(() => Promise.resolve({ uri: 'file:///cache/sub.srt', name: 'sub.srt' })),
}));

const flushMicrotasks = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('Player Modules & UI Bugfix Regression Suite', () => {
  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('1. playerStyles.js: Video scaling, scrub dot alignment & accent consistency', () => {
    test('removes double-zoom / anamorphic stretch transforms and keeps centered 2.35:1 cinema container', () => {
      expect(styles.videoWrapCover).toBeUndefined();
      expect(styles.videoWrapFill).toBeUndefined();
      expect(styles.videoWrap).toEqual(expect.objectContaining({
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
      }));
      expect(styles.videoWrapCinema).toEqual(expect.objectContaining({
        aspectRatio: 2.35,
        overflow: 'hidden',
      }));
      expect(styles.videoWrapCinema.transform).toBeUndefined();
    });

    test('centers progressDotDragging vertically inside height-56 progressHitAreaDragging ((56 - 18) / 2 = 19)', () => {
      expect(styles.progressHitAreaDragging.height).toBe(56);
      expect(styles.progressDotDragging.height).toBe(18);
      expect(styles.progressDotDragging.top).toBe(19);
    });

    test('uses player accent palette instead of legacy purple #8B5CF6 / #C4B5FD', () => {
      const styleJson = JSON.stringify({
        lockBadgePill: styles.lockBadgePill,
        trackButtonActive: styles.trackButtonActive,
        trackButtonTextActive: styles.trackButtonTextActive,
        loadingEpBadge: styles.loadingEpBadge,
        loadingEpBadgeText: styles.loadingEpBadgeText,
      });
      expect(styleJson).not.toContain('8B5CF6');
      expect(styleJson).not.toContain('C4B5FD');
      expect(styleJson).not.toContain('139, 92, 246');
      expect(styles.trackButtonActive.borderColor).toBe('#3B82F6');
    });
  });

  describe('2. playerHelpers.js: Torrent matching, duration parsing, buffering & seek arrival', () => {
    test('findTorrentFileForEpisode matches underscore delimiters and multi-zero anime padding', () => {
      const files = [
        { name: 'Show_S01E01_1080p.mkv', length: 500_000_000 },
        { name: 'Show_S01E02_1080p.mkv', length: 500_000_000 },
        { name: 'Ep03_720p.mkv', length: 300_000_000 },
        { name: '[Fansub] Anime - E004 (1080p).mkv', length: 400_000_000 },
        { name: '[Fansub] Anime - 005 [1080p].mkv', length: 400_000_000 },
        { name: 'Show_S01E20_1080p.mkv', length: 500_000_000 },
      ];

      expect(findTorrentFileForEpisode(files, 1, 2)).toBe(1);
      expect(findTorrentFileForEpisode(files, 1, 3)).toBe(2);
      expect(findTorrentFileForEpisode(files, 1, 4)).toBe(3);
      expect(findTorrentFileForEpisode(files, 1, 5)).toBe(4);
      // E20 must not match E2
      expect(findTorrentFileForEpisode([{ name: 'Show_S01E20_1080p.mkv', length: 500_000_000 }], 1, 2)).toBe(-1);
    });

    test('parseDurationSeconds parses decimals (45.5m, 1.5h) and ms strings without misreading ms as minutes', () => {
      expect(parseDurationSeconds('5000 ms')).toBe(5);
      expect(parseDurationSeconds('5000ms')).toBe(5);
      expect(parseDurationSeconds('45.5m')).toBe(2730);
      expect(parseDurationSeconds('1.5h')).toBe(5400);
      expect(parseDurationSeconds('1h 45m')).toBe(6300);
      expect(parseDurationSeconds('1m 30s')).toBe(90);
    });

    test('shouldShowMidPlayBuffering honors isSeeking and sinceSeekMs even after progress liveness window expires', () => {
      const now = 100_000;
      const base = {
        overlayDismissed: true,
        isBufferingSignal: true,
        lastBufferRate: 25,
        hasResumeWatchdog: false,
        pendingSeekActive: false,
        nowMs: now,
        lastProgressRealTimeMs: now - 3000, // > 1400ms since progress
        isPlaying: true,
      };

      expect(shouldShowMidPlayBuffering({ ...base, isSeeking: true, lastSeekIssuedMs: now - 5000 })).toBe(false);
      expect(shouldShowMidPlayBuffering({ ...base, isSeeking: false, lastSeekIssuedMs: now - 800 })).toBe(false);
      expect(shouldShowMidPlayBuffering({ ...base, isSeeking: false, lastSeekIssuedMs: now - 2500 })).toBe(true);
    });

    test('evaluateSeekArrival does not declare slow network +10s seek arrived on 1x linear playback drift', () => {
      expect(evaluateSeekArrival({
        currentTime: 102.1,
        targetTime: 110,
        startTime: 100,
        elapsedSinceSeekMs: 2100,
      }).arrived).toBe(false);

      expect(evaluateSeekArrival({
        currentTime: 101.9,
        targetTime: 104,
        startTime: 100,
        elapsedSinceSeekMs: 2000,
      }).arrived).toBe(false);

      // True forward GOP jump ahead of wall-clock drift still settles promptly at >= 700ms
      expect(evaluateSeekArrival({
        currentTime: 18,
        targetTime: 30,
        startTime: 15,
        elapsedSinceSeekMs: 700,
      })).toEqual({ arrived: true, reason: 'forward-settled' });
    });
  });

  describe('3. nextEpisodeHelpers.js: Mixed-metadata episode sorting & numeric coercion', () => {
    test('normalizeAndSortEpisodes sorts mixed lists chronologically and coerces string episode numbers', () => {
      const mixed = [
        { season: 1, episode: 3, title: 'Episode 3 - End' },
        { episode: '2', title: 'Episode 2 - Middle' }, // missing season + string episode
        { season: 1, title: 'Episode 1 - Pilot' }, // missing episode property
        { season: 2, episode: '1', title: 'Season 2 Premiere' },
      ];

      const sorted = normalizeAndSortEpisodes(mixed);
      expect(sorted.map((ep) => [ep.season, ep.episode, ep.episodeNumber])).toEqual([
        [1, 1, 1],
        [1, 2, 2],
        [1, 3, 3],
        [2, 1, 1],
      ]);
      expect(typeof sorted[1].episode).toBe('number');
      expect(typeof sorted[3].episodeNumber).toBe('number');
    });
  });

  describe('4. usePlayerSubtitles.js: Android */* picker, language switch concurrency & episode reset', () => {
    const createSubHarness = (apiRef) => function SubHarness(props) {
      apiRef.current = usePlayerSubtitles(props);
      return null;
    };

    test('pickExternalSubtitle uses type */* for Android OCTET_STREAM files and loads .ass/.srt cleanly', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      DocumentPicker.getDocumentAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///downloads/movie.ass', name: 'movie.ass' }],
      });
      const apiRef = { current: null };
      const Harness = createSubHarness(apiRef);
      const rendered = render(<Harness imdbId="tt1234567" defaultQuery="Movie" />);

      await act(async () => {
        await apiRef.current.pickExternalSubtitle();
      });

      expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith(expect.objectContaining({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      }));
      expect(apiRef.current.externalSubtitleUri).toBe('file:///downloads/movie.ass');
      expect(apiRef.current.externalSubtitleName).toBe('movie.ass');
      alertSpy.mockRestore();
      rendered.unmount();
    });

    test('rapid language switch runs new search instead of dropping it and ignores stale older search resolution', async () => {
      let resolveEng;
      let resolveSpa;
      searchOnlineSubtitles
        .mockImplementationOnce(() => new Promise((r) => { resolveEng = r; }))
        .mockImplementationOnce(() => new Promise((r) => { resolveSpa = r; }));

      const apiRef = { current: null };
      const Harness = createSubHarness(apiRef);
      const rendered = render(<Harness imdbId="tt1234567" defaultQuery="Movie" />);

      let engPromise;
      let spaPromise;
      await act(async () => {
        engPromise = apiRef.current.runOnlineSubtitleSearch('eng');
        await flushMicrotasks();
        spaPromise = apiRef.current.runOnlineSubtitleSearch('spa');
        await flushMicrotasks();
      });

      expect(searchOnlineSubtitles).toHaveBeenCalledTimes(2);
      expect(searchOnlineSubtitles.mock.calls[1][0].lang).toBe('spa');

      // Newer Spanish request resolves first, then stale English resolves later
      await act(async () => {
        resolveSpa([{ id: 'spa-1', title: 'Spanish Sub' }]);
        await spaPromise;
        await flushMicrotasks();
      });
      expect(apiRef.current.onlineSubResults).toEqual([{ id: 'spa-1', title: 'Spanish Sub' }]);

      await act(async () => {
        resolveEng([{ id: 'eng-1', title: 'Stale English Sub' }]);
        await engPromise;
        await flushMicrotasks();
      });
      expect(apiRef.current.onlineSubResults).toEqual([{ id: 'spa-1', title: 'Spanish Sub' }]);
      rendered.unmount();
    });

    test('clears onlineSubResults on episode change and ignores stale download after episode switch or unmount', async () => {
      searchOnlineSubtitles.mockResolvedValueOnce([{ id: 's1e1-sub', title: 'S1E1.srt' }]);
      let resolveDownload;
      downloadSubtitleToCache.mockImplementationOnce(() => new Promise((r) => { resolveDownload = r; }));
      const toastSpy = jest.fn();

      const apiRef = { current: null };
      const Harness = createSubHarness(apiRef);
      const rendered = render(
        <Harness imdbId="tt7654321" defaultQuery="Show" isSeries season={1} episode={1} showQuickToast={toastSpy} />
      );

      await act(async () => {
        await apiRef.current.runOnlineSubtitleSearch('eng');
      });
      expect(apiRef.current.onlineSubResults).toHaveLength(1);

      let dlPromise;
      await act(async () => {
        dlPromise = apiRef.current.applyOnlineSubtitle({ id: 's1e1-sub', title: 'S1E1.srt' });
        await flushMicrotasks();
      });

      // Switch to S1E2 while download is still in flight
      rendered.rerender(
        <Harness imdbId="tt7654321" defaultQuery="Show" isSeries season={1} episode={2} showQuickToast={toastSpy} />
      );
      expect(apiRef.current.onlineSubResults).toEqual([]);

      // Late S1E1 download finishes -> must NOT apply to S1E2
      await act(async () => {
        resolveDownload({ uri: 'file:///cache/s1e1.srt', name: 'S1E1.srt' });
        await dlPromise;
        await flushMicrotasks();
      });
      expect(apiRef.current.externalSubtitleUri).toBeNull();
      expect(toastSpy).not.toHaveBeenCalled();

      // Also verify unmount invalidation
      let resolveUnmountedDl;
      downloadSubtitleToCache.mockImplementationOnce(() => new Promise((r) => { resolveUnmountedDl = r; }));
      let unmountedDlPromise;
      await act(async () => {
        unmountedDlPromise = apiRef.current.applyOnlineSubtitle({ id: 's1e2-sub', title: 'S1E2.srt' });
        await flushMicrotasks();
      });
      rendered.unmount();
      await act(async () => {
        resolveUnmountedDl({ uri: 'file:///cache/s1e2.srt', name: 'S1E2.srt' });
        await unmountedDlPromise;
      });
      expect(toastSpy).not.toHaveBeenCalled();
    });
  });

  describe('5. useGatewayDeepScan.js: Keyed by (origin, infoHash), bounded backoff & AbortController', () => {
    const createDeepScanHarness = (apiRef) => function DeepScanHarness({ safeUrl }) {
      apiRef.current = useGatewayDeepScan(safeUrl);
      return null;
    };

    test('does not restart polling on fileIdx switch for the same gateway infoHash', async () => {
      const origFetch = global.fetch;
      global.fetch = jest.fn(() => Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          status: 'ok',
          ready: true,
          files: [{ name: 'A.mkv', length: 100 }, { name: 'B.mkv', length: 200 }],
        }),
      }));

      try {
        const apiRef = { current: null };
        const Harness = createDeepScanHarness(apiRef);
        const rendered = render(
          <Harness safeUrl="http://127.0.0.1:3045/api/stream?infoHash=abc123&fileIdx=0" />
        );
        await act(async () => { await flushMicrotasks(); });
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(apiRef.current.torrentFiles).toHaveLength(2);

        rendered.rerender(
          <Harness safeUrl="http://127.0.0.1:3045/api/stream?infoHash=abc123&fileIdx=1" />
        );
        await act(async () => { await flushMicrotasks(); });

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(apiRef.current.torrentFiles).toHaveLength(2);
        rendered.unmount();
      } finally {
        global.fetch = origFetch;
      }
    });

    test('caps gateway polling attempts when offline/not-ready and aborts active fetch on unmount', async () => {
      jest.useFakeTimers();
      const origFetch = global.fetch;
      const abortedSignals = [];
      global.fetch = jest.fn((_url, init) => {
        if (init?.signal) {
          init.signal.addEventListener('abort', () => abortedSignals.push(true));
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ status: 'ok', ready: false, files: [] }),
        });
      });

      try {
        const apiRef = { current: null };
        const Harness = createDeepScanHarness(apiRef);
        const rendered = render(
          <Harness safeUrl="http://127.0.0.1:3045/api/stream?infoHash=dead00&fileIdx=0" />
        );

        await act(async () => { await flushMicrotasks(); });
        for (let i = 0; i < 30; i += 1) {
          await act(async () => {
            jest.advanceTimersByTime(15000);
            await flushMicrotasks();
          });
        }

        // Capped at 20 polls rather than infinite 3s polling
        expect(global.fetch).toHaveBeenCalledTimes(20);
        rendered.unmount();

        // Now verify AbortController aborts an in-flight request on unmount
        global.fetch.mockImplementationOnce((_url, init) => {
          if (init?.signal) {
            init.signal.addEventListener('abort', () => abortedSignals.push(true));
          }
          return new Promise(() => {});
        });
        const rendered2 = render(
          <Harness safeUrl="http://127.0.0.1:3045/api/stream?infoHash=dead01&fileIdx=0" />
        );
        await act(async () => { await flushMicrotasks(); });
        rendered2.unmount();
        expect(abortedSignals.length).toBeGreaterThanOrEqual(1);
      } finally {
        global.fetch = origFetch;
      }
    });
  });

  describe('6. PlayerSubComponents & useSleepTimer: Contrast, external sub label, imgError reset & capped sleep toast', () => {
    test('ChipButton renders white icon (#FFFFFF) on accented background for high contrast', () => {
      const rendered = render(<ChipButton icon="speedometer-outline" label="1x" accent onPress={() => {}} />);
      const iconEl = rendered.UNSAFE_getByType('Ionicons');
      expect(iconEl.props.color).toBe('#FFFFFF');
    });

    test('BottomMenuRow displays loaded external subtitle filename with accent highlight and uses qualityIconName', () => {
      const rendered = render(
        <BottomMenuRow
          selectedTextTrack={-1}
          availableTextTracks={[]}
          externalSubtitleUri="file:///cache/Inception.eng.srt"
          externalSubtitleName="Inception.eng.srt"
          activeQualityLabel="4K"
          qualityIconName="sparkles"
          accentColor="#3B82F6"
          onAudioOpen={() => {}}
          onSubtitleOpen={() => {}}
          onQualityOpen={() => {}}
          onSpeedOpen={() => {}}
          onCycleContentFit={() => {}}
          onTakeSnapshot={() => {}}
          onMoreOpen={() => {}}
          onPip={() => {}}
          onFilesOpen={() => {}}
        />
      );

      expect(rendered.getByText('Inception.')).toBeTruthy();
      expect(rendered.queryByText('None')).toBeNull();
      const subtitleLabelNode = rendered.getByText('Inception.');
      const flattenedStyle = Object.assign({}, ...(Array.isArray(subtitleLabelNode.props.style) ? subtitleLabelNode.props.style.filter(Boolean) : [subtitleLabelNode.props.style]));
      expect(flattenedStyle.color).toBe('#3B82F6');

      const icons = rendered.UNSAFE_getAllByType('Ionicons');
      expect(icons.some((el) => el.props.name === 'sparkles')).toBe(true);
    });

    test('PlayerEpisodeItem resets imgError when primaryUri updates after Metahub 404', async () => {
      const onSelect = jest.fn();
      const rendered = render(
        <PlayerEpisodeItem
          ep={{ season: 1, episode: 1, title: 'Pilot' }}
          idx={0}
          isActive={false}
          imdbId="tt1234567"
          fallbackUri="https://cdn.example/poster.jpg"
          onSelect={onSelect}
        />
      );

      let img = rendered.UNSAFE_getByType('Image');
      expect(img.props.source.uri).toBe('https://episodes.metahub.space/tt1234567/1/1/w300.jpg');

      // Metahub still fails -> falls back to poster
      await act(async () => {
        img.props.onError();
      });
      img = rendered.UNSAFE_getByType('Image');
      expect(img.props.source.uri).toBe('https://cdn.example/poster.jpg');

      // Enricher supplies fresh TMDB thumbnail -> imgError must reset so new thumbnail renders
      rendered.rerender(
        <PlayerEpisodeItem
          ep={{ season: 1, episode: 1, title: 'Pilot', thumbnail: '/tmdb-still.jpg' }}
          idx={0}
          isActive={false}
          imdbId="tt1234567"
          fallbackUri="https://cdn.example/poster.jpg"
          onSelect={onSelect}
        />
      );
      img = rendered.UNSAFE_getByType('Image');
      expect(img.props.source.uri).toBe('https://image.tmdb.org/t/p/w300/tmdb-still.jpg');
    });

    test('handleExtendSleepTimer shows Max sleep timer toast when already capped at 180 min', async () => {
      jest.useFakeTimers();
      const toastSpy = jest.fn();
      const expireRef = { current: jest.fn() };
      let sleepApi = null;
      function SleepHarness() {
        sleepApi = useSleepTimer({ onExpireRef: expireRef, showQuickToast: toastSpy });
        return null;
      }

      const rendered = render(<SleepHarness />);
      await act(async () => {
        sleepApi.handleSetSleepTimer(180);
      });
      toastSpy.mockClear();

      await act(async () => {
        sleepApi.handleExtendSleepTimer();
      });
      expect(toastSpy).toHaveBeenCalledWith('Max sleep timer: 180 min', 'moon');
      rendered.unmount();
    });

    test('BottomMenuRow drops unused thrashing props in PlayerScreen and renders without extra memo invalidations', () => {
      const { readPlayerSource } = require('../helpers/readPlayerSource');
      const fs = require('fs');
      const path = require('path');
      const playerScreenOnly = fs.readFileSync(
        path.join(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
      );
      const jsxStart = playerScreenOnly.indexOf('<BottomMenuRow');
      const jsxEnd = playerScreenOnly.indexOf('/>', jsxStart);
      const jsxBlock = playerScreenOnly.slice(jsxStart, jsxEnd);

      expect(jsxBlock).toContain('externalSubtitleUri={externalSubtitleUri}');
      expect(jsxBlock).toContain('externalSubtitleName={externalSubtitleName}');
      expect(jsxBlock).toContain('qualityIconName={qualityIconName}');
      expect(jsxBlock).not.toContain('sleepRemainingSec=');
      expect(jsxBlock).not.toContain('showNextEpButton=');
      expect(jsxBlock).not.toContain('onNextEpisode=');
      expect(jsxBlock).not.toContain('nextEpisodeObj=');

      const subSrc = readPlayerSource();
      expect(subSrc).toContain('(selectedTextTrack !== -1 || Boolean(externalSubtitleUri))');
    });
  });
});
