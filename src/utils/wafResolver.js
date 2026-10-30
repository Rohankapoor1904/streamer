import { Platform } from 'react-native';
import { useWafStore } from './wafStore';
import { buildCookieString, getCookies, pickUserAgent, deleteCookie } from './cookieManager';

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

export const markDomainBlocked = (url, durationMs = 5 * 60 * 1000) => {
  if (!url) return;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    blockedDomains.set(hostname, Date.now() + durationMs);
    console.log(`[wafResolver] Domain marked blocked for ${durationMs / 1000}s: ${hostname}`);
  } catch (_) {}
};

export const markDomainResolved = (url) => {
  if (!url) return;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    lastResolvedTimes.set(hostname, Date.now());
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

  const userAgent = pickUserAgent(options?.headers) || CLEAN_ANDROID_UA;
  const cacheKey = options?.waitForCookie ? `${hostname}:${options.waitForCookie}` : hostname;

  // Request coalescing: if a WAF resolution is already pending for this domain/cookie, return its promise
  if (cacheKey in pendingRequests) {
    console.log(`[wafResolver] Coalescing WAF request for ${cacheKey}`);
    return pendingRequests[cacheKey];
  }

  const execute = async () => {
    const lastResolved = lastResolvedTimes.get(hostname) || 0;
    const isFresh = Date.now() - lastResolved < 90 * 1000; // 90s freshness grace period

    // If cookie already exists and was recently resolved, return it immediately without opening dialog
    if (options?.waitForCookie) {
      const cookieMap = await getCookies(url);
      if (cookieMap[options.waitForCookie] && (isFresh || !options?.force)) {
        console.log(`[wafResolver] Reusing existing ${options.waitForCookie} cookie for ${hostname}`);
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
      // Only delete old cookie if not fresh
      if (!isFresh) {
        await deleteCookie(url, options.waitForCookie);
      }
    }

    // Do not queue more than 1 modal dialog if one is already being presented
    const currentQueue = useWafStore.getState().requests;
    if (currentQueue.length > 0) {
      console.log(`[wafResolver] Dialog already in progress (${currentQueue.length} queued). Skipping parallel challenge for ${hostname}`);
      return Promise.reject(new Error('WAF_DIALOG_BUSY'));
    }

    return new Promise((resolve, reject) => {
      useWafStore.getState().enqueue({
        url,
        isBackground: options?.isBackground ?? true,
        resolve: (res) => {
          markDomainResolved(url);
          resolve({
            ...res,
            cookie: res.cookies,
          });
        },
        reject,
        ...options,
      });
    });
  };

  const promise = execute();
  pendingRequests[cacheKey] = promise;

  promise.finally(() => {
    if (pendingRequests[cacheKey] === promise) {
      delete pendingRequests[cacheKey];
    }
  });

  return promise;
};
