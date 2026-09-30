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

export const getCached = (key) => {
  const entry = cache.get(key);
  if (!entry) return null;
  // Re-insert to keep active entries fresh in Map iteration order (LRU)
  cache.delete(key);
  cache.set(key, entry);
  return entry;
};

export const setCache = (key, data) => {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { data, ts: Date.now() });
};

const fetchWithTimeout = async (url, timeoutMs = FETCH_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timer);
  }
};

// Wraps fetchWithTimeout with one automatic retry so a single dropped cellular
// packet does not result in an empty catalog screen.
const fetchWithRetry = async (url, timeoutMs = FETCH_TIMEOUT_MS) => {
  try {
    return await fetchWithTimeout(url, timeoutMs);
  } catch (firstErr) {
    // Only retry on abort (timeout) or network errors, not HTTP error codes.
    if (firstErr && firstErr.name !== 'AbortError' && firstErr.name !== 'TypeError') {
      throw firstErr;
    }
    // Give the retry 5 extra seconds of patience.
    return fetchWithTimeout(url, timeoutMs + 5000);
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
          setCache(key, parsed.data);
          entry = { data: parsed.data, ts: parsed.ts || now };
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
    const data = await response.json();
    let metas = (data.metas || []).map(sanitizeMetaImages);

    // If current year has few items (early in the year), augment with previous year
    if (metas.length < 10 && skip === 0) {
      try {
        const prevUrl = `${BASE_URL}/catalog/${type}/year/genre=${currentYear - 1}.json`;
        const prevRes = await fetchWithRetry(prevUrl);
        const prevData = await prevRes.json();
        const prevMetas = (prevData.metas || []).map(sanitizeMetaImages);
        const existingIds = new Set(metas.map(m => m.id));
        prevMetas.forEach(pm => {
          if (!existingIds.has(pm.id)) metas.push(pm);
        });
      } catch (_) {}
    }
    return metas;
  }, forceRefresh);
  return result || [];
};

export const fetchNowPlaying = async (type = 'movie', forceRefresh = false) => {
  const key = `now_playing:${type}`;
  const result = await swrFetch(key, async () => {
    try {
      const endpoint = type === 'series' ? 'tv/on_the_air' : 'movie/now_playing';
      const tmdbRes = await fetchWithTimeout(
        `https://api.themoviedb.org/3/${endpoint}?api_key=4ef0d7355d9ffb5151e987764708ce96&page=1`,
        7000
      );
      const tmdbData = await tmdbRes.json();
      if (Array.isArray(tmdbData?.results) && tmdbData.results.length > 0) {
        return tmdbData.results.slice(0, 20).map(item => ({
          id: `tmdb:${item.id}`,
          tmdbId: item.id,
          name: item.title || item.name || 'Title',
          title: item.title || item.name || 'Title',
          poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : '',
          background: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}` : '',
          description: item.overview || '',
          year: (item.release_date || item.first_air_date || '').slice(0, 4),
          releaseInfo: (item.release_date || item.first_air_date || '').slice(0, 4),
          imdbRating: item.vote_average ? item.vote_average.toFixed(1) : undefined,
          type: type === 'series' ? 'series' : 'movie',
        }));
      }
    } catch (err) {
      console.warn('[cinemeta] TMDB now playing failed, fallback to new releases:', err?.message);
    }
    return fetchNewReleases(type, 0, forceRefresh);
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
    const data = await response.json();
    return (data.metas || []).map(sanitizeMetaImages);
  }, forceRefresh);
  return result || [];
};

export const searchMetas = async (type = 'movie', query) => {
  if (!query) return [];
  const key = `search:${type}:${query.trim().toLowerCase()}`;
  const result = await swrFetch(key, async () => {
    const response = await fetchWithRetry(
      `${BASE_URL}/catalog/${type}/top/search=${encodeURIComponent(query)}.json`
    );
    const data = await response.json();
    return (data.metas || []).map(sanitizeMetaImages);
  });
  return result || [];
};

export const fetchMetaDetail = async (type = 'movie', id) => {
  if (!id || typeof id !== 'string' || (!id.startsWith('tt') && !id.startsWith('tmdb:'))) {
    return null;
  }
  const key = `meta:${type}:${id}`;
  const result = await swrFetch(key, async () => {
    try {
      const response = await fetchWithRetry(`${BASE_URL}/meta/${type}/${id}.json`);
      const data = await response.json();
      let meta = data.meta ? sanitizeMetaImages(data.meta) : null;

      if (meta) {
        // Check if we need TMDB fallback for main show description or episode details
        const needsMainFallback = !meta.description || meta.description.includes('No description available');
        const needsEpisodeFallback = meta.videos && meta.videos.some(v => 
          !v.overview || 
          v.overview.trim() === '' || 
          v.overview.includes('No description available') ||
          v.title === 'TBA' ||
          v.name === 'TBA'
        );

        if (needsMainFallback || needsEpisodeFallback) {
          try {
            const tmdbRes = await fetchWithTimeout(`https://94c8cb9f702d-tmdb-addon.baby-beamup.club/meta/${type}/${id}.json`, 6000);
            const tmdbData = await tmdbRes.json();
            if (tmdbData?.meta) {
              if (needsMainFallback) {
                meta.description = tmdbData.meta.description || meta.description;
              }
              if (meta.videos && tmdbData.meta.videos) {
                meta.videos.forEach(v => {
                  const tmdbVideo = tmdbData.meta.videos.find(tv => tv.episode === v.episode && tv.season === v.season);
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
            console.warn('[cinemeta] TMDB metadata fallback failed:', err.message);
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


