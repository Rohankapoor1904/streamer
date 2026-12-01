import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { NativeModules, Platform } from 'react-native';
import {
  clearJarCookies,
  getJarCookieMap,
  isPublicSuffix,
  splitSetCookie,
  storeSetCookies,
} from '../../src/lib/sandbox/providerCookieJar';
import { providerFetch } from '../../src/lib/sandbox/providerFetch';
import { DomainRateLimiter } from '../../src/lib/sandbox/rateLimiter';
import {
  MAX_RESPONSE_BYTES,
  PROVIDER_FETCH_MAX_BYTES,
  SANDBOX_INVOKE_TIMEOUT_MS,
} from '../../src/lib/sandbox/protocol';
import { base64ToBytes, bytesToBase64 } from '../../src/lib/sandbox/base64';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import * as urlGuard from '../../src/lib/sandbox/urlGuard';
import { useWafStore } from '../../src/utils/wafStore';
import {
  clearLogs,
  getAllLogs,
  logWarning,
  redactSensitiveData,
} from '../../src/utils/logger';
import { checkForAppUpdates } from '../../src/utils/AppUpdateService';
import {
  markGatewayReady,
  resetGatewayReady,
  startGatewayHealthPolling,
  waitForGatewayReady,
} from '../../src/utils/GatewayReady';
import { extensionManager } from '../../src/utils/ExtensionManager';

