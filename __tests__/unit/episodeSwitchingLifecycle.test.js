import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

let mockRouteParams = {};
const mockSetParams = jest.fn((patch) => {
  mockRouteParams = Object.freeze({ ...mockRouteParams, ...patch });
});
const mockNavigationObj = {
  setOptions: jest.fn(),
  setParams: mockSetParams,
  navigate: jest.fn(),
  goBack: jest.fn(),
  canGoBack: () => true,
  replace: jest.fn(),
  addListener: jest.fn(() => () => {}),
};

let mockVlcPropsHistory = [];
const mockVlcSeek = jest.fn();

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

jest.mock('expo-screen-orientation', () => ({
  lockAsync: jest.fn(() => Promise.resolve()),
  unlockAsync: jest.fn(() => Promise.resolve()),
  OrientationLock: { LANDSCAPE: 6, PORTRAIT_UP: 1 },
  Orientation: { LANDSCAPE_LEFT: 3, LANDSCAPE_RIGHT: 4 },
}));

jest.mock('expo-navigation-bar', () => ({
  setVisibilityAsync: jest.fn(() => Promise.resolve()),
  setBehaviorAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  getPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigationObj,
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      colors: {
        background: '#000000',
        surface: '#111111',
        text: '#ffffff',
        textSecondary: '#aaaaaa',
        textTertiary: '#666666',
        primary: '#e50914',
        accent: '#e50914',
        cardBackground: '#1e1e1e',
        chipNeutral: '#333333',
        border: '#333333',
      },
    },
  }),
}));

const mockDownloadCtx = {
  setIsPlayerActive: jest.fn(),
  settings: { darkMode: true, audioLanguage: 'English', preferEmbeddedAudio: true },
  addons: [],
  addClipDownload: jest.fn(),
};

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => mockDownloadCtx,
}));

jest.mock('../../src/utils/addons', () => ({
  searchAllAddons: jest.fn(() => Promise.resolve([])),
  getInbuiltAddons: jest.fn(() => []),
  fetchStreamsFromAddon: jest.fn(() => Promise.resolve([])),
}));

jest.mock('../../src/components/VideoTrimModal', () => () => null);

jest.mock('react-native-vlc-media-player', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  const VLCPlayer = ReactActual.forwardRef((props, ref) => {
    ReactActual.useImperativeHandle(ref, () => ({
      seek: mockVlcSeek,
      snapshot: jest.fn(),
    }));
    mockVlcPropsHistory.push(props);
    return ReactActual.createElement(View, { testID: 'mock-vlc-player', ...props });
  });
  return { VLCPlayer, default: VLCPlayer };
});

jest.mock('../../src/utils/systemVolume', () => ({
  getSystemVolume: jest.fn(() => Promise.resolve(0.5)),
  setSystemVolume: jest.fn(() => Promise.resolve(0.5)),
  addVolumeListener: jest.fn(() => () => {}),
}));

jest.mock('../../src/utils/continueWatching', () => ({
  __esModule: true,
  default: {
    getSavedProgress: jest.fn(() => Promise.resolve(null)),
    getContinueItem: jest.fn(() => Promise.resolve(null)),
    saveContinuePosition: jest.fn(() => Promise.resolve()),
    removeContinueItem: jest.fn(() => Promise.resolve()),
    markWatched: jest.fn(() => Promise.resolve()),
    advanceContinueEpisode: jest.fn(() => Promise.resolve()),
  },
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    initialize: jest.fn(() => Promise.resolve()),
    installedProviders: [{ value: 'moviesdrive', name: 'MoviesDrive' }],
    getStreamForProvider: jest.fn(() => Promise.resolve([])),
    getProviderPosts: jest.fn(() => Promise.resolve([])),
    setPreferredProvider: jest.fn(() => Promise.resolve()),
    getCachedStreams: jest.fn(() => []),
    prefetchEpisodeStreams: jest.fn(() => Promise.resolve()),
  },
}));

jest.mock('../../src/utils/localStreamProxy', () => ({
  registerProxiedStream: jest.fn(async (url) => url),
  unregisterProxiedStream: jest.fn(async () => {}),
  isLocalProxyUrl: jest.fn(() => false),
}));

jest.mock('../../src/utils/GatewayReady', () => ({
  verifyAndRestartPolling: jest.fn(() => Promise.resolve(true)),
  waitForGatewayReady: jest.fn(() => Promise.resolve(true)),
}));

