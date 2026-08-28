import AsyncStorage from '@react-native-async-storage/async-storage';

const COOKIES_STORAGE_KEY = '@adm_domain_cookies_v1';

let memoryCookieStore = {};
let isInitialized = false;

const initCookieStore = async () => {
  if (isInitialized) return;
  try {
    const raw = await AsyncStorage.getItem(COOKIES_STORAGE_KEY);
    if (raw) {
      memoryCookieStore = JSON.parse(raw);
    }
  } catch (e) {
    console.warn('[cookieManager] Failed to load stored cookies:', e?.message || e);
  }
  isInitialized = true;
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

export const pickUserAgent = (headers) => {
  if (!headers || typeof headers !== 'object') return undefined;
  const key = Object.keys(headers).find(k => k.toLowerCase() === 'user-agent');
  return key ? headers[key] : undefined;
};

export const getCookies = async (url) => {
  await initCookieStore();
  const domain = extractDomain(url);
  return memoryCookieStore[domain] || {};
};

export const getCookieHeader = async (url) => {
  await initCookieStore();
  const domain = extractDomain(url);
  const map = memoryCookieStore[domain];
  if (!map || Object.keys(map).length === 0) return '';
  return Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
};

export const saveCookies = async (url, cookieMap) => {
  await initCookieStore();
  if (!cookieMap || typeof cookieMap !== 'object') return;
  const domain = extractDomain(url);
  memoryCookieStore[domain] = {
    ...(memoryCookieStore[domain] || {}),
    ...cookieMap,
  };
  try {
    await AsyncStorage.setItem(COOKIES_STORAGE_KEY, JSON.stringify(memoryCookieStore));
  } catch (e) {
    console.warn('[cookieManager] Failed to persist cookies:', e?.message || e);
  }
};

export const deleteCookie = async (url, name) => {
  await initCookieStore();
  const domain = extractDomain(url);
  if (memoryCookieStore[domain] && memoryCookieStore[domain][name]) {
    delete memoryCookieStore[domain][name];
    try {
      await AsyncStorage.setItem(COOKIES_STORAGE_KEY, JSON.stringify(memoryCookieStore));
    } catch (_) {}
  }
};

export const buildCookieString = (cookieMap) => {
  if (!cookieMap || typeof cookieMap !== 'object') return '';
  return Object.entries(cookieMap)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
};