describe('Security, Sandbox, and Reliability Hardening (14 issues)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useWafStore.getState().clear();
    clearJarCookies('author-a');
    clearJarCookies('default');
  });

  describe('1. Cookie jar prevents public-suffix squatting', () => {
    test('identifies single-label, ccTLD SLDs, and multi-tenant suffixes as public suffixes', () => {
      expect(isPublicSuffix('com')).toBe(true);
      expect(isPublicSuffix('io')).toBe(true);
      expect(isPublicSuffix('co.uk')).toBe(true);
      expect(isPublicSuffix('github.io')).toBe(true);
      expect(isPublicSuffix('127.0.0.1')).toBe(true);
      expect(isPublicSuffix('evil.com')).toBe(false);
      expect(isPublicSuffix('evil.co.uk')).toBe(false);
    });

    test('rejects Set-Cookie with Domain=com or Domain=co.uk', () => {
      storeSetCookies('author-a', 'https://evil.com/login', ['sid=stolen; Domain=com; Path=/']);
      storeSetCookies('author-a', 'https://evil.co.uk/login', ['sid2=stolen; Domain=co.uk; Path=/']);
      expect(getJarCookieMap('author-a', 'https://bank.com/')).toEqual({});
      expect(getJarCookieMap('author-a', 'https://bank.co.uk/')).toEqual({});

      // Valid domain cookie still works for its own subdomains only
      storeSetCookies('author-a', 'https://sub.site.co.uk/login', ['ok=1; Domain=site.co.uk; Path=/']);
      expect(getJarCookieMap('author-a', 'https://api.site.co.uk/')).toEqual({ ok: '1' });
      expect(getJarCookieMap('author-a', 'https://other.co.uk/')).toEqual({});
    });
  });

  describe('2 & 4. providerFetch redirect credential stripping & signature detection', () => {
    const origNativeHttp = NativeModules.ProviderHttpModule;

    afterEach(() => {
      NativeModules.ProviderHttpModule = origNativeHttp;
    });

    test('strips Authorization header on HTTPS -> HTTP downgrade redirect and port change', async () => {
      const seenCalls = [];
      NativeModules.ProviderHttpModule = {
        fetch: jest.fn(async (url, opts) => {
          seenCalls.push({ url, headers: Object.fromEntries(opts.headers) });
          if (seenCalls.length === 1) {
            return {
              status: 302,
              statusText: 'Found',
              url,
              headers: [['Location', 'http://api.example.com/target']],
              cookies: [['https://api.example.com/start', 'sec=1; Secure; Path=/']],
              bodyBase64: '',
            };
          }
          return {
            status: 200,
            statusText: 'OK',
            url,
            headers: [],
            cookies: [],
            bodyBase64: bytesToBase64(new Uint8Array([111, 107])),
          };
        }),
        cancel: jest.fn(),
      };

      const res = await providerFetch('author-a', 'https://api.example.com/start', {
        headers: [['Authorization', 'Bearer super-secret']],
      });
      expect(res.status).toBe(200);
      expect(seenCalls).toHaveLength(2);
      expect(seenCalls[0].headers.Authorization).toBe('Bearer super-secret');
      // Downgrade to HTTP must strip Authorization and NOT leak Secure cookie
      expect(seenCalls[1].headers.Authorization).toBeUndefined();
      expect(seenCalls[1].headers.authorization).toBeUndefined();
      expect(seenCalls[1].headers.Cookie).toBeUndefined();
    });

    test('does not mis-detect 2/3-arg (url, initWithHostname) call as (author, url)', async () => {
      const seenCalls = [];
      NativeModules.ProviderHttpModule = {
        fetch: jest.fn(async (url, opts) => {
          seenCalls.push({ url, opts });
          return {
            status: 200,
            statusText: 'OK',
            url,
            headers: [],
            cookies: [],
            bodyBase64: '',
          };
        }),
        cancel: jest.fn(),
      };

      await providerFetch('https://provider.example.com/list', {
        hostname: 'provider.example.com',
        method: 'GET',
      });
      expect(seenCalls).toHaveLength(1);
      expect(seenCalls[0].url).toBe('https://provider.example.com/list');
    });
  });

  describe('3. splitSetCookie preserves Expires dates across combined headers', () => {
    test('keeps Wed, date intact and splits real adjacent cookies', () => {
      const combined =
        'a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=2; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/, c="v,x=1"; HttpOnly';
      expect(splitSetCookie(combined)).toEqual([
        'a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/',
        'b=2; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/',
        'c="v,x=1"; HttpOnly',
      ]);
    });
  });

  describe('5. Rate limiter avoids idle pump spin and prunes idle host buckets', () => {
    test('does not schedule pump when no waiters exist and prunes released idle buckets', async () => {
      const limiter = new DomainRateLimiter({ requestsPerSecond: 20, burst: 2 });
      const release = await limiter.acquire('sub.example.com');
      expect(limiter.hosts.size).toBe(1);
      expect(limiter.pumpScheduled).toBe(false);
      release();
      // Idle bucket below burst? Token is 1 < burst(2) right after acquire, so wait until pump/refill or reset:
      limiter.schedulePump();
      expect(limiter.pumpScheduled).toBe(false);
      // Simulate full refill and pump cleanup
      const entry = limiter.hosts.get('example.com');
      entry.lastRefillAt = Date.now() - 5000;
      limiter.pump();
      expect(limiter.hosts.size).toBe(0);
      expect(limiter.pumpScheduled).toBe(false);
      limiter.reset();
    });
  });

  describe('6. wafStore.remove settles removed request and unblocks queue', () => {
    test('rejects unsettled request on remove(id) so caller promise does not hang', async () => {
      const p = new Promise((resolve, reject) => {
        const id = useWafStore.getState().enqueue({ url: 'https://cf.example.com', resolve, reject });
        expect(useWafStore.getState().requests).toHaveLength(1);
        useWafStore.getState().remove(id);
      });
      await expect(p).rejects.toThrow('WAF_REQUEST_REMOVED');
      expect(useWafStore.getState().requests).toHaveLength(0);

      // Next request can enqueue cleanly without hitting WAF_CONCURRENT_DIALOG_DROPPED
      let nextId = -1;
      const p2 = new Promise((resolve, reject) => {
        nextId = useWafStore.getState().enqueue({ url: 'https://cf.example.com/2', resolve, reject });
        resolve({ ok: true });
      });
      expect(nextId).toBeGreaterThan(0);
      await expect(p2).resolves.toEqual({ ok: true });
      useWafStore.getState().remove(nextId);
    });
  });

  describe('7 & 8. logger clearLogs cancels pending debounce and redacts auth headers', () => {
    test('clearLogs cancels pending debounced warning save', async () => {
      jest.useFakeTimers();
      await clearLogs();
      await logWarning('transient warning', { step: 1 });
      await clearLogs();

      jest.advanceTimersByTime(1500);
      await Promise.resolve();
      await Promise.resolve();
      jest.useRealTimers();

      const raw = await AsyncStorage.getItem('@adm_error_logs_v1');
      expect(raw).toBeNull();
      expect(await getAllLogs()).toEqual([]);
    });

    test('redactSensitiveData redacts Authorization, Proxy-Authorization, x-api-key, and Bearer tokens', () => {
      const cleaned = redactSensitiveData({
        headers: {
          Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret',
          'Proxy-Authorization': 'Basic dXNlcjpwYXNz',
          'x-api-key': 'ak_live_123456',
          Accept: 'application/json',
        },
        message: 'Failed with Bearer abc.def.ghi',
      });
      expect(cleaned.headers.Authorization).toBe('[REDACTED]');
      expect(cleaned.headers['Proxy-Authorization']).toBe('[REDACTED]');
      expect(cleaned.headers['x-api-key']).toBe('[REDACTED]');
      expect(cleaned.headers.Accept).toBe('application/json');
      expect(cleaned.message).toBe('Failed with Bearer [REDACTED]');
    });
  });

  describe('9 & 13. Sandbox timeouts and bounded 10MB response cap', () => {
    test('caps invoke timeout at 45s and response size at 10MB', () => {
      expect(SANDBOX_INVOKE_TIMEOUT_MS).toBe(45_000);
      expect(MAX_RESPONSE_BYTES).toBe(10 * 1024 * 1024);
      expect(PROVIDER_FETCH_MAX_BYTES).toBe(10 * 1024 * 1024);
    });

    test('ready timer rejects pending invokes in 10s when sandbox does not become ready', async () => {
      jest.useFakeTimers();
      sandboxBridge.unregister();
      sandboxBridge.register(() => {}, () => {});
      const pending = sandboxBridge.invoke({
        moduleCode: 'module.exports = {};',
        providerValue: 'slow',
        exportName: 'getPosts',
        args: {},
      });
      jest.advanceTimersByTime(10_000);
      await expect(pending).rejects.toThrow('Provider sandbox failed to start');
      sandboxBridge.unregister();
      jest.useRealTimers();
    });

    test('base64ToBytes decodes clean and whitespace-containing base64 accurately', () => {
      const orig = new Uint8Array([72, 101, 108, 108, 111, 33]);
      const b64 = bytesToBase64(orig);
      expect(Array.from(base64ToBytes(b64))).toEqual(Array.from(orig));
      expect(Array.from(base64ToBytes(` ${b64}\n`))).toEqual(Array.from(orig));
    });
  });

  describe('10. AppUpdateService skips update when device ABI has no matching APK', () => {
    let constantsSpy;

    afterEach(() => {
      constantsSpy?.mockRestore?.();
    });

    test('returns null instead of falling back to top-level arm64 download_url', async () => {
      constantsSpy = jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ SupportedABIs: ['armeabi-v7a'] });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          update_available: true,
          version: '9.9.9',
          version_code: 9999,
          download_url: 'https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=arm64-v8a',
          files: {
            'arm64-v8a': {
              fallback_url: 'https://github.com/Rohankapoor1904/streamer-releases/releases/download/v9.9.9/app-arm64.apk',
              size: 50000000,
            },
          },
        }),
      });

      const update = await checkForAppUpdates({ force: true });
      expect(update).toBeNull();
    });
  });

  describe('11. GatewayReady waitForGatewayReady keeps polling past 20s', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      resetGatewayReady();
      global.fetch = jest.fn();
    });

    afterEach(() => {
      resetGatewayReady();
      jest.useRealTimers();
      delete global.fetch;
    });

    test('resolves true when gateway becomes healthy at 22s inside 25s wait window', async () => {
      let elapsedMs = 0;
      global.fetch.mockImplementation(async () => {
        if (elapsedMs >= 22_000) {
          return { ok: true };
        }
        throw new Error('ECONNREFUSED');
      });

      startGatewayHealthPolling('127.0.0.1', 3045, 800);
      const waitPromise = waitForGatewayReady(25_000);

      for (let i = 0; i < 29; i += 1) {
        jest.advanceTimersByTime(800);
        elapsedMs += 800;
        await Promise.resolve();
        await Promise.resolve();
      }

      await expect(waitPromise).resolves.toBe(true);
      markGatewayReady();
    });
  });

  describe('12. ExtensionManager preserves user disabled/enabled provider overrides on manifest sync', () => {
    let getSpy;

    afterEach(() => {
      getSpy?.mockRestore?.();
    });

    test('syncManifestProviders does not re-enable user-disabled providers', async () => {
      extensionManager.isInitialized = false;
      extensionManager.userOverrides.clear();
      extensionManager.disabledProviders.clear();
      await extensionManager.initialize();

      await extensionManager.toggleProvider('vega', false);
      expect(extensionManager.isProviderDisabled('vega')).toBe(true);

      getSpy = jest.spyOn(axios, 'get').mockResolvedValue({
        data: [
          { value: 'vega', display_name: 'VMovies', version: '2.53', disabled: false, type: 'global' },
          { value: '1cinevood', display_name: 'Cinewood', version: '1.39', disabled: true, type: 'global' },
        ],
      });

      await extensionManager.syncManifestProviders(true);
      expect(extensionManager.isProviderDisabled('vega')).toBe(true);
      expect(extensionManager.isProviderDisabled('1cinevood')).toBe(true);
    });
  });

  describe('14. Dead unsafe helpers removed from urlGuard', () => {
    test('isSameSite and isSafeExternalUrl are no longer exported', () => {
      expect(urlGuard.isSameSite).toBeUndefined();
      expect(urlGuard.isSafeExternalUrl).toBeUndefined();
    });
  });
});
