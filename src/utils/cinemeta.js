import {
  getTmdbApiKey,
  hydrateTmdbApiKey,
  isTmdbConfigured,
  isTmdbKeyHydrated,
  subscribeTmdbApiKey,
} from '../config/tmdb';
/**
 * Stremio Cinemeta API Wrapper
 * Provides movie and series metadata, catalogs, and search results.
 * Uses stale-while-revalidate pattern:
 *   - Returns cached data instantly (even if stale) to avoid cellular latency
 *   - Revalidates in background if TTL expired
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE_URL = 'https://v3-cinemeta.strem.io';
const CACHE_TTL_MS = 30 * 60 * 1000;       // 30 minutes fresh TTL
const CACHE_STALE_MS = 4 * 60 * 60 * 1000; // 4 hours stale-while-revalidate window
// 15 s per attempt — gives slow cellular connections enough headroom.
const FETCH_TIMEOUT_MS = 15000;

export const sanitizeImageUrl = (url) => {
  if (!url || typeof url !== 'string') return url;
  if (/^http:\/\//i.test(url)) {
    return url.replace(/^http:\/\//i, 'https://');
  }
  return url;
};

/**
 * Memory-bounded image optimizer:
 * Downsamples huge original/4K assets from TMDB and Metahub before decoding on the GPU,
 * preventing thermal throttling, frame drops, and out-of-memory crashes on mobile devices.
 */
export const getOptimizedImageUrl = (url, type = 'poster') => {
  if (!url || typeof url !== 'string') return url;
  const secure = sanitizeImageUrl(url);

  // TMDB resolution downsampling:
  // posters/thumbs (~200px) use w342; hero/backdrops use w780 instead of original/4K.
  if (secure.includes('image.tmdb.org/t/p/')) {
    if (type === 'poster' || type === 'thumb') {
      return secure.replace(/\/t\/p\/(original|w1280|w780|w500)\//, '/t/p/w342/');
    } else if (type === 'backdrop' || type === 'hero') {
      return secure.replace(/\/t\/p\/(original|w1280)\//, '/t/p/w780/');
    }
  }

  // Metahub image sizing:
  if (secure.includes('images.metahub.space/')) {
    if (type === 'thumb' && secure.includes('/medium/')) {
      return secure.replace('/medium/', '/small/');
    }
  }

  return secure;
};

const TITLE_OVERRIDES = {
  'tt38960812': 'See You at Work Tomorrow!',
};

const sanitizeMetaImages = (meta) => {
  if (!meta) return meta;
  if (meta.poster) meta.poster = getOptimizedImageUrl(meta.poster, 'poster');
  if (meta.background) meta.background = getOptimizedImageUrl(meta.background, 'backdrop');
  if (Array.isArray(meta.videos)) {
    meta.videos.forEach(v => {
      if (v.thumbnail) v.thumbnail = getOptimizedImageUrl(v.thumbnail, 'thumb');
      if (v.title) {
        const epPrefix = `Episode ${v.episode}:`;
        if (v.title.startsWith(epPrefix)) {
          v.title = v.title.substring(epPrefix.length).trim();
        }
        if (v.name && v.name.startsWith(epPrefix)) {
          v.name = v.name.substring(epPrefix.length).trim();
        }
      }
    });
  }
  const id = meta.imdb_id || meta.id;
  if (id && TITLE_OVERRIDES[id]) {
    meta.name = TITLE_OVERRIDES[id];
    if (meta.title) meta.title = TITLE_OVERRIDES[id];
  }
  return meta;
};


// In-memory LRU cache: key -> { data, ts }
// Capped at MAX_CACHE_ENTRIES to prevent unbounded JavaScript heap expansion.
export const MAX_CACHE_ENTRIES = 25;
export const cache = new Map();
// Track in-flight revalidations so we don't double-fetch
const revalidating = new Set();

subscribeTmdbApiKey(() => {
  const prefixes = ['now_playing:', 'coming_soon:', 'search:', 'meta:'];
  for (const k of Array.from(cache.keys())) {
    if (prefixes.some(p => k.startsWith(p))) {
      cache.delete(k);
    }
  }
  AsyncStorage.getAllKeys()
    .then((allKeys) => {
      const staleKeys = (allKeys || []).filter((sk) =>
        prefixes.some((p) => sk.startsWith(`@cinemeta_${p}`))
      );
      if (staleKeys.length > 0) {
        return AsyncStorage.multiRemove(staleKeys);
      }
      return undefined;
    })
    .catch(() => {});
});

export const getCached = (key) => {
  const entry = cache.get(key);
  if (!entry) return null;
  // Re-insert to keep active entries fresh in Map iteration order (LRU)
  cache.delete(key);
  cache.set(key, entry);
  return entry;
};

/**
 * Synchronous read from in-memory cache for zero-delay initial state seeding.
 */
export const getCachedListSync = (key) => {
  const entry = cache.get(key);
  if (!entry || !Array.isArray(entry.data)) return null;
  return entry.data;
};

/**
 * Pre-warms Discover home feeds from AsyncStorage in a single multiGet roundtrip
 * concurrently during native/font/context boot so Discover paints immediately.
 */
let _prefetchPromise = null;
let _cachedOnboardingCompleted = null;
export const getCachedOnboardingSync = () => _cachedOnboardingCompleted;

export const prefetchStartupCatalog = (type = 'movie') => {
  if (getCachedListSync(`trending:${type}:0`) && _cachedOnboardingCompleted !== null) {
    return Promise.resolve();
  }
  if (_prefetchPromise) return _prefetchPromise;
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const feedKeys = [
    `trending:${type}:0`,
    `now_playing:${type}`,
    `popular:${type}:0`,
    `coming_soon:${type}:${tomorrowIso}`,
  ];
  const storageKeys = ['@adm_onboarding_completed', ...feedKeys.map((k) => `@cinemeta_${k}`)];
  _prefetchPromise = AsyncStorage.multiGet(storageKeys)
    .then((pairs) => {
      if (!Array.isArray(pairs)) return;
      pairs.forEach(([storageKey, raw]) => {
        if (storageKey === '@adm_onboarding_completed') {
          _cachedOnboardingCompleted = raw === 'true';
          return;
        }
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.data) {
            const k = storageKey.replace(/^@cinemeta_/, '');
            const preservedTs = typeof parsed.ts === 'number' && Number.isFinite(parsed.ts) ? parsed.ts : 0;
            setCache(k, parsed.data, preservedTs);
          }
        } catch (_) {}
      });
    })
    .catch(() => {})
    .finally(() => {
      _prefetchPromise = null;
    });
  return _prefetchPromise;
};

