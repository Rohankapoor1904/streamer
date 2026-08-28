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
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch (_) { }
};

export const getContinueList = async () => load();

export const saveContinuePosition = async ({ id, url, title, poster = '', background = '', position = 0, duration = 0 }) => {
  if (!id || !url) return;
  try {
    const current = await load();
    const now = Date.now();
    const titleLower = (title || '').toLowerCase().trim();
    // Remove any existing entry with matching id OR matching title (case-insensitive).
    // This prevents duplicate cards when the same movie/series is played from
    // different stream links (each link generates a different url-based id).
    const cleaned = current.filter((i) => {
      if (i.id === id) return false;
      if (titleLower && (i.title || '').toLowerCase().trim() === titleLower) return false;
      return true;
    });
    const securePoster = poster && /^http:\/\//i.test(poster) ? poster.replace(/^http:\/\//i, 'https://') : (poster || '');
    const secureBg = background && /^http:\/\//i.test(background) ? background.replace(/^http:\/\//i, 'https://') : (background || '');
    cleaned.unshift({ id, url, title: title || '', poster: securePoster, background: secureBg, position: Number(position) || 0, duration: Number(duration) || 0, updatedAt: now });
    await saveAll(cleaned);
    DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
  } catch (_) { }
};

export const removeContinueItem = async (id) => {
  if (!id) return;
  try {
    const current = await load();
    const filtered = current.filter((i) => i.id !== id);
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
  saveContinuePosition,
  removeContinueItem,
  clearContinueList,
};
