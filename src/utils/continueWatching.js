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

    if (hasChanges) {
      void saveAll(sanitized);
    }
    return sanitized;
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

    const targetId = buildUniqueMediaId(id, season, episode);
    const baseId = id ? String(id).split(':')[0] : null;

    // 1. Direct unique ID match or baseId match for movies
    if (targetId) {
      const exact = list.find((x) => x && (x.id === targetId || (season === undefined && episode === undefined && baseId && (x.id === baseId || String(x.id).split(':')[0] === baseId))));
      if (exact) return exact;
    }

    // 2. Series episode match by season and episode
    if (id && season !== undefined && episode !== undefined) {
      const s = Number(season);
      const e = Number(episode);
      const epMatch = list.find((x) => {
        if (!x) return false;
        if (x.id === `${baseId}:${s}:${e}`) return true;
        if (x.seriesId === baseId && Number(x.season) === s && Number(x.episode) === e) return true;
        return false;
      });
      if (epMatch) return epMatch;
    }

    // 3. Content match by MEDIA title (cross-stream resume). The same
    // movie/episode can be played from any provider stream — stream URLs and
    // even content ids (tt-id vs tmdb-id) differ between plays, so the
    // stable media title is the content key. Episodes additionally require
    // the same season + episode; movies must not match series entries.
    if (title) {
      const contentTitle = String(title).toLowerCase().trim();
      if (contentTitle) {
        const contentMatch = list.find((x) => {
          if (!x) return false;
          const entryTitle = String(x.mediaTitle || x.title || '').toLowerCase().trim();
          if (!entryTitle || entryTitle !== contentTitle) return false;
          if (season !== undefined && season !== null && episode !== undefined && episode !== null) {
            return Number(x.season) === Number(season) && Number(x.episode) === Number(episode);
          }
          return x.season === undefined || x.season === null;
        });
        if (contentMatch) return contentMatch;
      }
    }

    // 4. Fallback matching by URL
    if (url) {
      const urlMatch = list.find((x) => x && x.url === url);
      if (urlMatch) return urlMatch;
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

    const titleLower = (title || mediaTitle || '').toLowerCase().trim();

    // Clean existing entries:
    // - Always remove matching uniqueId
    // - For TV series: do NOT wipe other episodes of the same series! Only remove matching episode.
    // - For movies: deduplicate by title or base id if it was played with another stream link or had old :1:1 id.
    const cleaned = current.filter((i) => {
      if (!i) return false;
      if (i.id === uniqueId) return false;

      if (isSeries && resolvedSeriesId && parsedSeason !== undefined && parsedEpisode !== undefined) {
        if (
          (i.seriesId === resolvedSeriesId || String(i.id).startsWith(resolvedSeriesId + ':')) &&
          Number(i.season) === parsedSeason &&
          Number(i.episode) === parsedEpisode
        ) {
          return false;
        }
        return true;
      }

      // Movies: deduplicate identical titles or base ids
      if (!isSeries) {
        if (i.id === id || String(i.id).split(':')[0] === baseMediaId) {
          return false;
        }
        if (titleLower && (i.title || i.mediaTitle || '').toLowerCase().trim() === titleLower) {
          return false;
        }
      }
      return true;
    });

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
