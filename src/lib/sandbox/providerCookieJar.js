import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Cookie jar for provider requests, one per source author. Provider requests
 * never use the shared native cookie store, so cookies set for one author's
 * providers (including WAF clearance cookies) are never sent or shown to
 * another author's providers.
 *
 * Cookies are scoped by domain, request path, and Secure transport.
 * In-memory map provides fast synchronous reads during provider fetch/stream
 * preparation, backed by persistent AsyncStorage writes.
 */

const MAX_COOKIES_PER_AUTHOR = 500;
const SESSION_COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const STORAGE_PREFIX = '@adm_provider_cookies_';

// author -> AuthorJar
const inMemoryJars = new Map();

export const providerAuthor = (author) => {
  if (!author || typeof author !== 'string') return 'default';
  const trimmed = author.trim();
  return trimmed || 'default';
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

const requestParts = (url) => {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname.toLowerCase(),
      path: parsed.pathname || '/',
      secure: parsed.protocol === 'https:',
    };
  } catch {
    return { host: undefined, path: '/', secure: false };
  }
};

const defaultCookiePath = (url) => {
  const path = requestParts(url).path;
  if (!path || path === '/') return '/';
  const index = path.lastIndexOf('/');
  return index <= 0 ? '/' : path.slice(0, index);
};

const pathMatches = (requestPath, cookiePath) => {
  const normalized = cookiePath || '/';
  if (requestPath === normalized) return true;
  return requestPath.startsWith(normalized.endsWith('/') ? normalized : `${normalized}/`);
};

const readJarSync = (author) => {
  let jar = inMemoryJars.get(author);
  if (!jar) {
    jar = {};
    inMemoryJars.set(author, jar);
    // Background hydrate from AsyncStorage
    AsyncStorage.getItem(`${STORAGE_PREFIX}${author}`)
      .then((raw) => {
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              const current = inMemoryJars.get(author) || {};
              inMemoryJars.set(author, { ...parsed, ...current });
            }
          } catch (_) {}
        }
      })
      .catch(() => {});
  }
  return jar;
};

const writeJar = (author, jar) => {
  const now = Date.now();
  let count = 0;
  for (const domain of Object.keys(jar)) {
    for (const name of Object.keys(jar[domain])) {
      const cookie = jar[domain][name];
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
        delete jar[domain][name];
      } else if (++count > MAX_COOKIES_PER_AUTHOR) {
        delete jar[domain][name];
      }
    }
    if (Object.keys(jar[domain]).length === 0) {
      delete jar[domain];
    }
  }

  inMemoryJars.set(author, jar);
  AsyncStorage.setItem(`${STORAGE_PREFIX}${author}`, JSON.stringify(jar)).catch(() => {});
};

const domainMatches = (host, domain, hostOnly) =>
  host === domain || (!hostOnly && host.endsWith(`.${domain}`));

const putCookies = (authorRaw, url, cookies) => {
  const { host } = requestParts(url);
  if (!host || !Array.isArray(cookies) || cookies.length === 0) {
    return;
  }
  const author = providerAuthor(authorRaw);
  const jar = readJarSync(author);
  const now = Date.now();

  for (const cookie of cookies) {
    if (!cookie || !cookie.name) {
      continue;
    }
    const attrDomain = cookie.domain?.trim().toLowerCase().replace(/^\./, '');
    if (attrDomain && !domainMatches(host, attrDomain, false)) {
      continue;
    }
    const domain = attrDomain || host;
    const expiresAt = cookie.expiresAt ?? (now + SESSION_COOKIE_MAX_AGE_MS);

    for (const d of Object.keys(jar)) {
      if (domainMatches(host, d, false) && jar[d]) {
        delete jar[d][cookie.name];
      }
    }
    if (expiresAt > now) {
      jar[domain] = jar[domain] ?? {};
      jar[domain][cookie.name] = {
        value: cookie.value,
        expiresAt,
        hostOnly: !attrDomain,
        path: cookie.path || defaultCookiePath(url),
        secure: Boolean(cookie.secure),
      };
    }
  }
  writeJar(author, jar);
};

