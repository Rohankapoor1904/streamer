import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import { getCached } from './cinemeta';

const STORAGE_KEY = '@adm_continue_watching_v1';
export const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
export const DEFAULT_GATEWAY_HOST = '127.0.0.1:3045';
export const CONTINUE_WATCHING_CHANGED_EVENT = 'adm:continue-watching-changed';
export const WATCHED_CHANGED_EVENT = 'adm:watched-changed';

let writeQueue = Promise.resolve();

const enqueueWrite = (task) => {
  const run = writeQueue.then(() => task());
  writeQueue = run.catch(() => {});
  return run;
};

const saveAll = async (items) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 30)));
  } catch (_) { }
};

const readAndSanitize = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return { items: [], hasChanges: false };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { items: [], hasChanges: false };

    let hasChanges = false;
    const sanitized = parsed.map((rawItem) => {
      if (!rawItem || typeof rawItem !== 'object') return rawItem;
      const item = { ...rawItem };

      // Migrate any legacy 8888 port to 3045 embedded gateway
      if (item.url && typeof item.url === 'string' && item.url.includes(':8888')) {
        hasChanges = true;
        item.url = item.url.replace(':8888', ':3045');
      }

      // If item has bloated meta (with videos list/synopsis), prune heavy nested arrays while preserving provider/addon info
      if (item.meta && typeof item.meta === 'object' && (item.meta.videos || item.meta.episodes)) {
        hasChanges = true;
        const pruned = { ...item.meta };
        delete pruned.videos;
        delete pruned.episodes;
        item.meta = pruned;
      }

      // If item is explicitly a movie, ensure season and episode are stripped and id is cleaned
      if (item.mediaType === 'movie') {
        if (item.season !== undefined || item.episode !== undefined || (item.id && String(item.id).includes(':'))) {
          hasChanges = true;
          return {
            ...item,
            id: item.id ? String(item.id).split(':')[0] : item.id,
            season: undefined,
            episode: undefined,
            seriesId: undefined,
            mediaType: 'movie',
          };
        }
      } else if (item.mediaType === 'series' && Number(item.season) === 1 && Number(item.episode) === 1) {
        const baseId = item.id ? String(item.id).split(':')[0] : null;
        if (baseId && typeof getCached === 'function' && getCached(`meta:movie:${baseId}`)) {
          hasChanges = true;
          return {
            ...item,
            id: baseId,
            season: undefined,
            episode: undefined,
            seriesId: undefined,
            mediaType: 'movie',
          };
        }
      }
      return item;
    });

    // Deduplicate series entries so ONLY ONE tile exists per series (where the user left off).
    // The items in storage are sorted newest-first (updatedAt descending), so the first
    // item encountered for any given series is the latest episode the user watched.
    const seenSeries = new Set();
    const deduped = [];
    for (const item of sanitized) {
      if (!item || typeof item !== 'object') continue;
      const isItemSeries = item.mediaType === 'series' || (item.mediaType !== 'movie' && item.season !== undefined && item.episode !== undefined);
      if (isItemSeries) {
        const seriesKey = item.seriesId || (item.id ? String(item.id).split(':')[0] : null) || (item.mediaTitle || item.title || '').toLowerCase().trim();
        if (seriesKey) {
          if (seenSeries.has(seriesKey)) {
            hasChanges = true;
            // Merge episode progress into the existing kept series item so progress isn't lost
            const kept = deduped.find(d => {
              const kKey = d.seriesId || (d.id ? String(d.id).split(':')[0] : null) || (d.mediaTitle || d.title || '').toLowerCase().trim();
              return kKey === seriesKey;
            });
            if (kept && item.season !== undefined && item.episode !== undefined) {
              kept.episodes = kept.episodes || {};
              const epKey = `${item.season}:${item.episode}`;
              if (!kept.episodes[epKey]) {
                kept.episodes[epKey] = {
                  position: item.position,
                  duration: item.duration,
                  url: item.url,
                  updatedAt: item.updatedAt,
                };
              }
            }
            continue; // Skip duplicate series tile!
          }
          seenSeries.add(seriesKey);
        }
      }
      deduped.push(item);
    }

    return { items: deduped, hasChanges };
  } catch (_) {
    return { items: [], hasChanges: false };
  }
};

