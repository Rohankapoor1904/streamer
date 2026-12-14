import fs from 'fs';
import path from 'path';
import React from 'react';
import { Alert, Linking, TouchableOpacity } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import Sharing from 'expo-sharing';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }), { virtual: true });
jest.mock('expo-image', () => {
  const mockClearDisk = jest.fn(() => Promise.resolve());
  const mockClearMem = jest.fn(() => Promise.resolve());
  const MockImage = (props) => require('react').createElement('Image', props);
  MockImage.clearDiskCache = mockClearDisk;
  MockImage.clearMemoryCache = mockClearMem;
  return { Image: MockImage };
});

jest.mock('react-native-safe-area-context', () => {
  const R = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaProvider: ({ children }) => R.createElement(View, null, children),
    SafeAreaView: ({ children, ...rest }) => R.createElement(View, rest, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockReset = jest.fn();
const mockParentNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    reset: mockReset,
    setOptions: jest.fn(),
    addListener: jest.fn(() => () => {}),
    getParent: () => ({ navigate: mockParentNavigate }),
  }),
  useFocusEffect: (cb) => {
    const R = require('react');
    R.useEffect(() => {
      const cleanup = typeof cb === 'function' ? cb() : undefined;
      return typeof cleanup === 'function' ? cleanup : undefined;
    }, []);
  },
}));

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: require('../../src/styles/theme').darkTheme,
    isDark: true,
    themeMode: 'dark',
    setThemeMode: jest.fn(),
    accentColor: 'violet',
    setAccentColor: jest.fn(),
    accents: {},
  }),
}));

let mockDownloadAppValue = {};
let mockDownloadDataValue = { downloads: [] };
jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => mockDownloadAppValue,
  useDownloadData: () => mockDownloadDataValue,
}));

const mockFetchMetaDetail = jest.fn();
const mockResolveImdbFromTmdb = jest.fn();
jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: (...args) => mockFetchMetaDetail(...args),
  resolveImdbFromTmdb: (...args) => mockResolveImdbFromTmdb(...args),
  prefetchStartupCatalog: jest.fn(() => Promise.resolve()),
}));

const mockFetchStreamsFromAddon = jest.fn();
const mockFetchAddonManifest = jest.fn();
let mockInbuiltAddons = [];
jest.mock('../../src/utils/addons', () => ({
  fetchStreamsFromAddon: (...args) => mockFetchStreamsFromAddon(...args),
  fetchAddonManifest: (...args) => mockFetchAddonManifest(...args),
  getInbuiltAddons: () => mockInbuiltAddons,
  isStreamCapableAddon: () => true,
  RECOMMENDED_ADDONS: [{ name: 'Rec1', url: 'https://rec1.test/manifest.json', description: 'Desc' }],
}));

jest.mock('../../src/utils/streamPlayback', () => {
  const actual = jest.requireActual('../../src/utils/streamPlayback');
  return {
    ...actual,
    resolvePlayableUrl: (...args) => mockResolvePlayableUrl(...args),
  };
});
const mockGetProviderPosts = jest.fn();
const mockGetStreamForProvider = jest.fn();
const mockResolvePlayableUrl = jest.fn();
const mockFetchManifest = jest.fn();
jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    activeSource: 'default',
    getProviderPosts: (...args) => mockGetProviderPosts(...args),
    getStreamForProvider: (...args) => mockGetStreamForProvider(...args),
    resolvePlayableUrl: (...args) => mockResolvePlayableUrl(...args),
    fetchManifest: (...args) => mockFetchManifest(...args),
    isProviderDisabled: jest.fn(() => false),
  },
}));

const mockGetContinueList = jest.fn();
jest.mock('../../src/utils/continueWatching', () => ({
  getContinueList: (...args) => mockGetContinueList(...args),
  removeContinueItem: jest.fn(() => Promise.resolve()),
  saveContinuePosition: jest.fn(() => Promise.resolve()),
  clearContinueList: jest.fn(() => Promise.resolve()),
  CONTINUE_WATCHING_CHANGED_EVENT: 'adm:continue-watching-changed',
}));