/** Parses one Set-Cookie header value. */
const parseSetCookie = (header) => {
  if (!header || typeof header !== 'string') return undefined;
  const [pair, ...attributes] = header.split(';');
  const eq = pair.indexOf('=');
  if (eq <= 0) {
    return undefined;
  }
  const cookie = {
    name: pair.slice(0, eq).trim(),
    value: pair.slice(eq + 1).trim(),
  };
  let maxAge;
  for (const attribute of attributes) {
    const i = attribute.indexOf('=');
    const key = (i < 0 ? attribute : attribute.slice(0, i)).trim().toLowerCase();
    const value = i < 0 ? '' : attribute.slice(i + 1).trim();
    if (key === 'domain' && value) {
      cookie.domain = value;
    } else if (key === 'max-age' && /^-?\d+$/.test(value)) {
      maxAge = Number(value);
    } else if (key === 'expires') {
      const time = Date.parse(value);
      if (!isNaN(time)) {
        cookie.expiresAt = time;
      }
    } else if (key === 'path' && value.startsWith('/')) {
      cookie.path = value;
    } else if (key === 'secure') {
      cookie.secure = true;
    }
  }
  if (maxAge !== undefined) {
    cookie.expiresAt = Date.now() + maxAge * 1000;
  }
  return cookie;
};

const splitSetCookie = (value) => {
  if (!value || typeof value !== 'string') return [];
  return value.split(/,(?=\s*[^;,\s]+=)/).map(part => part.trim()).filter(Boolean);
};

/** Name -> value map of this author's cookies for the URL. */
export const getJarCookieMap = (author, url) => {
  const { host, path, secure } = requestParts(url);
  const map = {};
  if (!host) {
    return map;
  }
  const now = Date.now();
  const jar = readJarSync(providerAuthor(author));
  for (const domain of Object.keys(jar)) {
    if (!jar[domain]) continue;
    for (const [name, cookie] of Object.entries(jar[domain])) {
      if (
        domainMatches(host, domain, cookie.hostOnly) &&
        pathMatches(path, cookie.path) &&
        (!cookie.secure || secure) &&
        (cookie.expiresAt === null || cookie.expiresAt > now)
      ) {
        map[name] = cookie.value;
      }
    }
  }
  return map;
};

const toHeader = (map) =>
  Object.entries(map || {})
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');

const parseCookieHeader = (header) => {
  const map = {};
  if (!header || typeof header !== 'string') return map;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      map[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    }
  }
  return map;
};

/** Cookie header of this author's cookies for the URL ('' when none). */
export const getJarCookieHeader = (author, url) => toHeader(getJarCookieMap(author, url));

/**
 * Cookie header for a provider request: the jar's cookies plus the ones the
 * provider set itself, which win on a name clash.
 */
export const buildRequestCookieHeader = (author, url, supplied) => {
  if (supplied) {
    const map = parseCookieHeader(supplied);
    const jar = getJarCookieMap(author, url);
    for (const name of Object.keys(map)) {
      delete jar[name];
    }
    return toHeader({ ...map, ...jar });
  }
  return getJarCookieHeader(author, url);
};

/** Keep a redirect chain's cookies independent of concurrent mirror requests. */
export const updateRedirectCookieHeader = (url, sentHeader, responseCookies) => {
  const host = hostOf(url);
  const cookies = parseCookieHeader(sentHeader ?? '');
  for (const header of (responseCookies || [])) {
    for (const part of splitSetCookie(header)) {
      const cookie = parseSetCookie(part);
      if (!cookie || !host) continue;
      const domain = cookie.domain?.toLowerCase().replace(/^\./, '');
      if (domain && !domainMatches(host, domain, false)) continue;
      if (cookie.expiresAt != null && cookie.expiresAt <= Date.now()) {
        delete cookies[cookie.name];
      } else {
        cookies[cookie.name] = cookie.value;
      }
    }
  }
  return toHeader(cookies);
};

/** Saves Set-Cookie header values from a response to this author's jar. */
export const storeSetCookies = (author, url, headers) => {
  const cookies = [];
  for (const header of (headers || [])) {
    for (const part of splitSetCookie(header)) {
      const cookie = parseSetCookie(part);
      if (cookie) {
        cookies.push(cookie);
      }
    }
  }
  putCookies(author, url, cookies);
};

/** Saves cookies read from a WebView to this author's jar. */
export const storeJarCookies = (author, url, cookies) => putCookies(author, url, cookies);

/** Removes a cookie of this author for the URL. */
export const deleteJarCookie = (authorRaw, url, name) => {
  const host = hostOf(url);
  if (!host) {
    return;
  }
  const author = providerAuthor(authorRaw);
  const jar = readJarSync(author);
  for (const domain of Object.keys(jar)) {
    if (domainMatches(host, domain, false) && jar[domain]) {
      delete jar[domain][name];
    }
  }
  writeJar(author, jar);
};

export const clearJarCookies = (authorRaw) => {
  const author = providerAuthor(authorRaw);
  inMemoryJars.delete(author);
  AsyncStorage.removeItem(`${STORAGE_PREFIX}${author}`).catch(() => {});
};
