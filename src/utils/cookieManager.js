import AsyncStorage from '@react-native-async-storage/async-storage';

const COOKIES_STORAGE_KEY = '@adm_domain_cookies_v1';

let cookieManager = null;
export const getCookieManager = () => {
  if (cookieManager) {
    return cookieManager;
  }
  try {
    cookieManager = require('@preeternal/react-native-cookie-manager').default;
  } catch (e) {
    console.warn('[cookieManager] native module unavailable:', e?.message || e);
    cookieManager = null;
  }
  return cookieManager;
};

// Case-insensitive lookup of the User-Agent from a headers object.
export const pickUserAgent = (headers) => {
  if (!headers || typeof headers !== 'object') return undefined;
  const key = Object.keys(headers).find(k => k.toLowerCase() === 'user-agent');
  return key ? headers[key] : undefined;
};

const extractDomain = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url.includes('://') ? url : `https://${url}`);
    return parsed.hostname.toLowerCase();
  } catch (_) {
    return url.split('/')[0].toLowerCase();
  }
};

export const getCookieObjects = async (url) => {
  if (!url) return [];
  const CookieManager = getCookieManager();
  if (CookieManager) {
    try {
      await CookieManager.flush();
    } catch (_) {}
    try {
      const stores = await Promise.all([
        CookieManager.get(url, true).catch(() => ({})),
        CookieManager.get(url, false).catch(() => ({})),
      ]);
      const cookies = [];
      const seen = new Set();
      for (const store of stores) {
        if (!store || typeof store !== 'object') continue;
        const values = Object.values(store);
        for (let i = 0, len = values.length; i < len; i++) {
          const cookie = values[i];
          if (cookie && cookie.name) {
            const identity = `${cookie.name}\u0000${cookie.domain ?? ''}\u0000${cookie.path ?? ''}\u0000${cookie.value}`;
            if (!seen.has(identity)) {
              seen.add(identity);
              cookies.push(cookie);
            }
          }
        }
      }
      if (cookies.length > 0) {
        return cookies;
      }
    } catch (e) {
      console.warn('[cookieManager] getCookieObjects native error:', e?.message || e);
    }
  }

  // Fallback to AsyncStorage cache if native cookie manager returned empty
  try {
    const raw = await AsyncStorage.getItem(COOKIES_STORAGE_KEY);
    if (raw) {
      const memoryCookieStore = JSON.parse(raw);
      const domain = extractDomain(url);
      const map = memoryCookieStore[domain] || {};
      return Object.entries(map).map(([name, value]) => ({ name, value }));
    }
  } catch (_) {}

  return [];
};

// Reads cookies for `url` as a name -> value map.
export const getCookies = async (url) => {
  const objects = await getCookieObjects(url);
  const map = {};
  for (const cookie of objects) {
    if (cookie && cookie.name) {
      map[cookie.name] = cookie.value;
    }
  }
  return map;
};

// Builds the request header from native cookie objects
export const getCookieHeader = async (url) => {
  const objects = await getCookieObjects(url);
  if (!objects || objects.length === 0) return '';
  return objects.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
};

// Saves cookies to both native CookieManager and AsyncStorage cache
export const saveCookies = async (url, cookieMap) => {
  if (!url || !cookieMap || typeof cookieMap !== 'object') return;
  const cookieString = buildCookieString(cookieMap);
  if (cookieString) {
    await setCookieString(url, cookieString);
  }

  try {
    const raw = await AsyncStorage.getItem(COOKIES_STORAGE_KEY);
    const store = raw ? JSON.parse(raw) : {};
    const domain = extractDomain(url);
    store[domain] = {
      ...(store[domain] || {}),
      ...cookieMap,
    };
    await AsyncStorage.setItem(COOKIES_STORAGE_KEY, JSON.stringify(store));
  } catch (e) {
    console.warn('[cookieManager] Failed to persist cookies to AsyncStorage:', e?.message || e);
  }
};

// Deletes a specific cookie for a URL
export const deleteCookie = async (url, name) => {
  if (!url || !name) return;
  const CookieManager = getCookieManager();
  if (CookieManager) {
    try {
      if (CookieManager.clearByName) {
        await CookieManager.clearByName(url, name);
      } else {
        await CookieManager.set(url, {
          name,
          value: '',
          expires: '1970-01-01T00:00:00.00Z',
          path: '/',
        });
      }
      await CookieManager.flush();
    } catch (e) {
      console.warn('[cookieManager] failed to delete cookie:', e?.message || e);
    }
  }

  try {
    const raw = await AsyncStorage.getItem(COOKIES_STORAGE_KEY);
    if (raw) {
      const store = JSON.parse(raw);
      const domain = extractDomain(url);
      if (store[domain] && store[domain][name]) {
        delete store[domain][name];
        await AsyncStorage.setItem(COOKIES_STORAGE_KEY, JSON.stringify(store));
      }
    }
  } catch (_) {}
};

export const clearSiteCookies = async (url) => {
  if (!url) return;
  try {
    const existing = await getCookieObjects(url);
    for (const cookie of existing) {
      if (cookie?.name) {
        await deleteCookie(url, cookie.name);
      }
    }
  } catch (_) {}
};

export const clearAllCookies = async () => {
  const CookieManager = getCookieManager();
  if (CookieManager) {
    try {
      await CookieManager.clearAll();
      await CookieManager.flush();
    } catch (_) {}
  }
  try {
    await AsyncStorage.removeItem(COOKIES_STORAGE_KEY);
  } catch (_) {}
  try {
    const { clearAllJarCookies } = require('../lib/sandbox/providerCookieJar');
    if (typeof clearAllJarCookies === 'function') {
      await clearAllJarCookies();
    }
  } catch (_) {}
};

// Builds a Cookie header value from a name -> value map.
export const buildCookieString = (cookieMap) => {
  if (!cookieMap || typeof cookieMap !== 'object') return '';
  return Object.entries(cookieMap)
    .filter(([_, v]) => v !== undefined && v !== null && v !== '')
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
};

// Sets cookie string into native CookieManager so OkHttpClient (RCTNetworking) & Axios sends them
export const setCookieString = async (url, cookieString) => {
  const CookieManager = getCookieManager();
  if (!CookieManager || !cookieString) return;
  try {
    const parts = cookieString.split(';').map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      const eqIdx = part.indexOf('=');
      if (eqIdx > 0) {
        const name = part.slice(0, eqIdx).trim();
        const value = part.slice(eqIdx + 1).trim();
        if (name && value) {
          await CookieManager.set(url, {
            name,
            value,
            path: '/',
          });
        }
      }
    }
    await CookieManager.flush();
  } catch (e) {
    console.warn('[cookieManager] failed to set cookie string:', e?.message || e);
  }
};
