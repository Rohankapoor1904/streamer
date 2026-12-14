import { getTmdbApiKey, hydrateTmdbApiKey, isTmdbKeyHydrated } from '../config/tmdb';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { providerManager } from './ProviderManager';
import { fetchMetaDetail } from './cinemeta';
import { detectLanguagesFromFields } from './languages';
import { COMMON_HEADERS } from './wafResolver';
import { validateProviderUrl } from '../lib/sandbox/urlGuard';

const PROVIDERS_KEY = '@adm_installed_providers_v2';
const ACTIVE_SOURCE_KEY = '@adm_active_provider_source_v2';
const PROVIDER_SOURCES_KEY = '@adm_provider_sources_v2';
const DISABLED_PROVIDERS_KEY = '@adm_disabled_providers_v2';
const USER_PROVIDER_OVERRIDES_KEY = '@adm_provider_user_overrides_v1';
// v4: keys are not versioned per-module, so bumping the prefix once forces a
// clean re-download of any stale/broken cached modules from previous builds.
export const PROVIDER_MODULES_PREFIX = '@adm_provider_modules_v4_';

const DEFAULT_SOURCE = {
  author: 'vega-org',
  url: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
};

// Phase 1 (source-card discovery) budget per query (25s matching upstream Vega's tested budget).
const PHASE1_POSTS_TIMEOUT_MS = 25000;
// Phase-1 provider fan-out: 4 providers run concurrently to prevent saturating the single-threaded WebView sandbox queue.
// Phase-1 provider fan-out (Vega parity: every provider searches at once).
// The old cap of 4 parked later providers behind slow ones, so they often had
// not even STARTED when the user looked. No per-provider timeout is shortened.
const PHASE1_CONCURRENCY = 16;
// Only a DEFINITIVE "host does not exist / refuses connections" error skips the
// remaining query variants of that provider (every variant hits the same dead
// host). Timeouts, WAF and "blocked" errors still try every variant.
const isHostUnreachableError = (error) =>
  /enotfound|unable to resolve host|econnrefused|name not resolved|no address associated/i.test(String(error?.message || error || ''));

const DEAD_PROVIDER_TTL_MS = 2 * 60 * 1000;
const isDeadHostCircuitError = (error) =>
  /enotfound|unable to resolve host|econnrefused|name not resolved|no address associated|certificate|chain validation|handshake failed|not verified|ssl/i.test(String(error?.message || error || ''));

const isTransportOrHttpAbortError = (error) => {
  const message = String(error?.message || error || '');
  const status = error?.response?.status;
  return (
    isHostUnreachableError(error) ||
    isNetworkOfflineError(error) ||
    status === 403 ||
    (typeof status === 'number' && status >= 500) ||
    /\b(?:http\s*(?:403|500|502|503|504)|status code (?:403|500|502|503|504))\b/i.test(message)
  );
};

const isEmbedProviderValue = (value) => {
  const v = String(value || '').toLowerCase();
  return v === 'ridomovies' || v === 'autoembed' || v === 'moviesapi' || v === 'torrentio';
};

/**
 * Identifies expected transport, DNS, TLS, ISP-sinkhole, or account-link failures
 * (including Android OkHttp messages such as "Failed to connect to .../443")
 * so unreachable providers are reported as unavailable rather than fatal errors.
 */
export const isNetworkOfflineError = (error) => {
  const message = String(error?.message || error || '');
  return /timeout|timed out|enotfound|unable to resolve host|econnrefused|econnreset|etimedout|network request failed|failed to connect|connection reset|socket closed|broken pipe|not verified|certificate|chain validation|handshake failed|ssl|unreachable|abort|cert|link your account|blocked/i.test(message);
};

// Providers whose stream modules decode `link` with JSON.parse (module-side
// decodeLink/encodeLink contract — the meta module returns JSON-encoded
// linkList entries). Feeding them the raw post-URL fallback crashes with
// "Unexpected token 'h', \"https://of\"... is not valid JSON". Most other
// providers accept the plain post URL directly. Keys are lowercase because
// lookups compare against the lowercased provider value.
const ENCODED_LINK_STREAM_PROVIDERS = new Set(['movieboxweb']);

export const PROVIDER_URL_KEY_ALIASES = {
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
  cinevood: '1cinevood',
  '1cinevood': '1cinevood',
  multimovies: 'multi',
  multi: 'multi',
  moviesdrive: 'drive',
  drive: 'drive',
  extramovies: 'extra',
  extra: 'extra',
  flixhq: 'consumet',
  hianime: 'consumet',
  showbox: 'showbox',
  autoembed: 'autoembed',
  dooflix: 'dooflix',
  filmyfly: 'filmyfly',
  movies4u: 'movies4u',
  zeefliz: 'zeefliz',
  primewire: 'primewire',
  anikoto: 'anikoto',
  cinefreak: 'cinefreak',
};

const providerUrlKey = (providerValue) => {
  const raw = String(providerValue || '');
  const lower = raw.toLowerCase().trim();
  return PROVIDER_URL_KEY_ALIASES[lower] || raw;
};

const resolveProviderBaseUrl = (providerValue, urlsJson, domains, fallbacks = null) => {
  const canonical = providerUrlKey(providerValue);
  const candidates = [canonical, String(providerValue || '')];

  const readFrom = (registry) => {
    if (!registry || typeof registry !== 'object') return '';
    const keys = Object.keys(registry);
    for (const candidate of candidates) {
      if (!candidate || candidate === '_fetchedAt') continue;
      const exact = registry[candidate] !== undefined
        ? candidate
        : keys.find(k => k.toLowerCase() === candidate.toLowerCase());
      if (!exact) continue;
      const val = registry[exact];
      if (val && typeof val === 'number') continue; // internal metadata keys (e.g. _fetchedAt)
      const resolved = typeof val === 'object' && val?.url ? val.url : (typeof val === 'string' ? val : '');
      if (resolved) return String(resolved).replace(/\/+$/, '');
    }
    return '';
  };

  return readFrom(urlsJson) || readFrom(domains) || readFrom(fallbacks) || '';
};

const toAbsoluteProviderUrl = (rawLink, providerBaseUrl) => {
  if (!rawLink || typeof rawLink !== 'string') return '';
  const link = rawLink.trim();
  if (!link) return '';
  if (isOpaqueEncodedLink(link) || /^https?:\/\//i.test(link)) {
    return link;
  }
  if (link.startsWith('//')) {
    const proto = /^http:\/\//i.test(providerBaseUrl || '') ? 'http:' : 'https:';
    return `${proto}${link}`;
  }
  if (!providerBaseUrl) return link;
  return `${providerBaseUrl.replace(/\/+$/, '')}/${link.replace(/^\/+/, '')}`;
};

