import React from 'react';
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as MediaLibrary from 'expo-media-library';
import { act, fireEvent, render, renderHook } from '@testing-library/react-native';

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
const mockVlcSnapshot = jest.fn();
let mockBottomMenuRowPropsHistory = [];
let mockTvEventCallback = null;

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(() => Promise.resolve({ exists: true, size: 4096 })),
  documentDirectory: 'file:///data/user/0/com.rohan.admclone/files/',
  cacheDirectory: 'file:///data/user/0/com.rohan.admclone/cache/',
  EncodingType: { UTF8: 'utf8', BASE64: 'base64' },
  readAsStringAsync: jest.fn(() => Promise.resolve('')),
  writeAsStringAsync: jest.fn(() => Promise.resolve()),
  readDirectoryAsync: jest.fn(() => Promise.resolve([])),
  deleteAsync: jest.fn(() => Promise.resolve()),
  makeDirectoryAsync: jest.fn(() => Promise.resolve()),
}));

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
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true, status: 'granted' })),
  getPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  createAssetAsync: jest.fn(() => Promise.resolve({ id: 'asset-1' })),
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
  settings: { darkMode: true, audioLanguage: 'None', preferEmbeddedAudio: true },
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

jest.mock('../../src/screens/player/PlayerSubComponents', () => {
  const actual = jest.requireActual('../../src/screens/player/PlayerSubComponents');
  const ReactActual = require('react');
  const WrappedBottomMenuRow = ReactActual.memo((props) => {
    mockBottomMenuRowPropsHistory.push(props);
    return ReactActual.createElement(actual.BottomMenuRow, props);
  });
  return {
    ...actual,
    BottomMenuRow: WrappedBottomMenuRow,
  };
});

