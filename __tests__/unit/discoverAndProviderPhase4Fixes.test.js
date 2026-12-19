/**
 * Phase 4: Discover & Provider Engine Optimization Tests
 *
 * Covers runtime behavior and source contracts for:
 * 1. DiscoverScreen.js + DownloadContext.js scoped likes hook, cell recycling image errors, and startup debouncing
 * 2. ExtensionManager.js single-provider lookup, parallel TMDB resolution, transport short-circuit, stale-while-revalidate registries
 * 3. ProviderManager.js timeout non-fallback, factory cache, axios default validateStatus, sliced arrayBuffer, cookie hydration
 * 4. ProviderHttpModule.kt dedicated OkHttp pool, IPv4-first validating Dns + ULA guard, early cancel
 */

const fs = require('fs');
const path = require('path');
const AsyncStorage = require('@react-native-async-storage/async-storage');
const axios = require('axios');

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
}));

const { ExtensionManager } = require('../../src/utils/ExtensionManager');
const { ProviderManager, providerManager } = require('../../src/utils/ProviderManager');
const { sandboxBridge } = require('../../src/lib/sandbox/sandboxBridge');

const ROOT = path.resolve(__dirname, '..', '..');

describe('Phase 4 Fix 1: DiscoverScreen & DownloadContext scoping', () => {
  const discoverSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens', 'DiscoverScreen.js'), 'utf8');
  const contextSrc = fs.readFileSync(path.join(ROOT, 'src', 'context', 'DownloadContext.js'), 'utf8');

  test('DownloadContext exports scoped useDownloadLikes and DiscoverScreen consumes it', () => {
    expect(contextSrc).toContain('export const useDownloadLikes');
    expect(discoverSrc).toContain('useDownloadLikes');
    expect(discoverSrc).not.toContain('useDownloadApp');
  });

  test('DiscoverScreen resets image error state by comparing failedUri to active URI and drops GridItem crossfade/overdraw', () => {
    expect(discoverSrc).toContain('const [failedUri, setFailedUri] = useState(null);');
    expect(discoverSrc).toContain('failedUri === optimizedUri');
    expect(discoverSrc).toContain('failedUri === securePoster');
    expect(discoverSrc).toContain('transition={0}');
    expect(discoverSrc).not.toContain('styles.posterSkeleton');
    expect(discoverSrc).not.toContain('LayoutAnimation.configureNext');
  });

  test('DiscoverScreen skips empty initial mount search and staggers series trending prefetch via InteractionManager', () => {
    expect(discoverSrc).toContain('hasSearchedRef');
    expect(discoverSrc).toContain('InteractionManager.runAfterInteractions');
    expect(discoverSrc).toContain("prefetchAlternativeTab('series')");
    expect(discoverSrc).toMatch(/prefetchAlternativeTab[\s\S]*safeFetchTrending\(tabToPrefetch/);
  });
});

describe('Phase 4 Fix 2: ExtensionManager single-provider & resilience fixes', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('getStreamForProvider without postLink queries ONLY that single provider (never full getProviderPosts fan-out)', async () => {
    const em = new ExtensionManager();
    em.isInitialized = true;
    em.installedProviders = [
      { value: 'vega', display_name: 'Vega', installed: true },
      { value: 'drive', display_name: 'Drive', installed: true },
    ];
    const fanOutSpy = jest.spyOn(em, 'getProviderPosts');
    const singleSpy = jest.spyOn(em, '_searchSingleProviderPost').mockResolvedValueOnce(null);

    await em.getStreamForProvider('vega', null, { name: 'Inception', year: '2010' }, 'movie');

    expect(singleSpy).toHaveBeenCalledTimes(1);
    expect(fanOutSpy).not.toHaveBeenCalled();
  });

  test('_searchSingleProviderPost stops retrying query variants on timeout/transport failure and trips circuit on ENOTFOUND', async () => {
    const em = new ExtensionManager();
    em.isInitialized = true;
    jest.spyOn(em, 'resolveBaseUrl').mockResolvedValue('https://dead.example');

    const getSearchPostsSpy = jest
      .spyOn(providerManager, 'getSearchPosts')
      .mockRejectedValue(new Error('getaddrinfo ENOTFOUND dead.example'));

    const res1 = await em._searchSingleProviderPost(
      { value: 'deadprov', display_name: 'DeadProv' },
      { name: 'Spider-Man: No Way Home', year: '2021' },
      'movie',
    );
    expect(res1).toBeNull();
    // Should abort after first query variant rather than trying 3 variants!
    expect(getSearchPostsSpy).toHaveBeenCalledTimes(1);

    // Second call within 2 minutes hits deadProviderCache immediately without calling providerManager
    const res2 = await em._searchSingleProviderPost(
      { value: 'deadprov', display_name: 'DeadProv' },
      { name: 'Spider-Man: No Way Home', year: '2021' },
      'movie',
    );
    expect(res2).toBeNull();
    expect(getSearchPostsSpy).toHaveBeenCalledTimes(1);
  });

  test('prefetchProviderModules skips disabled and uninstalled providers', async () => {
    const em = new ExtensionManager();
    em.isInitialized = true;
    em.installedProviders = [
      { value: 'enabledProv', installed: true },
      { value: 'disabledProv', installed: true },
      { value: 'uninstalledProv', installed: false },
    ];
    em.disabledProviders.add('disabledProv');
    const fetched = [];
    jest.spyOn(em, 'getProviderModules').mockImplementation(async (val) => {
      fetched.push(val);
      return null;
    });

    await em.prefetchProviderModules();
    expect(fetched).toEqual(['enabledProv']);
  });

  test('ensureDomainRegistries serves expired AsyncStorage caches immediately (stale-while-revalidate)', async () => {
    const em = new ExtensionManager();
    await AsyncStorage.setItem('@adm_provider_urls_json_v2', JSON.stringify({ Vega: { url: 'https://vega.test' } }));
    await AsyncStorage.setItem('@adm_provider_domains_v2', JSON.stringify({ vega: 'vega.test' }));
    await AsyncStorage.setItem('@adm_provider_urls_json_ts_v2', String(Date.now() - 10 * 3600 * 1000));
    await AsyncStorage.setItem('@adm_provider_domains_ts_v2', String(Date.now() - 10 * 3600 * 1000));

    let resolveNetwork;
    axios.get.mockImplementation(
      () => new Promise((resolve) => { resolveNetwork = resolve; }),
    );

    const registries = await em.ensureDomainRegistries();
    expect(registries.urlsJson.Vega.url).toBe('https://vega.test');
    expect(registries.domains.vega).toBe('vega.test');
    // Settle background promise handle cleanly
    if (resolveNetwork) resolveNetwork({ data: null });
  });

  test('getProviderPosts runs scraper providers without awaiting slow TMDB external_ids lookup', async () => {
    const em = new ExtensionManager();
    em.isInitialized = true;
    em.installedProviders = [{ value: 'vega', display_name: 'Vega', installed: true }];
    jest.spyOn(em, 'ensureDomainRegistries').mockResolvedValue({ urlsJson: {}, domains: {} });
    // Hang TMDB axios call intentionally
    jest.spyOn(em, '_resolveExternalIdsForMeta').mockImplementation(() => new Promise(() => {}));
    const singleSpy = jest.spyOn(em, '_searchSingleProviderPost').mockResolvedValueOnce(null);

    await em.getProviderPosts({ id: 'tt1375666', name: 'Inception' }, 'movie');
    expect(singleSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 4 Fix 3: ProviderManager timeout isolation, factory cache, axios & state', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('executeModule does not run in-process fallback on per-provider timeout', async () => {
    const pm = new ProviderManager();
    jest.spyOn(sandboxBridge, 'invoke').mockRejectedValueOnce(new Error('Provider vega timed out'));
    const inProcSpy = jest.spyOn(pm, 'executeModuleInProcess');

    await expect(pm.executeModule('module.exports = {};', 'vega', 'getStream', {}, null, 'vega-org')).rejects.toThrow(/timed out/i);
    expect(inProcSpy).not.toHaveBeenCalled();
  });

  test('executeModuleInProcess caches compiled factories, rejects 404 in customAxios, and slices arrayBuffer', async () => {
    const { NativeModules } = require('react-native');
    const origNativeHttp = NativeModules.ProviderHttpModule;
    NativeModules.ProviderHttpModule = {
      fetch: jest.fn(async () => ({
        status: 404,
        statusText: 'Not Found',
        url: 'https://example.com/missing',
        headers: [['content-type', 'text/html']],
        bodyBase64: Buffer.from('Not Found', 'utf8').toString('base64'),
        cookies: [],
      })),
    };

    try {
      const pm = new ProviderManager();
      const moduleCode = `
        module.exports = {
          runTest: async function(args) {
            try {
              await args.providerContext.axios.get('https://example.com/missing');
              return { rejected: false };
            } catch (err) {
              return { rejected: true, isAxiosError: Boolean(err.isAxiosError), status: err.response?.status };
            }
          }
        };
      `;
      const f1 = pm._getCompiledFactory(moduleCode);
      const f2 = pm._getCompiledFactory(moduleCode);
      expect(f1).toBe(f2);

      const result = await pm.executeModuleInProcess(moduleCode, 'vega', 'runTest', {}, null, 'vega-org');
      expect(result).toEqual({ rejected: true, isAxiosError: true, status: 404 });

      // Check arrayBuffer slicing in ProviderManager.js source
      const pmSrc = fs.readFileSync(path.join(ROOT, 'src', 'utils', 'ProviderManager.js'), 'utf8');
      expect(pmSrc).toContain('responseBytes.buffer.slice(responseBytes.byteOffset, responseBytes.byteOffset + responseBytes.byteLength)');
      expect(pmSrc).toContain('await ensureJarHydrated(author)');
    } finally {
      NativeModules.ProviderHttpModule = origNativeHttp;
    }
  });
});

describe('Phase 4 Fix 4: ProviderHttpModule.kt OkHttp pool & validating IPv4 DNS', () => {
  const ktSrc = fs.readFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'ProviderHttpModule.kt'),
    'utf8',
  );

  test('uses dedicated baseHttpClient with publicIpv4PreferredDns, ULA fc00::/7 check, and early cancel', () => {
    expect(ktSrc).not.toContain('OkHttpClientProvider.getOkHttpClient()');
    expect(ktSrc).toContain('private val baseHttpClient: OkHttpClient by lazy');
    expect(ktSrc).toContain('.dns(publicIpv4PreferredDns)');
    expect(ktSrc).toContain('ConnectionPool(16, 30, TimeUnit.SECONDS)');
    expect(ktSrc).toContain('DNS_CACHE_TTL_NANOS = 60_000_000_000L');
    expect(ktSrc).toContain('(raw[0].toInt() and 0xFE) == 0xFC');
    expect(ktSrc).toContain('AdmProviderHttp-');
    expect(ktSrc).toContain('ByteArrayOutputStream(initialCapacity)');
    expect(ktSrc.match(/if \(task\.cancelled\.get\(\)\) throw IOException\("Provider request aborted"\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(ktSrc).toContain('baseClientInitialized');
    expect(ktSrc).toContain('if (baseClientInitialized.get())');
  });
});

describe('Diff Review Edge-Case Patches (1-4)', () => {
  const discoverSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens', 'DiscoverScreen.js'), 'utf8');
  const playerSrc = fs.readFileSync(path.join(ROOT, 'src', 'screens', 'PlayerScreen.js'), 'utf8');
  const appNavSrc = fs.readFileSync(path.join(ROOT, 'src', 'navigation', 'AppNavigator.js'), 'utf8');
  const proxyKtSrc = fs.readFileSync(
    path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'LocalStreamProxyModule.kt'),
    'utf8',
  );

  test('DiscoverScreen removes query.trim() guards inside renderHeroBanner and listHeaderComponent', () => {
    const heroMatch = discoverSrc.match(/const renderHeroBanner = \(\) => \{([\s\S]*?)return \(/);
    expect(heroMatch).toBeTruthy();
    expect(heroMatch[1]).not.toContain('query.trim()');

    const headerMatch = discoverSrc.match(/const listHeaderComponent = useMemo\(\(\) => \{([\s\S]*?)\n    \}, \[/);
    expect(headerMatch).toBeTruthy();
    expect(headerMatch[1]).not.toContain('query.trim()');
  });

  test('PlayerScreen rollback preserves currentTime > 2 across all resume seek refs', () => {
    expect(playerSrc).toMatch(/if \(prevSnapshot\.url && prevSnapshot\.currentTime > 2\) \{[\s\S]*pendingResumeTargetRef\.current = prevSnapshot\.currentTime[\s\S]*initialSeekDoneRef\.current = false/);
  });

  test('ExtensionManager.getStreamForProvider merges explicit season/episode into searchMeta, and AppNavigator waits for hydration', async () => {
    const em = new ExtensionManager();
    em.isInitialized = true;
    em.installedProviders = [{ value: 'vega', display_name: 'Vega', installed: true }];
    let passedMeta = null;
    jest.spyOn(em, '_searchSingleProviderPost').mockImplementation(async (_prov, m) => {
      passedMeta = m;
      return null;
    });

    await em.getStreamForProvider('vega', null, { name: 'Dark' }, 'series', 2, 5);
    expect(passedMeta).toMatchObject({ name: 'Dark', season: 2, episode: 5 });

    expect(appNavSrc).toMatch(/if \(cached === null && !isContextReady && initialOnboardingCompleted === null\) \{/);
  });

  test('LocalStreamProxyModule checks remainingEstimate for open-ended tail probes', () => {
    expect(proxyKtSrc).toContain('urlState.totalLength - reqStart');
    expect(proxyKtSrc).toContain('val isLargeStreamRequest = method == "GET" && remainingEstimate >= MIN_PARALLEL_BYTES');
  });
});
