import React from 'react';
import { Alert, Linking as RNLinking, NativeModules, Platform } from 'react-native';
import renderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';

FileSystem.moveAsync = jest.fn(() => Promise.resolve());
FileSystem.getFreeDiskStorageAsync = jest.fn(() => Promise.resolve(1024 * 1024 * 1024));
Network.NetworkStateType = { WIFI: 'WIFI', CELLULAR: 'CELLULAR' };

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

jest.mock('../../src/utils/addons', () => ({
  LEGACY_DEFAULT_ADDONS: [],
  fetchAddonManifest: jest.fn(),
  getInbuiltAddons: jest.fn(() => [
    { id: 'inapp.streamer', name: 'Streamer', resources: ['stream'] },
  ]),
}));

jest.mock('../../src/utils/logger', () => ({
  logError: jest.fn(() => Promise.resolve()),
  logWarning: jest.fn(() => Promise.resolve()),
}));

const { fetchAddonManifest } = require('../../src/utils/addons');
const {
  DownloadProvider,
  useDownloadApp,
  useDownloadData,
  useDownloadReady,
} = require('../../src/context/DownloadContext');

const flushMicrotasks = async (rounds = 6) => {
  if (rounds <= 0) return;
  await Promise.resolve();
  await flushMicrotasks(rounds - 1);
};

async function mountProvider() {
  let latestApp = null;
  let latestData = null;
  let latestReady = null;

  function Harness() {
    latestApp = useDownloadApp();
    latestData = useDownloadData();
    latestReady = useDownloadReady();
    return null;
  }

  let tree;
  await React.act(async () => {
    tree = renderer.create(
      <DownloadProvider>
        <Harness />
      </DownloadProvider>
    );
    await flushMicrotasks();
  });

  return {
    getApp: () => latestApp,
    getData: () => latestData,
    getReady: () => latestReady,
    unmount: async () => {
      await React.act(async () => {
        tree.unmount();
        await flushMicrotasks(2);
      });
    },
  };
}

