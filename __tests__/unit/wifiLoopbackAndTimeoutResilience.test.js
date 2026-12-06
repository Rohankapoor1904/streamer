import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolvePlayableUrl, GATEWAY_HOST_KEY } from '../../src/screens/player/playerHelpers';
import { ProviderManager } from '../../src/utils/ProviderManager';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import { fetchStreamsFromAddon } from '../../src/utils/addons';
import { openWebView } from '../../src/utils/wafResolver';
import { useWafStore } from '../../src/utils/wafStore';
import { SANDBOX_RUNTIME } from '../../src/lib/sandbox/generated/sandboxRuntime.generated';

describe('Wi-Fi loopback preservation & network timeout resilience', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('resolvePlayableUrl does not double-port 127.0.0.1:3045 or rewrite to Wi-Fi IP', async () => {
    const raw = 'http://127.0.0.1:3045/api/stream?infoHash=abcdef0123456789abcdef0123456789abcdef01';

    // When App.js stores '127.0.0.1:3045', resolvePlayableUrl must keep valid single port.
    await AsyncStorage.setItem(GATEWAY_HOST_KEY, '127.0.0.1:3045');
    await expect(resolvePlayableUrl(raw)).resolves.toBe(raw);

    // When unset, keep loopback URL instead of rewriting to Wi-Fi IP.
    await AsyncStorage.removeItem(GATEWAY_HOST_KEY);
    await expect(resolvePlayableUrl(raw)).resolves.toBe(raw);

    // Custom port override still works cleanly without duplicating ports.
    await AsyncStorage.setItem(GATEWAY_HOST_KEY, 'localhost:3046');
    await expect(resolvePlayableUrl(raw)).resolves.toBe(
      'http://localhost:3046/api/stream?infoHash=abcdef0123456789abcdef0123456789abcdef01',
    );
  });

  test('ProviderManager does not re-run network ETIMEDOUT failures in-process', async () => {
    const manager = new ProviderManager();
    const prevReady = sandboxBridge.ready;
    sandboxBridge.ready = true;

    const invokeSpy = jest
      .spyOn(sandboxBridge, 'invoke')
      .mockRejectedValueOnce(
        new Error(
          'Drive stream failed: HubCloud extract https://hubcloud.ist/drive/x failed: failed to connect to hubcloud.ist/13.127.247.216 (port 443) from /192.168.1.15 (port 43928) after 30000ms: isConnected failed: ETIMEDOUT (Connection timed out)',
        ),
      );
    const inProcessSpy = jest.spyOn(manager, 'executeModuleInProcess');

    try {
      await expect(
        manager.executeModule('module.exports = {};', 'drive', 'getStream', {}, null, 'vega-org'),
      ).rejects.toThrow(/ETIMEDOUT/);
      expect(invokeSpy).toHaveBeenCalledTimes(1);
      expect(inProcessSpy).not.toHaveBeenCalled();
    } finally {
      sandboxBridge.ready = prevReady;
    }
  });

  test('ProviderManager does NOT fall back to in-process on per-provider timeouts, only on sandbox infra failures', async () => {
    const manager = new ProviderManager();
    const prevReady = sandboxBridge.ready;
    sandboxBridge.ready = true;

    jest.spyOn(sandboxBridge, 'invoke').mockRejectedValueOnce(new Error('Provider drive timed out'));
    const inProcessSpy = jest.spyOn(manager, 'executeModuleInProcess');

    try {
      await expect(
        manager.executeModule('module.exports = {};', 'drive', 'getStream', {}, null, 'vega-org'),
      ).rejects.toThrow(/timed out/i);
      expect(inProcessSpy).not.toHaveBeenCalled();

      jest.spyOn(sandboxBridge, 'invoke').mockRejectedValueOnce(new Error('Provider sandbox is unavailable'));
      inProcessSpy.mockResolvedValueOnce([{ server: 'OK', link: 'https://example.com/v.mp4' }]);
      const fallbackResult = await manager.executeModule('module.exports = {};', 'drive', 'getStream', {}, null, 'vega-org');
      expect(inProcessSpy).toHaveBeenCalledTimes(1);
      expect(fallbackResult).toHaveLength(1);
    } finally {
      sandboxBridge.ready = prevReady;
    }
  });

  test('fetchStreamsFromAddon retries once after HTTP 429 rate limit', async () => {
    const origFetch = global.fetch;
    let calls = 0;
    global.fetch = jest.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          headers: { get: () => '0' },
          json: async () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          streams: [{ name: 'Torrentio', title: 'Movie 1080p', infoHash: '0123456789abcdef0123456789abcdef01234567' }],
        }),
      };
    });

    try {
      const streams = await fetchStreamsFromAddon(
        { id: 'test.429', name: 'TestAddon', baseUrl: 'https://torrentio.strem.fun', resources: ['stream'] },
        'movie',
        'tt0000429',
      );
      expect(calls).toBe(2);
      expect(streams).toHaveLength(1);
      expect(streams[0].infoHash).toBe('0123456789abcdef0123456789abcdef01234567');
    } finally {
      global.fetch = origFetch;
    }
  });

  test('providerContext exposes Aes.sha1 in both in-process runner and sandbox bundle', async () => {
    expect(SANDBOX_RUNTIME).toContain('sha1');
    const manager = new ProviderManager();
    const res = await manager.executeModuleInProcess(
      `module.exports = {
        checkAes: async function(args) {
          const { Aes } = args.providerContext;
          const hash = await Aes.sha1('primewire-test');
          return { hasSha1: typeof Aes?.sha1 === 'function', hash };
        }
      };`,
      'primewire',
      'checkAes',
      {},
    );
    expect(res.hasSha1).toBe(true);
    expect(typeof res.hash).toBe('string');
    expect(res.hash.length).toBeGreaterThan(0);
  });

  test('openWebView serializes concurrent WAF requests instead of throwing WAF_DIALOG_BUSY', async () => {
    useWafStore.getState().clear();
    const seenUrls = [];
    const unsub = useWafStore.subscribe((reqs) => {
      if (reqs.length > 0) {
        const req = reqs[0];
        seenUrls.push(req.url);
        setTimeout(() => {
          req.resolve({ cookies: 'cf_clearance=ok', url: req.url });
          useWafStore.getState().remove(req.id);
        }, 5);
      }
    });

    try {
      const [r1, r2] = await Promise.all([
        openWebView('https://site-a.example/search'),
        openWebView('https://site-b.example/search'),
      ]);
      expect(r1.cookie).toBe('cf_clearance=ok');
      expect(r2.cookie).toBe('cf_clearance=ok');
      expect(seenUrls).toEqual(['https://site-a.example/search', 'https://site-b.example/search']);
    } finally {
      unsub();
      useWafStore.getState().clear();
    }
  });

  test('ProviderManager does not log console.error for 404, DNS host errors, or WAF_DIALOG_BUSY', async () => {
    const manager = new ProviderManager();
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const prevReady = sandboxBridge.ready;
    sandboxBridge.ready = true;

    try {
      jest.spyOn(sandboxBridge, 'invoke')
        .mockRejectedValueOnce(new Error('World4u search posts failed: HTTP 404'))
        .mockRejectedValueOnce(new Error('AnimeTsu search posts failed: Unable to resolve host "animetsu.net"'))
        .mockRejectedValueOnce(new Error('ZeeFliz search posts failed: WAF_DIALOG_BUSY'));

      await expect(manager.executeModule('module.exports={};', 'world4u', 'getSearchPosts', {})).rejects.toThrow();
      // Exercise getSearchPosts catch logging directly:
      jest.spyOn(manager, 'getModule').mockResolvedValue('module.exports={};');
      jest.spyOn(manager, 'executeModule')
        .mockRejectedValueOnce(new Error('World4u search posts failed: HTTP 404'))
        .mockRejectedValueOnce(new Error('AnimeTsu search posts failed: Unable to resolve host "animetsu.net"'))
        .mockRejectedValueOnce(new Error('ZeeFliz search posts failed: WAF_DIALOG_BUSY'));

      await expect(manager.getSearchPosts({ searchQuery: 'x', providerValue: 'world4u' })).rejects.toThrow(/404/);
      await expect(manager.getSearchPosts({ searchQuery: 'x', providerValue: 'animetsu' })).rejects.toThrow(/Unable to resolve/);
      await expect(manager.getSearchPosts({ searchQuery: 'x', providerValue: 'zeefliz' })).rejects.toThrow(/WAF_DIALOG_BUSY/);

      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      sandboxBridge.ready = prevReady;
    }
  });
});

