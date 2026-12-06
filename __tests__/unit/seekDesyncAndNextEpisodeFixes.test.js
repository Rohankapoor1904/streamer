import React from 'react';
import { Alert, ActivityIndicator } from 'react-native';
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
  registerProxiedStream: jest.fn(async (url) => url),
  unregisterProxiedStream: jest.fn(async () => {}),
  isLocalProxyUrl: jest.fn(() => false),
}));

import PlayerScreen from '../../src/screens/PlayerScreen';
import { extensionManager } from '../../src/utils/ExtensionManager';
import { searchAllAddons, getInbuiltAddons, fetchStreamsFromAddon } from '../../src/utils/addons';
import { SEEK_COALESCE_DEBOUNCE_MS, SEEK_BUFFER_GRACE_MS } from '../../src/screens/player/playerHelpers';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('PlayerScreen Behavioral Seek Coalescing, Buffering Recovery & Episode Switching', () => {
  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({ ok: true }) }));
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/s1e1.mp4',
      title: 'Show S1 E1',
      mediaTitle: 'Show',
      mediaType: 'series',
      id: 'tt5555555',
      season: 1,
      episode: 1,
      quality: '1080p',
      server: 'HubCloud',
      targetProvider: 'moviesdrive',
      targetAddonId: 'provider.moviesdrive',
      episodeList: [
        { season: 1, episode: 1, title: 'Ep 1' },
        { season: 1, episode: 2, title: 'Ep 2' },
        { season: 1, episode: 3, title: 'Ep 3' },
      ],
      meta: { id: 'tt5555555', name: 'Show', type: 'series', runtime: 45 },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Issue 1: Seek Coalescing, Boundary Clamp & Buffering Recovery', () => {
    test('rapid consecutive +10s seek presses coalesce into a single native seek clamped to [0, duration - 1]', async () => {
      jest.useFakeTimers();
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        url: 'http://127.0.0.1:3045/api/stream?infoHash=' + 'a'.repeat(40) + '&fileIdx=0',
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Start playback at t=985s of a 1000s episode
      await act(async () => {
        latestVlcProps().onLoad({ duration: 1000000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 985000, duration: 1000000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        await flushMicrotasks();
      });

      const fwdBtn = rendered.getByLabelText('Fast forward 10 seconds');
      mockVlcSeek.mockClear();

      // Rapidly tap +10s three times (+30s requested -> 985 + 30 = 1015, clamped to 999 = duration - 1)
      await act(async () => {
        fireEvent.press(fwdBtn);
        jest.advanceTimersByTime(80);
        fireEvent.press(fwdBtn);
        jest.advanceTimersByTime(80);
        fireEvent.press(fwdBtn);
      });

      // Native seek has NOT fired yet while taps coalesce
      expect(mockVlcSeek).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 50);
        await flushMicrotasks();
      });

      expect(mockVlcSeek).toHaveBeenCalledTimes(1);
      const sentRatio = mockVlcSeek.mock.calls[0][0];
      expect(sentRatio).toBeGreaterThanOrEqual(0.998);
      expect(sentRatio).toBeLessThanOrEqual(0.999999);

      rendered.unmount();
    });

    test('buffering spinner stays suppressed during post-seek grace and clears cleanly when onPlaying / progress resumes', async () => {
      jest.useFakeTimers();
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Dismiss initial loading overlay cleanly
      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 100000, duration: 2700000, isSeekable: true });
        jest.advanceTimersByTime(2600);
        latestVlcProps().onProgress({ currentTime: 101000, duration: 2700000, isSeekable: true });
        latestVlcProps().onPlaying();
        await flushMicrotasks();
      });

      // Trigger a seek and simulate an immediate transient bufferRate drop right after
      const fwdBtn = rendered.getByLabelText('Fast forward 10 seconds');
      await act(async () => {
        fireEvent.press(fwdBtn);
        jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 20);
        latestVlcProps().onBuffering({ bufferRate: 10 });
        jest.advanceTimersByTime(Math.max(100, SEEK_BUFFER_GRACE_MS - 100));
        await flushMicrotasks();
      });

      // Mid-play buffering spinner should NOT appear during seek grace
      const midSpinnersDuringGrace = rendered.UNSAFE_queryAllByType(ActivityIndicator);
      expect(midSpinnersDuringGrace.length).toBe(0);

      // Even if a stall sets buffering after grace expires, advancing progress/playing clears it unconditionally
      await act(async () => {
        jest.advanceTimersByTime(3000);
        latestVlcProps().onBuffering({ bufferRate: 25 });
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      await act(async () => {
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 112000, duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 113000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      expect(rendered.UNSAFE_queryAllByType(ActivityIndicator).length).toBe(0);
      rendered.unmount();
    });
  });

  describe('Issue 2: Next Episode, Episodes Drawer, Race Safety & Smart Torrent Destruction', () => {
    test('Next Episode button resolves same provider + matching resolution first even when targetAddonId holds provider.*', async () => {
      extensionManager.getStreamForProvider.mockImplementation(async (_prov, _link, _meta, _type, _s, epNum) => {
        if (epNum === 2) {
          return [
            { addonId: 'provider.moviesdrive', server: 'FilePress', quality: '720p', url: 'https://cdn.example.com/s1e2-720.mp4' },
            { addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '1080p', url: 'https://cdn.example.com/s1e2-1080.mp4' },
          ];
        }
        return [];
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      const nextBtn = rendered.getByText('Next • S1E2');
      await act(async () => {
        fireEvent.press(nextBtn);
        await flushMicrotasks(12);
      });

      // Extension provider must be queried with S1E2 without erroneously invoking addon search
      expect(extensionManager.getStreamForProvider).toHaveBeenCalledWith(
        'moviesdrive',
        null,
        expect.objectContaining({ season: 1, episode: 2, preferredQuality: '1080p' }),
        'series',
        1,
        2,
        expect.anything()
      );
      expect(searchAllAddons).not.toHaveBeenCalled();

      await waitFor(() => {
        expect(mockSetParams).toHaveBeenCalledWith(
          expect.objectContaining({
            url: 'https://cdn.example.com/s1e2-1080.mp4',
            season: 1,
            episode: 2,
          })
        );
      });

      rendered.unmount();
    });

    test('Episodes List selection supersedes an older slow episode resolution cleanly via generation/AbortController guard', async () => {
      jest.useFakeTimers();
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      let resolveEp2;
      const ep2Signals = [];

      extensionManager.getStreamForProvider.mockImplementation((_prov, _link, _meta, _type, _s, epNum, signal) => {
        if (epNum === 2) {
          ep2Signals.push(signal);
          return new Promise((resolve) => {
            resolveEp2 = resolve;
          });
        }
        return Promise.resolve([
          { addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '1080p', url: 'https://cdn.example.com/s1e3-1080.mp4' },
        ]);
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 2251000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      // Trigger slow Ep 2 via Next Episode button while video continues running
      await act(async () => {
        fireEvent.press(rendered.getByText('Next • S1E2'));
        await flushMicrotasks();
      });
      expect(ep2Signals).toHaveLength(1);
      expect(ep2Signals[0]?.aborted).toBe(false);

      // While Ep 2 is still in flight, open Episodes List and tap Ep 3 to supersede it
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Episodes List'));
        jest.advanceTimersByTime(100);
        await flushMicrotasks();
      });

      await act(async () => {
        fireEvent.press(rendered.getByText(/Ep 3/));
        jest.advanceTimersByTime(100);
        await flushMicrotasks(12);
      });

      // Ep 2 AbortSignal should have been aborted by superseding Ep 3 request
      expect(ep2Signals[0]?.aborted).toBe(true);
      expect(mockSetParams).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://cdn.example.com/s1e3-1080.mp4',
          season: 1,
          episode: 3,
        })
      );

      // Late Ep 2 response must be ignored completely and NEVER overwrite Ep 3
      mockSetParams.mockClear();
      await act(async () => {
        resolveEp2?.([{ addonId: 'provider.moviesdrive', quality: '1080p', url: 'https://cdn.example.com/stale-s1e2.mp4' }]);
        await flushMicrotasks(10);
      });
      expect(mockSetParams).not.toHaveBeenCalled();

      alertSpy.mockRestore();
      rendered.unmount();
    });

    test('destroys old torrent infoHash when switching hashes, preserves infoHash for season-pack episodes', async () => {
      const oldHash = '1'.repeat(40);
      const newHash = '2'.repeat(40);
      const baseSeriesParams = {
        ...mockRouteParams,
        targetProvider: null,
        targetAddonId: 'addon.torrentio',
      };

      // Case A: Switching between two DIFFERENT torrent hashes calls /api/destroy for oldHash
      mockRouteParams = Object.freeze({
        ...baseSeriesParams,
        url: `http://127.0.0.1:3045/api/stream?infoHash=${oldHash}&fileIdx=0`,
      });
      const mockAddon = { id: 'addon.torrentio', name: 'Torrentio', resolver: jest.fn() };
      getInbuiltAddons.mockReturnValue([mockAddon]);
      fetchStreamsFromAddon.mockImplementation(async (_addon, _type, _id, _s, epNum) => {
        if (epNum === 2) {
          return [
            { addonId: 'addon.torrentio', isTorrent: true, infoHash: newHash, fileIdx: 0, quality: '1080p', title: 'S1E2 Different Hash' },
          ];
        }
        return [];
      });

      const renderedA = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });
      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      global.fetch.mockClear();
      await act(async () => {
        fireEvent.press(renderedA.getByText('Next • S1E2'));
        await flushMicrotasks(12);
      });

      expect(global.fetch).toHaveBeenCalledWith(
        `http://127.0.0.1:3045/api/destroy?infoHash=${oldHash}`,
        expect.anything()
      );
      renderedA.unmount();

      // Case B: Switching within the SAME season-pack infoHash (different fileIdx) does NOT destroy oldHash
      mockVlcPropsHistory = [];
      mockSetParams.mockClear();
      global.fetch.mockClear();
      mockRouteParams = Object.freeze({
        ...baseSeriesParams,
        url: `http://127.0.0.1:3045/api/stream?infoHash=${oldHash}&fileIdx=0`,
      });
      fetchStreamsFromAddon.mockImplementation(async (_addon, _type, _id, _s, epNum) => {
        if (epNum === 2) {
          return [
            { addonId: 'addon.torrentio', isTorrent: true, infoHash: oldHash, fileIdx: 1, quality: '1080p', title: 'S1E2 Season Pack' },
          ];
        }
        return [];
      });

      const renderedB = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });
      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2250000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      global.fetch.mockClear();
      await act(async () => {
        fireEvent.press(renderedB.getByText('Next • S1E2'));
        await flushMicrotasks(12);
      });

      const destroyCalls = global.fetch.mock.calls.filter(([u]) => String(u).includes('/api/destroy'));
      expect(destroyCalls).toHaveLength(0);
      await waitFor(() => {
        expect(mockSetParams).toHaveBeenCalledWith(
          expect.objectContaining({
            url: expect.stringContaining(`infoHash=${oldHash}&fileIdx=1`),
            season: 1,
            episode: 2,
          })
        );
      });
      renderedB.unmount();
    });
  });
});
