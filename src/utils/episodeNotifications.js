/**
 * Checks liked TV series for newly aired episodes and posts a local Notifee
 * notification when a newer episode appears since the last check.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidImportance } from '@notifee/react-native';
import { fetchMetaDetail } from './cinemeta';

const LIKES_KEY = '@adm_likes_v1';
const SETTINGS_KEY = '@adm_settings_v1';
const EP_STATE_KEY = '@adm_ep_notif_state_v1';
const LAST_CHECK_KEY = '@adm_ep_notif_last_check_v1';
const CHANNEL_ID = 'adm_new_episodes';
const CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_SERIES_PER_PASS = 12;

let channelReady = false;

const ensureChannel = async () => {
  if (channelReady) return;
  try {
    await notifee.createChannel({
      id: CHANNEL_ID,
      name: 'New Episode Alerts',
      importance: AndroidImportance.DEFAULT,
    });
    channelReady = true;
  } catch (_) {}
};

/**
 * Returns the latest aired video from a Cinemeta/TMDB meta object.
 */
export const getLatestAiredEpisode = (videos, nowMs = Date.now()) => {
  if (!Array.isArray(videos) || videos.length === 0) return null;
  let best = null;
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    if (!v) continue;
    const season = Number(v.season);
    const episode = Number(v.episode ?? v.episodeNumber);
    if (!Number.isFinite(season) || season <= 0 || !Number.isFinite(episode) || episode <= 0) {
      continue;
    }
    if (v.released) {
      const relMs = Date.parse(v.released);
      if (Number.isFinite(relMs) && relMs > nowMs) continue;
    }
    if (!best || season > best.season || (season === best.season && episode > best.episode)) {
      best = {
        season,
        episode,
        title: String(v.title || v.name || '').trim(),
        released: v.released || '',
      };
    }
  }
  return best;
};

export const isEpisodeNewer = (candidate, previous) => {
  if (!candidate) return false;
  if (!previous) return false;
  if (candidate.season > previous.season) return true;
  if (candidate.season === previous.season && candidate.episode > previous.episode) return true;
  return false;
};

const EP_CURSOR_KEY = '@adm_episode_check_cursor_v1';
const ONBOARDING_KEY = '@adm_onboarding_completed';
let inFlightCheckPromise = null;

/**
 * Checks liked series for new episodes. Safe to call in background/startup:
 * respects `settings.episodeAlerts`, enforces a 6h cooldown unless `force`,
 * seeds newly liked shows silently, and alerts only when a newer episode airs.
 */
export const checkNewEpisodesForLikedSeries = async ({ force = false, nowMs = Date.now() } = {}) => {
  if (inFlightCheckPromise) {
    return inFlightCheckPromise;
  }
  inFlightCheckPromise = (async () => {
    try {
      const [rawSettings, rawOnboarding] = await Promise.all([
        AsyncStorage.getItem(SETTINGS_KEY),
        AsyncStorage.getItem(ONBOARDING_KEY),
      ]);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed && parsed.episodeAlerts === false) {
          return { checked: 0, notified: 0, skipped: 'disabled' };
        }
      }

      if (!force) {
        const rawLast = await AsyncStorage.getItem(LAST_CHECK_KEY);
        const lastTs = rawLast ? Number(rawLast) : 0;
        if (Number.isFinite(lastTs) && nowMs - lastTs < CHECK_COOLDOWN_MS) {
          return { checked: 0, notified: 0, skipped: 'cooldown' };
        }
      }

      const rawLikes = await AsyncStorage.getItem(LIKES_KEY);
      const likes = rawLikes ? JSON.parse(rawLikes) : [];
      const allSeries = Array.isArray(likes)
        ? likes.filter((x) => x && x.type === 'series' && x.id)
        : [];

      if (allSeries.length === 0) {
        await AsyncStorage.setItem(LAST_CHECK_KEY, String(nowMs)).catch(() => {});
        return { checked: 0, notified: 0 };
      }

      // Rotate across liked series in batches of MAX_SERIES_PER_PASS so #13+ are not starved
      let startIdx = 0;
      if (allSeries.length > MAX_SERIES_PER_PASS) {
        const rawCursor = await AsyncStorage.getItem(EP_CURSOR_KEY);
        const parsedCursor = rawCursor ? Number(rawCursor) : 0;
        if (Number.isInteger(parsedCursor) && parsedCursor >= 0) {
          startIdx = parsedCursor % allSeries.length;
        }
      }
      const seriesList = [];
      for (let i = 0; i < Math.min(allSeries.length, MAX_SERIES_PER_PASS); i++) {
        seriesList.push(allSeries[(startIdx + i) % allSeries.length]);
      }
      if (allSeries.length > MAX_SERIES_PER_PASS) {
        const nextCursor = (startIdx + seriesList.length) % allSeries.length;
        await AsyncStorage.setItem(EP_CURSOR_KEY, String(nextCursor)).catch(() => {});
      }

      const rawState = await AsyncStorage.getItem(EP_STATE_KEY);
      const state = rawState ? JSON.parse(rawState) : {};
      const nextState = state && typeof state === 'object' ? { ...state } : {};

      // Stamp cooldown before async network fetches to avoid concurrent duplicate runs
      await AsyncStorage.setItem(LAST_CHECK_KEY, String(nowMs)).catch(() => {});

      const onboardingDone = rawOnboarding === 'true';
      let notified = 0;
      let checked = 0;
      for (let i = 0; i < seriesList.length; i++) {
        const show = seriesList[i];
        const meta = await fetchMetaDetail('series', show.id);
        if (!meta || !Array.isArray(meta.videos)) continue;
        checked += 1;
        const latest = getLatestAiredEpisode(meta.videos, nowMs);
        if (!latest) continue;

        const prev = nextState[show.id];
        if (prev && isEpisodeNewer(latest, prev)) {
          try {
            await ensureChannel();
            if (onboardingDone) {
              await notifee.requestPermission().catch(() => {});
            }
            await notifee.displayNotification({
              id: `adm-ep-${show.id}-s${latest.season}e${latest.episode}`,
              title: `New episode: ${show.name || meta.name || 'Series'}`,
              body: `S${latest.season}E${latest.episode}${latest.title ? ` — ${latest.title}` : ''} is now available`,
              android: {
                channelId: CHANNEL_ID,
                smallIcon: 'ic_launcher',
                autoCancel: true,
              },
            });
            notified += 1;
          } catch (_) {}
        }
        nextState[show.id] = { season: latest.season, episode: latest.episode };
      }

      await AsyncStorage.setItem(EP_STATE_KEY, JSON.stringify(nextState)).catch(() => {});
      return { checked, notified };
    } catch (err) {
      console.warn('[episodeNotifications] check failed:', err?.message || err);
      return { checked: 0, notified: 0, error: err?.message || 'failed' };
    }
  })().finally(() => {
    inFlightCheckPromise = null;
  });
  return inFlightCheckPromise;
};
