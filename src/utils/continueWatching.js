import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import { getCached, fetchMetaDetail } from './cinemeta';
import { searchAllAddons, getInbuiltAddons, fetchStreamsFromAddon } from './addons';
import { extensionManager } from './ExtensionManager';

const STORAGE_KEY = '@adm_continue_watching_v1';
export const CONTINUE_WATCHING_CHANGED_EVENT = 'adm:continue-watching-changed';

const load = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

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

    if (hasChanges) {
      void saveAll(deduped);
    }
    return deduped;
  } catch (_) {
    return [];
  }
};

const saveAll = async (items) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch (_) { }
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

export const saveContinuePosition = async ({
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
  if (!id) return;
  try {
    const current = await load();
    const now = Date.now();

    const isSeries = mediaType === 'series' || (mediaType !== 'movie' && season !== undefined && episode !== undefined);
    const parsedSeason = isSeries && season !== undefined && season !== null ? Number(season) : undefined;
    const parsedEpisode = isSeries && episode !== undefined && episode !== null ? Number(episode) : undefined;
    const baseMediaId = id ? String(id).split(':')[0] : id;
    const resolvedSeriesId = isSeries ? (seriesId ? String(seriesId).split(':')[0] : baseMediaId) : undefined;
    const uniqueId = isSeries ? buildUniqueMediaId(baseMediaId, parsedSeason, parsedEpisode) : String(baseMediaId);

    const titleLower = (mediaTitle || title || '').toLowerCase().trim();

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
        const sameSeriesId = resolvedSeriesId && (i.seriesId === resolvedSeriesId || String(i.id).split(':')[0] === resolvedSeriesId || String(i.id).startsWith(resolvedSeriesId + ':'));
        const iTitleLower = (i.mediaTitle || i.title || '').toLowerCase().trim();
        const sameTitle = titleLower && iTitleLower && (titleLower === iTitleLower || iTitleLower.startsWith(titleLower) || titleLower.startsWith(iTitleLower));

        if (sameSeriesId || sameTitle) {
          if (i.episodes) existingEpisodes = { ...i.episodes, ...existingEpisodes };
          if (i.season !== undefined && i.episode !== undefined) {
            existingEpisodes[`${i.season}:${i.episode}`] = {
              position: i.position,
              duration: i.duration,
              updatedAt: i.updatedAt,
            };
          }
          return false; // Remove duplicate series tile!
        }
        return true;
      }

      // Movies: deduplicate identical titles or base ids
      if (!isSeries) {
        if (i.id === id || String(i.id).split(':')[0] === baseMediaId) {
          return false;
        }
        if (titleLower && (i.mediaTitle || i.title || '').toLowerCase().trim() === titleLower) {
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
};

export const resumeContinueWatchingItem = async (item, navigation, { onLoadingChange, onError } = {}) => {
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

    // 1. Resolve full meta if missing or shallow, or if series is missing full videos list
    let resolvedMeta = item.meta || null;
    const isSeriesMissingVideos = isSeries && (!resolvedMeta || !Array.isArray(resolvedMeta.videos) || resolvedMeta.videos.length === 0);
    if (!resolvedMeta || !resolvedMeta.name || !resolvedMeta.description || isSeriesMissingVideos) {
      try {
        const fetched = await fetchMetaDetail(streamType, mediaId);
        if (fetched) resolvedMeta = fetched;
      } catch (_) {}
    }

    const seriesVideos = (resolvedMeta && Array.isArray(resolvedMeta.videos) && resolvedMeta.videos.length > 0)
      ? resolvedMeta.videos
      : (Array.isArray(item?.meta?.videos) && item.meta.videos.length > 0)
        ? item.meta.videos
        : (Array.isArray(item?.episodeList) && item.episodeList.length > 0)
          ? item.episodeList
          : [];

    const finalMeta = {
      ...(typeof resolvedMeta === 'object' && resolvedMeta ? resolvedMeta : {}),
      ...(typeof item === 'object' && item ? item : {}),
      id: mediaId,
      name: resolvedMeta?.name || resolvedMeta?.title || item.title || item.mediaTitle || 'Media',
      type: streamType,
      poster: item.poster || resolvedMeta?.poster || '',
      background: item.background || resolvedMeta?.background || item.poster || '',
      ...(seriesVideos.length > 0 ? { videos: seriesVideos } : {}),
    };

    // 2. Fast check: If existing item.url is a local torrent gateway stream, prewarm and play directly
    if (item.url && typeof item.url === 'string' && item.url.includes('/api/stream?infoHash=')) {
      const safeUrl = item.url.replace(':8888', ':3045');
      fetch(safeUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
      onLoadingChange?.(false);
      navigation.navigate('Player', {
        url: safeUrl,
        title: item.title || finalMeta.name,
        mediaTitle: finalMeta.name || item.title,
        poster: item.poster || finalMeta.poster,
        background: item.background || item.poster || finalMeta.background,
        startTime: resumePosition,
        id: mediaId,
        season,
        episode,
        seriesId: isSeries ? mediaId : undefined,
        mediaType: streamType,
        meta: finalMeta,
        episodeList: seriesVideos,
        targetProvider: item.targetProvider || null,
        targetProviderName: item.targetProviderName || null,
        targetAddonId: item.targetAddonId || null,
        targetAddonName: item.targetAddonName || null,
        targetPostLink: item.targetPostLink || null,
        targetPostTitle: item.targetPostTitle || null,
        headers: item.headers || null,
      });
      return;
    }

    // 3. Fetch fresh stream in real-time
    let freshStreams = [];

    // 3a. Priority: Provider if user previously used one
    if (item.targetProvider) {
      try {
        const fetched = await extensionManager.getStreamForProvider(
          item.targetProvider,
          item.targetPostLink || null,
          { ...finalMeta, id: mediaId, targetProvider: item.targetProvider, targetPostLink: item.targetPostLink, targetPostTitle: item.targetPostTitle },
          streamType,
          season,
          episode
        );
        if (Array.isArray(fetched) && fetched.length > 0) {
          freshStreams = fetched;
        }
      } catch (err) {
        console.warn('[continueWatching] Provider stream fetch failed:', err?.message);
      }
    }

    // 2b. Priority: Addon if user previously used one
    if (freshStreams.length === 0 && (item.targetAddonId || item.targetAddonName)) {
      try {
        const storedAddons = await AsyncStorage.getItem('@adm_addons_v1');
        const addons = storedAddons ? JSON.parse(storedAddons) : [];
        const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
        const allAddons = [...(Array.isArray(addons) ? addons : []), ...(Array.isArray(inbuilt) ? inbuilt : [])];
        const foundAddon = allAddons.find(a => (item.targetAddonId && a.id === item.targetAddonId) || (item.targetAddonName && a.name === item.targetAddonName));
        if (foundAddon) {
          const fetched = await fetchStreamsFromAddon(foundAddon, streamType, mediaId, season, episode);
          if (Array.isArray(fetched) && fetched.length > 0) {
            freshStreams = fetched;
          }
        }
      } catch (err) {
        console.warn('[continueWatching] Addon stream fetch failed:', err?.message);
      }
    }

    // 2c. Query all active addons
    if (freshStreams.length === 0) {
      try {
        const storedAddons = await AsyncStorage.getItem('@adm_addons_v1');
        const addons = storedAddons ? JSON.parse(storedAddons) : [];
        const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
        const effectiveAddons = [...(Array.isArray(addons) ? addons : [])];
        (Array.isArray(inbuilt) ? inbuilt : []).forEach(ib => {
          if (!effectiveAddons.some(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url))) {
            effectiveAddons.push(ib);
          }
        });
        if (effectiveAddons.length > 0) {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 6000);
          const allStreams = await searchAllAddons(effectiveAddons, streamType, mediaId, season, episode, null, controller.signal);
          clearTimeout(timeout);
          if (Array.isArray(allStreams) && allStreams.length > 0) {
            freshStreams = allStreams;
          }
        }
      } catch (err) {
        console.warn('[continueWatching] searchAllAddons error:', err?.message);
      }
    }

    // 3. If fresh streams were found, launch Player directly with resume timestamp
    if (Array.isArray(freshStreams) && freshStreams.length > 0) {
      const topStream = freshStreams[0];
      let playableUrl = null;
      if (topStream.isTorrent && topStream.infoHash) {
        const storedHost = await AsyncStorage.getItem('@adm_gateway_host_v1');
        const host = storedHost || '127.0.0.1:3045';
        playableUrl = `http://${host}/api/stream?infoHash=${topStream.infoHash}${topStream.fileIdx !== undefined ? `&fileIdx=${topStream.fileIdx}` : ''}`;
        fetch(playableUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
      } else if (topStream.url || topStream.link) {
        playableUrl = topStream.url || topStream.link;
      }

      if (playableUrl) {
        onLoadingChange?.(false);
        navigation.navigate('Player', {
          url: playableUrl,
          title: item.title || finalMeta.name,
          mediaTitle: finalMeta.name || item.title,
          poster: item.poster || finalMeta.poster,
          background: item.background || item.poster || finalMeta.background,
          startTime: resumePosition,
          id: mediaId,
          season: season,
          episode: episode,
          mediaType: streamType,
          meta: finalMeta,
          episodeList: seriesVideos,
          availableStreams: freshStreams,
          targetProvider: item.targetProvider || null,
          targetProviderName: item.targetProviderName || null,
          targetAddonId: item.targetAddonId || null,
          targetAddonName: item.targetAddonName || null,
          targetPostLink: item.targetPostLink || null,
          targetPostTitle: item.targetPostTitle || null,
          headers: topStream.headers || null,
        });
        return;
      }
    }

    // 4. Fallback check: If item has a saved direct HTTP/HTTPS URL, attempt direct playback
    if (item.url && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) {
      const safeUrl = item.url.replace(':8888', ':3045');
      onLoadingChange?.(false);
      navigation.navigate('Player', {
        url: safeUrl,
        title: item.title || finalMeta.name,
        mediaTitle: finalMeta.name || item.title,
        poster: item.poster || finalMeta.poster,
        background: item.background || item.poster || finalMeta.background,
        startTime: resumePosition,
        id: mediaId,
        season,
        episode,
        seriesId: isSeries ? mediaId : undefined,
        mediaType: streamType,
        meta: finalMeta,
        episodeList: seriesVideos,
        targetProvider: item.targetProvider || null,
        targetProviderName: item.targetProviderName || null,
        targetAddonId: item.targetAddonId || null,
        targetAddonName: item.targetAddonName || null,
        targetPostLink: item.targetPostLink || null,
        targetPostTitle: item.targetPostTitle || null,
        headers: item.headers || null,
      });
      return;
    }

    // 5. Graceful Fallback: Open StreamListScreen with resumePosition preserved
    onLoadingChange?.(false);
    navigation.navigate('StreamList', {
      meta: finalMeta,
      streamType,
      id: mediaId,
      season,
      episode,
      targetProvider: item.targetProvider || null,
      targetProviderName: item.targetProviderName || null,
      targetPostLink: item.targetPostLink || null,
      targetPostTitle: item.targetPostTitle || null,
      resumePosition,
    });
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

export const removeContinueItem = async (id, season, episode) => {
  if (!id) return;
  try {
    const current = await load();
    const targetId = buildUniqueMediaId(id, season, episode);
    const baseId = String(id).split(':')[0];
    const filtered = current.filter((i) => {
      if (!i) return false;
      if (i.id === targetId || i.id === id) return false;
      if (season === undefined && episode === undefined) {
        if (String(i.id).split(':')[0] === baseId) return false;
      }
      if (i.seriesId === baseId || String(i.id).split(':')[0] === baseId) return false;
      return true;
    });
    await saveAll(filtered);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (_) { }
};

export const markWatched = async (id, season, episode) => {
  if (!id) return;
  await removeContinueItem(id, season, episode);
};

export const clearContinueList = async () => {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (_) { }
};

export default {
  getContinueList,
  getSavedProgress,
  buildUniqueMediaId,
  saveContinuePosition,
  resumeContinueWatchingItem,
  removeContinueItem,
  clearContinueList,
  markWatched,
};
