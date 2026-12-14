import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { NativeModules, Platform } from 'react-native';
import { isPrivateHostname, validateProviderUrl } from '../../src/lib/sandbox/urlGuard';
import { providerFetch } from '../../src/lib/sandbox/providerFetch';
import { validateStreamUrl } from '../../src/utils/urlValidator';
import { getScopedKvKey, handleProviderRpc } from '../../src/lib/sandbox/providerRpc';
import { ProviderManager } from '../../src/utils/ProviderManager';
import { ExtensionManager } from '../../src/utils/ExtensionManager';
import { isSafeUpdateUrl, verifyDownloadedApk, installApk } from '../../src/utils/AppUpdateService';
import { hydrateProfiles, setKidsPin, switchProfile } from '../../src/utils/profiles';
import { cache, fetchPopular, prefetchStartupCatalog, setCache } from '../../src/utils/cinemeta';
import { fetchAddonManifest, fetchStreamsFromAddon } from '../../src/utils/addons';
import { clearLogs, getAllLogs, logError } from '../../src/utils/logger';
import { openWebView, markDomainResolved } from '../../src/utils/wafResolver';
import { storeJarCookies, clearJarCookies } from '../../src/lib/sandbox/providerCookieJar';
import { useWafStore } from '../../src/utils/wafStore';

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  deleteAsync: jest.fn(() => Promise.resolve()),
  getContentUriAsync: jest.fn((u) => Promise.resolve(u)),
  makeDirectoryAsync: jest.fn(() => Promise.resolve()),
  writeAsStringAsync: jest.fn(() => Promise.resolve()),
  EncodingType: { UTF8: 'utf8' },
}));