const load = async () => {
  const { items, hasChanges } = await readAndSanitize();
  if (hasChanges) {
    return enqueueWrite(async () => {
      const latest = await readAndSanitize();
      if (latest.hasChanges) {
        await saveAll(latest.items);
      }
      return latest.items;
    });
  }
  return items;
};

export const getContinueList = async () => load();

export const buildUniqueMediaId = (id, season, episode) => {
  if (!id) return '';
  if (season !== undefined && episode !== undefined && season !== null && episode !== null) {
    const s = Number(season);
    const e = Number(episode);
    if (!isNaN(s) && !isNaN(e)) {
      const baseId = String(id).split(':')[0];
      return `${baseId}:${s}:${e}`;
    }
  }
  return String(id);
};

export const getSavedProgress = async ({ id, season, episode, url, title } = {}) => {
  try {
    const list = await load();
    if (!list || list.length === 0) return null;

    const hasSeasonEp = season !== undefined && season !== null && episode !== undefined && episode !== null;
    const s = hasSeasonEp ? Number(season) : undefined;
    const e = hasSeasonEp ? Number(episode) : undefined;

    const targetId = buildUniqueMediaId(id, season, episode);
    const baseId = id ? String(id).split(':')[0] : null;

    // Helper to safely extract episode matching progress from an item
    const extractEpisodeProgress = (item) => {
      if (!item) return null;
      if (hasSeasonEp) {
        if (Number(item.season) === s && Number(item.episode) === e) {
          return item;
        }
        if (item.episodes && item.episodes[`${s}:${e}`]) {
          const sub = item.episodes[`${s}:${e}`];
          return {
            ...item,
            id: `${baseId || item.seriesId || String(item.id).split(':')[0]}:${s}:${e}`,
            season: s,
            episode: e,
            position: sub.position,
            duration: sub.duration,
            url: sub.url || item.url,
          };
        }
        return null;
      }
      return item;
    };

    // 1. Direct unique ID match or baseId match for movies
    if (targetId) {
      const exact = list.find((x) => x && (x.id === targetId || (!hasSeasonEp && baseId && (x.id === baseId || String(x.id).split(':')[0] === baseId))));
      if (exact) {
        const res = extractEpisodeProgress(exact);
        if (res) return res;
      }
    }

    // 2. Series episode match by season and episode (including sub-episodes progress map)
    if (id && hasSeasonEp) {
      const epMatch = list.find((x) => {
        if (!x) return false;
        if (x.id === `${baseId}:${s}:${e}`) return true;
        if (x.seriesId === baseId || String(x.id).split(':')[0] === baseId) {
          if (Number(x.season) === s && Number(x.episode) === e) return true;
          if (x.episodes && x.episodes[`${s}:${e}`]) return true;
        }
        return false;
      });
      if (epMatch) {
        const res = extractEpisodeProgress(epMatch);
        if (res) return res;
      }
    }

    // 3. Content match by MEDIA title (cross-stream resume).
    if (title) {
      const contentTitle = String(title).toLowerCase().trim();
      if (contentTitle) {
        const contentMatch = list.find((x) => {
          if (!x) return false;
          const entryTitle = String(x.mediaTitle || x.title || '').toLowerCase().trim();
          if (!entryTitle || entryTitle !== contentTitle) return false;
          if (hasSeasonEp) {
            if (Number(x.season) === s && Number(x.episode) === e) return true;
            if (x.episodes && x.episodes[`${s}:${e}`]) return true;
            return false;
          }
          return x.season === undefined || x.season === null;
        });
        if (contentMatch) {
          const res = extractEpisodeProgress(contentMatch);
          if (res) return res;
        }
      }
    }

    // 4. Fallback matching by URL
    if (url) {
      const urlMatch = list.find((x) => {
        if (!x || x.url !== url) return false;
        if (hasSeasonEp) {
          return (Number(x.season) === s && Number(x.episode) === e) || Boolean(x.episodes && x.episodes[`${s}:${e}`]);
        }
        return true;
      });
      if (urlMatch) {
        const res = extractEpisodeProgress(urlMatch);
        if (res) return res;
      }
    }

    return null;
  } catch (_) {
    return null;
  }
};