import PlayerScreen from '../../src/screens/PlayerScreen';
import { extensionManager } from '../../src/utils/ExtensionManager';
import { verifyAndRestartPolling } from '../../src/utils/GatewayReady';
import { pickPreferredStream, rankEpisodeCandidates } from '../../src/utils/playbackQuality';
import { prepareGatewayTorrentStream } from '../../src/screens/player/playerHelpers';
import { useGatewayDeepScan } from '../../src/screens/player/useGatewayDeepScan';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('Deterministic Episode Switching Lifecycle & Torrent Teardown', () => {
  const OLD_HASH = '1111111111111111111111111111111111111111';
  const NEW_HASH = '2222222222222222222222222222222222222222';
  const DEAD_HASH = '3333333333333333333333333333333333333333';

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    mockRouteParams = Object.freeze({
      url: `http://127.0.0.1:3045/api/stream?infoHash=${OLD_HASH}&fileIdx=0`,
      title: 'S01E01 • Pilot',
      mediaTitle: 'Test Series',
      id: 'tt7777777:1:1',
      streamType: 'series',
      season: 1,
      episode: 1,
      startTime: 0,
      targetProvider: 'moviesdrive',
      targetAddonId: 'provider.moviesdrive',
      quality: '1080p',
      server: 'Torrentio',
      stream: { addonId: 'provider.moviesdrive', quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: OLD_HASH, fileIdx: 0 },
      selectedStream: { addonId: 'provider.moviesdrive', quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: OLD_HASH, fileIdx: 0 },
      meta: {
        id: 'tt7777777',
        imdb_id: 'tt7777777',
        name: 'Test Series',
        type: 'series',
        videos: [
          { season: 1, episode: 1, title: 'Ep 1' },
          { season: 1, episode: 2, title: 'Ep 2' },
          { season: 1, episode: 3, title: 'Ep 3' },
        ],
      },
      availableStreams: [
        { addonId: 'provider.moviesdrive', quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: OLD_HASH, fileIdx: 0 },
      ],
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('playbackQuality filters out 0-seeder dead torrents unless all sources have 0 seeders', () => {
    const deadAndLive = [
      { quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: DEAD_HASH, seeders: 0 },
      { quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: NEW_HASH, seeders: 25 },
    ];
    const picked = pickPreferredStream(deadAndLive, { quality: '1080p', server: 'Torrentio' });
    expect(picked.infoHash).toBe(NEW_HASH);

    const ranked = rankEpisodeCandidates(deadAndLive, { quality: '1080p' }, picked);
    expect(ranked.map((s) => s.infoHash)).toEqual([NEW_HASH]);

    const onlyDead = [
      { quality: '1080p', server: 'Torrentio', isTorrent: true, infoHash: DEAD_HASH, seeders: 0 },
    ];
    expect(pickPreferredStream(onlyDead, { quality: '1080p' }).infoHash).toBe(DEAD_HASH);
  });

  test('prepareGatewayTorrentStream prewarms, polls until ready, and resolves multi-file season pack fileIdx', async () => {
    let statusCalls = 0;
    global.fetch = jest.fn(async (url) => {
      if (url.includes('/api/health')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes('/api/prewarm')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes('/api/status')) {
        statusCalls += 1;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            ready: statusCalls >= 2,
            files: [
              { index: 0, name: 'Test.Series.S01E01.1080p.mkv', length: 500_000_000 },
              { index: 1, name: 'Test.Series.S01E02.1080p.mkv', length: 500_000_000 },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });

    const rawUrl = `http://127.0.0.1:3045/api/stream?infoHash=${NEW_HASH}`;
    const promise = prepareGatewayTorrentStream(rawUrl, {
      season: 1,
      episode: 2,
      pollIntervalMs: 50,
      timeoutMs: 2000,
    });

    await flushMicrotasks(10);
    jest.advanceTimersByTime(60);
    await flushMicrotasks(10);

    const res = await promise;
    expect(res.ready).toBe(true);
    expect(res.url).toContain(`infoHash=${NEW_HASH}`);
    expect(res.url).toContain('fileIdx=1');
    expect(statusCalls).toBeGreaterThanOrEqual(2);
  });

  test('useGatewayDeepScan handles embedded gateway { ok: true, files } payload', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        ready: true,
        files: [
          { index: 0, name: 'Show.S01E01.mkv' },
          { index: 1, name: 'Show.S01E02.mkv' },
        ],
      }),
    }));

    let scannedFiles = [];
    function Probe({ streamUrl }) {
      const { torrentFiles } = useGatewayDeepScan(streamUrl);
      scannedFiles = torrentFiles;
      return null;
    }

    render(<Probe streamUrl={`http://127.0.0.1:3045/api/stream?infoHash=${OLD_HASH}&fileIdx=0`} />);
    await act(async () => {
      await flushMicrotasks(10);
    });

    expect(scannedFiles).toHaveLength(2);
  });

  test('Next Episode unmounts VLC immediately, destroys old torrent BEFORE new prewarm, waits for ready:true, then mounts VLC', async () => {
    const callOrder = [];
    let newStatusCalls = 0;

    global.fetch = jest.fn(async (url) => {
      callOrder.push(url);
      if (url.includes('/api/health')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes('/api/destroy')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes('/api/prewarm')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url.includes(`/api/status?infoHash=${NEW_HASH}`)) {
        newStatusCalls += 1;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            ready: newStatusCalls >= 2,
            files: [
              { index: 0, name: 'Test.Series.S01E01.mkv', length: 400_000_000 },
              { index: 1, name: 'Test.Series.S01E02.mkv', length: 400_000_000 },
            ],
          }),
        };
      }
      if (url.includes('/api/status')) {
        return { ok: true, json: async () => ({ ok: true, ready: true, files: [] }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });

    extensionManager.getStreamForProvider.mockImplementation(async (_p, _l, _m, _t, _s, epNum) => {
      if (epNum === 2) {
        return [
          { addonId: 'provider.moviesdrive', server: 'Torrentio', quality: '1080p', isTorrent: true, infoHash: DEAD_HASH, seeders: 0 },
          { addonId: 'provider.moviesdrive', server: 'Torrentio', quality: '1080p', isTorrent: true, infoHash: NEW_HASH, seeders: 30 },
        ];
      }
      return [];
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    expect(rendered.queryByTestId('mock-vlc-player')).not.toBeNull();

    await act(async () => {
      latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
      latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
      await flushMicrotasks();
    });

    await act(async () => {
      fireEvent.press(rendered.getByText('Next • S1E2'));
      await flushMicrotasks(6);
    });

    // While new torrent is warming up (newStatusCalls === 1, ready: false), VLCPlayer must stay unmounted!
    expect(rendered.queryByTestId('mock-vlc-player')).toBeNull();

    // Advance status poll timer so ready flips to true, then advance 60ms VLC remount timer
    await act(async () => {
      jest.advanceTimersByTime(400);
      await flushMicrotasks(12);
    });
    await act(async () => {
      jest.advanceTimersByTime(80);
      await flushMicrotasks(8);
    });

    const destroyIdx = callOrder.findIndex((u) => u.includes(`/api/destroy?infoHash=${OLD_HASH}`));
    const prewarmNewIdx = callOrder.findIndex((u) => u.includes(`/api/prewarm?infoHash=${NEW_HASH}`));
    expect(destroyIdx).toBeGreaterThan(-1);
    expect(prewarmNewIdx).toBeGreaterThan(destroyIdx);

    const remountedVlc = rendered.queryByTestId('mock-vlc-player');
    expect(remountedVlc).not.toBeNull();
    expect(remountedVlc.props.source.uri).toContain(`infoHash=${NEW_HASH}`);
    expect(remountedVlc.props.source.uri).toContain('fileIdx=1');

    rendered.unmount();
    expect(verifyAndRestartPolling).not.toThrow();
  });

  test('Episodes List selection runs identical teardown, destroy-before-prewarm, and VLC key tied to episodeKey', async () => {
    const callOrder = [];
    let healthAttempts = 0;

    global.fetch = jest.fn(async (url) => {
      callOrder.push(url);
      if (url.includes('/api/health')) {
        healthAttempts += 1;
        return { ok: healthAttempts >= 2, json: async () => ({ ok: healthAttempts >= 2 }) };
      }
      if (url.includes('/api/status')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            ready: true,
            files: [{ index: 0, name: 'Test.Series.S01E03.mkv', length: 300_000_000 }],
          }),
        };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });

    extensionManager.getStreamForProvider.mockImplementation(async (_p, _l, _m, _t, _s, epNum) => {
      if (epNum === 3) {
        return [
          { addonId: 'provider.moviesdrive', server: 'Torrentio', quality: '1080p', isTorrent: true, infoHash: NEW_HASH, seeders: 12 },
        ];
      }
      return [];
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
      latestVlcProps().onProgress({ currentTime: 100000, duration: 2700000, isSeekable: true });
      await flushMicrotasks();
    });

    // Open Episodes List modal and pick Ep 3
    await act(async () => {
      fireEvent.press(rendered.getByLabelText('Episodes List'));
      jest.advanceTimersByTime(100);
      await flushMicrotasks();
    });
    await act(async () => {
      fireEvent.press(rendered.getByText(/Ep 3/));
      await flushMicrotasks(12);
    });
    await act(async () => {
      jest.advanceTimersByTime(100);
      await flushMicrotasks(8);
    });

    expect(verifyAndRestartPolling).toHaveBeenCalled();
    const destroyIdx = callOrder.findIndex((u) => u.includes(`/api/destroy?infoHash=${OLD_HASH}`));
    const prewarmIdx = callOrder.findIndex((u) => u.includes(`/api/prewarm?infoHash=${NEW_HASH}`));
    expect(destroyIdx).toBeGreaterThan(-1);
    expect(prewarmIdx).toBeGreaterThan(destroyIdx);

    const mountedVlc = rendered.queryByTestId('mock-vlc-player');
    expect(mountedVlc).not.toBeNull();
    expect(mountedVlc.props.source.uri).toContain(`infoHash=${NEW_HASH}`);
    expect(mockSetParams).toHaveBeenCalledWith(expect.objectContaining({ season: 1, episode: 3 }));

    rendered.unmount();
  });
});
