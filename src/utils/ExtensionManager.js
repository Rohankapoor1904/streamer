import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import * as cheerio from 'cheerio';
import * as ExpoCrypto from 'expo-crypto';
import { openWebView, CLEAN_ANDROID_UA, COMMON_HEADERS } from './wafResolver';
import { getCookieHeader, saveCookies, setCookieString } from './cookieManager';
import { fetchMetaDetail } from './cinemeta';

const createCryptoShim = () => {
  return Object.freeze({
    CryptoDigestAlgorithm: Object.freeze({
      SHA1: 'SHA-1', SHA256: 'SHA-256', SHA384: 'SHA-384',
      SHA512: 'SHA-512', MD5: 'MD5',
    }),
    CryptoEncoding: Object.freeze({ HEX: 'hex', BASE64: 'base64' }),
    digestStringAsync: (algorithm, data, opts) => {
      const algoKey = String(algorithm || 'SHA256').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const selected = ExpoCrypto.CryptoDigestAlgorithm[algoKey] || ExpoCrypto.CryptoDigestAlgorithm.SHA256;
      return ExpoCrypto.digestStringAsync(selected, String(data || ''), opts);
    },
    digestString: (algorithm, data, opts) => {
      const algoKey = String(algorithm || 'SHA256').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const selected = ExpoCrypto.CryptoDigestAlgorithm[algoKey] || ExpoCrypto.CryptoDigestAlgorithm.SHA256;
      return ExpoCrypto.digestStringAsync(selected, String(data || ''), opts);
    },
    sha1: async (data) => {
      return ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA1, String(data || ''));
    },
    sha256: async (data) => {
      return ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA256, String(data || ''));
    },
    sha384: async (data) => {
      return ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA384, String(data || ''));
    },
    sha512: async (data) => {
      return ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA512, String(data || ''));
    },
    md5: async (data) => {
      return ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.MD5, String(data || ''));
    },
    randomUUID: () => {
      const hex = '0123456789abcdef';
      let uuid = '';
      for (let i = 0; i < 36; i++) {
        if (i === 8 || i === 13 || i === 18 || i === 23) uuid += '-';
        else if (i === 14) uuid += '4';
        else uuid += hex[Math.floor(Math.random() * 16)];
      }
      return uuid;
    },
  });
};

// Minimal AsyncStorage-backed key/value store matching the vega providerContext
// contract. Providers use it to persist tokens, cookies and resolved mirrors
// between calls; without it any provider touching kvStore throws.
const createKvStoreShim = (providerValue) => {
  const prefix = `@adm_provider_kv_${providerValue || 'shared'}_`;
  return {
    get: async (key) => {
      try { return await AsyncStorage.getItem(prefix + key); } catch (_) { return null; }
    },
    set: async (key, value) => {
      try { await AsyncStorage.setItem(prefix + key, String(value ?? '')); } catch (_) {}
    },
    remove: async (key) => {
      try { await AsyncStorage.removeItem(prefix + key); } catch (_) {}
    },
    getItem: async (key) => {
      try { return await AsyncStorage.getItem(prefix + key); } catch (_) { return null; }
    },
    setItem: async (key, value) => {
      try { await AsyncStorage.setItem(prefix + key, String(value ?? '')); } catch (_) {}
    },
    removeItem: async (key) => {
      try { await AsyncStorage.removeItem(prefix + key); } catch (_) {}
    },
  };
};

const createSandboxAxios = (customFetchFn, defaultBaseUrlGetter) => {
  const fn = async (urlOrConfig, config) => {
    let cfg = typeof urlOrConfig === 'string' ? { url: urlOrConfig, ...config } : (urlOrConfig || {});
    let reqUrl = cfg.url || '';
    if (reqUrl && !reqUrl.startsWith('http://') && !reqUrl.startsWith('https://') && !reqUrl.startsWith('data:') && !reqUrl.startsWith('blob:')) {
      const base = cfg.baseURL || (typeof defaultBaseUrlGetter === 'function' ? await defaultBaseUrlGetter() : '');
      if (base) {
        reqUrl = `${base.replace(/\/+$/, '')}/${reqUrl.replace(/^\/+/, '')}`;
        cfg.url = reqUrl;
      }
    }
    const res = await customFetchFn(cfg.url || reqUrl, {
      method: cfg.method || 'GET',
      headers: cfg.headers,
      body: cfg.data ? (typeof cfg.data === 'object' ? JSON.stringify(cfg.data) : cfg.data) : undefined,
    });
    const text = await res.text();
    let data = text;
    try {
      if (cfg.responseType !== 'text') data = JSON.parse(text);
    } catch (_) {}
    return {
      data,
      status: res.status,
      statusText: res.statusText || '',
      headers: res.headers,
      config: cfg,
      request: { url: cfg.url },
      text: async () => text,
      json: async () => {
        try { return JSON.parse(text); } catch (_) { return {}; }
      }
    };
  };

  fn.get = (url, cfg) => fn(url, { method: 'GET', ...cfg });
  fn.post = (url, data, cfg) => fn(url, { method: 'POST', data, ...cfg });
  fn.head = (url, cfg) => fn(url, { method: 'HEAD', ...cfg });
  fn.put = (url, data, cfg) => fn(url, { method: 'PUT', data, ...cfg });
  fn.delete = (url, cfg) => fn(url, { method: 'DELETE', ...cfg });
  fn.patch = (url, data, cfg) => fn(url, { method: 'PATCH', data, ...cfg });
  fn.request = (cfg) => fn(cfg);
  fn.create = (instanceCfg) => createSandboxAxios(customFetchFn, defaultBaseUrlGetter || (instanceCfg?.baseURL ? () => instanceCfg.baseURL : null));
  fn.defaults = { headers: { common: {} } };
  fn.CancelToken = { source: () => ({ token: {}, cancel: () => {} }) };
  fn.isCancel = () => false;

  return fn;
};

const base64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const jsAtob = (input) => {
  const str = String(input).replace(/=+$/, '');
  let output = '';
  if (str.length % 4 === 1) return '';
  for (
    let bc = 0, bs, buffer, idx = 0, char;
    (char = str.charAt(idx++));
    ~char && ((bs = bc % 4 ? bs * 64 + char : char), bc++ % 4)
      ? (output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6))))
      : 0
  ) {
    char = base64Chars.indexOf(char);
  }
  return output;
};

const jsBtoa = (input) => {
  const str = String(input);
  let output = '';
  for (
    let block, charCode, idx = 0, map = base64Chars;
    str.charAt(idx | 0) || ((map = '='), idx % 1);
    output += map.charAt(63 & (block >> (8 - (idx % 1) * 8)))
  ) {
    charCode = str.charCodeAt((idx += 3 / 4));
    if (charCode > 0xff) return '';
    block = (block << 8) | charCode;
  }
  return output;
};

/**
 * Hermes-compatible async→generator transpiler.
 *
 * Hermes's `new Function()` rejects code containing native `async/await` syntax.
 * Provider `.js` files downloaded from the manifest server may contain raw async
 * functions. This transformer converts them to __awaiter + function* patterns
 * (identical to TypeScript's ES5 `target: es5` output) so Hermes can execute them.
 *
 * Supported transformations:
 *  1. `async function name(...)  { ... }`  → `function name(...) { return __awaiter(this,arguments,void 0,function*(){...}); }`
 *  2. `async function(...)  { ... }`        → `function() { return __awaiter(this,arguments,void 0,function*(){...}); }`
 *  3. `async (...)  => { ... }`             → `((...) => __awaiter(this, void 0, void 0, function*() { ... }))`
 *  4. `async (...) => expr`                 → `((...) => __awaiter(this, void 0, void 0, function*() { return expr; }))`
 *  5. `await expr` → `yield expr` (inside generator bodies)
 *  6. Injects __awaiter + __generator polyfills at the top of the module.
 */
const ASYNC_POLYFILLS = `
var __awaiter = (this && this.__awaiter) || function(thisArg, _arguments, P, generator) {
  function adopt(value) { return value instanceof P ? value : new P(function(resolve) { resolve(value); }); }
  return new (P || (P = Promise))(function(resolve, reject) {
    function fulfilled(value) { try { step(generator.next(value)); } catch(e) { reject(e); } }
    function rejected(value) { try { step(generator["throw"](value)); } catch(e) { reject(e); } }
    function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
    step((generator = generator.apply(thisArg, _arguments || [])).next());
  });
};
var __generator = (this && this.__generator) || function(thisArg, body) {
  var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
  return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
  function verb(n) { return function(v) { return step([n, v]); }; }
  function step(op) {
    if (f) throw new TypeError("Generator is already executing.");
    while (_) try {
      if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
      if (y = 0, t) op = [op[0] & 2, t.value];
      switch (op[0]) {
        case 0: case 1: t = op; break;
        case 4: _.label++; return { value: op[1], done: false };
        case 5: _.label++; y = op[1]; op = [0]; continue;
        case 7: op = _.ops.pop(); _.trys.pop(); continue;
        default:
          if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
          if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
          if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
          if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
          if (t[2]) _.ops.pop();
          _.trys.pop(); continue;
      }
      op = body.call(thisArg, _);
    } catch(e) { op = [6, e]; y = 0; } finally { f = t = 0; }
    if (op[0] & 5) throw op[1]; return { value: op[2] ? op[1] : void 0, done: true };
  }
};
`;

/**
 * Hermes-compatible async→generator source transpiler.
 *
 * Hermes's new Function() rejects code containing native async/await syntax.
 * This transpiler converts all async patterns to __awaiter + function* generator
 * patterns (identical to TypeScript ES5 target output) using recursive brace tracking.
 *
 * Handles:
 *  - `async function name(params) { body }` → `function name(params) { return __awaiter(..., function*() { body }); }`
 *  - `async (params) => { body }` → `(params) => __awaiter(..., function*() { body })`
 *  - Nested async functions (recursive processing of body)
 *  - `await expr` → `yield expr`
 */
/**
 * Replaces `await <UnaryExpr>` with `(yield (<UnaryExpr>))`.
 * Ensures yield has proper expression precedence when evaluated by Hermes.
 */
function replaceAwaitWithYield(body) {
  if (typeof body !== 'string' || !body.includes('await')) return body;
  let result = '';
  let i = 0;
  while (i < body.length) {
    if (body.slice(i, i + 5) === 'await' && (i === 0 || /[\s\(\[\{;,=!:?&|+\-*\/<>]/.test(body[i - 1])) && (i + 5 >= body.length || /[\s\(\[\{]/.test(body[i + 5]))) {
      i += 5;
      while (i < body.length && /\s/.test(body[i])) i++;
      
      const exprStart = i;
      let depthParen = 0, depthBracket = 0, depthBrace = 0;
      
      while (i < body.length) {
        const c = body[i];
        if (c === '"' || c === "'" || c === '`') {
          const q = c;
          i++;
          while (i < body.length && body[i] !== q) { if (body[i] === '\\') i++; i++; }
        } else if (c === '(') { depthParen++; }
        else if (c === ')') {
          if (depthParen === 0) break;
          depthParen--;
        } else if (c === '[') { depthBracket++; }
        else if (c === ']') {
          if (depthBracket === 0) break;
          depthBracket--;
        } else if (c === '{') { depthBrace++; }
        else if (c === '}') {
          if (depthBrace === 0) break;
          depthBrace--;
        } else if (depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
          if (c === ';' || c === ',' || c === '\n' || c === '}' || c === ')' || c === ']') break;
          if (c === '=' || c === '+' || c === '-' || c === '*' || c === '/' || c === '%' || c === '<' || c === '>' || c === '?' || c === ':') break;
          if (c === '|' || c === '&' || c === '^') break;
        }
        i++;
      }
      
      const rawExpr = body.slice(exprStart, i).trim();
      const processedExpr = replaceAwaitWithYield(rawExpr);
      result += `(yield (${processedExpr}))`;
    } else if (body[i] === '"' || body[i] === "'" || body[i] === '`') {
      const q = body[i];
      const start = i;
      i++;
      while (i < body.length && body[i] !== q) { if (body[i] === '\\') i++; i++; }
      i++;
      result += body.slice(start, i);
    } else {
      result += body[i];
      i++;
    }
  }
  return result;
}

/**
 * Hermes-compatible async→generator source transpiler.
 * Converts all async patterns to __awaiter + function* generator patterns.
 */
function transpileAsyncToGenerator(code) {
  if (typeof code !== 'string') return code;
  if (!code.includes('async')) return code;
  try {
    let result = code;
    let changed = true;
    let iterations = 0;
    while (changed && iterations < 60) {
      changed = false;
      iterations++;

      // Transform `async function name(...) {` or `async function(...) {`
      const namedRe = /\basync\s+function\s*([\w$]*)\s*(\([^{]*\))\s*\{/g;
      let match;
      while ((match = namedRe.exec(result)) !== null) {
        const openPos = match.index + match[0].length - 1;
        const closePos = _findMatchingBrace(result, openPos);
        if (closePos === -1) continue;

        const name = match[1];
        const params = match[2];
        const rawBody = result.slice(openPos + 1, closePos);
        const bodyWithYield = replaceAwaitWithYield(rawBody);
        const transpiledBody = transpileAsyncToGenerator(bodyWithYield);
        const header = name
          ? 'function ' + name + params + ' { return __awaiter(this, arguments, void 0, function*() {'
          : 'function' + params + ' { return __awaiter(this, arguments, void 0, function*() {';
        const footer = '}); }';

        result = result.slice(0, match.index) + header + transpiledBody + footer + result.slice(closePos + 1);
        changed = true;
        break;
      }
      if (changed) continue;

      // Transform `async (params) => {` or `async() => {` or `async param => {`
      const arrowRe = /\basync\s*(\([^{]*\)|[\w$]+)\s*=>\s*\{/g;
      while ((match = arrowRe.exec(result)) !== null) {
        const openPos = match.index + match[0].length - 1;
        const closePos = _findMatchingBrace(result, openPos);
        if (closePos === -1) continue;

        const params = match[1];
        const normalizedParams = params.startsWith('(') ? params : ('(' + params + ')');
        const rawBody = result.slice(openPos + 1, closePos);
        const bodyWithYield = replaceAwaitWithYield(rawBody);
        const transpiledBody = transpileAsyncToGenerator(bodyWithYield);
        const header = normalizedParams + ' => __awaiter(this, void 0, void 0, function*() {';
        const footer = '})';

        result = result.slice(0, match.index) + header + transpiledBody + footer + result.slice(closePos + 1);
        changed = true;
        break;
      }
    }

    return result;
  } catch (e) {
    console.warn('[transpileAsync] Transform failed, using original code:', e && e.message);
    return code;
  }
}

/**
 * Finds the index of the closing `}` that matches the opening `{` at openPos.
 * Skips string literals and comments to avoid false matches.
 */
function _findMatchingBrace(code, openPos) {
  let depth = 0;
  for (let i = openPos; i < code.length; i++) {
    const c = code[i];
    if (c === '{') { depth++; }
    else if (c === '}') { depth--; if (depth === 0) return i; }
    else if (c === '"' || c === "'" || c === '`') {
      const q = c;
      i++;
      while (i < code.length && code[i] !== q) { if (code[i] === '\\') i++; i++; }
    } else if (c === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length - 1 && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i++;
    }
  }
  return -1;
}

// --- Hermes Function & eval global patch ---
// Hermes's native Function constructor rejects code containing native `async/await` syntax.
// Provider scripts (such as cinejoy chunk unpacker in autoEmbed, deobfuscators, etc.) invoke
// `new Function(...)` or `eval(...)` at runtime. This patch transparently transpiles any async/await
// code into generator + __awaiter so Hermes can execute it without throwing SyntaxError.
(function installHermesFunctionPatch() {
  try {
    const targetGlobal = typeof globalThis !== 'undefined' ? globalThis : (typeof global !== 'undefined' ? global : {});
    const OriginalFunction = targetGlobal.Function;
    if (!OriginalFunction || OriginalFunction.__hermesPatched__) return;

    function HermesFunction(...args) {
      if (args.length === 0) return new OriginalFunction();
      let body = args[args.length - 1];
      const params = args.slice(0, args.length - 1);
      if (typeof body === 'string' && (body.includes('async ') || body.includes('async(') || body.includes('await ') || body.includes('await('))) {
        body = ASYNC_POLYFILLS + transpileAsyncToGenerator(body);
      }
      return new OriginalFunction(...params, body);
    }
    HermesFunction.prototype = OriginalFunction.prototype;
    HermesFunction.__hermesPatched__ = true;

    targetGlobal.Function = HermesFunction;
    if (typeof global !== 'undefined') global.Function = HermesFunction;
  } catch (e) {
    console.warn('[ExtensionManager] Failed to install Hermes Function patch:', e?.message || e);
  }
})();




const PROVIDERS_KEY = '@adm_installed_providers_v1';
const ACTIVE_SOURCE_KEY = '@adm_active_provider_source_v1';
const PROVIDER_SOURCES_KEY = '@adm_provider_sources_v1';
const DISABLED_PROVIDERS_KEY = '@adm_disabled_providers_v1';


const DEFAULT_SOURCE = {
  author: 'vega-org',
  url: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
};

// ─── Utility: yield the JS event loop for a frame ─────────────────────────────
const yieldToUI = () => new Promise(resolve => setTimeout(resolve, 0));

// Phase 1 (source-card discovery) budget per search query. The old 6s was far
// too tight: provider bundles are compiled on the RN JS thread, so a burst of
// concurrent compiles regularly pushed a healthy provider past the deadline and
// it was dropped without any trace.
const PHASE1_POSTS_TIMEOUT_MS = 15000;
// Concurrency has to stay near the compiled-module LRU capacity, otherwise the
// cache thrashes and providers are recompiled over and over mid-flight.
const PHASE1_CONCURRENCY = 6;

// ─── Provider base-URL registry keys ─────────────────────────────────────────
// A provider's `value` in manifest.json is NOT always the key it uses to look up
// its own base URL. Each provider bundle calls an internal `getBaseUrl("<key>")`
// that reads `providerGlobal.__vegaProviderBaseUrlCache__.data[<key>]`, and those
// keys match the (case-sensitive) keys in the upstream urls.json.
//
// This table was generated by scanning every `dist/<value>/posts.js` bundle in
// vega-org/vega-providers for `getBaseUrl("...")`. Without it the lookup misses
// and the provider falls back to a relative URL, which throws and silently drops
// the provider from the results.
const PROVIDER_URL_KEY_ALIASES = {
  mod: 'Moviesmod',
  moviesmod: 'Moviesmod',
  uhd: 'UhdMovies',
  uhdmovies: 'UhdMovies',
  topmovies: 'Topmovies',
  vega: 'Vega',
  vegamovies: 'Vega',
  hdhub4u: 'hdhub',
  hdhub: 'hdhub',
  katmovies: 'kat',
  kat: 'kat',
  katmoviefix: 'katmoviefix',
  luxmovies: 'lux',
  rogmovies: 'lux',
  lux: 'lux',
  world4u: 'w4u',
  world4ufree: 'w4u',
  w4u: 'w4u',
  netflixmirror: 'nfMirror',
  primemirror: 'nfMirror',
  nfmirror: 'nfMirror',
  skymoviehd: 'skymovieshd',
  skymovieshd: 'skymovieshd',
  tokyoinsider: 'tokyoinsider',
  kmmovies: 'kmmovies',
  joya9tv: 'joya9tv',
  cinemaluxe: 'cinemaLuxe',
  protonmovies: 'protonMovies',
  kisskh: 'kissKh',
  moviebox: 'movieBoxWeb',
  movieboxweb: 'movieBoxWeb',
  gokuhd: 'gokuHD',
  mkvdrama: 'mkvDrama',
  eonmovies: 'eonMovies',
  kickassanime: 'kickAssAnime',
  cinewood: '1cinevood',
  cinevood: 'cinevood',
  multimovies: 'multi',
  multi: 'multi',
  moviesdrive: 'drive',
  drive: 'drive',
  extramovies: 'extra',
  extra: 'extra',
  // These providers proxy through the shared consumet API rather than their own site.
  flixhq: 'consumet',
  hianime: 'consumet',
};

// Resolve the registry key a provider expects, given its manifest `value`.
const providerUrlKey = (providerValue) => {
  const raw = String(providerValue || '');
  const lower = raw.toLowerCase().trim();
  return PROVIDER_URL_KEY_ALIASES[lower] || raw;
};

// Look up a provider's base URL across the urls.json / domains registries using
// the alias table above, tolerating case differences in either direction.
const resolveProviderBaseUrl = (providerValue, urlsJson, domains, fallbacks = null) => {
  const canonical = providerUrlKey(providerValue);
  const candidates = [canonical, String(providerValue || '')];

  const readFrom = (registry) => {
    if (!registry || typeof registry !== 'object') return '';
    const keys = Object.keys(registry);
    for (const candidate of candidates) {
      if (!candidate) continue;
      const exact = registry[candidate] !== undefined
        ? candidate
        : keys.find(k => k.toLowerCase() === candidate.toLowerCase());
      if (!exact) continue;
      const val = registry[exact];
      const resolved = typeof val === 'object' && val?.url ? val.url : (typeof val === 'string' ? val : '');
      if (resolved) return String(resolved).replace(/\/+$/, '');
    }
    return '';
  };

  return readFrom(urlsJson) || readFrom(domains) || readFrom(fallbacks) || '';
};

// ─── Utility: promise with timeout ───────────────────────────────────────────
const withTimeout = (promise, ms, label = 'operation') =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`[ExtensionManager] Timeout: ${label} exceeded ${ms}ms`)), ms)
    ),
  ]);

// --- Parse rich details from provider post title ---
// Example titles from VegaMovies:
//   "Obsession (2026) WEB-DL Dual Audio (Hindi DD5.1 + English DD5.1) Prime Video: 480p [400MB] | 720p [925MB]"
//   "Inception 1080p BluRay x264 {Hindi-Korean} [2.1GB]"
const parsePostTitleDetails = (title = '', targetQuality = null) => {
  const result = { size: null, quality: null, languages: [] };
  if (!title || typeof title !== 'string') return result;

  // --- Quality: look for 4K, 2160p, 1080p, 720p, 480p, 360p
  const qualMatch = title.match(/\b(4K|2160p?|1080p?|720p?|480p?|360p?|UHD|FHD|HD|SD)\b/i);
  if (qualMatch) {
    result.quality = normalizeQuality(qualMatch[1]);
  }

  // --- File size: look for quality-specific size first
  let bestSize = null;
  const effectiveQuality = targetQuality || result.quality;
  if (effectiveQuality) {
    const qClean = String(effectiveQuality).toLowerCase().replace(/[p\s]/g, '').trim();
    if (qClean) {
      const idx = title.toLowerCase().indexOf(qClean);
      if (idx !== -1) {
        const sub = title.slice(idx);
        const matchSub = sub.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib))\s*(?:\]|\)|\})?/i);
        if (matchSub) {
          const raw = matchSub[1].trim();
          const parts = raw.match(/([\d.]+)\s*([a-zA-Z]+)/);
          if (parts) {
            bestSize = `${parts[1]} ${parts[2].toUpperCase().replace('I', '')}`;
          } else {
            bestSize = raw.toUpperCase();
          }
        }
      }
    }
  }

  // Fallback to size anywhere in the title
  if (!bestSize) {
    const sizeMatch = title.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib))\s*(?:\]|\)|\})?/i);
    if (sizeMatch) {
      const raw = sizeMatch[1].trim();
      const parts = raw.match(/([\d.]+)\s*([a-zA-Z]+)/);
      if (parts) {
        bestSize = `${parts[1]} ${parts[2].toUpperCase().replace('I', '')}`;
      } else {
        bestSize = raw.toUpperCase();
      }
    }
  }
  result.size = bestSize;

  // --- Languages: look for (Hindi DD5.1 + English DD5.1), {Hindi-Korean}, "Dual Audio", "Multi Audio"
  const langFlags = {
    hindi: '🇮🇳',
    english: '🇬🇧',
    korean: '🇰🇷',
    japanese: '🇯🇵',
    chinese: '🇨🇳',
    tamil: '🇮🇳',
    telugu: '🇮🇳',
    spanish: '🇪🇸',
    french: '🇫🇷',
    german: '🇩🇪',
    italian: '🇮🇹',
    portuguese: '🇵🇹',
    russian: '🇷🇺',
  };

  // Extract from parentheses like (Hindi DD5.1 + English DD5.1) or {Hindi-Korean}
  const langBlocks = [...(title.matchAll(/[({]([\w\s+\-,.]+?)[)}]/g) || [])];
  const found = new Set();
  for (const block of langBlocks) {
    const text = block[1].toLowerCase();
    for (const [lang, flag] of Object.entries(langFlags)) {
      if (text.includes(lang) && !found.has(flag)) {
        found.add(flag);
      }
    }
  }
  // Also check direct mentions in the whole title
  const lowerTitle = title.toLowerCase();
  for (const [lang, flag] of Object.entries(langFlags)) {
    if (lowerTitle.includes(lang) && !found.has(flag)) {
      found.add(flag);
    }
  }

  // Dual Audio / Multi Audio shorthand
  if (lowerTitle.includes('dual audio') || lowerTitle.includes('multi audio')) {
    if (!found.has('🌐')) found.add('🌐');
  }

  result.languages = [...found];
  return result;
};

