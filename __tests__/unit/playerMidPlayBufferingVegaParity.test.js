import React from 'react';
import { Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';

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
let mockVlcMountCount = 0;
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
        primary: '#3B82F6',
        accent: '#3B82F6',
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
    ReactActual.useEffect(() => {
      mockVlcMountCount += 1;
    }, []);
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
    installedProviders: [],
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
  isLocalProxyUrl: jest.fn((url) => typeof url === 'string' && url.includes('/local-stream-proxy/')),
}));

jest.mock('../../src/utils/GatewayReady', () => ({
  verifyAndRestartPolling: jest.fn(() => Promise.resolve(true)),
  waitForGatewayReady: jest.fn(() => Promise.resolve(true)),
}));

import PlayerScreen from '../../src/screens/PlayerScreen';
import {
  NO_VLC_RETRY_STATE,
  PLAYBACK_RETRY_RESET_MS,
  buildVlcInitOptions,
  decideVlcPlaybackRecovery,
  markVlcStreamLoaded,
  shouldShowMidPlayBuffering,
} from '../../src/screens/player/playerHelpers';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('PlayerScreen Mid-Play Buffering & Vega Parity Fixes', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    mockVlcMountCount = 0;
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/movie.mp4',
      title: 'Test Movie',
      mediaTitle: 'Test Movie',
      id: 'tt1234567',
      streamType: 'movie',
      startTime: 0,
      quality: '1080p',
      server: 'Direct',
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('1. buildVlcInitOptions caching, reconnects & anti-stutter flags', () => {
    test('uses 8000ms network/live caching and 3000ms file caching for remote HTTP/HLS streams', () => {
      const opts = buildVlcInitOptions({ Referer: 'https://cdn.example.com/' }, true);
      expect(opts).toContain('--network-caching=8000');
      expect(opts).toContain('--live-caching=8000');
      expect(opts).toContain('--file-caching=3000');
      expect(opts).toContain('--http-reconnect');
      expect(opts).not.toContain('--drop-late-frames');
      expect(opts).not.toContain('--skip-frames');
      expect(opts.some((o) => o.startsWith('--clock-jitter'))).toBe(false);
    });

    test('tunes local proxy and gateway loopback streams to 3000-5000ms without dropping read-ahead', () => {
      const proxyOpts = buildVlcInitOptions({ Referer: 'https://cdn.example/' }, true, {
        isLocalhost: true,
        isLocalProxy: true,
      });
      const gatewayOpts = buildVlcInitOptions({}, true, { isLocalhost: true, isLocalProxy: false });

      expect(proxyOpts).toContain(Platform.isTV ? '--network-caching=5000' : '--network-caching=4000');
      expect(proxyOpts).toContain(Platform.isTV ? '--live-caching=5000' : '--live-caching=4000');
      expect(proxyOpts).toContain('--http-reconnect');
      expect(gatewayOpts).toContain(Platform.isTV ? '--network-caching=3500' : '--network-caching=3000');
    });
  });

  describe('2. Minor bufferRate dip suppression & Vega decidePlaybackError discipline', () => {
    test('shouldShowMidPlayBuffering suppresses minor 90-99% dips while playback recently progressed', () => {
      const now = 50_000;
      expect(
        shouldShowMidPlayBuffering({
          overlayDismissed: true,
          isBufferingSignal: true,
          lastBufferRate: 94,
          hasResumeWatchdog: false,
          isSeeking: false,
          pendingSeekActive: false,
          nowMs: now,
          lastProgressRealTimeMs: now - 1800,
          lastSeekIssuedMs: 0,
          isPlaying: true,
        })
      ).toBe(false);

      expect(
        shouldShowMidPlayBuffering({
          overlayDismissed: true,
          isBufferingSignal: true,
          lastBufferRate: 94,
          hasResumeWatchdog: false,
          isSeeking: false,
          pendingSeekActive: false,
          nowMs: now,
          lastProgressRealTimeMs: now - 3000,
          lastSeekIssuedMs: 0,
          isPlaying: true,
        })
      ).toBe(true);
    });

    test('decideVlcPlaybackRecovery grants a single reload per 60s of stable playback', () => {
      const key = 'https://cdn.example.com/movie.mp4';
      const unloaded = decideVlcPlaybackRecovery(NO_VLC_RETRY_STATE, key, 10_000);
      expect(unloaded.action).toBe('error');

      const loaded = markVlcStreamLoaded(NO_VLC_RETRY_STATE, key, 10_000);
      const firstRetry = decideVlcPlaybackRecovery(loaded, key, 25_000);
      expect(firstRetry.action).toBe('retry');
      expect(firstRetry.state.retried).toBe(true);

      // Re-loaded right after retry, then dies again 15s later -> must NOT remount in a loop
      const reloaded = markVlcStreamLoaded(firstRetry.state, key, 26_000);
      const secondFailEarly = decideVlcPlaybackRecovery(reloaded, key, 41_000);
      expect(secondFailEarly.action).toBe('error');

      // Plays stably for >= 60s -> earns its retry back
      const secondFailAfterStable = decideVlcPlaybackRecovery(
        reloaded,
        key,
        26_000 + PLAYBACK_RETRY_RESET_MS + 100
      );
      expect(secondFailAfterStable.action).toBe('retry');
    });
  });

  describe('3. PlayerScreen runtime behavior: active refill protection, single dead-socket reload & stable props', () => {
    test('does NOT seek-nudge or remount while bufferRate is actively filling over 12s', async () => {
      const rendered = render(<PlayerScreen />);
      await act(async () => {
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(1);
      const initialSourceRef = latestVlcProps().source;

      // Start playback and dismiss initial overlay
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        for (let i = 1; i <= 5; i += 1) {
          latestVlcProps().onProgress({ currentTime: i * 1000, duration: 3600000, isSeekable: true });
        }
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      mockVlcSeek.mockClear();
      const mountsBeforeBuffer = mockVlcMountCount;

      // Simulate 12 seconds of mid-play rebuffering where bufferRate climbs 15 -> 40 -> 70 -> 95 -> 100
      for (const rate of [15, 40, 70, 95]) {
        await act(async () => {
          latestVlcProps().onBuffering({ bufferRate: rate });
          jest.advanceTimersByTime(3000);
          await flushMicrotasks();
        });
      }

      expect(mockVlcSeek).not.toHaveBeenCalled();
      expect(mockVlcMountCount).toBe(mountsBeforeBuffer);
      expect(latestVlcProps().source).toBe(initialSourceRef);

      await act(async () => {
        latestVlcProps().onBuffering({ bufferRate: 100 });
        latestVlcProps().onProgress({ currentTime: 6000, duration: 3600000, isSeekable: true });
      });

      expect(mockVlcMountCount).toBe(mountsBeforeBuffer);
      rendered.unmount();
    });

    test('performs one controlled remount at preserved position when both progress and buffer freeze for 16s, then escalates if it dies again', async () => {
      const rendered = render(<PlayerScreen />);
      await act(async () => {
        await flushMicrotasks();
      });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        for (let i = 1; i <= 8; i += 1) {
          latestVlcProps().onProgress({ currentTime: 120000 + i * 1000, duration: 3600000, isSeekable: true });
        }
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(1);
      mockVlcSeek.mockClear();

      // Freeze completely (bufferRate stuck at 0, no progress) for 16s
      await act(async () => {
        latestVlcProps().onBuffering({ bufferRate: 0 });
        jest.advanceTimersByTime(16500);
        await flushMicrotasks();
      });

      // Exactly 1 controlled remount, no soft seek nudge
      expect(mockVlcSeek).not.toHaveBeenCalled();
      expect(mockVlcMountCount).toBe(2);

      // Re-load and play briefly (< 60s), then freeze again -> must escalate to error instead of remount-looping
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        for (let i = 1; i <= 4; i += 1) {
          latestVlcProps().onProgress({ currentTime: 128000 + i * 1000, duration: 3600000, isSeekable: true });
        }
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      await act(async () => {
        latestVlcProps().onBuffering({ bufferRate: 0 });
        jest.advanceTimersByTime(17500);
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(2);
      expect(rendered.getByText('Retry')).toBeTruthy();
      rendered.unmount();
    });

    test('keeps vlcSource referentially stable across progress ticks and minor bufferRate flutter', async () => {
      const rendered = render(<PlayerScreen />);
      await act(async () => {
        await flushMicrotasks();
      });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 5000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      const stableSource = latestVlcProps().source;
      const mountsBefore = mockVlcMountCount;

      // Minor 92-100 buffer flutter while playback ticks forward
      await act(async () => {
        latestVlcProps().onProgress({ currentTime: 6000, duration: 3600000, isSeekable: true });
        latestVlcProps().onBuffering({ bufferRate: 94 });
        jest.advanceTimersByTime(600);
        latestVlcProps().onBuffering({ bufferRate: 100 });
        latestVlcProps().onProgress({ currentTime: 7000, duration: 3600000, isSeekable: true });
        latestVlcProps().onBuffering({ bufferRate: 92 });
        jest.advanceTimersByTime(600);
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(mountsBefore);
      expect(latestVlcProps().source).toBe(stableSource);
      rendered.unmount();
    });
  });
});
