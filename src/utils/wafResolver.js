import { useWafStore } from './wafStore';
import { buildCookieString, getCookies, pickUserAgent, deleteCookie } from './cookieManager';

export const CLEAN_ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const pendingRequests = {};
const blockedDomains = new Map(); // domain -> expiresAt
let wafSuppressedUntil = 0;

export const markDomainBlocked = (url, durationMs = 5 * 60 * 1000) => {
  if (!url) return;
  try {
    const hostname = url.includes('://') ? url.split('/')[2].toLowerCase() : url.toLowerCase();
    blockedDomains.set(hostname, Date.now() + durationMs);
    console.log(`[wafResolver] Domain marked blocked for ${durationMs / 1000}s: ${hostname}`);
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
  const hostname = url.includes('://') ? url.split('/')[2] : url;
  const cacheKey = options?.waitForCookie ? `${hostname}:${options.waitForCookie}` : hostname;

  if (cacheKey in pendingRequests) {
    return pendingRequests[cacheKey];
  }

  const execute = async () => {
    if (!options?.force && options?.waitForCookie) {
      const cookieMap = await getCookies(url);
      if (cookieMap[options.waitForCookie]) {
        return {
          data: '',
          cookies: buildCookieString(cookieMap),
          cookieMap,
          url,
          userAgent,
        };
      }
    } else if (options?.waitForCookie) {
      await deleteCookie(url, options.waitForCookie);
    }

    return new Promise((resolve, reject) => {
      useWafStore.getState().enqueue({
        url,
        resolve,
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