// ─── Resolve target URLs (url/reurl, double base64/plain) in script tags ─────
global.extractUrlFromScript = (html) => {
  if (!html || typeof html !== 'string') return '';
  const decodeB64 = jsAtob;
  const doubleMatch = html.match(/var\s+\w*url\s*=\s*atob\(atob\(['"]([^'"]+)['"]\)\)/i);
  if (doubleMatch && doubleMatch[1]) {
    try {
      const decoded = decodeB64(doubleMatch[1]);
      return decodeB64(decoded);
    } catch (_) {}
  }
  const plainMatch = html.match(/var\s+\w*url\s*=\s*['"]([^'"]+)['"]/i);
  if (plainMatch && plainMatch[1]) {
    const val = plainMatch[1];
    if (val.includes('r=')) {
      try {
        const base64Part = val.split('r=')[1];
        return decodeB64(base64Part);
      } catch (_) {}
    }
    return val;
  }
  return '';
};

// ─── Normalise quality from numeric, resolution, or tag strings ─────────────
const normalizeQuality = (rawQuality) => {
  if (!rawQuality) return 'HD';
  const s = String(rawQuality).trim();
  if (/\b(4k|2160p?|uhd)\b/i.test(s)) return '4K';
  if (/\b(1080p?|fhd)\b/i.test(s)) return '1080p';
  if (/\b(720p?|hd)\b/i.test(s)) return '720p';
  if (/\b(480p?|sd)\b/i.test(s)) return '480p';
  if (/\b(360p?)\b/i.test(s)) return '360p';
  // Already has a trailing 'p'
  if (/^\d+p$/i.test(s)) return s;
  // Numeric only → append 'p'
  if (/^\d+$/.test(s)) return s + 'p';
  return s;
};

// ─── Smart Title & Year Matching Utilities ───────────────────────────────────

