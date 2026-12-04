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
const hydrationPromises = new Map();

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

const mergeJarEntries = (persisted, current) => {
  const merged = {};
  for (const domain of Object.keys(persisted || {})) {
    if (persisted[domain] && typeof persisted[domain] === 'object') {
      merged[domain] = { ...persisted[domain] };
    }
  }
  for (const domain of Object.keys(current || {})) {
    if (current[domain] && typeof current[domain] === 'object') {
      merged[domain] = { ...(merged[domain] || {}), ...current[domain] };
    }
  }
  return merged;
};

export const ensureJarHydrated = (authorRaw) => {
  const author = providerAuthor(authorRaw);
  const existing = hydrationPromises.get(author);
  if (existing) {
    return existing;
  }
  if (!inMemoryJars.has(author)) {
    inMemoryJars.set(author, {});
  }
  const promise = AsyncStorage.getItem(`${STORAGE_PREFIX}${author}`)
    .then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            const current = inMemoryJars.get(author) || {};
            inMemoryJars.set(author, mergeJarEntries(parsed, current));
          }
        } catch (_) {}
      }
      return inMemoryJars.get(author) || {};
    })
    .catch(() => inMemoryJars.get(author) || {});
  hydrationPromises.set(author, promise);
  return promise;
};

const readJarSync = (author) => {
  let jar = inMemoryJars.get(author);
  if (!jar) {
    ensureJarHydrated(author);
    jar = inMemoryJars.get(author) || {};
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

const PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'net.uk', 'me.uk',
  'com.au', 'net.au', 'org.au', 'edu.au',
  'co.in', 'net.in', 'org.in', 'ac.in',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
  'co.kr', 'co.nz', 'org.nz',
  'com.br', 'net.br', 'org.br',
  'com.cn', 'net.cn', 'org.cn',
  'com.mx', 'com.tr', 'com.ar', 'com.tw', 'com.hk', 'com.sg',
  'co.za', 'co.il', 'com.ua', 'com.pl', 'com.es', 'co.id',
  'com.vn', 'com.my', 'com.ph', 'com.pk', 'com.eg', 'com.sa',
  'com.ng', 'co.ke', 'co.th', 'in.th', 'com.pe', 'com.co',
  'com.ve', 'com.ec', 'com.ru', 'net.ru', 'org.ru', 'pp.ru',
  'eu.org', 'uk.com', 'us.com', 'br.com', 'cn.com', 'de.com',
  'eu.com', 'gb.com', 'hu.com', 'jpn.com', 'kr.com', 'no.com',
  'qc.com', 'ru.com', 'sa.com', 'se.com', 'uy.com', 'za.com',
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev',
  'herokuapp.com', 'netlify.app', 'vercel.app', 'onrender.com',
  'appspot.com', 'blogspot.com', 'wordpress.com', 'firebaseapp.com',
  'web.app', 'cloudfront.net', 'amazonaws.com', 's3.amazonaws.com',
  'azurewebsites.net', 'repl.co', 'glitch.me', 'fly.dev',
  'railway.app', 'trycloudflare.com',
]);

const GENERIC_CCTLD_SLDS = new Set([
  'co', 'com', 'net', 'org', 'edu', 'gov', 'ac', 'mil', 'nom',
  'biz', 'info', 'me', 'ne', 'or', 'go', 'gr', 'gob', 'gouv',
  'gv', 'id', 'in', 'ltd', 'plc', 'sch',
]);

const isIpAddress = (host) => {
  if (!host) return false;
  if (host.includes(':') || (host.startsWith('[') && host.endsWith(']'))) return true;
  const octets = host.split('.');
  return octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255);
};

export const isPublicSuffix = (rawDomain) => {
  if (!rawDomain || typeof rawDomain !== 'string') return true;
  const domain = rawDomain.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!domain || isIpAddress(domain)) return true;
  const parts = domain.split('.');
  if (parts.length < 2) return true;
  if (PUBLIC_SUFFIXES.has(domain)) return true;
  if (parts.length === 2 && parts[1].length === 2 && GENERIC_CCTLD_SLDS.has(parts[0])) {
    return true;
  }
  return false;
};

const domainMatches = (host, domain, hostOnly) => {
  if (!host || !domain) return false;
  if (host === domain) return true;
  if (hostOnly || isIpAddress(host) || isIpAddress(domain)) return false;
  if (isPublicSuffix(domain)) return false;
  return host.endsWith(`.${domain}`);
};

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
    const attrDomain = cookie.domain?.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
    if (attrDomain && (isPublicSuffix(attrDomain) || !domainMatches(host, attrDomain, false))) {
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

const EXPIRES_WEEKDAY_RE = /^expires\s*=\s*[a-z]{3,9}$/i;
const COOKIE_ATTR_NAMES = new Set([
  'expires', 'max-age', 'domain', 'path', 'secure', 'httponly',
  'samesite', 'priority', 'partitioned',
]);

export const splitSetCookie = (value) => {
  if (!value || typeof value !== 'string') return [];
  const results = [];
  let start = 0;
  let inQuotes = false;

  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '"' && value[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes || ch !== ',') continue;

    // Preserve the comma inside `Expires=Wed, 21 Oct 2026 ...` HTTP-dates.
    const currentSlice = value.slice(start, i);
    const lastSemi = currentSlice.lastIndexOf(';');
    const currentSegment = (lastSemi >= 0 ? currentSlice.slice(lastSemi + 1) : currentSlice).trim();
    if (EXPIRES_WEEKDAY_RE.test(currentSegment)) {
      continue;
    }

    const rest = value.slice(i + 1).trimStart();
    const eqIdx = rest.indexOf('=');
    if (eqIdx <= 0) continue;
    const candidateName = rest.slice(0, eqIdx);
    if (/[;,\s]/.test(candidateName) || COOKIE_ATTR_NAMES.has(candidateName.toLowerCase())) {
      continue;
    }

    const part = currentSlice.trim();
    if (part) results.push(part);
    start = i + 1;
  }

  const tail = value.slice(start).trim();
  if (tail) results.push(tail);
  return results;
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
      const domain = cookie.domain?.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
      if (domain && (isPublicSuffix(domain) || !domainMatches(host, domain, false))) continue;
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
  hydrationPromises.delete(author);
  AsyncStorage.removeItem(`${STORAGE_PREFIX}${author}`).catch(() => {});
};

export const clearAllJarCookies = async () => {
  inMemoryJars.clear();
  hydrationPromises.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const jarKeys = (keys || []).filter(k => typeof k === 'string' && k.startsWith(STORAGE_PREFIX));
    if (jarKeys.length > 0) {
      await AsyncStorage.multiRemove(jarKeys);
    }
  } catch (_) {}
};
