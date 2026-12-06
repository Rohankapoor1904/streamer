import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'fs';
import path from 'path';

const mockRequestPermission = jest.fn(() => Promise.resolve({ authorizationStatus: 1 }));
const mockCreateChannel = jest.fn(() => Promise.resolve('adm_provider_updates'));
const mockDisplayNotification = jest.fn(() => Promise.resolve('id'));
const mockCancelNotification = jest.fn(() => Promise.resolve());

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    requestPermission: mockRequestPermission,
    createChannel: mockCreateChannel,
    displayNotification: mockDisplayNotification,
    cancelNotification: mockCancelNotification,
  },
  AndroidImportance: { DEFAULT: 3 },
}));

describe('UI Audit & Robustness Enhancements', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  test('providerUpdateNotifications defers notification permission until onboarding is complete', async () => {
    const { showUpdateProgress } = require('../../src/utils/providerUpdateNotifications');

    await showUpdateProgress('Updating Providers', 'Updating 1 provider...');
    expect(mockRequestPermission).not.toHaveBeenCalled();
    expect(mockDisplayNotification).not.toHaveBeenCalled();

    await AsyncStorage.setItem('@adm_onboarding_completed', 'true');
    await showUpdateProgress('Updating Providers', 'Updating 1 provider...');
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(mockDisplayNotification).toHaveBeenCalledTimes(1);
  });

  test('OnboardingScreen uses safe area insets for Skip button and high-contrast Grant text', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/screens/OnboardingScreen.js'), 'utf8');
    expect(src).toContain('useSafeAreaInsets');
    expect(src).toContain("id: 'notifications'");
    expect(src).toContain('theme.colors.onPrimary');
  });

  test('AppNavigator hides tab bar on detail/stream/see-all routes and coordinates BrandedSplash reveal', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/navigation/AppNavigator.js'), 'utf8');
    expect(src).toContain('getFocusedRouteNameFromRoute');
    expect(src).toContain("HIDE_TAB_ROUTES = new Set(['MovieDetails', 'StreamList', 'SeeAll'])");
    expect(src).toContain('BrandedSplash');
    expect(src).toContain('fontsReady');
    expect(src).toContain('handoffReady');
    expect(src).toContain('handleSplashExitComplete');
    expect(src).toContain('splashMounted');
    expect(src).toContain('_coldStartRevealDone');
    expect(src).not.toContain('contentScale');
    expect(src).not.toContain('minTimer');
    expect(src).not.toContain('maxWaitTimer');

    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../App.js'), 'utf8');
    expect(appSrc).toContain('fontsReady');
  });

  test('BrandedSplash renders pure kinetic prism emblem across themes without text/loader clutter and cleans up loops on unmount', () => {
    jest.useFakeTimers();
    try {
      const React = require('react');
      const renderer = require('react-test-renderer');
      const BrandedSplash = require('../../src/components/BrandedSplash').default;
      const { getTheme } = require('../../src/styles/theme');
      let tree;
      React.act(() => {
        tree = renderer.create(<BrandedSplash theme={getTheme({ mode: 'dark', accent: 'cyan' })} />);
      });
      const json = JSON.stringify(tree.toJSON());
      expect(json).not.toContain('splash-icon');
      expect(json).not.toContain('ADM ');
      expect(json).not.toContain('PREPARING ENGINE');
      expect(tree.toJSON()).toBeTruthy();
      React.act(() => {
        tree.unmount();
      });

      let lightTree;
      React.act(() => {
        lightTree = renderer.create(<BrandedSplash theme={getTheme({ mode: 'light', accent: 'violet' })} />);
      });
      expect(lightTree.toJSON()).toBeTruthy();
      React.act(() => {
        lightTree.unmount();
      });
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  test('DiscoverScreen, MovieDetailsScreen, InlineStreamList, AddonsScreen, LibraryScreen, SettingsScreen contain UI polish fixes', () => {
    const discover = fs.readFileSync(path.resolve(__dirname, '../../src/screens/DiscoverScreen.js'), 'utf8');
    expect(discover).toContain('heroLogoLoaded');
    expect(discover).toContain('genreRightFade');
    expect(discover).toContain('Coming Soon');
    expect(discover).toContain('safeFetchComingSoon');

    const details = fs.readFileSync(path.resolve(__dirname, '../../src/screens/MovieDetailsScreen.js'), 'utf8');
    expect(details).not.toContain('Cast Chips');

    const inline = fs.readFileSync(path.resolve(__dirname, '../../src/components/InlineStreamList.js'), 'utf8');
    expect(inline).toContain('statusCounts.searching');

    const addons = fs.readFileSync(path.resolve(__dirname, '../../src/screens/AddonsScreen.js'), 'utf8');
    expect(addons).toContain('getScraperVisualMeta');

    const library = fs.readFileSync(path.resolve(__dirname, '../../src/screens/LibraryScreen.js'), 'utf8');
    expect(library).toContain("label: 'Browse Discover'");

    const settings = fs.readFileSync(path.resolve(__dirname, '../../src/screens/SettingsScreen.js'), 'utf8');
    expect(settings).toContain('scheduleGrid');
    expect(settings).toContain('accentGrid');
  });

  test('fetchComingSoon fetches upcoming movies and series from TMDB and marks isComingSoon', async () => {
    const origFetch = global.fetch;
    const origTmdbKey = process.env.EXPO_PUBLIC_TMDB_API_KEY;
    process.env.EXPO_PUBLIC_TMDB_API_KEY = 'test-tmdb-key';
    jest.resetModules();
    global.fetch = jest.fn((url) => {
      if (String(url).includes('discover/movie')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            results: [
              { id: 101, title: 'Future Film', poster_path: '/p1.jpg', backdrop_path: '/b1.jpg', release_date: '2028-06-15', vote_average: 0, vote_count: 0 },
              { id: 102, title: 'No Poster', poster_path: null, release_date: '2028-07-01' },
            ],
          }),
        });
      }
      if (String(url).includes('discover/tv')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            results: [
              { id: 202, name: 'Future Series', poster_path: '/s1.jpg', backdrop_path: '/sb1.jpg', first_air_date: '2028-09-20', vote_average: 7.5, vote_count: 12 },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    });

    try {
      const { fetchComingSoon } = require('../../src/utils/cinemeta');
      const movies = await fetchComingSoon('movie', true);
      expect(movies).toHaveLength(1);
      expect(movies[0]).toMatchObject({
        id: 'tmdb:101',
        name: 'Future Film',
        type: 'movie',
        isUpcoming: true,
        isComingSoon: true,
        imdbRating: undefined,
      });

      const series = await fetchComingSoon('series', true);
      expect(series).toHaveLength(1);
      expect(series[0]).toMatchObject({
        id: 'tmdb:202',
        name: 'Future Series',
        type: 'series',
        isUpcoming: true,
        isComingSoon: true,
        imdbRating: '7.5',
      });
    } finally {
      global.fetch = origFetch;
      if (origTmdbKey === undefined) {
        delete process.env.EXPO_PUBLIC_TMDB_API_KEY;
      } else {
        process.env.EXPO_PUBLIC_TMDB_API_KEY = origTmdbKey;
      }
      jest.resetModules();
    }
  });

  test('Native splash hold, non-blank BrandedSplash fallback, and above-the-fold Discover optimization stay intact', () => {
    const mainActivity = fs.readFileSync(
      path.resolve(__dirname, '../../android/app/src/main/java/com/rohan/admclone/MainActivity.kt'),
      'utf8'
    );
    expect(mainActivity).toContain('OnPreDrawListener');
    expect(mainActivity).toContain('setOnExitAnimationListener');

    const nav = fs.readFileSync(path.resolve(__dirname, '../../src/navigation/AppNavigator.js'), 'utf8');
    expect(nav).toContain('getCachedOnboardingSync');
    expect(nav).not.toContain('isThemeReady ? (\n                        <BrandedSplash theme={theme} />\n                    ) : (');

    const discover = fs.readFileSync(path.resolve(__dirname, '../../src/screens/DiscoverScreen.js'), 'utf8');
    expect(discover).toContain('estimatedListSize');
    expect(discover).toContain('belowFoldReady');
    expect(discover).toContain('EMPTY_INITIAL_GRID');
  });
});