describe('DownloadContext verified bug fixes', () => {
  let origFetch;
  let origAppStorage;
  let origPlatformOs;
  let linkingListeners;

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();

    origFetch = global.fetch;
    origAppStorage = NativeModules.AppStorage;
    origPlatformOs = Platform.OS;
    Platform.OS = 'android';
    linkingListeners = [];

    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(RNLinking, 'getInitialURL').mockResolvedValue(null);
    jest.spyOn(RNLinking, 'addEventListener').mockImplementation((event, cb) => {
      if (event === 'url') linkingListeners.push(cb);
      return {
        remove: jest.fn(() => {
          linkingListeners = linkingListeners.filter((fn) => fn !== cb);
        }),
      };
    });

    FileSystem.moveAsync = jest.fn(() => Promise.resolve());
    FileSystem.getFreeDiskStorageAsync = jest.fn(() => Promise.resolve(1024 * 1024 * 1024));
    Network.NetworkStateType = { WIFI: 'WIFI', CELLULAR: 'CELLULAR' };
    Network.getNetworkStateAsync.mockResolvedValue({ isConnected: true, type: 'WIFI' });

    NativeModules.AppStorage = {
      saveToDownloads: jest.fn(async (localPath, name) => ({
        fileUri: `file:///storage/emulated/0/Download/ADM/${name}`,
        contentUri: `content://media/external/downloads/1`,
        filePath: `/storage/emulated/0/Download/ADM/${name}`,
      })),
      deleteDownload: jest.fn(() => Promise.resolve()),
    };
  });

  afterEach(() => {
    global.fetch = origFetch;
    NativeModules.AppStorage = origAppStorage;
    Platform.OS = origPlatformOs;
    jest.restoreAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('1. startTorrentGatewayDownload poll finalizes and completes when torrent reaches done', async () => {
    jest.useFakeTimers();

    const downloadAsyncMock = jest.fn(() => Promise.resolve({ uri: '/mock/documents/tmp_movie.mp4' }));
    FileSystem.createDownloadResumable.mockReturnValue({
      downloadAsync: downloadAsyncMock,
      pauseAsync: jest.fn(() => Promise.resolve({})),
    });

    global.fetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('/api/download/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            progress: 100,
            done: true,
            downloaded: 5000,
            length: 5000,
            numPeers: 4,
            downloadSpeed: 0,
          }),
        };
      }
      if (target.includes('/api/download') || target.includes('/api/destroy')) {
        return { ok: true, status: 200, text: async () => '' };
      }
      return { ok: false, status: 404, text: async () => 'not found' };
    });

    const ctx = await mountProvider();
    const infoHash = '0123456789abcdef0123456789abcdef01234567';
    const gatewayUrl = `http://127.0.0.1:3045/api/stream?infoHash=${infoHash}`;

    await React.act(async () => {
      await ctx.getApp().addDownload(gatewayUrl, { filenameHint: 'TestMovie' });
      await flushMicrotasks();
    });

    // Advance the 3000ms poll timer to trigger poll()
    await React.act(async () => {
      jest.advanceTimersByTime(3100);
      await flushMicrotasks(12);
    });

    expect(FileSystem.createDownloadResumable).toHaveBeenCalledWith(
      expect.stringContaining(`/api/stream?infoHash=${infoHash}`),
      expect.stringContaining('tmp_'),
      {},
      expect.any(Function)
    );
    expect(downloadAsyncMock).toHaveBeenCalledTimes(1);

    const items = ctx.getData().downloads;
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe('Completed');
    expect(items[0].progress).toBe(1);
    expect(items[0].fileUri).toContain('TestMovie.mp4');

    await ctx.unmount();
  });

  test('2a. failTorrentDownload transitions Finalizing -> Error cleanly when gateway file download throws', async () => {
    jest.useFakeTimers();

    const downloadAsyncMock = jest.fn(() => Promise.reject(new Error('Stream 500')));
    FileSystem.createDownloadResumable.mockReturnValue({
      downloadAsync: downloadAsyncMock,
      pauseAsync: jest.fn(() => Promise.resolve({})),
    });

    global.fetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('/api/download/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ progress: 100, done: true, downloaded: 1000, length: 1000 }),
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });

    const ctx = await mountProvider();
    const infoHash = 'abcdef0123456789abcdef0123456789abcdef01';
    await React.act(async () => {
      await ctx.getApp().addDownload(`http://127.0.0.1:3045/api/stream?infoHash=${infoHash}`, {
        filenameHint: 'BrokenMovie',
      });
      await flushMicrotasks();
    });

    await React.act(async () => {
      jest.advanceTimersByTime(3100);
      await flushMicrotasks(12);
    });

    const items = ctx.getData().downloads;
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe('Error');
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      expect.stringContaining('tmp_'),
      { idempotent: true }
    );
    expect(Alert.alert).toHaveBeenCalledWith(
      'Download Error',
      'Torrent completed but saving to device failed.'
    );

    await ctx.unmount();
  });

  test('2b. aborted/paused Finalizing torrent does not call completeDownload with no file', async () => {
    jest.useFakeTimers();

    let resolveDownloadAsync;
    const pauseAsyncMock = jest.fn(() => Promise.resolve({}));
    FileSystem.createDownloadResumable.mockReturnValue({
      downloadAsync: jest.fn(() => new Promise((resolve) => {
        resolveDownloadAsync = resolve;
      })),
      pauseAsync: pauseAsyncMock,
    });

    global.fetch = jest.fn(async (url) => {
      const target = String(url);
      if (target.includes('/api/download/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ progress: 100, done: true, downloaded: 1000, length: 1000 }),
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });

    const ctx = await mountProvider();
    const infoHash = '1111111111111111111111111111111111111111';
    await React.act(async () => {
      await ctx.getApp().addDownload(`http://127.0.0.1:3045/api/stream?infoHash=${infoHash}`, {
        filenameHint: 'PausedFinalize',
      });
      await flushMicrotasks();
    });

    await React.act(async () => {
      jest.advanceTimersByTime(3100);
      await flushMicrotasks(8);
    });

    const id = ctx.getData().downloads[0].id;
    expect(ctx.getData().downloads[0].status).toBe('Finalizing');

    await React.act(async () => {
      await ctx.getApp().pauseDownload(id);
      await flushMicrotasks();
    });

    expect(pauseAsyncMock).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining(`/api/destroy?infoHash=${infoHash}`),
      expect.any(Object)
    );

    // Resolve downloadAsync with null/falsy after pause
    await React.act(async () => {
      resolveDownloadAsync(null);
      await flushMicrotasks(8);
    });

    expect(ctx.getData().downloads[0].status).toBe('Paused');

    await ctx.unmount();
  });

  test('2c. downloadAsync returning falsy without pause transitions Finalizing -> Error instead of Completed', async () => {
    jest.useFakeTimers();

    FileSystem.createDownloadResumable.mockReturnValue({
      downloadAsync: jest.fn(() => Promise.resolve(null)),
      pauseAsync: jest.fn(() => Promise.resolve({})),
    });

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/api/download/status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ progress: 100, done: true, downloaded: 1000, length: 1000 }),
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });

    const ctx = await mountProvider();
    await React.act(async () => {
      await ctx.getApp().addDownload(
        'http://127.0.0.1:3045/api/stream?infoHash=2222222222222222222222222222222222222222',
        { filenameHint: 'EmptyResult' }
      );
      await flushMicrotasks();
    });

    await React.act(async () => {
      jest.advanceTimersByTime(3100);
      await flushMicrotasks(10);
    });

    expect(ctx.getData().downloads[0].status).toBe('Error');

    await ctx.unmount();
  });

  test('3. addAddon returns accurate duplicate, stub, invalid, and success results synchronously', async () => {
    const ctx = await mountProvider();

    let invalidRes;
    await React.act(async () => {
      invalidRes = await ctx.getApp().addAddon('   ');
    });
    expect(invalidRes).toEqual({ success: false, reason: 'invalid_url' });

    fetchAddonManifest.mockResolvedValueOnce({
      id: 'com.test.addon',
      name: 'Test Addon',
      url: 'https://addon.example.com/manifest.json',
      resources: ['stream'],
    });

    let okRes;
    await React.act(async () => {
      okRes = await ctx.getApp().addAddon('https://addon.example.com/manifest.json/');
      await flushMicrotasks();
    });
    expect(okRes).toEqual({ success: true });

    let dupRes;
    await React.act(async () => {
      dupRes = await ctx.getApp().addAddon('https://addon.example.com/manifest.json');
      await flushMicrotasks();
    });
    expect(dupRes).toEqual({ success: false, reason: 'already_exists' });
    expect(fetchAddonManifest).toHaveBeenCalledTimes(1);

    fetchAddonManifest.mockResolvedValueOnce(null);
    let stubRes;
    await React.act(async () => {
      stubRes = await ctx.getApp().addAddon('https://offline.example.com/manifest.json');
      await flushMicrotasks();
    });
    expect(stubRes).toEqual({
      success: true,
      partial: true,
      reason: 'fetch_failed_saved_stub',
    });

    await ctx.unmount();
  });

  test('4. startDownload aborts cleanly and skips downloadAsync when paused or cancelled mid-preflight', async () => {
    let resolveNetworkState;
    Network.getNetworkStateAsync.mockImplementationOnce(
      () => new Promise((resolve) => { resolveNetworkState = resolve; })
    );

    const downloadAsyncMock = jest.fn(() => Promise.resolve({ uri: '/mock/documents/video.mp4' }));
    FileSystem.createDownloadResumable.mockReturnValue({
      downloadAsync: downloadAsyncMock,
      pauseAsync: jest.fn(() => Promise.resolve({})),
    });

    global.fetch = jest.fn(async (url, opts = {}) => {
      if (opts.method === 'HEAD' || opts.headers?.Range === 'bytes=0-1') {
        return {
          status: 200,
          url: String(url),
          headers: { get: (k) => (k.toLowerCase() === 'content-length' ? '1024' : '') },
        };
      }
      return { status: 200, url: String(url), headers: { get: () => '' } };
    });

    const ctx = await mountProvider();

    await React.act(async () => {
      await ctx.getApp().updateSettings({ wifiOnly: true });
      await flushMicrotasks();
    });

    await React.act(async () => {
      await ctx.getApp().addDownload('https://example.com/preflight-pause.mp4');
      await flushMicrotasks();
    });

    expect(ctx.getData().downloads).toHaveLength(1);
    const id = ctx.getData().downloads[0].id;
    expect(typeof resolveNetworkState).toBe('function');

    // Pause while Network.getNetworkStateAsync is still pending
    await React.act(async () => {
      await ctx.getApp().pauseDownload(id);
      await flushMicrotasks();
    });

    // Resolve pre-flight Network call
    await React.act(async () => {
      resolveNetworkState({ isConnected: true, type: 'WIFI' });
      await flushMicrotasks(10);
    });

    expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    expect(downloadAsyncMock).not.toHaveBeenCalled();
    expect(ctx.getData().downloads[0].status).toBe('Paused');
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      expect.stringContaining('preflight-pause.mp4'),
      { idempotent: true }
    );

    // Also verify cancel during redirect-probe fetch
    let rejectProbe;
    global.fetch = jest.fn(async (url, opts = {}) => {
      if (opts.headers?.Range === 'bytes=0-1' || opts.method === 'HEAD') {
        return {
          status: 200,
          url: String(url),
          headers: { get: () => '' },
        };
      }
      return new Promise((_, reject) => {
        rejectProbe = reject;
        opts.signal?.addEventListener?.('abort', () => reject(new Error('Aborted')));
      });
    });

    await React.act(async () => {
      await ctx.getApp().updateSettings({ wifiOnly: false });
      await ctx.getApp().addDownload('https://example.com/preflight-cancel.mp4');
      await flushMicrotasks(8);
    });

    const cancelItem = ctx.getData().downloads.find((d) => d.url.includes('preflight-cancel.mp4'));
    expect(cancelItem).toBeTruthy();

    await React.act(async () => {
      await ctx.getApp().cancelDownload(cancelItem.id);
      if (rejectProbe) rejectProbe(new Error('Aborted'));
      await flushMicrotasks(10);
    });

    expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    expect(downloadAsyncMock).not.toHaveBeenCalled();
    expect(ctx.getData().downloads.find((d) => d.id === cancelItem.id)).toBeUndefined();

    await ctx.unmount();
  });

  test('5. enqueueInboundUrl ignores admclone://player routes and only accepts download deep links or direct URLs', async () => {
    const ctx = await mountProvider();
    expect(linkingListeners.length).toBeGreaterThan(0);
    const emitUrl = linkingListeners[0];

    global.fetch = jest.fn(async (url) => ({
      status: 200,
      url: String(url),
      headers: { get: () => '' },
    }));

    // Player deep links (public and private IP) must NOT trigger download or Invalid Link alert
    await React.act(async () => {
      emitUrl({ url: 'admclone://player?url=https%3A%2F%2Fexample.com%2Fwatch.mp4' });
      emitUrl({ url: 'admclone://player?url=http%3A%2F%2F192.168.1.50%2Fwatch.mp4' });
      emitUrl({ url: 'admclone://devtorrent?url=https%3A%2F%2Fexample.com%2Fother.mp4' });
      await flushMicrotasks(8);
    });

    expect(ctx.getData().downloads).toHaveLength(0);
    expect(Alert.alert).not.toHaveBeenCalled();

    // Explicit download deep links and magnet links ARE accepted
    await React.act(async () => {
      emitUrl({ url: 'admclone://download?url=https%3A%2F%2Fexample.com%2Fmovie1.mp4' });
      emitUrl({ url: 'admclone://add?url=magnet%3A%3Fxt%3Durn%3Abtih%3A3333333333333333333333333333333333333333' });
      await flushMicrotasks(10);
    });

    expect(ctx.getData().downloads).toHaveLength(2);
    expect(ctx.getData().downloads.some((d) => d.url.includes('movie1.mp4'))).toBe(true);
    expect(ctx.getData().downloads.some((d) => d.source === 'magnet')).toBe(true);

    await ctx.unmount();
  });

  test('6. cold-start recovery resets Finalizing, Connecting, and Downloading to Paused without disk write', async () => {
    await AsyncStorage.setItem('@adm_downloads_v1', JSON.stringify([
      { id: 'd1', url: 'https://example.com/1.mp4', filename: '1.mp4', status: 'Finalizing' },
      { id: 'd2', url: 'https://example.com/2.mp4', filename: '2.mp4', status: 'Connecting' },
      { id: 'd3', url: 'https://example.com/3.mp4', filename: '3.mp4', status: 'Downloading' },
      { id: 'd4', url: 'https://example.com/4.mp4', filename: '4.mp4', status: 'Completed' },
    ]));
    await AsyncStorage.setItem('@adm_addons_v1', JSON.stringify([]));
    await AsyncStorage.setItem('@adm_onboarding_completed', 'true');

    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
    setItemSpy.mockClear();

    const ctx = await mountProvider();
    expect(ctx.getReady().isContextReady).toBe(true);

    const byId = Object.fromEntries(ctx.getData().downloads.map((d) => [d.id, d]));
    expect(byId.d1.status).toBe('Paused');
    expect(byId.d2.status).toBe('Paused');
    expect(byId.d3.status).toBe('Paused');
    expect(byId.d4.status).toBe('Completed');
    expect(setItemSpy).not.toHaveBeenCalledWith('@adm_downloads_v1', expect.any(String));

    await ctx.unmount();
  });

  test('7. addDownload generates unique IDs even when called multiple times in the same millisecond', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const ctx = await mountProvider();

    await React.act(async () => {
      await ctx.getApp().addDownload('http://127.0.0.1:3045/api/stream?infoHash=4444444444444444444444444444444444444444', {
        filenameHint: 'First',
      });
      await ctx.getApp().addDownload('http://127.0.0.1:3045/api/stream?infoHash=5555555555555555555555555555555555555555', {
        filenameHint: 'Second',
      });
      await flushMicrotasks();
    });

    const ids = ctx.getData().downloads.map((d) => d.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);

    nowSpy.mockRestore();
    await ctx.unmount();
  });
});
