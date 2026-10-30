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

const logProviderError = (fnLabel, error) => {
  if (isExpectedCancellation(error)) {
    return;
  }
  console.error(`Error in ${fnLabel}:`, error);
};

export class ProviderManager {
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
    return sandboxBridge.invoke({
      moduleCode,
      providerValue,
      author: resolvedAuthor,
      exportName,
      args: { ...args, commonHeaders: COMMON_HEADERS },
      state: this.getProviderState(providerValue),
      signal,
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
