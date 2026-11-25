import { MAX_STATE_BYTES } from '../lib/sandbox/protocol';
import { sandboxBridge, setSandboxStateHandler } from '../lib/sandbox/sandboxBridge';
import { setBaseUrlResolver } from '../lib/sandbox/providerRpc';
import { getJarCookieHeader } from '../lib/sandbox/providerCookieJar';
import { extensionManager } from './ExtensionManager';
import { COMMON_HEADERS } from './wafResolver';

const getErrorMessage = (error, fallback) => {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  try {
    const serialized = JSON.stringify(error);
    return serialized || fallback;
  } catch {
    return fallback;
  }
};

// Cancellation/blocking outcomes that the UI already handles (user navigated
// away, invoke timeout, WAF dialog cancelled/dismissed). Logging them as
// errors buried real provider failures in the Error Logs viewer.
const isExpectedCancellation = (error) => {
  const message = String(error?.message || error || '');
  return /abort|cancel|suppressed|domain.blocked/i.test(message) || error?.name === 'AbortError';
};

const isExpectedNetworkFailure = (error) => {
  const message = String(error?.message || error || '');
  return /failed to connect|connection reset|econnreset|econnrefused|enotfound|etimedout|timeout|network request failed|not verified|certificate|ssl|unreachable/i.test(message);
};

const logProviderError = (fnLabel, error) => {
  if (isExpectedCancellation(error)) {
    return;
  }
  if (isExpectedNetworkFailure(error)) {
    // ISP-blocked / offline scrapers are already handled by ExtensionManager as unavailable.
    // Keep them out of Error Logs so real bugs stay visible.
    console.log(`[Provider] ${fnLabel} offline/blocked:`, error?.message || error);
    return;
  }
  console.error(`Error in ${fnLabel}:`, error);
};

export class ProviderManager {
  // Provider sources whose code may run in-process when the WebView sandbox
  // cannot start (e.g. some armv7a Android TV boxes). Everything else must run
  // inside the sandbox.
  static TRUSTED_INPROCESS_AUTHORS = new Set(['vega-org']);

  // The author name alone is just a string anyone can type into a source
  // record, so trust is also bound to the official repository URL.
  static TRUSTED_INPROCESS_SOURCE_URLS = new Map([
    ['vega-org', 'https://raw.githubusercontent.com/vega-org/vega-providers/main'],
  ]);

