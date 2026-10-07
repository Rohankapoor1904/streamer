import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { providerManager } from './ProviderManager';
import { fetchMetaDetail } from './cinemeta';
import { COMMON_HEADERS } from './wafResolver';

const PROVIDERS_KEY = '@adm_installed_providers_v2';
const ACTIVE_SOURCE_KEY = '@adm_active_provider_source_v2';
const PROVIDER_SOURCES_KEY = '@adm_provider_sources_v2';
const DISABLED_PROVIDERS_KEY = '@adm_disabled_providers_v2';
// v3: keys are not versioned per-module, so bumping the prefix once forces a
// clean re-download of any stale/broken cached modules from previous builds.
const PROVIDER_MODULES_PREFIX = '@adm_provider_modules_v3_';

const DEFAULT_SOURCE = {
  author: 'vega-org',
  url: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
};

// Phase 1 (source-card discovery) budget per query. Fast 10s budget prevents
// unresponsive mirrors from blocking concurrent discovery slots.
const PHASE1_POSTS_TIMEOUT_MS = 10000;
// Phase-1 provider fan-out. The sandbox rate limiter caps total in-flight
// HTTP at 24 across all hosts; reserving headroom for Phase-2 auto stream
// extraction keeps requests from queueing up to maxQueueWaitMs (20s) and
// then failing with "Rate limit wait exceeded".
const PHASE1_CONCURRENCY = 10;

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

export const parsePostTitleDetails = (title = '', targetQuality = null) => {
  const result = { size: null, quality: null, languages: [] };
  if (!title || typeof title !== 'string') return result;

  // --- Quality
  const qualMatch = title.match(/\b(4K|2160p?|1080p?|720p?|480p?|360p?|UHD|FHD|HD|SD)\b/i);
  if (qualMatch) {
    result.quality = normalizeQuality(qualMatch[1]);
  }

  // --- Size
  let bestSize = null;
  const effectiveQuality = targetQuality || result.quality;
  if (effectiveQuality) {
    const qClean = String(effectiveQuality).toLowerCase().replace(/[p\s]/g, '').trim();
    if (qClean) {
      const idx = title.toLowerCase().indexOf(qClean);
      if (idx !== -1) {
        const sub = title.slice(idx);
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
    const sizeMatch = title.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:MB|GB|MiB|GiB|mb|gb|mib|gib|KB|kb))\s*(?:\]|\)|\})?/i);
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

  // --- Languages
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
    russian: '🇷🇺',
  };

  const lowerTitle = title.toLowerCase();
  const detectedFlags = new Set();
  for (const [lang, flag] of Object.entries(langFlags)) {
    if (lowerTitle.includes(lang)) {
      detectedFlags.add(flag);
    }
  }

  if (lowerTitle.includes('dual audio') || lowerTitle.includes('dual-audio')) {
    if (!detectedFlags.has('🇮🇳')) detectedFlags.add('🇮🇳');
    if (!detectedFlags.has('🇬🇧')) detectedFlags.add('🇬🇧');
  }

  result.languages = Array.from(detectedFlags);
  return result;
};

