import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';
import { getCached } from './cinemeta';

const STORAGE_KEY = '@adm_continue_watching_v1';
export const CONTINUE_WATCHING_CHANGED_EVENT = 'adm:continue-watching-changed';

const load = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let hasChanges = false;
    const sanitized = parsed.map((item) => {
      if (!item || typeof item !== 'object') return item;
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
  url,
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
}) => {
  if (!id && !url) return;
  try {
    const current = await load();
    const now = Date.now();

    const isSeries = mediaType === 'series' || (mediaType !== 'movie' && season !== undefined && episode !== undefined);
    const parsedSeason = isSeries && season !== undefined && season !== null ? Number(season) : undefined;
    const parsedEpisode = isSeries && episode !== undefined && episode !== null ? Number(episode) : undefined;
    const resolvedSeriesId = isSeries ? (seriesId || (id ? String(id).split(':')[0] : undefined)) : undefined;
    const baseMediaId = id ? String(id).split(':')[0] : url;
    const uniqueId = isSeries ? buildUniqueMediaId(id, parsedSeason, parsedEpisode) : String(baseMediaId);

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
              url: i.url,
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
        url,
        updatedAt: now,
      };
    }

    const securePoster = poster && /^http:\/\//i.test(poster) ? poster.replace(/^http:\/\//i, 'https://') : (poster || '');
    const secureBg = background && /^http:\/\//i.test(background) ? background.replace(/^http:\/\//i, 'https://') : (background || '');

    cleaned.unshift({
      id: uniqueId,
      url,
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
      meta: meta || undefined,
      episodes: Object.keys(existingEpisodes).length > 0 ? existingEpisodes : undefined,
      updatedAt: now,
    });

    await saveAll(cleaned);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (_) { }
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
  removeContinueItem,
  clearContinueList,
};