  static normalizeSourceUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '').toLowerCase();
  }

  // url === null means no user-added source record exists for this author
  // (built-in default source).
  static isTrustedInProcessSource(author, url) {
    if (ProviderManager.allowUntrustedInProcess) return true;
    if (!ProviderManager.isTrustedInProcessAuthor(author)) return false;
    if (url === null || url === undefined) return true;
    const expected = ProviderManager.TRUSTED_INPROCESS_SOURCE_URLS.get(String(author).trim().toLowerCase());
    return Boolean(expected) && ProviderManager.normalizeSourceUrl(url) === ProviderManager.normalizeSourceUrl(expected);
  }

  static resolveSourceUrl(author) {
    const sources = Array.isArray(extensionManager.sources) ? extensionManager.sources : [];
    const match = sources.find((s) => s && s.author === author)
      || (extensionManager.activeSource && extensionManager.activeSource.author === author ? extensionManager.activeSource : null);
    return match ? (match.url || '') : null;
  }

  // Explicit user opt-in to run ANY source in-process (off by default).
  static allowUntrustedInProcess = false;

  static isTrustedInProcessAuthor(author) {
    if (ProviderManager.allowUntrustedInProcess) return true;
    const normalized = String(author || '').trim().toLowerCase();
    if (!normalized) return false;
    for (const trusted of ProviderManager.TRUSTED_INPROCESS_AUTHORS) {
      if (String(trusted).toLowerCase() === normalized) return true;
    }
    return false;
  }

  constructor() {
    this.providerState = new Map();

    setSandboxStateHandler((providerValue, state) => {
      try {
        this.saveProviderState(providerValue, state);
      } catch (error) {
        console.warn('Discarding provider state:', error);
      }
    });

    setBaseUrlResolver(async (providerValue) => {
      try {
        return await extensionManager.resolveBaseUrl(providerValue);
      } catch {
        return '';
      }
    });
  }

  clearProviderState(providerValue) {
    this.providerState.delete(providerValue);
  }

  getProviderState(providerValue) {
    const current = this.providerState.get(providerValue);
    if (!current) {
      return {};
    }
    try {
      return JSON.parse(JSON.stringify(current));
    } catch {
      return {};
    }
  }

  saveProviderState(providerValue, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Provider state must be an object');
    }
    const serialized = JSON.stringify(value);
    if (serialized === undefined || serialized.length > MAX_STATE_BYTES) {
      throw new Error('Provider state exceeds the 256 KB limit');
    }
    this.providerState.set(
      providerValue,
      JSON.parse(serialized),
    );
  }

  async getModule(providerValue, key) {
    const modules = await extensionManager.getProviderModules(providerValue);
    return modules?.[key];
  }

  async executeModule(
    moduleCode,
    providerValue,
    exportName,
    args = {},
    signal,
    author,
  ) {
    const resolvedAuthor = author || extensionManager.activeSource?.author || 'vega-org';
    try {
      return await sandboxBridge.invoke({
        moduleCode,
        providerValue,
        author: resolvedAuthor,
        exportName,
        args: { ...args, commonHeaders: COMMON_HEADERS },
        state: this.getProviderState(providerValue),
        signal,
      });
    } catch (sandboxErr) {
      if (signal?.aborted) throw sandboxErr;
      const msg = String(sandboxErr?.message || sandboxErr || '');
      const isSandboxFailure =
        /failed to start|unavailable|torn down|timed out|not ready/i.test(msg) ||
        !sandboxBridge.ready;
      if (isSandboxFailure) {
        // Security: the in-process runner is NOT a real sandbox — provider code
        // can reach the host JS realm through constructor chains. Only allow it
        // for trusted provider sources (default vega-org repo) unless the user
        // explicitly opted in via ProviderManager.allowUntrustedInProcess.
        if (!ProviderManager.isTrustedInProcessSource(resolvedAuthor, ProviderManager.resolveSourceUrl(resolvedAuthor))) {
          console.warn(`[ProviderManager] Sandbox unavailable and source "${resolvedAuthor}" is not trusted for in-process execution; skipping ${providerValue}`);
          const blocked = new Error(
            `Provider sandbox unavailable; in-process fallback is disabled for untrusted source "${resolvedAuthor}"`,
          );
          blocked.code = 'UNTRUSTED_INPROCESS_BLOCKED';
          blocked.cause = sandboxErr;
          throw blocked;
        }
        console.warn(`[ProviderManager] Sandbox unavailable (${msg}), executing in-process fallback for ${providerValue}`);
        return await this.executeModuleInProcess(
          moduleCode,
          providerValue,
          exportName,
          args,
          signal,
          resolvedAuthor,
        );
      }
      throw sandboxErr;
    }
  }

  async executeModuleInProcess(
    moduleCode,
    providerValue,
    exportName,
    args = {},
    signal,
    author,
  ) {
    const cheerio = require('cheerio');
    const Crypto = require('expo-crypto');
    const { providerFetch } = require('../lib/sandbox/providerFetch');
    const { base64ToBytes, bytesToBase64 } = require('../lib/sandbox/base64');

    const customFetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : (input?.url || String(input));
      const method = (init?.method || input?.method || 'GET').toUpperCase();
      const rawHeaders = init?.headers || input?.headers || {};
      const body = init?.body || input?.body;

      let bodyArg = { kind: 'none' };
      if (typeof body === 'string') {
        bodyArg = { kind: 'text', value: body };
      } else if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
        const u8 = body instanceof Uint8Array ? body : new Uint8Array(body);
        bodyArg = { kind: 'base64', value: bytesToBase64(u8) };
      }

      let headerPairs = [];
      if (Array.isArray(rawHeaders)) {
        headerPairs = rawHeaders.map(h => [String(h[0]), String(h[1])]);
      } else if (rawHeaders && typeof rawHeaders === 'object') {
        if (typeof rawHeaders.forEach === 'function') {
          rawHeaders.forEach((v, k) => headerPairs.push([String(k), String(v)]));
        } else {
          headerPairs = Object.entries(rawHeaders).map(([k, v]) => [String(k), String(v)]);
        }
      }

      const fetchResult = await providerFetch(
        url,
        {
          method,
          headers: headerPairs,
          body: bodyArg,
          redirect: init?.redirect || 'follow',
        },
        signal,
        providerValue,
        author,
      );

      const responseBytes = base64ToBytes(fetchResult.bodyBase64 || '');
      const isNoBody = fetchResult.status === 204 || fetchResult.status === 304;

      const headerMap = new Map();
      if (Array.isArray(fetchResult.headers)) {
        fetchResult.headers.forEach(([k, v]) => headerMap.set(String(k).toLowerCase(), String(v)));
      } else if (fetchResult.headers && typeof fetchResult.headers === 'object') {
        Object.entries(fetchResult.headers).forEach(([k, v]) => headerMap.set(String(k).toLowerCase(), String(v)));
      }

      return {
        ok: fetchResult.status >= 200 && fetchResult.status < 300,
        status: fetchResult.status,
        statusText: fetchResult.statusText || '',
        url: fetchResult.url || url,
        headers: {
          get: (name) => headerMap.get(String(name || '').toLowerCase()) || null,
          forEach: (cb) => headerMap.forEach((v, k) => cb(v, k)),
          entries: () => headerMap.entries(),
          keys: () => headerMap.keys(),
          values: () => headerMap.values(),
        },
        text: async () => {
          if (isNoBody) return '';
          if (typeof TextDecoder !== 'undefined') {
            return new TextDecoder('utf-8').decode(responseBytes);
          }
          let s = '';
          for (let i = 0; i < responseBytes.length; i++) {
            s += String.fromCharCode(responseBytes[i]);
          }
          return decodeURIComponent(escape(s));
        },
        json: async function () {
          const t = await this.text();
          return t ? JSON.parse(t) : null;
        },
        arrayBuffer: async () => responseBytes.buffer,
      };
    };

    const customAxios = async (configOrUrl, maybeConfig = {}) => {
      const config = typeof configOrUrl === 'string' ? { url: configOrUrl, ...maybeConfig } : (configOrUrl || {});
      let targetUrl = config.url || '';
      if (config.baseURL && !/^https?:/i.test(targetUrl)) {
        targetUrl = `${config.baseURL.replace(/\/+$/, '')}/${targetUrl.replace(/^\/+/, '')}`;
      }
      if (config.params) {
        const q = new URLSearchParams(config.params).toString();
        if (q) targetUrl += `${targetUrl.includes('?') ? '&' : '?'}${q}`;
      }
      const response = await customFetch(targetUrl, {
        method: (config.method || 'GET').toUpperCase(),
        headers: config.headers,
        body: config.data,
      });

      let data;
      if (config.responseType === 'arraybuffer') {
        data = await response.arrayBuffer();
      } else if (config.responseType === 'text') {
        data = await response.text();
      } else {
        const raw = await response.text();
        try {
          data = raw ? JSON.parse(raw) : '';
        } catch {
          data = raw;
        }
      }

      const axiosResponse = {
        data,
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        config,
        request: { url: targetUrl, responseURL: response.url },
      };

      if (config.validateStatus && !config.validateStatus(response.status)) {
        const err = new Error(`Request failed with status code ${response.status}`);
        err.response = axiosResponse;
        err.isAxiosError = true;
        throw err;
      }
      return axiosResponse;
    };

    customAxios.get = (url, conf = {}) => customAxios({ ...conf, url, method: 'GET' });
    customAxios.post = (url, data, conf = {}) => customAxios({ ...conf, url, method: 'POST', data });
    customAxios.put = (url, data, conf = {}) => customAxios({ ...conf, url, method: 'PUT', data });
    customAxios.delete = (url, conf = {}) => customAxios({ ...conf, url, method: 'DELETE' });

    const providerContext = Object.freeze({
      axios: customAxios,
      cheerio,
      Crypto: Object.freeze({
        CryptoDigestAlgorithm: {
          SHA1: 'SHA-1',
          SHA256: 'SHA-256',
          SHA384: 'SHA-384',
          SHA512: 'SHA-512',
          MD5: 'MD5',
        },
        CryptoEncoding: { HEX: 'hex', BASE64: 'base64' },
        digestStringAsync: (algorithm, data, options) => Crypto.digestStringAsync(algorithm, data, options),
        getRandomBytesAsync: (byteCount) => Crypto.getRandomBytesAsync(byteCount),
        randomUUID: () => (typeof Crypto.randomUUID === 'function' ? Crypto.randomUUID() : Math.random().toString(36).slice(2)),
      }),
      commonHeaders: COMMON_HEADERS,
      getBaseUrl: async (pv) => extensionManager.resolveBaseUrl(pv),
      openWebView: async () => '',
      getCookies: async () => '',
      kvStore: {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        keys: async () => [],
        clear: async () => {},
      },
    });

    const moduleExports = {};
    const moduleObj = { exports: moduleExports };
    const providerGlobal = {};

    // eslint-disable-next-line no-new-func
    const factory = new Function(
      'exports',
      'module',
      'require',
      'console',
      'Promise',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'fetch',
      '__awaiter',
      'providerGlobal',
      'globalThis',
      'self',
      'postMessage',
      'XMLHttpRequest',
      'WebSocket',
      'EventSource',
      'Worker',
      'SharedWorker',
      'BroadcastChannel',
      'indexedDB',
      'caches',
      'importScripts',
      `"use strict";\n${moduleCode}`
    );

    factory(
      moduleExports,
      moduleObj,
      () => ({}),
      console,
      Promise,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      customFetch,
      undefined,
      providerGlobal,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );

    const exported = moduleObj.exports;
    const targetFn = exported?.[exportName];
    if (typeof targetFn !== 'function') {
      throw new Error(`Provider module ${providerValue} does not export ${exportName}`);
    }

    return await targetFn({
      ...args,
      commonHeaders: COMMON_HEADERS,
      signal,
      providerContext,
    });
  }

  requireArray(value, providerValue, operation) {
    if (!Array.isArray(value)) {
      const actualType = value === null ? 'null' : typeof value;
      throw new Error(
        `Provider ${providerValue} ${operation} returned ${actualType}, expected an array`,
      );
    }
    return value;
  }

  getCatalog = async ({ providerValue }) => {
    const catalogModule = await this.getModule(providerValue, 'catalog');
    if (!catalogModule) {
      return [];
    }
    try {
      const moduleExports = await this.executeModule(
        catalogModule,
        providerValue,
      );
      return this.requireArray(
        moduleExports?.catalog ?? [],
        providerValue,
        'catalog',
      );
    } catch (error) {
      console.error('Error loading catalog:', error);
      throw new Error(
        getErrorMessage(
          error,
          `Invalid catalog module for provider: ${providerValue}`,
        ),
      );
    }
  };

  getGenres = async ({ providerValue }) => {
    const catalogModule = await this.getModule(providerValue, 'catalog');
    if (!catalogModule) {
      return [];
    }
    try {
      const moduleExports = await this.executeModule(
        catalogModule,
        providerValue,
      );
      return this.requireArray(
        moduleExports?.genres ?? [],
        providerValue,
        'genres',
      );
    } catch (error) {
      console.error('Error loading genres:', error);
      throw new Error(
        getErrorMessage(
          error,
          `Invalid catalog module for provider: ${providerValue}`,
        ),
      );
    }
  };

  getPosts = async ({
    filter,
    page = 1,
    providerValue,
    signal,
  }) => {
    const getPostsModule = await this.getModule(providerValue, 'posts');
    if (!getPostsModule) {
      throw new Error(`No posts module found for provider: ${providerValue}`);
    }
    try {
      const posts = await this.executeModule(
        getPostsModule,
        providerValue,
        'getPosts',
        { filter, page, providerValue },
        signal,
      );
      return this.requireArray(posts, providerValue, 'getPosts');
    } catch (error) {
      logProviderError('posts function', error);
      throw new Error(
        getErrorMessage(
          error,
          `Failed to get posts from provider: ${providerValue}`,
        ),
      );
    }
  };

  getSearchPosts = async ({
    searchQuery,
    page = 1,
    providerValue,
    signal,
  }) => {
    const getPostsModule = await this.getModule(providerValue, 'posts');
    if (!getPostsModule) {
      throw new Error(`No posts module found for provider: ${providerValue}`);
    }
    try {
      const posts = await this.executeModule(
        getPostsModule,
        providerValue,
        'getSearchPosts',
        { searchQuery, page, providerValue },
        signal,
      );
      return this.requireArray(posts, providerValue, 'getSearchPosts');
    } catch (error) {
      logProviderError('search posts function', error);
      throw new Error(
        getErrorMessage(
          error,
          `Failed to search posts from provider: ${providerValue}`,
        ),
      );
    }
  };

  getMetaData = async ({
    link,
    provider,
    signal,
  }) => {
    const providerKey = provider?.value || provider;
    const getMetaDataModule = await this.getModule(providerKey, 'meta');
    if (!getMetaDataModule) {
      throw new Error(`No meta data module found for provider: ${providerKey}`);
    }
    try {
      return await this.executeModule(
        getMetaDataModule,
        providerKey,
        'getMeta',
        { link, provider: providerKey },
        signal,
      );
    } catch (error) {
      logProviderError('meta data function', error);
      throw new Error(
        getErrorMessage(
          error,
          `Failed to get metadata from provider: ${providerKey}`,
        ),
      );
    }
  };

  getStream = async ({
    link,
    type = 'movie',
    signal,
    providerValue,
    isDownload = false,
  }) => {
    const bundle = await extensionManager.getProviderModules(providerValue);
    const getStreamModule = bundle?.stream;
    const author = bundle?.sourceAuthor || extensionManager.activeSource?.author || 'vega-org';
    if (!getStreamModule) {
      throw new Error(`No stream module found for provider: ${providerValue}`);
    }
    try {
      const streams = await this.executeModule(
        getStreamModule,
        providerValue,
        'getStream',
        { link, type, isDownload: Boolean(isDownload) },
        signal,
        author,
      );
      const parsedStreams = this.requireArray(streams, providerValue, 'getStream');
      return this.withJarCookies(author, parsedStreams);
    } catch (error) {
      logProviderError('stream function', error);
      throw new Error(
        getErrorMessage(
          error,
          `Failed to get stream from provider: ${providerValue}`,
        ),
      );
    }
  };

  /**
   * Attach jar clearance/session cookies to stream headers unless
   * the provider already explicitly defined a Cookie header.
   */
  withJarCookies(author, streams) {
    if (!Array.isArray(streams)) return [];
    return streams.map(stream => {
      const headers =
        stream.headers && typeof stream.headers === 'object'
          ? stream.headers
          : {};
      if (
        !/^https?:/i.test(stream.link ?? '') ||
        Object.keys(headers).some(k => k.toLowerCase() === 'cookie')
      ) {
        return stream;
      }
      const cookie = getJarCookieHeader(author, stream.link);
      return cookie
        ? { ...stream, headers: { ...headers, Cookie: cookie } }
        : stream;
    });
  }

  getEpisodes = async ({
    url,
    providerValue,
    signal,
  }) => {
    const getEpisodeLinksModule = await this.getModule(providerValue, 'episodes');
    if (!getEpisodeLinksModule) {
      throw new Error(
        `No episode links module found for provider: ${providerValue}`,
      );
    }
    try {
      const episodes = await this.executeModule(
        getEpisodeLinksModule,
        providerValue,
        'getEpisodes',
        { url },
        signal,
      );
      return this.requireArray(
        episodes,
        providerValue,
        'getEpisodes',
      );
    } catch (error) {
      logProviderError('episodes function', error);
      throw new Error(
        getErrorMessage(
          error,
          `Failed to get episodes from provider: ${providerValue}`,
        ),
      );
    }
  };
}

export const providerManager = new ProviderManager();
