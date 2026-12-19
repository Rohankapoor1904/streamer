import React from 'react';
import fs from 'fs';
import path from 'path';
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
let vlcMountCount = 0;
let vlcUnmountCount = 0;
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
    ReactActual.useEffect(() => {
      vlcMountCount += 1;
      return () => {
        vlcUnmountCount += 1;
      };
    }, []);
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
import ContinueWatching from '../../src/utils/continueWatching';
import {
  registerProxiedStream,
  unregisterProxiedStream,
  isLocalProxyUrl,
} from '../../src/utils/localStreamProxy';
import {
  resolvePreferredTextTrack,
} from '../../src/screens/player/usePlayerSubtitles';
import {
  matchPreferredAudioTrackId,
} from '../../src/screens/player/usePlayerTracks';
import {
  SEEK_COALESCE_DEBOUNCE_MS,
  computeVlcSeekRatio,
} from '../../src/screens/player/playerHelpers';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('VLC Player 00:00 Reset Fixes (Aspect Ratio, Startup/Buffering, Rapid Seeking)', () => {
  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    vlcMountCount = 0;
    vlcUnmountCount = 0;
    ContinueWatching.getSavedProgress.mockResolvedValue(null);
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({ ok: true }) }));
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/movie-1080p.mp4',
      title: 'Test Movie',
      mediaTitle: 'Test Movie',
      mediaType: 'movie',
      id: 'tt1234567',
      meta: { id: 'tt1234567', name: 'Test Movie', type: 'movie', runtime: 120 },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('1. Cycling contentFit (cover -> fill -> cinema -> contain) never remounts VlcPlayer or changes source identity', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 7200000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 650000, duration: 7200000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 651500, duration: 7200000, isSeekable: true });
      await flushMicrotasks();
    });

    const initialSourceRef = latestVlcProps().source;
    expect(vlcMountCount).toBe(1);
    expect(vlcUnmountCount).toBe(0);
    mockVlcSeek.mockClear();

    const fitBtn = rendered.getByLabelText('Aspect Ratio');
    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        fireEvent.press(fitBtn);
        await flushMicrotasks();
      });
    }

    // VlcPlayer stayed mounted throughout all 4 aspect ratio cycles, kept identical source object, and did not reset to 0
    expect(vlcMountCount).toBe(1);
    expect(vlcUnmountCount).toBe(0);
    expect(latestVlcProps().source).toBe(initialSourceRef);
    expect(mockVlcSeek).not.toHaveBeenCalled();

    // Even if a platform reload fires onLoad right after an aspect ratio change, live position (~651.5s) is restored
    await act(async () => {
      fireEvent.press(fitBtn);
      latestVlcProps().onLoad({ duration: 7200000, isSeekable: true });
      await flushMicrotasks();
    });
    expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(651.5 / 7200, 3));

    rendered.unmount();
  });

  test('2. Bogus ct <= 0 / negative duration ticks and startup stalls never loop playback back to 00:00', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 5400000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 120000, duration: 5400000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 122000, duration: 5400000, isSeekable: true });
      await flushMicrotasks();
    });

    mockVlcSeek.mockClear();

    // Simulate VLC emitting bogus -1 / 0 progress ticks during buffer hiccup
    await act(async () => {
      latestVlcProps().onProgress({ currentTime: -1, duration: -1, isSeekable: true });
      latestVlcProps().onProgress({ currentTime: 0, duration: 5400000, isSeekable: true });
      await flushMicrotasks();
    });

    // Tapping +10s after a bogus 0 tick must advance from 122s -> 132s, NOT from 0s -> 10s
    await act(async () => {
      fireEvent.press(rendered.getByLabelText('Fast forward 10 seconds'));
      jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 30);
      await flushMicrotasks();
    });

    expect(mockVlcSeek).toHaveBeenCalledTimes(1);
    expect(mockVlcSeek.mock.calls[0][0]).toBeCloseTo(132 / 5400, 4);

    rendered.unmount();
  });

  test('3. Rapid +10s x5 taps and mixed +10s/-10s taps coalesce cleanly without snapping back or resetting to 00:00', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 300000, duration: 3600000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 301000, duration: 3600000, isSeekable: true });
      await flushMicrotasks();
    });

    const fwdBtn = rendered.getByLabelText('Fast forward 10 seconds');
    const rewBtn = rendered.getByLabelText('Rewind 10 seconds');
    mockVlcSeek.mockClear();

    // Tap +10s five times in quick succession (100ms apart) -> target 351s
    await act(async () => {
      for (let i = 0; i < 5; i += 1) {
        fireEvent.press(fwdBtn);
        jest.advanceTimersByTime(100);
      }
      // Tap -10s once before debounce expires -> target 341s
      fireEvent.press(rewBtn);
    });

    expect(mockVlcSeek).not.toHaveBeenCalled();

    // Stale pre-seek tick (301.2s) arriving before/during seek settlement must NOT release isSeekingRef
    await act(async () => {
      jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 30);
      latestVlcProps().onProgress({ currentTime: 301200, duration: 3600000, isSeekable: true });
      await flushMicrotasks();
    });

    expect(mockVlcSeek).toHaveBeenCalledTimes(1);
    expect(mockVlcSeek.mock.calls[0][0]).toBeCloseTo(341 / 3600, 4);

    // Another +10s tap while still settling must compound from 341s -> 351s (never back to 301.2s)
    mockVlcSeek.mockClear();
    await act(async () => {
      fireEvent.press(fwdBtn);
      jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 30);
      await flushMicrotasks();
    });

    expect(mockVlcSeek).toHaveBeenCalledTimes(1);
    expect(mockVlcSeek.mock.calls[0][0]).toBeCloseTo(351 / 3600, 4);

    rendered.unmount();
  });

  test('4. computeVlcSeekRatio handles partial native duration and invalid inputs safely', () => {
    expect(computeVlcSeekRatio({ targetSec: NaN, nativeDuration: 3600, effectiveDuration: 3600 })).toBe(0);
    // Partial native duration (< 300s) vs full metadata duration (>= 300s) must not clamp +50s to 1.0 EOF
    const ratio = computeVlcSeekRatio({
      targetSec: 500,
      nativeDuration: 120,
      effectiveDuration: 3600,
      seq: 1,
    });
    expect(ratio).toBeCloseTo(500 / 3600, 4);
    expect(ratio).toBeLessThan(0.5);
  });

  test('5. Native Android VLC patches & LocalStreamProxy safety guards are in place', () => {
    const patchVlc = fs.readFileSync(path.join(__dirname, '../../scripts/patch-vlc.js'), 'utf8');
    const proxySrc = fs.readFileSync(
      path.join(__dirname, '../../android/app/src/main/java/com/rohan/admclone/LocalStreamProxyModule.kt'),
      'utf8'
    );

    expect(patchVlc).toContain('PROP_RESIZE_MODE = "resizeMode"');
    expect(patchVlc).toContain('mActiveSourceKey = buildSourceKey(srcMap);');
    expect(patchVlc).toContain('applyResizeMode();');
    expect(patchVlc).toContain('Error reattaching surface to existing player');

    expect(proxySrc).toContain('onBeforeFirstWrite');
    expect(proxySrc).toContain('executeParallelWithBufferedFallback');
    expect(proxySrc).toContain('streamSingleWithReadAhead');
    expect(proxySrc).toContain('markUnsuitable(urlState)');
  });

  test('6. Disable Subtitles ("None") clears both embedded & external subtitles without remounting or losing position', async () => {
    jest.useFakeTimers();
    const { NativeModules, Platform } = require('react-native');
    const origOs = Platform.OS;
    const origProxy = NativeModules.LocalStreamProxyModule;
    Platform.OS = 'android';
    NativeModules.LocalStreamProxyModule = {
      registerStream: jest.fn(),
      unregisterStream: jest.fn(),
    };
    isLocalProxyUrl.mockReturnValue(false);

    try {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({
          duration: 3600000,
          isSeekable: true,
          textTracks: [
            { id: -1, name: 'Disable' },
            { id: 2, name: 'English [SRT]' },
            { id: 3, name: 'Spanish' },
          ],
          audioTracks: [
            { id: 1, name: 'Japanese' },
            { id: 2, name: 'English' },
          ],
        });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 240000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 242000, duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      // Default subtitle policy must respect "None" (-1), even when embedded tracks exist
      expect(latestVlcProps().textTrack).toBe(-1);
      // Preferred English audio track auto-matched
      expect(latestVlcProps().audioTrack).toBe(2);

      // Select embedded track #2 -> verify textTrack updates without remounting
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Subtitles'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('English [SRT]'));
        await flushMicrotasks();
      });
      expect(latestVlcProps().textTrack).toBe(2);
      expect(vlcMountCount).toBe(1);
      expect(vlcUnmountCount).toBe(0);

      // Show controls again via single-tap on video surface (onSubtitleOpenCb sets isControlsVisible=false)
      const firstTapZone = rendered.root.findAll((n) => typeof n.props?.onPress === 'function')[0];
      await act(async () => {
        fireEvent.press(firstTapZone);
        jest.advanceTimersByTime(350);
        await flushMicrotasks();
      });

      // Re-open subtitles modal and press "Disable Subtitles"
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Subtitles'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('Disable Subtitles'));
        await flushMicrotasks();
      });
      expect(latestVlcProps().textTrack).toBe(-1);
      expect(latestVlcProps().subtitleUri).toBe('');
      expect(vlcMountCount).toBe(1);
      expect(vlcUnmountCount).toBe(0);

      // Reveal controls again before tapping +10s
      await act(async () => {
        fireEvent.press(firstTapZone);
        jest.advanceTimersByTime(350);
        await flushMicrotasks();
      });

      // Verify rapid seek after subtitle change still anchors from 242s (not 0)
      mockVlcSeek.mockClear();
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Fast forward 10 seconds'));
        jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 30);
        await flushMicrotasks();
      });
      expect(mockVlcSeek).toHaveBeenCalledTimes(1);
      expect(mockVlcSeek.mock.calls[0][0]).toBeCloseTo(252 / 3600, 4);

      rendered.unmount();
    } finally {
      Platform.OS = origOs;
      NativeModules.LocalStreamProxyModule = origProxy;
    }
  });

  test('7. Seamless server switch preserves timestamp & proxy lifecycle, and auto-reverts on failed server', async () => {
    jest.useFakeTimers();
    const { NativeModules, Platform } = require('react-native');
    const origOs = Platform.OS;
    const origProxy = NativeModules.LocalStreamProxyModule;
    Platform.OS = 'android';
    NativeModules.LocalStreamProxyModule = {
      registerStream: jest.fn(),
      unregisterStream: jest.fn(),
    };

    registerProxiedStream.mockImplementation(async (rawUrl) => {
      if (rawUrl.includes('server-a')) return 'http://127.0.0.1:45555/stream-a';
      return 'http://127.0.0.1:45555/stream-b';
    });
    isLocalProxyUrl.mockImplementation((url) => typeof url === 'string' && url.startsWith('http://127.0.0.1:45555/'));

    mockRouteParams = Object.freeze({
      url: 'https://server-a.example.com/movie-1080p.mp4',
      title: 'Test Movie',
      mediaTitle: 'Test Movie',
      mediaType: 'movie',
      id: 'tt1234567',
      quality: '1080p',
      server: 'Server A',
      availableStreams: [
        {
          url: 'https://server-a.example.com/movie-1080p.mp4',
          quality: '1080p',
          name: 'Server A 1080p',
          server: 'Server A',
        },
        {
          url: 'https://server-b.example.com/movie-720p.mp4',
          quality: '720p',
          name: 'Server B 720p',
          server: 'Server B',
        },
      ],
      selectedStream: {
        url: 'https://server-a.example.com/movie-1080p.mp4',
        quality: '1080p',
        name: 'Server A 1080p',
        server: 'Server A',
      },
      meta: { id: 'tt1234567', name: 'Test Movie', type: 'movie', runtime: 120 },
    });

    try {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(12); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 5000000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 425000, duration: 5000000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 427000, duration: 5000000, isSeekable: true });
        await flushMicrotasks();
      });

      expect(latestVlcProps().source.uri).toBe('http://127.0.0.1:45555/stream-a');
      unregisterProxiedStream.mockClear();
      mockVlcSeek.mockClear();

      // Switch to 720p server via Quality & Servers modal
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Quality'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('Servers (2)'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('Server B 720p'));
        await flushMicrotasks(12);
      });

      // Previous proxy was unregistered and new stream carries startTime ~427s
      expect(unregisterProxiedStream).toHaveBeenCalledWith('http://127.0.0.1:45555/stream-a');
      expect(mockRouteParams.url).toBe('https://server-b.example.com/movie-720p.mp4');
      expect(mockRouteParams.startTime).toBeCloseTo(427, 1);
      expect(latestVlcProps().source.uri).toBe('http://127.0.0.1:45555/stream-b');

      // Simulate Server B failing all auto-retries (MAX_AUTO_RETRIES = 2, 2000ms apart) before starting playback
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await act(async () => {
          latestVlcProps().onError();
          jest.advanceTimersByTime(2100);
          await flushMicrotasks(10);
        });
      }
      // 3rd error exhausts auto-retry budget and triggers automatic revert to Server A
      await act(async () => {
        latestVlcProps().onError();
        await flushMicrotasks(12);
      });

      expect(mockRouteParams.url).toBe('https://server-a.example.com/movie-1080p.mp4');
      expect(mockRouteParams.startTime).toBeCloseTo(427, 1);
      expect(latestVlcProps().source.uri).toBe('http://127.0.0.1:45555/stream-a');

      // When Server A loads after auto-revert, it resumes at ~427s (never 00:00)
      await act(async () => {
        latestVlcProps().onLoad({ duration: 5000000, isSeekable: true });
        await flushMicrotasks();
      });
      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(427 / 5000, 3));

      rendered.unmount();
    } finally {
      Platform.OS = origOs;
      NativeModules.LocalStreamProxyModule = origProxy;
    }
  });

  test('8. Track selection helpers enforce "None" subtitle policy and match audio language preferences', () => {
    const textTracks = [
      { id: -1, name: 'Disable' },
      { id: 1, name: 'English' },
      { id: 2, name: 'Spanish' },
    ];
    expect(resolvePreferredTextTrack(textTracks, 'none', -1)).toBe(-1);
    expect(resolvePreferredTextTrack(textTracks, 'english', -1)).toBe(1);
    expect(resolvePreferredTextTrack(textTracks, 'none', 2)).toBe(-1);

    const audioTracks = [
      { id: 0, name: 'Original (Japanese)' },
      { id: 4, name: 'English [AAC 5.1]' },
    ];
    expect(matchPreferredAudioTrackId(audioTracks, 'English')).toBe(4);
    expect(matchPreferredAudioTrackId(audioTracks, 'None')).toBe(-1);
  });
});