export const saveContinuePosition = ({
  id,
  url = '',
  title,
  mediaTitle = '',
  poster = '',
  background = '',
  position = 0,
  duration = 0,
  season,
  episode,
  mediaType,
  seriesId,
  quality,
  server,
  targetProvider,
  targetProviderName,
  targetAddonId,
  targetAddonName,
  targetPostLink,
  targetPostTitle,
  headers,
  meta,
  silent = false,
}) => {
  if (!id) return Promise.resolve();
  return enqueueWrite(async () => {
    try {
      const { items: current } = await readAndSanitize();
      const now = Date.now();

    const isSeries = mediaType === 'series' || (mediaType !== 'movie' && season !== undefined && episode !== undefined);
    const parsedSeason = isSeries && season !== undefined && season !== null ? Number(season) : undefined;
    const parsedEpisode = isSeries && episode !== undefined && episode !== null ? Number(episode) : undefined;
    const baseMediaId = id ? String(id).split(':')[0] : id;
    const resolvedSeriesId = isSeries ? (seriesId ? String(seriesId).split(':')[0] : baseMediaId) : undefined;
    const uniqueId = isSeries ? buildUniqueMediaId(baseMediaId, parsedSeason, parsedEpisode) : String(baseMediaId);

    const normalizeTitle = (val) => String(val || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const titleLower = normalizeTitle(mediaTitle || title);

    // Preserve previous episode history map
    let existingEpisodes = {};

    // Clean existing entries:
    // - For TV series: Remove ANY entry of the same series so ONLY ONE single tile is shown (where user left off)
    // - For movies: deduplicate identical titles or base ids
    const cleaned = current.filter((i) => {
      if (!i) return false;
      if (i.id === uniqueId) {
        if (i.episodes) existingEpisodes = { ...i.episodes, ...existingEpisodes };
        return false;
      }

      if (isSeries) {
        const sameSeriesId = Boolean(
          resolvedSeriesId &&
          (i.seriesId === resolvedSeriesId ||
            String(i.id).split(':')[0] === resolvedSeriesId ||
            String(i.id).startsWith(resolvedSeriesId + ':'))
        );
        const iIsSeries = i.mediaType === 'series' || (i.mediaType !== 'movie' && i.season !== undefined && i.episode !== undefined);
        const iTitleLower = normalizeTitle(i.mediaTitle || i.title);
        const sameTitle = Boolean(iIsSeries && titleLower && iTitleLower && titleLower === iTitleLower);

        if (sameSeriesId || sameTitle) {
          if (i.episodes) existingEpisodes = { ...i.episodes, ...existingEpisodes };
          if (i.season !== undefined && i.episode !== undefined) {
            existingEpisodes[`${i.season}:${i.episode}`] = {
              position: i.position,
              duration: i.duration,
              quality: i.quality,
              server: i.server,
              updatedAt: i.updatedAt,
            };
          }
          return false; // Remove duplicate series tile!
        }
        return true;
      }

      // Movies: deduplicate identical titles or base ids
      if (!isSeries) {
        const iIsSeries = i.mediaType === 'series' || (i.mediaType !== 'movie' && i.season !== undefined && i.episode !== undefined);
        if (i.id === id || (!iIsSeries && String(i.id).split(':')[0] === baseMediaId)) {
          return false;
        }
        if (!iIsSeries && titleLower && normalizeTitle(i.mediaTitle || i.title) === titleLower) {
          return false;
        }
      }
      return true;
    });

    if (isSeries && parsedSeason !== undefined && parsedEpisode !== undefined) {
      existingEpisodes[`${parsedSeason}:${parsedEpisode}`] = {
        position: Math.max(0, Number(position) || 0),
        duration: Math.max(0, Number(duration) || 0),
        url: url || undefined,
        quality: quality || undefined,
        server: server || undefined,
        updatedAt: now,
      };
    }

    const securePoster = poster && /^http:\/\//i.test(poster) ? poster.replace(/^http:\/\//i, 'https://') : (poster || '');
    const secureBg = background && /^http:\/\//i.test(background) ? background.replace(/^http:\/\//i, 'https://') : (background || '');

    // Prune heavy meta object (e.g. hundreds of videos/episodes) to prevent massive JSON serialization lag
    // while preserving all provider, addon, and stream resolution properties
    let sanitizedMeta = undefined;
    if (meta && typeof meta === 'object') {
      sanitizedMeta = { ...meta };
      delete sanitizedMeta.videos;
      delete sanitizedMeta.episodes;
    }

    cleaned.unshift({
      id: uniqueId,
      mediaId: String(baseMediaId),
      url: url || undefined,
      title: title || mediaTitle || '',
      mediaTitle: mediaTitle || title || '',
      poster: securePoster,
      background: secureBg,
      position: Math.max(0, Number(position) || 0),
      duration: Math.max(0, Number(duration) || 0),
      season: parsedSeason,
      episode: parsedEpisode,
      seriesId: resolvedSeriesId,
      mediaType: isSeries ? 'series' : 'movie',
      quality: quality || undefined,
      server: server || undefined,
      targetProvider: targetProvider || undefined,
      targetProviderName: targetProviderName || undefined,
      targetAddonId: targetAddonId || undefined,
      targetAddonName: targetAddonName || undefined,
      targetPostLink: targetPostLink || undefined,
      targetPostTitle: targetPostTitle || undefined,
      headers: headers || undefined,
      meta: sanitizedMeta,
      episodes: Object.keys(existingEpisodes).length > 0 ? existingEpisodes : undefined,
      updatedAt: now,
    });

      await saveAll(cleaned);
      if (!silent) {
        DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
      }
    } catch (_) { }
  });
};

export const resumeContinueWatchingItem = async (item, navigation, { onLoadingChange, onError, customFetchStreams } = {}) => {
  if (!item) return;
  try {
    onLoadingChange?.(true);

    const parts = String(item.id || '').split(':');
    const isSeries = item.mediaType === 'series' || (item.season !== undefined && item.episode !== undefined) || parts.length > 1;
    const rawId = item.seriesId || item.mediaId || (parts.length > 0 ? parts[0] : item.id);
    const mediaId = rawId ? String(rawId).split(':')[0] : item.id;
    const season = item.season !== undefined && item.season !== null ? Number(item.season) : (parts.length > 1 ? Number(parts[1]) : undefined);
    const episode = item.episode !== undefined && item.episode !== null ? Number(item.episode) : (parts.length > 2 ? Number(parts[2]) : undefined);
    const streamType = isSeries ? 'series' : 'movie';
    const resumePosition = Math.max(0, Number(item.position) || 0);

    const baseMeta = {
      ...(typeof item.meta === 'object' && item.meta ? item.meta : {}),
      id: mediaId,
      name: item.title || item.mediaTitle || item.meta?.name || 'Media',
      type: streamType,
      poster: item.poster || item.meta?.poster || '',
      background: item.background || item.meta?.background || item.poster || '',
      ...(Array.isArray(item.meta?.videos) && item.meta.videos.length > 0 ? { videos: item.meta.videos } : {}),
    };

    // If customFetchStreams is provided (e.g. in tests or explicit provider overrides), resolve stream
    if (typeof customFetchStreams === 'function') {
      const streams = await customFetchStreams();
      if (Array.isArray(streams) && streams.length > 0) {
        let bestStream = null;
        if (item.quality) {
          bestStream = streams.find(s => s.quality === item.quality);
        }
        if (!bestStream) {
          const QUALITY_SCORES = { '4k': 2160, '2160p': 2160, '1440p': 1440, '1080p': 1080, '720p': 720, '480p': 480, '360p': 360 };
          const getScore = (q) => QUALITY_SCORES[String(q || '').toLowerCase()] || 0;
          const sorted = [...streams].sort((a, b) => getScore(b.quality) - getScore(a.quality));
          bestStream = sorted[0];
        }
        if (bestStream) {
          const streamUrl = bestStream.url ? bestStream.url.replace(':8888', ':3045') : '';
          onLoadingChange?.(false);
          navigation.navigate('Player', {
            url: streamUrl,
            stream: bestStream,
            selectedStream: bestStream,
            quality: bestStream.quality || undefined,
            title: item.title || baseMeta.name,
            mediaTitle: baseMeta.name || item.title,
            poster: item.poster || baseMeta.poster,
            background: item.background || item.poster || baseMeta.background,
            startTime: resumePosition,
            id: mediaId,
            season,
            episode,
            seriesId: isSeries ? mediaId : undefined,
            mediaType: streamType,
            meta: baseMeta,
            episodeList: baseMeta.videos || [],
            targetProvider: item.targetProvider || null,
            targetProviderName: item.targetProviderName || null,
            targetAddonId: item.targetAddonId || null,
            targetAddonName: item.targetAddonName || null,
            targetPostLink: item.targetPostLink || null,
            targetPostTitle: item.targetPostTitle || null,
            headers: bestStream.behaviorHints?.proxyHeaders?.request || item.headers || null,
          });
          return;
        }
      }
    }

    // 1. FAST PATH: If existing item.url is present, launch Player IMMEDIATELY!
    // No waiting for network metadata or stream searches on DiscoverScreen!
    if (item.url && typeof item.url === 'string' && item.url.trim().length > 0) {
      const safeUrl = item.url.replace(':8888', ':3045');
      if (safeUrl.includes('/api/stream?infoHash=') || safeUrl.includes('/api/stream')) {
        fetch(safeUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
      }
      onLoadingChange?.(false);
      navigation.navigate('Player', {
        url: safeUrl,
        title: item.title || baseMeta.name,
        mediaTitle: baseMeta.name || item.title,
        poster: item.poster || baseMeta.poster,
        background: item.background || item.poster || baseMeta.background,
        startTime: resumePosition,
        id: mediaId,
        season,
        episode,
        seriesId: isSeries ? mediaId : undefined,
        mediaType: streamType,
        meta: baseMeta,
        episodeList: baseMeta.videos || [],
        targetProvider: item.targetProvider || null,
        targetProviderName: item.targetProviderName || null,
        targetAddonId: item.targetAddonId || null,
        targetAddonName: item.targetAddonName || null,
        targetPostLink: item.targetPostLink || null,
        targetPostTitle: item.targetPostTitle || null,
        headers: item.headers || null,
        // Remembered resolution + server so the player (and any stream refresh /
        // next episode) continues on the same choice instead of the first stream.
        quality: item.quality || undefined,
        server: item.server || undefined,
        selectedStream: (item.quality || item.server) ? {
          quality: item.quality || undefined,
          server: item.server || undefined,
          addonName: item.targetProviderName || item.targetAddonName || undefined,
          addonId: item.targetAddonId || (item.targetProvider ? `provider.${item.targetProvider}` : undefined),
        } : undefined,
      });
      return;
    }

    // 2. IMMEDIATE PLAYER HANDOFF: If URL is missing, navigate directly to PlayerScreen!
    // PlayerScreen has built-in stream resolution (refreshCurrentStream) and displays
    // the full cinematic loading backdrop instead of stranding the user on the card.
    onLoadingChange?.(false);
    navigation.navigate('Player', {
      url: null,
      title: item.title || baseMeta.name,
      mediaTitle: baseMeta.name || item.title,
      poster: item.poster || baseMeta.poster,
      background: item.background || item.poster || baseMeta.background,
      startTime: resumePosition,
      id: mediaId,
      season,
      episode,
      seriesId: isSeries ? mediaId : undefined,
      mediaType: streamType,
      meta: baseMeta,
      episodeList: baseMeta.videos || [],
      targetProvider: item.targetProvider || null,
      targetProviderName: item.targetProviderName || null,
      targetAddonId: item.targetAddonId || null,
      targetAddonName: item.targetAddonName || null,
      targetPostLink: item.targetPostLink || null,
      targetPostTitle: item.targetPostTitle || null,
      headers: item.headers || null,
      quality: item.quality || undefined,
      server: item.server || undefined,
      selectedStream: (item.quality || item.server) ? {
        quality: item.quality || undefined,
        server: item.server || undefined,
        addonName: item.targetProviderName || item.targetAddonName || undefined,
        addonId: item.targetAddonId || (item.targetProvider ? `provider.${item.targetProvider}` : undefined),
      } : undefined,
    });
    return;
  } catch (err) {
    console.error('[continueWatching] resumeContinueWatchingItem error:', err);
    onLoadingChange?.(false);
    onError?.(err);
    navigation.navigate('StreamList', {
      meta: item.meta || { id: item.id, name: item.title, poster: item.poster, type: item.mediaType },
      streamType: item.mediaType || 'movie',
      id: item.id?.split(':')[0] || item.id,
      season: item.season,
      episode: item.episode,
      resumePosition: item.position || 0,
    });
  }
};

const removeContinueItemInternal = async (id, season, episode) => {
  if (!id) return;
  try {
    const { items: current } = await readAndSanitize();
    const hasSeasonEp =
      season !== undefined &&
      season !== null &&
      episode !== undefined &&
      episode !== null &&
      !Number.isNaN(Number(season)) &&
      !Number.isNaN(Number(episode));
    const s = hasSeasonEp ? Number(season) : undefined;
    const e = hasSeasonEp ? Number(episode) : undefined;
    const targetId = buildUniqueMediaId(id, season, episode);
    const baseId = String(id).split(':')[0];

    const filtered = [];
    for (const i of current) {
      if (!i) continue;
      if (i.id === targetId || (!hasSeasonEp && i.id === id)) {
        continue;
      }
      const iBaseId = String(i.id || '').split(':')[0];
      const belongsToSeries = i.seriesId === baseId || iBaseId === baseId;
      if (hasSeasonEp) {
        if (belongsToSeries && Number(i.season) === s && Number(i.episode) === e) {
          continue;
        }
        if (belongsToSeries && i.episodes && i.episodes[`${s}:${e}`]) {
          const nextEpisodes = { ...i.episodes };
          delete nextEpisodes[`${s}:${e}`];
          filtered.push({
            ...i,
            episodes: Object.keys(nextEpisodes).length > 0 ? nextEpisodes : undefined,
          });
          continue;
        }
        filtered.push(i);
      } else if (!belongsToSeries) {
        filtered.push(i);
      }
    }
    await saveAll(filtered);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (_) { }
};

export const removeContinueItem = (id, season, episode) => {
  if (!id) return Promise.resolve();
  return enqueueWrite(() => removeContinueItemInternal(id, season, episode));
};

const markWatchedInternal = async (id, season, episode) => {
  if (!id) return;
  try {
    await removeContinueItemInternal(id, season, episode);
    const baseId = String(id).split(':')[0];
    if (baseId) {
      const watchedKey = `@adm_watched_${baseId}`;
      const watchedStr = await AsyncStorage.getItem(watchedKey);
      const watched = watchedStr ? JSON.parse(watchedStr) : {};
      if (season !== undefined && episode !== undefined && season !== null && episode !== null) {
        watched[`${season}:${episode}`] = true;
      } else {
        watched['movie'] = true;
      }
      await AsyncStorage.setItem(watchedKey, JSON.stringify(watched));
      DeviceEventEmitter.emit(WATCHED_CHANGED_EVENT, {
        id: baseId,
        baseId,
        season,
        episode,
        videoId: (season !== undefined && episode !== undefined && season !== null && episode !== null) ? `${season}:${episode}` : 'movie',
        watched: true,
      });
    }
  } catch (_) { }
};

export const markWatched = (id, season, episode) => {
  if (!id) return Promise.resolve();
  return enqueueWrite(() => markWatchedInternal(id, season, episode));
};

const unmarkWatchedInternal = async (id, season, episode) => {
  if (!id) return;
  try {
    const baseId = String(id).split(':')[0];
    if (baseId) {
      const watchedKey = `@adm_watched_${baseId}`;
      const watchedStr = await AsyncStorage.getItem(watchedKey);
      if (watchedStr) {
        const watched = JSON.parse(watchedStr);
        if (season !== undefined && episode !== undefined && season !== null && episode !== null) {
          delete watched[`${season}:${episode}`];
        } else {
          delete watched['movie'];
        }
        await AsyncStorage.setItem(watchedKey, JSON.stringify(watched));
        DeviceEventEmitter.emit(WATCHED_CHANGED_EVENT, {
          id: baseId,
          baseId,
          season,
          episode,
          videoId: (season !== undefined && episode !== undefined && season !== null && episode !== null) ? `${season}:${episode}` : 'movie',
          watched: false,
        });
      }
    }
  } catch (_) { }
};

export const unmarkWatched = (id, season, episode) => {
  if (!id) return Promise.resolve();
  return enqueueWrite(() => unmarkWatchedInternal(id, season, episode));
};

const advanceContinueEpisodeInternal = async ({
  id,
  finishedSeason,
  finishedEpisode,
  nextEpisode,
  title,
  poster,
  background,
  mediaType = 'series',
  meta,
}) => {
  if (!id) return;
  const baseId = String(id).split(':')[0];
  try {
    // 1. Mark the finished episode watched without deleting the series tile when next exists
    if (baseId && finishedSeason !== undefined && finishedEpisode !== undefined && finishedSeason !== null && finishedEpisode !== null) {
      const watchedKey = `@adm_watched_${baseId}`;
      const watchedStr = await AsyncStorage.getItem(watchedKey);
      const watched = watchedStr ? JSON.parse(watchedStr) : {};
      watched[`${finishedSeason}:${finishedEpisode}`] = true;
      await AsyncStorage.setItem(watchedKey, JSON.stringify(watched));
      DeviceEventEmitter.emit(WATCHED_CHANGED_EVENT, {
        id: baseId,
        baseId,
        season: finishedSeason,
        episode: finishedEpisode,
        videoId: `${finishedSeason}:${finishedEpisode}`,
        watched: true,
      });
    }

    if (!nextEpisode || mediaType === 'movie') {
      await removeContinueItemInternal(id, finishedSeason, finishedEpisode);
      if (!nextEpisode && mediaType === 'movie') {
        await markWatchedInternal(id);
      }
      return;
    }

    const nextS = Number(nextEpisode.season ?? finishedSeason ?? 1);
    const nextE = Number(nextEpisode.episodeNumber ?? nextEpisode.episode ?? 1);
    const nextEpTitle = nextEpisode.title || nextEpisode.name || `Episode ${nextE}`;
    const { items: current } = await readAndSanitize();
    const matchIdx = current.findIndex((i) => {
      if (!i) return false;
      const itemBase = i.seriesId || (i.id ? String(i.id).split(':')[0] : null);
      return itemBase === baseId;
    });
    const prevEntry = matchIdx >= 0 ? current[matchIdx] : null;
    const savedNextEp = prevEntry?.episodes?.[`${nextS}:${nextE}`];
    const nextPos = savedNextEp && Number.isFinite(savedNextEp.position) ? savedNextEp.position : 0;
    const nextDur = savedNextEp && Number.isFinite(savedNextEp.duration) ? savedNextEp.duration : 0;
    let sanitizedMeta = prevEntry?.meta || undefined;
    if (meta && typeof meta === 'object') {
      sanitizedMeta = { ...meta };
      delete sanitizedMeta.videos;
      delete sanitizedMeta.episodes;
    }

    const updatedItem = {
      ...(prevEntry || {}),
      id: buildUniqueMediaId(baseId, nextS, nextE),
      seriesId: baseId,
      mediaType: 'series',
      season: nextS,
      episode: nextE,
      title: `${title || prevEntry?.mediaTitle || 'Series'} • S${nextS}E${nextE}`,
      mediaTitle: title || prevEntry?.mediaTitle || prevEntry?.title || 'Series',
      episodeTitle: nextEpTitle,
      poster: nextEpisode.thumbnail || nextEpisode.still_path || poster || prevEntry?.poster || '',
      background: background || prevEntry?.background || '',
      position: nextPos,
      duration: nextDur,
      updatedAt: Date.now(),
      meta: sanitizedMeta,
      // Clear finished episode's stream URL so resuming next episode resolves its own streams
      url: savedNextEp?.url || '',
    };

    const remaining = current.filter((_, idx) => idx !== matchIdx);
    const nextList = [updatedItem, ...remaining].slice(0, 40);
    await saveAll(nextList);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (e) {
    console.warn('[continueWatching] advanceContinueEpisode error:', e?.message || e);
  }
};

export const advanceContinueEpisode = (params) => {
  if (!params || !params.id) return Promise.resolve();
  return enqueueWrite(() => advanceContinueEpisodeInternal(params));
};

export const clearContinueList = () =>
  enqueueWrite(async () => {
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
      DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
    } catch (_) { }
  });

export default {
  getContinueList,
  getSavedProgress,
  buildUniqueMediaId,
  saveContinuePosition,
  resumeContinueWatchingItem,
  removeContinueItem,
  advanceContinueEpisode,
  clearContinueList,
  markWatched,
  unmarkWatched,
};
