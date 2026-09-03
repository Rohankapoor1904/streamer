import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

const STORAGE_KEY = '@adm_continue_watching_v1';
export const CONTINUE_WATCHING_CHANGED_EVENT = 'adm:continue-watching-changed';

const load = async () => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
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

    // 1. Direct unique ID match
    if (targetId) {
      const exact = list.find((x) => x && x.id === targetId);
      if (exact) return exact;
    }

    // 2. Series episode match by season and episode
    if (id && season !== undefined && episode !== undefined) {
      const s = Number(season);
      const e = Number(episode);
      const baseId = String(id).split(':')[0];
      const epMatch = list.find((x) => {
        if (!x) return false;
        if (x.id === `${baseId}:${s}:${e}`) return true;
        if (x.seriesId === baseId && Number(x.season) === s && Number(x.episode) === e) return true;
        return false;
      });
      if (epMatch) return epMatch;
    }

    // 3. Fallback matching by URL
    if (url) {
      const urlMatch = list.find((x) => x && x.url === url);
      if (urlMatch) return urlMatch;
    }

    // 4. Fallback matching by clean movie title (only when not a series episode)
    if (title && (season === undefined || episode === undefined)) {
      const titleLower = String(title).toLowerCase().trim();
      const titleMatch = list.find((x) => {
        if (!x || x.season !== undefined || x.episode !== undefined) return false;
        return (x.title || '').toLowerCase().trim() === titleLower;
      });
      if (titleMatch) return titleMatch;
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

    const isSeries = mediaType === 'series' || (season !== undefined && episode !== undefined);
    const parsedSeason = season !== undefined && season !== null ? Number(season) : undefined;
    const parsedEpisode = episode !== undefined && episode !== null ? Number(episode) : undefined;
    const resolvedSeriesId = seriesId || (isSeries && id ? String(id).split(':')[0] : undefined);
    const uniqueId = buildUniqueMediaId(id, parsedSeason, parsedEpisode);

    const titleLower = (title || mediaTitle || '').toLowerCase().trim();

    // Clean existing entries:
    // - Always remove matching uniqueId
    // - For TV series: do NOT wipe other episodes of the same series! Only remove matching episode.
    // - For movies: deduplicate by title if it was played with another stream link.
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

      // Movies: deduplicate identical titles
      if (!isSeries && i.season === undefined && i.episode === undefined) {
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
    const filtered = current.filter((i) => {
      if (!i) return false;
      if (i.id === targetId || i.id === id) return false;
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