const sanitizeTitle = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const extractCoreTitle = (rawTitle = '') => {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let cleaned = rawTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ');

  // Strip technical noise tags but preserve actual title words
  cleaned = cleaned
    .replace(/\b(4k|2160p|1080p|720p|480p|360p|hdrip|web-dl|webrip|bluray|hdtv|x264|x265|hevc|aac|dss|dd5\.1|dual audio|multi audio|hindi|english|korean|japanese|tamil|telugu|bengali|marathi|punjabi|kannada|malayalam|org|esub|esubs|full movie|download|movie|stream)\b/gi, ' ')
    .replace(/\[\s*[\d.]+\s*(?:mb|gb|mib|gib)\s*\]/gi, ' ')
    .replace(/\b[\d.]+\s*(?:mb|gb|mib|gib)\b/gi, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned;
};

const calculateLevenshteinSimilarity = (s1, s2) => {
  if (s1 === s2) return 1.0;
  if (!s1.length || !s2.length) return 0.0;

  const len1 = s1.length;
  const len2 = s2.length;
  const track = Array(len2 + 1).fill(null).map(() => Array(len1 + 1).fill(null));

  for (let i = 0; i <= len1; i += 1) track[0][i] = i;
  for (let j = 0; j <= len2; j += 1) track[j][0] = j;

  for (let j = 1; j <= len2; j += 1) {
    for (let i = 1; i <= len1; i += 1) {
      const indicator = s1[i - 1] === s2[j - 1] ? 0 : 1;
      track[j][i] = Math.min(
        track[j][i - 1] + 1,
        track[j - 1][i] + 1,
        track[j - 1][i - 1] + indicator
      );
    }
  }

  const distance = track[len2][len1];
  const maxLength = Math.max(len1, len2);
  return 1.0 - (distance / maxLength);
};

const isExactTitleAndYearMatch = (meta, postTitle, streamType) => {
  if (!postTitle || typeof postTitle !== 'string') return { match: false, reason: 'empty_title' };

  const rawMetaTitle = meta?.name || meta?.title || '';
  const rawYearStr = meta?.year ? String(meta.year) : '';
  const queryYearMatch = rawYearStr.match(/\b(19\d{2}|20\d{2})\b/);
  const queryYear = queryYearMatch ? queryYearMatch[1] : '';

  const normQueryCore = extractCoreTitle(rawMetaTitle);
  const normPostCore = extractCoreTitle(postTitle);

  if (!normQueryCore || !normPostCore) {
    return { match: true, score: 80, ratio: 0.8 }; // Fallback lenient match
  }

  // 1. Stream Type Verification
  const isExplicitTvPattern = /\b(season\s*\d+|s\d{1,2}e\d{1,2}|complete\s+series|complete\s+season|all\s+seasons|s0\d|s[1-9]\b)\b/i.test(postTitle);
  if (streamType === 'movie' && isExplicitTvPattern && !/\b(episode\s+[ivx\d]+|part\s+[ivx\d]+|collection)\b/i.test(rawMetaTitle)) {
    return { match: false, score: 0, reason: 'tv_season_in_movie_search' };
  }
  if (streamType === 'series') {
    const isExplicitMoviePattern = /\b(full\s+movie|hindi\s+movie|dual\s+audio\s+movie|movie\s+download)\b/i.test(postTitle) && !isExplicitTvPattern;
    if (isExplicitMoviePattern && !/\bmovie\b/i.test(rawMetaTitle)) {
      return { match: false, score: 0, reason: 'movie_in_tv_search' };
    }
  }

  // 2. Release Year Verification (Allow up to 2 years tolerance for WEB-DL / OTT release dates)
  if (streamType !== 'series') {
    const postYearMatch = postTitle.match(/\b(19\d{2}|20\d{2})\b/);
    if (queryYear && postYearMatch && /^\d{4}$/.test(queryYear)) {
      const postYear = parseInt(postYearMatch[1], 10);
      const qYear = parseInt(queryYear, 10);
      if (!isNaN(postYear) && !isNaN(qYear) && Math.abs(postYear - qYear) > 2) {
        return { match: false, reason: `year_mismatch (query: ${queryYear}, post: ${postYear})` };
      }
    }
  }

  // 3. Exact Core Match
  if (normQueryCore === normPostCore) {
    return { match: true, score: 200, ratio: 1.0 };
  }

  // 4. Substring / Inclusion check
  if (normPostCore.includes(normQueryCore) || normQueryCore.includes(normPostCore)) {
    return { match: true, score: 180, ratio: 0.9 };
  }

  // 5. Word Token Overlap Match
  const queryWords = normQueryCore.split(/\s+/).filter(w => w.length > 1);
  const postWords = new Set(normPostCore.split(/\s+/).filter(w => w.length > 1));
  const matchedWords = queryWords.filter(w => postWords.has(w));

  const overlapRatio = queryWords.length > 0 ? matchedWords.length / queryWords.length : 0;
  if (overlapRatio >= 0.30) {
    return { match: true, score: Math.round(100 + overlapRatio * 50), ratio: overlapRatio };
  }

  // 6. Similarity Ratio (Levenshtein) - relaxed threshold (>= 0.35)
  const ratio = calculateLevenshteinSimilarity(normQueryCore, normPostCore);
  if (ratio < 0.35) {
    return { match: false, reason: `similarity_below_threshold (${ratio.toFixed(2)} < 0.35)`, score: Math.round(ratio * 100), ratio };
  }

  return { match: true, score: Math.round(ratio * 100), ratio };
};

const DEFAULT_MANIFEST = [
  { value: 'vega', display_name: 'VMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'autoEmbed', display_name: 'MultiStream', version: '1.0.0', type: 'global', disabled: false },
  { value: 'drive', display_name: 'MoviesDrive', version: '1.0.0', type: 'global', disabled: false },
  { value: 'multi', display_name: 'MultiMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: '4khdhub', display_name: '4khdHub', version: '1.0.0', type: 'global', disabled: false },
  { value: '1cinevood', display_name: 'Cinewood', version: '1.0.0', type: 'global', disabled: false },
  { value: 'world4u', display_name: 'World4uFree', version: '1.0.0', type: 'global', disabled: false },
  { value: 'katmovies', display_name: 'KatMoviesHd', version: '1.0.0', type: 'global', disabled: false },
  { value: 'mod', display_name: 'MoviesMod', version: '1.0.0', type: 'global', disabled: false },
  { value: 'uhd', display_name: 'UHDMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'protonMovies', display_name: 'ProtonMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'cinemaLuxe', display_name: 'CinemaLuxe', version: '1.0.0', type: 'global', disabled: false },
  { value: 'filmyfly', display_name: 'FilmyFly', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movieBox', display_name: 'MovieBox App', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movieBoxWeb', display_name: 'MovieBox Web', version: '1.0.0', type: 'global', disabled: false },
  { value: 'gokuHD', display_name: 'GokuHD', version: '1.0.0', type: 'global', disabled: false },
  { value: 'mkvDrama', display_name: 'MKVDrama', version: '1.0.0', type: 'global', disabled: false },
  { value: 'eonMovies', display_name: 'EonMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movies4u', display_name: 'Movies4U', version: '1.0.0', type: 'global', disabled: false },
  { value: 'kmMovies', display_name: 'KmMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'zeefliz', display_name: 'Zeefliz', version: '1.0.0', type: 'global', disabled: false },
  { value: 'katMovieFix', display_name: 'KatMovieFix', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ringz', display_name: 'Ringz', version: '1.0.0', type: 'global', disabled: false },
  { value: 'netflixMirror', display_name: 'NetflixMirror', version: '1.0.0', type: 'global', disabled: false },
  { value: 'primeMirror', display_name: 'PrimeMirror', version: '1.0.0', type: 'global', disabled: false },
  { value: 'hdhub4u', display_name: 'HdHub4u', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ogomovies', display_name: 'Ogomovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'a111477', display_name: 'A.111477', version: '1.0.0', type: 'global', disabled: false },
  { value: 'vadapav', display_name: 'VadaPav', version: '1.0.0', type: 'global', disabled: false },
  { value: 'moviesApi', display_name: 'MoviesAPI', version: '1.0.0', type: 'global', disabled: false },
  { value: 'moviezwap', display_name: 'MoviezWap', version: '1.0.0', type: 'global', disabled: false },
  { value: 'showbox', display_name: 'ShowBox', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ridoMovies', display_name: 'RidoMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'flixhq', display_name: 'FlixHQ', version: '1.0.0', type: 'global', disabled: false },
  { value: 'primewire', display_name: 'Primewire', version: '1.0.0', type: 'global', disabled: false },
  { value: 'hiAnime', display_name: 'HiAnime', version: '1.0.0', type: 'global', disabled: false },
  { value: 'animetsu', display_name: 'Animetsu', version: '1.0.0', type: 'global', disabled: false },
  { value: 'tokyoInsider', display_name: 'TokyoInsider', version: '1.0.0', type: 'global', disabled: false },
  { value: 'kissKh', display_name: 'KissKh', version: '1.0.0', type: 'global', disabled: false },
  { value: 'dooflix', display_name: 'Dooflix', version: '1.0.0', type: 'global', disabled: false },
  { value: 'luxMovies', display_name: 'RogMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'topmovies', display_name: 'TopMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'guardahd', display_name: 'GuardaHD', version: '1.0.0', type: 'global', disabled: false },
  { value: 'skyMovieHD', display_name: 'SkyMovieHD', version: '1.0.0', type: 'global', disabled: false },
  { value: 'Joya9tv', display_name: 'Joya9tv', version: '1.0.0', type: 'global', disabled: false },
  { value: 'uniquestream', display_name: 'AnimeStream', version: '1.0.0', type: 'global', disabled: false },
  { value: 'torrentio', display_name: 'Torrentio', version: '1.0.0', type: 'global', disabled: false },
  { value: 'cinefreak', display_name: 'CineFreak', version: '1.0.0', type: 'global', disabled: false },
  { value: 'anikoto', display_name: 'Anikoto', version: '1.8', type: 'anime', disabled: false },
  { value: 'kickAssAnime', display_name: 'KickAssAnime', version: '1.4', type: 'anime', disabled: false },
];

class ExtensionManager {
  constructor() {
    this.activeSource = DEFAULT_SOURCE;
    this.sources = [DEFAULT_SOURCE];
    this.installedProviders = [];
    this.disabledProviders = new Set();
    this.rawProviderFiles = new Map(); // providerValue → { posts, stream, catalog, meta, episodes } (raw string storage, <2MB)
    this.loadedModules = new Map(); // LRU Cache: providerValue → compiled modules
    // Must stay >= PHASE1_CONCURRENCY, otherwise modules are evicted while still
    // in flight and every provider gets recompiled repeatedly on the JS thread.
    this.MAX_ACTIVE_COMPILED_MODULES = 12;
    this.isInitialized = false;
    this.isSyncing = false;
    this.cachedUrlsData = null;
    this.cachedDomainsData = null;
    this._providerListeners = [];
  }

  getSeedUrls() {
    const seed = {};
    const fallbacks = {
      vega: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      vegamovies: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      vmovies: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      drive: { name: 'moviesdrive', url: 'https://new3.moviesdrive.futbol' },
      moviesdrive: { name: 'moviesdrive', url: 'https://new3.moviesdrive.futbol' },
      multi: { name: 'multimovies', url: 'https://multimovies.fyi' },
      multimovies: { name: 'multimovies', url: 'https://multimovies.fyi' },
      '4khdhub': { name: '4khdhub', url: 'https://4khdhub.one' },
      '1cinevood': { name: '1cinevood', url: 'https://1cinevood.run' },
      cinewood: { name: '1cinevood', url: 'https://1cinevood.run' },
      cinevood: { name: '1cinevood', url: 'https://1cinevood.run' },
      w4u: { name: 'world4ufree', url: 'https://world4ufree.diy' },
      world4u: { name: 'world4ufree', url: 'https://world4ufree.diy' },
      world4ufree: { name: 'world4ufree', url: 'https://world4ufree.diy' },
      kat: { name: 'katmovies', url: 'https://katmoviehd.pet' },
      katmovies: { name: 'katmovies', url: 'https://katmoviehd.pet' },
      katmovieshd: { name: 'katmovies', url: 'https://katmoviehd.pet' },
      katmoviefix: { name: 'katmoviefix', url: 'https://katmoviefix.study' },
      mod: { name: 'moviesmod', url: 'https://moviesmod.zone' },
      moviesmod: { name: 'moviesmod', url: 'https://moviesmod.zone' },
      uhd: { name: 'uhdmovies', url: 'https://uhdmovies.autos' },
      uhdmovies: { name: 'uhdmovies', url: 'https://uhdmovies.autos' },
      lux: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      luxmovies: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      rogmovies: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      hdhub: { name: 'hdhub4u', url: 'https://hdhub4u.observer' },
      hdhub4u: { name: 'hdhub4u', url: 'https://hdhub4u.observer' },
      protonmovies: { name: 'protonmovies', url: 'https://protonmovies.lat' },
      cinemaluxe: { name: 'cinemaluxe', url: 'https://cinemaluxe.town' },
      filmyfly: { name: 'filmyfly', url: 'https://filmyfly.diy' },
      gokuhd: { name: 'gokuhd', url: 'https://gokuhd.com' },
      mkvdrama: { name: 'mkvdrama', url: 'https://mkvdrama.com' },
      eonmovies: { name: 'eonmovies', url: 'https://eonmovies.com' },
      movies4u: { name: 'movies4u', url: 'https://movies4u.ax' },
      kmmovies: { name: 'kmmovies', url: 'https://kmmovies.online' },
      zeefliz: { name: 'zeefliz', url: 'https://zeefliz.life' },
      ringz: { name: 'ringz', url: 'https://ringz.top' },
      netflixmirror: { name: 'nfmirror', url: 'https://netflixmirror.com' },
      nfmirror: { name: 'nfmirror', url: 'https://netflixmirror.com' },
      primemirror: { name: 'primemirror', url: 'https://primemirror.com' },
      ogomovies: { name: 'ogomovies', url: 'https://ogomovies.lat' },
      a111477: { name: 'a111477', url: 'https://a.111477.xyz' },
      vadapav: { name: 'vadapav', url: 'https://vadapav.mov' },
      moviezwap: { name: 'moviezwap', url: 'https://moviezwap.org' },
      showbox: { name: 'showbox', url: 'https://showbox.media' },
      ridomovies: { name: 'ridomovies', url: 'https://ridomovies.tv' },
      flixhq: { name: 'flixhq', url: 'https://flixhq.to' },
      consumet: { name: 'consumet', url: 'https://api.consumet.org' },
      primewire: { name: 'primewire', url: 'https://primewire.tf' },
      hianime: { name: 'hianime', url: 'https://hianime.to' },
      animetsu: { name: 'animetsu', url: 'https://animetsu.cc' },
      tokyoinsider: { name: 'tokyoinsider', url: 'https://tokyoinsider.com' },
      kisskh: { name: 'kisskh', url: 'https://kisskh.co' },
      dooflix: { name: 'dooflix', url: 'https://dooflix.app' },
      topmovies: { name: 'topmovies', url: 'https://moviesleech.art' },
      guardahd: { name: 'guardahd', url: 'https://guardahd.stream' },
      skymovieshd: { name: 'skymovieshd', url: 'https://skymovieshd.ink' },
      skymoviehd: { name: 'skymovieshd', url: 'https://skymovieshd.ink' },
      joya9tv: { name: 'joya9tv', url: 'https://joya9tv1.com' },
      cinefreak: { name: 'cinefreak', url: 'https://cinefreak.net' },
      anikoto: { name: 'anikoto', url: 'https://anikototv.to' },
      kickassanime: { name: 'kickassanime', url: 'https://kaa.lt' },
      autoembed: { name: 'autoembed', url: 'https://autoembed.cc' },
      movieboxweb: { name: 'movieboxweb', url: 'https://officialmoviebox.com' },
      moviebox: { name: 'moviebox', url: 'https://officialmoviebox.com' },
      extra: { name: 'extra', url: 'https://extramovies.ist' },
      moviesapi: { name: 'moviesapi', url: 'https://vidspark.to' },
      '9xflix': { name: '9xflix', url: 'https://soft-water-2a42.flixoflixx.workers.dev' },
      uniquestream: { name: 'uniquestream', url: 'https://uniquestream.net' },
      torrentio: { name: 'torrentio', url: 'https://torrentio.strem.fun' },
    };

    Object.assign(seed, fallbacks);

    if (this.cachedDomainsData && typeof this.cachedDomainsData === 'object') {
      for (const [k, v] of Object.entries(this.cachedDomainsData)) {
        if (v) {
          const entry = typeof v === 'string' ? { name: k, url: v } : v;
          seed[k] = entry;
          seed[k.toLowerCase()] = entry;
        }
      }
    }

    if (this.cachedUrlsData && typeof this.cachedUrlsData === 'object') {
      for (const [k, v] of Object.entries(this.cachedUrlsData)) {
        if (v) {
          const entry = typeof v === 'string' ? { name: k, url: v } : v;
          seed[k] = entry;
          seed[k.toLowerCase()] = entry;
        }
      }
    }

    // Provider bundles look themselves up with case-sensitive keys such as
    // "Vega", "Moviesmod" and "UhdMovies". The fallback table above is keyed in
    // lowercase, so without this expansion those lookups miss on a cold start
    // (before urls.json has ever been cached) and the provider resolves an empty
    // base URL, which makes every request fail and silently drops the provider.
    for (const [lowerKey, canonicalKey] of Object.entries(PROVIDER_URL_KEY_ALIASES)) {
      if (!seed[canonicalKey]) {
        const entry = seed[lowerKey] || seed[canonicalKey.toLowerCase()];
        if (entry) seed[canonicalKey] = entry;
      }
    }

    return seed;
  }

  /**
   * Load (and if necessary fetch) the upstream domain registries, memoising them
   * on the instance so every phase shares one copy.
   *
   * Previously only getStreamLinks fetched these, and it wrote them to
   * AsyncStorage without updating the in-memory fields. getProviderPosts read
   * the cache only, so on a cold start it saw nothing and every provider ended
   * up with an empty base URL.
   */
  async ensureDomainRegistries() {
    if (this.cachedUrlsData || this.cachedDomainsData) {
      return { urlsJson: this.cachedUrlsData, domains: this.cachedDomainsData };
    }

    const URLS_KEY = '@adm_provider_urls_json_v1';
    const URLS_TIME_KEY = '@adm_provider_urls_json_time_v1';
    const DOMAINS_KEY = '@adm_provider_domains_v1';
    const DOMAINS_TIME_KEY = '@adm_provider_domains_time_v1';
    const TTL_MS = 3_600_000;

    let urlsJson = null;
    let domains = null;

    try {
      const [uStr, uTime, dStr, dTime] = await Promise.all([
        AsyncStorage.getItem(URLS_KEY),
        AsyncStorage.getItem(URLS_TIME_KEY),
        AsyncStorage.getItem(DOMAINS_KEY),
        AsyncStorage.getItem(DOMAINS_TIME_KEY),
      ]);
      if (uStr && Number(uTime) && Date.now() - Number(uTime) < TTL_MS) {
        try { urlsJson = JSON.parse(uStr); } catch (_) {}
      }
      if (dStr && Number(dTime) && Date.now() - Number(dTime) < TTL_MS) {
        try { domains = JSON.parse(dStr); } catch (_) {}
      }
    } catch (_) {}

    const tasks = [];
    if (!urlsJson) {
      tasks.push(
        withTimeout(
          fetch('https://raw.githubusercontent.com/vega-org/vega-providers/main/urls.json')
            .then(r => { if (!r.ok) throw new Error('urls.json ' + r.status); return r.json(); }),
          8000, 'urls-json-fetch'
        )
          .then(data => {
            if (data && typeof data === 'object') {
              urlsJson = data;
              AsyncStorage.setItem(URLS_KEY, JSON.stringify(data));
              AsyncStorage.setItem(URLS_TIME_KEY, String(Date.now()));
            }
          })
          .catch(e => console.warn('[ExtensionManager] urls.json fetch failed:', e?.message || e))
      );
    }
    if (!domains) {
      tasks.push(
        withTimeout(axios.get('https://raw.githubusercontent.com/Moat6/providers/main/modflix.json'), 8000, 'domains-fetch')
          .then(res => {
            if (res?.data && typeof res.data === 'object') {
              domains = res.data;
              AsyncStorage.setItem(DOMAINS_KEY, JSON.stringify(res.data));
              AsyncStorage.setItem(DOMAINS_TIME_KEY, String(Date.now()));
            }
          })
          .catch(e => console.warn('[ExtensionManager] modflix domains fetch failed:', e?.message || e))
      );
    }
    if (tasks.length > 0) await Promise.allSettled(tasks);

    // Keep the in-memory copies current so getSeedUrls() can hand providers the
    // real registry instead of only the hardcoded fallbacks.
    if (urlsJson) this.cachedUrlsData = urlsJson;
    if (domains) this.cachedDomainsData = domains;

    return { urlsJson, domains };
  }

  onProvidersUpdated(listener) {
    if (typeof listener === 'function') {
      this._providerListeners.push(listener);
    }
    return () => {
      this._providerListeners = this._providerListeners.filter(l => l !== listener);
    };
  }

  _notifyProvidersUpdated() {
    const list = [...this.installedProviders];
    this._providerListeners.forEach(fn => {
      try { fn(list); } catch (_) {}
    });
  }

  /**
   * Initializes the extension manager by loading settings, compiled cache, and syncing providers.
   */
  async initialize() {
    if (this.isInitialized) return;
    try {
      // Pre-load cached registry URLs into memory
      try {
        const [urlsCached, domainsCached] = await Promise.all([
          AsyncStorage.getItem('@adm_provider_urls_json_v1'),
          AsyncStorage.getItem('@adm_provider_domains_v1'),
        ]);
        if (urlsCached) this.cachedUrlsData = JSON.parse(urlsCached);
        if (domainsCached) this.cachedDomainsData = JSON.parse(domainsCached);
      } catch (_) {}
      const storedSource = await AsyncStorage.getItem(ACTIVE_SOURCE_KEY);
      if (storedSource) this.activeSource = JSON.parse(storedSource);

      const storedSources = await AsyncStorage.getItem(PROVIDER_SOURCES_KEY);
      if (storedSources) {
        this.sources = JSON.parse(storedSources);
      } else {
        await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify([DEFAULT_SOURCE]));
      }

      const storedDisabled = await AsyncStorage.getItem(DISABLED_PROVIDERS_KEY);
      if (storedDisabled) {
        try {
          const arr = JSON.parse(storedDisabled);
          this.disabledProviders = new Set(Array.isArray(arr) ? arr : []);
        } catch (_) {}
      }

      const storedInstalled = await AsyncStorage.getItem(PROVIDERS_KEY);
      if (storedInstalled) {
        try {
          const parsed = JSON.parse(storedInstalled);
          if (Array.isArray(parsed) && parsed.length > 0) {
            this.installedProviders = parsed.filter(p => p && p.value);
          }
        } catch (_) {}
      }
      
      // Auto-reconcile with DEFAULT_MANIFEST to seed missing providers
      const existingValues = new Set(this.installedProviders.map(p => p.value));
      let addedAny = false;
      for (const defProv of DEFAULT_MANIFEST) {
        if (!existingValues.has(defProv.value)) {
          this.installedProviders.push({ ...defProv, source: this.activeSource || DEFAULT_SOURCE });
          existingValues.add(defProv.value);
          addedAny = true;
        }
      }
      if (addedAny || !storedInstalled) {
        await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
      }

      // Index installed providers from disk cache without compiling all into RAM
      await this.loadInstalledModules();
      this.isInitialized = true;
      this._notifyProvidersUpdated();
      console.log(`[ExtensionManager] Initialized. Indexed ${this.installedProviders.length} providers. Active compiled modules in RAM: ${this.loadedModules.size}.`);

      // Trigger high-speed background sync for all manifest providers (non-blocking)
      this.syncManifestProviders().catch(e => {
        console.warn('[ExtensionManager] Background manifest sync error:', e?.message || e);
      });
    } catch (error) {
      console.error('[ExtensionManager] Initialization failed:', error);
    }
  }

  /**
   * Sync all providers from the active manifest in parallel.
   * Installs missing providers and automatically updates outdated versions.
   */
  async syncManifestProviders(force = false) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    try {
      console.log('[ExtensionManager] Syncing manifest providers in parallel...');
      const manifest = await this.fetchManifest(this.activeSource);
      if (!Array.isArray(manifest) || manifest.length === 0) return;

      const toInstall = [];
      for (const prov of manifest) {
        const existing = this.installedProviders.find(p => p.value === prov.value);
        const hasRaw = this.rawProviderFiles.has(prov.value);

        if (!existing || existing.version !== prov.version || !hasRaw || force) {
          toInstall.push(prov);
        }
      }

      if (toInstall.length === 0) {
        console.log('[ExtensionManager] All providers are up to date in cache.');
        return;
      }

      console.log(`[ExtensionManager] Installing/updating ${toInstall.length} missing/updated providers with concurrency pool...`);
      const CONCURRENCY = 8;
      const executing = new Set();
      for (const prov of toInstall) {
        const p = this.installProvider(prov)
          .then(() => this._notifyProvidersUpdated())
          .catch(err => console.warn(`[ExtensionManager] Auto-install failed for ${prov.display_name}:`, err?.message || err))
          .finally(() => executing.delete(p));
        executing.add(p);
        if (executing.size >= CONCURRENCY) {
          await Promise.race(executing);
        }
      }
      await Promise.allSettled(Array.from(executing));
      this._notifyProvidersUpdated();
      console.log(`[ExtensionManager] Manifest sync finished. Total installed providers: ${this.installedProviders.length}`);
    } catch (e) {
      console.warn('[ExtensionManager] Failed to sync manifest providers:', e?.message || e);
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Toggle provider enabled/disabled state.
   */
  async toggleProvider(providerValue, isEnabled) {
    if (isEnabled === undefined) {
      if (this.disabledProviders.has(providerValue)) {
        this.disabledProviders.delete(providerValue);
      } else {
        this.disabledProviders.add(providerValue);
      }
    } else if (isEnabled) {
      this.disabledProviders.delete(providerValue);
    } else {
      this.disabledProviders.add(providerValue);
    }
    await AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify(Array.from(this.disabledProviders)));
  }

  isProviderDisabled(providerValue) {
    return this.disabledProviders.has(providerValue);
  }

  async enableAllProviders() {
    this.disabledProviders.clear();
    await AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify([]));
  }

  async disableAllProviders() {
    this.installedProviders.forEach(p => this.disabledProviders.add(p.value));
    await AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify(Array.from(this.disabledProviders)));
  }

  /**
   * Evaluates JavaScript code inside a CommonJS module sandbox.
   *
   * @param {string} code - The minified/compiled provider module code.
   * @param {object} [providerGlobal={}] - Per-provider isolated global state object.
   *   Provider scripts use `providerGlobal` to store their URL-cache object
   *   (`__vegaProviderBaseUrlCache__`). Injecting a pre-seeded object here means
   *   the script's internal getBaseUrl() resolves domains without a network round-trip.
   */
  evaluateModule(code, providerGlobal = {}) {
    if (typeof code !== 'string' || !code.trim()) {
      throw new Error('[ExtensionManager] Invalid module code provided for evaluation');
    }

    try {
      let patchedCode = code;

      const exportsVarMatch = patchedCode.match(/(?:var|,)\s*(\w+_exports)\s*=\s*\{\}/);
      const exportsVarName = exportsVarMatch ? exportsVarMatch[1] : null;

      // Transpile async/await → __awaiter + function* for Hermes compatibility
      // Hermes's new Function() cannot parse native async/await syntax
      const hasAsync = patchedCode.includes('async ') || patchedCode.includes('async(');
      if (hasAsync) {
        patchedCode = transpileAsyncToGenerator(patchedCode);
        console.log('[evaluateModule] Transpiled async→generator for Hermes compatibility');
      }

      // Inject polyfills (__awaiter, __generator) at the top of the module code
      // so they are available even in providers that define their own variable names
      const finalCode = ASYNC_POLYFILLS + patchedCode;

      const moduleObj = { exports: {} };
      const result = {};

      // Create isolated sandboxGlobal context to isolate host runtime state
      const sandboxGlobal = Object.create(null);
      Object.assign(sandboxGlobal, {
        console,
        atob: jsAtob,
        btoa: jsBtoa,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        encodeURIComponent,
        decodeURIComponent,
        encodeURI,
        decodeURI,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        Date,
        Math,
        JSON,
        Error,
        TypeError,
        RangeError,
        SyntaxError,
        Promise,
        Map,
        Set,
        WeakMap,
        WeakSet,
        Symbol,
        Reflect,
        Proxy,
        ArrayBuffer,
        Uint8Array,
        Int32Array,
        Float64Array,
      });

      if (providerGlobal && typeof providerGlobal === 'object') {
        Object.assign(sandboxGlobal, providerGlobal);
      }

      // Circular self/global references within sandbox
      sandboxGlobal.global = sandboxGlobal;
      sandboxGlobal.globalThis = sandboxGlobal;
      sandboxGlobal.self = sandboxGlobal;
      sandboxGlobal.window = sandboxGlobal;

      // Shadow dangerous host globals to prevent scope escape to native modules or runtime storage
      const shadowedGlobals = [
        'process',
        'NativeModules',
        'AsyncStorage',
        'document',
        'location',
        'XMLHttpRequest',
        'WebSocket',
        'Worker',
        'importScripts',
        'React',
        'ReactNative',
        'expo',
        'globalThis',
      ];

      const shadowedValues = shadowedGlobals.map((key) =>
        key === 'globalThis' ? sandboxGlobal : undefined
      );

      const evalFunc = new Function(
        'module',
        'exports',
        'require',
        'console',
        'atob',
        'btoa',
        'fetch',
        'result',
        'global',
        'providerGlobal',
        'providerContext',
        '__awaiter',
        '__generator',
        'Crypto',
        'crypto',
        'cheerio',
        'axios',
        ...shadowedGlobals,
        finalCode + (exportsVarName
          ? '\ntry { result.value = (typeof ' + exportsVarName + ' !== \'undefined\' && Object.keys(' + exportsVarName + ').length > 0) ? ' + exportsVarName + ' : module.exports; } catch(_){ result.value = module.exports; }'
          : '\nresult.value = Object.keys(module.exports).length > 0 ? module.exports : exports;')
      );


      const safeCheerio = {
        ...cheerio,
        load: (html, options, isDocument) => {
          if (typeof html === 'string') {
            const sanitized = html
              .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
              .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
              .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, '');
            return cheerio.load(sanitized, options, isDocument);
          }
          return cheerio.load(html, options, isDocument);
        },
      };

      // Build providerContext so provider code (stream.js, meta.js, posts.js)
      // can call providerContext.openWebView / providerContext.axios / etc.
      const buildProviderContext = (customFetchFn) => {
        const sandboxAxios = createSandboxAxios(customFetchFn, () => providerGlobal.__currentBaseUrl || '');
        const Crypto = createCryptoShim();

        return Object.freeze({
          axios: sandboxAxios,
          cheerio: safeCheerio,
          Crypto,
          crypto: Crypto,
          commonHeaders: COMMON_HEADERS,
          openWebView: (url, options) => openWebView(url, options),
          getBaseUrl: async (pvValue) => {
            if (pvValue && typeof pvValue === 'string') {
              return pvValue;
            }
            return providerGlobal.__currentBaseUrl || '';
          },
        });
      };

      // FIX[customFetch]: Route sandbox fetches through axios to guarantee proper headers, redirects, and sequential delays.
      const customFetch = async (input, init) => {
        try {
          const finalInit = { ...init };
          const headersObj = {};
          if (finalInit.headers) {
            if (typeof finalInit.headers.forEach === 'function') {
              finalInit.headers.forEach((val, key) => { headersObj[key] = val; });
            } else {
              Object.assign(headersObj, finalInit.headers);
            }
          }

          let reqUrl = typeof input === 'string' ? input : (input?.url || '');
          if (reqUrl && !reqUrl.startsWith('http://') && !reqUrl.startsWith('https://') && !reqUrl.startsWith('data:') && !reqUrl.startsWith('blob:')) {
            const currentBase = providerGlobal.__currentBaseUrl || '';
            if (currentBase) {
              reqUrl = `${currentBase.replace(/\/+$/, '')}/${reqUrl.replace(/^\/+/, '')}`;
            }
          }

          // Inject clean modern user agent if absent
          if (!headersObj['User-Agent'] && !headersObj['user-agent']) {
            headersObj['User-Agent'] = CLEAN_ANDROID_UA;
          }

          // Inject Referer if absent
          if (!headersObj['Referer'] && !headersObj['referer']) {
            headersObj['Referer'] = reqUrl.includes('vcloud.') || reqUrl.includes('fastdl.') || reqUrl.includes('hubcloud.') || reqUrl.includes('nexdrive.')
              ? 'https://nexdrive.fit/'
              : 'https://vegamovies.navy/';
          }

          // Enforce sequential delay for same host on locker domains to avoid rate limits
          let host = '';
          try {
            const u = new URL(reqUrl);
            host = u.host.toLowerCase();
          } catch (_) {}

          const isLocker = host && (host.includes('vcloud.') || host.includes('hubcloud.') || host.includes('fastdl.') || host.includes('nexdrive.'));

          if (isLocker) {
            if (!this._globalLockerPromise) this._globalLockerPromise = Promise.resolve();
            if (!this._lastRequestTimes) this._lastRequestTimes = {};

            const currentPromise = this._globalLockerPromise;
            let resolveLock;
            this._globalLockerPromise = new Promise(resolve => { resolveLock = resolve; });

            await currentPromise;

            const now = Date.now();
            const lastTime = this._lastRequestTimes['global_locker'] || 0;
            const diff = now - lastTime;
            if (diff < 600) {
              const waitTime = 600 - diff;
              console.log(`[Locker-Fetch] Spacing request to ${host} by ${waitTime}ms`);
              await new Promise(resolve => setTimeout(resolve, waitTime));
            }
            this._lastRequestTimes['global_locker'] = Date.now();
            resolveLock();
          }

          // Auto-inject saved domain cookies (cf_clearance, WAF session) if not already provided
          try {
            const cookieKey = Object.keys(headersObj).find(k => k.toLowerCase() === 'cookie');
            if (cookieKey && headersObj[cookieKey]) {
              await setCookieString(reqUrl, headersObj[cookieKey]);
            }
            const storedCookie = await getCookieHeader(reqUrl);
            if (storedCookie) {
              if (cookieKey && headersObj[cookieKey]) {
                const suppliedCookieNames = new Set(
                  headersObj[cookieKey]
                    .split(';')
                    .map(cookie => cookie.split('=', 1)[0]?.trim())
                    .filter(Boolean)
                );
                const missingNativeCookies = storedCookie
                  .split(';')
                  .map(cookie => cookie.trim())
                  .filter(cookie => !suppliedCookieNames.has(cookie.split('=', 1)[0]));
                if (missingNativeCookies.length) {
                  headersObj[cookieKey] = `${headersObj[cookieKey]}; ${missingNativeCookies.join('; ')}`;
                }
              } else {
                headersObj.Cookie = storedCookie;
              }
            }
          } catch (_) {}

          // Media file bypass: Scrapers never need binary video/archive payloads.
          const cleanPath = reqUrl.split('?')[0].split('#')[0].toLowerCase();
          const isDirectMedia = /\.(mp4|mkv|avi|mov|webm|ts|m3u8|mpd|zip|rar|7z|tar|gz|iso|apk|bin|exe)$/i.test(cleanPath);
          if (isDirectMedia) {
            return {
              ok: true,
              status: 200,
              url: reqUrl,
              headers: {
                get: (name) => {
                  if (name && name.toLowerCase() === 'content-type') return 'video/mp4';
                  return null;
                },
              },
              data: '',
              text: async () => '',
              json: async () => ({}),
            };
          }

          const config = {
            url: reqUrl,
            method: finalInit.method || 'GET',
            headers: {
              ...headersObj,
              'Range': 'bytes=0-524287', // Guard: Limit GET response size to 512KB to protect OkHttp heap
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
            },
            data: finalInit.body,
            signal: finalInit.signal,
            timeout: 20000,
            validateStatus: () => true,
            responseType: 'text',
          };

          if (finalInit.redirect === 'manual') {
            config.maxRedirects = 0;
          }

          const res = await axios(config);

          // If server returned binary video/audio type, do not stringify
          const contentType = (res.headers && (res.headers['content-type'] || res.headers['Content-Type']) || '').toLowerCase();
          const isBinaryResponse = contentType.includes('video/') || contentType.includes('audio/') || contentType.includes('application/octet-stream');

          const safeData = isBinaryResponse ? '' : res.data;

          return {
            ok: res.status >= 200 && res.status < 300,
            status: res.status,
            url: res.config?.url || input,
            headers: {
              get: (name) => {
                if (!res.headers) return null;
                if (typeof res.headers.get === 'function') {
                  const val = res.headers.get(name) || res.headers.get(name.toLowerCase());
                  if (val !== undefined && val !== null) return val;
                }
                const v = res.headers[name.toLowerCase()] || res.headers[name] || null;
                return Array.isArray(v) ? v.join('; ') : v;
              },
            },
            data: safeData,
            text: async () => {
              try {
                if (isBinaryResponse) return '';
                return typeof safeData === 'string' ? safeData : JSON.stringify(safeData);
              } catch (_) {
                return '';
              }
            },
            json: async () => {
              try {
                if (isBinaryResponse) return {};
                if (typeof safeData === 'object' && safeData !== null) return safeData;
                if (typeof safeData === 'string') {
                  const trimmed = safeData.trim();
                  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                    return JSON.parse(trimmed);
                  }
                }
                return {};
              } catch (_) {
                return {};
              }
            },
          };
        } catch (err) {
          if (err.response) {
            return {
              ok: err.response.status >= 200 && err.response.status < 300,
              status: err.response.status,
              url: err.response.config?.url || input,
              headers: {
                get: (name) => {
                  if (!err.response.headers) return null;
                  if (typeof err.response.headers.get === 'function') {
                    const val = err.response.headers.get(name) || err.response.headers.get(name.toLowerCase());
                    if (val !== undefined && val !== null) return val;
                  }
                  const v = err.response.headers[name.toLowerCase()] || err.response.headers[name] || null;
                  return Array.isArray(v) ? v.join('; ') : v;
                },
              },
              data: err.response.data,
              text: async () => {
                try {
                  return typeof err.response.data === 'string' ? err.response.data : JSON.stringify(err.response.data);
                } catch (_) {
                  return '';
                }
              },
              json: async () => {
                try {
                  if (typeof err.response.data === 'object' && err.response.data !== null) return err.response.data;
                  if (typeof err.response.data === 'string') {
                    const trimmed = err.response.data.trim();
                    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                      return JSON.parse(trimmed);
                    }
                  }
                  return {};
                } catch (_) {
                  return {};
                }
              },
            };
          }
          try {
            const nativeRes = await fetch(input, init);
            return {
              ok: nativeRes.ok,
              status: nativeRes.status,
              url: nativeRes.url || input,
              headers: nativeRes.headers || { get: () => null },
              text: async () => { try { return await nativeRes.text(); } catch (_) { return ''; } },
              json: async () => {
                try {
                  const t = await nativeRes.text();
                  const trimmed = (t || '').trim();
                  return (trimmed.startsWith('{') || trimmed.startsWith('[')) ? JSON.parse(trimmed) : {};
                } catch (_) {
                  return {};
                }
              },
            };
          } catch (_) {
            return {
              ok: false,
              status: 500,
              url: input,
              headers: { get: () => null },
              text: async () => '',
              json: async () => ({}),
            };
          }
        }
      };

      const providerCtx = buildProviderContext(customFetch);

      const customRequire = (moduleName) => {
        if (moduleName === 'cheerio') return safeCheerio;
        if (moduleName === 'axios') return providerCtx.axios;
        if (moduleName === 'crypto-js') return CryptoJS;
        if (moduleName === 'crypto') return providerCtx.Crypto;
        return {};
      };

      // __awaiter polyfill — same signature as TypeScript's emitted helper
      const awaiter = (thisArg, _arguments, P, generator) => {
        function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
        return new (P || (P = Promise))(function (resolve, reject) {
          function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
          function rejected(value) { try { step(generator['throw'](value)); } catch (e) { reject(e); } }
          function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
          step((generator = generator.apply(thisArg, _arguments || [])).next());
        });
      };

      // __generator polyfill — TypeScript's ES5 generator emulation
      const generatorHelper = (thisArg, body) => {
        let _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] };
        let f, y, t, g;
        g = { next: verb(0), 'throw': verb(1), 'return': verb(2) };
        if (typeof Symbol === 'function') g[Symbol.iterator] = function() { return this; };
        return g;
        function verb(n) { return function(v) { return step([n, v]); }; }
        function step(op) {
          if (f) throw new TypeError('Generator is already executing.');
          while (_) try {
            if (f = 1, y && (t = op[0] & 2 ? y['return'] : op[0] ? y['throw'] || ((t = y['return']) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
              case 0: case 1: t = op; break;
              case 4: _.label++; return { value: op[1], done: false };
              case 5: _.label++; y = op[1]; op = [0]; continue;
              case 7: op = _.ops.pop(); _.trys.pop(); continue;
              default:
                if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                if (t[2]) _.ops.pop();
                _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
          } catch(e) { op = [6, e]; y = 0; } finally { f = t = 0; }
          if (op[0] & 5) throw op[1]; return { value: op[2] ? op[1] : void 0, done: true };
        }
      };

      evalFunc(
        moduleObj,
        moduleObj.exports,
        customRequire,
        console,
        jsAtob,
        jsBtoa,
        customFetch,
        result,
        sandboxGlobal,
        providerGlobal,
        providerCtx,
        awaiter,
        generatorHelper,
        providerCtx.Crypto,
        providerCtx.Crypto,
        safeCheerio,
        providerCtx.axios,
        ...shadowedValues
      );


      const exported = result.value;
      if (exported && typeof exported === 'object') {
        const unwrapped = {};
        for (const key of Object.getOwnPropertyNames(exported)) {
          try { unwrapped[key] = exported[key]; } catch (_) {}
        }
        if (Object.keys(unwrapped).length > 0) return unwrapped;
      }
      return exported || moduleObj.exports;
    } catch (e) {
      console.error('[ExtensionManager] Script evaluation failed:', e);
      throw e;
    }
  }

  /**
   * Loads and compiles a provider module on-demand with LRU cache eviction (max 16 active modules in RAM).
   * Automatically downloads provider bundles on-demand if missing from disk cache.
   */
  async getOrCompileProviderModule(providerValue) {
    if (!providerValue) return null;
    if (this.loadedModules.has(providerValue)) {
      const mod = this.loadedModules.get(providerValue);
      // Refresh LRU order
      this.loadedModules.delete(providerValue);
      this.loadedModules.set(providerValue, mod);
      return mod;
    }

    let rawFiles = this.rawProviderFiles.get(providerValue);
    if (!rawFiles) {
      try {
        const cachedStr = await AsyncStorage.getItem(`@adm_provider_cache_${providerValue}`);
        if (cachedStr) {
          rawFiles = JSON.parse(cachedStr);
          if (rawFiles && typeof rawFiles === 'object') {
            this.rawProviderFiles.set(providerValue, rawFiles);
          }
        }
      } catch (_) {}
    }

    // If missing from RAM & disk cache, download on-demand from active source
    if (!rawFiles || typeof rawFiles !== 'object' || !rawFiles.posts || !rawFiles.stream) {
      try {
        const provider = this.installedProviders.find(p => p.value === providerValue) || { value: providerValue };
        const sourceUrl = provider.source?.url || this.activeSource?.url || DEFAULT_SOURCE.url;
        const filesToFetch = ['posts', 'stream', 'meta', 'episodes', 'catalog'];
        const downloadedCodes = {};
        await Promise.all(
          filesToFetch.map(async (fileName) => {
            try {
              const url = `${sourceUrl}/dist/${providerValue}/${fileName}.js`;
              const res = await axios.get(url, { timeout: 8000 });
              if (res.data && typeof res.data === 'string') {
                downloadedCodes[fileName] = res.data;
              }
            } catch (_) {}
          })
        );
        if (downloadedCodes.posts && downloadedCodes.stream) {
          rawFiles = downloadedCodes;
          this.rawProviderFiles.set(providerValue, rawFiles);
          await AsyncStorage.setItem(`@adm_provider_cache_${providerValue}`, JSON.stringify(rawFiles));
          console.log(`[ExtensionManager] On-demand fetched and cached provider: ${providerValue}`);
        }
      } catch (onDemandErr) {
        console.warn(`[ExtensionManager] On-demand download failed for ${providerValue}:`, onDemandErr?.message || onDemandErr);
      }
    }

    if (!rawFiles || typeof rawFiles !== 'object') return null;

    const requiredFiles = ['posts', 'stream'];
    const hasAllRequired = requiredFiles.every(f => rawFiles[f] && typeof rawFiles[f] === 'string');
    if (!hasAllRequired) return null;

    try {
      const compiled = {};
      const providerGlobalObj = {
        __vegaProviderBaseUrlCache__: {
          data: this.getSeedUrls(),
          expiresAt: Date.now() + 3_600_000,
        },
      };
      for (const [fileKey, code] of Object.entries(rawFiles)) {
        if (code && typeof code === 'string') {
          try {
            compiled[fileKey] = this.evaluateModule(code, providerGlobalObj);
          } catch (evalErr) {
            if (fileKey === 'posts' || fileKey === 'stream') {
              throw evalErr;
            }
            console.warn(`[ExtensionManager] Optional file ${fileKey}.js failed evaluation for ${providerValue}:`, evalErr?.message || evalErr);
          }
        }
      }

      if (compiled.posts && compiled.stream) {
        compiled.__providerGlobal__ = providerGlobalObj;
        
        // Evict oldest module if at capacity to keep RAM low
        if (this.loadedModules.size >= this.MAX_ACTIVE_COMPILED_MODULES) {
          const oldestKey = this.loadedModules.keys().next().value;
          this.loadedModules.delete(oldestKey);
        }

        this.loadedModules.set(providerValue, compiled);
        return compiled;
      }
    } catch (e) {
      console.warn(`[ExtensionManager] Error compiling provider ${providerValue}:`, e?.message || e);
    }
    return null;
  }

  /**
   * Loads installed providers metadata from local cache/AsyncStorage into memory index.
   */
  async loadInstalledModules() {
    if (!this.installedProviders || this.installedProviders.length === 0) return;

    try {
      const keys = this.installedProviders.map(p => `@adm_provider_cache_${p.value}`);
      const pairs = await AsyncStorage.multiGet(keys);
      let indexedCount = 0;

      for (let i = 0; i < this.installedProviders.length; i++) {
        const provider = this.installedProviders[i];
        const cacheEntry = pairs[i];
        const cachedStr = cacheEntry ? cacheEntry[1] : null;

        if (!cachedStr) continue;

        try {
          const cachedFiles = JSON.parse(cachedStr);
          if (cachedFiles && typeof cachedFiles === 'object') {
            if (cachedFiles.posts && cachedFiles.stream) {
              this.rawProviderFiles.set(provider.value, cachedFiles);
              indexedCount++;
            }
          }
        } catch (_) {}
      }

      console.log(`[ExtensionManager] Indexed ${indexedCount}/${this.installedProviders.length} providers from disk cache into memory (lazy compilation enabled).`);
    } catch (e) {
      console.error('[ExtensionManager] Failed to load provider modules from cache:', e);
    }
  }

  /**
   * Fetches manifest from active source with disk-cache fallback.
   */
  async fetchManifest(source = this.activeSource, force = false) {
    const activeSrc = source || this.activeSource || DEFAULT_SOURCE;
    const cacheKey = `@adm_manifest_cache_${activeSrc.author || 'default'}`;

    if (!force) {
      try {
        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch (_) {}
    }

    try {
      const manifestUrl = `${activeSrc.url}/manifest.json`;
      console.log('[ExtensionManager] Fetching manifest:', manifestUrl);
      const response = await axios.get(manifestUrl, { timeout: 10000 });
      if (!response.data || !Array.isArray(response.data)) throw new Error('Invalid manifest structure');
      const list = response.data
        .filter(item => item && item.value && item.value !== 'moviesApi')
        .map(item => ({
          value: item.value,
          display_name: item.display_name,
          version: item.version,
          icon: item.icon || '',
          type: item.type || 'global',
          disabled: item.disabled || false,
          source: activeSrc,
        }));

      // Cache the manifest to disk
      await AsyncStorage.setItem(cacheKey, JSON.stringify(list));
      return list;
    } catch (e) {
      console.warn('[ExtensionManager] Fetching manifest failed, falling back to cache/defaults:', e?.message || e);
      try {
        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (_) {}
      return DEFAULT_MANIFEST.map(p => ({ ...p, source: activeSrc }));
    }
  }

  /**
   * Download and install/cache provider scripts.
   */
  async installProvider(provider) {
    const requiredFiles = ['posts', 'stream'];
    const optionalFiles = ['meta', 'catalog', 'episodes'];
    const allFiles = [...requiredFiles, ...optionalFiles];
    const sourceUrl = provider.source?.url || this.activeSource.url;
    const downloadedCodes = {};

    await Promise.all(
      allFiles.map(async fileName => {
        try {
          const url = `${sourceUrl}/dist/${provider.value}/${fileName}.js`;
          const response = await axios.get(url, { timeout: 15000 });
          if (response.data) downloadedCodes[fileName] = response.data;
        } catch (error) {
          if (requiredFiles.includes(fileName)) {
            throw new Error(`Required file ${fileName}.js failed to download: ${error.message}`);
          }
        }
      })
    );

    if (!downloadedCodes.posts || !downloadedCodes.stream) {
      throw new Error(`Provider ${provider.display_name} missing required posts/stream files`);
    }

    const cacheKey = `@adm_provider_cache_${provider.value}`;
    await AsyncStorage.setItem(cacheKey, JSON.stringify(downloadedCodes));
    this.rawProviderFiles.set(provider.value, downloadedCodes);
    this.loadedModules.delete(provider.value); // Recompile on-demand when accessed

    const index = this.installedProviders.findIndex(p => p.value === provider.value);
    const updatedProvider = { ...provider, source: provider.source || this.activeSource };
    if (index >= 0) {
      this.installedProviders[index] = updatedProvider;
    } else {
      this.installedProviders.push(updatedProvider);
    }
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    console.log(`[ExtensionManager] Installed provider: ${provider.display_name}`);
  }

  /**
   * Uninstalls a provider.
   */
  async uninstallProvider(providerValue) {
    this.installedProviders = this.installedProviders.filter(p => p.value !== providerValue);
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    await AsyncStorage.removeItem(`@adm_provider_cache_${providerValue}`);
    this.rawProviderFiles.delete(providerValue);
    this.loadedModules.delete(providerValue);
    console.log(`[ExtensionManager] Uninstalled provider: ${providerValue}`);
  }

  /**
   * Get category / genre catalog filters from provider's catalog.js
   */
  async getCatalog(providerValue) {
    if (!this.isInitialized) await this.initialize();
    const module = await this.getOrCompileProviderModule(providerValue);
    if (!module?.catalog) return [];
    try {
      const catObj = module.catalog;
      const catalogs = catObj.catalog || catObj.genres || catObj.default || [];
      return Array.isArray(catalogs) ? catalogs : [];
    } catch (e) {
      console.warn(`[ExtensionManager] getCatalog error for ${providerValue}:`, e?.message || e);
      return [];
    }
  }

  /**
   * Get movie/show cards from provider's posts.js
   */
  async getPosts({ filter = '', page = 1, providerValue, signal = null }) {
    if (!this.isInitialized) await this.initialize();
    const module = await this.getOrCompileProviderModule(providerValue);
    if (!module?.posts?.getPosts) return [];
    try {
      const providerContext = this._lastProviderContext || {};
      const posts = await withTimeout(
        module.posts.getPosts({ filter, page, providerValue, signal, providerContext }),
        15000,
        `${providerValue}::getPosts`
      );
      if (!Array.isArray(posts)) return [];
      return posts.map(p => ({
        ...p,
        provider: providerValue,
        type: p.type || 'movie',
        poster: p.image || p.poster || '',
        name: p.title || p.name || '',
      }));
    } catch (e) {
      console.warn(`[ExtensionManager] getPosts error for ${providerValue}:`, e?.message || e);
      return [];
    }
  }

  /**
   * Search movies/shows within a specific provider
   */
  async getSearchPosts({ searchQuery = '', page = 1, providerValue, signal = null }) {
    if (!this.isInitialized) await this.initialize();
    const module = await this.getOrCompileProviderModule(providerValue);
    if (!module?.posts?.getSearchPosts) return [];
    try {
      const providerContext = this._lastProviderContext || {};
      const posts = await withTimeout(
        module.posts.getSearchPosts({
          searchQuery,
          filter: searchQuery,
          query: searchQuery,
          search: searchQuery,
          page,
          providerValue,
          signal,
          providerContext,
        }),
        15000,
        `${providerValue}::getSearchPosts`
      );
      if (!Array.isArray(posts)) return [];
      return posts.map(p => ({
        ...p,
        provider: providerValue,
        type: p.type || 'movie',
        poster: p.image || p.poster || '',
        name: p.title || p.name || '',
      }));
    } catch (e) {
      console.warn(`[ExtensionManager] getSearchPosts error for ${providerValue}:`, e?.message || e);
      return [];
    }
  }

  /**
   * Concurrently search across ALL active installed providers with worker pool (Vega parity)
   */
  async searchAllProvidersPosts({ searchQuery = '', page = 1, signal = null }) {
    if (!this.isInitialized) await this.initialize();
    const activeProviders = this.installedProviders.filter(p => p && p.value && !this.isProviderDisabled(p.value));
    const results = [];
    const CONCURRENCY = 8;
    const executing = new Set();
    for (const provider of activeProviders) {
      if (signal?.aborted) break;
      const p = (async () => {
        try {
          const posts = await this.getSearchPosts({ searchQuery, page, providerValue: provider.value, signal });
          if (Array.isArray(posts) && posts.length > 0) {
            results.push(...posts);
          }
        } catch (_) {}
      })().finally(() => executing.delete(p));
      executing.add(p);
      if (executing.size >= CONCURRENCY) {
        await Promise.race(executing);
      }
    }
    await Promise.allSettled(Array.from(executing));
    return results;
  }

  /**
   * Resolves stream links using all installed providers.
   *
   * Design:
   *  1. Resolves domains registry first (cached, 1-hr TTL).
   *  2. ALL providers are launched IN PARALLEL via Promise.allSettled â€” the
   *     old sequential for-loop stagger is gone. A small per-index startup
   *     delay (80ms) is kept purely to spread initial network load, but it
   *     runs inside each provider's own async task so it doesn't block others.
   *  3. Per-provider hard timeouts: posts=20s, meta=30s, episodes=20s, stream=45s.
   *     Generous enough for real-world CDN latency, strict enough to prevent hangs.
   *  4. Abort signal is checked at every async boundary; any abort exits only
   *     that single provider, not all of them.
   *  5. A 16ms yield (one animation frame) is added before every onStreamFound
   *     callback to give React/RN a chance to render pending frames before we
   *     push more state updates â€” prevents UI micro-stuttering.
   *  6. Caller should NOT await this function â€” fire it as a promise and let
   *     results stream in via onStreamFound. The function itself resolves only
   *     after all providers finish (or time out), so awaiting it WOULD block.
   */
  async getStreamLinks(meta, streamType, season, episode, abortSignal, onStreamFound) {
    const streamResults = [];
    if (!meta) return streamResults;

    let effectiveMeta = { ...meta };
    let metaName = effectiveMeta.name || effectiveMeta.title || '';
    if (!metaName && (effectiveMeta.id || effectiveMeta.imdb_id || effectiveMeta.imdbId)) {
      try {
        const idToResolve = effectiveMeta.id || effectiveMeta.imdb_id || effectiveMeta.imdbId;
        const resolved = await fetchMetaDetail(streamType || 'movie', idToResolve);
        if (resolved?.name || resolved?.title) {
          effectiveMeta = { ...resolved, ...effectiveMeta, name: resolved.name || resolved.title, year: resolved.year || effectiveMeta.year };
          metaName = effectiveMeta.name;
        }
      } catch (_) {}
    }

    // TMDB → IMDB ID lookup: if we only have a numeric TMDB ID but no tt-prefixed IMDB ID,
    // resolve it via TMDB API so Torrentio and other IMDB-dependent providers work correctly.
    const hasImdb = typeof effectiveMeta.imdbId === 'string' && effectiveMeta.imdbId.startsWith('tt');
    const hasImdbAlt = typeof effectiveMeta.imdb_id === 'string' && effectiveMeta.imdb_id.startsWith('tt');
    if (!hasImdb && !hasImdbAlt) {
      const numericId = effectiveMeta.tmdbId || effectiveMeta.tmdb_id ||
        (String(effectiveMeta.id || '').match(/^\d+$/) ? String(effectiveMeta.id) : '');
      if (numericId) {
        try {
          const tmdbApiRes = await withTimeout(
            axios.get(`https://api.themoviedb.org/3/${streamType === 'series' ? 'tv' : 'movie'}/${numericId}/external_ids`, {
              params: { api_key: '4ef0d7355d9ffb5151e987764708ce96' },
              timeout: 6000,
            }),
            7000, 'tmdb-external-ids'
          );
          const extImdb = tmdbApiRes?.data?.imdb_id;
          if (extImdb && extImdb.startsWith('tt')) {
            effectiveMeta = { ...effectiveMeta, imdbId: extImdb, imdb_id: extImdb };
            console.log(`[ExtensionManager] Resolved TMDB ${numericId} → IMDB ${extImdb}`);
          }
        } catch (_) {
          // TMDB lookup failed — providers that only need title (ModMovies, HdHub4u etc.) still work
        }
      }
    }

    if (!metaName) {
      console.warn('[ExtensionManager] Cannot query stream links: name is missing on metadata object');
      return streamResults;
    }

    // FIX[urls.json]: Fetch both domain registries in parallel (1-hour TTL cache each).
    // Provider scripts have an internal getBaseUrl() that calls urls.json via fetch().
    // Pre-fetching and injecting into providerGlobal.__vegaProviderBaseUrlCache__ lets
    // the scripts resolve domains instantly without a cold network round-trip.
    let domains = null;
    let urlsJson = null;
    try {
      const cacheKey = '@adm_provider_domains_v1';
      const cacheTimeKey = '@adm_provider_domains_time_v1';
      const urlsKey = '@adm_provider_urls_json_v1';
      const urlsTimeKey = '@adm_provider_urls_json_time_v1';
      const [cachedStr, cachedTimeStr, cachedUrls, cachedUrlsTime] = await Promise.all([
        AsyncStorage.getItem(cacheKey),
        AsyncStorage.getItem(cacheTimeKey),
        AsyncStorage.getItem(urlsKey),
        AsyncStorage.getItem(urlsTimeKey),
      ]);
      const cachedTime = cachedTimeStr ? Number(cachedTimeStr) : 0;
      const cachedUrlsTimeMs = cachedUrlsTime ? Number(cachedUrlsTime) : 0;
      if (cachedStr && cachedTime && (Date.now() - cachedTime < 3_600_000)) {
        try { domains = JSON.parse(cachedStr); } catch (_) {}
      }
      if (cachedUrls && cachedUrlsTimeMs && (Date.now() - cachedUrlsTimeMs < 3_600_000)) {
        try { urlsJson = JSON.parse(cachedUrls); } catch (_) {}
      }
      const fetchTasks = [];
      if (!domains) {
        fetchTasks.push(
          withTimeout(axios.get('https://raw.githubusercontent.com/Moat6/providers/main/modflix.json'), 8000, 'domains-fetch')
            .then(res => {
              if (res.data && typeof res.data === 'object') {
                domains = res.data;
                AsyncStorage.setItem(cacheKey, JSON.stringify(domains));
                AsyncStorage.setItem(cacheTimeKey, String(Date.now()));
              }
            })
            .catch(e => console.warn('[ExtensionManager] Failed to fetch modflix domains:', e?.message || e))
        );
      }
      if (!urlsJson) {
        fetchTasks.push(
          withTimeout(
            fetch('https://raw.githubusercontent.com/vega-org/vega-providers/main/urls.json')
              .then(r => { if (!r.ok) throw new Error('urls.json ' + r.status); return r.json(); }),
            8000, 'urls-json-fetch'
          )
            .then(data => {
              if (data && typeof data === 'object') {
                urlsJson = data;
                AsyncStorage.setItem(urlsKey, JSON.stringify(urlsJson));
                AsyncStorage.setItem(urlsTimeKey, String(Date.now()));
                console.log('[ExtensionManager] Fetched provider urls.json');
              }
            })
            .catch(e => console.warn('[ExtensionManager] Failed to fetch urls.json:', e?.message || e))
        );
      }
      if (fetchTasks.length > 0) {
        await Promise.allSettled(fetchTasks);
      }
    } catch (e) {
      console.warn('[ExtensionManager] Failed to fetch provider domain registries:', e?.message || e);
    }

    // Build a per-provider providerGlobal pre-seeded with the urls.json URL cache.
    const buildProviderGlobal = () => {
      const pg = {};
      if (urlsJson) {
        pg.__vegaProviderBaseUrlCache__ = {
          data: urlsJson,
          expiresAt: Date.now() + 3_600_000,
        };
      }
      return pg;
    };

    const androidUA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
    const getLinkSize = async (linkUrl) => {
      if (!linkUrl || !linkUrl.startsWith('http')) return null;
      try {
        const headRes = await withTimeout(axios.head(linkUrl, {
          headers: { 'User-Agent': androidUA }
        }), 1200, 'size-head');
        const len = headRes.headers['content-length'] || headRes.headers['Content-Length'];
        if (len) {
          const bytes = Number(len);
          if (bytes > 0) {
            if (bytes >= 1024 * 1024 * 1024) {
              return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
            } else {
              return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
            }
          }
        }
      } catch (e) {
        // Safe check: do not fallback to GET to avoid downloading massive video files in memory
      }
      return null;
    };
    const customAxios = async (urlOrConfig, config) => {
      try {
        let finalConfig = {};
        if (typeof urlOrConfig === 'string') {
          finalConfig = { ...config };
          finalConfig.url = urlOrConfig;
        } else if (urlOrConfig && typeof urlOrConfig === 'object') {
          finalConfig = { ...urlOrConfig };
        }
        let reqUrl = finalConfig.url || '';
        if (reqUrl && !reqUrl.startsWith('http://') && !reqUrl.startsWith('https://') && !reqUrl.startsWith('data:') && !reqUrl.startsWith('blob:')) {
          const currentBase = providerContext?._currentProviderBaseUrl || (finalConfig.baseURL || '');
          if (currentBase) {
            reqUrl = `${currentBase.replace(/\/+$/, '')}/${reqUrl.replace(/^\/+/, '')}`;
            finalConfig.url = reqUrl;
          }
        }

        // Enforce sequential delay for same host on locker domains to avoid rate limits
        let host = '';
        try {
          const u = new URL(reqUrl);
          host = u.host.toLowerCase();
        } catch (_) {}

        const isLocker = host && (host.includes('vcloud.') || host.includes('hubcloud.') || host.includes('fastdl.') || host.includes('nexdrive.'));

        if (isLocker) {
          if (!this._globalLockerPromise) this._globalLockerPromise = Promise.resolve();
          if (!this._lastRequestTimes) this._lastRequestTimes = {};

          const currentPromise = this._globalLockerPromise;
          let resolveLock;
          this._globalLockerPromise = new Promise(resolve => { resolveLock = resolve; });

          await currentPromise;

          const now = Date.now();
          const lastTime = this._lastRequestTimes['global_locker'] || 0;
          const diff = now - lastTime;
          if (diff < 600) {
            const waitTime = 600 - diff;
            console.log(`[Locker] Spacing request to ${host} by ${waitTime}ms`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
          }
          this._lastRequestTimes['global_locker'] = Date.now();
          resolveLock();
        }

        // Auto-inject saved domain cookies (cf_clearance, WAF session) if not already provided
        try {
          const storedCookie = await getCookieHeader(reqUrl);
          if (storedCookie && !finalConfig.headers.Cookie && !finalConfig.headers.cookie) {
            finalConfig.headers.Cookie = storedCookie;
          }
        } catch (_) {}

        // Media file bypass: Scrapers never need binary video/archive payloads.
        const cleanPath = reqUrl.split('?')[0].split('#')[0].toLowerCase();
        const isDirectMedia = /\.(mp4|mkv|avi|mov|webm|ts|m3u8|mpd|zip|rar|7z|tar|gz|iso|apk|bin|exe)$/i.test(cleanPath);
        if (isDirectMedia) {
          return {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': 'video/mp4' },
            config: finalConfig,
            data: '',
            request: { responseURL: reqUrl, url: reqUrl },
            text: async () => '',
            json: async () => ({}),
          };
        }

        // Baseline headers go FIRST, script headers spread on top.
        finalConfig.headers = Object.assign(
          {
            'User-Agent': CLEAN_ANDROID_UA,
            'Range': 'bytes=0-524287', // Limit GET response size to 512KB to protect OkHttp heap
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
          },
          finalConfig.headers || {}
        );
        finalConfig.timeout = 25000;
        finalConfig.responseType = 'text';
        finalConfig.maxRedirects = 5;
        // Exact Vega parity: providers inspect non-2xx responses (WAF/Cloudflare/mirrors), so never throw
        finalConfig.validateStatus = () => true;
        const res = await axios(finalConfig);

        const contentType = (res?.headers && (res.headers['content-type'] || res.headers['Content-Type']) || '').toLowerCase();
        const isBinaryResponse = contentType.includes('video/') || contentType.includes('audio/') || contentType.includes('application/octet-stream');
        if (isBinaryResponse && res) {
          res.data = '';
        }

        if (res && typeof res === 'object') {
          if (res.headers) {
            if (Array.isArray(res.headers['set-cookie'])) {
              res.headers['set-cookie'] = res.headers['set-cookie'].join('; ');
            }
            if (Array.isArray(res.headers['Set-Cookie'])) {
              res.headers['Set-Cookie'] = res.headers['Set-Cookie'].join('; ');
            }
          }
          if (typeof res.text !== 'function') {
            res.text = async () => isBinaryResponse ? '' : (typeof res.data === 'string' ? res.data : JSON.stringify(res.data));
          }
          if (typeof res.json !== 'function') {
            res.json = async () => {
              if (isBinaryResponse) return {};
              if (typeof res.data === 'object' && res.data !== null) return res.data;
              if (typeof res.data === 'string') {
                try {
                  return JSON.parse(res.data);
                } catch (_) {
                  return {};
                }
              }
              return res.data || {};
            };
          }
        }
        return res;
      } catch (err) {
        const resErr = err.response;
        if (resErr && typeof resErr === 'object') {
          if (typeof resErr.text !== 'function') {
            resErr.text = async () => typeof resErr.data === 'string' ? resErr.data : JSON.stringify(resErr.data);
          }
          if (typeof resErr.json !== 'function') {
            resErr.json = async () => {
              if (typeof resErr.data === 'object' && resErr.data !== null) return resErr.data;
              if (typeof resErr.data === 'string') {
                try {
                  return JSON.parse(resErr.data);
                } catch (_) {
                  return {};
                }
              }
              return resErr.data || {};
            };
          }
          return resErr;
        }
        throw err;
      }
    };
    customAxios.get = (url, config) => customAxios(url, { ...config, method: 'GET' });
    customAxios.post = (url, data, config) => customAxios(url, { ...config, method: 'POST', data });

    const sandboxAxios = createSandboxAxios(customAxios);
    const Crypto = createCryptoShim();

    // Build providerContext
    const providerContext = {
      _currentProviderBaseUrl: '',
      axios: sandboxAxios,
      Crypto,
      crypto: Crypto,
      cheerio: {
        load: (html, options) => {
          let cleaned = html;
          if (typeof html === 'string') {
            cleaned = html
              .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
              .replace(/<svg[^>]*>[\s\S]*?<\/svg>/gi, '')
              .replace(/<!--[\s\S]*?-->/g, '')
              .replace(/<link[^>]*>/gi, '')
              .replace(/<img[^>]*>/gi, '')
              .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, '')
              .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '')
              .replace(/<aside[^>]*>[\s\S]*?<\/aside>/gi, '')
              .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '')
              .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '');
          }
          return cheerio.load(cleaned, options);
        }
      },
      getBaseUrl: async (key) => {
        if (!key || typeof key !== 'string') return '';
        
        const normalizeRegistryKey = (rawKey) => {
          const k = rawKey.toLowerCase().trim();
          const aliases = {
            luxmovies: 'lux',
            rogmovies: 'lux',
            hdhub4u: 'hdhub',
            katmovies: 'kat',
            katmoviefix: 'kat',
            world4u: 'w4u',
            world4ufree: 'w4u',
            vegamovies: 'vega',
            moviesmod: 'mod',
            uhdmovies: 'uhd',
            moviesdrive: 'drive',
            multimovies: 'multi',
            cinewood: '1cinevood',
            '1cinevood': '1cinevood',
            kickassanime: 'kickAssAnime',
            anikoto: 'anikoto',
            cinefreak: 'cinefreak',
          };
          return aliases[k] || k;
        };

        const normalizedKey = normalizeRegistryKey(key);

        if (urlsJson && typeof urlsJson === 'object') {
          const matchKey = Object.keys(urlsJson).find(k => normalizeRegistryKey(k) === normalizedKey || k.toLowerCase() === (key || '').toLowerCase());
          if (matchKey && urlsJson[matchKey]) {
            const val = urlsJson[matchKey];
            const resolved = typeof val === 'object' && val?.url ? val.url : (typeof val === 'string' ? val : '');
            if (resolved) return resolved.replace(/\/+$/, '');
          }
        }

        if (domains && typeof domains === 'object') {
          const matchKey = Object.keys(domains).find(k => normalizeRegistryKey(k) === normalizedKey || k.toLowerCase() === (key || '').toLowerCase());
          if (matchKey && domains[matchKey]) {
            const val = domains[matchKey];
            const resolved = typeof val === 'object' && val?.url ? val.url : (typeof val === 'string' ? val : '');
            if (resolved) return resolved.replace(/\/+$/, '');
          }
        }

        const fallbacks = {
          vega: 'https://vegamovies.catering',
          '4khdhub': 'https://4khdhub.one',
          drive: 'https://new2.moviesdrive.christmas',
          multi: 'https://multimovies.fyi',
          lux: 'https://new1.rogmovies.click',
          rogmovies: 'https://new1.rogmovies.click',
          luxmovies: 'https://new1.rogmovies.click',
          hdhub: 'https://hdhub4u.observer',
          hdhub4u: 'https://hdhub4u.observer',
          w4u: 'https://world4ufree.diy',
          world4u: 'https://world4ufree.diy',
          world4ufree: 'https://world4ufree.diy',
          extra: 'https://extramovies.ist',
          mod: 'https://moviesmod.zone',
          moviesmod: 'https://moviesmod.zone',
          uhd: 'https://uhdmovies.autos',
          uhdmovies: 'https://uhdmovies.autos',
          '1cinevood': 'https://1cinevood.run',
          cinevood: 'https://1cinevood.run',
          cinewood: 'https://1cinevood.run',
          movies4u: 'https://movies4u.ax',
          kmmovies: 'https://kmmovies.online',
          zeefliz: 'https://zeefliz.life',
          cinefreak: 'https://cinefreak.net',
          filmyfly: 'https://filmyfly.diy',
          cinemaluxe: 'https://cinemaluxe.town',
          protonmovies: 'https://protonmovies.lat',
          kat: 'https://katmoviehd.pet',
          katmovies: 'https://katmoviehd.pet',
          katmoviefix: 'https://katmoviefix.study',
          joya9tv: 'https://joya9tv1.com',
          guardahd: 'https://guardahd.stream',
          ridomovies: 'https://ridomovies.tv',
          showbox: 'https://showbox.media',
          kisskh: 'https://kisskh.co',
          flixhq: 'https://flixhq.to',
          vadapav: 'https://vadapav.mov',
          a111477: 'https://a.111477.xyz',
          topmovies: 'https://moviesleech.art',
          autoembed: 'https://autoembed.cc',
          anikoto: 'https://anikototv.to',
          kickassanime: 'https://kaa.lt',
          kickAssAnime: 'https://kaa.lt',
          moviebox: 'https://officialmoviebox.com',
          movieboxweb: 'https://officialmoviebox.com',
          moviesapi: 'https://vidspark.to',
          '9xflix': 'https://soft-water-2a42.flixoflixx.workers.dev',
          uniquestream: 'https://uniquestream.net',
          torrentio: 'https://torrentio.strem.fun',
          skymoviehd: 'https://skymovieshd.ink',
          hianime: 'https://hianime.to',
          animetsu: 'https://animetsu.cc',
          tokyoinsider: 'https://tokyoinsider.com',
          dooflix: 'https://dooflix.app',
          primewire: 'https://primewire.tf',
          moviezwap: 'https://moviezwap.org',
          gokuhd: 'https://gokuhd.com',
          eonmovies: 'https://eonmovies.com',
        };
        return fallbacks[normalizedKey] || fallbacks[key?.toLowerCase?.()] || `https://${key}`;
      },
      openWebView: async (url, options) => {
        try {
          return await openWebView(url, options);
        } catch (e) {
          console.warn('[ExtensionManager] openWebView failed:', e?.message || e);
          return { data: '', cookies: '', cookieMap: {}, url, userAgent: CLEAN_ANDROID_UA };
        }
      },
      commonHeaders: COMMON_HEADERS,
      kvStore: createKvStoreShim('shared'),
    };

    // getPosts / getSearchPosts / getRawProviderStream / getProviderMeta all read
    // this._lastProviderContext, which was never assigned - they were handing
    // providers an empty object, so any bundle destructuring axios/cheerio failed.
    this._lastProviderContext = providerContext;

    // Auto-initialize if not initialized or if no providers are loaded
    if (!this.isInitialized || this.installedProviders.length === 0) {
      await this.initialize();
    }

    const runProvider = async (provider, index) => {
      if (this.isProviderDisabled(provider.value)) {
        console.log(`[ExtensionManager] Skipping ${provider.display_name}: provider is marked disabled`);
        return;
      }
      const module = await this.getOrCompileProviderModule(provider.value);
      if (!module || !module.stream || !module.posts) {
        return;
      }

      if (abortSignal?.aborted) return;

      try {
        console.log(`[ExtensionManager] Starting provider: ${provider.display_name}`);

        if (!module.posts.getSearchPosts) return;
        if (abortSignal?.aborted) return;

        const providerBaseUrl = await providerContext.getBaseUrl(provider.value);
        providerContext._currentProviderBaseUrl = providerBaseUrl;
        if (module.__providerGlobal__) {
          module.__providerGlobal__.__currentBaseUrl = providerBaseUrl;
        }

        // Only use tt-prefixed IDs as imdbId — numeric IDs are TMDB IDs, not IMDB
        const rawImdb = meta.imdbId || meta.imdb_id || meta.external_ids?.imdb_id || '';
        const imdbId = typeof rawImdb === 'string' && rawImdb.startsWith('tt') ? rawImdb : '';
        const tmdbId = meta.tmdbId || meta.tmdb_id || (String(meta.id || '').match(/^\d+$/) ? String(meta.id) : '') || '';
        const metaNameNoQuotes = metaName.replace(/['’"”]/g, '').trim();
        const cleanMetaName = metaName.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
        const shortMetaName = cleanMetaName.split(' ').slice(0, 3).join(' ');
        const queryYearMatch = String(meta?.year || '').match(/\b(19\d{2}|20\d{2})\b/);
        const queryYear = queryYearMatch ? queryYearMatch[1] : '';
        const titleWithYear = queryYear ? `${cleanMetaName} ${queryYear}` : cleanMetaName;

        const makeSearchArgs = (q) => ({
          searchQuery: q,
          filter: q,
          query: q,
          search: q,
          imdbId,
          tmdbId: tmdbId,
          type: streamType === 'series' ? 'series' : 'movie',
          page: 1,
          providerValue: provider.value,
          signal: abortSignal,
          providerContext,
        });

        let topPosts = [];
        if (meta.targetPostLink && (meta.targetProvider || '').toLowerCase() === (provider.value || '').toLowerCase()) {
          topPosts = [{ link: meta.targetPostLink, title: meta.targetPostTitle || metaName }];
        } else {
          let posts = [];

          // Primary search with raw metaName (6s timeout — matching Vega's getSearchPosts speed)
          try {
            posts = await withTimeout(
              module.posts.getSearchPosts(makeSearchArgs(metaName)),
              6000, `${provider.display_name}::getSearchPosts`
            );
          } catch (_) {}

          // Fallback 1: try title without apostrophes / quotes (e.g. "Dont Say Good Luck")
          if ((!posts || posts.length === 0) && metaNameNoQuotes && metaNameNoQuotes !== metaName && !abortSignal?.aborted) {
            try {
              posts = await withTimeout(
                module.posts.getSearchPosts(makeSearchArgs(metaNameNoQuotes)),
                6000, `${provider.display_name}::getSearchPosts-noquotes`
              );
            } catch (_) {}
          }

          // Fallback 2: try sanitized title if still no posts
          if ((!posts || posts.length === 0) && cleanMetaName && cleanMetaName !== metaName && cleanMetaName !== metaNameNoQuotes && !abortSignal?.aborted) {
            try {
              posts = await withTimeout(
                module.posts.getSearchPosts(makeSearchArgs(cleanMetaName)),
                6000, `${provider.display_name}::getSearchPosts-clean`
              );
            } catch (_) {}
          }

          // Fallback 3: try title with release year (e.g. "Tenet 2020")
          if ((!posts || posts.length === 0) && titleWithYear && titleWithYear !== cleanMetaName && titleWithYear !== metaName && !abortSignal?.aborted) {
            try {
              posts = await withTimeout(
                module.posts.getSearchPosts(makeSearchArgs(titleWithYear)),
                6000, `${provider.display_name}::getSearchPosts-year`
              );
            } catch (_) {}
          }

          // Fallback 4: try short title (2-3 words) if still no posts
          if ((!posts || posts.length === 0) && shortMetaName && shortMetaName !== cleanMetaName && !abortSignal?.aborted) {
            try {
              posts = await withTimeout(
                module.posts.getSearchPosts(makeSearchArgs(shortMetaName)),
                6000, `${provider.display_name}::getSearchPosts-short`
              );
            } catch (_) {}
          }

          if (abortSignal?.aborted) return;
          if (!posts || posts.length === 0) {
            return;
          }

          // Filter and rank matching posts (take top matching posts per provider)
          const matchingPosts = [];
          posts.forEach(p => {
            const title = p.title || p.name || '';
            if (!title) return;

            const verifyResult = isExactTitleAndYearMatch(meta, title, streamType);
            if (verifyResult.match) {
              matchingPosts.push({ post: p, score: verifyResult.score || 100 });
            } else if (verifyResult.score && verifyResult.score >= 50) {
              matchingPosts.push({ post: p, score: verifyResult.score });
            } else {
              const lowerTitle = title.toLowerCase();
              const words = cleanMetaName.toLowerCase().split(/\s+/).filter(w => w.length > 2);
              if (words.length > 0 && words.every(w => lowerTitle.includes(w))) {
                matchingPosts.push({ post: p, score: 75 });
              }
            }
          });

          matchingPosts.sort((a, b) => b.score - a.score);
          topPosts = matchingPosts.slice(0, 8).map(item => item.post);
        }

        if (topPosts.length === 0) {
          return;
        }

        const matchSeason = (title, s) => {
          if (!s) return true;
          const n = Number(s);
          if (isNaN(n)) return true;
          const pad = String(n).padStart(2, '0');
          const ordinals = ['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th'];
          const ord = ordinals[n - 1] || `${n}th`;
          return new RegExp(
            `(\\bseason[\\s._-]*0?${n}\\b|\\bs0?${n}\\b|\\bs${pad}\\b|\\b${ord}[\\s._-]*season\\b|\\bseason[\\s._-]*${ord}\\b|all\\s+seasons|complete\\s+series|complete\\s+season|\\bs01-s0?\\d+\\b|\\bs1-s?\\d+\\b)`,
            'i'
          ).test(title);
        };

        const matchEpisode = (title, e) => {
          if (!e) return true;
          const n = Number(e);
          if (isNaN(n)) return true;
          const pad = String(n).padStart(2, '0');
          if (!title || typeof title !== 'string') return false;

          const epRegex = new RegExp(
            `(\\bepisode[\\s._-]*0?${n}\\b|\\bep[\\s._-]*0?${n}\\b|\\be0?${n}\\b|\\be${pad}\\b|\\bs\\d+e0?${n}\\b|\\bs\\d+e${pad}\\b|\\bep\\s*#?\\s*0?${n}\\b|\\b${n}\\s*of\\s*\\d+\\b)`,
            'i'
          );
          return epRegex.test(title);
        };

        // Query each matching post for streams
        for (const matchingPost of topPosts) {
          if (!matchingPost.link || abortSignal?.aborted) continue;

          if (!matchingPost.link.startsWith('http://') && !matchingPost.link.startsWith('https://')) {
            matchingPost.link = `${providerBaseUrl.replace(/\/+$/, '')}/${matchingPost.link.replace(/^\/+/, '')}`;
          }

          console.log(`[ExtensionManager] ${provider.display_name}: querying direct streams for "${matchingPost.title}"`);
          const postDetails = parsePostTitleDetails(matchingPost.title || '');

          const streamTargets = [];
          const seenTargetLinks = new Set();
          const addTarget = (t) => {
            if (t?.link && typeof t.link === 'string') {
              let trimmed = t.link.trim();
              if (trimmed && !trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
                trimmed = `${providerBaseUrl.replace(/\/+$/, '')}/${trimmed.replace(/^\/+/, '')}`;
              }
              if (trimmed && !seenTargetLinks.has(trimmed)) {
                seenTargetLinks.add(trimmed);
                streamTargets.push({ ...t, link: trimmed });
              }
            }
          };

          const rawPostLink = matchingPost.link || matchingPost.url || '';
          const absolutePostLink = (rawPostLink && !rawPostLink.startsWith('http://') && !rawPostLink.startsWith('https://'))
            ? `${providerBaseUrl.replace(/\/+$/, '')}/${rawPostLink.replace(/^\/+/, '')}`
            : rawPostLink;

          // 1. Fetch metadata first to extract all quality & download links (480p, 720p, 1080p, 4K)
          if (module.meta?.getMeta) {
            try {
              const detailMeta = await withTimeout(
                module.meta.getMeta({
                  link: absolutePostLink,
                  url: absolutePostLink,
                  provider: provider.value,
                  providerValue: provider.value,
                  providerContext,
                }),
                12000, `${provider.display_name}::getMeta`
              );

              if (detailMeta?.linkList?.length > 0) {
                if (streamType === 'series') {
                  const targetSeasons = detailMeta.linkList.filter(s => s && matchSeason(s.title || '', season));
                  const activeSeasons = targetSeasons.length > 0 ? targetSeasons : detailMeta.linkList;

                  for (const seasonEntry of activeSeasons) {
                    const seasonTitle = seasonEntry.title || '';
                    const seasonQuality = seasonEntry.quality || normalizeQuality(seasonTitle);
                    const seasonSize = seasonEntry.size || parsePostTitleDetails(seasonTitle, seasonQuality).size || null;

                    if (Array.isArray(seasonEntry.directLinks) && seasonEntry.directLinks.length > 0) {
                      let targetEps = seasonEntry.directLinks.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                      // If no title matched by regex but array length matches episode index (e.g. array of 10 episodes and episode is 1)
                      if (targetEps.length === 0 && Number(episode) > 0 && seasonEntry.directLinks.length >= Number(episode)) {
                        const indexedEp = seasonEntry.directLinks[Number(episode) - 1];
                        if (indexedEp) targetEps = [indexedEp];
                      }
                      for (const ep of targetEps) {
                        const epTitle = ep.title || ep.name || seasonTitle;
                        const epQuality = ep.quality || seasonQuality || normalizeQuality(epTitle);
                        const epSize = ep.size || parsePostTitleDetails(epTitle, epQuality).size || seasonSize;
                        addTarget({
                          link: ep.link,
                          quality: epQuality,
                          title: epTitle,
                          size: epSize,
                        });
                      }
                    } else if (seasonEntry.episodesLink && module.episodes?.getEpisodes) {
                      try {
                        const episodesList = await withTimeout(
                          module.episodes.getEpisodes({
                            url: seasonEntry.episodesLink,
                            link: seasonEntry.episodesLink,
                            provider: provider.value,
                            providerValue: provider.value,
                            providerContext,
                          }),
                          12000, `${provider.display_name}::getEpisodes`
                        );
                        if (Array.isArray(episodesList)) {
                          let targetEps = episodesList.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                          if (targetEps.length === 0 && Number(episode) > 0 && episodesList.length >= Number(episode)) {
                            const indexedEp = episodesList[Number(episode) - 1];
                            if (indexedEp) targetEps = [indexedEp];
                          }
                          for (const ep of targetEps) {
                            const epTitle = ep.title || ep.name || seasonTitle;
                            const epQuality = ep.quality || seasonQuality || normalizeQuality(epTitle);
                            const epSize = ep.size || parsePostTitleDetails(epTitle, epQuality).size || seasonSize;
                            addTarget({
                              link: ep.link,
                              quality: epQuality,
                              title: epTitle,
                              size: epSize,
                            });
                          }
                        }
                      } catch (_) {}
                    }
                  }
                } else {
                  for (const entry of detailMeta.linkList) {
                    const entryTitle = entry.title || '';
                    const entryQuality = entry.quality || normalizeQuality(entryTitle);
                    const entrySize = entry.size || parsePostTitleDetails(entryTitle, entryQuality).size || null;

                    if (Array.isArray(entry.directLinks) && entry.directLinks.length > 0) {
                      for (const dl of entry.directLinks) {
                        const dlTitle = dl.title || dl.name || entryTitle;
                        const dlQuality = dl.quality || entryQuality || normalizeQuality(dlTitle);
                        const dlSize = dl.size || parsePostTitleDetails(dlTitle, dlQuality).size || entrySize;
                        addTarget({
                          link: dl.link || dl.url || dl.episodesLink,
                          quality: dlQuality,
                          title: dlTitle,
                          size: dlSize,
                        });
                      }
                    } else if (entry.link || entry.url || entry.episodesLink) {
                      addTarget({
                        link: entry.link || entry.url || entry.episodesLink,
                        quality: entryQuality,
                        title: entryTitle,
                        size: entrySize,
                      });
                    }
                  }
                  if (Array.isArray(detailMeta.episodesList) && detailMeta.episodesList.length > 0) {
                    for (const ep of detailMeta.episodesList) {
                      const epTitle = ep.title || ep.name || '';
                      const epQuality = ep.quality || normalizeQuality(epTitle);
                      const epSize = ep.size || parsePostTitleDetails(epTitle, epQuality).size || null;
                      addTarget({
                        link: ep.link || ep.url || ep.episodesLink,
                        quality: epQuality,
                        title: epTitle,
                        size: epSize,
                      });
                    }
                  }
                }
              }
            } catch (metaErr) {
              console.warn(`[ExtensionManager] ${provider.display_name} getMeta warning:`, metaErr?.message || metaErr);
            }
          }

          // 2. Only include main post link as fallback for movies or direct-embed providers
          if (streamType !== 'series' || streamTargets.length === 0) {
            const pVal = (provider.value || '').toLowerCase();
            const isEmbedProvider = pVal === 'ridomovies' || pVal === 'autoembed' || pVal === 'torrentio';
            if (streamType !== 'series' || isEmbedProvider) {
              addTarget({
                link: matchingPost.link,
                quality: postDetails.quality || 'HD',
                title: matchingPost.title,
                size: postDetails.size || null,
              });
            }
          }

          if (streamTargets.length === 0 || abortSignal?.aborted) continue;

          let resolvedStreams = [];

          // 3. Resolve stream mirrors with bounded concurrency (up to 12 quality targets, max 3 concurrent)
          const safeSignal = abortSignal || { aborted: false, addEventListener: () => {}, removeEventListener: () => {} };
          const activeTargets = streamTargets.slice(0, 12);
          const TARGET_CONCURRENCY = 3;
          const targetExecuting = new Set();
          for (const target of activeTargets) {
            if (abortSignal?.aborted) break;
            const p = (async () => {
              try {
                let streamLinkParam = target.link;
                const pVal = (provider.value || '').toLowerCase();
                const matchedImdb = (matchingPost.link || target.link || '').match(/(tt\d+)/i) || (imdbId || '').match(/(tt\d+)/i);
                const effectiveImdb = matchedImdb ? matchedImdb[1] : (imdbId || '');

                if (pVal === 'torrentio') {
                  streamLinkParam = effectiveImdb || target.link;
                } else if (pVal === 'ridomovies' || pVal === 'autoembed') {
                  streamLinkParam = JSON.stringify({
                    title: metaName,
                    imdbId: effectiveImdb,
                    tmdbId: meta.tmdbId || meta.tmdb_id || meta.id || '',
                    type: streamType === 'series' ? 'series' : 'movie',
                    season: String(season || '1'),
                    episode: String(episode || '1'),
                  });
                }

                const subStreams = await withTimeout(
                  module.stream.getStream({
                    link: streamLinkParam,
                    url: streamLinkParam,
                    id: streamLinkParam,
                    type: streamType === 'series' ? 'series' : 'movie',
                    season: Number(season) || 1,
                    episode: Number(episode) || 1,
                    signal: safeSignal,
                    providerValue: provider.value,
                    provider: provider.value,
                    isDownload: false,
                    providerContext,
                  }),
                  30000, `${provider.display_name}::getStream`
                );
                if (Array.isArray(subStreams) && subStreams.length > 0) {
                  const withMeta = subStreams.map(s => (s && typeof s === 'object') ? {
                    ...s,
                    _targetQuality: target.quality,
                    _targetSize: target.size,
                    _targetTitle: target.title,
                  } : s);
                  resolvedStreams.push(...withMeta);
                }
              } catch (strErr) {
                console.warn(`[ExtensionManager] ${provider.display_name} getStream warning:`, strErr?.message || strErr);
              }
            })().finally(() => targetExecuting.delete(p));
            targetExecuting.add(p);
            if (targetExecuting.size >= TARGET_CONCURRENCY) {
              await Promise.race(targetExecuting);
            }
          }
          await Promise.allSettled(Array.from(targetExecuting));

          if (abortSignal?.aborted || resolvedStreams.length === 0) continue;

          const validMapped = resolvedStreams
            .filter(s => s && typeof s === 'object' && (s.link || s.url || s.file || s.stream))
            .map((stream) => {
              const streamUrl = stream.link || stream.url || stream.file || stream.stream;
              
              // 1. Resolve Quality
              let rawQuality = stream.quality || stream._targetQuality || '';
              if (!rawQuality) {
                const combinedForQuality = `${stream.title || ''} ${stream.server || ''} ${stream._targetTitle || ''} ${matchingPost.title || ''}`;
                const matchQ = combinedForQuality.match(/\b(4k|2160p?|1080p?|720p?|480p?|360p?)\b/i);
                if (matchQ) {
                  rawQuality = matchQ[1].toUpperCase();
                }
              }
              const quality = normalizeQuality(rawQuality || postDetails.quality || 'HD');

              // 2. Resolve Size accurately
              let size = (stream.size && typeof stream.size === 'string' && stream.size.trim() && stream.size.trim() !== '?')
                ? stream.size.trim()
                : (stream._targetSize || null);

              if (!size && stream._targetTitle) {
                size = parsePostTitleDetails(stream._targetTitle, quality).size || null;
              }
              if (!size && stream.title) {
                size = parsePostTitleDetails(stream.title, quality).size || null;
              }
              if (!size && matchingPost.title) {
                size = parsePostTitleDetails(matchingPost.title, quality).size || null;
              }

              const parsedPostLangs = postDetails.languages || [];
              const streamLangs = Array.isArray(stream.languages) ? stream.languages : [];
              const languages = streamLangs.length > 0 ? streamLangs : parsedPostLangs;

              let title = (stream.title && stream.title.trim()) ? stream.title.trim() : '';
              if (!title || title.toLowerCase() === metaName.toLowerCase() || title.length < 10) {
                if (stream._targetTitle && stream._targetTitle.length > 8) {
                  title = stream._targetTitle;
                } else if (matchingPost.title && matchingPost.title.length > title.length) {
                  title = matchingPost.title;
                } else if (streamType === 'series' && season && episode) {
                  title = `${metaName} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')} [${quality}]`;
                } else {
                  title = `${metaName} [${quality}]`;
                }
              }

              return {
                addonName: provider.display_name,
                addonId: `provider.${provider.value}`,
                name: (stream.server && typeof stream.server === 'string') ? stream.server : 'Direct',
                title,
                url: streamUrl,
                quality,
                size,
                languages,
                isTorrent: false,
                isProvider: true,
                isDirectHttp: true,
                headers: stream.headers || providerContext.commonHeaders,
              };
            }).filter(Boolean);

          if (validMapped.length > 0 && !abortSignal?.aborted) {
            streamResults.push(...validMapped);
            if (onStreamFound) {
              onStreamFound(validMapped);
            }
            console.log(`[ExtensionManager] ${provider.display_name}: delivered ${validMapped.length} stream(s) instantly`);
          }
        }

        console.log(`[ExtensionManager] ${provider.display_name}: finished -- total ${streamResults.length} stream(s) accumulated`);
      } catch (err) {
        console.warn(`[ExtensionManager] ${provider.display_name} failed:`, err?.message || err);
      } finally {
        this.loadedModules.delete(provider.value);
      }
    };

    const cacheKey = `@adm_stream_cache_v2:${meta.imdbId || metaName}:${streamType}:${season}:${episode}`;
    try {
      const cachedRaw = await AsyncStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cachedStreams = JSON.parse(cachedRaw);
        if (Array.isArray(cachedStreams) && cachedStreams.length > 0 && onStreamFound) {
          onStreamFound(cachedStreams);
          console.log(`[ExtensionManager] Delivered ${cachedStreams.length} cached stream(s) instantly (0ms)`);
        }
      }
    } catch (_) {}

    // Seed all provider globals with the fetched registry data mapping all key aliases
    const seedData = {};

    if (domains && typeof domains === 'object') {
      for (const [k, v] of Object.entries(domains)) {
        if (v && typeof v === 'object') {
          seedData[k] = v;
          seedData[k.toLowerCase()] = v;
          
          const lowerK = k.toLowerCase();
          if (lowerK === 'luxmovies' || lowerK === 'rogmovies' || lowerK === 'lux') {
            seedData['luxmovies'] = v;
            seedData['rogmovies'] = v;
            seedData['lux'] = v;
          } else if (lowerK === 'hdhub' || lowerK === 'hdhub4u') {
            seedData['hdhub'] = v;
            seedData['hdhub4u'] = v;
          } else if (lowerK === 'w4u' || lowerK === 'world4u' || lowerK === 'world4ufree') {
            seedData['w4u'] = v;
            seedData['world4u'] = v;
            seedData['world4ufree'] = v;
          } else if (lowerK === 'vega' || lowerK === 'vegamovies') {
            seedData['vega'] = v;
            seedData['vegamovies'] = v;
          } else if (lowerK === 'mod' || lowerK === 'moviesmod') {
            seedData['mod'] = v;
            seedData['moviesmod'] = v;
          } else if (lowerK === 'uhd' || lowerK === 'uhdmovies') {
            seedData['uhd'] = v;
            seedData['uhdmovies'] = v;
          } else if (lowerK === 'drive' || lowerK === 'moviesdrive') {
            seedData['drive'] = v;
            seedData['moviesdrive'] = v;
          } else if (lowerK === 'multi' || lowerK === 'multimovies') {
            seedData['multi'] = v;
            seedData['multimovies'] = v;
          } else if (lowerK === '1cinevood' || lowerK === 'cinewood') {
            seedData['1cinevood'] = v;
            seedData['cinewood'] = v;
          } else if (lowerK === 'kat' || lowerK === 'katmovies' || lowerK === 'katmoviefix') {
            seedData['kat'] = v;
            seedData['katmovies'] = v;
            seedData['katmoviefix'] = v;
          }
        }
      }
    }

    if (urlsJson && typeof urlsJson === 'object') {
      for (const [k, v] of Object.entries(urlsJson)) {
        if (v && typeof v === 'object') {
          seedData[k] = v;
          seedData[k.toLowerCase()] = v;
        }
      }
    }

    for (const provider of this.installedProviders) {
      const module = this.loadedModules.get(provider.value);
      if (module && module.__providerGlobal__) {
        module.__providerGlobal__.__vegaProviderBaseUrlCache__ = {
          data: seedData,
          expiresAt: Date.now() + 3_600_000,
        };
      }
    }

    // Filter out disabled providers
    const activeInstalled = this.installedProviders.filter(p => p && !this.isProviderDisabled(p.value));

    // Sort installed providers so Tier-1 primary providers run first (0.5-2s fast delivery)
    const TIER_1_KEYS = new Set([
      'vega', 'vegamovies',
      'drive', 'moviesdrive',
      '4khdhub', 'hdhub', 'hdhub4u',
      'cinewood', '1cinevood',
      'kat', 'katmovies', 'katmoviefix',
      'mod', 'moviesmod',
      'uhd', 'uhdmovies',
      'multi', 'multimovies',
      'w4u', 'world4u', 'world4ufree',
      'moviebox', 'movieboxweb',
      'protonmovies', 'cinemaluxe',
      'filmyfly', 'gokuhd',
      'netflixmirror', 'primemirror',
      'autoembed', 'showbox', 'flixhq',
      'vadapav', 'moviesapi', 'cinefreak', 'torrentio'
    ]);
    const tier1Providers = activeInstalled.filter(p => (TIER_1_KEYS.has((p.value || '').toLowerCase()) || TIER_1_KEYS.has((p.display_name || '').toLowerCase())));
    const tier2Providers = activeInstalled.filter(p => (!TIER_1_KEYS.has((p.value || '').toLowerCase()) && !TIER_1_KEYS.has((p.display_name || '').toLowerCase())));
    const sortedProviders = [...tier1Providers, ...tier2Providers];

    // If a specific targetProvider is requested (e.g. when a provider tab is tapped), only run that provider
    let providersToRun = sortedProviders;
    if (meta?.targetProvider) {
      const tp = String(meta.targetProvider).toLowerCase().trim();
      providersToRun = sortedProviders.filter(p => (p.value || '').toLowerCase() === tp || (p.display_name || '').toLowerCase() === tp);
    }

    console.log(`[ExtensionManager] Launching ${providersToRun.length} providers (${tier1Providers.length} Tier-1 primary first) in high-speed dynamic worker pool...`);
    
    // Dynamic Worker Pool — 12 concurrent (Vega parity: all providers fire in parallel)
    const CONCURRENCY_LIMIT = 12;
    const executing = new Set();
    for (let i = 0; i < providersToRun.length; i++) {
      if (abortSignal?.aborted) break;
      const provider = providersToRun[i];
      const p = Promise.resolve()
        .then(() => runProvider(provider, i))
        .catch(err => console.warn(`[ExtensionManager] Worker error for ${provider.display_name}:`, err?.message || err))
        .finally(() => executing.delete(p));
      executing.add(p);
      if (executing.size >= CONCURRENCY_LIMIT) {
        await Promise.race(executing);
      }
    }
    await Promise.allSettled(Array.from(executing));

    if (streamResults.length > 0) {
      try {
        await AsyncStorage.setItem(cacheKey, JSON.stringify(streamResults.slice(0, 100)));
      } catch (_) {}
    }

    return streamResults;
  }

  /**
   * Directly queries a specific provider for stream links.
   * Supports both:
   * 1. High-level query: getProviderStream(meta, providerValue, streamType, season, episode, abortSignal, onStreamFound)
   * 2. Direct link query: getProviderStream({ providerValue, link, type, signal })
   */
  async getProviderStream(metaOrOptions, providerValue, streamType = 'movie', season = null, episode = null, abortSignal = null, onStreamFound = null) {
    if (!metaOrOptions) return [];

    // Check for object signature { providerValue, link, type, signal }
    if (typeof metaOrOptions === 'object' && metaOrOptions.link && metaOrOptions.providerValue) {
      return this.getRawProviderStream(metaOrOptions);
    }

    const meta = metaOrOptions;
    const targetVal = String(providerValue || meta.targetProvider || '').toLowerCase().trim();
    const provider = this.installedProviders.find(p =>
      (p.value || '').toLowerCase() === targetVal ||
      (p.display_name || '').toLowerCase() === targetVal
    );

    if (!provider) {
      console.warn(`[ExtensionManager] getProviderStream: Provider "${providerValue}" not installed.`);
      return [];
    }

    const singleResults = [];
    const callback = (streams) => {
      singleResults.push(...streams);
      if (onStreamFound) onStreamFound(streams);
    };

    try {
      await this.getStreamLinks({ ...meta, targetProvider: provider.value }, streamType, season, episode, abortSignal, callback);
    } catch (e) {
      console.warn(`[ExtensionManager] getProviderStream error for ${provider.display_name}:`, e?.message || e);
    }

    return singleResults;
  }

  /**
   * Direct single-provider stream lookup matching vega-app-main ProviderManager.getStream
   */
  async getRawProviderStream({ providerValue, link, type, signal }) {
    if (!this.isInitialized) await this.initialize();
    const module = this.loadedModules.get(providerValue);
    if (!module || !module.stream?.getStream) return [];
    try {
      const streams = await withTimeout(
        module.stream.getStream({ link, type, signal, providerContext: this._lastProviderContext || {} }),
        5000,
        `${providerValue}::getProviderStream`
      );
      return Array.isArray(streams) ? streams : [];
    } catch (e) {
      console.warn(`[ExtensionManager] getProviderStream error (${providerValue}):`, e?.message || e);
      return [];
    }
  }

  /**
   * Set active provider repository source.
   */
  async setActiveSource(source) {
    this.activeSource = source;
    await AsyncStorage.setItem(ACTIVE_SOURCE_KEY, JSON.stringify(source));
    console.log('[ExtensionManager] Changed active source to:', source.author);
  }

  /**
   * Add a repository source.
   */
  async addSource(author, url) {
    if (this.sources.some(s => s.author === author || s.url === url)) {
      throw new Error('Source already exists');
    }
    const newSource = { author, url };
    this.sources.push(newSource);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
  }

  /**
   * Remove a repository source.
   */
  async removeSource(author) {
    if (author === 'vega-org') throw new Error('Cannot delete default source');
    this.sources = this.sources.filter(s => s.author !== author);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
    if (this.activeSource.author === author) {
      await this.setActiveSource(DEFAULT_SOURCE);
    }
  }

  /**
   * Direct single-provider metadata lookup matching vega-app-main ProviderManager.getMetaData
   */
  async getProviderMeta({ providerValue, link }) {
    if (!this.isInitialized) await this.initialize();
    const module = this.loadedModules.get(providerValue);
    if (!module || !module.meta?.getMeta) return null;
    try {
      return await withTimeout(
        module.meta.getMeta({ link, providerContext: this._lastProviderContext || {} }),
        5000,
        `${providerValue}::getProviderMeta`
      );
    } catch (e) {
      console.warn(`[ExtensionManager] getProviderMeta error (${providerValue}):`, e?.message || e);
      return null;
    }
  }

  /**
   * PHASE 1 — Fast source discovery (Vega architecture).
   * Runs ONLY getSearchPosts across all providers in parallel (concurrency=15, 6s timeout).
   * NO getMeta, NO getStream. Results arrive fast (2-4s typically).
   *
   * Calls onSourceFound(sourceCard) for each provider match as it arrives.
   * SourceCard shape: { providerValue, providerName, postLink, postTitle, quality, languages, size }
   */
  async getProviderPosts(meta, streamType = 'movie', abortSignal = null, onSourceFound = null, onProviderStatus = null) {
    if (!meta) return [];

    if (!this.isInitialized || this.installedProviders.length === 0) {
      await this.initialize();
    }

    let effectiveMeta = { ...meta };
    let metaName = effectiveMeta.name || effectiveMeta.title || '';

    if (!metaName && (effectiveMeta.id || effectiveMeta.imdb_id || effectiveMeta.imdbId)) {
      try {
        const idToResolve = effectiveMeta.id || effectiveMeta.imdb_id || effectiveMeta.imdbId;
        const resolved = await fetchMetaDetail(streamType || 'movie', idToResolve);
        if (resolved?.name || resolved?.title) {
          effectiveMeta = { ...resolved, ...effectiveMeta, name: resolved.name || resolved.title };
          metaName = effectiveMeta.name;
        }
      } catch (_) {}
    }

    // TMDB → IMDB resolution
    const hasImdb = typeof effectiveMeta.imdbId === 'string' && effectiveMeta.imdbId.startsWith('tt');
    const hasImdbAlt = typeof effectiveMeta.imdb_id === 'string' && effectiveMeta.imdb_id.startsWith('tt');
    if (!hasImdb && !hasImdbAlt) {
      const numericId = effectiveMeta.tmdbId || effectiveMeta.tmdb_id ||
        (String(effectiveMeta.id || '').match(/^\d+$/) ? String(effectiveMeta.id) : '');
      if (numericId) {
        try {
          const res = await withTimeout(
            axios.get(`https://api.themoviedb.org/3/${streamType === 'series' ? 'tv' : 'movie'}/${numericId}/external_ids`, {
              params: { api_key: '4ef0d7355d9ffb5151e987764708ce96' }, timeout: 6000,
            }),
            7000, 'tmdb-ext-ids-p1'
          );
          const extImdb = res?.data?.imdb_id;
          if (extImdb && extImdb.startsWith('tt')) {
            effectiveMeta = { ...effectiveMeta, imdbId: extImdb, imdb_id: extImdb };
          }
        } catch (_) {}
      }
    }

    if (!metaName) return [];

    // Load the domain registries, fetching them when they are not cached yet.
    const { urlsJson, domains } = await this.ensureDomainRegistries();

    const cleanMetaName = metaName.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const metaNameNoQuotes = metaName.replace(/[''\""]/g, '').trim();
    const queryYear = (String(effectiveMeta?.year || '').match(/\b(19\d{2}|20\d{2})\b/) || [])[1] || '';
    const titleWithYear = queryYear ? `${cleanMetaName} ${queryYear}` : cleanMetaName;
    const shortMetaName = cleanMetaName.split(' ').slice(0, 3).join(' ');
    const rawImdb = effectiveMeta.imdbId || effectiveMeta.imdb_id || '';
    const imdbId = typeof rawImdb === 'string' && rawImdb.startsWith('tt') ? rawImdb : '';
    const tmdbId = effectiveMeta.tmdbId || effectiveMeta.tmdb_id ||
      (String(effectiveMeta.id || '').match(/^\d+$/) ? String(effectiveMeta.id) : '') || '';

    const allSourceCards = [];
    const skipReasons = [];
    // Built once: getSeedUrls() allocates a large map, and it was previously
    // rebuilt for every provider and every getBaseUrl call.
    const seedUrls = this.getSeedUrls();

    const runProviderPostsOnly = async (provider) => {
      if (abortSignal?.aborted || this.isProviderDisabled(provider.value)) return;
      if (onProviderStatus) {
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: 'searching',
        });
      }

      const module = await this.getOrCompileProviderModule(provider.value);
      if (!module || !module.posts?.getSearchPosts) {
        skipReasons.push(`${provider.display_name}: no posts module`);
        if (onProviderStatus) {
          onProviderStatus({
            providerValue: provider.value,
            providerName: provider.display_name,
            status: 'unavailable',
            reason: 'no posts module',
          });
        }
        return;
      }
      if (abortSignal?.aborted) return;

      // Resolve base URL through the shared alias-aware resolver so providers
      // whose manifest value differs from their registry key (mod/Moviesmod,
      // uhd/UhdMovies, hdhub4u/hdhub, ...) still get a usable origin.
      const providerBaseUrl = resolveProviderBaseUrl(
        provider.value, urlsJson, domains, seedUrls
      );

      const minCtx = {
        _currentProviderBaseUrl: providerBaseUrl,
        axios,
        cheerio: { load: (html, opts) => cheerio.load(html, opts) },
        // Honour the requested key instead of always returning this provider's
        // own URL - some bundles resolve sibling/CDN hosts through this call.
        getBaseUrl: async (key) => (
          key
            ? (resolveProviderBaseUrl(key, urlsJson, domains, seedUrls) || providerBaseUrl)
            : providerBaseUrl
        ),
        commonHeaders: COMMON_HEADERS,
        Crypto: createCryptoShim(),
        crypto: createCryptoShim(),
        openWebView: async (url, options) => {
          try {
            return await openWebView(url, options);
          } catch (e) {
            console.warn('[ExtensionManager] Phase1 openWebView failed:', e?.message || e);
            return { data: '', cookies: '', cookieMap: {}, url, userAgent: CLEAN_ANDROID_UA };
          }
        },
        kvStore: createKvStoreShim(provider.value),
      };

      const makeArgs = (q) => ({
        searchQuery: q, filter: q, query: q, search: q,
        imdbId, tmdbId,
        type: streamType === 'series' ? 'series' : 'movie',
        page: 1, providerValue: provider.value, signal: abortSignal, providerContext: minCtx,
      });

      let posts = [];
      let lastError = null;
      const tried = new Set();
      for (const q of [metaName, metaNameNoQuotes, cleanMetaName, titleWithYear, shortMetaName]) {
        if (!q || tried.has(q) || abortSignal?.aborted) continue;
        tried.add(q);
        try {
          const found = await withTimeout(
            module.posts.getSearchPosts(makeArgs(q)),
            PHASE1_POSTS_TIMEOUT_MS,
            `${provider.display_name}::p1-posts`
          );
          if (Array.isArray(found) && found.length > 0) { posts = found; break; }
        } catch (e) {
          lastError = e;
        }
      }

      if (abortSignal?.aborted) return;
      if (!posts.length) {
        const reason = `${lastError ? 'error - ' + (lastError?.message || lastError) : 'no results'}` + (providerBaseUrl ? '' : ' (no base URL)');
        skipReasons.push(`${provider.display_name}: ${reason}`);
        if (onProviderStatus) {
          onProviderStatus({
            providerValue: provider.value,
            providerName: provider.display_name,
            status: lastError ? 'error' : 'unavailable',
            reason,
          });
        }
        return;
      }

      // Title matching
      const words = cleanMetaName.toLowerCase().split(/\s+/).filter(w => w.length > 2);
      let bestPost = null, bestScore = 0;
      posts.forEach(p => {
        const t = p.title || p.name || '';
        if (!t) return;
        const vr = isExactTitleAndYearMatch(effectiveMeta, t, streamType);
        let score = vr.match ? (vr.score || 100) : (vr.score >= 50 ? vr.score : (words.length > 0 && words.every(w => t.toLowerCase().includes(w)) ? 70 : 0));

        // For a series, prefer posts that advertise the requested season.
        if (streamType === 'series' && effectiveMeta.season && score > 0) {
          const sNum = Number(effectiveMeta.season);
          const sPad = String(sNum).padStart(2, '0');
          const sRegex = new RegExp(`(\\bseason[\\s._-]*0?${sNum}\\b|\\bs0?${sNum}\\b|\\bs${sPad}\\b|complete|all\\s+seasons)`, 'i');
          if (sRegex.test(t)) {
            score += 40;
          } else if (/\b(season\s*\d+|s\d{2})\b/i.test(t)) {
            score = Math.max(1, score - 40);
          }
        }

        if (score > bestScore) { bestScore = score; bestPost = p; }
      });
      if (!bestPost || bestScore <= 0) {
        skipReasons.push(`${provider.display_name}: ${posts.length} posts, none matched "${metaName}"`);
        if (onProviderStatus) {
          onProviderStatus({
            providerValue: provider.value,
            providerName: provider.display_name,
            status: 'unavailable',
            reason: `${posts.length} posts, none matched`,
          });
        }
        return;
      }

      let postLink = bestPost.link || bestPost.url || '';
      if (postLink && !postLink.startsWith('http://') && !postLink.startsWith('https://')) {
        postLink = `${providerBaseUrl.replace(/\/+$/, '')}/${postLink.replace(/^\/+/, '')}`;
      }

      const postDetails = parsePostTitleDetails(bestPost.title || '');
      const sourceCard = {
        providerValue: provider.value,
        providerName: provider.display_name,
        postLink,
        postTitle: bestPost.title || bestPost.name || metaName,
        quality: postDetails.quality || 'HD',
        languages: postDetails.languages || [],
        size: postDetails.size || null,
        isTorrent: false,
        isProvider: true,
      };

      allSourceCards.push(sourceCard);
      if (onProviderStatus) {
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: 'available',
          sourceCard,
          quality: sourceCard.quality,
          size: sourceCard.size,
        });
      }
      if (onSourceFound && !abortSignal?.aborted) onSourceFound(sourceCard);
      console.log(`[ExtensionManager] Phase1 ✓ ${provider.display_name}: "${bestPost.title}"`);
    };

    const activeInstalled = this.installedProviders.filter(p => p && !this.isProviderDisabled(p.value));
    const executing = new Set();
    for (const provider of activeInstalled) {
      if (abortSignal?.aborted) break;
      const p = Promise.resolve()
        .then(() => runProviderPostsOnly(provider))
        .catch(err => {
          skipReasons.push(`${provider.display_name}: ${err?.message || err}`);
          if (onProviderStatus) {
            onProviderStatus({
              providerValue: provider.value,
              providerName: provider.display_name,
              status: 'error',
              reason: err?.message || String(err),
            });
          }
        })
        .finally(() => executing.delete(p));
      executing.add(p);
      if (executing.size >= PHASE1_CONCURRENCY) await Promise.race(executing);
    }
    await Promise.allSettled(Array.from(executing));

    console.log(
      `[ExtensionManager] Phase1 done: ${allSourceCards.length}/${activeInstalled.length} source cards`
    );
    if (skipReasons.length > 0) {
      console.log('[ExtensionManager] Phase1 skipped:\n  ' + skipReasons.join('\n  '));
    }
    return allSourceCards;
  }

  /**
   * PHASE 2 — On-demand stream extraction.
   * Called when user taps a source card. Runs getMeta + getStream for ONE provider.
   * Returns array of playable { url, quality, title, languages, size } stream objects.
   * Pass onStreamFound to receive links progressively as they resolve.
   */
  async getStreamForProvider(providerValue, postLink, meta, streamType = 'movie', season = null, episode = null, abortSignal = null, onStreamFound = null) {
    if (!this.isInitialized || this.installedProviders.length === 0) {
      await this.initialize();
    }
    // Delegate to getStreamLinks with targetProvider and targetPostLink set — exact matching & fast execution
    return this.getStreamLinks(
      { ...meta, targetProvider: providerValue, targetPostLink: postLink },
      streamType, season, episode, abortSignal, onStreamFound
    );
  }
}

export const extensionManager = new ExtensionManager();