export const setCache = (key, data, ts = Date.now()) => {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { data, ts });
};

const fetchWithTimeout = async (url, timeoutMs = FETCH_TIMEOUT_MS, options = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': 'Mozilla/5.0',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timer);
  }
};

// Wraps fetchWithTimeout with one automatic retry so a single dropped cellular
// packet does not result in an empty catalog screen.
const fetchWithRetry = async (url, timeoutMs = FETCH_TIMEOUT_MS, options = {}) => {
  try {
    return await fetchWithTimeout(url, timeoutMs, options);
  } catch (firstErr) {
    // Only retry on abort (timeout) or network errors, not HTTP error codes.
    if (firstErr && firstErr.name !== 'AbortError' && firstErr.name !== 'TypeError') {
      throw firstErr;
    }
    // Give the retry 5 extra seconds of patience.
    return fetchWithTimeout(url, timeoutMs + 5000, options);
  }
};

/**
 * Stale-while-revalidate fetch helper.
 * - If forceRefresh is true, bypasses cache and fetches fresh data from network.
 * - Otherwise returns cached data immediately if available (even stale within 4h).
 * - Revalidates in background if the cache is older than 30 min.
 * - If no cache at all, performs a blocking network request.
 */
const swrFetch = async (key, fetcher, forceRefresh = false) => {
  let entry = !forceRefresh ? getCached(key) : null;
  const now = Date.now();

  // If missing from in-memory cache and not forcing refresh, attempt fast lookup from persistent storage
  if (!entry && !forceRefresh) {
    try {
      const stored = await AsyncStorage.getItem(`@cinemeta_${key}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.data) {
          const preservedTs = typeof parsed.ts === 'number' && Number.isFinite(parsed.ts) ? parsed.ts : 0;
          setCache(key, parsed.data, preservedTs);
          entry = { data: parsed.data, ts: preservedTs };
        }
      }
    } catch (_) {}
  }

  if (entry && !forceRefresh) {
    const age = now - entry.ts;
    if (age > CACHE_TTL_MS && age <= CACHE_STALE_MS && !revalidating.has(key)) {
      // Stale but usable — revalidate in the background
      revalidating.add(key);
      fetcher().then((data) => {
        if (data !== null && data !== undefined) {
          setCache(key, data);
          AsyncStorage.setItem(`@cinemeta_${key}`, JSON.stringify({ data, ts: Date.now() })).catch(() => {});
        }
        revalidating.delete(key);
      }).catch(() => revalidating.delete(key));
    }
    if (age <= CACHE_STALE_MS) {
      // Data is fresh or stale-but-usable — return immediately
      return entry.data;
    }
    // Cache too old (> 4h) — fall through to fresh fetch
  }

  // No valid cache or forceRefresh: blocking fetch
  try {
    const data = await fetcher();
    if (data !== null && data !== undefined) {
      setCache(key, data);
      AsyncStorage.setItem(`@cinemeta_${key}`, JSON.stringify({ data, ts: Date.now() })).catch(() => {});
    }
    return data;
  } catch (error) {
    // If we have any stale data at all, return it rather than nothing
    if (entry) return entry.data;
    return null;
  }
};

export const fetchPopular = async (type = 'movie', skip = 0, forceRefresh = false) => {
  const key = `popular:${type}:${skip}`;
  const result = await swrFetch(key, async () => {
    const response = await fetchWithRetry(`${BASE_URL}/catalog/${type}/top/skip=${skip}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return (data.metas || []).map(sanitizeMetaImages);
  }, forceRefresh);
  return result || [];
};

export const fetchTrending = async (type = 'movie', skip = 0, forceRefresh = false) => {
  const key = `trending:${type}:${skip}`;
  const result = await swrFetch(key, async () => {
    const url = `${BASE_URL}/catalog/${type}/imdbRating${skip > 0 ? `/skip=${skip}` : ''}.json`;
    const response = await fetchWithRetry(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return (data.metas || []).map(sanitizeMetaImages);
  }, forceRefresh);
  return result || [];
};

export const fetchNewReleases = async (type = 'movie', skip = 0, forceRefresh = false) => {
  const currentYear = new Date().getFullYear();
  const key = `new_releases:${type}:${currentYear}:${skip}`;
  const result = await swrFetch(key, async () => {
    const url = `${BASE_URL}/catalog/${type}/year/genre=${currentYear}${skip > 0 ? `&skip=${skip}` : ''}.json`;
    const response = await fetchWithRetry(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    let metas = (data.metas || []).map(sanitizeMetaImages);

    // If current year has few items (early in the year), augment with previous year
    if (metas.length < 10 && skip === 0) {
      try {
        const prevUrl = `${BASE_URL}/catalog/${type}/year/genre=${currentYear - 1}.json`;
        const prevRes = await fetchWithRetry(prevUrl);
        if (prevRes.ok) {
          const prevData = await prevRes.json();
          const prevMetas = (prevData.metas || []).map(sanitizeMetaImages);
          const existingIds = new Set(metas.map(m => m.id));
          prevMetas.forEach(pm => {
            if (!existingIds.has(pm.id)) metas.push(pm);
          });
        }
      } catch (_) {}
    }
    return metas;
  }, forceRefresh);
  return result || [];
};

const mapTmdbCarouselItem = (item, type = 'movie', extra = {}) => {
  const dateStr = item.release_date || item.first_air_date || '';
  const year = dateStr.slice(0, 4);
  const hasValidRating = Number(item.vote_average) > 0 && (item.vote_count === undefined || Number(item.vote_count) > 0);
  return sanitizeMetaImages({
    id: `tmdb:${item.id}`,
    tmdbId: item.id,
    name: item.title || item.name || 'Title',
    title: item.title || item.name || 'Title',
    poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : '',
    background: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}` : '',
    description: item.overview || '',
    release_date: dateStr,
    first_air_date: item.first_air_date || '',
    status: item.status || '',
    year,
    releaseInfo: year,
    imdbRating: hasValidRating ? Number(item.vote_average).toFixed(1) : undefined,
    type: type === 'series' ? 'series' : 'movie',
    ...extra,
  });
};

export const fetchNowPlaying = async (type = 'movie', forceRefresh = false) => {
  if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
  const key = `now_playing:${type}`;
  const result = await swrFetch(key, async () => {
    const tmdbKey = getTmdbApiKey();
    if (tmdbKey) {
      try {
        const endpoint = type === 'series' ? 'tv/on_the_air' : 'movie/now_playing';
        const tmdbRes = await fetchWithTimeout(
          `https://api.tmdb.org/3/${endpoint}?api_key=${encodeURIComponent(tmdbKey)}&page=1`,
          7000
        );
        if (tmdbRes.ok) {
          const tmdbData = await tmdbRes.json();
          if (Array.isArray(tmdbData?.results) && tmdbData.results.length > 0) {
            return tmdbData.results.slice(0, 20).map(item => mapTmdbCarouselItem(item, type));
          }
        }
      } catch (err) {
        console.warn('[cinemeta] TMDB now playing failed, fallback to new releases:', err?.message);
      }
    }
    return fetchNewReleases(type, 0, forceRefresh);
  }, forceRefresh);
  return result || [];
};