const mockRequestBrightnessPermission = jest.fn();
const mockRequestStoragePermission = jest.fn();
jest.mock('../../src/utils/permissions', () => ({
  requestBrightnessPermission: (...args) => mockRequestBrightnessPermission(...args),
  requestStoragePermission: (...args) => mockRequestStoragePermission(...args),
}));

const mockNotifeeRequestPermission = jest.fn();
jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    requestPermission: (...args) => mockNotifeeRequestPermission(...args),
  },
  AuthorizationStatus: { DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 },
}));

let mockTmdbConfigured = true;
jest.mock('../../src/config/tmdb', () => ({
  TMDB_BASE_URL: 'https://api.themoviedb.org/3',
  getTmdbApiKey: () => (mockTmdbConfigured ? 'fake-key' : ''),
  getCustomTmdbApiKey: () => '',
  getBundledTmdbApiKey: () => '',
  getTmdbApiKeyRevision: () => 1,
  hydrateTmdbApiKey: jest.fn().mockResolvedValue('fake-key'),
  isTmdbConfigured: () => mockTmdbConfigured,
  isTmdbKeyHydrated: () => true,
  subscribeTmdbApiKey: () => () => {},
}));

describe('UI / Navigation / Screens Bug Fixes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDownloadAppValue = {
      settings: {},
      addons: [],
      likedItems: [],
      providers: [],
      addDownload: jest.fn(),
      pauseDownload: jest.fn(),
      resumeDownload: jest.fn(),
      cancelDownload: jest.fn(),
      clearCompleted: jest.fn(),
      updateSettings: jest.fn(),
      toggleLikeItem: jest.fn(),
      isLiked: jest.fn(() => false),
      addAddon: jest.fn(),
      removeAddon: jest.fn(),
      toggleAddon: jest.fn(),
      refreshAddons: jest.fn(),
      installProvider: jest.fn(),
      uninstallProvider: jest.fn(),
      toggleProvider: jest.fn(),
      enableAllProviders: jest.fn(),
      syncProviders: jest.fn(),
    };
    mockDownloadDataValue = { downloads: [] };
    mockInbuiltAddons = [];
    mockTmdbConfigured = true;
    mockFetchMetaDetail.mockResolvedValue(null);
    mockResolveImdbFromTmdb.mockResolvedValue('tt1234567');
    mockFetchStreamsFromAddon.mockResolvedValue([]);
    mockGetProviderPosts.mockResolvedValue([]);
    mockGetStreamForProvider.mockResolvedValue([]);
    mockFetchManifest.mockResolvedValue([]);
    mockGetContinueList.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // 1. Regex metacharacter escaping in playbackQuality, StreamListScreen, InlineStreamList
  test('1. cleanServerTitle and stream card regex escaping handle metacharacters in providerName without SyntaxError', () => {
    const { cleanServerTitle } = require('../../src/utils/playbackQuality');
    const weirdProvider = 'Movies (HD) [4K]+*?^${}|\\';

    expect(() =>
      cleanServerTitle({ name: `${weirdProvider} • Fast Server 1`, addonName: weirdProvider }, weirdProvider)
    ).not.toThrow();
    expect(
      cleanServerTitle({ name: `${weirdProvider} • Fast Server 1`, addonName: weirdProvider }, weirdProvider)
    ).toBe('Fast Server 1');

    const streamListSrc = fs.readFileSync(path.resolve(__dirname, '../../src/screens/StreamListScreen.js'), 'utf8');
    const inlineSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/InlineStreamList.js'), 'utf8');
    expect(streamListSrc).toContain("replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')");
    expect(inlineSrc).toContain("replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')");
  });

  // 2. SettingsScreen clearCache preserves clips/ and computeCacheSize excludes clips/ & completed downloads
  test('2. SettingsScreen clearCache preserves clips/ and completed downloads, and computeCacheSize fallback excludes them', async () => {
    FileSystem.documentDirectory = 'file:///mock/docs/';
    FileSystem.cacheDirectory = 'file:///mock/cache/';
    FileSystem.readDirectoryAsync = jest.fn(async (dir) => {
      if (dir === 'file:///mock/cache/') return ['img.cache'];
      if (dir === 'file:///mock/docs/') return ['clips', 'Movie.mp4', 'tmp_partial.tmp', 'hls_seg'];
      if (dir === 'file:///mock/docs/clips') return ['clip1.mp4'];
      if (dir === 'file:///mock/docs/hls_seg') return ['seg1.ts'];
      return [];
    });
    FileSystem.getInfoAsync = jest.fn(async (uri) => {
      if (
        uri === 'file:///mock/cache/' ||
        uri === 'file:///mock/docs/' ||
        uri === 'file:///mock/docs/clips' ||
        uri === 'file:///mock/docs/hls_seg'
      ) {
        return { exists: true, isDirectory: true };
      }
      if (uri === 'file:///mock/docs/clips/clip1.mp4') return { exists: true, isDirectory: false, size: 500000 };
      if (uri === 'file:///mock/docs/Movie.mp4') return { exists: true, isDirectory: false, size: 900000 };
      if (uri === 'file:///mock/cache/img.cache') return { exists: true, isDirectory: false, size: 1024 };
      if (uri === 'file:///mock/docs/tmp_partial.tmp') return { exists: true, isDirectory: false, size: 2048 };
      if (uri === 'file:///mock/docs/hls_seg/seg1.ts') return { exists: true, isDirectory: false, size: 4096 };
      return { exists: false };
    });
    FileSystem.deleteAsync = jest.fn(() => Promise.resolve());

    mockDownloadDataValue = {
      downloads: [
        { id: 'd1', status: 'Completed', filename: 'Movie.mp4', fileUri: 'file:///mock/docs/Movie.mp4' },
      ],
    };

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const SettingsScreen = require('../../src/screens/SettingsScreen').default;
    const { getByText, unmount } = render(<SettingsScreen />);

    await waitFor(() => {
      // 1024 + 2048 + 4096 = 7168 bytes = 7 KB (clips 500KB & Movie.mp4 900KB excluded)
      expect(getByText('7 KB')).toBeTruthy();
    }, { timeout: 3000 });

    fireEvent.press(getByText('Clear Cache'));
    expect(alertSpy).toHaveBeenCalled();
    const clearButtons = alertSpy.mock.calls[0][2];
    const clearAction = clearButtons.find((b) => b.text === 'Clear');
    await act(async () => {
      await clearAction.onPress();
    });

    const deletedUris = FileSystem.deleteAsync.mock.calls.map((c) => c[0]);
    expect(deletedUris).not.toContain('file:///mock/docs/clips');
    expect(deletedUris).not.toContain('file:///mock/docs/Movie.mp4');
    expect(deletedUris).toContain('file:///mock/docs/tmp_partial.tmp');
    expect(deletedUris).toContain('file:///mock/docs/hls_seg');
    unmount();
  });

  // 3. AddonsScreen configure URL scheme guard, try/catch handlers, batched community fetches, addAddon messages
  test('3. AddonsScreen blocks non-http(s) configure URLs, guards async actions, batches community manifests, and reports addAddon results', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const canOpenSpy = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const mockAddAddon = jest.fn()
      .mockResolvedValueOnce({ success: false, reason: 'already_exists' })
      .mockResolvedValueOnce({ success: true, partial: true, reason: 'fetch_failed_saved_stub' });
    const mockEnableAll = jest.fn().mockRejectedValue(new Error('enable failed'));

    mockDownloadAppValue.addons = [
      { id: 'ext.bad', name: 'Bad Configure', url: 'https://a.test/manifest.json', configure: 'intent://evil/#Intent', enabled: true },
      { id: 'ext.good', name: 'Good Configure', url: 'https://b.test/manifest.json', configure: 'https://b.test/configure', enabled: true },
    ];
    mockDownloadAppValue.providers = [{ value: 'prov1', display_name: 'Prov 1' }];
    mockDownloadAppValue.addAddon = mockAddAddon;
    mockDownloadAppValue.enableAllProviders = mockEnableAll;
    mockFetchManifest.mockResolvedValue([{ value: 'prov1', display_name: 'Prov 1' }]);

    let inFlight = 0;
    let maxConcurrent = 0;
    mockFetchAddonManifest.mockImplementation(async (url) => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return { logo: `${url}/logo.png` };
    });

    const collection = Array.from({ length: 20 }, (_, i) => ({
      name: `Comm ${i}`,
      transportUrl: `https://comm${i}.test/manifest.json`,
      description: 'Community',
    }));
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(collection),
    });

    try {
      const AddonsScreen = require('../../src/screens/AddonsScreen').default;
      const { getByText, getAllByText, getByPlaceholderText, UNSAFE_getAllByType, unmount } = render(<AddonsScreen />);

      // Configure URLs: block intent://, allow https://
      const touchables = UNSAFE_getAllByType(TouchableOpacity);
      const hasSettingsIcon = (node) => {
        if (!node || typeof node !== 'object') return false;
        if (node.props?.name === 'settings-outline') return true;
        const ch = node.props?.children;
        if (Array.isArray(ch)) return ch.some(hasSettingsIcon);
        return hasSettingsIcon(ch);
      };
      const configureButtons = touchables.filter((btn) => hasSettingsIcon(btn));
      expect(configureButtons.length).toBeGreaterThanOrEqual(2);

      await act(async () => {
        await configureButtons[0].props.onPress();
      });
      expect(openUrlSpy).not.toHaveBeenCalled();
      expect(alertSpy).toHaveBeenCalledWith('Invalid URL', expect.any(String));

      await act(async () => {
        await configureButtons[1].props.onPress();
      });
      expect(canOpenSpy).toHaveBeenCalledWith('https://b.test/configure');
      expect(openUrlSpy).toHaveBeenCalledWith('https://b.test/configure');

      // Duplicate addAddon -> Already Installed (never Installed)
      fireEvent.changeText(getByPlaceholderText('https://addon.strem.fun/manifest.json'), 'https://dup.test/manifest.json');
      await act(async () => {
        fireEvent.press(getByText('Install Manifest'));
      });
      expect(alertSpy).toHaveBeenCalledWith('Already Installed', expect.any(String));

      // Community tab -> batched manifest fetching (<= 8 concurrent) + partial offline message
      await act(async () => {
        fireEvent.press(getByText('Community'));
      });
      await waitFor(() => {
        expect(mockFetchAddonManifest).toHaveBeenCalledTimes(20);
      });
      expect(maxConcurrent).toBeLessThanOrEqual(8);

      await act(async () => {
        fireEvent.press(getAllByText('Install Addon')[0]);
      });
      expect(alertSpy).toHaveBeenCalledWith('Installed (Offline)', expect.any(String));

      // Providers tab -> Enable All catch alert
      await act(async () => {
        fireEvent.press(getByText('Providers'));
      });
      await act(async () => {
        fireEvent.press(getByText('Enable All'));
      });
      expect(alertSpy).toHaveBeenCalledWith('Error', 'enable failed');

      unmount();
    } finally {
      global.fetch = origFetch;
    }
  });

  // 4. HomeScreen & LibraryScreen: Finalizing non-tap + guarded Sharing.shareAsync + contentUri playback
  test('4. HomeScreen blocks Finalizing re-queue and guards handleShare/handlePlay; LibraryScreen guards handleShare/handlePlay', async () => {
    Sharing.isAvailableAsync = jest.fn().mockResolvedValue(true);
    Sharing.shareAsync = jest.fn().mockRejectedValueOnce(new Error('content uri share unsupported'));
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    mockDownloadDataValue = {
      downloads: [
        { id: 'fin-1', filename: 'finalizing.mp4', status: 'Finalizing', progress: 0.99, downloadedSize: 99, totalSize: 100 },
        { id: 'done-1', filename: 'movie.mp4', status: 'Completed', contentUri: 'content://media/external/123', fileUri: null, totalSize: 1000 },
      ],
    };

    const HomeScreen = require('../../src/screens/HomeScreen').default;
    const { getByText, queryByText, getAllByText, unmount } = render(<HomeScreen />);

    expect(queryByText('Resume')).toBeNull();
    expect(mockDownloadAppValue.resumeDownload).not.toHaveBeenCalled();

    fireEvent.press(getByText('Completed'));
    fireEvent.press(getByText('Play'));
    expect(mockNavigate).toHaveBeenCalledWith('Player', expect.objectContaining({
      url: 'content://media/external/123',
      contentUri: 'content://media/external/123',
      fileUri: null,
    }));

    const shareBtns = getAllByText('Share');
    await act(async () => {
      fireEvent.press(shareBtns[0]);
    });
    expect(alertSpy).toHaveBeenCalledWith('Share Failed', 'content uri share unsupported');
    unmount();

    // LibraryScreen
    jest.clearAllMocks();
    Sharing.isAvailableAsync.mockResolvedValue(true);
    Sharing.shareAsync.mockRejectedValueOnce(new Error('lib share failed'));
    const libAlertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockDownloadDataValue = {
      downloads: [
        { id: 'lib-1', filename: 'clip.mp4', status: 'Completed', contentUri: 'content://media/clip/1', fileUri: null, totalSize: 500 },
      ],
    };

    const LibraryScreen = require('../../src/screens/LibraryScreen').default;
    const libRender = render(<LibraryScreen />);
    fireEvent.press(libRender.getByText('Offline Media'));
    fireEvent.press(libRender.getByText('Play'));
    expect(mockNavigate).toHaveBeenCalledWith('Player', expect.objectContaining({
      url: 'content://media/clip/1',
      contentUri: 'content://media/clip/1',
    }));
    await act(async () => {
      fireEvent.press(libRender.getByText('Share'));
    });
    expect(libAlertSpy).toHaveBeenCalledWith('Share Failed', 'lib share failed');
    libRender.unmount();
  });

  // 5. StreamListScreen targeted inbuilt addon flow + modal Download error handling
  test('5. StreamListScreen resolves targeted inbuilt addon without spinning forever and catches modal Download errors', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockInbuiltAddons = [{ id: 'inapp.torrentio', name: 'Torrentio', resources: ['stream'] }];
    mockFetchStreamsFromAddon.mockResolvedValue([
      { name: 'Torrentio • 1080p', title: 'Movie 1080p', url: 'https://stream.test/video.mp4', addonName: 'Torrentio' },
    ]);
    mockResolvePlayableUrl.mockRejectedValue(new Error('WAF blocked'));

    const StreamListScreen = require('../../src/screens/StreamListScreen').default;
    const nav = {
      setOptions: jest.fn(),
      navigate: jest.fn(),
      addListener: jest.fn(() => () => {}),
      getParent: () => ({ navigate: jest.fn() }),
    };
    const route = {
      params: {
        id: 'tt1234567',
        streamType: 'movie',
        meta: { id: 'tt1234567', name: 'Test Movie' },
        targetAddonId: 'inapp.torrentio',
        targetAddonName: 'Torrentio',
      },
    };
    const { getByText, unmount } = render(<StreamListScreen navigation={nav} route={route} />);

    await waitFor(() => {
      expect(mockFetchStreamsFromAddon).toHaveBeenCalled();
      expect(getByText(/Movie 1080p/)).toBeTruthy();
    });

    fireEvent(getByText(/Movie 1080p/), 'longPress');
    await waitFor(() => {
      expect(getByText('Download')).toBeTruthy();
    });
    await act(async () => {
      fireEvent.press(getByText('Download'));
    });
    expect(alertSpy).toHaveBeenCalledWith('Download Error', 'WAF blocked');
    unmount();
  });

  // 6. SeeAllScreen & DiscoverScreen: numeric id guard + modal backdrop/sheet separation + search finally + tab switch
  test('6. SeeAllScreen handles numeric CW id safely and sheet taps do not dismiss modal; DiscoverScreen fixes search finally and duplicate tab switch', async () => {
    mockGetContinueList.mockResolvedValue([
      { id: 12345, url: 'https://example.com/v.mp4', title: 'Numeric ID Movie', position: 10, duration: 100 },
    ]);

    const SeeAllScreen = require('../../src/screens/SeeAllScreen').default;
    const { getByText, getAllByText, queryByText, UNSAFE_getAllByType, unmount } = render(
      <SeeAllScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} route={{ params: { title: 'Continue Watching' } }} />
    );

    await waitFor(() => {
      expect(getAllByText('Numeric ID Movie').length).toBeGreaterThan(0);
    });

    const seeAllTouchables = UNSAFE_getAllByType(TouchableOpacity);
    const hasEllipsis = (node) => {
      if (!node || typeof node !== 'object') return false;
      if (node.props?.name === 'ellipsis-vertical') return true;
      const ch = node.props?.children;
      if (Array.isArray(ch)) return ch.some(hasEllipsis);
      return hasEllipsis(ch);
    };
    const menuBtn = seeAllTouchables.find((b) => hasEllipsis(b));
    expect(menuBtn).toBeTruthy();
    fireEvent.press(menuBtn);
    await waitFor(() => {
      expect(getByText('Movie Progress')).toBeTruthy();
    });

    // Tapping non-interactive sheet title must NOT dismiss the modal
    fireEvent.press(getByText('Movie Progress'));
    expect(queryByText('Play / Resume')).toBeTruthy();
    unmount();

    const discoverSrc = fs.readFileSync(path.resolve(__dirname, '../../src/screens/DiscoverScreen.js'), 'utf8');
    expect(discoverSrc).toContain('if (seq === searchSeqRef.current) {');
    expect(discoverSrc).toContain('skipNextTabLoadRef.current');
    expect(discoverSrc).toContain("String(selectedCwItem?.id || '').split(':').length > 1");
  });

  // 7. MovieDetailsScreen season sync to availableSeasons[0] and stable scrape key
  test('7. MovieDetailsScreen syncs selectedSeason to Season 0 when Season 1 is absent and does not restart scrapes on tmdb->tt resolution', async () => {
    mockFetchMetaDetail.mockResolvedValueOnce({
      id: 'tt9999999',
      imdb_id: 'tt9999999',
      name: 'Specials Only Show',
      type: 'series',
      videos: [{ id: 'tt9999999:0:1', season: 0, episode: 1, title: 'Pilot Special' }],
    });

    const MovieDetailsScreen = require('../../src/screens/MovieDetailsScreen').default;
    const nav = { setOptions: jest.fn(), navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}) };

    // A) Series with only Season 0
    const seriesRender = render(
      <MovieDetailsScreen
        navigation={nav}
        route={{ params: { item: { id: 'tt9999999', name: 'Specials Only Show', type: 'series' }, type: 'series' } }}
      />
    );
    await waitFor(() => {
      expect(seriesRender.getByText(/Pilot Special/)).toBeTruthy();
    });
    seriesRender.unmount();

    // B) Movie starting as tmdb:123 resolving to tt9999999 must not abort/restart getProviderPosts
    mockFetchMetaDetail.mockResolvedValueOnce({
      id: 'tt9999999',
      imdb_id: 'tt9999999',
      name: 'Resolved Movie',
      type: 'movie',
    });
    const movieRender = render(
      <MovieDetailsScreen
        navigation={nav}
        route={{ params: { item: { id: 'tmdb:123', name: 'Resolved Movie', type: 'movie' }, type: 'movie' } }}
      />
    );
    await waitFor(() => {
      expect(mockFetchMetaDetail).toHaveBeenCalled();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetProviderPosts).toHaveBeenCalledTimes(1);
    const firstSignal = mockGetProviderPosts.mock.calls[0][2];
    expect(firstSignal.aborted).toBe(false);
    movieRender.unmount();
  });

  // 8. TopActorsSection request sequence guard & empty reset
  test('8. TopActorsSection clears stale actors when resolved is empty and ignores stale handleOpenActor responses', async () => {
    let resolveActorA;
    let resolveActorB;
    const origFetch = global.fetch;
    global.fetch = jest.fn((url) => {
      if (String(url).includes('/movie/101/credits')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            cast: [
              { id: 1, name: 'Actor One', character: 'Hero', order: 0 },
              { id: 2, name: 'Actor Two', character: 'Villain', order: 1 },
            ],
          }),
        });
      }
      if (String(url).includes('/movie/202/credits')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ cast: [] }) });
      }
      if (String(url).includes('/person/1?')) {
        return new Promise((res) => { resolveActorA = res; });
      }
      if (String(url).includes('/person/2?')) {
        return new Promise((res) => { resolveActorB = res; });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    });

    try {
      const TopActorsSection = require('../../src/components/TopActorsSection').default;
      const theme = require('../../src/styles/theme').darkTheme;
      const { getByText, queryByText, rerender, unmount } = render(
        <TopActorsSection tmdbId="101" mediaType="movie" title="Movie 101" theme={theme} />
      );

      await waitFor(() => {
        expect(getByText('Actor One')).toBeTruthy();
        expect(getByText('Actor Two')).toBeTruthy();
      });

      await act(async () => {
        fireEvent.press(getByText('Actor One'));
      });
      await act(async () => {
        fireEvent.press(getByText('Actor Two'));
      });

      await act(async () => {
        resolveActorB({
          ok: true,
          json: () => Promise.resolve({ biography: 'Actor Two Bio', combined_credits: { cast: [] } }),
        });
      });
      await waitFor(() => {
        expect(getByText('Actor Two Bio')).toBeTruthy();
      });

      await act(async () => {
        resolveActorA({
          ok: true,
          json: () => Promise.resolve({ biography: 'Stale Actor One Bio', combined_credits: { cast: [] } }),
        });
      });
      expect(queryByText('Stale Actor One Bio')).toBeNull();
      expect(getByText('Actor Two Bio')).toBeTruthy();

      await act(async () => {
        rerender(<TopActorsSection tmdbId="202" mediaType="movie" title="Movie 202" theme={theme} />);
      });
      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/movie/202/credits'), expect.anything());
        expect(queryByText('Actor One')).toBeNull();
      });
      unmount();
    } finally {
      global.fetch = origFetch;
    }
  });

  // 10. OnboardingScreen does not mark storage/notifications Granted on denial or throw
  test('10. OnboardingScreen keeps storage and notifications ungranted when denied or throwing', async () => {
    FileSystem.documentDirectory = 'file:///mock/docs/';
    FileSystem.getInfoAsync = jest.fn().mockResolvedValue({ exists: false });
    mockRequestBrightnessPermission.mockResolvedValue({ granted: false });
    mockRequestStoragePermission.mockResolvedValue({ granted: false });
    mockNotifeeRequestPermission.mockResolvedValue({ authorizationStatus: 0 });

    const OnboardingScreen = require('../../src/screens/OnboardingScreen').default;
    const { getByText, getAllByText, queryByText, unmount } = render(<OnboardingScreen onComplete={jest.fn()} />);

    fireEvent.press(getByText('Continue'));
    await waitFor(() => {
      expect(getByText('Storage Access')).toBeTruthy();
      expect(getByText('Notifications')).toBeTruthy();
    });

    const grantButtons = getAllByText('Grant');
    // PERMISSIONS_LIST order: [0] Storage Access, [1] Brightness Control, [2] Notifications
    await act(async () => {
      fireEvent.press(grantButtons[0]);
    });
    await act(async () => {
      fireEvent.press(grantButtons[2]);
    });

    expect(queryByText('Granted')).toBeNull();
    unmount();
  });

  // 9. AppNavigator safeDecodeUriComponent + App.js remount channel listener re-attach (last so module reset doesn't affect RNTL tests)
  test('9. AppNavigator guards decodeURIComponent and App.js re-attaches channel listeners on remount', async () => {
    const navSrc = fs.readFileSync(path.resolve(__dirname, '../../src/navigation/AppNavigator.js'), 'utf8');
    expect(navSrc).toContain('safeDecodeUriComponent');
    expect(navSrc).toContain('return decodeURIComponent(v);');

    jest.resetModules();
    const FreshReact = require('react');
    const renderer = require('react-test-renderer');
    const { DeviceEventEmitter: FreshEventEmitter, NativeModules: FreshNativeModules } = require('react-native');
    FreshNativeModules.RNNodeJsMobile = { startNodeProject: jest.fn() };
    const mockAddListener = jest.fn(() => ({ remove: jest.fn() }));
    const mockSend = jest.fn();
    const mockStart = jest.fn();

    jest.doMock('nodejs-mobile-react-native', () => ({
      start: mockStart,
      channel: {
        addListener: mockAddListener,
        send: mockSend,
      },
    }), { virtual: true });
    jest.doMock('expo-font', () => ({ useFonts: () => [true, null] }));
    jest.doMock('@expo-google-fonts/inter/400Regular', () => ({ Inter_400Regular: 1 }), { virtual: true });
    jest.doMock('@expo-google-fonts/inter/500Medium', () => ({ Inter_500Medium: 1 }), { virtual: true });
    jest.doMock('@expo-google-fonts/inter/600SemiBold', () => ({ Inter_600SemiBold: 1 }), { virtual: true });
    jest.doMock('@expo-google-fonts/inter/700Bold', () => ({ Inter_700Bold: 1 }), { virtual: true });
    jest.doMock('@expo-google-fonts/inter/800ExtraBold', () => ({ Inter_800ExtraBold: 1 }), { virtual: true });
    jest.doMock('../../src/navigation/AppNavigator', () => () => null);
    jest.doMock('../../src/components/ErrorBoundary', () => ({ children }) => children);
    jest.doMock('../../src/components/WafWebViewDialog', () => () => null);
    jest.doMock('../../src/components/ProviderSandboxHost', () => () => null);
    jest.doMock('../../src/utils/GatewayReady', () => ({
      markGatewayReady: jest.fn(),
      startGatewayHealthPolling: jest.fn(),
      verifyAndRestartPolling: jest.fn(),
      stopGatewayHealthPolling: jest.fn(),
    }));
    jest.doMock('../../src/utils/episodeNotifications', () => ({
      checkNewEpisodesForLikedSeries: jest.fn(() => Promise.resolve()),
    }));

    jest.useFakeTimers();
    try {
      const App = require('../../App').default;

      let tree1;
      FreshReact.act(() => {
        tree1 = renderer.create(FreshReact.createElement(App));
      });
      FreshReact.act(() => {
        FreshEventEmitter.emit('DiscoverContentReady');
        jest.advanceTimersByTime(2500);
      });
      await FreshReact.act(async () => { await Promise.resolve(); });
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(mockAddListener).toHaveBeenCalledTimes(4);
      FreshReact.act(() => {
        tree1.unmount();
      });

      mockAddListener.mockClear();
      let tree2;
      FreshReact.act(() => {
        tree2 = renderer.create(FreshReact.createElement(App));
      });
      FreshReact.act(() => {
        FreshEventEmitter.emit('DiscoverContentReady');
        jest.advanceTimersByTime(2500);
      });
      await FreshReact.act(async () => { await Promise.resolve(); });
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(mockAddListener).toHaveBeenCalledTimes(4);
      FreshReact.act(() => {
        tree2.unmount();
      });
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });
});
