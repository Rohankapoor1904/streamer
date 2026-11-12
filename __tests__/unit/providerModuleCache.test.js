import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('axios', () => ({
  get: jest.fn(async (url) => {
    const fileName = url.split('/').pop().split('?')[0];
    return { data: `${fileName}-fresh-code` };
  }),
}));

import { extensionManager, PROVIDER_MODULES_PREFIX } from '../../src/utils/ExtensionManager';

const MODULES_KEY = (provider) => `${PROVIDER_MODULES_PREFIX}${provider}`;

const seedBundle = async (provider, { version, withVersion = true } = {}) => {
  const bundle = {
    posts: `posts-code-${provider}`,
    meta: 'meta-code',
    stream: 'stream-code',
  };
  if (withVersion) {
    bundle.version = version;
    bundle.cachedAt = Date.now();
  }
  await AsyncStorage.setItem(MODULES_KEY(provider), JSON.stringify(bundle));
  return bundle;
};

const mockDownload = () => jest.spyOn(extensionManager, 'downloadProviderModules').mockImplementation(
  async (src, author, providerValue, version) => {
    const bundle = {
      posts: `${providerValue}-posts-fresh-code`,
      meta: 'fresh-meta-code',
      stream: `${providerValue}-stream-fresh-code`,
      version,
      cachedAt: Date.now(),
    };
    extensionManager.cachedModules.set(providerValue, bundle);
    await AsyncStorage.setItem(MODULES_KEY(providerValue), JSON.stringify(bundle));
    return bundle;
  },
);

describe('Version-aware provider module cache (vega reference)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    extensionManager.cachedModules.clear();
    extensionManager.installedProviders = [
      { value: 'vega', version: '2.43' },
      { value: '4khdhub', version: '2.20' },
    ];
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('downloadProviderModules stores version + cachedAt with the code', async () => {
    const bundle = await extensionManager.downloadProviderModules(
      'https://example-src.test',
      'test-author',
      'testprov',
      '3.10',
    );

    expect(bundle.version).toBe('3.10');
    expect(typeof bundle.cachedAt).toBe('number');
    expect(bundle.posts).toContain('posts.js');
    expect(bundle.stream).toContain('stream.js');

    const stored = JSON.parse(await AsyncStorage.getItem(MODULES_KEY('testprov')));
    expect(stored.version).toBe('3.10');
  });

  test('fresh cache (matching version) is served without re-download', async () => {
    await seedBundle('vega', { version: '2.43' });
    const downloadSpy = mockDownload();

    const modules = await extensionManager.getProviderModules('vega');

    expect(modules.posts).toBe('posts-code-vega');
    expect(downloadSpy).not.toHaveBeenCalled();
  });

  test('stale cache serves old code immediately while re-downloading in background', async () => {
    await seedBundle('vega', { version: '2.41' });
    const downloadSpy = mockDownload();

    const modules = await extensionManager.getProviderModules('vega');

    // Stale-but-working code keeps serving (Vega parity) — the old copy is
    // never destroyed before the new one is fully downloaded.
    expect(modules.posts).toBe('posts-code-vega');
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      'vega',
      '2.43',
    );
    await downloadSpy.mock.results[0].value;
    const stored = JSON.parse(await AsyncStorage.getItem(MODULES_KEY('vega')));
    expect(stored.version).toBe('2.43');
  });

  test('legacy unversioned cache serves while the background refresh runs', async () => {
    await seedBundle('4khdhub', { withVersion: false });
    const downloadSpy = mockDownload();

    const modules = await extensionManager.getProviderModules('4khdhub');

    expect(modules.posts).toBe('posts-code-4khdhub');
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      '4khdhub',
      '2.20',
    );
    await downloadSpy.mock.results[0].value;
  });

  test('failed background refresh keeps the stale bundle as fallback', async () => {
    await seedBundle('vega', { version: '2.41' });
    jest.spyOn(extensionManager, 'downloadProviderModules').mockRejectedValue(new Error('Request failed with status code 404'));

    const modules = await extensionManager.getProviderModules('vega');

    expect(modules.posts).toBe('posts-code-vega');
    expect(await AsyncStorage.getItem(MODULES_KEY('vega'))).toBeTruthy();
  });

  test('evictStaleModuleCaches clears only stale memory entries and preserves stored copies', async () => {
    await seedBundle('vega', { version: '2.41' }); // stale vs installed 2.43
    await seedBundle('4khdhub', { version: '2.20' }); // fresh
    extensionManager.cachedModules.set('vega', { posts: 'stale-p', stream: 'stale-s', version: '2.41' });
    extensionManager.cachedModules.set('4khdhub', { posts: 'fresh-p', stream: 'fresh-s', version: '2.20' });

    await extensionManager.evictStaleModuleCaches();

    expect(extensionManager.cachedModules.has('vega')).toBe(false);
    expect(extensionManager.cachedModules.has('4khdhub')).toBe(true);
    // Stored bundles are preserved — they act as fallback while fresh code
    // re-downloads in the background.
    expect(await AsyncStorage.getItem(MODULES_KEY('vega'))).toBeTruthy();
    expect(await AsyncStorage.getItem(MODULES_KEY('4khdhub'))).toBeTruthy();
  });

  test('cache without any version expectation (unknown provider) is served', async () => {
    await seedBundle('mystery', { version: '0.9' });
    extensionManager.installedProviders = [];

    const modules = await extensionManager.getProviderModules('mystery');

    expect(modules.posts).toBe('posts-code-mystery');
  });
});