export const fetchComingSoon = async (type = 'movie', forceRefresh = false) => {
  if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
  if (!isTmdbConfigured()) return [];
  const tomorrowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const key = `coming_soon:${type}:${tomorrowIso}`;
  const result = await swrFetch(key, async () => {
    const tmdbKey = getTmdbApiKey();
    if (!tmdbKey) return [];
    try {
      const isSeries = type === 'series';
      const dateParam = isSeries ? `first_air_date.gte=${tomorrowIso}` : `primary_release_date.gte=${tomorrowIso}`;
      const discoverEndpoint = isSeries ? 'discover/tv' : 'discover/movie';
      const discoverRes = await fetchWithTimeout(
        `https://api.tmdb.org/3/${discoverEndpoint}?api_key=${encodeURIComponent(tmdbKey)}&${dateParam}&sort_by=popularity.desc&include_adult=false&page=1`,
        7000
      );
      if (discoverRes.ok) {
        const discoverData = await discoverRes.json();
        const items = (Array.isArray(discoverData?.results) ? discoverData.results : [])
          .filter(item => item && item.poster_path)
          .slice(0, 20)
          .map(item => mapTmdbCarouselItem(item, type, { isUpcoming: true, isComingSoon: true }));
        if (items.length > 0) return items;
      }

      if (!isSeries) {
        const upcomingRes = await fetchWithTimeout(
          `https://api.tmdb.org/3/movie/upcoming?api_key=${encodeURIComponent(tmdbKey)}&page=1`,
          7000
        );
        if (upcomingRes.ok) {
          const upcomingData = await upcomingRes.json();
          const filtered = (Array.isArray(upcomingData?.results) ? upcomingData.results : [])
            .filter(item => item && item.poster_path && (!item.release_date || item.release_date >= tomorrowIso))
            .slice(0, 20)
            .map(item => mapTmdbCarouselItem(item, 'movie', { isUpcoming: true, isComingSoon: true }));
          if (filtered.length > 0) return filtered;
        }
      }
    } catch (err) {
      console.warn('[cinemeta] TMDB coming soon failed:', err?.message);
    }
    return [];
  }, forceRefresh);
  return result || [];
};