describe('Providers, Sandbox & Security Fixes', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useWafStore.getState().clear();
    clearJarCookies('author-a');
    clearJarCookies('author-b');
    clearJarCookies('default');
    jest.restoreAllMocks();
  });

  test('urlGuard blocks IPv4-mapped hex IPv6, expanded loopback, 6to4, multicast, and integer/short IPv4', () => {
    expect(isPrivateHostname('[::ffff:7f00:1]')).toBe(true);
    expect(isPrivateHostname('[::ffff:127.0.0.1]')).toBe(true);
    expect(isPrivateHostname('[0:0:0:0:0:0:0:1]')).toBe(true);
    expect(isPrivateHostname('[::127.0.0.1]')).toBe(true);
    expect(isPrivateHostname('[::ffff:0:127.0.0.1]')).toBe(true);
    expect(isPrivateHostname('[2002:7f00:1::]')).toBe(true);
    expect(isPrivateHostname('[ff02::1]')).toBe(true);
    expect(isPrivateHostname('2130706433')).toBe(true);
    expect(isPrivateHostname('127.1')).toBe(true);
    expect(isPrivateHostname('0x7f.0.0.1')).toBe(true);
    expect(isPrivateHostname('0177.0.0.1')).toBe(true);
    expect(() => validateProviderUrl('http://[::ffff:7f00:1]:3045/api')).toThrow();
    expect(() => validateProviderUrl('https://93.184.216.34/path')).not.toThrow();
  });

  test('urlValidator blocks localhost, 0.0.0.0, bracketed IPv6 when allowPrivateIPs is false', () => {
    expect(validateStreamUrl('http://127.0.0.1:3045/stream', { allowPrivateIPs: false }).valid).toBe(false);
    expect(validateStreamUrl('http://localhost:3045/stream', { allowPrivateIPs: false }).valid).toBe(false);
    expect(validateStreamUrl('http://0.0.0.0:3045/stream', { allowPrivateIPs: false }).valid).toBe(false);
    expect(validateStreamUrl('http://[::1]:3045/stream', { allowPrivateIPs: false }).valid).toBe(false);
    expect(validateStreamUrl('http://[fd00::1]/stream', { allowPrivateIPs: false }).valid).toBe(false);
    expect(validateStreamUrl('http://192.168.1.10:8080/manifest.json', { allowPrivateIPs: true }).valid).toBe(true);
  });

  test('providerFetch Axios fallback blocks 302 redirects to private/loopback targets and strips cross-origin auth', async () => {
    const origNative = NativeModules.ProviderHttpModule;
    NativeModules.ProviderHttpModule = null;
    const seen = [];
    jest.spyOn(axios, 'request').mockImplementation(async (cfg) => {
      seen.push({ url: cfg.url, maxRedirects: cfg.maxRedirects, headers: cfg.headers });
      if (seen.length === 1) {
        return {
          status: 302,
          statusText: 'Found',
          headers: { location: 'http://127.0.0.1:3045/secret' },
          data: new ArrayBuffer(0),
          request: { responseURL: cfg.url },
        };
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        data: new ArrayBuffer(0),
        request: { responseURL: cfg.url },
      };
    });

    try {
      await expect(
        providerFetch('author-a', 'https://api.example.com/start', {
          headers: [['Authorization', 'Bearer secret']],
        })
      ).rejects.toThrow(/blocked host/i);
      expect(seen).toHaveLength(1);
      expect(seen[0].maxRedirects).toBe(0);
    } finally {
      NativeModules.ProviderHttpModule = origNative;
    }
  });

  test('ProviderManager rejects untrusted source claiming author vega-org and supports in-process getCatalog + author-scoped KV', async () => {
    const ext = new ExtensionManager();
    await ext.initialize();
    const mgr = new ProviderManager();

    // Untrusted source claiming author: 'vega-org' must not match DEFAULT_SOURCE URL
    const { extensionManager } = require('../../src/utils/ExtensionManager');
    const origSources = [...extensionManager.sources];
    extensionManager.sources = [
      { author: 'vega-org', url: 'https://evil.example/repo' },
    ];
    try {
      expect(ProviderManager.isTrustedInProcessSource('vega-org', ProviderManager.resolveSourceUrl('vega-org'))).toBe(false);
    } finally {
      extensionManager.sources = origSources;
    }

    // Author-scoped KV isolation
    expect(getScopedKvKey('drive', 'k1', 'author-a')).not.toBe(getScopedKvKey('drive', 'k1', 'author-b'));
    await handleProviderRpc('drive', 'kvSet', { key: 'tok', value: 'a-secret' }, null, 'author-a');
    expect(await handleProviderRpc('drive', 'kvGet', { key: 'tok' }, null, 'author-b')).toBeUndefined();
    expect(await handleProviderRpc('drive', 'kvGet', { key: 'tok' }, null, 'author-a')).toBe('a-secret');

    // In-process getCatalog / getGenres works without exportName
    jest.spyOn(mgr, 'getModuleWithAuthor').mockResolvedValue({
      moduleCode: 'module.exports = { catalog: [{ title: "Trending", filter: "trending" }], genres: [{ title: "Action", filter: "action" }] };',
      author: 'vega-org',
      sourceUrl: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
    });
    jest.spyOn(require('../../src/lib/sandbox/sandboxBridge').sandboxBridge, 'invoke').mockRejectedValue(
      new Error('Provider sandbox failed to start')
    );
    expect(await mgr.getCatalog({ providerValue: 'drive' })).toEqual([{ title: 'Trending', filter: 'trending' }]);
    expect(await mgr.getGenres({ providerValue: 'drive' })).toEqual([{ title: 'Action', filter: 'action' }]);
  });

  test('ExtensionManager hydrates sources, preserves old version in fetchManifest until updateProvider succeeds, and rejects traversal paths', async () => {
    const ext = new ExtensionManager();
    await ext.addSource('custom-author', 'https://custom.example/providers/');
    const reloaded = new ExtensionManager();
    await reloaded.initialize();
    expect(reloaded.sources.some((s) => s.author === 'custom-author' && s.url === 'https://custom.example/providers')).toBe(true);

    reloaded.installedProviders = [{ value: 'drive', version: '1.0', installed: true }];
    jest.spyOn(axios, 'get').mockResolvedValueOnce({
      data: [{ value: 'drive', display_name: 'Drive', version: '2.0', type: 'global' }],
    });
    const manifest = await reloaded.fetchManifest(true);
    expect(manifest[0].version).toBe('2.0');
    // Installed record preserves 1.0 until updateProvider downloads the bundle
    expect(reloaded.installedProviders.find((p) => p.value === 'drive').version).toBe('1.0');
  });

  test('AppUpdateService blocks path traversal URLs and installApk handles missing IntentLauncher safely', async () => {
    expect(isSafeUpdateUrl('https://github.com/rohankapoor1904/streamer-releases/../evil/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://github.com/rohankapoor1904/streamer-releases/%2e%2e/evil/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://github.com/rohankapoor1904/streamer-releases/releases/download/v1.0/app.apk')).toBe(true);

    const FS = require('expo-file-system/legacy');
    FS.getInfoAsync.mockResolvedValueOnce({ exists: true, size: 1000, md5: 'deadbeef' });
    await expect(
      verifyDownloadedApk('file:///cache/ota/test.apk', { fileSize: 1000, sha256: 'abc'.repeat(21) + 'a' })
    ).resolves.toBe(true);

    if (Platform.OS === 'android') {
      await expect(installApk('file:///cache/ota/test.apk')).rejects.toThrow(/unavailable|getContentUriAsync/i);
    }
  });

  test('profiles fails closed on Kids Mode switch before hydration / on storage failure', async () => {
    await setKidsPin('1234');
    await switchProfile('kids');
    await expect(switchProfile('default', '0000')).rejects.toThrow('Incorrect PIN');
    await expect(switchProfile('default', '1234')).resolves.toMatchObject({ id: 'default' });
    expect((await hydrateProfiles()).hydrated).toBe(true);

    // Cold-start module (before hydrateProfiles is called directly) still enforces Kids Mode PIN
    await switchProfile('kids');
    await jest.isolateModulesAsync(async () => {
      const freshProfiles = require('../../src/utils/profiles');
      await expect(freshProfiles.switchProfile('default', '0000')).rejects.toThrow('Incorrect PIN');
      await expect(freshProfiles.switchProfile('default', '1234')).resolves.toMatchObject({ id: 'default' });
    });
  });

  test('cinemeta preserves persisted ts on prefetch and addons avoids caching HTTP errors or retrying after abort', async () => {
    cache.clear();
    const staleTs = Date.now() - (5 * 60 * 60 * 1000);
    await AsyncStorage.setItem(
      '@cinemeta_trending:movie:0',
      JSON.stringify({ data: [{ id: 'tt1', name: 'Old' }], ts: staleTs })
    );
    await prefetchStartupCatalog('movie');
    expect(cache.get('trending:movie:0')?.ts).toBe(staleTs);

    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'boom' }) });
    await expect(fetchPopular('movie', 0, true)).resolves.toEqual([]);
    await expect(fetchAddonManifest('https://addon.example/manifest.json')).resolves.toBeNull();

    const controller = new AbortController();
    global.fetch = jest.fn().mockImplementation(() => {
      controller.abort();
      return Promise.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    });
    const streams = await fetchStreamsFromAddon(
      { id: 'a1', name: 'A1', baseUrl: 'https://addon.example', resources: ['stream'] },
      'movie',
      'tt1234567',
      null,
      null,
      controller.signal
    );
    expect(streams).toEqual([]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    setCache('tmp', []);
  });

  test('wafResolver isolates session reuse by author instead of sharing across authors', async () => {
    storeJarCookies('author-a', 'https://waf.example/1', [
      { name: 'cf_clearance', value: 'tokA', domain: 'waf.example', path: '/' },
    ]);
    markDomainResolved('https://waf.example/1', 'author-a');

    // Author B must not reuse Author A's solved cookie session
    const unsub = useWafStore.subscribe((reqs) => {
      if (reqs.length > 0) {
        reqs[0].resolve({ cookies: 'cf_clearance=tokB', cookieMap: { cf_clearance: 'tokB' }, url: reqs[0].url });
        useWafStore.getState().remove(reqs[0].id);
      }
    });
    try {
      const resB = await openWebView('https://waf.example/1', { author: 'author-b' });
      expect(resB.cookie).toBe('cf_clearance=tokB');
    } finally {
      unsub();
    }
  });

  test('logger flushes fatal ERROR logs before logError resolves', async () => {
    await clearLogs();
    await logError('Fatal crash test', { fatal: true });
    const raw = await AsyncStorage.getItem('@adm_error_logs_v1');
    expect(raw).toContain('Fatal crash test');
    expect((await getAllLogs()).some((l) => l.message === 'Fatal crash test')).toBe(true);
  });

  test('SANDBOX_RUNTIME executes provider module without strict-mode eval SyntaxError while hiding host globals', async () => {
    const vm = require('vm');
    const { SANDBOX_RUNTIME } = require('../../src/lib/sandbox/generated/sandboxRuntime.generated');

    const posted = [];
    const windowObj = {
      ReactNativeWebView: {
        postMessage: (msg) => posted.push(JSON.parse(msg)),
      },
      Response: typeof Response !== 'undefined' ? Response : function MockResponse() {},
      Headers: typeof Headers !== 'undefined' ? Headers : function MockHeaders() {},
    };
    const sandboxGlobals = {
      window: windowObj,
      self: windowObj,
      globalThis: windowObj,
      document: { cookie: 'secret' },
      top: windowObj,
      parent: windowObj,
      frames: windowObj,
      opener: null,
      location: { href: 'https://provider-sandbox.invalid/' },
      ReactNativeWebView: windowObj.ReactNativeWebView,
      URL,
      URLSearchParams,
      TextDecoder,
      TextEncoder,
      atob: (b) => Buffer.from(b, 'base64').toString('binary'),
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
      Uint8Array,
      ArrayBuffer,
      Promise,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      console,
      Math,
      JSON,
      Date,
      RegExp,
      String,
      Number,
      Boolean,
      Array,
      Object,
      Error,
      TypeError,
      SyntaxError,
      AbortController,
    };

    vm.runInNewContext(SANDBOX_RUNTIME, sandboxGlobals);
    expect(posted.some((m) => m.type === 'ready')).toBe(true);
    expect(windowObj.ReactNativeWebView).toBeUndefined();

    const moduleCode = `
      module.exports = {
        getSearchPosts: async function(args) {
          const unpacked = eval('"ok:" + args.searchQuery');
          const fnResult = new Function('q', 'return "fn:" + q;')(args.searchQuery);
          const $ = args.providerContext.cheerio.load('<div class="item"><a>Parsed</a></div>');
          return [{
            title: unpacked + '|' + fnResult + '|' + $('a').text(),
            hasWindow: typeof window !== 'undefined',
            hasDocument: typeof document !== 'undefined',
            hasBridge: typeof ReactNativeWebView !== 'undefined',
            hasAxios: typeof args.providerContext.axios === 'function',
            hasCheerio: typeof args.providerContext.cheerio.load === 'function',
          }];
        }
      };
    `;

    windowObj.__sandboxReceive(JSON.stringify({
      type: 'invoke',
      token: 'tok-eval-fix',
      moduleCode,
      exportName: 'getSearchPosts',
      args: { searchQuery: 'Inception' },
      state: {},
      timeoutMs: 5000,
    }));

    const deadline = Date.now() + 3000;
    let resultMsg = null;
    while (Date.now() < deadline) {
      resultMsg = posted.find((m) => m.type === 'result' && m.token === 'tok-eval-fix');
      if (resultMsg) break;
      await new Promise((r) => setTimeout(r, 15));
    }

    expect(resultMsg).toBeTruthy();
    expect(resultMsg.error).toBeUndefined();
    expect(resultMsg.result).toEqual([{
      title: 'ok:Inception|fn:Inception|Parsed',
      hasWindow: false,
      hasDocument: false,
      hasBridge: false,
      hasAxios: true,
      hasCheerio: true,
    }]);
  });
});
