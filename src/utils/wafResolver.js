import { Platform } from 'react-native';
import { useWafStore } from './wafStore';
import { buildCookieString, getCookies, pickUserAgent, deleteCookie } from './cookieManager';
import { ensureJarHydrated, getJarCookieMap, deleteJarCookie, storeJarCookies, providerAuthor } from '../lib/sandbox/providerCookieJar';

const isIOS = Platform.OS === 'ios';

export const COMMON_HEADERS = {
  'sec-ch-ua': isIOS 
    ? '' 
    : '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
  'sec-ch-ua-mobile': '?1',
  'sec-ch-ua-platform': isIOS ? '"iOS"' : '"Android"',
  'User-Agent': isIOS
    ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    : 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

export const CLEAN_ANDROID_UA = COMMON_HEADERS['User-Agent'];

const pendingRequests = {};
const blockedDomains = new Map(); // domain -> expiresAt
const lastResolvedTimes = new Map(); // domain -> timestamp
let wafSuppressedUntil = 0;
let wafSerialTail = Promise.resolve();
let wafWaitingCount = 0;
const MAX_WAF_WAITERS = 4;

export const markDomainBlocked = (url, durationMs = 5 * 60 * 1000) => {
  if (!url) return;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    blockedDomains.set(hostname, Date.now() + durationMs);
    console.log(`[wafResolver] Domain marked blocked for ${durationMs / 1000}s: ${hostname}`);
  } catch (_) {}
};

export const markDomainResolved = (url, authorRaw = 'default') => {
  if (!url) return;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    const author = providerAuthor(authorRaw);
    const now = Date.now();
    lastResolvedTimes.set(`${author}:${hostname}`, now);
    lastResolvedTimes.set(hostname, now);
  } catch (_) {}
};

export const suppressWaf = (durationMs = 2 * 60 * 1000) => {
  wafSuppressedUntil = Date.now() + durationMs;
  console.log(`[wafResolver] WAF dialogs suppressed for ${durationMs / 1000}s`);
};

export const isDomainBlocked = (url) => {
  if (!url) return false;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    const expiresAt = blockedDomains.get(hostname);
    if (expiresAt && Date.now() < expiresAt) return true;
    if (expiresAt) blockedDomains.delete(hostname);
  } catch (_) {}
  return false;
};

