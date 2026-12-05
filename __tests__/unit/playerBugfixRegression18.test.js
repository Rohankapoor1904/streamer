import React from 'react';
import { Alert, NativeModules, Platform } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const { readPlayerSource } = require('../helpers/readPlayerSource');

// Mutable test harness controls (prefixed with mock* for Jest hoisting rules)
let mockRouteParams = {};
let mockNavigationListeners = {};
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockSetParams = jest.fn((patch) => {
  mockRouteParams = Object.freeze({ ...mockRouteParams, ...patch });
});
const mockAddListener = jest.fn((eventName, cb) => {
  if (!mockNavigationListeners[eventName]) {
    mockNavigationListeners[eventName] = [];
  }
  mockNavigationListeners[eventName].push(cb);
  return () => {
    mockNavigationListeners[eventName] = (mockNavigationListeners[eventName] || []).filter((fn) => fn !== cb);
  };
});
// Stable navigation reference matching real React Navigation useNavigation()
const mockNavigationObj = {
  setOptions: jest.fn(),
  setParams: mockSetParams,
  navigate: mockNavigate,
  goBack: mockGoBack,
  canGoBack: () => true,
  replace: jest.fn(),
  addListener: mockAddListener,
};

let mockVlcPropsHistory = [];
let mockVlcMountCount = 0;
const mockVlcSeek = jest.fn();
let mockVolumeListenerCb = null;
let mockSystemVolume = 0.5;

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

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigationObj,
  useRoute: () => ({
    params: mockRouteParams,
  }),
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

