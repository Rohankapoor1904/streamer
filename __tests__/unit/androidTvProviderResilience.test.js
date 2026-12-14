import React from 'react';
import renderer from 'react-test-renderer';
import ProviderSandboxHost from '../../src/components/ProviderSandboxHost';
import { ProviderManager } from '../../src/utils/ProviderManager';
import { ExtensionManager, DEFAULT_MANIFEST } from '../../src/utils/ExtensionManager';
import { sandboxBridge } from '../../src/lib/sandbox/sandboxBridge';
import AsyncStorage from '@react-native-async-storage/async-storage';

describe('Android TV Provider Resilience & In-Process Fallback', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  test('ProviderSandboxHost renders with software layer, 1x1 dimensions, DOM storage, and wide whitelist', () => {
    let tree;
    renderer.act(() => {
      tree = renderer.create(<ProviderSandboxHost />);
    });
    const json = tree.toJSON();
    expect(json).toBeDefined();

    // Verify container styling has non-zero layout dimensions offscreen
    expect(json.props.style.width).toBe(1);
    expect(json.props.style.height).toBe(1);
    expect(json.props.style.opacity).toBe(0.01);
    expect(json.props.style.position).toBe('absolute');

    // Find the WebView child
    const webView = json.children && json.children[0];
    expect(webView).toBeDefined();
    expect(webView.props.androidLayerType).toBe('software');
    expect(webView.props.domStorageEnabled).toBe(true);
    expect(webView.props.javaScriptEnabled).toBe(true);
    expect(webView.props.originWhitelist).toEqual(['*']);
    expect(webView.props.style).toEqual({ width: 1, height: 1 });

    // Verify CSP inside html source includes child-src and worker-src with blob:
    const htmlSource = webView.props.source?.html || '';
    expect(htmlSource).toContain("child-src blob: data: self *");
    expect(htmlSource).toContain("worker-src blob: data: self *");

    // Verify onShouldStartLoadWithRequest allows sandbox origin and about:blank, and blocks data: CSP bypass navigations
    const shouldLoad = webView.props.onShouldStartLoadWithRequest;
    expect(shouldLoad({ url: 'about:blank' })).toBe(true);
    expect(shouldLoad({ url: 'https://provider-sandbox.invalid/' })).toBe(true);
    expect(shouldLoad({ url: 'https://provider-sandbox.invalid.evil.com/' })).toBe(false);
    expect(shouldLoad({ url: 'data:text/html;charset=utf-8,<html></html>' })).toBe(false);
  });

  test('ProviderManager executeModule falls back to in-process runner when sandbox fails', async () => {
    const manager = new ProviderManager();

    // Mock sandboxBridge.invoke to reject with a sandbox startup error
    const spy = jest.spyOn(sandboxBridge, 'invoke').mockRejectedValueOnce(
      new Error('Provider sandbox failed to start')
    );

    const testModule = `
      module.exports = {
        getSearchPosts: async function(args) {
          return [
            {
              title: 'Test Movie (2024)',
              link: 'https://example.com/movie-1',
              provider: args.providerValue,
            }
          ];
        }
      };
    `;

    const posts = await manager.executeModule(
      testModule,
      'test-provider',
      'getSearchPosts',
      { searchQuery: 'Test', page: 1, providerValue: 'test-provider' }
    );

    expect(spy).toHaveBeenCalled();
    expect(Array.isArray(posts)).toBe(true);
    expect(posts.length).toBe(1);
    expect(posts[0].title).toBe('Test Movie (2024)');
    expect(posts[0].provider).toBe('test-provider');

    spy.mockRestore();
  });

  test('ProviderManager executeModuleInProcess provides complete providerContext', async () => {
    const manager = new ProviderManager();

    const testModule = `
      module.exports = {
        verifyContext: async function(args) {
          const ctx = args.providerContext;
          return {
            hasAxios: typeof ctx.axios === 'function' && typeof ctx.axios.get === 'function',
            hasCheerio: typeof ctx.cheerio !== 'undefined' && typeof ctx.cheerio.load === 'function',
            hasCrypto: typeof ctx.Crypto !== 'undefined' && typeof ctx.Crypto.digestStringAsync === 'function',
            hasBaseUrlResolver: typeof ctx.getBaseUrl === 'function',
            hasCommonHeaders: typeof ctx.commonHeaders === 'object',
          };
        }
      };
    `;

    const res = await manager.executeModuleInProcess(
      testModule,
      'test-provider',
      'verifyContext',
      {}
    );

    expect(res.hasAxios).toBe(true);
    expect(res.hasCheerio).toBe(true);
    expect(res.hasCrypto).toBe(true);
    expect(res.hasBaseUrlResolver).toBe(true);
    expect(res.hasCommonHeaders).toBe(true);
  });

  test('ExtensionManager initialize ensures installedProviders is populated from DEFAULT_MANIFEST', async () => {
    const extMgr = new ExtensionManager();
    await extMgr.initialize();

    expect(extMgr.isInitialized).toBe(true);
    expect(Array.isArray(extMgr.installedProviders)).toBe(true);
    expect(extMgr.installedProviders.length).toBeGreaterThanOrEqual(DEFAULT_MANIFEST.length);
    expect(extMgr.installedProviders.some(p => p.value === 'vega')).toBe(true);
  });

  test('ExtensionManager initialize recovers cleanly when storedProviders in AsyncStorage is empty array', async () => {
    await AsyncStorage.setItem('@adm_installed_providers_v2', '[]');

    const extMgr = new ExtensionManager();
    await extMgr.initialize();

    expect(Array.isArray(extMgr.installedProviders)).toBe(true);
    expect(extMgr.installedProviders.length).toBeGreaterThanOrEqual(DEFAULT_MANIFEST.length);
  });
});