export const extractCoreTitle = (title) => {
  if (!title || typeof title !== 'string') return '';
  return title
    .toLowerCase()
    .replace(/\b(4k|2160p|1080p|720p|480p|360p|hdrip|web-dl|webrip|bluray|hdtv|x264|x265|hevc|aac|dss|dd5\.1|dual audio|multi audio|hindi|english|korean|japanese|tamil|telugu|bengali|marathi|punjabi|kannada|malayalam|org|esub|esubs|full movie|download|movie|stream)\b/gi, ' ')
    .replace(/\[\s*[\d.]+\s*(?:mb|gb|mib|gib)\s*\]/gi, ' ')
    .replace(/\b[\d.]+\s*(?:mb|gb|mib|gib)\b/gi, ' ')
    .replace(/\b(19\d{2}|20\d{2})\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const isExactTitleAndYearMatch = (meta, postTitle, streamType) => {
  if (!postTitle || typeof postTitle !== 'string') return { match: false, reason: 'empty_title' };

  const rawMetaTitle = meta?.name || meta?.title || '';
  const rawYearStr = meta?.year ? String(meta.year) : '';
  const queryYearMatch = rawYearStr.match(/\b(19\d{2}|20\d{2})\b/);
  const queryYear = queryYearMatch ? queryYearMatch[1] : '';

  const normQueryCore = extractCoreTitle(rawMetaTitle);
  const normPostCore = extractCoreTitle(postTitle);

  if (!normQueryCore || !normPostCore) {
    return { match: true, score: 80, ratio: 0.8 };
  }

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
      if (!isNaN(postYear) && !isNaN(qYear) && Math.abs(postYear - qYear) > 2) {
        return { match: false, reason: `year_mismatch (query: ${queryYear}, post: ${postYear})` };
      }
    }
  }

  // 3. Exact Core Match
  if (normQueryCore === normPostCore) {
    return { match: true, score: 200, ratio: 1.0 };
  }

  // 4. Contiguous word-phrase match.
  // The query title must appear in the release name as a contiguous run of
  // words. Loose substring/word-overlap checks produced false positives that
  // made the app play the wrong title: "The Fix" matched "The Fixer"
  // (substring) and "Masters of the Universe FIX" (50% word overlap on the
  // single meaningful word "fix"). A real phrase keeps alternate releases
  // ("The Love Hypothesis ... ITA ENG", "... -FLUX") while rejecting titles
  // that merely share a word.
  const queryCoreWords = normQueryCore.split(/\s+/).filter(Boolean);
  const postCoreWords = normPostCore.split(/\s+/).filter(Boolean);

  // A one-word title must not gain extra leading words: "Runner" must not match
  // "The Runner" or "Blade Runner" — those are different films.
  if (queryCoreWords.length === 1 && postCoreWords.length > 1 && postCoreWords[postCoreWords.length - 1] === normQueryCore) {
    return { match: false, reason: 'extra_leading_words' };
  }

  const hasPhrase = postCoreWords.some((_, start) =>
    start + queryCoreWords.length <= postCoreWords.length &&
    queryCoreWords.every((w, offset) => postCoreWords[start + offset] === w)
  );
  if (hasPhrase) {
    return { match: true, score: 180, ratio: 0.9 };
  }

  return { match: false, reason: 'no_phrase_match' };
};