const extractSimpleEpisodeNum = (title = '') => {
  const s = String(title || '').trim();
  if (!s) return null;
  const m = s.match(/(?:episode|ep|e|part|chapter|\d+x)[ .:_#-]*(\d{1,4})(?!\d)|^\s*(\d{1,4})(?:\s*$|\s*[.:_-])/i);
  const raw = m ? (m[1] || m[2]) : null;
  if (!raw) return null;
  const num = parseInt(raw, 10);
  return Number.isFinite(num) ? num : null;
};

const isListDescendingByEpisode = (list) => {
  if (!Array.isArray(list) || list.length < 2) return false;
  let asc = 0;
  let desc = 0;
  let prev = null;
  for (const item of list) {
    const n = extractSimpleEpisodeNum(item?.title || item?.name || '');
    if (n === null) continue;
    if (prev !== null) {
      if (n < prev) desc += 1;
      else if (n > prev) asc += 1;
    }
    prev = n;
  }
  return desc > 0 && desc >= asc * 2;
};

// Opaque, encoded link params produced by provider modules (e.g. movieBoxWeb
// meta encodes {subject, resource} with JSON.stringify). They are NOT
// relative URLs — prepending the provider base URL corrupts them into
// `https://site/{"subject"...}`, which then crashes the stream module's
// JSON.parse with "Unexpected token 'h', \"https://of\"... is not valid JSON".
const isOpaqueEncodedLink = (link) => {
  const trimmed = String(link || '').trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
};

// Timeout wrapper that cancels the underlying work when the deadline hits.
// Accepts an optional AbortController so long-running sandbox invokes are
// actually cancelled — otherwise orphaned invokes keep occupying rate-limiter
// slots and worker capacity (root cause of providers randomly not responding).
const withTimeout = (promise, ms, label = 'operation', controller = null) => {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { controller?.abort(); } catch (_) {}
      reject(new Error(`[ExtensionManager] Timeout: ${label} exceeded ${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
};

export const normalizeQuality = (quality = '') => {
  if (!quality) return 'HD';
  const qStr = String(quality).toUpperCase().trim();
  if (/\b(4K|2160P?|UHD)\b/i.test(qStr)) return '4K';
  if (/\b(1080P?|FHD)\b/i.test(qStr)) return '1080p';
  if (/\b(720P?)\b/i.test(qStr)) return '720p';
  if (/\b(480P?|SD)\b/i.test(qStr)) return '480p';
  if (/\b(360P?)\b/i.test(qStr)) return '360p';
  if (/^\d+p$/i.test(qStr)) return qStr.toLowerCase();
  if (/^\d+$/.test(qStr)) return `${qStr}p`;
  return qStr || 'HD';
};

export const extractDistinctQuality = (text, fallback = 'HD') => {
  if (!text || typeof text !== 'string') return fallback;
  const t = text.trim();
  if (/\b(4k|2160p|uhd)\b/i.test(t) && !/\b(1080p|720p|480p)\b/i.test(t)) return '4K';
  if (/\b(1080p|fhd)\b/i.test(t) && !/\b(720p|480p)\b/i.test(t)) return '1080p';
  if (/\b(720p)\b/i.test(t) && !/\b(1080p|480p)\b/i.test(t)) return '720p';
  if (/\b(480p|sd)\b/i.test(t) && !/\b(1080p|720p)\b/i.test(t)) return '480p';
  if (/\b(360p)\b/i.test(t)) return '360p';
  const m = t.match(/\b(2160p|4k|1080p|720p|480p|360p|uhd|fhd|hd|sd)\b/i);
  return m ? normalizeQuality(m[1]) : fallback;
};

// Height bucket of a quality label/title ('2160' | '1080' | '720' | '480' | '360' | '').
const qualityKeyOf = (value) => {
  const t = String(value || '').toLowerCase();
  if (/\b(2160p?|4k|uhd)\b/.test(t)) return '2160';
  if (/\b(1080p?|fhd)\b/.test(t)) return '1080';
  if (/\b(720p?)\b/.test(t)) return '720';
  if (/\b(480p?|sd)\b/.test(t)) return '480';
  if (/\b(360p?)\b/.test(t)) return '360';
  return '';
};

export const extractDistinctSize = (text) => {
  if (!text || typeof text !== 'string') return null;
  const m = text.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib)(?:\/E)?)\s*(?:\]|\)|\})?/i);
  if (!m) return null;
  const raw = m[1].replace(/\/E/i, '').trim();
  const parts = raw.match(/([\d.]+)\s*([a-zA-Z]+)/);
  if (parts) {
    return `${parts[1]} ${parts[2].toUpperCase().replace('I', '')}`;
  }
  return raw.toUpperCase();
};

export const parsePostTitleDetails = (title = '', targetQuality = null, postObj = null) => {
  const result = { size: null, quality: null, languages: [] };
  const effectiveTitle = title || (postObj && (postObj.title || postObj.name)) || '';
  if (!effectiveTitle && !postObj) return result;

  // --- Quality
  const qualMatch = effectiveTitle.match(/\b(4K|2160p?|1080p?|720p?|480p?|360p?|UHD|FHD|HD|SD)\b/i);
  if (qualMatch) {
    result.quality = normalizeQuality(qualMatch[1]);
  } else if (postObj?.quality) {
    result.quality = normalizeQuality(postObj.quality);
  }

  // --- Size
  let bestSize = null;
  const effectiveQuality = targetQuality || result.quality;
  if (effectiveQuality) {
    const qClean = String(effectiveQuality).toLowerCase().replace(/[p\s]/g, '').trim();
    if (qClean) {
      const idx = effectiveTitle.toLowerCase().indexOf(qClean);
      if (idx !== -1) {
        const sub = effectiveTitle.slice(idx);
        const matchSub = sub.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib|KB|kb))\s*(?:\]|\)|\})?/i);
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

  if (!bestSize) {
    const sizeMatch = effectiveTitle.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib|KB|kb))\s*(?:\]|\)|\})?/i);
    if (sizeMatch) {
      const raw = sizeMatch[1].trim();
      const parts = raw.match(/([\d.]+)\s*([a-zA-Z]+)/);
      if (parts) {
        bestSize = `${parts[1]} ${parts[2].toUpperCase().replace('I', '')}`;
      } else {
        bestSize = raw.toUpperCase();
      }
    } else if (postObj?.size) {
      bestSize = extractDistinctSize(postObj.size) || String(postObj.size);
    }
  }
  result.size = bestSize;

  // --- Languages (detect across title, audio, extra, description, and languages metadata)
  const candidateTexts = [
    effectiveTitle,
    postObj?.audio,
    postObj?.extra,
    postObj?.description,
    Array.isArray(postObj?.languages) ? postObj.languages.join(' ') : postObj?.languages,
    postObj?.lang,
  ].filter(t => typeof t === 'string' && t.trim().length > 0);

  result.languages = detectLanguagesFromFields(...candidateTexts);
  return result;
};

const ROMAN_MAP = {
  i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10',
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10'
};

export const extractCoreTitle = (title) => {
  if (!title || typeof title !== 'string') return '';
  return title
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(part|chapter|vol|volume)\s+(i{1,3}|iv|v|vi{1,3}|ix|x|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, (_, p, n) => {
      const mapped = ROMAN_MAP[n.toLowerCase()];
      return `${p.toLowerCase()} ${mapped || n}`;
    })
    // Strip star ratings (e.g. ⭐ 7.9, 7.5/10, imdb 8.2) before stripping non-alphanumeric
    .replace(/(?:⭐\s*[\d.]+|\b\d+\.\d+\s*\/\s*10\b|\b(?:imdb|rating)\s*[\d.]+\b)/gi, ' ')
    // Strip TV season & episode tags (e.g. Season 01-02, S01-S02, Season 1, S01, All Episode, Prime Series)
    .replace(/\b(?:seasons?|s)\s*\d+\s*[-–]\s*\d+\b/gi, ' ')
    .replace(/\b(?:seasons?|s)\s*\d+\b/gi, ' ')
    .replace(/\b(?:episodes?|e)\s*\d+\s*[-–]\s*\d+\b/gi, ' ')
    .replace(/\b(?:episodes?|e)\s*\d+\b/gi, ' ')
    .replace(/\b(s\d{1,2}\s*e\d{1,2}|all\s+episodes?|all\s+seasons?|complete\s+series|complete\s+season|web\s+series|prime\s*series|series|amazon\s+original|primevideo|netflix\s+original|hbo\s+original|completed|fixed)\b/gi, ' ')
    // Strip audio channels and formats
    .replace(/\b(5\.1|7\.1|2\.0|dd5\.1|ddp5\.1|atmos|dts|truehd|ac3|flac|aac|dss)\b/gi, ' ')
    // Strip quality, release type, and language tags
    .replace(/\b(4k|2160p|1080p|720p|480p|360p|uhd|fhd|hd|sd|hdrip|web-dl|webdl|webrip|bluray|bdrip|brrip|dvdrip|hdtv|x264|x265|hevc|10bit|8bit|hdr|hdr10|hdr10plus|dv|dovi|dolby|vision|remux|proper|repack|extended|unrated|directors cut|director s cut|imax|dual audio|multi audio|hindi|english|korean|japanese|tamil|telugu|bengali|marathi|punjabi|kannada|malayalam|org|esub|esubs|subs|subtitles|full movie|download|movie|stream)\b/gi, ' ')
    .replace(/\[\s*[\d.]+\s*(?:mb|gb|mib|gib)\s*\]/gi, ' ')
    .replace(/\b[\d.]+\s*(?:mb|gb|mib|gib)\b/gi, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const ALLOWED_RELEASE_TAGS = new Set([
  'hindi', 'english', 'dual', 'audio', 'multi', 'dubbed', 'subbed', 'org', 'original',
  'clean', 'proper', 'repack', 'remux', 'extended', 'unrated', 'directors', 'cut',
  'web', 'webrip', 'webdl', 'bluray', 'bdrip', 'brrip', 'hdrip', 'dvdrip', 'hdtv',
  'esub', 'esubs', 'subs', 'sub', 'subtitles', 'x264', 'x265', 'hevc', '10bit', '8bit',
  'ddp', 'dd', 'dd5', 'atmos', 'aac', 'flac', 'dts', 'truehd', 'ac3', 'mp4', 'mkv',
  'movie', 'full', 'cinema', 'print', 'cam', 'hdcam', 'pre', 'rip', 'version',
  'edition', 'imax', 'uhd', 'fhd', 'hd', 'sd', 'download', 'stream', 'links',
  'ita', 'eng', 'spa', 'fra', 'ger', 'rus', 'jpn', 'kor', 'chi', 'tam', 'tel',
  'the', 'a', 'an',
  'hdr', 'hdr10', 'hdr10plus', 'dv', 'dovi', 'dolby', 'vision', 'amzn', 'nf',
  'dsnp', 'atvp', 'hmax', 'bcore', 'zee5', 'sonyliv', 'hotstar', 'v2', 'v3',
  'hq', 'hc', 'pack', 'batch', 'complete', 'collection', 'fastdl', 'hubcloud',
  'gdrive', 'drive', 'pixeldrain', 'dropgalaxy', 'mega', 'katdrive', 'watch',
  'online', 'free', 'all', 'episodes', 'season', 'seasons', 'series', 'episode',
  'ep', 's1', 's2', 's3', 's4', 's5', 'part', 'part1', 'part2', 'telugu',
  'tamil', 'malayalam', 'kannada', 'bengali', 'marathi', 'punjabi', 'gujarati',
  'action', 'thriller', 'drama', 'comedy', 'adventure', 'sci', 'fi', 'crime', 'mystery', 'romance',
  'fixed', 'completed', 'primevideo', 'amazon', 'prime'
]);

const SUBSTANTIVE_SEQUEL_MARKERS = new Set([
  'again', 'returns', 'romulus', 'covenant', 'evil', 'origins', 'prophecy', 'beginning',
  'reloaded', 'revolutions', 'awakens', 'legacy', 'vs', 'predator', 'resurrection'
]);

export const isExactTitleAndYearMatch = (meta, postTitle, streamType) => {
  if (!postTitle || typeof postTitle !== 'string') return { match: false, reason: 'empty_title' };

  const rawMetaTitle = meta?.name || meta?.title || '';
  const rawYearStr = meta?.year ? String(meta.year) : (meta?.releaseInfo ? String(meta.releaseInfo) : '');
  const queryYearMatch = rawYearStr.match(/\b(19\d{2}|20\d{2})\b/);
  const queryYear = queryYearMatch ? queryYearMatch[1] : '';

  const normQueryCore = extractCoreTitle(rawMetaTitle);
  const normPostCore = extractCoreTitle(postTitle);

  // If title normalization yields empty cores (e.g. very short or non-Latin
  // titles), we cannot verify a match — treat as unmatched rather than letting
  // ANY post pass. This was the root cause of wrong-movie streams being shown.
  if (!normQueryCore || !normPostCore) {
    return { match: false, reason: 'empty_cores_after_normalization' };
  }

  // Extract primary main title before subtitle delimiter (e.g. "Stree 2: Sarkate Ka Aatank" -> "Stree 2")
  const primaryPrefix = rawMetaTitle.split(/[:\-–—]/)[0]?.trim();
  const normQueryMain = primaryPrefix && primaryPrefix.length >= 3 ? extractCoreTitle(primaryPrefix) : '';

  // 1. Stream Type Check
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

  // 2. Year Check
  if (streamType !== 'series') {
    const postYearMatch = postTitle.match(/\b(19\d{2}|20\d{2})\b/);
    if (queryYear && postYearMatch && /^\d{4}$/.test(queryYear)) {
      const postYear = parseInt(postYearMatch[1], 10);
      const qYear = parseInt(queryYear, 10);
      if (!isNaN(postYear) && !isNaN(qYear) && Math.abs(postYear - qYear) > 1) {
        return { match: false, reason: `year_mismatch (query: ${queryYear}, post: ${postYear})` };
      }
    }
  }

  // 3. Exact Core Match
  if (normQueryCore === normPostCore) {
    return { match: true, score: 200, ratio: 1.0 };
  }
  if (normQueryMain && normQueryMain === normPostCore) {
    return { match: true, score: 195, ratio: 0.98 };
  }

  // 4. Sequel Number Distinction & Subtitle Equivalence
  // e.g. "Avatar: The Way of Water" vs "Avatar 2 The Way of Water"
  const normPostWithoutSequelNum = normPostCore.replace(/^([a-z0-9]+)\s+\d+\s+/, '$1 ').trim();
  const normQueryWithoutSequelNum = normQueryCore.replace(/^([a-z0-9]+)\s+\d+\s+/, '$1 ').trim();
  if (
    normPostWithoutSequelNum.length >= 5 &&
    normQueryWithoutSequelNum.length >= 5 &&
    normPostWithoutSequelNum === normQueryWithoutSequelNum
  ) {
    return { match: true, score: 195, ratio: 0.98 };
  }

  const queryNums = (normQueryCore.match(/\b\d+\b/g) || []).join(' ');
  const postNums = (normPostCore.match(/\b\d+\b/g) || []).join(' ');
  if (queryNums !== postNums) {
    if (streamType === 'series') {
      // In series searches, post titles almost always contain season, episode, or channel digits
      // (e.g. S01-S02, Season 1, 5.1). If the query itself has no numbers, or the cleaned core
      // matches or contains the query core, do not reject as sequel mismatch.
      const normPostClean = normPostCore.replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim();
      const normQueryClean = normQueryCore.replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim();
      if (!queryNums && (normPostClean === normQueryClean || normPostClean.startsWith(normQueryClean) || normQueryClean.startsWith(normPostClean))) {
        // Proceed to phrase matching
      } else if (normPostClean === normQueryClean) {
        return { match: true, score: 195, ratio: 0.98 };
      } else {
        return { match: false, reason: 'sequel_number_mismatch' };
      }
    } else {
      // If one has sequel number(s) but the other does not, only permit match if both have a shared substantive subtitle (>= 2 extra words)
      const normPostClean = normPostCore.replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim();
      const normQueryClean = normQueryCore.replace(/\b\d+\b/g, '').replace(/\s+/g, ' ').trim();
      const queryExtraWords = normQueryClean.split(/\s+/).filter(Boolean).length;
      if (queryExtraWords >= 3 && normPostClean === normQueryClean) {
        return { match: true, score: 195, ratio: 0.98 };
      }
      // Standalone "Movie" must NEVER match "Movie 2", and vice versa!
      return { match: false, reason: 'sequel_number_mismatch' };
    }
  }

  // 5. Contiguous word-phrase match
  const queryCoreWords = normQueryCore.split(/\s+/).filter(Boolean);
  const postCoreWords = normPostCore.split(/\s+/).filter(Boolean);

  // A one-word title must not gain extra leading words: "Runner" must not match
  // "The Runner" or "Blade Runner" — those are different films.
  if (queryCoreWords.length === 1 && postCoreWords.length > 1 && postCoreWords[postCoreWords.length - 1] === normQueryCore) {
    return { match: false, reason: 'extra_leading_words' };
  }

  const candidateWordLists = [queryCoreWords];
  if (normQueryMain && normQueryMain !== normQueryCore) {
    const mainWords = normQueryMain.split(/\s+/).filter(Boolean);
    if (mainWords.length > 0) candidateWordLists.push(mainWords);
  }

  for (const qWords of candidateWordLists) {
    const hasPhrase = postCoreWords.some((_, start) => {
      // Leading words before the match: if not at index 0, only allow minor articles (the, a, an)
      if (start > 0) {
        const leadingWords = postCoreWords.slice(0, start);
        const onlyArticles = leadingWords.every(w => w === 'the' || w === 'a' || w === 'an');
        if (!onlyArticles) return false;
      }
      const matchedRun = (
        start + qWords.length <= postCoreWords.length &&
        qWords.every((w, offset) => postCoreWords[start + offset] === w)
      );
      if (!matchedRun) return false;

      // Trailing words inspection
      const trailing = postCoreWords.slice(start + qWords.length);
      if (trailing.length === 0) return true;

      // Disallow any substantive sequel marker if not in query
      const hasBadSequelWord = trailing.some(w => SUBSTANTIVE_SEQUEL_MARKERS.has(w) && !qWords.includes(w));
      if (hasBadSequelWord) return false;

      // Check if trailing words are recognized release tags or appear in full query
      const allTagsOrQuery = trailing.every(w => ALLOWED_RELEASE_TAGS.has(w) || queryCoreWords.includes(w));
      if (allTagsOrQuery) return true;

      // Allow foreign/international subtitle tokens (e.g. Italian release title) if release year matches
      const postYearMatch = postTitle.match(/\b(19\d{2}|20\d{2})\b/);
      if (queryYear && postYearMatch && postYearMatch[1] === queryYear && start === 0) {
        return true;
      }

      return false;
    });

    if (hasPhrase) {
      return { match: true, score: 180, ratio: 0.9 };
    }
  }

  return { match: false, reason: 'no_phrase_match' };
};

export const DEFAULT_MANIFEST = [
  { value: 'vega', display_name: 'VMovies', version: '2.52', type: 'global', disabled: false },
  { value: 'autoEmbed', display_name: 'MultiStream', version: '3.7', type: 'global', disabled: false },
  { value: 'drive', display_name: 'MoviesDrive', version: '2.30', type: 'global', disabled: false },
  { value: 'multi', display_name: 'MultiMovies', version: '1.5', type: 'global', disabled: false },
  { value: '4khdhub', display_name: '4khdHub', version: '2.21', type: 'global', disabled: false },
  { value: '1cinevood', display_name: 'Cinewood', version: '1.38', type: 'global', disabled: true },
  { value: 'world4u', display_name: 'World4uFree', version: '1.8', type: 'global', disabled: false },
  { value: 'katmovies', display_name: 'KatMoviesHd', version: '1.39', type: 'global', disabled: false },
  { value: 'mod', display_name: 'MoviesMod', version: '2.1', type: 'global', disabled: false },
  { value: 'uhd', display_name: 'UHDMovies', version: '2.2', type: 'global', disabled: false },
  { value: 'protonMovies', display_name: 'ProtonMovies', version: '1.7', type: 'global', disabled: true },
  { value: 'cinemaLuxe', display_name: 'CinemaLuxe', version: '1.21', type: 'global', disabled: true },
  { value: 'filmyfly', display_name: 'FilmyFly', version: '1.10', type: 'global', disabled: true },
  { value: 'movieBox', display_name: 'MovieBox App', version: '2.5', type: 'global', disabled: true },
  { value: 'movieBoxWeb', display_name: 'MovieBox Web', version: '2.7', type: 'global', disabled: false },
  { value: 'gokuHD', display_name: 'GokuHD', version: '1.7', type: 'global', disabled: true },
  { value: 'dramacool', display_name: 'DramaCool', version: '1.4', type: 'global', disabled: false },
  { value: 'mkvDrama', display_name: 'MKVDrama', version: '1.74', type: 'global', disabled: true },
  { value: 'eonMovies', display_name: 'EonMovies', version: '1.16', type: 'global', disabled: false },
  { value: 'movies4u', display_name: 'Movies4U', version: '1.32', type: 'global', disabled: true },
  { value: 'kmMovies', display_name: 'KmMovies', version: '2.35', type: 'global', disabled: false },
  { value: 'zeefliz', display_name: 'Zeefliz', version: '1.33', type: 'global', disabled: false },
  { value: 'katMovieFix', display_name: 'KatMovieFix', version: '1.18', type: 'global', disabled: true },
  { value: 'ringz', display_name: 'Ringz', version: '1.2', type: 'global', disabled: true },
  { value: 'netflixMirror', display_name: 'NetflixMirror', version: '2.11', type: 'global', disabled: false },
  { value: 'primeMirror', display_name: 'PrimeMirror', version: '2.10', type: 'global', disabled: false },
  { value: 'disneyMirror', display_name: 'DisneyMirror', version: '2.2', type: 'global', disabled: true },
  { value: 'hdhub4u', display_name: 'HdHub4u', version: '2.30', type: 'global', disabled: false },
  { value: 'ogomovies', display_name: 'Ogomovies', version: '1.1', type: 'india', disabled: true },
  { value: 'a111477', display_name: 'A.111477', version: '1.8', type: 'english', disabled: true },
  { value: 'vadapav', display_name: 'VadaPav', version: '1.1', type: 'global', disabled: true },
  { value: 'moviesApi', display_name: 'MoviesApi', version: '1.1', type: 'english', disabled: true },
  { value: 'moviezwap', display_name: 'MoviezWap', version: '1.4', type: 'india', disabled: false },
  { value: 'showbox', display_name: 'ShowBox', version: '1.8', type: 'english', disabled: false },
  { value: 'ridoMovies', display_name: 'RidoMovies', version: '1.4', type: 'english', disabled: true },
  { value: 'flixhq', display_name: 'FlixHQ', version: '1.1', type: 'english', disabled: true },
  { value: 'primewire', display_name: 'Primewire', version: '1.4', type: 'english', disabled: true },
  { value: 'hiAnime', display_name: 'HiAnime', version: '1.2', type: 'english', disabled: true },
  { value: 'animetsu', display_name: 'Animetsu', version: '1.10', type: 'english', disabled: true },
  { value: 'tokyoInsider', display_name: 'TokyoInsider', version: '1.1', type: 'english', disabled: true },
  { value: 'kissKh', display_name: 'KissKh', version: '1.5', type: 'english', disabled: false },
  { value: 'dooflix', display_name: 'Dooflix', version: '1.5', type: 'india', disabled: true },
  { value: 'luxMovies', display_name: 'RogMovies', version: '2.37', type: 'india', disabled: false },
  { value: 'topmovies', display_name: 'TopMovies', version: '1.18', type: 'india', disabled: true },
  { value: 'guardahd', display_name: 'GuardaHD', version: '2.0', type: 'italy', disabled: true },
  { value: 'skyMovieHD', display_name: 'SkyMovieHD', version: '1.18', type: 'global', disabled: true },
  { value: 'Joya9tv', display_name: 'Joya9tv', version: '1.20', type: 'india', disabled: true },
  { value: 'uniquestream', display_name: 'AnimeStream', version: '1.2', type: 'english', disabled: true },
  { value: 'torrentio', display_name: 'Torrentio', version: '1.21', type: 'global', disabled: false },
  { value: 'cinefreak', display_name: 'CineFreak', version: '1.99', type: 'global', disabled: true },
  { value: 'anikoto', display_name: 'Anikoto', version: '2.1', type: 'anime', disabled: false },
  { value: 'kickAssAnime', display_name: 'KickAssAnime', version: '1.6', type: 'anime', disabled: false },
  { value: 'animesub', display_name: 'AnimeSub+', version: '1.7', type: 'anime', disabled: false },
  { value: 'everything', display_name: 'Everything', version: '1.5', type: 'global', disabled: false },
  { value: 'castle', display_name: 'Castle TV', version: '1.2', type: 'global', disabled: false },
  { value: 'animesalt', display_name: 'AnimeSalt', version: '1.2', type: 'anime', disabled: false },
  { value: 'animeworld', display_name: 'AnimeWorld', version: '1.0', type: 'anime', disabled: false },
  { value: 'movielinkdb', display_name: 'MovieLinkBD', version: '1.01', type: 'india', disabled: false },
  { value: 'mxplayer', display_name: 'MX Player', version: '1.1', type: 'india', disabled: false },
  { value: 'youtube', display_name: 'YouTube', version: '1.4', type: 'global', disabled: false },
  { value: 'kartoons', display_name: 'Kartoons', version: '1.10', type: 'anime', disabled: true },
  { value: '1flex', display_name: '1Flex', version: '1.0.6', type: 'global', disabled: false },
  { value: 'internetArchive', display_name: 'Internet Archive', version: '1.1', type: 'global', disabled: false },
];

export class ExtensionManager {
  constructor() {
    this.activeSource = DEFAULT_SOURCE;
    this.sources = [DEFAULT_SOURCE];
    this.installedProviders = [];
    this.disabledProviders = new Set();
    this.userOverrides = new Map(); // providerValue -> boolean (true = user enabled, false = user disabled)
    this.cachedModules = new Map(); // providerValue -> { posts, meta, stream, catalog, episodes, settings }
    this.isInitialized = false;
    this.isSyncing = false;
    this.cachedUrlsData = null;
    this.cachedDomainsData = null;
    this._providerListeners = [];
    // Fast in-memory caches for instant next-episode switching & deduplication (Vega Parity)
    this.metaCache = new Map(); // `${providerValue}:${postLink}` -> { data, timestamp }
    this.episodesCache = new Map(); // `${providerValue}:${episodesLink}` -> { data, timestamp }
    this.streamCache = new Map(); // `${providerValue}:${postLink}:${season}:${episode}` -> { streams, timestamp }
    this.inFlightPrefetches = new Map(); // deduplicate active background prefetches
    // Deduplicate concurrent module downloads for the same provider. Phase-1
    // search, the deferred warmup prefetch and stream resolution all call
    // getProviderModules() independently; without this each one re-downloaded
    // the same 4-6 provider files over the network.
    this.inFlightModules = new Map(); // providerValue -> Promise<bundle|null>
    // Cache of the post-patch stream source so the (many) string replaces in
    // _patchProviderStreamModule run once per module version, not per invoke.
    this.patchedStreamSources = new Map(); // providerValue -> { raw, patched }
    this.deadProviderCache = new Map(); // lowercase providerValue -> failure timestamp
    this.inFlightDomainRegistries = null;
    this.inFlightDomainRegistryRefresh = null;
  }

  clearDeadProviders() {
    this.deadProviderCache.clear();
  }

  clearRuntimeCaches() {
    this.metaCache.clear();
    this.episodesCache.clear();
    this.streamCache.clear();
    this.inFlightPrefetches.clear();
    this.patchedStreamSources.clear();
    this.deadProviderCache.clear();
    // Keep this.inFlightModules intact so concurrent callers coalesce onto
    // active module downloads instead of starting duplicate network requests.
  }

  _normalizeProviderValue(providerValue) {
    const raw = String(providerValue || '').trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    const matched = (this.installedProviders || []).find(
      p => p && typeof p.value === 'string' && p.value.toLowerCase() === lower
    );
    return matched ? matched.value : raw;
  }

  /**
   * Retrieves cached streams if available and within TTL (10 minutes)
   */
  getCachedStreams(providerValue, postLink, season, episode) {
    if (!providerValue) return null;
    const cleanLink = (postLink || '').trim();
    const key = `${String(providerValue).toLowerCase()}:${cleanLink}:${season || ''}:${episode || ''}`;
    const cached = this.streamCache.get(key);
    if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000 && Array.isArray(cached.streams) && cached.streams.length > 0) {
      return cached.streams;
    }
    return null;
  }

  /**
   * Caches resolved streams with bounded cache capacity
   */
  setCachedStreams(providerValue, postLink, season, episode, streams) {
    if (!providerValue || !Array.isArray(streams) || streams.length === 0) return;
    const cleanLink = (postLink || '').trim();
    const key = `${String(providerValue).toLowerCase()}:${cleanLink}:${season || ''}:${episode || ''}`;
    this.streamCache.set(key, { streams, timestamp: Date.now() });
    if (this.streamCache.size > 120) {
      const oldestKey = this.streamCache.keys().next().value;
      if (oldestKey) this.streamCache.delete(oldestKey);
    }
  }

  /**
   * Silently prefetches streams for a target episode in the background (Vega Parity)
   */
  async prefetchEpisodeStreams({ providerValue, postLink, meta, streamType = 'series', season, episode }) {
    if (!providerValue || !season || !episode) return [];
    const cleanLink = (postLink || '').trim();
    const key = `${String(providerValue).toLowerCase()}:${cleanLink}:${season}:${episode}`;

    const cached = this.getCachedStreams(providerValue, cleanLink, season, episode);
    if (cached) return cached;

    if (this.inFlightPrefetches.has(key)) {
      return this.inFlightPrefetches.get(key);
    }

    const prefetchPromise = (async () => {
      try {
        console.log(`[ExtensionManager] Background prefetching streams for ${providerValue} S${season}E${episode}...`);
        const streams = await this.getStreamForProvider(
          providerValue,
          cleanLink || null,
          meta,
          streamType,
          season,
          episode
        );
        return streams;
      } catch (err) {
        console.warn(`[ExtensionManager] Background prefetch warning for ${providerValue} S${season}E${episode}:`, err?.message || err);
        return [];
      } finally {
        this.inFlightPrefetches.delete(key);
      }
    })();

    this.inFlightPrefetches.set(key, prefetchPromise);
    return prefetchPromise;
  }

  getSeedUrls() {
    // Seed URLs double as offline fallbacks when the domain registries
    // (urls.json / modflix.json) are still fetching or unreachable, so they
    // are kept aligned with the upstream registry values. Registry entries
    // still take precedence at resolve time via ensureDomainRegistries().
    const seed = {
      vega: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      vegamovies: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      vmovies: { name: 'vegamovies', url: 'https://new2.vegamovies.futbol' },
      drive: { name: 'moviesdrive', url: 'https://new3.moviesdrive.christmas' },
      moviesdrive: { name: 'moviesdrive', url: 'https://new3.moviesdrive.christmas' },
      multi: { name: 'multimovies', url: 'https://multimovies.fyi' },
      multimovies: { name: 'multimovies', url: 'https://multimovies.fyi' },
      '4khdhub': { name: '4khdhub', url: 'https://4khdhub.one' },
      '1cinevood': { name: '1cinevood', url: 'https://1cinevood.net' },
      cinewood: { name: '1cinevood', url: 'https://1cinevood.net' },
      cinevood: { name: '1cinevood', url: 'https://1cinevood.net' },
      w4u: { name: 'world4ufree', url: 'https://world4ufree.center' },
      world4u: { name: 'world4ufree', url: 'https://world4ufree.center' },
      world4ufree: { name: 'world4ufree', url: 'https://world4ufree.center' },
      kat: { name: 'katmovies', url: 'https://katmoviehd.top' },
      katmovies: { name: 'katmovies', url: 'https://katmoviehd.top' },
      katmovieshd: { name: 'katmovies', url: 'https://katmoviehd.top' },
      katmoviefix: { name: 'katmoviefix', url: 'https://katmoviefix.study' },
      mod: { name: 'moviesmod', url: 'https://moviesmod.zone' },
      moviesmod: { name: 'moviesmod', url: 'https://moviesmod.zone' },
      uhd: { name: 'uhdmovies', url: 'https://uhdmovies.autos' },
      uhdmovies: { name: 'uhdmovies', url: 'https://uhdmovies.autos' },
      lux: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      luxmovies: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      rogmovies: { name: 'luxmovies', url: 'https://new2.rogmovies.click' },
      hdhub: { name: 'hdhub4u', url: 'https://new5.hdhub4u.cl' },
      hdhub4u: { name: 'hdhub4u', url: 'https://new5.hdhub4u.cl' },
      protonmovies: { name: 'protonmovies', url: 'https://m.protonmovies.space' },
      cinemaluxe: { name: 'cinemaluxe', url: 'https://cinemalux.cyou' },
      filmyfly: { name: 'filmyfly', url: 'https://filmyfiy.co.in' },
      gokuhd: { name: 'gokuhd', url: 'https://gokuhd.com' },
      mkvdrama: { name: 'mkvdrama', url: 'https://mkvdrama.net' },
      eonmovies: { name: 'eonmovies', url: 'https://new4.eonmovies.click' },
      movies4u: { name: 'movies4u', url: 'https://movies4u.kg' },
      kmmovies: { name: 'kmmovies', url: 'https://kmmovies.online' },
      zeefliz: { name: 'zeefliz', url: 'https://zeefliz.beer' },
      ringz: { name: 'ringz', url: 'https://ringz.top' },
      netflixmirror: { name: 'nfmirror', url: 'https://netmirror.lol' },
      nfmirror: { name: 'nfmirror', url: 'https://netmirror.lol' },
      primemirror: { name: 'primemirror', url: 'https://netmirror.lol' },
      ogomovies: { name: 'ogomovies', url: 'https://ogomovies.lat' },
      a111477: { name: 'a111477', url: 'https://a.111477.xyz' },
      vadapav: { name: 'vadapav', url: 'https://vadapav.mov' },
      moviezwap: { name: 'moviezwap', url: 'https://www.moviezwap.best' },
      showbox: { name: 'showbox', url: 'https://showbox.media' },
      ridomovies: { name: 'ridomovies', url: 'https://ridomovies.tv' },
      flixhq: { name: 'flixhq', url: 'https://flixhq.to' },
      consumet: { name: 'consumet', url: 'https://api.consumet.org' },
      primewire: { name: 'primewire', url: 'https://primewire.pw' },
      hianime: { name: 'hianime', url: 'https://hianime.to' },
      animetsu: { name: 'animetsu', url: 'https://animetsu.cc' },
      tokyoinsider: { name: 'tokyoinsider', url: 'https://www.tokyoinsider.com' },
      kisskh: { name: 'kisskh', url: 'https://kisskh.is' },
      dooflix: { name: 'dooflix', url: 'https://dooflixpanel.com' },
      topmovies: { name: 'topmovies', url: 'https://moviesleech.art' },
      guardahd: { name: 'guardahd', url: 'https://guardahd.stream' },
      skymovieshd: { name: 'skymovieshd', url: 'https://skymovieshd.meme' },
      skymoviehd: { name: 'skymovieshd', url: 'https://skymovieshd.meme' },
      joya9tv: { name: 'joya9tv', url: 'https://joya9tv1.com' },
      cinefreak: { name: 'cinefreak', url: 'https://cinefreak.net' },
      anikoto: { name: 'anikoto', url: 'https://anikototv.to' },
      kickassanime: { name: 'kickassanime', url: 'https://kaa.lt' },
      autoembed: { name: 'autoembed', url: 'https://autoembed.co' },
      movieboxweb: { name: 'movieboxweb', url: 'https://officialmoviebox.com' },
      moviebox: { name: 'moviebox', url: 'https://officialmoviebox.com' },
      extra: { name: 'extra', url: 'https://extramovies.ist' },
      moviesapi: { name: 'moviesapi', url: 'https://vidspark.to' },
      uniquestream: { name: 'uniquestream', url: 'https://uniquestream.net' },
      torrentio: { name: 'torrentio', url: 'https://torrentio.strem.fun' },
    };

    if (this.cachedDomainsData && typeof this.cachedDomainsData === 'object') {
      for (const [k, v] of Object.entries(this.cachedDomainsData)) {
        if (v && k !== '_fetchedAt') {
          const entry = typeof v === 'string' ? { name: k, url: v } : v;
          seed[k] = entry;
          seed[k.toLowerCase()] = entry;
        }
      }
    }

    if (this.cachedUrlsData && typeof this.cachedUrlsData === 'object') {
      for (const [k, v] of Object.entries(this.cachedUrlsData)) {
        if (v && k !== '_fetchedAt') {
          const entry = typeof v === 'string' ? { name: k, url: v } : v;
          seed[k] = entry;
          seed[k.toLowerCase()] = entry;
        }
      }
    }

    for (const [lowerKey, canonicalKey] of Object.entries(PROVIDER_URL_KEY_ALIASES)) {
      if (!seed[canonicalKey]) {
        const entry = seed[lowerKey] || seed[canonicalKey.toLowerCase()];
        if (entry) seed[canonicalKey] = entry;
      }
    }

    return seed;
  }

  async ensureDomainRegistries() {
    // Registry TTL: stale domain registries are the #1 cause of providers
    // pointing at dead mirrors (these sites rotate TLDs constantly). Re-fetch
    // at most once per 6 hours while a fresh fetch is in flight.
    const REGISTRY_TTL_MS = 6 * 60 * 60 * 1000;
    const URLS_KEY = '@adm_provider_urls_json_v2';
    const DOMAINS_KEY = '@adm_provider_domains_v2';
    const URLS_TS_KEY = '@adm_provider_urls_json_ts_v2';
    const DOMAINS_TS_KEY = '@adm_provider_domains_ts_v2';

    const isFresh = (ts) => typeof ts === 'number' && (Date.now() - ts) < REGISTRY_TTL_MS;

    if (
      this.cachedUrlsData && isFresh(this.cachedUrlsData?._fetchedAt) &&
      this.cachedDomainsData && isFresh(this.cachedDomainsData?._fetchedAt)
    ) {
      return { urlsJson: this.cachedUrlsData, domains: this.cachedDomainsData };
    }

    if (this.inFlightDomainRegistries) {
      return this.inFlightDomainRegistries;
    }

    const loadRegistries = (async () => {
      try {
        const [uStr, dStr, uTs, dTs] = await Promise.all([
          AsyncStorage.getItem(URLS_KEY),
          AsyncStorage.getItem(DOMAINS_KEY),
          AsyncStorage.getItem(URLS_TS_KEY),
          AsyncStorage.getItem(DOMAINS_TS_KEY),
        ]);
        if (uStr) this.cachedUrlsData = { ...JSON.parse(uStr), ...(isFresh(Number(uTs)) ? { _fetchedAt: Number(uTs) } : {}) };
        if (dStr) this.cachedDomainsData = { ...JSON.parse(dStr), ...(isFresh(Number(dTs)) ? { _fetchedAt: Number(dTs) } : {}) };
      } catch (_) {}

      const fetchTasks = [];
      const urlsExpired = !isFresh(this.cachedUrlsData?._fetchedAt);
      if (!this.cachedUrlsData || urlsExpired) {
        fetchTasks.push(() =>
          axios.get('https://raw.githubusercontent.com/vega-org/vega-providers/main/urls.json', { timeout: 8000 })
            .then(res => {
              if (res.data && typeof res.data === 'object') {
                this.cachedUrlsData = { ...res.data, _fetchedAt: Date.now() };
                AsyncStorage.setItem(URLS_KEY, JSON.stringify(res.data)).catch(() => {});
                AsyncStorage.setItem(URLS_TS_KEY, String(Date.now())).catch(() => {});
              }
            })
            .catch(e => console.warn('[ExtensionManager] urls.json fetch failed:', e?.message || e))
        );
      }
      const domainsExpired = !isFresh(this.cachedDomainsData?._fetchedAt);
      if (!this.cachedDomainsData || domainsExpired) {
        fetchTasks.push(() =>
          axios.get('https://raw.githubusercontent.com/Moat6/providers/main/modflix.json', { timeout: 8000 })
            .then(res => {
              if (res.data && typeof res.data === 'object') {
                this.cachedDomainsData = { ...res.data, _fetchedAt: Date.now() };
                AsyncStorage.setItem(DOMAINS_KEY, JSON.stringify(res.data)).catch(() => {});
                AsyncStorage.setItem(DOMAINS_TS_KEY, String(Date.now())).catch(() => {});
              }
            })
            .catch(e => console.warn('[ExtensionManager] modflix domains fetch failed:', e?.message || e))
        );
      }

      if (fetchTasks.length > 0) {
        const hasStaleFallback = Boolean(this.cachedUrlsData || this.cachedDomainsData);
        if (hasStaleFallback) {
          // Stale-while-revalidate: serve cached registries immediately and refresh in background.
          if (!this.inFlightDomainRegistryRefresh) {
            const bgRefresh = Promise.allSettled(fetchTasks.map(run => run())).finally(() => {
              if (this.inFlightDomainRegistryRefresh === bgRefresh) {
                this.inFlightDomainRegistryRefresh = null;
              }
            });
            this.inFlightDomainRegistryRefresh = bgRefresh;
          }
        } else {
          await Promise.allSettled(fetchTasks.map(run => run()));
        }
      }
      return { urlsJson: this.cachedUrlsData, domains: this.cachedDomainsData };
    })().finally(() => {
      if (this.inFlightDomainRegistries === loadRegistries) {
        this.inFlightDomainRegistries = null;
      }
    });

    this.inFlightDomainRegistries = loadRegistries;
    return loadRegistries;
  }

  async resolveBaseUrl(providerValue) {
    const { urlsJson, domains } = await this.ensureDomainRegistries();
    const seedUrls = this.getSeedUrls();
    return resolveProviderBaseUrl(providerValue, urlsJson, domains, seedUrls);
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
   * Remembers the provider the user last played from, so Phase-1 search lists
   * it first (and its streams start resolving first) next time.
   */
  async setPreferredProvider(providerValue) {
    const v = providerValue ? String(providerValue) : '';
    if (!v || v.startsWith('addon') || v === this.preferredProvider) return;
    this.preferredProvider = v;
    try { await AsyncStorage.setItem('@adm_preferred_provider_v1', v); } catch (_) {}
  }

  async initialize() {
    if (this.isInitialized) return;
    try {
      try {
        const storedPreferred = await AsyncStorage.getItem('@adm_preferred_provider_v1');
        if (storedPreferred) this.preferredProvider = storedPreferred;
      } catch (_) {}
      const [storedSource, storedSources, storedProviders, storedDisabled, storedOverrides] = await Promise.all([
        AsyncStorage.getItem(ACTIVE_SOURCE_KEY),
        AsyncStorage.getItem(PROVIDER_SOURCES_KEY),
        AsyncStorage.getItem(PROVIDERS_KEY),
        AsyncStorage.getItem(DISABLED_PROVIDERS_KEY),
        AsyncStorage.getItem(USER_PROVIDER_OVERRIDES_KEY),
      ]);

      if (storedSources) {
        try {
          const parsedSources = JSON.parse(storedSources);
          if (Array.isArray(parsedSources)) {
            const cleaned = parsedSources
              .filter(s => s && typeof s.author === 'string' && s.author.trim() && typeof s.url === 'string' && s.url.trim())
              .map(s => ({ ...s, author: s.author.trim(), url: String(s.url).trim().replace(/\/+$/, '') }));
            const hasDefault = cleaned.some(s => s.author === DEFAULT_SOURCE.author && s.url === DEFAULT_SOURCE.url);
            this.sources = hasDefault ? cleaned : [{ ...DEFAULT_SOURCE }, ...cleaned];
          }
        } catch (_) {
          this.sources = [{ ...DEFAULT_SOURCE }];
          await AsyncStorage.removeItem(PROVIDER_SOURCES_KEY).catch(() => {});
        }
      }

      if (storedSource) {
        try {
          const parsedActive = JSON.parse(storedSource);
          if (parsedActive && typeof parsedActive.author === 'string' && parsedActive.author.trim() && typeof parsedActive.url === 'string' && parsedActive.url.trim()) {
            this.activeSource = {
              ...parsedActive,
              author: parsedActive.author.trim(),
              url: String(parsedActive.url).trim().replace(/\/+$/, ''),
            };
          } else {
            this.activeSource = { ...DEFAULT_SOURCE };
            await AsyncStorage.removeItem(ACTIVE_SOURCE_KEY).catch(() => {});
          }
        } catch (_) {
          // Corrupt/legacy value: fall back cleanly to DEFAULT_SOURCE instead of null.
          this.activeSource = { ...DEFAULT_SOURCE };
          await AsyncStorage.removeItem(ACTIVE_SOURCE_KEY).catch(() => {});
        }
      } else {
        this.activeSource = { ...DEFAULT_SOURCE };
      }
      if (storedDisabled) {
        try {
          const parsedDisabled = JSON.parse(storedDisabled);
          this.disabledProviders = new Set(Array.isArray(parsedDisabled) ? parsedDisabled : []);
        } catch (_) {
          const defaultDisabled = DEFAULT_MANIFEST.filter(p => p.disabled).map(p => p.value);
          this.disabledProviders = new Set(defaultDisabled);
          await AsyncStorage.removeItem(DISABLED_PROVIDERS_KEY).catch(() => {});
        }
      } else {
        const defaultDisabled = DEFAULT_MANIFEST.filter(p => p.disabled).map(p => p.value);
        this.disabledProviders = new Set(defaultDisabled);
      }

      if (storedOverrides) {
        try {
          const parsedOverrides = JSON.parse(storedOverrides);
          if (parsedOverrides && typeof parsedOverrides === 'object') {
            this.userOverrides = new Map(
              Object.entries(parsedOverrides).map(([k, v]) => [k, Boolean(v)])
            );
          }
        } catch (_) {}
      } else if (storedDisabled) {
        // Migrate legacy disabledProviders state: preserve choices that differ from DEFAULT_MANIFEST defaults.
        const defaultMap = new Map(DEFAULT_MANIFEST.map(p => [p.value, Boolean(p.disabled)]));
        for (const [val, defDisabled] of defaultMap.entries()) {
          const isDisabledNow = this.disabledProviders.has(val);
          if (isDisabledNow !== defDisabled) {
            this.userOverrides.set(val, !isDisabledNow);
          }
        }
      }

      if (storedProviders) {
        let parsed = [];
        try {
          const rawParsed = JSON.parse(storedProviders);
          parsed = Array.isArray(rawParsed) ? rawParsed : [];
        } catch (_) {
          // Corrupt provider list: fall back to defaults and drop the bad value
          // so a single bad write can't brick provider loading forever.
          parsed = [];
          await AsyncStorage.removeItem(PROVIDERS_KEY).catch(() => {});
        }
        const existingKeys = new Set(parsed.map(p => (p?.value || '').toLowerCase()));
        const missing = DEFAULT_MANIFEST.filter(p => !existingKeys.has((p?.value || '').toLowerCase()))
          .map(p => ({ ...p, installed: true, source: this.activeSource }));
        const combined = [...parsed, ...missing];
        this.installedProviders = combined.length > 0
          ? combined
          : DEFAULT_MANIFEST.map(p => ({ ...p, installed: true, source: this.activeSource }));
      } else {
        this.installedProviders = DEFAULT_MANIFEST.map(p => ({
          ...p,
          installed: true,
          source: this.activeSource,
        }));
        await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
      }

      this.isInitialized = true;
      this._notifyProvidersUpdated();
      // Defer network warm-up so app launch and the user's first search aren't
      // competing with ~100 background module downloads on a cold start.
      if (!this._warmupTimer) {
        // Defer background warmup only in runtime environments; skip auto-timer in test runners
        if (process.env.NODE_ENV !== 'test' && typeof jest === 'undefined') {
          this._warmupTimer = setTimeout(() => {
            this._warmupTimer = null;
            void this.ensureDomainRegistries();
            // Pre-warm provider module code in the background. Without this, the
            // first Phase-1 query for each provider pays a 4-file download inside
            // its posts-timeout window — cold starts would drop slow providers.
            void this.prefetchProviderModules();
          }, 6000);
        }
      }
    } catch (e) {
      console.warn('[ExtensionManager] Initialization error:', e?.message || e);
      this.installedProviders = DEFAULT_MANIFEST.map(p => ({ ...p, installed: true, source: DEFAULT_SOURCE }));
      this.isInitialized = true;
    }
  }

  /**
   * Background warm-up: download module code for the most likely providers so
   * getSearchPosts/getStream never block on module downloads. Failures are
   * non-fatal — on-demand download still exists.
   */
  cancelWarmup() {
    if (this._warmupTimer) {
      clearTimeout(this._warmupTimer);
      this._warmupTimer = null;
    }
  }

  async prefetchProviderModules() {
    if (this._prefetchStarted) return;
    this._prefetchStarted = true;
    try {
      const candidates = this.installedProviders
        .filter(p => (
          p &&
          p.value &&
          p.installed !== false &&
          !this.isProviderDisabled(p.value) &&
          p.value.toLowerCase() !== 'torrentio' &&
          !this.cachedModules.has(p.value)
        ))
        .slice(0, 16);
      const PREFETCH_CONCURRENCY = 4;
      const executing = new Set();
      for (const provider of candidates) {
        const p = this.getProviderModules(provider.value)
          .catch(() => null)
          .finally(() => executing.delete(p));
        executing.add(p);
        if (executing.size >= PREFETCH_CONCURRENCY) await Promise.race(executing);
      }
      await Promise.allSettled(Array.from(executing));
      console.log('[ExtensionManager] Provider module prefetch complete');
    } catch (_) {}
  }

  _persistDisabledAndOverrides() {
    const overridesObj = Object.fromEntries(this.userOverrides.entries());
    return Promise.all([
      AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify(Array.from(this.disabledProviders))).catch(() => {}),
      AsyncStorage.setItem(USER_PROVIDER_OVERRIDES_KEY, JSON.stringify(overridesObj)).catch(() => {}),
    ]);
  }

  async toggleProvider(providerValue, isEnabled) {
    const key = this._normalizeProviderValue(providerValue);
    const nextEnabled = isEnabled === undefined
      ? this.disabledProviders.has(key)
      : Boolean(isEnabled);
    if (nextEnabled) {
      this.disabledProviders.delete(key);
    } else {
      this.disabledProviders.add(key);
    }
    this.userOverrides.set(key, nextEnabled);
    this._notifyProvidersUpdated();
    await this._persistDisabledAndOverrides();
  }

  isProviderDisabled(providerValue) {
    const key = this._normalizeProviderValue(providerValue);
    return this.disabledProviders.has(key);
  }

  async enableAllProviders() {
    this.disabledProviders.clear();
    this.installedProviders.forEach(p => {
      if (p?.value) this.userOverrides.set(p.value, true);
    });
    this._notifyProvidersUpdated();
    await this._persistDisabledAndOverrides();
  }

  async disableAllProviders() {
    this.installedProviders.forEach(p => {
      if (p?.value) {
        this.disabledProviders.add(p.value);
        this.userOverrides.set(p.value, false);
      }
    });
    this._notifyProvidersUpdated();
    await this._persistDisabledAndOverrides();
  }

  parseTitleDetails(title, targetQuality = null) {
    return parsePostTitleDetails(title, targetQuality);
  }

  async setActiveSource(source) {
    if (!source || typeof source.author !== 'string' || !source.author.trim()) {
      throw new Error('Provider source author is required');
    }
    const cleanUrl = String(source.url || '').trim().replace(/\/+$/, '');
    validateProviderUrl(cleanUrl);
    const normalizedSource = { ...source, author: source.author.trim(), url: cleanUrl };
    this.activeSource = normalizedSource;
    await AsyncStorage.setItem(ACTIVE_SOURCE_KEY, JSON.stringify(normalizedSource));
    await this.fetchManifest(true);
  }

  async addSource(author, url) {
    if (!author || typeof author !== 'string' || !author.trim()) {
      throw new Error('Provider source author is required');
    }
    const cleanAuthor = author.trim();
    const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
    validateProviderUrl(cleanUrl);
    if (this.sources.some(s => s.author === cleanAuthor || String(s.url || '').trim().replace(/\/+$/, '') === cleanUrl)) {
      throw new Error('Source already exists');
    }
    const newSource = { author: cleanAuthor, url: cleanUrl };
    this.sources.push(newSource);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
  }

  async removeSource(author) {
    if (author === 'vega-org') throw new Error('Cannot delete default source');
    this.sources = this.sources.filter(s => s.author !== author);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
    if (this.activeSource?.author === author) {
      await this.setActiveSource(DEFAULT_SOURCE);
    }
  }

  async installProvider(provider) {
    if (!provider || !provider.value) return;
    const existingIndex = this.installedProviders.findIndex(p => p.value === provider.value);
    if (existingIndex >= 0) {
      this.installedProviders[existingIndex] = { ...this.installedProviders[existingIndex], ...provider, installed: true };
    } else {
      this.installedProviders.push({ ...provider, installed: true });
    }
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    this._notifyProvidersUpdated();

    // Pre-download modules
    try {
      const src = provider.source?.url || this.activeSource?.url || DEFAULT_SOURCE.url;
      const author = provider.source?.author || this.activeSource?.author || DEFAULT_SOURCE.author;
      await this.downloadProviderModules(src, author, provider.value, provider.version);
    } catch (_) {}
  }

  async uninstallProvider(providerValue) {
    const key = this._normalizeProviderValue(providerValue);
    this.installedProviders = this.installedProviders.map(p =>
      (p.value || '').toLowerCase() === key.toLowerCase() ? { ...p, installed: false } : p
    );
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    this.cachedModules.delete(key);
    await AsyncStorage.removeItem(`${PROVIDER_MODULES_PREFIX}${key}`).catch(() => {});
    this._notifyProvidersUpdated();
  }

  /**
   * Vega reference (UpdateProviders service): download the updated module
   * code FIRST and only then advance the installed record, so a failed
   * update keeps the previous code + version serving instead of leaving the
   * provider pointing at code that no longer matches its manifest version.
   * Throws on failure; resolves true when the record was updated.
   */
  async updateProvider(provider) {
    if (!provider || !provider.value) return false;
    const src = provider.source?.url || this.activeSource?.url || DEFAULT_SOURCE.url;
    const author = provider.source?.author || this.activeSource?.author || DEFAULT_SOURCE.author;
    await this.downloadProviderModules(src, author, provider.value, provider.version);

    const existingIndex = this.installedProviders.findIndex(p => p.value === provider.value);
    if (existingIndex >= 0) {
      this.installedProviders[existingIndex] = {
        ...this.installedProviders[existingIndex],
        ...provider,
        latestVersion: provider.version,
        installed: true,
      };
    } else {
      this.installedProviders.push({ ...provider, latestVersion: provider.version, installed: true });
    }
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    this._notifyProvidersUpdated();
    return true;
  }

  async syncManifestProviders(force = false) {
    return this.fetchManifest(force);
  }

  async fetchManifest(_force = false) {
    await this.initialize();
    const activeSource = this.activeSource?.url ? this.activeSource : DEFAULT_SOURCE;
    try {
      const baseUrl = String(activeSource.url || DEFAULT_SOURCE.url).trim().replace(/\/+$/, '');
      const manifestUrl = `${baseUrl}/manifest.json?t=${Date.now()}`;
      const response = await axios.get(manifestUrl, { timeout: 10000 });
      if (Array.isArray(response.data)) {
        const manifestProviders = response.data.map(item => ({
          value: item.value,
          display_name: item.display_name,
          disabled: item.disabled || false,
          source: activeSource,
          version: item.version,
          icon: item.icon || '',
          type: item.type || 'global',
          installed: true,
          integrity: item.integrity || item.moduleIntegrity || null,
        }));
        const installedByValue = new Map(
          (this.installedProviders || [])
            .map(provider => [String(provider?.value || '').toLowerCase(), provider])
        );
        const providers = manifestProviders.map(provider => {
          const key = String(provider.value || '').toLowerCase();
          const existing = installedByValue.get(key);
          // Preserve existing installed version until updateProvider() downloads the new modules,
          // so failed auto-updates remain detectable and retryable on subsequent checks.
          const preservedVersion = existing?.version && existing.version !== provider.version
            ? existing.version
            : provider.version;
          return {
            ...(existing || {}),
            ...provider,
            version: preservedVersion,
            latestVersion: provider.version,
            installed: existing ? existing.installed !== false : true,
          };
        });
        this.installedProviders = providers.length > 0
          ? providers
          : DEFAULT_MANIFEST.map(p => ({ ...p, installed: true, source: activeSource }));
        await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
        // Sync disabled state from upstream while preserving explicit user toggles.
        for (const p of manifestProviders) {
          if (this.userOverrides.has(p.value)) {
            if (this.userOverrides.get(p.value)) {
              this.disabledProviders.delete(p.value);
            } else {
              this.disabledProviders.add(p.value);
            }
          } else if (p.disabled) {
            this.disabledProviders.add(p.value);
          } else {
            this.disabledProviders.delete(p.value);
          }
        }
        await this._persistDisabledAndOverrides();
        // Vega reference: the repo manifest carries per-provider versions.
        // Evict cached module bundles that no longer match so provider code
        // stays fresh (providers rotate their site handling constantly).
        await this.evictStaleModuleCaches();
        this._notifyProvidersUpdated();
        return manifestProviders;
      }
    } catch (e) {
      console.warn('[ExtensionManager] fetchManifest failed:', e?.message || e);
    }
    return this.installedProviders;
  }

  /**
   * Runtime patch layer for upstream provider scrapers with known extraction bugs.
   * Ensures reliable stream extraction on live domains (e.g. photolinx/mediafire mirrors).
   */
  _patchProviderStreamModule(providerValue, streamCode) {
    if (!streamCode || typeof streamCode !== 'string') return streamCode;
    const pVal = String(providerValue || '').toLowerCase();
    if (pVal === 'world4u' || pVal === 'world4ufree' || pVal === 'w4u') {
      // The patch layer is ~9 full-source string scans+replaces. getProviderModules
      // used to call it on every single invoke (every stream resolution / episode
      // switch), which is pure waste once the bundle is already patched. Memoize
      // on the exact source string so it runs once per downloaded module version.
      const memo = this.patchedStreamSources.get(pVal);
      if (memo && memo.raw === streamCode) {
        return memo.patched;
      }
      let patched = streamCode;

      // 1. Prefer photolinx over Cloudflare-blocked mediafire in fastilinks (both minified and non-minified variants)
      if (patched.includes('a:contains("mediafire")')) {
        patched = patched.replace(
          'fastilinksLink=$$$(\'a:contains("mediafire")\').attr("href")||$$$(\'a:contains("photolinx")\').attr("href")',
          () => 'fastilinksLink=$$$(\'a:contains("photolinx")\').attr("href")||$$$(\'a:contains("mediafire")\').attr("href")'
        );
        patched = patched.replace(
          '$$$(\'a:contains("mediafire")\').attr("href")||$$$(\'a:contains("photolinx")\').attr("href")',
          () => '$$$(\'a:contains("photolinx")\').attr("href")||$$$(\'a:contains("mediafire")\').attr("href")'
        );
      }

      // 2. Fix hardcoded dummy URL in upstream world4u stream.js ("https://photolinx.space/download/SzbPKzt6YMO" -> url)
      if (patched.includes('https://photolinx.space/download/SzbPKzt6YMO')) {
        patched = patched.replace(
          'fetch("https://photolinx.space/download/SzbPKzt6YMO"',
          () => 'fetch(url'
        );
        patched = patched.replace(
          '"https://photolinx.space/download/SzbPKzt6YMO"',
          'url'
        );
      }

      // 3. Remove hardcoded/corrupted dummy cookie on initial photolinx GET request (avoids TDZ ReferenceError and lets server issue fresh session)
      patched = patched.replace(
        ',cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf"},body:null,method:"GET"',
        () => '},body:null,method:"GET"'
      );
      patched = patched.replace(
        ',cookie:(photolinxRes&&photolinxRes.headers&&photolinxRes.headers.get("set-cookie"))||""},body:null,method:"GET"',
        () => '},body:null,method:"GET"'
      );
      patched = patched.replace(
        'cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf"},body:null,method:"GET"',
        () => '},body:null,method:"GET"'
      );

      // 4. Forward dynamic session cookie to photolinx /action request (with x-set-cookie / set-cookie fallback from photolinxRes)
      patched = patched.replace(
        'cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf",Referer:url',
        () => 'cookie:((photolinxRes&&photolinxRes.headers&&(photolinxRes.headers.get("x-set-cookie")||photolinxRes.headers.get("set-cookie")))||""),Referer:url'
      );
      patched = patched.replace(
        'cookie:"PHPSESSID=f2211def7938d7228daaa37ffeabcfe0; ext_name=ojplmecpdpgccookcobabopnaifgidhf"',
        () => 'cookie:((photolinxRes&&photolinxRes.headers&&(photolinxRes.headers.get("x-set-cookie")||photolinxRes.headers.get("set-cookie")))||"")'
      );

      this.patchedStreamSources.set(pVal, { raw: streamCode, patched });
      return patched;
    }
    return streamCode;
  }

  async downloadProviderModules(sourceUrl, sourceAuthor, rawProviderValue, version = '1.0.0') {
    const providerValue = this._normalizeProviderValue(rawProviderValue);
    const validatedSourceUrl = validateProviderUrl(String(sourceUrl || '').replace(/\/+$/, ''));
    const requiredFiles = ['posts', 'meta', 'stream', 'catalog'];
    const optionalFiles = ['episodes', 'settings'];
    const allFiles = [...requiredFiles, ...optionalFiles];

    const modules = {};
    const providerRecord = this.installedProviders.find(
      provider => provider?.value && provider.value.toLowerCase() === providerValue.toLowerCase(),
    );
    const customRelPath = typeof providerRecord?.path === 'string'
      ? providerRecord.path.trim().replace(/^\/+|\/+$/g, '')
      : '';
    const isSafeRelPath = Boolean(customRelPath) &&
      !customRelPath.includes('://') &&
      !customRelPath.includes('\\') &&
      customRelPath.split('/').every((seg) => seg && seg !== '.' && seg !== '..' && !/%2e/i.test(seg));
    const baseRepoUrl = validatedSourceUrl.toString().replace(/\/+$/, '');
    const filesBaseUrl = isSafeRelPath
      ? `${baseRepoUrl}/${customRelPath}`
      : `${baseRepoUrl}/dist/${encodeURIComponent(providerValue)}`;

    const downloadPromises = allFiles.map(async fileName => {
      try {
        const url = `${filesBaseUrl}/${fileName}.js?t=${Date.now()}`;
        const response = await axios.get(url, {
          timeout: 15000,
          responseType: 'text',
          maxContentLength: 2 * 1024 * 1024,
          maxBodyLength: 2 * 1024 * 1024,
        });
        const expectedIntegrity = providerRecord?.integrity?.[fileName]
          || providerRecord?.integrity?.[`${fileName}.js`]
          || (typeof providerRecord?.integrity === 'string' ? providerRecord.integrity : null);
        if (expectedIntegrity) {
          const payload = typeof response.data === 'string' ? response.data : '';
          const digest = await Crypto.digestStringAsync(
            Crypto.CryptoDigestAlgorithm.SHA256,
            payload,
          );
          const normalizedExpected = String(expectedIntegrity)
            .replace(/^sha256[-:]/i, '')
            .trim()
            .toLowerCase();
          if (digest.toLowerCase() !== normalizedExpected) {
            throw new Error(`Integrity verification failed for provider module: ${fileName}`);
          }
        }
        if (typeof response.data === 'string' && response.data.length > 0) {
          modules[fileName] = response.data;
        }
      } catch (error) {
        if (requiredFiles.includes(fileName) || String(error?.message || '').startsWith('Integrity verification failed')) {
          throw error;
        }
      }
    });

    await Promise.all(downloadPromises);

    if (!modules.posts || !modules.stream) {
      throw new Error(`Missing required modules for provider: ${providerValue}`);
    }

    if (modules.stream) {
      modules.stream = this._patchProviderStreamModule(providerValue, modules.stream);
    }

    // Vega reference: store the manifest version + timestamp alongside the
    // module code so the cache can detect stale provider code and refresh
    // itself when the upstream repo bumps a provider's version.
    const moduleBundle = {
      ...modules,
      version,
      sourceAuthor: sourceAuthor || this.activeSource?.author || DEFAULT_SOURCE.author,
      cachedAt: Date.now(),
    };
    this.cachedModules.set(providerValue, moduleBundle);
    await AsyncStorage.setItem(`${PROVIDER_MODULES_PREFIX}${providerValue}`, JSON.stringify(moduleBundle));
    return moduleBundle;
  }

  /**
   * A cached module bundle is fresh when the caller has no version
   * expectation, or when its version matches the repo manifest version.
   * Legacy bundles stored before versioning have no `version` field and are
   * treated as stale so the cache self-heals with fresh provider code.
   */
  isModuleBundleFresh(moduleBundle, expectedVersion) {
    if (!expectedVersion) return true;
    return Boolean(moduleBundle?.version) && moduleBundle.version === expectedVersion;
  }

  /**
   * Drop IN-MEMORY module bundles whose version no longer matches the repo
   * manifest (called after a manifest refresh). AsyncStorage copies are
   * intentionally preserved — they keep serving as fallback while the fresh
   * bundle re-downloads (see _refreshProviderModulesInBackground).
   */
  async evictStaleModuleCaches() {
    try {
      const versionByValue = new Map(
        (this.installedProviders || [])
          .filter(p => p?.value)
          .map(p => [p.value, p.latestVersion || p.version]),
      );

      for (const [providerValue, bundle] of [...this.cachedModules.entries()]) {
        const expected = versionByValue.get(providerValue);
        if (expected && !this.isModuleBundleFresh(bundle, expected)) {
          this.cachedModules.delete(providerValue);
          console.log(`[ExtensionManager] Refreshing provider modules for ${providerValue} (repo version changed)`);
        }
      }
    } catch (_) { /* maintenance is best-effort */ }
  }

  /**
   * Vega parity: when a version mismatch is detected, the previously working
   * module bundle keeps serving while the updated code re-downloads in the
   * background. Deleting the only working copy up front turned every
   * upstream dist gap (e.g. moviesApi posts.js 404) into a permanently dead
   * provider; with this flow a failed re-download just leaves the stale code
   * in place.
   */
  _refreshProviderModulesInBackground(providerValue, expectedVersion) {
    if (!expectedVersion) return null;
    this._refreshingModules = this._refreshingModules || new Set();
    if (this._refreshingModules.has(providerValue)) return null;
    this._refreshingModules.add(providerValue);
    const src = this.activeSource?.url || DEFAULT_SOURCE.url;
    const author = this.activeSource?.author || DEFAULT_SOURCE.author;
    return this.downloadProviderModules(src, author, providerValue, expectedVersion)
      .catch((err) => {
        console.warn(`[ExtensionManager] Background module refresh failed for ${providerValue}, keeping previous code:`, err?.message || err);
      })
      .finally(() => this._refreshingModules.delete(providerValue));
  }

  async getProviderModules(rawProviderValue) {
    const providerValue = this._normalizeProviderValue(rawProviderValue);
    // Concurrent callers (Phase-1 discovery, deferred warmup prefetch, stream
    // resolution) must share one load instead of each re-reading AsyncStorage
    // and, on a cold cache, each downloading the same bundle.
    const inFlight = this.inFlightModules.get(providerValue);
    if (inFlight) {
      return inFlight;
    }
    const load = this._loadProviderModules(providerValue).finally(() => {
      // Only clear if this exact promise is still the registered one.
      if (this.inFlightModules.get(providerValue) === load) {
        this.inFlightModules.delete(providerValue);
      }
    });
    this.inFlightModules.set(providerValue, load);
    return load;
  }

  async _loadProviderModules(rawProviderValue) {
    const providerValue = this._normalizeProviderValue(rawProviderValue);
    const expectedVersion = this.installedProviders?.find(
      p => p?.value && p.value.toLowerCase() === providerValue.toLowerCase()
    )?.version || null;

    const memoryCached = this.cachedModules.get(providerValue);
    if (memoryCached?.posts && memoryCached?.stream) {
      memoryCached.stream = this._patchProviderStreamModule(providerValue, memoryCached.stream);
      if (this.isModuleBundleFresh(memoryCached, expectedVersion)) {
        return memoryCached;
      }
      this._refreshProviderModulesInBackground(providerValue, expectedVersion);
      return memoryCached;
    }

    let storedBundle = null;
    try {
      const stored = await AsyncStorage.getItem(`${PROVIDER_MODULES_PREFIX}${providerValue}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.posts && parsed?.stream) {
          storedBundle = parsed;
          storedBundle.stream = this._patchProviderStreamModule(providerValue, storedBundle.stream);
        }
      }
    } catch (_) {}

    if (storedBundle) {
      // Keep the AsyncStorage copy: on a version mismatch it now acts as the
      // fallback while the fresh bundle downloads in the background.
      this.cachedModules.set(providerValue, storedBundle);
      if (this.isModuleBundleFresh(storedBundle, expectedVersion)) {
        return storedBundle;
      }
      this._refreshProviderModulesInBackground(providerValue, expectedVersion);
      return storedBundle;
    }

    // Download on-demand from active source
    try {
      const src = this.activeSource?.url || DEFAULT_SOURCE.url;
      const author = this.activeSource?.author || DEFAULT_SOURCE.author;
      return await this.downloadProviderModules(src, author, providerValue, expectedVersion || '1.0.0');
    } catch (err) {
      console.warn(`[ExtensionManager] Failed to get modules for ${providerValue}:`, err?.message || err);
      return null;
    }
  }

  async _resolveExternalIdsForMeta(meta, streamType = 'movie') {
    const updated = { ...(meta || {}) };
    try {
      if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
      const tmdbKey = getTmdbApiKey();
      if (!tmdbKey) return updated;

      // TMDB -> IMDB fallback
      const hasImdb = typeof updated.imdbId === 'string' && updated.imdbId.startsWith('tt');
      const hasImdbAlt = typeof updated.imdb_id === 'string' && updated.imdb_id.startsWith('tt');
      if (!hasImdb && !hasImdbAlt) {
        const rawId = String(updated.id || '');
        const numericId = updated.tmdbId || updated.tmdb_id ||
          (rawId.startsWith('tmdb:') ? rawId.replace('tmdb:', '') : (/^\d+$/.test(rawId) ? rawId : ''));
        if (numericId) {
          try {
            const res = await withTimeout(
              axios.get(`https://api.tmdb.org/3/${streamType === 'series' ? 'tv' : 'movie'}/${numericId}/external_ids`, {
                params: { api_key: tmdbKey },
                headers: { 'User-Agent': 'Mozilla/5.0' },
                timeout: 6000,
              }),
              7000, 'tmdb-ext-ids-p1'
            );
            const extImdb = res?.data?.imdb_id;
            if (extImdb && extImdb.startsWith('tt')) {
              updated.imdbId = extImdb;
              updated.imdb_id = extImdb;
            }
          } catch (_) {}
        }
      }

      // IMDB -> TMDB fallback (critical for autoEmbed / MultiStream)
      const effectiveImdbId = (updated.imdbId || updated.imdb_id || '').startsWith('tt')
        ? (updated.imdbId || updated.imdb_id)
        : (String(updated.id || '').startsWith('tt') ? String(updated.id) : '');
      const hasTmdb = updated.tmdbId || updated.tmdb_id;
      if (effectiveImdbId && !hasTmdb) {
        try {
          const res = await withTimeout(
            axios.get(`https://api.tmdb.org/3/find/${effectiveImdbId}`, {
              params: {
                api_key: tmdbKey,
                external_source: 'imdb_id',
              },
              headers: { 'User-Agent': 'Mozilla/5.0' },
              timeout: 6000,
            }),
            7000, 'imdb-find-tmdb-p1'
          );
          const movieRes = res?.data?.movie_results?.[0];
          const tvRes = res?.data?.tv_results?.[0];
          const matched = streamType === 'series' ? (tvRes || movieRes) : (movieRes || tvRes);
          if (matched?.id) {
            updated.tmdbId = matched.id;
            updated.tmdb_id = matched.id;
          }
        } catch (_) {}
      }
    } catch (_) {}
    return updated;
  }

  async _searchSingleProviderPost(provider, effectiveMeta, streamType = 'movie', abortSignal = null, options = {}) {
    const {
      onProviderStatus = null,
      onSourceFound = null,
      tmdbEnrichPromise = null,
    } = options;

    if (!provider || !provider.value || abortSignal?.aborted || this.isProviderDisabled(provider.value)) {
      return null;
    }

    const pKey = String(provider.value).toLowerCase();
    const deadTs = this.deadProviderCache.get(pKey);
    if (deadTs && (Date.now() - deadTs) < DEAD_PROVIDER_TTL_MS) {
      if (onProviderStatus) {
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: 'unavailable',
          reason: 'provider offline or blocked',
        });
      }
      return null;
    } else if (deadTs) {
      this.deadProviderCache.delete(pKey);
    }

    if (onProviderStatus) {
      onProviderStatus({
        providerValue: provider.value,
        providerName: provider.display_name,
        status: 'searching',
      });
    }

    if (tmdbEnrichPromise && isEmbedProviderValue(provider.value)) {
      await tmdbEnrichPromise.catch(() => {});
      if (abortSignal?.aborted) return null;
    }

    const metaName = effectiveMeta?.name || effectiveMeta?.title || '';
    if (!metaName) return null;
    const cleanMetaName = metaName.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

    const providerBaseUrl = (await this.resolveBaseUrl(provider.value).catch(() => '')) || '';
    let posts = [];
    let lastError = null;
    const tried = new Set();

    // Smart query variants: only fall through to fallback variants when the previous
    // query succeeded with 0 results. Any timeout, DNS, TLS, reset, or 403/5xx error
    // breaks immediately so dead hosts never burn 3x retries.
    const variants = [metaName];
    if (cleanMetaName && cleanMetaName !== metaName) {
      variants.push(cleanMetaName);
    }
    if (effectiveMeta.year && /^\d{4}$/.test(String(effectiveMeta.year))) {
      variants.push(`${cleanMetaName || metaName} ${effectiveMeta.year}`);
    }
    if (metaName.includes('&')) {
      variants.push(metaName.replace(/&/g, 'and').replace(/\s+/g, ' ').trim());
    } else if (/\band\b/i.test(metaName)) {
      variants.push(metaName.replace(/\band\b/gi, '&').replace(/\s+/g, ' ').trim());
    }
    const primaryPrefix = metaName.split(/[:\-–—]/)[0]?.trim();
    if (primaryPrefix && primaryPrefix.length >= 3 && primaryPrefix.toLowerCase() !== metaName.toLowerCase() && !variants.includes(primaryPrefix)) {
      variants.push(primaryPrefix);
    }
    const queryVariants = variants.slice(0, 3);
    for (const q of queryVariants) {
      if (!q || tried.has(q) || abortSignal?.aborted) continue;
      tried.add(q);
      const queryController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let onOuterAbort = null;
      if (queryController && abortSignal) {
        onOuterAbort = () => queryController.abort();
        abortSignal.addEventListener('abort', onOuterAbort, { once: true });
      }
      try {
        const found = await withTimeout(
          providerManager.getSearchPosts({
            searchQuery: q,
            page: 1,
            providerValue: provider.value,
            signal: queryController ? queryController.signal : abortSignal,
          }),
          PHASE1_POSTS_TIMEOUT_MS,
          `${provider.display_name}::p1-posts`,
          queryController
        );
        if (Array.isArray(found) && found.length > 0) {
          posts = found;
          break;
        }
      } catch (e) {
        lastError = e;
        if (isDeadHostCircuitError(e)) {
          this.deadProviderCache.set(pKey, Date.now());
        }
        if (isTransportOrHttpAbortError(e)) break;
      } finally {
        if (onOuterAbort && abortSignal && typeof abortSignal.removeEventListener === 'function') {
          abortSignal.removeEventListener('abort', onOuterAbort);
        }
      }
    }

    if (abortSignal?.aborted) return null;
    if (!posts.length) {
      if (onProviderStatus) {
        const isNetworkOffline = Boolean(lastError && isNetworkOfflineError(lastError));
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: (lastError && !isNetworkOffline) ? 'error' : 'unavailable',
          reason: isNetworkOffline ? 'provider offline or blocked' : (lastError ? lastError.message : 'no results found'),
        });
      }
      return null;
    }

    let bestPost = null;
    let bestScore = 0;
    const runnerUpPosts = [];

    posts.forEach(p => {
      const t = p.title || p.name || '';
      if (!t) return;
      const vr = isExactTitleAndYearMatch(effectiveMeta, t, streamType);
      let score = vr.match ? (vr.score || 100) : 0;

      if (streamType === 'series' && effectiveMeta.season && score > 0) {
        const sNum = Number(effectiveMeta.season);
        const sPad = String(sNum).padStart(2, '0');
        const targetSeasonRegex = new RegExp(`(\\bseason[\\s._-]*0?${sNum}\\b|\\bs0?${sNum}\\b|\\bs${sPad}\\b)`, 'i');
        const rangeMatch = t.match(/\b(?:s|season)[\s._-]*0?1\s*[-–to]+\s*(?:s|season)?0?(\d+)\b/i);
        const packRegex = /\b(all\s+seasons|complete\s+series)\b/i;
        const otherSeasonMatch = t.match(/\b(?:season|s)[\s._-]*0?(\d+)\b/i);

        if (targetSeasonRegex.test(t)) {
          score += 50;
        } else if (rangeMatch && Number(rangeMatch[1]) >= sNum) {
          score += 25;
        } else if (packRegex.test(t) && !otherSeasonMatch) {
          score += 20;
        } else if (otherSeasonMatch && Number(otherSeasonMatch[1]) !== sNum) {
          score = Math.max(1, score - 60);
        }
      }

      if (score >= 70) runnerUpPosts.push({ post: p, score });
      if (score > bestScore) {
        bestScore = score;
        bestPost = p;
      }
    });

    if (!bestPost || bestScore < 70) {
      if (onProviderStatus) {
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: 'unavailable',
          reason: `${posts.length} posts, none matched`,
        });
      }
      return null;
    }

    const postDetails = parsePostTitleDetails(bestPost.title || '', null, bestPost);
    const toAbsolute = (link) => toAbsoluteProviderUrl(link, providerBaseUrl);

    const altPostLinks = runnerUpPosts
      .filter(x => x.post !== bestPost)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map(x => toAbsolute(x.post.link || x.post.url || ''))
      .filter(Boolean);

    const sourceCard = {
      providerValue: provider.value,
      providerName: provider.display_name,
      postLink: toAbsolute(bestPost.link || bestPost.url || ''),
      altPostLinks,
      postTitle: bestPost.title || bestPost.name || metaName,
      quality: postDetails.quality || bestPost.quality || 'HD',
      languages: postDetails.languages || [],
      size: postDetails.size || bestPost.size || null,
      isTorrent: false,
      isProvider: true,
    };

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
    return sourceCard;
  }

  /**
   * PHASE 1 — High-Speed Parallel Provider Search Discovery (Vega Web Worker Sandbox).
   * Runs getSearchPosts concurrently across all active providers in Web Workers.
   * Auto-resolves direct playable streams progressively if onStreamFound is passed.
   */
  async getProviderPosts(meta, streamType = 'movie', abortSignal = null, onSourceFound = null, onProviderStatus = null, onStreamFound = null, autoExtractLimit = Infinity) {
    if (!meta) return [];
    await this.initialize();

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

    if (!metaName) return [];

    // Resolve TMDB/IMDb IDs in parallel instead of blocking scraper providers on startup.
    const tmdbEnrichPromise = this._resolveExternalIdsForMeta(effectiveMeta, streamType)
      .then((enriched) => {
        Object.assign(effectiveMeta, enriched);
        return effectiveMeta;
      })
      .catch(() => effectiveMeta);

    const allSourceCards = [];
    // Auto Phase-2 extraction budget: when onStreamFound is provided, only the
    // first N matched providers resolve streams automatically. The rest stay
    // tap-to-load so a broad search can't saturate the sandbox rate limiter.
    let autoExtracted = 0;
    const isAnimeQuery = (effectiveMeta.genres || effectiveMeta.genre || []).some(g => /anime|animation/i.test(String(g))) ||
      /anime/i.test(metaName);

    const HIGH_YIELD_PROVIDERS = [
      'world4ufree', 'vega', 'cinema', 'moviesdrive', 'moviesmod',
      'topmovies', 'bollyflix', 'multistream', 'autoembed', 'vidsrc', 'superstream'
    ];
    const preferredProviderKey = String(this.preferredProvider || '').toLowerCase();
    const getProviderPriority = (val) => {
      const v = String(val || '').toLowerCase();
      if (preferredProviderKey && v === preferredProviderKey) return -1; // user's last-used provider first
      const idx = HIGH_YIELD_PROVIDERS.findIndex(p => v.includes(p));
      return idx === -1 ? 999 : idx;
    };

    const activeInstalled = this.installedProviders
      .filter(p => {
        if (!p || this.isProviderDisabled(p.value)) return false;
        if (p.installed === false) return false;
        if (p.value === 'torrentio') return false;
        if (p.type === 'anime' && !isAnimeQuery) return false;
        return true;
      })
      .sort((a, b) => getProviderPriority(a.value) - getProviderPriority(b.value));

    const runProviderPostsOnly = async (provider) => {
      const sourceCard = await this._searchSingleProviderPost(provider, effectiveMeta, streamType, abortSignal, {
        onProviderStatus,
        onSourceFound,
        tmdbEnrichPromise,
      });
      if (!sourceCard || abortSignal?.aborted) return;

      allSourceCards.push(sourceCard);

      // AUTO STREAM EXTRACTION FOR MATCHED PROVIDERS
      if (onStreamFound && !abortSignal?.aborted && autoExtracted < autoExtractLimit) {
        autoExtracted += 1;
        this.getStreamForProvider(
          provider.value,
          sourceCard.postLink,
          effectiveMeta,
          streamType,
          effectiveMeta.season,
          effectiveMeta.episode,
          abortSignal,
          onStreamFound,
          sourceCard.altPostLinks
        ).catch(strErr => console.warn(`[ExtensionManager] Auto-resolve for ${provider.display_name} error:`, strErr?.message || strErr));
      }
    };

    const executing = new Set();
    for (const provider of activeInstalled) {
      if (abortSignal?.aborted) break;
      const p = Promise.resolve()
        .then(() => runProviderPostsOnly(provider))
        .catch(err => {
          if (onProviderStatus) {
            const isNetworkOffline = isNetworkOfflineError(err);
            onProviderStatus({
              providerValue: provider.value,
              providerName: provider.display_name,
              status: isNetworkOffline ? 'unavailable' : 'error',
              reason: isNetworkOffline ? 'provider offline or blocked' : (err?.message || String(err)),
            });
          }
        })
        .finally(() => executing.delete(p));
      executing.add(p);
      if (executing.size >= PHASE1_CONCURRENCY) await Promise.race(executing);
    }
    await Promise.allSettled(Array.from(executing));

    return allSourceCards;
  }

  /**
   * PHASE 2 — Accurate Stream & Size Extraction.
   * Resolves direct video streams, download links, servers, and sizes for the given media.
   */
  async getStreamForProvider(rawProviderValue, postLink, meta, streamType = 'movie', season = null, episode = null, abortSignal = null, onStreamFound = null, altPostLinks = null) {
    await this.initialize();
    const providerValue = this._normalizeProviderValue(rawProviderValue);
    const provider = this.installedProviders.find(p => (p.value || '').toLowerCase() === String(providerValue).toLowerCase()) || {
      value: providerValue,
      display_name: providerValue,
    };

    let primaryLink = postLink;
    const alts = Array.isArray(altPostLinks) ? altPostLinks.filter(l => typeof l === 'string' && l.trim()) : [];

    // Instant return if already prefetched or cached (Vega Parity)
    const cachedStreams = this.getCachedStreams(provider.value, primaryLink, season, episode);
    if (cachedStreams && cachedStreams.length > 0) {
      console.log(`[ExtensionManager] Instant cache hit for ${provider.display_name} S${season}E${episode} (${cachedStreams.length} streams)`);
      if (onStreamFound && !abortSignal?.aborted) onStreamFound(cachedStreams);
      return cachedStreams;
    }

    let searchMeta = meta ? { ...meta } : {};
    if (season !== null && season !== undefined) {
      searchMeta.season = season;
    }
    if (episode !== null && episode !== undefined) {
      searchMeta.episode = episode;
    }
    if (!primaryLink) {
      let metaName = searchMeta?.name || searchMeta?.title || '';
      if (!metaName && (searchMeta?.id || searchMeta?.imdb_id || searchMeta?.imdbId)) {
        try {
          const idToResolve = searchMeta.id || searchMeta.imdb_id || searchMeta.imdbId;
          const resolved = await fetchMetaDetail(streamType || 'movie', idToResolve);
          if (resolved?.name || resolved?.title) {
            searchMeta = { ...resolved, ...searchMeta, name: resolved.name || resolved.title };
          }
        } catch (_) {}
      }
      const tmdbEnrichPromise = isEmbedProviderValue(provider.value)
        ? this._resolveExternalIdsForMeta(searchMeta, streamType).then((enriched) => {
          searchMeta = enriched;
          return searchMeta;
        })
        : null;
      const match = await this._searchSingleProviderPost(provider, searchMeta, streamType, abortSignal, {
        tmdbEnrichPromise,
      });
      if (match && match.postLink) {
        primaryLink = match.postLink;
        if (Array.isArray(match.altPostLinks)) {
          alts.push(...match.altPostLinks);
        }
        const resolvedCache = this.getCachedStreams(provider.value, primaryLink, season, episode);
        if (resolvedCache && resolvedCache.length > 0) {
          if (onStreamFound && !abortSignal?.aborted) onStreamFound(resolvedCache);
          return resolvedCache;
        }
      }
    }

    // Try the primary post first; if it yields nothing (dead page, renamed
    // file, WAF block) fall back to the next-best posts Phase 1 matched for
    // this provider. Each candidate runs the full meta→episodes→stream ladder.
    const candidateLinks = [...new Set([primaryLink, ...alts].filter(l => typeof l === 'string' && l.trim()))].slice(0, 3);

    const streamResults = [];
    for (const candidate of candidateLinks) {
      if (abortSignal?.aborted) break;
      // PROGRESSIVE: each server's streams are handed to the UI the moment its
      // getStream resolves, instead of after the slowest of all targets.
      let emittedPartial = false;
      const onPartial = onStreamFound
        ? (partial) => {
          if (abortSignal?.aborted) return;
          emittedPartial = true;
          onStreamFound(partial);
        }
        : null;
      const mapped = await this._resolveStreamsForPost(provider, candidate, searchMeta || meta, streamType, season, episode, abortSignal, onPartial);
      if (mapped.length > 0) {
        if (mapped._partial) streamResults._partial = true;
        streamResults.push(...mapped);
        if (onStreamFound && !abortSignal?.aborted && !emittedPartial) onStreamFound(mapped);
        break;
      }
    }
    // Fast-preferred results only contain the user's quality; never cache them
    // as the full stream list for this episode.
    if (streamResults.length > 0 && !streamResults._partial) {
      this.setCachedStreams(provider.value, primaryLink, season, episode, streamResults);
    }
    return streamResults;
  }

  /**
   * Resolve streams for ONE provider post link: meta → episodes → targets →
   * parallel getStream → unified UI items. Returns [] when the post produces
   * nothing usable so the caller can try the next candidate post.
   */
  async _resolveStreamsForPost(provider, postLink, meta, streamType = 'movie', season = null, episode = null, abortSignal = null, onPartial = null) {
    const providerBaseUrl = await this.resolveBaseUrl(provider.value);
    const metaName = meta?.name || meta?.title || 'Media';

    try {
      const absolutePostLink = toAbsoluteProviderUrl(postLink, providerBaseUrl);

      const streamTargets = [];
      const seenTargetLinks = new Set();
      const addTarget = (t) => {
        if (t?.link && typeof t.link === 'string') {
          const trimmed = toAbsoluteProviderUrl(t.link, providerBaseUrl);
          if (trimmed && !seenTargetLinks.has(trimmed)) {
            seenTargetLinks.add(trimmed);
            streamTargets.push({ ...t, link: trimmed });
          }
        }
      };

      const matchSeason = (title, s) => {
        if (!s) return true;
        const n = Number(s);
        if (isNaN(n)) return true;
        const pad = String(n).padStart(2, '0');
        const ordinals = ['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th'];
        const ord = ordinals[n - 1] || `${n}th`;

        // Direct season match (e.g. Season 2, S02, 2nd Season)
        const directRegex = new RegExp(
          `(\\bseason[\\s._-]*0?${n}\\b|\\bs0?${n}\\b|\\bs${pad}\\b|\\b${ord}[\\s._-]*season\\b|\\bseason[\\s._-]*${ord}\\b)`,
          'i'
        );
        if (directRegex.test(title)) return true;

        // Season range check: e.g. S01-S03, Season 1-4
        const rangeMatch = title.match(/\b(?:s|season)[\s._-]*0?1\s*[-–to]+\s*(?:s|season)?0?(\d+)\b/i);
        if (rangeMatch) {
          const maxS = parseInt(rangeMatch[1], 10);
          if (!isNaN(maxS) && n <= maxS) return true;
        }

        // Complete series / All seasons pack (only if no other single season is explicitly specified)
        const hasOtherSeason = /\b(?:season|s)[\s._-]*0?(\d+)\b/i.exec(title);
        if (hasOtherSeason) {
          const foundS = parseInt(hasOtherSeason[1], 10);
          if (foundS !== n) return false;
        }

        return /\b(all\s+seasons|complete\s+series)\b/i.test(title);
      };

      const matchEpisode = (title, e) => {
        if (!e) return true;
        const n = Number(e);
        if (isNaN(n)) return true;
        const pad = String(n).padStart(2, '0');
        if (!title || typeof title !== 'string') return false;

        const epRegex = new RegExp(
          `(\\bepisode[\\s._:#-]*0?${n}\\b|\\bep[\\s._:#-]*0?${n}\\b|\\be0?${n}\\b|\\be${pad}\\b|\\b(?:part|pt|chapter)[\\s._:#-]*0?${n}\\b|\\bs\\d+e0?${n}\\b|\\bs\\d+e${pad}\\b|\\b\\d+x0?${n}\\b|\\b\\d+x${pad}\\b|\\bep\\s*#?\\s*0?${n}\\b|\\bepisode\\s*#?\\s*0?${n}\\b|^\\s*0?${n}\\s*(?:$|[.:-])|\\b0?${n}\\s*of\\s*\\d+\\b)`,
          'i'
        );
        return epRegex.test(title);
      };

      let fastPreferredUsed = false;
      const pVal = (provider.value || '').toLowerCase();
      const isEmbedProvider = pVal === 'ridomovies' || pVal === 'autoembed' || pVal === 'torrentio' || pVal === 'moviesapi';

      if (isEmbedProvider) {
        const matchedImdb = (absolutePostLink || '').match(/(tt\d+)/i) || (meta?.imdbId || meta?.imdb_id || '').match(/(tt\d+)/i);
        const effectiveImdb = matchedImdb ? matchedImdb[1] : (meta?.imdbId || meta?.imdb_id || '');
        const rawIdStr = String(meta?.id || '');
        const effectiveTmdb = meta?.tmdbId || meta?.tmdb_id ||
          (rawIdStr.startsWith('tmdb:') ? rawIdStr.replace('tmdb:', '') : (/^\d+$/.test(rawIdStr) ? rawIdStr : ''));
        let linkParam = absolutePostLink;
        if (pVal === 'torrentio') {
          linkParam = effectiveImdb || absolutePostLink;
        } else {
          linkParam = JSON.stringify({
            title: metaName,
            imdbId: effectiveImdb,
            tmdbId: effectiveTmdb || '',
            type: streamType === 'series' ? 'series' : 'movie',
            season: String(season || '1'),
            episode: String(episode || '1'),
          });
        }
        addTarget({
          link: linkParam,
          quality: 'HD',
          title: `${metaName} [Embed]`,
          size: null,
        });
      } else {
        // 1. Fetch metadata first to discover quality and episode links
        try {
          const metaCacheKey = `${String(provider.value).toLowerCase()}:${absolutePostLink}`;
          const cachedMetaEntry = this.metaCache.get(metaCacheKey);
          let detailMeta = null;
          if (cachedMetaEntry && Date.now() - cachedMetaEntry.timestamp < 20 * 60 * 1000) {
            detailMeta = cachedMetaEntry.data;
          } else {
            const metaController = typeof AbortController !== 'undefined' ? new AbortController() : null;
            let onMetaAbort = null;
            if (metaController && abortSignal) {
              onMetaAbort = () => metaController.abort();
              if (abortSignal.aborted) metaController.abort();
              else abortSignal.addEventListener('abort', onMetaAbort, { once: true });
            }
            try {
              detailMeta = await withTimeout(
                providerManager.getMetaData({
                  link: absolutePostLink,
                  provider: provider.value,
                  signal: metaController ? metaController.signal : abortSignal,
                }),
                25000,
                `${provider.display_name}::getMeta`,
                metaController
              );
            } finally {
              if (onMetaAbort && abortSignal && typeof abortSignal.removeEventListener === 'function') {
                abortSignal.removeEventListener('abort', onMetaAbort);
              }
            }
            if (detailMeta && typeof detailMeta === 'object' && Array.isArray(detailMeta.linkList) && detailMeta.linkList.length > 0) {
              this.metaCache.set(metaCacheKey, { data: detailMeta, timestamp: Date.now() });
              if (this.metaCache.size > 100) {
                const oldest = this.metaCache.keys().next().value;
                if (oldest) this.metaCache.delete(oldest);
              }
            }
          }

          if (detailMeta?.linkList?.length > 0) {
            if (streamType === 'series') {
              let targetSeasons = detailMeta.linkList.filter(s => s && matchSeason(s.title || '', season));
              if (targetSeasons.length === 0) {
                // Some series providers title linkList entries only by quality/language
                // (e.g. "1080p", "Hindi Dubbed", "Episodes") without mentioning a season number.
                targetSeasons = detailMeta.linkList.filter(
                  s => s && !/\b(?:season|s)[\s._-]*0?\d+\b/i.test(s.title || ''),
                );
              }
              const activeSeasons = targetSeasons;

              const hasExplicitOtherEp = (t, ep) => {
                if (!t || typeof t !== 'string') return false;
                const m = t.match(/\b(?:episode|ep|e|part|pt|chapter|\d+x)[\s._:#-]*0?(\d+)\b/i);
                return m ? parseInt(m[1], 10) !== Number(ep) : false;
              };

              const pickIndexedEpisode = (list, epNum) => {
                const idxNum = Number(epNum);
                if (!Array.isArray(list) || idxNum <= 0 || list.length < idxNum) return null;
                const ordered = isListDescendingByEpisode(list) ? [...list].reverse() : list;
                const candidate = ordered[idxNum - 1];
                if (candidate && !hasExplicitOtherEp(candidate.title || candidate.name || '', epNum)) {
                  return candidate;
                }
                return null;
              };

              // PARALLEL: every quality/season entry's episode list is fetched at the
              // same time (was one awaited request after another). Targets are
              // still added in the original order, so results are identical.
              const fastPrefQ = meta?.fastPreferred ? qualityKeyOf(meta?.preferredQuality || meta?.quality) : '';
              const collectSeason = async (seasonEntry) => {
                const collected = [];
                const pushCollected = (t) => { collected.push(t); };
                const seasonTitle = seasonEntry.title || '';
                const seasonQuality = seasonEntry.quality || extractDistinctQuality(seasonTitle) || normalizeQuality(seasonTitle);
                const seasonSize = seasonEntry.size || extractDistinctSize(seasonTitle) || parsePostTitleDetails(seasonTitle, seasonQuality).size || null;

                if (Array.isArray(seasonEntry.directLinks) && seasonEntry.directLinks.length > 0) {
                  let targetEps = seasonEntry.directLinks.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                  if (targetEps.length === 0) {
                    const indexedEp = pickIndexedEpisode(seasonEntry.directLinks, episode);
                    if (indexedEp) targetEps = [indexedEp];
                  }
                  for (const ep of targetEps) {
                    const epTitle = ep.title || ep.name || seasonTitle;
                    const epQuality = ep.quality || extractDistinctQuality(epTitle, seasonQuality) || seasonQuality;
                    const epSize = ep.size || extractDistinctSize(epTitle) || seasonSize;
                    const formattedTitle = `${metaName} S${String(season || 1).padStart(2, '0')}E${String(episode || 1).padStart(2, '0')} [${epQuality}]${epSize ? ` • ${epSize}` : ''}`;
                    pushCollected({ link: ep.link || ep.url, quality: epQuality, title: formattedTitle, size: epSize });
                  }
                } else if (seasonEntry.episodesLink) {
                  try {
                    const absEpisodesLink = toAbsoluteProviderUrl(seasonEntry.episodesLink, providerBaseUrl);
                    const epCacheKey = `${String(provider.value).toLowerCase()}:${absEpisodesLink}`;
                    const cachedEpEntry = this.episodesCache.get(epCacheKey);
                    let episodesList = null;
                    if (cachedEpEntry && Date.now() - cachedEpEntry.timestamp < 30 * 60 * 1000) {
                      episodesList = cachedEpEntry.data;
                    } else {
                      const epController = typeof AbortController !== 'undefined' ? new AbortController() : null;
                      let onEpAbort = null;
                      if (epController && abortSignal) {
                        onEpAbort = () => epController.abort();
                        if (abortSignal.aborted) epController.abort();
                        else abortSignal.addEventListener('abort', onEpAbort, { once: true });
                      }
                      try {
                        episodesList = await withTimeout(
                          providerManager.getEpisodes({
                            url: absEpisodesLink,
                            providerValue: provider.value,
                            signal: epController ? epController.signal : abortSignal,
                          }),
                          25000,
                          `${provider.display_name}::getEpisodes`,
                          epController
                        );
                      } finally {
                        if (onEpAbort && abortSignal && typeof abortSignal.removeEventListener === 'function') {
                          abortSignal.removeEventListener('abort', onEpAbort);
                        }
                      }
                      if (Array.isArray(episodesList) && episodesList.length > 0) {
                        this.episodesCache.set(epCacheKey, { data: episodesList, timestamp: Date.now() });
                        if (this.episodesCache.size > 100) {
                          const oldest = this.episodesCache.keys().next().value;
                          if (oldest) this.episodesCache.delete(oldest);
                        }
                      }
                    }
                    if (Array.isArray(episodesList)) {
                      let targetEps = episodesList.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                      if (targetEps.length === 0) {
                        const indexedEp = pickIndexedEpisode(episodesList, episode);
                        if (indexedEp) targetEps = [indexedEp];
                      }
                      for (const ep of targetEps) {
                        const epTitle = ep.title || ep.name || seasonTitle;
                        const epQuality = ep.quality || extractDistinctQuality(epTitle, seasonQuality) || seasonQuality;
                        const epSize = ep.size || extractDistinctSize(epTitle) || seasonSize;
                        const formattedTitle = `${metaName} S${String(season || 1).padStart(2, '0')}E${String(episode || 1).padStart(2, '0')} [${epQuality}]${epSize ? ` • ${epSize}` : ''}`;
                        pushCollected({ link: ep.link || ep.url, quality: epQuality, title: formattedTitle, size: epSize });
                      }
                    }
                  } catch (epErr) {
                    if (!abortSignal?.aborted && !isNetworkOfflineError(epErr)) {
                      console.warn(`[ExtensionManager] ${provider.display_name} getEpisodes warning:`, epErr?.message || epErr);
                    }
                  }
                }
                return collected;
              };
              // FAST (next episode / resume): fetch only the season entries in the
              // user's quality first; fall back to all entries if none match.
              let seasonTargetLists = [];
              const prefSeasons = fastPrefQ ? activeSeasons.filter(s => qualityKeyOf(`${s?.quality || ''} ${s?.title || ''}`) === fastPrefQ) : [];
              if (prefSeasons.length > 0) {
                seasonTargetLists = await Promise.all(prefSeasons.map(collectSeason));
                if (!seasonTargetLists.some(list => list.length > 0)) {
                  seasonTargetLists = await Promise.all(activeSeasons.filter(s => !prefSeasons.includes(s)).map(collectSeason));
                } else {
                  fastPreferredUsed = true;
                }
              } else {
                seasonTargetLists = await Promise.all(activeSeasons.map(collectSeason));
              }
              seasonTargetLists.forEach((list) => list.forEach((t) => addTarget(t)));
            } else {
              const movieTaskPromises = detailMeta.linkList.map(async (entry) => {
                const collected = [];
                const entryTitle = entry.title || '';
                const entryQuality = entry.quality || extractDistinctQuality(entryTitle) || normalizeQuality(entryTitle);
                const entrySize = entry.size || extractDistinctSize(entryTitle) || parsePostTitleDetails(entryTitle, entryQuality).size || null;

                if (Array.isArray(entry.directLinks) && entry.directLinks.length > 0) {
                  for (const dl of entry.directLinks) {
                    const dlTitle = dl.title || dl.name || entryTitle;
                    const dlQuality = dl.quality || extractDistinctQuality(dlTitle, entryQuality) || entryQuality;
                    const dlSize = dl.size || extractDistinctSize(dlTitle) || entrySize;
                    const formattedTitle = `${metaName} [${dlQuality}]${dlSize ? ` • ${dlSize}` : ''}`;
                    collected.push({ link: dl.link || dl.url || dl.episodesLink, quality: dlQuality, title: formattedTitle, size: dlSize });
                  }
                } else if (entry.episodesLink && !entry.link && !entry.url) {
                  // Movie linkList entries with episodesLink must still resolve through
                  // getEpisodes before calling getStream (same contract as Vega SeasonList).
                  const absEpisodesLink = toAbsoluteProviderUrl(entry.episodesLink, providerBaseUrl);
                  const epCacheKey = `${String(provider.value).toLowerCase()}:${absEpisodesLink}`;
                  const cachedEpEntry = this.episodesCache.get(epCacheKey);
                  try {
                    let episodesList = null;
                    if (cachedEpEntry && Date.now() - cachedEpEntry.timestamp < 30 * 60 * 1000) {
                      episodesList = cachedEpEntry.data;
                    } else {
                      const epController = typeof AbortController !== 'undefined' ? new AbortController() : null;
                      let onEpAbort = null;
                      if (epController && abortSignal) {
                        onEpAbort = () => epController.abort();
                        if (abortSignal.aborted) epController.abort();
                        else abortSignal.addEventListener('abort', onEpAbort, { once: true });
                      }
                      try {
                        episodesList = await withTimeout(
                          providerManager.getEpisodes({
                            url: absEpisodesLink,
                            providerValue: provider.value,
                            signal: epController ? epController.signal : abortSignal,
                          }),
                          25000,
                          `${provider.display_name}::getEpisodes`,
                          epController
                        );
                      } finally {
                        if (onEpAbort && abortSignal && typeof abortSignal.removeEventListener === 'function') {
                          abortSignal.removeEventListener('abort', onEpAbort);
                        }
                      }
                      if (Array.isArray(episodesList) && episodesList.length > 0) {
                        this.episodesCache.set(epCacheKey, { data: episodesList, timestamp: Date.now() });
                        if (this.episodesCache.size > 100) {
                          const oldest = this.episodesCache.keys().next().value;
                          if (oldest) this.episodesCache.delete(oldest);
                        }
                      }
                    }
                    if (Array.isArray(episodesList) && episodesList.length > 0) {
                      for (const ep of episodesList) {
                        const epTitle = ep.title || ep.name || entryTitle;
                        const epQuality = ep.quality || extractDistinctQuality(epTitle, entryQuality) || entryQuality;
                        const epSize = ep.size || extractDistinctSize(epTitle) || entrySize;
                        const formattedTitle = `${metaName} [${epQuality}]${epSize ? ` • ${epSize}` : ''}`;
                        collected.push({ link: ep.link || ep.url, quality: epQuality, title: formattedTitle, size: epSize });
                      }
                    } else {
                      const formattedTitle = `${metaName} [${entryQuality}]${entrySize ? ` • ${entrySize}` : ''}`;
                      collected.push({ link: absEpisodesLink, quality: entryQuality, title: formattedTitle, size: entrySize });
                    }
                  } catch (_) {
                    const formattedTitle = `${metaName} [${entryQuality}]${entrySize ? ` • ${entrySize}` : ''}`;
                    collected.push({ link: entry.episodesLink, quality: entryQuality, title: formattedTitle, size: entrySize });
                  }
                } else if (entry.link || entry.url || entry.episodesLink) {
                  const formattedTitle = `${metaName} [${entryQuality}]${entrySize ? ` • ${entrySize}` : ''}`;
                  collected.push({ link: entry.link || entry.url || entry.episodesLink, quality: entryQuality, title: formattedTitle, size: entrySize });
                }
                return collected;
              });
              const resolvedMovieLists = await Promise.all(movieTaskPromises);
              resolvedMovieLists.forEach(list => list.forEach(t => addTarget(t)));
            }
          }
        } catch (metaErr) {
          console.warn(`[ExtensionManager] ${provider.display_name} getMeta warning:`, metaErr?.message || metaErr);
        }

        // Fallback: add postLink itself if no linkList targets were extracted for movies.
        // Never fall back to postLink for series, to avoid playing the wrong season/episode.
        if (streamTargets.length === 0 && streamType !== 'series' && absolutePostLink && !ENCODED_LINK_STREAM_PROVIDERS.has(pVal)) {
          const postDetails = parsePostTitleDetails(meta?.postTitle || metaName);
          addTarget({
            link: absolutePostLink,
            quality: postDetails.quality || 'HD',
            title: meta?.postTitle || metaName,
            size: postDetails.size || null,
          });
        }
      }

      // 2. Resolve stream links in parallel via ProviderManager.getStream.
      // MAX-COVERAGE: every server target is resolved (the old 10-target cap
      // silently dropped servers/qualities). Streams still appear progressively.
      //
      // Order: the user's preferred quality first, then highest quality first
      // (4K > 1080p > 720p > 480p > 360p), so the best streams show up first.
      const preferredQuality = (meta?.preferredQuality || meta?.quality || '').toLowerCase();
      const preferredServer = (meta?.preferredServer || meta?.server || '').toLowerCase().trim();
      const QUALITY_RANK = { '4k': 0, '1080p': 1, '720p': 2, '480p': 3, '360p': 4 };
      const rankOf = (t) => {
        const q = normalizeQuality(extractDistinctQuality(`${t?.quality || ''} ${t?.title || ''}`, '')).toLowerCase();
        return Object.prototype.hasOwnProperty.call(QUALITY_RANK, q) ? QUALITY_RANK[q] : 5;
      };
      if (streamTargets.length > 1) {
        // Array.prototype.sort is stable, so equal ranks keep provider order.
        streamTargets.sort((a, b) => {
          if (preferredQuality && preferredQuality !== 'auto') {
            const aMatch = (a.quality || '').toLowerCase().includes(preferredQuality) ? 0 : 1;
            const bMatch = (b.quality || '').toLowerCase().includes(preferredQuality) ? 0 : 1;
            if (aMatch !== bMatch) return aMatch - bMatch;
          }
          if (preferredServer) {
            const aText = `${a.server || ''} ${a.name || ''} ${a.title || ''}`.toLowerCase();
            const bText = `${b.server || ''} ${b.name || ''} ${b.title || ''}`.toLowerCase();
            const aServ = aText.includes(preferredServer) ? 0 : 1;
            const bServ = bText.includes(preferredServer) ? 0 : 1;
            if (aServ !== bServ) return aServ - bServ;
          }
          return rankOf(a) - rankOf(b);
        });
      }
      const mapToUi = (list) => list
        .filter(s => s && typeof s === 'object' && (s.link || s.url || s.file || s.stream))
        .map((stream) => {
          const streamUrl = stream.link || stream.url || stream.file || stream.stream;
          const rawQuality = stream.quality || stream._targetQuality || '';
          const quality = extractDistinctQuality(rawQuality || '', 'HD');

          let size = (stream.size && typeof stream.size === 'string' && stream.size.trim() && stream.size.trim() !== '?')
            ? stream.size.trim()
            : (stream._targetSize || null);

          if (!size && stream._targetTitle) {
            size = extractDistinctSize(stream._targetTitle) || parsePostTitleDetails(stream._targetTitle, quality).size || null;
          }
          if (!size && stream.title) {
            size = extractDistinctSize(stream.title) || parsePostTitleDetails(stream.title, quality).size || null;
          }

          const streamLangs = Array.isArray(stream.languages) ? stream.languages : [];
          let title = (stream.title && stream.title.trim()) ? stream.title.trim() : '';
          if (!title || title.toLowerCase() === metaName.toLowerCase() || title.length < 10) {
            if (stream._targetTitle && stream._targetTitle.length > 8) {
              title = stream._targetTitle;
            } else if (streamType === 'series' && season && episode) {
              title = `${metaName} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')} [${quality}]${size ? ` • ${size}` : ''}`;
            } else {
              title = `${metaName} [${quality}]${size ? ` • ${size}` : ''}`;
            }
          }

          const serverLabel = (stream.server && typeof stream.server === 'string' && stream.server.trim())
            ? stream.server.trim()
            : 'Direct';

          return {
            addonName: provider.display_name,
            addonId: `provider.${provider.value}`,
            name: `${provider.display_name} • ${serverLabel}`,
            server: serverLabel,
            title,
            url: streamUrl,
            quality,
            size,
            languages: streamLangs,
            isTorrent: false,
            isProvider: true,
            isDirectHttp: true,
            headers: stream.headers || COMMON_HEADERS,
            subtitles: stream.subtitles || [],
          };
        });

      // FAST (next episode / resume from Continue Watching): resolve the user's
      // remembered quality first and stop there if it plays; otherwise every
      // remaining target is resolved as usual.
      const fastQ = meta?.fastPreferred ? qualityKeyOf(meta?.preferredQuality || meta?.quality) : '';
      let targetPhases = [streamTargets];
      if (fastQ) {
        const prefTargets = streamTargets.filter(t => qualityKeyOf(`${t?.quality || ''} ${t?.title || ''}`) === fastQ);
        if (prefTargets.length > 0 && prefTargets.length < streamTargets.length) {
          targetPhases = [prefTargets, streamTargets.filter(t => !prefTargets.includes(t))];
        }
      }
      const TARGET_CONCURRENCY = 6; // SPEED FIX: was 3, streams resolved too serially
      const targetExecuting = new Set();
      const resolvedStreams = [];
      let stoppedAfterPreferred = false;

      for (let phaseIdx = 0; phaseIdx < targetPhases.length; phaseIdx += 1) {
      const activeTargets = targetPhases[phaseIdx];
      if (phaseIdx > 0 && resolvedStreams.length > 0) {
        stoppedAfterPreferred = true;
        break;
      }
      for (const target of activeTargets) {
        if (abortSignal?.aborted) break;
        const p = (async () => {
          let onStreamAbort = null;
          const streamController = typeof AbortController !== 'undefined' ? new AbortController() : null;
          if (streamController && abortSignal) {
            onStreamAbort = () => streamController.abort();
            if (abortSignal.aborted) streamController.abort();
            else abortSignal.addEventListener('abort', onStreamAbort, { once: true });
          }
          try {
            const rawStreams = await withTimeout(
              providerManager.getStream({
                link: target.link,
                type: streamType === 'series' ? 'series' : 'movie',
                signal: streamController ? streamController.signal : abortSignal,
                providerValue: provider.value,
              }),
              40000,
              `${provider.display_name}::getStream`,
              streamController
            );

            if (Array.isArray(rawStreams) && rawStreams.length > 0) {
              const enriched = rawStreams.map(s => ({
                ...s,
                _targetQuality: target.quality,
                _targetSize: target.size,
                _targetTitle: target.title,
              }));
              resolvedStreams.push(...enriched);
              if (onPartial && !abortSignal?.aborted) {
                const partial = mapToUi(enriched);
                if (partial.length > 0) {
                  try { onPartial(partial); } catch (_) {}
                }
              }
            }
          } catch (strErr) {
            console.warn(`[ExtensionManager] ${provider.display_name} getStream warning:`, strErr?.message || strErr);
          } finally {
            if (onStreamAbort && abortSignal && typeof abortSignal.removeEventListener === 'function') {
              abortSignal.removeEventListener('abort', onStreamAbort);
            }
          }
        })().finally(() => targetExecuting.delete(p));

        targetExecuting.add(p);
        if (targetExecuting.size >= TARGET_CONCURRENCY) {
          await Promise.race(targetExecuting);
        }
      }
      await Promise.allSettled(Array.from(targetExecuting));
      }

      // 3. Map to unified stream UI items
      const validMapped = mapToUi(resolvedStreams);
      if (stoppedAfterPreferred || fastPreferredUsed) validMapped._partial = true;

      return validMapped;
    } catch (e) {
      console.warn(`[ExtensionManager] ${provider.display_name} stream resolve error:`, e?.message || e);
    }

    return [];
  }

  async getStreamLinks(meta, streamType = 'movie', season = null, episode = null, abortSignal = null, onStreamFound = null) {
    if (meta?.targetProvider && meta?.targetPostLink) {
      return this.getStreamForProvider(
        meta.targetProvider,
        meta.targetPostLink,
        meta,
        streamType,
        season,
        episode,
        abortSignal,
        onStreamFound
      );
    }
    return [];
  }
}

export const extensionManager = new ExtensionManager();