export const openWebView = (url, options) => {
  if (!url) {
    return Promise.reject(new Error('openWebView: a url is required'));
  }

  const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();

  // 1. Check if domain is blacklisted / hard-blocked
  if (isDomainBlocked(url)) {
    console.log(`[wafResolver] Skipping openWebView: domain is blocked (${url})`);
    return Promise.reject(new Error('DOMAIN_BLOCKED'));
  }

  // 2. Check if user recently dismissed/cancelled a dialog
  if (!options?.force && Date.now() < wafSuppressedUntil) {
    console.log(`[wafResolver] Skipping openWebView: WAF is currently suppressed`);
    return Promise.reject(new Error('WAF_SUPPRESSED'));
  }

  const author = providerAuthor(options?.author);
  const userAgent = pickUserAgent(options?.headers) || CLEAN_ANDROID_UA;
  const cacheKey = options?.waitForCookie
    ? `${author}:${hostname}:${options.waitForCookie}`
    : `${author}:${hostname}`;

  // Request coalescing: if a WAF resolution is already pending for this domain/cookie, return its promise
  if (cacheKey in pendingRequests) {
    console.log(`[wafResolver] Coalescing WAF request for ${cacheKey}`);
    return pendingRequests[cacheKey];
  }

  const execute = async () => {
    // Re-check domain block & global suppression after waiting in the serial queue
    if (isDomainBlocked(url)) {
      return Promise.reject(new Error('DOMAIN_BLOCKED'));
    }
    if (!options?.force && Date.now() < wafSuppressedUntil) {
      return Promise.reject(new Error('WAF_SUPPRESSED'));
    }

    const authorResolvedKey = `${author}:${hostname}`;
    const lastResolved = lastResolvedTimes.get(authorResolvedKey) || lastResolvedTimes.get(hostname) || 0;
    const isFresh = Date.now() - lastResolved < 10 * 60 * 1000; // 10m freshness grace period

    // Reuse valid solved cookies in the per-author jar or native store without
    // spawning another WebView challenge unless force: true is requested.
    await ensureJarHydrated(author);
    const jarMap = getJarCookieMap(author, url);
    const nativeMap = await getCookies(url);
    const cookieMap = { ...nativeMap, ...jarMap };
    const awaitedCookie = options?.waitForCookie || 'cf_clearance';

    if (!options?.force) {
      const hasAwaitedCookie = Boolean(cookieMap[awaitedCookie]);
      const hasNonCookieFreshSession = !options?.waitForCookie && isFresh && Object.keys(cookieMap).length > 0;
      if (hasAwaitedCookie || hasNonCookieFreshSession) {
        console.log(`[wafResolver] Reusing existing ${hasAwaitedCookie ? awaitedCookie : 'session'} cookie for ${hostname}`);
        const cookiesStr = buildCookieString(cookieMap);
        return {
          data: '',
          cookies: cookiesStr,
          cookie: cookiesStr,
          cookieMap,
          url,
          userAgent,
        };
      }
    }

    if (options?.force && options?.waitForCookie) {
      deleteJarCookie(author, url, options.waitForCookie);
      await deleteCookie(url, options.waitForCookie);
    }

    // Do not queue more than 1 modal dialog if one is already being presented
    const currentQueue = useWafStore.getState().requests;
    if (currentQueue.length > 0) {
      console.log(`[wafResolver] Dialog already in progress (${currentQueue.length} queued). Skipping parallel challenge for ${hostname}`);
      return Promise.reject(new Error('WAF_DIALOG_BUSY'));
    }

    return new Promise((resolve, reject) => {
      useWafStore.getState().enqueue({
        ...options,
        url,
        author,
        // Run verification silently in the background WebView by default so
        // automated checks resolve without interrupting playback/browsing.
        // Callers can still opt into an interactive prompt with isBackground: false.
        isBackground: options?.isBackground ?? true,
        resolve: (res) => {
          const resolvedUrl = res?.url || url;
          let resolvedHost = hostname;
          try {
            resolvedHost = new URL(resolvedUrl).hostname.toLowerCase();
          } catch (_) {}
          const entries = [];
          if (res?.cookieMap && typeof res.cookieMap === 'object') {
            for (const [name, value] of Object.entries(res.cookieMap)) {
              if (name) {
                entries.push({ name, value: String(value ?? ''), domain: resolvedHost, path: '/' });
              }
            }
          } else if (typeof res?.cookies === 'string' && res.cookies.trim()) {
            for (const part of res.cookies.split(';')) {
              const idx = part.indexOf('=');
              if (idx > 0) {
                const name = part.slice(0, idx).trim();
                const value = part.slice(idx + 1).trim();
                if (name) entries.push({ name, value, domain: resolvedHost, path: '/' });
              }
            }
          }
          if (entries.length > 0) {
            storeJarCookies(author, resolvedUrl, entries);
          }
          markDomainResolved(url, author);
          resolve({
            ...res,
            cookie: res.cookies,
          });
        },
        reject,
      });
    });
  };

  if (wafWaitingCount >= MAX_WAF_WAITERS) {
    return Promise.reject(new Error('WAF_DIALOG_BUSY'));
  }
  wafWaitingCount += 1;

  const promise = wafSerialTail.then(
    () => execute(),
    () => execute(),
  );
  wafSerialTail = promise.catch(() => {});
  pendingRequests[cacheKey] = promise;

  promise.finally(() => {
    wafWaitingCount = Math.max(0, wafWaitingCount - 1);
    if (pendingRequests[cacheKey] === promise) {
      delete pendingRequests[cacheKey];
    }
  });

  return promise;
};
