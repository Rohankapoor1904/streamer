import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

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
  registerProxiedStream: jest.fn(async (_url) => `http://127.0.0.1:45555/local-stream-proxy/tok/s1/video`),
  unregisterProxiedStream: jest.fn(async () => {}),
  isLocalProxyUrl: jest.fn((url) => typeof url === 'string' && url.includes('/local-stream-proxy/')),
}));

jest.mock('../../src/utils/GatewayReady', () => ({
  verifyAndRestartPolling: jest.fn(() => Promise.resolve(true)),
  waitForGatewayReady: jest.fn(() => Promise.resolve(true)),
}));

import PlayerScreen from '../../src/screens/PlayerScreen';
import { extensionManager } from '../../src/utils/ExtensionManager';
import { fetchStreamsFromAddon, getInbuiltAddons, searchAllAddons } from '../../src/utils/addons';
import {
  SEEK_COALESCE_DEBOUNCE_MS,
  buildVlcInitOptions,
  isLoopbackStreamUrl,
  prepareGatewayTorrentStream,
} from '../../src/screens/player/playerHelpers';
import { normalizeEpisodeTransitionInput } from '../../src/screens/player/nextEpisodeHelpers';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('Phase 2 Player Audit: Render Storms, Proxy Caching, Seek & Episode Switching', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/status')) {
        return { ok: true, json: async () => ({ ok: true, ready: true, files: [] }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/s1e1.mp4',
      title: 'S01E01 • Pilot',
      mediaTitle: 'Test Series',
      id: 'tt9999999:1:1',
      streamType: 'series',
      season: 1,
      episode: 1,
      startTime: 0,
      targetProvider: 'moviesdrive',
      targetPostLink: 'https://moviesdrive.example/season-1',
      targetAddonId: 'provider.moviesdrive',
      quality: '1080p',
      server: 'HubCloud',
      stream: { addonId: 'provider.moviesdrive', quality: '1080p', server: 'HubCloud', url: 'https://cdn.example.com/s1e1.mp4' },
      selectedStream: { addonId: 'provider.moviesdrive', quality: '1080p', server: 'HubCloud', url: 'https://cdn.example.com/s1e1.mp4' },
      meta: {
        id: 'tt9999999',
        imdb_id: 'tt9999999',
        name: 'Test Series',
        type: 'series',
        videos: [
          { season: 1, episode: 1, title: 'S1 Ep 1' },
          { season: 2, episode: 1, title: 'S2 Ep 1' },
          { season: 2, episode: 2, title: 'S2 Ep 2' },
        ],
      },
      availableStreams: [
        { addonId: 'provider.moviesdrive', quality: '1080p', server: 'HubCloud', url: 'https://cdn.example.com/s1e1.mp4' },
      ],
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('playerHelpers: isLoopbackStreamUrl, buildVlcInitOptions local-proxy tuning, SEEK_COALESCE_DEBOUNCE_MS, and zero-peer fast-fail', async () => {
    expect(isLoopbackStreamUrl('http://127.0.0.1:45555/local-stream-proxy/tok/s1/video')).toBe(true);
    expect(isLoopbackStreamUrl('http://localhost:3045/api/stream?infoHash=abc')).toBe(true);
    expect(isLoopbackStreamUrl('https://cdn.example.com/video.mp4')).toBe(false);

    const proxyOpts = buildVlcInitOptions(
      { Referer: 'https://upstream.example/', Cookie: 'cf=123', 'User-Agent': 'CustomUA' },
      true,
      { isLocalhost: true, isLocalProxy: true }
    );
    expect(proxyOpts).toContain('--network-caching=4000');
    expect(proxyOpts).toContain('--prefetch-buffer-size=16384');
    expect(proxyOpts).toContain('--prefetch-read-size=1048576');
    expect(proxyOpts.some((o) => o.startsWith('--http-referrer='))).toBe(false);
    expect(proxyOpts.some((o) => o.startsWith('--http-cookies='))).toBe(false);
    expect(proxyOpts.some((o) => o.startsWith('--http-user-agent='))).toBe(false);

    expect(SEEK_COALESCE_DEBOUNCE_MS).toBeLessThanOrEqual(200);

    // Zero-peer fast-fail during multi-candidate fallback
    let statusPolls = 0;
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/status')) {
        statusPolls += 1;
        return { ok: true, json: async () => ({ ok: true, ready: false, numPeers: 0 }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    });

    const hash = '4'.repeat(40);
    const prepPromise = prepareGatewayTorrentStream(`http://127.0.0.1:3045/api/stream?infoHash=${hash}`, {
      timeoutMs: 10000,
      zeroPeerTimeoutMs: 500,
      pollIntervalMs: 100,
    });

    for (let i = 0; i < 8; i += 1) {
      await flushMicrotasks(4);
      jest.advanceTimersByTime(110);
    }
    const prepRes = await prepPromise;
    expect(prepRes.ready).toBe(false);
    expect(prepRes.reason).toBe('no-peers-timeout');
    expect(statusPolls).toBeGreaterThanOrEqual(2);
  });

  test('normalizeEpisodeTransitionInput ignores stale route targetAddonId when activeStream is provider.*', () => {
    const res = normalizeEpisodeTransitionInput({
      targetSeason: 1,
      targetEpisode: 2,
      activeStream: { addonId: 'provider.moviesdrive', quality: '1080p' },
      routeParams: { targetProvider: 'moviesdrive', targetAddonId: 'addon.torrentio' },
    });
    expect(res.provider).toBe('moviesdrive');
    expect(res.addonId).toBeNull();
  });

  test('cross-season Next Episode clears Season 1 targetPostLink and rollback restores playback position without re-showing initial overlay', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    extensionManager.getStreamForProvider.mockResolvedValue([]);
    searchAllAddons.mockResolvedValue([]);

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    // Dismiss initial overlay and advance playback to 1200s
    await act(async () => {
      latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 1200000, duration: 2700000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
      await flushMicrotasks();
    });

    // Next episode is S2E1 (crossing season 1 -> 2)
    await act(async () => {
      fireEvent.press(rendered.getByText('Next • S2E1'));
      await flushMicrotasks(14);
    });

    // Cross-season call must pass postLink = null instead of Season 1's targetPostLink
    expect(extensionManager.getStreamForProvider).toHaveBeenCalledWith(
      'moviesdrive',
      null,
      expect.objectContaining({ season: 2, episode: 1 }),
      'series',
      2,
      1,
      expect.anything()
    );

    // Since all lookups returned [], rollback must restore prev URL, show Alert, and NOT reset position to 00:00
    expect(alertSpy).toHaveBeenCalledWith('Episode Not Found', expect.any(String), expect.any(Array), expect.any(Object));
    await act(async () => {
      jest.advanceTimersByTime(80);
      await flushMicrotasks(6);
    });
    expect(rendered.queryByText('37:30')).not.toBeNull();

    alertSpy.mockRestore();
    rendered.unmount();
  });

  test('maybePrefetchNextEpisode caches addon streams so Next Episode starts without re-fetching', async () => {
    const mockAddon = { id: 'addon.torrentio', name: 'Torrentio', resolver: jest.fn() };
    getInbuiltAddons.mockReturnValue([mockAddon]);
    fetchStreamsFromAddon.mockResolvedValue([
      { addonId: 'addon.torrentio', addonName: 'Torrentio', quality: '1080p', url: 'https://cdn.example.com/s2e1-addon.mp4' },
    ]);

    mockRouteParams = Object.freeze({
      ...mockRouteParams,
      targetProvider: null,
      targetPostLink: null,
      targetAddonId: 'addon.torrentio',
      targetAddonName: 'Torrentio',
      stream: { addonId: 'addon.torrentio', quality: '1080p', url: 'https://cdn.example.com/s1e1.mp4' },
      selectedStream: { addonId: 'addon.torrentio', quality: '1080p', url: 'https://cdn.example.com/s1e1.mp4' },
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
      latestVlcProps().onPlaying();
      jest.advanceTimersByTime(1600);
      // Past 85% -> triggers maybePrefetchNextEpisode for S2E1
      latestVlcProps().onProgress({ currentTime: 2400000, duration: 2700000, isSeekable: true });
      await flushMicrotasks(10);
    });

    expect(fetchStreamsFromAddon).toHaveBeenCalledTimes(1);
    fetchStreamsFromAddon.mockClear();

    // Tap Next • S2E1 -> must reuse cached prefetched addon streams without calling fetchStreamsFromAddon again!
    await act(async () => {
      fireEvent.press(rendered.getByText('Next • S2E1'));
      await flushMicrotasks(12);
    });

    expect(fetchStreamsFromAddon).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockSetParams).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://cdn.example.com/s2e1-addon.mp4',
          season: 2,
          episode: 1,
        })
      );
    });

    rendered.unmount();
  });
});