export const DEFAULT_MANIFEST = [
  { value: 'vega', display_name: 'VMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'autoEmbed', display_name: 'MultiStream', version: '1.0.0', type: 'global', disabled: false },
  { value: 'drive', display_name: 'MoviesDrive', version: '1.0.0', type: 'global', disabled: false },
  { value: 'multi', display_name: 'MultiMovies', version: '1.0.0', type: 'global', disabled: true },
  { value: '4khdhub', display_name: '4khdHub', version: '1.0.0', type: 'global', disabled: false },
  { value: '1cinevood', display_name: 'Cinewood', version: '1.0.0', type: 'global', disabled: false },
  { value: 'world4u', display_name: 'World4uFree', version: '1.0.0', type: 'global', disabled: false },
  { value: 'katmovies', display_name: 'KatMoviesHd', version: '1.0.0', type: 'global', disabled: false },
  { value: 'mod', display_name: 'MoviesMod', version: '1.0.0', type: 'global', disabled: false },
  { value: 'uhd', display_name: 'UHDMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'protonMovies', display_name: 'ProtonMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'cinemaLuxe', display_name: 'CinemaLuxe', version: '1.0.0', type: 'global', disabled: true },
  { value: 'filmyfly', display_name: 'FilmyFly', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movieBox', display_name: 'MovieBox App', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movieBoxWeb', display_name: 'MovieBox Web', version: '1.0.0', type: 'global', disabled: false },
  { value: 'gokuHD', display_name: 'GokuHD', version: '1.0.0', type: 'global', disabled: false },
  { value: 'mkvDrama', display_name: 'MKVDrama', version: '1.0.0', type: 'global', disabled: false },
  { value: 'eonMovies', display_name: 'EonMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'movies4u', display_name: 'Movies4U', version: '1.0.0', type: 'global', disabled: false },
  { value: 'kmMovies', display_name: 'KmMovies', version: '1.0.0', type: 'global', disabled: true },
  { value: 'zeefliz', display_name: 'Zeefliz', version: '1.0.0', type: 'global', disabled: false },
  { value: 'katMovieFix', display_name: 'KatMovieFix', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ringz', display_name: 'Ringz', version: '1.0.0', type: 'global', disabled: true },
  { value: 'netflixMirror', display_name: 'NetflixMirror', version: '1.0.0', type: 'global', disabled: false },
  { value: 'primeMirror', display_name: 'PrimeMirror', version: '1.0.0', type: 'global', disabled: false },
  { value: 'hdhub4u', display_name: 'HdHub4u', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ogomovies', display_name: 'Ogomovies', version: '1.0.0', type: 'global', disabled: true },
  { value: 'a111477', display_name: 'A.111477', version: '1.0.0', type: 'global', disabled: true },
  { value: 'vadapav', display_name: 'VadaPav', version: '1.0.0', type: 'global', disabled: true },
  { value: 'moviesApi', display_name: 'MoviesAPI', version: '1.0.0', type: 'global', disabled: true },
  { value: 'moviezwap', display_name: 'MoviezWap', version: '1.0.0', type: 'global', disabled: false },
  { value: 'showbox', display_name: 'ShowBox', version: '1.0.0', type: 'global', disabled: false },
  { value: 'ridoMovies', display_name: 'RidoMovies', version: '1.0.0', type: 'global', disabled: true },
  { value: 'flixhq', display_name: 'FlixHQ', version: '1.0.0', type: 'global', disabled: true },
  { value: 'primewire', display_name: 'Primewire', version: '1.0.0', type: 'global', disabled: false },
  { value: 'hiAnime', display_name: 'HiAnime', version: '1.0.0', type: 'anime', disabled: true },
  { value: 'animetsu', display_name: 'Animetsu', version: '1.0.0', type: 'anime', disabled: true },
  { value: 'tokyoInsider', display_name: 'TokyoInsider', version: '1.0.0', type: 'anime', disabled: false },
  { value: 'kissKh', display_name: 'KissKh', version: '1.0.0', type: 'anime', disabled: false },
  { value: 'dooflix', display_name: 'Dooflix', version: '1.0.0', type: 'global', disabled: false },
  { value: 'luxMovies', display_name: 'RogMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'topmovies', display_name: 'TopMovies', version: '1.0.0', type: 'global', disabled: false },
  { value: 'guardahd', display_name: 'GuardaHD', version: '1.0.0', type: 'anime', disabled: true },
  { value: 'skyMovieHD', display_name: 'SkyMovieHD', version: '1.0.0', type: 'global', disabled: false },
  { value: 'Joya9tv', display_name: 'Joya9tv', version: '1.0.0', type: 'global', disabled: true },
  { value: 'uniquestream', display_name: 'AnimeStream', version: '1.0.0', type: 'anime', disabled: true },
  { value: 'cinefreak', display_name: 'CineFreak', version: '1.0.0', type: 'global', disabled: true },
  { value: 'anikoto', display_name: 'Anikoto', version: '1.8', type: 'anime', disabled: false },
  { value: 'kickAssAnime', display_name: 'KickAssAnime', version: '1.4', type: 'anime', disabled: false },
];

export class ExtensionManager {
  constructor() {
    this.activeSource = DEFAULT_SOURCE;
    this.sources = [DEFAULT_SOURCE];
    this.installedProviders = [];
    this.disabledProviders = new Set();
    this.cachedModules = new Map(); // providerValue -> { posts, meta, stream, catalog, episodes, settings }
    this.isInitialized = false;
    this.isSyncing = false;
    this.cachedUrlsData = null;
    this.cachedDomainsData = null;
    this._providerListeners = [];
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
      w4u: { name: 'world4ufree', url: 'https://world4ufree.farm' },
      world4u: { name: 'world4ufree', url: 'https://world4ufree.farm' },
      world4ufree: { name: 'world4ufree', url: 'https://world4ufree.farm' },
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
      (this.cachedUrlsData && isFresh(this.cachedUrlsData?._fetchedAt)) ||
      (this.cachedDomainsData && isFresh(this.cachedDomainsData?._fetchedAt))
    ) {
      return { urlsJson: this.cachedUrlsData, domains: this.cachedDomainsData };
    }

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

    const tasks = [];
    const urlsExpired = !isFresh(this.cachedUrlsData?._fetchedAt);
    if (!this.cachedUrlsData || urlsExpired) {
      tasks.push(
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
      tasks.push(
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

    if (tasks.length > 0) await Promise.allSettled(tasks);
    return { urlsJson: this.cachedUrlsData, domains: this.cachedDomainsData };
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

  async initialize() {
    if (this.isInitialized) return;
    try {
      const [storedSource, storedProviders, storedDisabled] = await Promise.all([
        AsyncStorage.getItem(ACTIVE_SOURCE_KEY),
        AsyncStorage.getItem(PROVIDERS_KEY),
        AsyncStorage.getItem(DISABLED_PROVIDERS_KEY),
      ]);

      if (storedSource) this.activeSource = JSON.parse(storedSource);
      if (storedDisabled) {
        this.disabledProviders = new Set(JSON.parse(storedDisabled));
      } else {
        const defaultDisabled = DEFAULT_MANIFEST.filter(p => p.disabled).map(p => p.value);
        this.disabledProviders = new Set(defaultDisabled);
      }

      if (storedProviders) {
        const parsed = JSON.parse(storedProviders);
        const existingKeys = new Set(parsed.map(p => (p?.value || '').toLowerCase()));
        const missing = DEFAULT_MANIFEST.filter(p => !existingKeys.has((p?.value || '').toLowerCase()))
          .map(p => ({ ...p, installed: true, source: this.activeSource }));
        this.installedProviders = [...parsed, ...missing];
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
      void this.ensureDomainRegistries();
      // Pre-warm provider module code in the background. Without this, the
      // first Phase-1 query for each provider pays a 4-file download inside
      // its posts-timeout window — cold starts would drop slow providers.
      void this.prefetchProviderModules();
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
  async prefetchProviderModules() {
    if (this._prefetchStarted) return;
    this._prefetchStarted = true;
    try {
      const candidates = this.installedProviders
        .filter(p => p && p.value && p.value !== 'torrentio' && !this.cachedModules.has(p.value))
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
    this._notifyProvidersUpdated();
  }

  isProviderDisabled(providerValue) {
    return this.disabledProviders.has(providerValue);
  }

  async enableAllProviders() {
    this.disabledProviders.clear();
    await AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify([]));
    this._notifyProvidersUpdated();
  }

  async disableAllProviders() {
    this.installedProviders.forEach(p => this.disabledProviders.add(p.value));
    await AsyncStorage.setItem(DISABLED_PROVIDERS_KEY, JSON.stringify(Array.from(this.disabledProviders)));
    this._notifyProvidersUpdated();
  }

  parseTitleDetails(title, targetQuality = null) {
    return parsePostTitleDetails(title, targetQuality);
  }

  evaluateModule(code, providerGlobal = {}) {
    if (typeof code !== 'string' || !code.trim()) {
      throw new Error('[ExtensionManager] Invalid module code provided for evaluation');
    }
    const sandboxGlobal = Object.create(null);
    Object.assign(sandboxGlobal, {
      console,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
      encodeURIComponent,
      decodeURIComponent,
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
      Promise,
      Map,
      Set,
    });
    if (providerGlobal && typeof providerGlobal === 'object') {
      Object.assign(sandboxGlobal, providerGlobal);
    }
    sandboxGlobal.global = sandboxGlobal;
    sandboxGlobal.globalThis = sandboxGlobal;
    sandboxGlobal.self = sandboxGlobal;
    sandboxGlobal.window = sandboxGlobal;

    const moduleObj = { exports: {} };
    // eslint-disable-next-line no-new-func -- provider modules run in the sandboxed scope built above
    const evalFunc = new Function(
      'module',
      'exports',
      'global',
      'globalThis',
      'process',
      'NativeModules',
      'AsyncStorage',
      'document',
      'React',
      'expo',
      `"use strict";\n${code}\nreturn module.exports;`
    );
    const res = evalFunc(
      moduleObj,
      moduleObj.exports,
      sandboxGlobal,
      sandboxGlobal,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
    return res || moduleObj.exports;
  }

  async setActiveSource(source) {
    this.activeSource = source;
    await AsyncStorage.setItem(ACTIVE_SOURCE_KEY, JSON.stringify(source));
    await this.fetchManifest(true);
  }

  async addSource(author, url) {
    if (this.sources.some(s => s.author === author || s.url === url)) {
      throw new Error('Source already exists');
    }
    const newSource = { author, url };
    this.sources.push(newSource);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
  }

  async removeSource(author) {
    if (author === 'vega-org') throw new Error('Cannot delete default source');
    this.sources = this.sources.filter(s => s.author !== author);
    await AsyncStorage.setItem(PROVIDER_SOURCES_KEY, JSON.stringify(this.sources));
    if (this.activeSource.author === author) {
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
      const src = provider.source?.url || this.activeSource.url;
      const author = provider.source?.author || this.activeSource.author;
      await this.downloadProviderModules(src, author, provider.value, provider.version);
    } catch (_) {}
  }

  async uninstallProvider(providerValue) {
    this.installedProviders = this.installedProviders.filter(p => p.value !== providerValue);
    await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(this.installedProviders));
    this.cachedModules.delete(providerValue);
    await AsyncStorage.removeItem(`${PROVIDER_MODULES_PREFIX}${providerValue}`).catch(() => {});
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
    const src = provider.source?.url || this.activeSource.url;
    const author = provider.source?.author || this.activeSource.author;
    await this.downloadProviderModules(src, author, provider.value, provider.version);

    const existingIndex = this.installedProviders.findIndex(p => p.value === provider.value);
    if (existingIndex >= 0) {
      this.installedProviders[existingIndex] = { ...this.installedProviders[existingIndex], ...provider, installed: true };
    } else {
      this.installedProviders.push({ ...provider, installed: true });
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
    try {
      const manifestUrl = `${this.activeSource.url}/manifest.json?t=${Date.now()}`;
      const response = await axios.get(manifestUrl, { timeout: 10000 });
      if (Array.isArray(response.data)) {
        const providers = response.data.map(item => ({
          value: item.value,
          display_name: item.display_name,
          disabled: item.disabled || false,
          source: this.activeSource,
          version: item.version,
          icon: item.icon || '',
          type: item.type || 'global',
          installed: true,
        }));
        this.installedProviders = providers;
        await AsyncStorage.setItem(PROVIDERS_KEY, JSON.stringify(providers));
        // Vega reference: the repo manifest carries per-provider versions.
        // Evict cached module bundles that no longer match so provider code
        // stays fresh (providers rotate their site handling constantly).
        await this.evictStaleModuleCaches();
        this._notifyProvidersUpdated();
        return providers;
      }
    } catch (e) {
      console.warn('[ExtensionManager] fetchManifest failed:', e?.message || e);
    }
    return this.installedProviders;
  }

  async downloadProviderModules(sourceUrl, sourceAuthor, providerValue, version = '1.0.0') {
    const requiredFiles = ['posts', 'meta', 'stream', 'catalog'];
    const optionalFiles = ['episodes', 'settings'];
    const allFiles = [...requiredFiles, ...optionalFiles];

    const modules = {};
    const downloadPromises = allFiles.map(async fileName => {
      try {
        const url = `${sourceUrl}/dist/${providerValue}/${fileName}.js?t=${Date.now()}`;
        const response = await axios.get(url, {
          timeout: 15000,
          responseType: 'text',
        });
        if (response.data) {
          modules[fileName] = response.data;
        }
      } catch (error) {
        if (requiredFiles.includes(fileName)) {
          throw error;
        }
      }
    });

    await Promise.all(downloadPromises);

    if (!modules.posts || !modules.stream) {
      throw new Error(`Missing required modules for provider: ${providerValue}`);
    }

    // Vega reference: store the manifest version + timestamp alongside the
    // module code so the cache can detect stale provider code and refresh
    // itself when the upstream repo bumps a provider's version.
    const moduleBundle = {
      ...modules,
      version,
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
          .map(p => [p.value, p.version]),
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

  async getProviderModules(providerValue) {
    const expectedVersion = this.installedProviders?.find(p => p?.value === providerValue)?.version || null;

    const memoryCached = this.cachedModules.get(providerValue);
    if (memoryCached?.posts && memoryCached?.stream) {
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

  /**
   * PHASE 1 — High-Speed Parallel Provider Search Discovery (Vega Web Worker Sandbox).
   * Runs getSearchPosts concurrently across all active providers in Web Workers.
   * Auto-resolves direct playable streams progressively if onStreamFound is passed.
   */
  async getProviderPosts(meta, streamType = 'movie', abortSignal = null, onSourceFound = null, onProviderStatus = null, onStreamFound = null) {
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

    // TMDB → IMDB fallback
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

    const cleanMetaName = metaName.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

    const allSourceCards = [];
    const isAnimeQuery = (effectiveMeta.genres || effectiveMeta.genre || []).some(g => /anime|animation/i.test(String(g))) ||
      /anime/i.test(metaName);

    const activeInstalled = this.installedProviders.filter(p => {
      if (!p || this.isProviderDisabled(p.value)) return false;
      if (p.value === 'torrentio') return false;
      if (p.type === 'anime' && !isAnimeQuery) return false;
      return true;
    });

    const runProviderPostsOnly = async (provider) => {
      if (abortSignal?.aborted || this.isProviderDisabled(provider.value)) return;
      if (onProviderStatus) {
        onProviderStatus({
          providerValue: provider.value,
          providerName: provider.display_name,
          status: 'searching',
        });
      }

      const providerBaseUrl = await this.resolveBaseUrl(provider.value);
      if (!providerBaseUrl) {
        if (onProviderStatus) {
          onProviderStatus({
            providerValue: provider.value,
            providerName: provider.display_name,
            status: 'unavailable',
            reason: 'no base URL configured',
          });
        }
        return;
      }
      let posts = [];
      let lastError = null;
      const tried = new Set();

      // Keep at most 2 query variants (raw name first, then clean fallback).
      // Trying 5 variants sequentially multiplied worst-case latency by 5 and
      // exhausted per-host rate budgets before other providers even started.
      const queryVariants = [metaName, cleanMetaName !== metaName ? cleanMetaName : null]
        .filter(Boolean);
      for (const q of queryVariants) {
        if (!q || tried.has(q) || abortSignal?.aborted) continue;
        tried.add(q);
        // Per-query abort controller: on timeout the sandbox invoke is truly
        // cancelled so the worker + rate-limiter slots are freed immediately.
        const queryController = typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (queryController && abortSignal) {
          const onOuterAbort = () => queryController.abort();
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
        }
      }

      if (abortSignal?.aborted) return;
      if (!posts.length) {
        if (onProviderStatus) {
          onProviderStatus({
            providerValue: provider.value,
            providerName: provider.display_name,
            status: lastError ? 'error' : 'unavailable',
            reason: lastError ? lastError.message : 'no results found',
          });
        }
        return;
      }

      // Match Best Post
      let bestPost = null;
      let bestScore = 0;

      posts.forEach(p => {
        const t = p.title || p.name || '';
        if (!t) return;
        const vr = isExactTitleAndYearMatch(effectiveMeta, t, streamType);
        // Only a real matcher hit qualifies as a source. The old "every query
        // word appears somewhere in the post" fallback (score 70) let a post
        // that merely shared one generic word win, so a source card could point
        // at a different movie/series than the one the user clicked.
        let score = vr.match ? (vr.score || 100) : 0;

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
        return;
      }

      let postLink = bestPost.link || bestPost.url || '';
      if (postLink && !isOpaqueEncodedLink(postLink) &&
          !postLink.startsWith('http://') && !postLink.startsWith('https://') && providerBaseUrl) {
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

      // AUTO STREAM EXTRACTION FOR MATCHED PROVIDERS
      if (onStreamFound && !abortSignal?.aborted) {
        this.getStreamForProvider(
          provider.value,
          postLink,
          effectiveMeta,
          streamType,
          effectiveMeta.season,
          effectiveMeta.episode,
          abortSignal,
          onStreamFound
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

    return allSourceCards;
  }

  /**
   * PHASE 2 — Accurate Stream & Size Extraction.
   * Resolves direct video streams, download links, servers, and sizes for the given media.
   */
  async getStreamForProvider(providerValue, postLink, meta, streamType = 'movie', season = null, episode = null, abortSignal = null, onStreamFound = null) {
    await this.initialize();
    const provider = this.installedProviders.find(p => (p.value || '').toLowerCase() === String(providerValue).toLowerCase()) || {
      value: providerValue,
      display_name: providerValue,
    };

    const providerBaseUrl = await this.resolveBaseUrl(provider.value);
    const metaName = meta?.name || meta?.title || 'Media';
    const streamResults = [];

    try {
      let absolutePostLink = postLink;
      if (!absolutePostLink) {
        const foundSources = await this.getProviderPosts(meta, streamType, abortSignal);
        const match = foundSources.find(s => (s.providerValue || '').toLowerCase() === String(provider.value).toLowerCase());
        if (match && match.postLink) {
          absolutePostLink = match.postLink;
        }
      }
      if (absolutePostLink && !isOpaqueEncodedLink(absolutePostLink) &&
          !absolutePostLink.startsWith('http://') && !absolutePostLink.startsWith('https://') && providerBaseUrl) {
        absolutePostLink = `${providerBaseUrl.replace(/\/+$/, '')}/${absolutePostLink.replace(/^\/+/, '')}`;
      }

      const streamTargets = [];
      const seenTargetLinks = new Set();
      const addTarget = (t) => {
        if (t?.link && typeof t.link === 'string') {
          let trimmed = t.link.trim();
          if (trimmed && !isOpaqueEncodedLink(trimmed) &&
              !trimmed.startsWith('http://') && !trimmed.startsWith('https://') && providerBaseUrl) {
            trimmed = `${providerBaseUrl.replace(/\/+$/, '')}/${trimmed.replace(/^\/+/, '')}`;
          }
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
          `(\\bepisode[\\s._-]*0?${n}\\b|\\bep[\\s._-]*0?${n}\\b|\\be0?${n}\\b|\\be${pad}\\b|\\bs\\d+e0?${n}\\b|\\bs\\d+e${pad}\\b|\\bep\\s*#?\\s*0?${n}\\b|\\bepisode\\s*#?\\s*0?${n}\\b|^\\s*0?${n}\\s*[.:-]|\\b0?${n}\\s*of\\s*\\d+\\b)`,
          'i'
        );
        return epRegex.test(title);
      };

      const pVal = (provider.value || '').toLowerCase();
      const isEmbedProvider = pVal === 'ridomovies' || pVal === 'autoembed' || pVal === 'torrentio' || pVal === 'moviesapi';

      if (isEmbedProvider) {
        const matchedImdb = (absolutePostLink || '').match(/(tt\d+)/i) || (meta?.imdbId || meta?.imdb_id || '').match(/(tt\d+)/i);
        const effectiveImdb = matchedImdb ? matchedImdb[1] : (meta?.imdbId || meta?.imdb_id || '');
        let linkParam = absolutePostLink;
        if (pVal === 'torrentio') {
          linkParam = effectiveImdb || absolutePostLink;
        } else {
          linkParam = JSON.stringify({
            title: metaName,
            imdbId: effectiveImdb,
            tmdbId: meta?.tmdbId || meta?.tmdb_id || meta?.id || '',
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
          const metaController = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const detailMeta = await withTimeout(
            providerManager.getMetaData({
              link: absolutePostLink,
              provider: provider.value,
              signal: metaController ? metaController.signal : undefined,
            }),
            15000,
            `${provider.display_name}::getMeta`,
            metaController
          );

          if (detailMeta?.linkList?.length > 0) {
            if (streamType === 'series') {
              const targetSeasons = detailMeta.linkList.filter(s => s && matchSeason(s.title || '', season));
              const activeSeasons = targetSeasons.length > 0 ? targetSeasons : detailMeta.linkList;

              for (const seasonEntry of activeSeasons) {
                const seasonTitle = seasonEntry.title || '';
                const seasonQuality = seasonEntry.quality || extractDistinctQuality(seasonTitle) || normalizeQuality(seasonTitle);
                const seasonSize = seasonEntry.size || extractDistinctSize(seasonTitle) || parsePostTitleDetails(seasonTitle, seasonQuality).size || null;

                if (Array.isArray(seasonEntry.directLinks) && seasonEntry.directLinks.length > 0) {
                  let targetEps = seasonEntry.directLinks.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                  if (targetEps.length === 0 && Number(episode) > 0 && seasonEntry.directLinks.length >= Number(episode)) {
                    const indexedEp = seasonEntry.directLinks[Number(episode) - 1];
                    if (indexedEp) targetEps = [indexedEp];
                  }
                  for (const ep of targetEps) {
                    const epTitle = ep.title || ep.name || seasonTitle;
                    const epQuality = ep.quality || extractDistinctQuality(epTitle, seasonQuality) || seasonQuality;
                    const epSize = ep.size || extractDistinctSize(epTitle) || seasonSize;
                    const formattedTitle = `${metaName} S${String(season || 1).padStart(2, '0')}E${String(episode || 1).padStart(2, '0')} [${epQuality}]${epSize ? ` • ${epSize}` : ''}`;
                    addTarget({ link: ep.link, quality: epQuality, title: formattedTitle, size: epSize });
                  }
                } else if (seasonEntry.episodesLink) {
                  try {
                    const epController = typeof AbortController !== 'undefined' ? new AbortController() : null;
                    const episodesList = await withTimeout(
                      providerManager.getEpisodes({
                        url: seasonEntry.episodesLink,
                        providerValue: provider.value,
                        signal: epController ? epController.signal : undefined,
                      }),
                      15000,
                      `${provider.display_name}::getEpisodes`,
                      epController
                    );
                    if (Array.isArray(episodesList)) {
                      let targetEps = episodesList.filter(e => e && matchEpisode(e.title || e.name || '', episode));
                      if (targetEps.length === 0 && Number(episode) > 0 && episodesList.length >= Number(episode)) {
                        const indexedEp = episodesList[Number(episode) - 1];
                        if (indexedEp) targetEps = [indexedEp];
                      }
                      for (const ep of targetEps) {
                        const epTitle = ep.title || ep.name || seasonTitle;
                        const epQuality = ep.quality || extractDistinctQuality(epTitle, seasonQuality) || seasonQuality;
                        const epSize = ep.size || extractDistinctSize(epTitle) || seasonSize;
                        const formattedTitle = `${metaName} S${String(season || 1).padStart(2, '0')}E${String(episode || 1).padStart(2, '0')} [${epQuality}]${epSize ? ` • ${epSize}` : ''}`;
                        addTarget({ link: ep.link, quality: epQuality, title: formattedTitle, size: epSize });
                      }
                    }
                  } catch (_) {}
                }
              }
            } else {
              for (const entry of detailMeta.linkList) {
                const entryTitle = entry.title || '';
                const entryQuality = entry.quality || extractDistinctQuality(entryTitle) || normalizeQuality(entryTitle);
                const entrySize = entry.size || extractDistinctSize(entryTitle) || parsePostTitleDetails(entryTitle, entryQuality).size || null;

                if (Array.isArray(entry.directLinks) && entry.directLinks.length > 0) {
                  for (const dl of entry.directLinks) {
                    const dlTitle = dl.title || dl.name || entryTitle;
                    const dlQuality = dl.quality || extractDistinctQuality(dlTitle, entryQuality) || entryQuality;
                    const dlSize = dl.size || extractDistinctSize(dlTitle) || entrySize;
                    const formattedTitle = `${metaName} [${dlQuality}]${dlSize ? ` • ${dlSize}` : ''}`;
                    addTarget({ link: dl.link || dl.url || dl.episodesLink, quality: dlQuality, title: formattedTitle, size: dlSize });
                  }
                } else if (entry.link || entry.url || entry.episodesLink) {
                  const formattedTitle = `${metaName} [${entryQuality}]${entrySize ? ` • ${entrySize}` : ''}`;
                  addTarget({ link: entry.link || entry.url || entry.episodesLink, quality: entryQuality, title: formattedTitle, size: entrySize });
                }
              }
            }
          }
        } catch (metaErr) {
          console.warn(`[ExtensionManager] ${provider.display_name} getMeta warning:`, metaErr?.message || metaErr);
        }

        // Fallback: add postLink itself if no linkList targets were extracted.
        // Skipped for providers whose stream modules JSON.parse the link
        // (encoded-link contract) — a raw post URL there guarantees the
        // "Unexpected token 'h', \"https://of\"..." failure seen for
        // MovieBox Web.
        if (streamTargets.length === 0 && absolutePostLink && !ENCODED_LINK_STREAM_PROVIDERS.has(pVal)) {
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
      // Capped at 10 targets: each target costs 1-3 provider page fetches
      // (several MB each on leech-heavy sites) and Phase-2 runs for EVERY
      // matched provider at once — 20 targets/provider made a single search
      // pull hundreds of MB (user-reported 50Mbps bursts).
      const activeTargets = streamTargets.slice(0, 10);
      const TARGET_CONCURRENCY = 5;
      const targetExecuting = new Set();
      const resolvedStreams = [];

      for (const target of activeTargets) {
        if (abortSignal?.aborted) break;
        const p = (async () => {
          try {
            const streamController = typeof AbortController !== 'undefined' ? new AbortController() : null;
            if (streamController && abortSignal) {
              abortSignal.addEventListener('abort', () => streamController.abort(), { once: true });
            }
            const rawStreams = await withTimeout(
              providerManager.getStream({
                link: target.link,
                type: streamType === 'series' ? 'series' : 'movie',
                signal: streamController ? streamController.signal : abortSignal,
                providerValue: provider.value,
              }),
              30000,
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

      // 3. Map to unified stream UI items
      const validMapped = resolvedStreams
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

      if (validMapped.length > 0 && !abortSignal?.aborted) {
        streamResults.push(...validMapped);
        if (onStreamFound) onStreamFound(validMapped);
      }
    } catch (e) {
      console.warn(`[ExtensionManager] ${provider.display_name} getStreamForProvider error:`, e?.message || e);
    }

    return streamResults;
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