export const fetchCatalog = async (type = 'movie', catalogId = 'top', genre = null, skip = 0, forceRefresh = false) => {
  const key = `catalog:${type}:${catalogId}:${genre || 'none'}:${skip}`;
  const result = await swrFetch(key, async () => {
    let url = `${BASE_URL}/catalog/${type}/${catalogId}`;
    const extra = [];
    if (genre) {
      extra.push(`genre=${encodeURIComponent(genre)}`);
    }
    if (skip > 0) {
      extra.push(`skip=${skip}`);
    }
    if (extra.length > 0) {
      url += `/${extra.join('&')}`;
    }
    url += '.json';
    const response = await fetchWithRetry(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return (data.metas || []).map(sanitizeMetaImages);
  }, forceRefresh);
  return result || [];
};

export const searchMetas = async (type = 'movie', query) => {
  if (!query) return [];
  if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
  const trimmed = query.trim();
  const key = `search:${type}:${trimmed.toLowerCase()}`;
  const result = await swrFetch(key, async () => {
    const tmdbEndpoint = type === 'series' ? 'tv' : 'movie';
    const tmdbKey = getTmdbApiKey();
    const tmdbPromise = tmdbKey
      ? fetchWithTimeout(
          `https://api.tmdb.org/3/search/${tmdbEndpoint}?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(trimmed)}`,
          7000
        )
      .then(res => (res.ok ? res.json() : null))
      .then(async data => {
        const results = Array.isArray(data?.results) ? data.results : [];
        if (!results.length) return [];
        // For top 5 TMDB matches, resolve their external IMDb ID in parallel
        const topSlice = results.slice(0, 5);
        await Promise.allSettled(
          topSlice.map(async item => {
            try {
              const extRes = await fetchWithTimeout(
                `https://api.tmdb.org/3/${tmdbEndpoint}/${item.id}/external_ids?api_key=${encodeURIComponent(tmdbKey)}`,
                4000
              );
              if (extRes.ok) {
                const extData = await extRes.json();
                if (extData?.imdb_id && typeof extData.imdb_id === 'string' && extData.imdb_id.startsWith('tt')) {
                  item.imdb_id = extData.imdb_id;
                }
              }
            } catch (_) {}
          })
        );

        return results.slice(0, 15).map(item => {
          const year = (item.release_date || item.first_air_date || '').slice(0, 4);
          const extImdb = item.imdb_id || (item.external_ids?.imdb_id);
          const hasImdb = extImdb && typeof extImdb === 'string' && extImdb.startsWith('tt');
          return sanitizeMetaImages({
            id: hasImdb ? extImdb : `tmdb:${item.id}`,
            imdb_id: hasImdb ? extImdb : undefined,
            imdbId: hasImdb ? extImdb : undefined,
            tmdbId: item.id,
            tmdb_id: item.id,
            name: item.title || item.name || 'Title',
            title: item.title || item.name || 'Title',
            poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : '',
            background: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}` : '',
            description: item.overview || '',
            release_date: item.release_date || item.first_air_date || '',
            first_air_date: item.first_air_date || '',
            status: item.status || '',
            year,
            releaseInfo: year,
            imdbRating: item.vote_average ? item.vote_average.toFixed(1) : undefined,
            type: type === 'series' ? 'series' : 'movie',
            popularity: item.popularity || 0,
          });
        });
      })
      .catch(err => {
        console.warn('[cinemeta] TMDB search error:', err?.message || err);
        return [];
      })
      : Promise.resolve([]);

    const cinemetaPromise = fetchWithRetry(
      `${BASE_URL}/catalog/${type}/top/search=${encodeURIComponent(trimmed)}.json`,
      8000
    )
      .then(res => (res.ok ? res.json() : null))
      .then(data => (Array.isArray(data?.metas) ? data.metas.map(sanitizeMetaImages) : []))
      .catch(err => {
        console.warn('[cinemeta] Cinemeta search error:', err?.message || err);
        return [];
      });

    const [tmdbList, cinemetaList] = await Promise.all([tmdbPromise, cinemetaPromise]);

    // Merge results: prioritize high quality TMDB items with poster and release year,
    // deduplicating by IMDb ID or exact title & year.
    const merged = [];
    const seenIds = new Set();
    const seenTitles = new Set();

    (tmdbList || []).forEach(m => {
      if (!m) return;
      const keyId = m.imdb_id || m.id;
      const keyTitle = `${(m.name || '').toLowerCase()}_${m.year || ''}`;
      seenIds.add(keyId);
      seenTitles.add(keyTitle);
      merged.push(m);
    });

    (cinemetaList || []).forEach(m => {
      if (!m) return;
      const keyId = m.imdb_id || m.id;
      const keyTitle = `${(m.name || '').toLowerCase()}_${m.year || m.releaseInfo || ''}`;
      if (seenIds.has(keyId) || seenTitles.has(keyTitle)) return;
      seenIds.add(keyId);
      seenTitles.add(keyTitle);
      merged.push(m);
    });

    return merged;
  });
  return result || [];
};

export const fetchMetaDetail = async (type = 'movie', id) => {
  const stringId = String(id || '').trim();
  if (!stringId || (!stringId.startsWith('tt') && !stringId.startsWith('tmdb:') && !/^\d+$/.test(stringId))) {
    return null;
  }
  const key = `meta:${type}:${stringId}`;
  const result = await swrFetch(key, async () => {
    try {
      const isTmdb = stringId.startsWith('tmdb:') || /^\d+$/.test(stringId);
      const tmdbNumericId = stringId.startsWith('tmdb:') ? stringId.replace('tmdb:', '') : (isTmdb ? stringId : null);

      let effectiveImdbId = stringId.startsWith('tt') ? stringId : null;
      let tmdbData = null;

      if (isTmdb && tmdbNumericId) {
        if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
        const tmdbKey = getTmdbApiKey();
        if (tmdbKey) {
          try {
            const tmdbEndpoint = type === 'series' ? 'tv' : 'movie';
            const tmdbRes = await fetchWithTimeout(
              `https://api.tmdb.org/3/${tmdbEndpoint}/${tmdbNumericId}?api_key=${encodeURIComponent(tmdbKey)}&append_to_response=external_ids,credits`,
              8000
            );
          if (tmdbRes.ok) {
            tmdbData = await tmdbRes.json();
            const extImdb = tmdbData?.external_ids?.imdb_id || tmdbData?.imdb_id;
            if (extImdb && typeof extImdb === 'string' && extImdb.startsWith('tt')) {
              effectiveImdbId = extImdb;
            }
          }
          } catch (tmdbErr) {
            console.warn('[cinemeta] TMDB external_ids fetch failed:', tmdbErr?.message);
          }
        }
      }

      let meta = null;
      if (effectiveImdbId) {
        try {
          const response = await fetchWithRetry(`${BASE_URL}/meta/${type}/${effectiveImdbId}.json`);
          if (response.ok) {
            const data = await response.json();
            meta = data.meta ? sanitizeMetaImages(data.meta) : null;
          }
        } catch (_) {}
      }

      if (meta) {
        if (effectiveImdbId) {
          meta.imdb_id = effectiveImdbId;
          meta.imdbId = effectiveImdbId;
        }
        if (tmdbNumericId) {
          meta.tmdbId = Number(tmdbNumericId);
          meta.tmdb_id = Number(tmdbNumericId);
        }
        if (tmdbData) {
          if (tmdbData.release_date) meta.release_date = tmdbData.release_date;
          if (tmdbData.first_air_date) meta.first_air_date = tmdbData.first_air_date;
          if (tmdbData.status) meta.status = tmdbData.status;
        }
      } else if (tmdbData) {
        // Fallback: construct full meta directly from TMDB response if Cinemeta didn't have it
        const releaseDate = tmdbData.release_date || tmdbData.first_air_date || '';
        const yearStr = releaseDate ? releaseDate.slice(0, 4) : '';
        const castList = Array.isArray(tmdbData.credits?.cast)
          ? tmdbData.credits.cast.slice(0, 8).map(c => c.name)
          : [];
        const genresList = Array.isArray(tmdbData.genres)
          ? tmdbData.genres.map(g => g.name)
          : [];

        meta = sanitizeMetaImages({
          id: effectiveImdbId || `tmdb:${tmdbNumericId}`,
          imdb_id: effectiveImdbId || undefined,
          imdbId: effectiveImdbId || undefined,
          tmdbId: Number(tmdbNumericId),
          tmdb_id: Number(tmdbNumericId),
          name: tmdbData.title || tmdbData.name || 'Title',
          title: tmdbData.title || tmdbData.name || 'Title',
          type: type === 'series' ? 'series' : 'movie',
          poster: tmdbData.poster_path ? `https://image.tmdb.org/t/p/w342${tmdbData.poster_path}` : '',
          background: tmdbData.backdrop_path ? `https://image.tmdb.org/t/p/w780${tmdbData.backdrop_path}` : '',
          description: tmdbData.overview || '',
          release_date: releaseDate,
          first_air_date: tmdbData.first_air_date || '',
          status: tmdbData.status || '',
          year: yearStr,
          releaseInfo: yearStr,
          imdbRating: tmdbData.vote_average ? tmdbData.vote_average.toFixed(1) : undefined,
          genres: genresList,
          cast: castList,
          runtime: tmdbData.runtime ? `${tmdbData.runtime} min` : undefined,
          videos: type === 'series' && Array.isArray(tmdbData.seasons)
            ? tmdbData.seasons
                .filter(s => s && (s.season_number > 0 || tmdbData.seasons.length === 1))
                .flatMap(s => {
                  const count = s.episode_count || 0;
                  const eps = [];
                  for (let ep = 1; ep <= count; ep++) {
                    eps.push({
                      id: `${effectiveImdbId || `tmdb:${tmdbNumericId}`}:${s.season_number}:${ep}`,
                      season: s.season_number,
                      episode: ep,
                      name: `Episode ${ep}`,
                      title: `Episode ${ep}`,
                      released: s.air_date,
                    });
                  }
                  return eps;
                })
            : undefined,
        });
      }

      if (meta) {
        // Check if we need TMDB fallback for main show description or episode details
        const lookupId = effectiveImdbId || id;
        const needsMainFallback = !meta.description || meta.description.includes('No description available');
        const needsEpisodeFallback = meta.videos && meta.videos.some(v => 
          !v.overview || 
          v.overview.trim() === '' || 
          v.overview.includes('No description available') ||
          v.title === 'TBA' ||
          v.name === 'TBA' ||
          !v.thumbnail
        );

        if ((needsMainFallback || needsEpisodeFallback) && lookupId.startsWith('tt')) {
          try {
            const tmdbRes = await fetchWithTimeout(`https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/${type}/${lookupId}.json`, 6000);
            const tmdbDataFallback = await tmdbRes.json();
            if (tmdbDataFallback?.meta) {
              if (needsMainFallback) {
                meta.description = tmdbDataFallback.meta.description || meta.description;
              }
              if (meta.videos && tmdbDataFallback.meta.videos) {
                meta.videos.forEach(v => {
                  const tmdbVideo = tmdbDataFallback.meta.videos.find(tv => tv.episode === v.episode && tv.season === v.season);
                  if (tmdbVideo) {
                    if (!v.overview || v.overview.trim() === '' || v.overview.includes('No description available')) {
                      v.overview = tmdbVideo.overview || tmdbVideo.description || v.overview;
                    }
                    if (v.title === 'TBA' || v.name === 'TBA') {
                      v.title = tmdbVideo.name || tmdbVideo.title || v.title;
                      v.name = tmdbVideo.name || tmdbVideo.title || v.name;
                    }
                    if (v.title && v.title.startsWith(`Episode ${v.episode}:`)) {
                      v.title = v.title.replace(`Episode ${v.episode}:`, '').trim();
                      v.name = v.title;
                    }
                    if (!v.thumbnail && tmdbVideo.thumbnail) {
                      v.thumbnail = tmdbVideo.thumbnail;
                    }
                  }
                });
              }
            }
          } catch (err) {
            if (err?.name !== 'AbortError' && !/abort/i.test(err?.message || '')) {
              console.warn('[cinemeta] TMDB metadata fallback failed:', err.message);
            }
          }
        }
      }
      return meta;
    } catch (e) {
      console.warn('[cinemeta] fetchMetaDetail failed:', e.message);
      return null;
    }
  });
  return result;
};