jest.mock('react-native-vlc-media-player', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  const VLCPlayer = ReactActual.forwardRef((props, ref) => {
    ReactActual.useEffect(() => {
      mockVlcMountCount += 1;
    }, []);
    ReactActual.useImperativeHandle(ref, () => ({
      seek: mockVlcSeek,
      snapshot: mockVlcSnapshot,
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
import { searchAllAddons, getInbuiltAddons } from '../../src/utils/addons';
import { usePlayerTracks } from '../../src/screens/player/usePlayerTracks';
import { useVideoSettings } from '../../src/screens/player/useVideoSettings';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('PlayerScreen & Player Hook Bugfixes', () => {
  beforeEach(async () => {
    jest.useRealTimers();
    jest.clearAllMocks();
    await AsyncStorage.clear();
    mockVlcPropsHistory = [];
    mockBottomMenuRowPropsHistory = [];
    mockVlcMountCount = 0;
    mockTvEventCallback = null;
    mockDownloadCtx.settings = { darkMode: true, audioLanguage: 'None', preferEmbeddedAudio: true };
    mockDownloadCtx.addons = [];
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({ ok: true }) }));
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/movie-1080p.mp4',
      title: 'Test Movie',
      mediaTitle: 'Test Movie',
      mediaType: 'movie',
      id: 'tt1234567',
      startTime: 0,
      meta: { id: 'tt1234567', name: 'Test Movie', type: 'movie', runtime: 120 },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('1. Backward timeline scrub/tap preserves pre-seek startPos and never snaps back on stale progress ticks', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 1000000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 300000, duration: 1000000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 301000, duration: 1000000, isSeekable: true });
      await flushMicrotasks();
    });

    const timelineView = rendered.root.findAll(
      (n) =>
        typeof n.props?.onResponderGrant === 'function' &&
        typeof n.props?.onResponderRelease === 'function' &&
        typeof n.props?.onLayout === 'function'
    )[0];
    expect(timelineView).toBeTruthy();

    await act(async () => {
      timelineView.props.onLayout({ nativeEvent: { layout: { width: 1000 } } });
      await flushMicrotasks();
    });

    mockVlcSeek.mockClear();

    // Tap/scrub backward from ~301s to 100s (locationX = 100 / 1000 * 1000s = 100s)
    await act(async () => {
      timelineView.props.onResponderGrant({ nativeEvent: { pageX: 100, locationX: 100 } });
      timelineView.props.onResponderRelease({ nativeEvent: { pageX: 100 } });
      await flushMicrotasks();
    });

    expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(100 / 1000, 3));
    expect(rendered.getByText('01:40')).toBeTruthy();

    // Stale pre-seek tick at 301s must NOT snap the UI back to 05:01
    await act(async () => {
      jest.advanceTimersByTime(300);
      latestVlcProps().onProgress({ currentTime: 301000, duration: 1000000, isSeekable: true });
      await flushMicrotasks();
    });
    expect(rendered.getByText('01:40')).toBeTruthy();
    expect(rendered.queryByText('05:01')).toBeNull();

    // Real backward landing tick at 100.5s clears seeking guard and updates cleanly
    await act(async () => {
      jest.advanceTimersByTime(300);
      latestVlcProps().onProgress({ currentTime: 100500, duration: 1000000, isSeekable: true });
      await flushMicrotasks();
    });
    expect(rendered.getByText('01:40')).toBeTruthy();

    rendered.unmount();
  });

  test('2. Caps refreshCurrentStream() retries across same-URL and new-URL failures so error card surfaces', async () => {
    jest.useFakeTimers();
    let refreshAttempt = 0;
    extensionManager.getStreamForProvider.mockImplementation(async (_provider, _link, opts) => {
      if (!opts?.fastPreferred) {
        return [];
      }
      refreshAttempt += 1;
      // First refresh returns same dead URL, second refresh returns a new dead URL
      return [{
        url: refreshAttempt === 1
          ? 'https://cdn.example.com/broken-initial.mp4'
          : `https://cdn.example.com/broken-token-${refreshAttempt}.mp4`,
        quality: '1080p',
      }];
    });

    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/broken-initial.mp4',
      title: 'Broken Movie',
      mediaTitle: 'Broken Movie',
      mediaType: 'movie',
      id: 'tt7777777',
      startTime: 0,
      targetProvider: 'moviesdrive',
      targetPostLink: 'https://provider.example/post',
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    const exhaustInitialRetries = async (count) => {
      for (let i = 0; i < count; i += 1) {
        await act(async () => {
          latestVlcProps().onError();
          jest.advanceTimersByTime(2100);
          await flushMicrotasks();
        });
      }
    };

    // Initial URL fails 2 auto-retries -> triggers refresh #1 (same dead URL)
    await exhaustInitialRetries(2);
    await act(async () => {
      latestVlcProps().onError();
      await flushMicrotasks();
    });
    expect(refreshAttempt).toBe(1);

    // Same dead URL fails immediately -> triggers refresh #2 (new dead URL)
    await act(async () => {
      latestVlcProps().onError();
      await flushMicrotasks();
    });
    expect(refreshAttempt).toBe(2);

    // New dead URL exhausts its 2 auto-retries -> MAX_AUTO_REFRESHES (2) prevents refresh #3 and surfaces error card
    await exhaustInitialRetries(2);
    await act(async () => {
      latestVlcProps().onError();
      jest.advanceTimersByTime(26000);
      await flushMicrotasks();
    });

    expect(refreshAttempt).toBe(2);
    expect(rendered.getByText('Playback Error')).toBeTruthy();
    expect(rendered.getByText('Choose Another Stream')).toBeTruthy();

    rendered.unmount();
  });

  test('3. Filters -1 Disable audio track, clears saved audio lang on Default, and switches libVLC back to first valid track', async () => {
    const { result } = renderHook(() => usePlayerTracks({ showQuickToast: jest.fn() }));
    await act(async () => { await flushMicrotasks(); });

    act(() => {
      result.current.syncLoadedTracks({
        audioTracks: [
          { id: -1, name: 'Disable' },
          { id: 1, name: 'Track 1 - [Japanese]' },
          { id: 2, name: 'Track 2 - [Hindi]' },
        ],
      });
    });

    expect(result.current.availableAudioTracks).toEqual([
      { id: 1, name: 'Track 1 - [Japanese]' },
      { id: 2, name: 'Track 2 - [Hindi]' },
    ]);
    expect(result.current.vlcAudioTrackProp).toBeUndefined();

    act(() => {
      result.current.setSelectedVlcAudioTrack(2);
      result.current.rememberAudioTrack({ id: 2, name: 'Track 2 - [Hindi]' });
    });
    expect(result.current.selectedVlcAudioTrack).toBe(2);
    expect(result.current.vlcAudioTrackProp).toBe(2);
    expect(result.current.preferredAudioLangRef.current).toBe('hin');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('@adm_last_audio_lang', 'hin');

    // Switching back to Default / Original Audio clears stored language and passes track 1 (>= 0) so libVLC actually switches
    act(() => {
      result.current.selectDefaultAudioTrack();
    });
    expect(result.current.selectedVlcAudioTrack).toBe(-1);
    expect(result.current.preferredAudioLangRef.current).toBeNull();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('@adm_last_audio_lang');
    expect(result.current.vlcAudioTrackProp).toBe(1);
  });

  test('4. Holding Play/Pause for 2x boost keeps playback running on release and excludes boost from controls auto-hide', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 60000, duration: 3600000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 61500, duration: 3600000, isSeekable: true });
      await flushMicrotasks();
    });

    const playPauseBtn = rendered.getByLabelText('Pause');
    expect(latestVlcProps().paused).toBe(false);
    expect(latestVlcProps().rate).toBe(1);

    // Hold Play/Pause for > 450ms -> 2x boost activates and stays active past control auto-hide window
    await act(async () => {
      fireEvent(playPauseBtn, 'pressIn');
      jest.advanceTimersByTime(460);
      fireEvent(playPauseBtn, 'longPress');
      await flushMicrotasks();
    });
    expect(latestVlcProps().rate).toBe(2);

    await act(async () => {
      for (let t = 1; t <= 6; t += 1) {
        jest.advanceTimersByTime(1000);
        latestVlcProps().onProgress({ currentTime: 61500 + t * 2000, duration: 3600000, isSeekable: true });
      }
      await flushMicrotasks();
    });
    // Controls remain visible while boosting
    expect(rendered.getByLabelText('Pause')).toBeTruthy();

    // Releasing (even if onPress fires right after pressOut) restores 1x speed and does NOT pause
    await act(async () => {
      fireEvent(playPauseBtn, 'pressOut');
      fireEvent.press(playPauseBtn);
      await flushMicrotasks();
    });
    expect(latestVlcProps().rate).toBe(1);
    expect(latestVlcProps().paused).toBe(false);

    // Subsequent short tap toggles pause normally
    await act(async () => {
      jest.advanceTimersByTime(100);
      fireEvent.press(playPauseBtn);
      await flushMicrotasks();
    });
    expect(latestVlcProps().paused).toBe(true);

    rendered.unmount();
  });

  test('5. Frame snapshot strips file:// for native vlc.snapshot() while keeping file:// URI for FileSystem and MediaLibrary', async () => {
    jest.useFakeTimers();
    const origCacheDir = FileSystem.cacheDirectory;
    FileSystem.cacheDirectory = 'file:///data/user/0/com.rohan.admclone/cache/';
    FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 4096 });

    try {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 30000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 32000, duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      const moreBtn = rendered.getByLabelText('More Options');
      await act(async () => {
        fireEvent.press(moreBtn);
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('Frame Snapshot'));
        jest.advanceTimersByTime(400);
        await flushMicrotasks();
      });

      expect(mockVlcSnapshot).toHaveBeenCalledTimes(1);
      const nativePath = mockVlcSnapshot.mock.calls[0][0];
      expect(nativePath).toMatch(/^\/data\/user\/0\/com\.rohan\.admclone\/cache\/streamer_snapshot_\d+\.png$/);
      expect(nativePath).not.toContain('file://');

      expect(FileSystem.getInfoAsync).toHaveBeenCalledWith(`file://${nativePath}`);
      expect(MediaLibrary.createAssetAsync).toHaveBeenCalledWith(`file://${nativePath}`);

      rendered.unmount();
    } finally {
      FileSystem.cacheDirectory = origCacheDir;
    }
  });

  test('6. Dismissing Up Next card suppresses beginAutoNext() when episode finishes in onVlcEnd', async () => {
    jest.useFakeTimers();
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/s1e1.mp4',
      title: 'Test Series S1E1',
      mediaTitle: 'Test Series',
      mediaType: 'series',
      id: 'tt9999999',
      season: 1,
      episode: 1,
      startTime: 0,
      meta: {
        id: 'tt9999999',
        name: 'Test Series',
        type: 'series',
        videos: [
          { season: 1, episode: 1, title: 'Ep 1', runtime: 45 },
          { season: 1, episode: 2, title: 'Ep 2', runtime: 45 },
        ],
      },
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
      latestVlcProps().onPlaying();
      // Near end (2660 / 2700 = 98.5%) -> Up Next card shows
      latestVlcProps().onProgress({ currentTime: 2660000, duration: 2700000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 2662000, duration: 2700000, isSeekable: true });
      await flushMicrotasks();
    });

    const dismissBtn = rendered.getByLabelText('Dismiss next episode preview');
    await act(async () => {
      fireEvent.press(dismissBtn);
      await flushMicrotasks();
    });

    // Episode ends -> must NOT trigger auto-next countdown or advance
    await act(async () => {
      latestVlcProps().onEnd();
      jest.advanceTimersByTime(15000);
      await flushMicrotasks();
    });

    expect(rendered.queryByText(/Playing automatically in/)).toBeNull();
    expect(extensionManager.getStreamForProvider).not.toHaveBeenCalled();
    expect(searchAllAddons).not.toHaveBeenCalled();

    rendered.unmount();
  });

  test('7. Repeat Mode resets progress/seek refs and remounts VlcPlayer cleanly after EndReached without dropping ct=0 ticks', async () => {
    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 1200000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 1190000, duration: 1200000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 1192000, duration: 1200000, isSeekable: true });
      await flushMicrotasks();
    });

    // Toggle Repeat Mode ON via More menu
    await act(async () => {
      fireEvent.press(rendered.getByLabelText('More Options'));
      await flushMicrotasks();
    });
    await act(async () => {
      fireEvent.press(rendered.getByText('Repeat Video'));
      await flushMicrotasks();
    });

    const mountsBeforeEnd = mockVlcMountCount;
    await act(async () => {
      latestVlcProps().onEnd();
      await flushMicrotasks();
    });

    expect(mockVlcMountCount).toBe(mountsBeforeEnd + 1);
    expect(latestVlcProps().paused).toBe(false);

    // Replay ticks starting at ct=0 must NOT be dropped by stale priorLivePos guard
    await act(async () => {
      latestVlcProps().onLoad({ duration: 1200000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 0, duration: 1200000, isSeekable: true });
      jest.advanceTimersByTime(1100);
      latestVlcProps().onProgress({ currentTime: 5000, duration: 1200000, isSeekable: true });
      await flushMicrotasks();
    });
    expect(rendered.getByText('00:05')).toBeTruthy();

    rendered.unmount();
  });

  test('8. Memoizes onBeforeContentFitChange so BottomMenuRow onCycleContentFit stays stable across 250ms progress ticks', async () => {
    const onBeforeSpy = jest.fn();
    const { result, rerender } = renderHook(
      ({ toast }) => useVideoSettings({ showQuickToast: toast, onBeforeContentFitChange: onBeforeSpy }),
      { initialProps: { toast: jest.fn() } }
    );
    const firstCycleFn = result.current.cycleContentFit;
    rerender({ toast: result.current.cycleContentFit ? jest.fn() : undefined });
    expect(typeof firstCycleFn).toBe('function');

    jest.useFakeTimers();
    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    await act(async () => {
      latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 10000, duration: 3600000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 12000, duration: 3600000, isSeekable: true });
      await flushMicrotasks();
    });

    const firstRowProps = mockBottomMenuRowPropsHistory[mockBottomMenuRowPropsHistory.length - 1];
    await act(async () => {
      jest.advanceTimersByTime(300);
      latestVlcProps().onProgress({ currentTime: 13000, duration: 3600000, isSeekable: true });
      await flushMicrotasks();
    });
    const secondRowProps = mockBottomMenuRowPropsHistory[mockBottomMenuRowPropsHistory.length - 1];

    expect(secondRowProps.onCycleContentFit).toBe(firstRowProps.onCycleContentFit);
    rendered.unmount();
  });

  test('9. handleExternalPlay launches external player before touching gateway session and preserves in-app playback when none is installed', async () => {
    jest.useFakeTimers();
    const origOs = Platform.OS;
    Platform.OS = 'android';
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const intentSpy = jest.spyOn(IntentLauncher, 'startActivityAsync').mockRejectedValue(new Error('No handler'));
    const linkSpy = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('Cannot open'));

    const gatewayUrl = 'http://127.0.0.1:3045/api/stream?infoHash=0123456789abcdef0123456789abcdef01234567&fileIdx=0';
    mockRouteParams = Object.freeze({
      url: gatewayUrl,
      title: 'Torrent Movie',
      mediaTitle: 'Torrent Movie',
      mediaType: 'movie',
      id: 'tt5555555',
      startTime: 0,
    });

    try {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 10000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 12000, duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      global.fetch.mockClear();

      // Open External Player when no player is installed -> must NOT call /api/destroy or pause or goBack
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('More Options'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('External Player'));
        await flushMicrotasks();
      });

      expect(alertSpy).toHaveBeenCalledWith('No Video Player Found', expect.any(String));
      expect(mockNavigationObj.goBack).not.toHaveBeenCalled();
      expect(latestVlcProps().paused).toBe(false);
      expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/api/destroy'))).toBe(false);

      // Now simulate external player installed -> must NOT race /api/destroy against external /api/stream
      intentSpy.mockResolvedValueOnce({ resultCode: 0 });
      // Re-show controls after More modal closed before opening More Options again
      await act(async () => {
        const tapZone = rendered.root.findAll((n) => typeof n.props?.onPress === 'function')[0];
        fireEvent.press(tapZone);
        jest.advanceTimersByTime(350);
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('More Options'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('External Player'));
        await flushMicrotasks();
      });

      expect(mockNavigationObj.goBack).toHaveBeenCalledTimes(1);
      rendered.unmount();
      expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/api/destroy'))).toBe(false);
    } finally {
      Platform.OS = origOs;
      alertSpy.mockRestore();
      intentSpy.mockRestore();
      linkSpy.mockRestore();
    }
  });

  test('10. Allows < 5m VLC duration to override metadata runtime and keeps hydrateStreams selectedStreamIndex synced', async () => {
    jest.useFakeTimers();
    let resolveStreams;
    getInbuiltAddons.mockReturnValue([{ id: 'inapp.streamer', name: 'Streamer' }]);
    searchAllAddons.mockImplementation(() => new Promise((res) => { resolveStreams = res; }));

    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/active-clip.mp4',
      title: 'Short Clip',
      mediaTitle: 'Short Clip',
      mediaType: 'movie',
      id: 'tt3333333',
      startTime: 0,
      meta: { id: 'tt3333333', name: 'Short Clip', type: 'movie', runtime: 45 },
    });

    const rendered = render(<PlayerScreen />);
    await act(async () => { await flushMicrotasks(); });

    // Before VLC loads, metadata runtime (45:00) is shown
    expect(rendered.getByText('45:00')).toBeTruthy();

    // Real < 5m VLC duration (120s = 02:00) overrides pre-seeded metadata runtime
    await act(async () => {
      latestVlcProps().onLoad({ duration: 120000, isSeekable: true });
      latestVlcProps().onPlaying();
      latestVlcProps().onProgress({ currentTime: 30000, duration: 120000, isSeekable: true });
      jest.advanceTimersByTime(1600);
      latestVlcProps().onProgress({ currentTime: 32000, duration: 120000, isSeekable: true });
      await flushMicrotasks();
    });
    expect(rendered.getByText('02:00')).toBeTruthy();
    expect(rendered.queryByText('45:00')).toBeNull();

    // Hydrate streams returns items NOT containing active-clip.mp4 -> must NOT falsely highlight stream[0]
    await act(async () => {
      resolveStreams([
        { url: 'https://cdn.example.com/other-1080p.mp4', quality: '1080p', server: 'OtherA' },
        { url: 'https://cdn.example.com/other-720p.mp4', quality: '720p', server: 'OtherB' },
      ]);
      await flushMicrotasks();
    });

    // active-clip.mp4 stays mounted (not switched) and Quality modal does not highlight OtherA unless matched
    expect(latestVlcProps().source.uri).toBe('https://cdn.example.com/active-clip.mp4');
    rendered.unmount();
  });

  test('11. TVEventHandler ignores D-pad playback actions while player controls are locked', async () => {
    jest.useFakeTimers();
    const RN = require('react-native');
    const origIsTvDescriptor = Object.getOwnPropertyDescriptor(Platform, 'isTV');
    const origTvDescriptor = Object.getOwnPropertyDescriptor(RN, 'TVEventHandler');
    Object.defineProperty(Platform, 'isTV', {
      configurable: true,
      get: () => true,
    });
    class MockTVEventHandler {
      enable(_cmp, cb) {
        mockTvEventCallback = cb;
      }
      disable() {}
    }
    Object.defineProperty(RN, 'TVEventHandler', {
      configurable: true,
      writable: true,
      value: MockTVEventHandler,
    });

    try {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 120000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        latestVlcProps().onProgress({ currentTime: 121500, duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      // Lock screen
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Lock screen'));
        await flushMicrotasks();
      });

      expect(latestVlcProps().paused).toBe(false);
      expect(typeof mockTvEventCallback).toBe('function');
      mockVlcSeek.mockClear();

      // Send pause, fastForward, and back TV events while locked -> all must be ignored
      await act(async () => {
        mockTvEventCallback(null, { eventType: 'playPause', eventKeyAction: 0 });
        mockTvEventCallback(null, { eventType: 'pause', eventKeyAction: 0 });
        mockTvEventCallback(null, { eventType: 'fastForward', eventKeyAction: 0 });
        mockTvEventCallback(null, { eventType: 'back', eventKeyAction: 0 });
        await flushMicrotasks();
      });

      expect(latestVlcProps().paused).toBe(false);
      expect(mockVlcSeek).not.toHaveBeenCalled();
      expect(mockNavigationObj.goBack).not.toHaveBeenCalled();
      expect(rendered.getByText('Tap to unlock')).toBeTruthy();

      rendered.unmount();
    } finally {
      if (origIsTvDescriptor) {
        Object.defineProperty(Platform, 'isTV', origIsTvDescriptor);
      } else {
        delete Platform.isTV;
      }
      if (origTvDescriptor) {
        Object.defineProperty(RN, 'TVEventHandler', origTvDescriptor);
      } else {
        delete RN.TVEventHandler;
      }
    }
  });
});