const mockAddons = [];
const mockSettings = { darkMode: true, audioLanguage: 'English', preferEmbeddedAudio: true };
const mockSetIsPlayerActive = jest.fn();
const mockAddClipDownload = jest.fn();
const mockDownloadCtx = {
  setIsPlayerActive: mockSetIsPlayerActive,
  settings: mockSettings,
  addons: mockAddons,
  addClipDownload: mockAddClipDownload,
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
      mockVlcMountCount += 1;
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
  getSystemVolume: jest.fn(() => Promise.resolve(mockSystemVolume)),
  setSystemVolume: jest.fn(() => Promise.resolve(mockSystemVolume)),
  addVolumeListener: jest.fn((cb) => {
    mockVolumeListenerCb = cb;
    return () => {
      mockVolumeListenerCb = null;
    };
  }),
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

import PlayerScreen from '../../src/screens/PlayerScreen';
import ContinueWatching from '../../src/utils/continueWatching';
import { searchAllAddons } from '../../src/utils/addons';
import { extensionManager } from '../../src/utils/ExtensionManager';

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('PlayerScreen 18-Bugfix Regression Suite', () => {
  beforeEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    ContinueWatching.getSavedProgress.mockResolvedValue(null);
    extensionManager.getStreamForProvider.mockResolvedValue([]);
    searchAllAddons.mockResolvedValue([]);
    mockRouteParams = Object.freeze({
      url: 'https://cdn.example.com/movie.mp4',
      title: 'Test Movie',
      mediaTitle: 'Test Movie',
      mediaType: 'movie',
      id: 'tt9999999',
      meta: { id: 'tt9999999', name: 'Test Movie', runtime: 120 },
    });
    mockNavigationListeners = {};
    mockVlcPropsHistory = [];
    mockVlcMountCount = 0;
    mockVolumeListenerCb = null;
    mockSystemVolume = 0.5;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('1. TDZ & Declaration Order Safety', () => {
    test('declares zoomScaleAnim, zoomScaleRef, and resetZoom before cycleContentFit', () => {
      const src = readPlayerSource();
      const zoomAnimIdx = src.indexOf('const zoomScaleAnim = useRef');
      const zoomRefIdx = src.indexOf('const zoomScaleRef = useRef');
      const resetZoomIdx = src.indexOf('const resetZoom = useCallback');
      const cycleFitIdx = src.indexOf('const cycleContentFit = useCallback');

      expect(zoomAnimIdx).toBeGreaterThan(-1);
      expect(zoomRefIdx).toBeGreaterThan(-1);
      expect(resetZoomIdx).toBeGreaterThan(-1);
      expect(cycleFitIdx).toBeGreaterThan(-1);
      expect(zoomAnimIdx).toBeLessThan(cycleFitIdx);
      expect(zoomRefIdx).toBeLessThan(cycleFitIdx);
      expect(resetZoomIdx).toBeLessThan(cycleFitIdx);
    });

    test('declares sleepModalOpen before auto-hide controls effect and isLocalFile before hydration effect', () => {
      const src = readPlayerSource();
      const sleepDeclIdx = src.indexOf('sleepModalOpen,');
      const autoHideIdx = src.indexOf('// Auto-hide controls (kept after useSleepTimer');
      const isLocalIdx = src.indexOf('const isLocalFile = Boolean(');
      const hydrateIdx = src.indexOf('if (!hasSafeUrlForHydration || isLocalFile || streamsList.length > 1) return undefined;');

      expect(sleepDeclIdx).toBeGreaterThan(-1);
      expect(autoHideIdx).toBeGreaterThan(sleepDeclIdx);
      expect(isLocalIdx).toBeGreaterThan(-1);
      expect(hydrateIdx).toBeGreaterThan(isLocalIdx);
    });

    test('never mutates route.params properties directly', () => {
      const src = readPlayerSource();
      expect(src).not.toMatch(/route\.params\.[a-zA-Z0-9_]+\s*=[^=]/);
    });

    test('has zero temporal-dead-zone (TDZ) synchronous reads of const/let inside PlayerScreen', () => {
      const fs = require('fs');
      const path = require('path');
      const babel = require('@babel/core');
      const playerFile = path.join(__dirname, '../../src/screens/PlayerScreen.js');
      const code = fs.readFileSync(playerFile, 'utf8');
      const ast = babel.parseSync(code, {
        filename: playerFile,
        presets: [require.resolve('babel-preset-expo')],
      });

      const playerFn = ast.program.body.find(
        (n) => n.type === 'ExportDefaultDeclaration' && n.declaration?.id?.name === 'PlayerScreen'
      )?.declaration;
      expect(playerFn).toBeTruthy();

      const declLineByName = new Map();
      for (const stmt of playerFn.body.body) {
        if (stmt.type === 'VariableDeclaration' && (stmt.kind === 'const' || stmt.kind === 'let')) {
          for (const decl of stmt.declarations) {
            const collectIds = (idNode) => {
              if (!idNode) return;
              if (idNode.type === 'Identifier') {
                declLineByName.set(idNode.name, decl.loc.start.line);
              } else if (idNode.type === 'ObjectPattern') {
                idNode.properties.forEach((p) => collectIds(p.type === 'RestElement' ? p.argument : p.value));
              } else if (idNode.type === 'ArrayPattern') {
                idNode.elements.forEach((el) => collectIds(el && el.type === 'RestElement' ? el.argument : el));
              } else if (idNode.type === 'AssignmentPattern') {
                collectIds(idNode.left);
              }
            };
            collectIds(decl.id);
          }
        }
      }

      const tdzHits = [];
      const checkSyncRead = (node, skipFnBodies = true) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach((n) => checkSyncRead(n, skipFnBodies));
          return;
        }
        // Hook callbacks execute asynchronously / on events, EXCEPT dependency arrays and immediate args
        if (skipFnBodies && (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression')) {
          return;
        }
        if (node.type === 'FunctionDeclaration') return;
        if (node.type === 'Identifier' && declLineByName.has(node.name)) {
          const declLine = declLineByName.get(node.name);
          const refLine = node.loc?.start?.line;
          if (refLine && refLine < declLine) {
            tdzHits.push(`${node.name} read at line ${refLine} before declaration at line ${declLine}`);
          }
        }
        for (const [k, v] of Object.entries(node)) {
          if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
          if ((node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') && k === 'property' && !node.computed) continue;
          if (node.type === 'ObjectProperty' && k === 'key' && !node.computed) continue;
          if (node.type === 'VariableDeclarator' && k === 'id') continue;
          checkSyncRead(v, skipFnBodies);
        }
      };

      for (const stmt of playerFn.body.body) {
        if (stmt.type === 'ReturnStatement') continue;
        checkSyncRead(stmt, true);
      }

      expect(tdzHits).toEqual([]);
    });
  });

  describe('2. Behavioral Playback, Lifecycle & State Fixes', () => {
    test('does NOT overwrite explicit positive startTime with stale AsyncStorage position on loadSavedProgress', async () => {
      ContinueWatching.getSavedProgress.mockResolvedValue({ position: 150, duration: 7200 });
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        startTime: 1200,
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      expect(ContinueWatching.getSavedProgress).not.toHaveBeenCalled();
      expect(mockVlcSeek).not.toHaveBeenCalledWith(expect.closeTo(150 / 7200, 3));

      await act(async () => {
        latestVlcProps().onLoad({ duration: 7200000, isSeekable: true });
      });
      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(1200 / 7200, 3));
      rendered.unmount();
    });

    test('switching quality/server mid-play carries current position and does NOT jump back to stale Continue Watching timestamp', async () => {
      jest.useFakeTimers();
      ContinueWatching.getSavedProgress.mockResolvedValue({ position: 150, duration: 7200 });
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        url: 'https://cdn.example.com/720p.mp4',
        availableStreams: [
          { url: 'https://cdn.example.com/720p.mp4', quality: '720p', server: 'A' },
          { url: 'https://cdn.example.com/1080p.mp4', quality: '1080p', server: 'B' },
        ],
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Simulate user watching up to 1800s (30:00), well past AsyncStorage's 150s
      await act(async () => {
        latestVlcProps().onLoad({ duration: 7200000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 1800000, duration: 7200000, isSeekable: true });
        jest.advanceTimersByTime(2200);
        await flushMicrotasks();
      });

      mockVlcSeek.mockClear();
      ContinueWatching.getSavedProgress.mockClear();

      // Switch quality to 1080p
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Quality'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('1080P'));
        await flushMicrotasks();
      });

      // loadSavedProgress re-ran on URL switch; must NOT read/seek back to stale 150s
      expect(ContinueWatching.getSavedProgress).not.toHaveBeenCalled();
      expect(mockVlcSeek).not.toHaveBeenCalledWith(expect.closeTo(150 / 7200, 3));

      await act(async () => {
        latestVlcProps().onLoad({ duration: 7200000, isSeekable: true });
      });
      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(1800 / 7200, 3));
      rendered.unmount();
    });

    test('missing URL auto-refreshes from provider instead of immediately showing "No stream URL"', async () => {
      let resolveStreams;
      extensionManager.getStreamForProvider.mockImplementation(
        () => new Promise((resolve) => { resolveStreams = resolve; })
      );
      mockRouteParams = Object.freeze({
        url: null,
        title: 'Resume Movie',
        mediaTitle: 'Resume Movie',
        mediaType: 'movie',
        id: 'tt1111111',
        targetProvider: 'moviesdrive',
        targetPostLink: 'https://provider.example/movie',
        meta: { id: 'tt1111111', name: 'Resume Movie', runtime: 90 },
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // While refresh is in flight, "No stream URL" error card must NOT be shown
      expect(rendered.queryByText('No stream URL')).toBeNull();
      expect(extensionManager.getStreamForProvider).toHaveBeenCalled();

      await act(async () => {
        resolveStreams([{ url: 'https://cdn.example.com/refreshed.mp4', quality: '1080p', server: 'Fast' }]);
        await flushMicrotasks();
      });

      await waitFor(() => {
        expect(latestVlcProps()?.source?.uri).toBe('https://cdn.example.com/refreshed.mp4');
      });
      expect(rendered.queryByText('No stream URL')).toBeNull();
      rendered.unmount();
    });

    test('shows "No stream URL" only after missing-URL auto-refresh resolves with no streams (and does not loop)', async () => {
      extensionManager.getStreamForProvider.mockResolvedValue([]);
      mockRouteParams = Object.freeze({
        url: null,
        title: 'Missing Movie',
        mediaTitle: 'Missing Movie',
        mediaType: 'movie',
        id: 'tt2222222',
        targetProvider: 'moviesdrive',
        meta: { id: 'tt2222222', name: 'Missing Movie', runtime: 90 },
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await waitFor(() => {
        expect(rendered.getByText('No stream URL')).toBeTruthy();
      });
      // Runs once on missing URL (never an infinite loop)
      expect(extensionManager.getStreamForProvider).toHaveBeenCalledTimes(1);
      rendered.unmount();
    });

    test('local/offline files never query remote providers or searchAllAddons in background', async () => {
      mockRouteParams = Object.freeze({
        url: 'file:///storage/emulated/0/Download/movie.mp4',
        isLocalFile: true,
        title: 'Offline Movie',
        mediaTitle: 'Offline Movie',
        mediaType: 'movie',
        id: 'local_1',
        targetProvider: 'moviesdrive',
        meta: { id: 'local_1', name: 'Offline Movie', runtime: 100 },
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      expect(extensionManager.getStreamForProvider).not.toHaveBeenCalled();
      expect(searchAllAddons).not.toHaveBeenCalled();
      rendered.unmount();
    });

    test('mid-play error manual Retry passes force=true and fetches fresh stream link', async () => {
      jest.useFakeTimers();
      extensionManager.getStreamForProvider.mockResolvedValue([
        { url: 'https://cdn.example.com/fresh-link.mp4', quality: '1080p', server: 'Hub' },
      ]);
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        targetProvider: 'moviesdrive',
        targetPostLink: 'https://provider.example/post',
        availableStreams: [
          { url: 'https://cdn.example.com/movie.mp4', quality: '1080p', server: 'Hub' },
        ],
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Simulate active mid-movie playback
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        for (let i = 1; i <= 5; i += 1) {
          latestVlcProps().onProgress({ currentTime: i * 10000, duration: 3600000, isSeekable: true });
        }
      });

      // Trigger mid-play error and let 20s mid-play debounce fire
      await act(async () => {
        latestVlcProps().onError();
      });
      await act(async () => {
        jest.advanceTimersByTime(20500);
        await flushMicrotasks();
      });

      const retryBtn = rendered.getByText('Retry');
      await act(async () => {
        fireEvent.press(retryBtn);
        await flushMicrotasks();
      });

      expect(extensionManager.getStreamForProvider).toHaveBeenCalled();
      expect(latestVlcProps()?.source?.uri).toBe('https://cdn.example.com/fresh-link.mp4');
      rendered.unmount();
    });

    test('onVlcEnd stops infinite remount loop after 3 premature-end retries and escalates to error card', async () => {
      jest.useFakeTimers();
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 60000, duration: 3600000, isSeekable: true });
      });

      // 3 premature EOF retries should each remount VlcPlayer once
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const mountsBefore = mockVlcMountCount;
        await act(async () => {
          latestVlcProps().onEnd();
        });
        await act(async () => {
          jest.advanceTimersByTime(1300);
          await flushMicrotasks();
        });
        expect(mockVlcMountCount).toBe(mountsBefore + 1);
      }

      // 4th premature EOF exceeds MAX_PREMATURE_END_RETRIES -> escalates to error card without remounting again
      const mountsAtCap = mockVlcMountCount;
      await act(async () => {
        latestVlcProps().onEnd();
      });
      await act(async () => {
        jest.advanceTimersByTime(1500);
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(mountsAtCap);
      expect(rendered.getByText('Playback Error')).toBeTruthy();
      rendered.unmount();
    });

    test('hardware volume up immediately unmutes VLC when volume is 0', async () => {
      mockSystemVolume = 0;
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await waitFor(() => {
        expect(latestVlcProps()?.muted).toBe(true);
      });

      await act(async () => {
        mockVolumeListenerCb?.(0.3);
        await flushMicrotasks();
      });

      await waitFor(() => {
        expect(latestVlcProps()?.muted).toBe(false);
      });
      rendered.unmount();
    });

    test('beforeRemove registers only once on navigation and marks >= 90% watched items on gesture back', async () => {
      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      const beforeRemoveCallsInitial = mockAddListener.mock.calls.filter((c) => c[0] === 'beforeRemove').length;
      expect(beforeRemoveCallsInitial).toBe(1);

      // Simulate many progress ticks updating currentTime
      await act(async () => {
        latestVlcProps().onLoad({ duration: 1000000, isSeekable: true });
        for (let i = 1; i <= 10; i += 1) {
          latestVlcProps().onProgress({ currentTime: (920 + i) * 1000, duration: 1000000, isSeekable: true });
        }
      });

      // Listener must NOT re-subscribe on currentTime ticks
      const beforeRemoveCallsAfter = mockAddListener.mock.calls.filter((c) => c[0] === 'beforeRemove').length;
      expect(beforeRemoveCallsAfter).toBe(1);

      // Trigger swipe-back beforeRemove at > 90% progress
      await act(async () => {
        mockNavigationListeners.beforeRemove?.forEach((cb) => cb());
        await flushMicrotasks();
      });

      expect(ContinueWatching.removeContinueItem).toHaveBeenCalledWith('tt9999999', undefined, undefined);
      expect(ContinueWatching.markWatched).toHaveBeenCalledWith('tt9999999', undefined, undefined);
      rendered.unmount();
    });

    test('episode switch failure does NOT advance Continue Watching to the next episode', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      extensionManager.getStreamForProvider.mockResolvedValue([]);
      mockRouteParams = Object.freeze({
        url: 'https://cdn.example.com/s1e1.mp4',
        title: 'Show S1 E1',
        mediaTitle: 'Show',
        mediaType: 'series',
        id: 'tt5555555',
        season: 1,
        episode: 1,
        targetProvider: 'moviesdrive',
        episodeList: [
          { season: 1, episode: 1, title: 'Ep 1' },
          { season: 1, episode: 2, title: 'Ep 2' },
        ],
        meta: { id: 'tt5555555', name: 'Show', type: 'series', runtime: 45 },
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2200000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });

      // Clear periodic auto-save from onProgress before triggering episode switch
      ContinueWatching.saveContinuePosition.mockClear();
      ContinueWatching.advanceContinueEpisode.mockClear();

      const nextBtn = rendered.getByText('Next • S1E2');
      await act(async () => {
        fireEvent.press(nextBtn);
        await flushMicrotasks();
      });

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledWith(
          'Episode Not Found',
          expect.stringContaining('Season 1, Episode 2'),
          expect.any(Array),
          expect.any(Object)
        );
      });

      expect(ContinueWatching.advanceContinueEpisode).not.toHaveBeenCalled();
      expect(ContinueWatching.saveContinuePosition).not.toHaveBeenCalled();
      alertSpy.mockRestore();
      rendered.unmount();
    });

    test('VlcPlayer remounts when stream headers change for the same URL', async () => {
      jest.useFakeTimers();
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        url: 'https://cdn.example.com/shared.m3u8',
        headers: { Referer: 'https://site-a.example' },
        availableStreams: [
          { url: 'https://cdn.example.com/shared.m3u8', headers: { Referer: 'https://site-a.example' }, quality: '1080p', server: 'A' },
          { url: 'https://cdn.example.com/shared.m3u8', headers: { Referer: 'https://site-b.example' }, quality: '720p', server: 'B' },
        ],
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      expect(mockVlcMountCount).toBe(1);
      expect(latestVlcProps()?.source?.initOptions).toContain('--http-referrer=https://site-a.example');

      // Dismiss initial loading overlay so controls become interactive (pointerEvents !== 'none')
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 10000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(2200);
        await flushMicrotasks();
      });

      // Open Quality / Servers modal and switch to Server B with same URL but different headers
      const qualityChip = rendered.getByLabelText('Quality');
      await act(async () => {
        fireEvent.press(qualityChip);
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('720P'));
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(2);
      expect(latestVlcProps()?.source?.initOptions).toContain('--http-referrer=https://site-b.example');
      rendered.unmount();
    });
  });

  describe('3. Source Invariants for Ref Closures, PanResponder, Auto-Hide & Episode Switch Cleanup', () => {
    test('uses saveCurrentProgressRef.current?. inside onVlcProgress, togglePlayPause, handleClose, beforeRemove, and onVlcEnd', () => {
      const src = readPlayerSource();

      const progressBody = src.slice(src.indexOf('const onVlcProgress = useCallback'), src.indexOf('const onVlcBuffer = useCallback'));
      expect(progressBody).toContain('saveCurrentProgressRef.current?.(ct, dur, true);');
      expect(progressBody).not.toMatch(/\bsaveCurrentProgress\(/);

      const toggleBody = src.slice(src.indexOf('const togglePlayPause = useCallback'), src.indexOf('const startBoost = useCallback'));
      expect(toggleBody).toContain('saveCurrentProgressRef.current?.(pos, dur);');
      expect(toggleBody).not.toMatch(/\bsaveCurrentProgress\(/);

      const closeBody = src.slice(src.indexOf('const handleClose = useCallback'), src.indexOf('const handleExternalPlay = useCallback'));
      expect(closeBody).toContain('saveCurrentProgressRef.current?.(exitPosition, exitDuration);');
      expect(closeBody).not.toMatch(/\bsaveCurrentProgress\(/);

      const endBody = src.slice(src.indexOf('const onVlcEnd = useCallback'), src.indexOf('// No URL guard'));
      expect(endBody).toContain('saveCurrentProgressRef.current?.(ct, dur);');
      expect(endBody).not.toMatch(/\bsaveCurrentProgress\(/);
    });

    test('panResponder uses getEffectiveDurationRef and does not depend on getEffectiveDuration', () => {
      const src = readPlayerSource();
      const start = src.indexOf('const panResponder = useMemo');
      const end = src.indexOf('// --- Timeline touch handlers', start);
      const block = src.slice(start, end);
      expect(block).toContain('getEffectiveDurationRef.current?.()');
      expect(block).not.toContain('getEffectiveDuration()');
      expect(block).not.toMatch(/\},\s*\[[^\]]*getEffectiveDuration[^\]]*\]\)/);
    });

    test('auto-hide controls effect clears timeout on cleanup and guards all player modals', () => {
      const src = readPlayerSource();
      const start = src.indexOf('// Auto-hide controls (kept after useSleepTimer');
      const end = src.indexOf('const isInitialLoading =', start);
      const block = src.slice(start, end);
      expect(block).toContain('episodesModalOpen');
      expect(block).toContain('sleepModalOpen');
      expect(block).toContain('onlineSubOpen');
      expect(block).toContain('trimModalOpen');
      expect(block).toContain('return () => {');
      expect(block).toContain('clearTimeout(controlHideTimerRef.current);');
    });

    test('playTargetEpisode "Choose Stream" uses handleNavigateToStreamList without goBack/navigate race and avoids duplicate resets', () => {
      const src = readPlayerSource();
      const start = src.indexOf('const playTargetEpisode = useCallback');
      const end = src.indexOf('const handleSelectEpisode = useCallback', start);
      const block = src.slice(start, end);

      expect(block).not.toContain('navigation.goBack();');
      expect(block).toContain('handleNavigateToStreamList({');
      expect(block.match(/resetInitialLoadState\(\);/g)).toHaveLength(2);
    });
  });

  describe('4. Phase 2 StartTime, Proxy Fallback & Retry Position Preservation', () => {
    test('explicit startTime: 0 ignores stale ContinueWatching.getSavedProgress and starts at 0', async () => {
      ContinueWatching.getSavedProgress.mockResolvedValue({ position: 950, duration: 3600 });
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        startTime: 0,
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      expect(ContinueWatching.getSavedProgress).not.toHaveBeenCalled();

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      expect(mockVlcSeek).not.toHaveBeenCalled();
      rendered.unmount();
    });

    test('consumes initial explicit startTime after landing so premature onVlcEnd retry at 1800s does not snap back to 600s', async () => {
      jest.useFakeTimers();
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        startTime: 600,
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Initial load seeks to explicit startTime: 600s
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });
      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(600 / 3600, 4));
      mockVlcSeek.mockClear();

      // Resume lands near 600s -> consumes explicitStartTimeRef, then advances to 1800s
      await act(async () => {
        latestVlcProps().onProgress({ currentTime: 605000, duration: 3600000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 1800000, duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      const mountsBefore = mockVlcMountCount;
      await act(async () => {
        latestVlcProps().onEnd();
      });
      await act(async () => {
        jest.advanceTimersByTime(1300);
        await flushMicrotasks();
      });
      expect(mockVlcMountCount).toBe(mountsBefore + 1);

      mockVlcSeek.mockClear();
      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });

      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(1800 / 3600, 4));
      rendered.unmount();
    });

    test('selectFile resets explicit startTime and route startTime param to 0 when switching torrent files', async () => {
      jest.useFakeTimers();
      const origFetch = global.fetch;
      global.fetch = jest.fn(() => Promise.resolve({
        json: () => Promise.resolve({
          status: 'ok',
          ready: true,
          files: [
            { name: 'Ep01.mp4', length: 1000000 },
            { name: 'Ep02.mp4', length: 2000000 },
          ],
        }),
      }));

      try {
        mockRouteParams = Object.freeze({
          ...mockRouteParams,
          url: 'http://127.0.0.1:3045/stream?infoHash=deadbeef&fileIdx=0',
          startTime: 600,
        });

        const rendered = render(<PlayerScreen />);
        await act(async () => { await flushMicrotasks(); });

        await act(async () => {
          latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
          latestVlcProps().onProgress({ currentTime: 605000, duration: 3600000, isSeekable: true });
          jest.advanceTimersByTime(2200);
          await flushMicrotasks();
        });

        const filesBtn = rendered.queryByLabelText('Files (2)');
        if (filesBtn) {
          await act(async () => {
            fireEvent.press(filesBtn);
            await flushMicrotasks();
          });
        } else {
          await act(async () => {
            fireEvent.press(rendered.getByLabelText('More Options'));
            await flushMicrotasks();
          });
          await act(async () => {
            fireEvent.press(rendered.getByText('Torrent Files'));
            await flushMicrotasks();
          });
        }

        const mountsBefore = mockVlcMountCount;
        await act(async () => {
          fireEvent.press(rendered.getByText('Ep02.mp4'));
          await flushMicrotasks();
        });

        expect(mockSetParams).toHaveBeenCalledWith(expect.objectContaining({
          url: expect.stringContaining('fileIdx=1'),
          startTime: 0,
        }));
        expect(mockVlcMountCount).toBe(mountsBefore + 1);

        mockVlcSeek.mockClear();
        await act(async () => {
          latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
          await flushMicrotasks();
        });
        expect(mockVlcSeek).not.toHaveBeenCalled();
        rendered.unmount();
      } finally {
        global.fetch = origFetch;
      }
    });

    test('late registerProxiedStream resolution after fallback timeout unregisters proxy and avoids mid-playback remount', async () => {
      jest.useFakeTimers();
      const origOs = Platform.OS;
      const origProxyMod = NativeModules.LocalStreamProxyModule;
      let resolveProxy = null;
      const registerStreamMock = jest.fn(() => new Promise((res) => {
        resolveProxy = res;
      }));
      const unregisterStreamMock = jest.fn();

      Platform.OS = 'android';
      NativeModules.LocalStreamProxyModule = {
        registerStream: registerStreamMock,
        unregisterStream: unregisterStreamMock,
      };

      try {
        const rendered = render(<PlayerScreen />);
        await act(async () => { await flushMicrotasks(); });

        expect(registerStreamMock).toHaveBeenCalledTimes(1);

        // Fallback timer expires -> mounts VlcPlayer once with direct raw URL
        await act(async () => {
          jest.advanceTimersByTime(4500);
          await flushMicrotasks();
        });
        expect(mockVlcMountCount).toBe(1);
        expect(latestVlcProps()?.source?.uri).toBe('https://cdn.example.com/movie.mp4');

        // Late proxy resolution arrives after settled -> must unregister & NOT remount VlcPlayer
        await act(async () => {
          resolveProxy('http://127.0.0.1:45678/local-stream-proxy/abc');
          await flushMicrotasks();
        });

        expect(unregisterStreamMock).toHaveBeenCalledWith('http://127.0.0.1:45678/local-stream-proxy/abc');
        expect(mockVlcMountCount).toBe(1);
        expect(latestVlcProps()?.source?.uri).toBe('https://cdn.example.com/movie.mp4');
        rendered.unmount();
      } finally {
        Platform.OS = origOs;
        NativeModules.LocalStreamProxyModule = origProxyMod;
      }
    });

    test('retryPlayback fallback when refreshCurrentStream returns false preserves mid-playback timestamp', async () => {
      jest.useFakeTimers();
      extensionManager.getStreamForProvider.mockResolvedValue([]);
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        startTime: 0,
        targetProvider: 'moviesdrive',
        targetPostLink: 'https://provider.example/post',
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        for (let i = 1; i <= 4; i += 1) {
          latestVlcProps().onProgress({ currentTime: i * 450000, duration: 3600000, isSeekable: true });
        }
        await flushMicrotasks();
      });

      await act(async () => {
        latestVlcProps().onError();
      });
      await act(async () => {
        jest.advanceTimersByTime(20500);
        await flushMicrotasks();
      });

      const mountsBefore = mockVlcMountCount;
      await act(async () => {
        fireEvent.press(rendered.getByText('Retry'));
        await flushMicrotasks();
      });

      expect(mockVlcMountCount).toBe(mountsBefore + 1);
      mockVlcSeek.mockClear();

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        await flushMicrotasks();
      });
      expect(mockVlcSeek).toHaveBeenCalledWith(expect.closeTo(1800 / 3600, 4));
      rendered.unmount();
    });

    test('does not double-zoom cover mode wrapper or prefetch remote episodes for local series files', async () => {
      jest.useFakeTimers();
      mockRouteParams = Object.freeze({
        ...mockRouteParams,
        url: 'file:///storage/emulated/0/Shows/s1e1.mkv',
        isLocalFile: true,
        mediaType: 'series',
        id: 'tt5555555',
        season: 1,
        episode: 1,
        targetProvider: 'moviesdrive',
        episodeList: [
          { season: 1, episode: 1, title: 'Ep 1' },
          { season: 1, episode: 2, title: 'Ep 2' },
        ],
        meta: { id: 'tt5555555', name: 'Show', type: 'series', runtime: 45 },
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      // Default cover mode relies cleanly on native VlcPlayer resizeMode without scale: 1.35 double-zoom
      expect(latestVlcProps()?.resizeMode).toBe('cover');
      const allViews = rendered.UNSAFE_getAllByType('View');
      const hasScale135 = allViews.some((v) => {
        const s = v.props.style;
        const arr = Array.isArray(s) ? s.flat(Infinity) : [s];
        return arr.some((item) => item && Array.isArray(item.transform) && item.transform.some((t) => t.scale === 1.35));
      });
      expect(hasScale135).toBe(false);

      // Even near end of episode (2500s / 2700s), local file must NEVER trigger remote next-episode prefetch
      await act(async () => {
        latestVlcProps().onLoad({ duration: 2700000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 2500000, duration: 2700000, isSeekable: true });
        await flushMicrotasks();
      });
      expect(extensionManager.prefetchEpisodeStreams).not.toHaveBeenCalled();
      rendered.unmount();
    });

    test('shows CC chip on top bar and external filename on BottomMenuRow when external subtitle is loaded', async () => {
      jest.useFakeTimers();
      const DocumentPicker = require('expo-document-picker');
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      DocumentPicker.getDocumentAsync.mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///downloads/Blade.srt', name: 'Blade.srt' }],
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onProgress({ currentTime: 10000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(2200);
        await flushMicrotasks();
      });

      // Initially no subtitles selected
      expect(rendered.queryByText('CC')).toBeNull();
      expect(rendered.getByText('None')).toBeTruthy();

      // Open Subtitles modal and load external .srt
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Subtitles'));
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByText('Load .srt / .vtt'));
        await flushMicrotasks();
      });

      expect(rendered.getByText('CC')).toBeTruthy();
      expect(rendered.getByText('Blade')).toBeTruthy();
      expect(latestVlcProps()?.subtitleUri).toBe('file:///downloads/Blade.srt');
      alertSpy.mockRestore();
      rendered.unmount();
    });
  });
});
