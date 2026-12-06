import fs from 'fs';
import path from 'path';
import React from 'react';
import { Animated } from 'react-native';
import renderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BrandedSplash from '../../src/components/BrandedSplash';
import { getTheme } from '../../src/styles/theme';

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    installedProviders: [],
    initialize: jest.fn(() => Promise.resolve()),
    onProvidersUpdated: jest.fn(() => () => {}),
  },
}));

jest.mock('../../src/utils/UpdateProviders', () => ({
  updateProvidersService: {
    startAutomaticUpdateCheck: jest.fn(),
    stopAutomaticUpdateCheck: jest.fn(),
  },
}));

jest.mock('../../src/utils/storageMaintenance', () => ({
  cleanupStaleStorageKeys: jest.fn(() => Promise.resolve()),
}));

describe('Phase 1 Startup, Navigation, Splash & Context Fixes', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('BrandedSplash loop teardown, interrupted exit guard & LinearGradient reduction', () => {
    test('stops both loops immediately when isReady flips true and invokes onExitComplete even if finished is false', () => {
      jest.useFakeTimers();
      const stopSpies = [];
      const origLoop = Animated.loop;
      jest.spyOn(Animated, 'loop').mockImplementation((...args) => {
        const handle = origLoop(...args);
        stopSpies.push(jest.spyOn(handle, 'stop'));
        return handle;
      });

      const origParallel = Animated.parallel;
      jest.spyOn(Animated, 'parallel').mockImplementation((anims) => {
        const parallelHandle = origParallel(anims);
        return {
          ...parallelHandle,
          start: (cb) => {
            cb?.({ finished: false });
          },
          stop: jest.fn(),
        };
      });

      const onExitComplete = jest.fn();
      let tree;
      React.act(() => {
        tree = renderer.create(
          <BrandedSplash
            theme={getTheme({ mode: 'dark', accent: 'violet' })}
            isReady={false}
            onExitComplete={onExitComplete}
          />
        );
      });

      expect(stopSpies).toHaveLength(2);
      expect(stopSpies[0]).not.toHaveBeenCalled();
      expect(stopSpies[1]).not.toHaveBeenCalled();

      React.act(() => {
        tree.update(
          <BrandedSplash
            theme={getTheme({ mode: 'dark', accent: 'violet' })}
            isReady={true}
            onExitComplete={onExitComplete}
          />
        );
      });

      expect(stopSpies[0]).toHaveBeenCalledTimes(1);
      expect(stopSpies[1]).toHaveBeenCalledTimes(1);
      expect(onExitComplete).toHaveBeenCalledTimes(1);

      React.act(() => {
        tree.unmount();
      });
    });

    test('eliminates per-edge LinearGradient shaders (<= 2 LinearGradient nodes total)', () => {
      const splashSrc = fs.readFileSync(
        path.join(__dirname, '../../src/components/BrandedSplash.js'),
        'utf8'
      );
      const matches = splashSrc.match(/<LinearGradient\b/g) || [];
      expect(matches.length).toBeLessThanOrEqual(2);
    });
  });

  describe('DownloadContext boot batching, zero cold-start write, context split & bug fixes', () => {
    test('batches likes/onboarding into multiGet, skips cold-start downloads disk write, and isolates useDownloadReady', async () => {
      jest.useFakeTimers();
      const {
        DownloadProvider,
        useDownloadReady,
        useDownloadApp,
      } = require('../../src/context/DownloadContext');

      await AsyncStorage.setItem('@adm_downloads_v1', JSON.stringify([
        { id: '1', url: 'https://example.com/v.mp4', filename: 'v.mp4', status: 'Completed', progress: 1 },
      ]));
      await AsyncStorage.setItem('@adm_likes_v1', JSON.stringify([{ id: 'tt0111161', name: 'Shawshank' }]));
      await AsyncStorage.setItem('@adm_addons_v1', JSON.stringify([]));
      await AsyncStorage.setItem('@adm_onboarding_completed', 'true');

      const getItemSpy = jest.spyOn(AsyncStorage, 'getItem');
      const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
      setItemSpy.mockClear();
      getItemSpy.mockClear();

      let readyRenders = 0;
      let latestApp = null;
      let latestReady = null;

      function ReadyConsumer() {
        readyRenders += 1;
        latestReady = useDownloadReady();
        return null;
      }

      function AppConsumer() {
        latestApp = useDownloadApp();
        return null;
      }

      let tree;
      await React.act(async () => {
        tree = renderer.create(
          <DownloadProvider>
            <ReadyConsumer />
            <AppConsumer />
          </DownloadProvider>
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(latestReady?.isContextReady).toBe(true);
      expect(latestReady?.initialOnboardingCompleted).toBe(true);
      expect(latestApp?.likedItems).toEqual([{ id: 'tt0111161', name: 'Shawshank' }]);

      // Likes was read via multiGet, not a separate AsyncStorage.getItem('@adm_likes_v1')
      expect(getItemSpy).not.toHaveBeenCalledWith('@adm_likes_v1');
      // Cold-start hydration must NOT write @adm_downloads_v1 back to disk
      expect(setItemSpy).not.toHaveBeenCalledWith('@adm_downloads_v1', expect.any(String));

      const readyRendersAfterBoot = readyRenders;

      // Mutating high-churn slices (likedItems / isPlayerActive) must NOT re-render ReadyConsumer
      await React.act(async () => {
        latestApp.toggleLikeItem({ id: 'tt0468569', name: 'The Dark Knight', type: 'movie' });
        latestApp.setIsPlayerActive(true);
        await Promise.resolve();
      });

      expect(readyRenders).toBe(readyRendersAfterBoot);

      await React.act(async () => {
        tree.unmount();
      });
    });

    test('fixes unmount resumable cleanup, stale closure refs, and caps subnet scan', () => {
      const ctxSrc = fs.readFileSync(
        path.join(__dirname, '../../src/context/DownloadContext.js'),
        'utf8'
      );
      expect(ctxSrc).not.toContain('entry?.downloadResumable');
      expect(ctxSrc).toContain('entry?.resumable');
      expect(ctxSrc).toContain('downloadsRef.current.some');
      expect(ctxSrc).toContain('downloadsRef.current.find');
      expect(ctxSrc).toContain('MAX_SUBNET_SCAN_HOSTS');
      expect(ctxSrc).toContain('MAX_SUBNET_PROBE_BUDGET_MS');
    });
  });

  describe('AppNavigator & app.json hygiene', () => {
    test('AppNavigator defers heavy screens/modals, removes useIsFocused from TabScene, stabilizes TabBarBackground, and guards Discover tabPress', () => {
      const navSrc = fs.readFileSync(
        path.join(__dirname, '../../src/navigation/AppNavigator.js'),
        'utf8'
      );
      expect(navSrc).toContain("getComponent={() => require('../screens/PlayerScreen').default}");
      expect(navSrc).toContain("getComponent={() => require('../screens/MovieDetailsScreen').default}");
      expect(navSrc).toContain("getComponent={() => require('../screens/StreamListScreen').default}");
      expect(navSrc).toContain("getComponent={() => require('../screens/SeeAllScreen').default}");
      expect(navSrc).toContain("getComponent={() => require('../screens/DevTorrentScreen').default}");
      expect(navSrc).toContain('useDownloadReady');
      expect(navSrc).not.toContain('useIsFocused');
      expect(navSrc).toContain('const TabBarBackground = React.memo');
      expect(navSrc).toContain('if (!navigation.isFocused()) return;');
      expect(navSrc).toContain('theme={theme}');
    });

    test('app.json uses dark userInterfaceStyle and keeps useLegacyPackaging true for libnode.so', () => {
      const appJson = JSON.parse(
        fs.readFileSync(path.join(__dirname, '../../app.json'), 'utf8')
      );
      expect(appJson.expo.userInterfaceStyle).toBe('dark');
      const buildProps = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
      expect(buildProps?.[1]?.android?.useLegacyPackaging).toBe(true);
    });
  });
});
