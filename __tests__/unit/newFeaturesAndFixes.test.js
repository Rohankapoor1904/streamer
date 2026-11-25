/**
 * Unit tests for online subtitle search, new episode notifications,
 * download scheduler, i18n, profiles + Kids PIN lock, and OTA URL validation.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from '@notifee/react-native';
import { isSafeUpdateUrl } from '../../src/utils/AppUpdateService';
import {
  isWithinDownloadWindow,
  formatScheduleWindow,
} from '../../src/utils/downloadScheduler';
import {
  getLatestAiredEpisode,
  isEpisodeNewer,
  checkNewEpisodesForLikedSeries,
} from '../../src/utils/episodeNotifications';
import {
  translate,
  setUiLanguage,
  getUiLanguage,
} from '../../src/utils/i18n';
import {
  hydrateProfiles,
  switchProfile,
  setKidsPin,
  clearKidsPin,
  isKidsSafeItem,
} from '../../src/utils/profiles';
import { searchOnlineSubtitles } from '../../src/utils/subtitleSearch';

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(),
}));

const { fetchMetaDetail } = require('../../src/utils/cinemeta');

describe('OTA Update URL validation (post-ReDoS fix)', () => {
  test('accepts official glacierhosting and streamer-releases URLs', () => {
    expect(isSafeUpdateUrl('https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=arm64-v8a')).toBe(true);
    expect(isSafeUpdateUrl('https://github.com/Rohankapoor1904/streamer-releases/releases/download/v1.3.03/app.apk')).toBe(true);
  });

  test('rejects cleartext, userinfo spoofing, invalid hosts, and whitespace', () => {
    expect(isSafeUpdateUrl('http://1e4fecb5.glacierhosting.org/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://1e4fecb5.glacierhosting.org@evil.com/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://:8080/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://evil.com/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://1e4fecb5.glacierhosting.org/app apk')).toBe(false);
    expect(isSafeUpdateUrl('')).toBe(false);
  });
});

describe('Download Scheduler', () => {
  test('allows anytime when scheduler is disabled', () => {
    expect(isWithinDownloadWindow({ downloadScheduleEnabled: false }, new Date(2026, 0, 1, 14, 0))).toBe(true);
    expect(formatScheduleWindow({ downloadScheduleEnabled: false })).toContain('Anytime');
  });

  test('handles overnight wraparound windows (23:00 - 07:00)', () => {
    const cfg = { downloadScheduleEnabled: true, downloadScheduleStart: 23, downloadScheduleEnd: 7 };
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 23, 30))).toBe(true);
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 3, 15))).toBe(true);
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 14, 0))).toBe(false);
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 7, 0))).toBe(false);
    expect(formatScheduleWindow(cfg)).toBe('11 PM – 7 AM');
  });

  test('handles daytime windows (09:00 - 17:00)', () => {
    const cfg = { downloadScheduleEnabled: true, downloadScheduleStart: 9, downloadScheduleEnd: 17 };
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 12, 0))).toBe(true);
    expect(isWithinDownloadWindow(cfg, new Date(2026, 0, 1, 20, 0))).toBe(false);
  });
});

describe('New Episode Notifications', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  test('getLatestAiredEpisode ignores future episodes', () => {
    const now = Date.UTC(2026, 10, 25);
    const videos = [
      { season: 1, episode: 1, title: 'Pilot', released: '2026-10-01T00:00:00Z' },
      { season: 1, episode: 2, title: 'Out Now', released: '2026-11-20T00:00:00Z' },
      { season: 1, episode: 3, title: 'Future', released: '2026-12-01T00:00:00Z' },
    ];
    expect(getLatestAiredEpisode(videos, now)).toEqual({
      season: 1,
      episode: 2,
      title: 'Out Now',
      released: '2026-11-20T00:00:00Z',
    });
  });

  test('isEpisodeNewer detects season and episode advances', () => {
    expect(isEpisodeNewer({ season: 1, episode: 5 }, { season: 1, episode: 4 })).toBe(true);
    expect(isEpisodeNewer({ season: 2, episode: 1 }, { season: 1, episode: 10 })).toBe(true);
    expect(isEpisodeNewer({ season: 1, episode: 4 }, { season: 1, episode: 4 })).toBe(false);
  });

  test('seeds first run silently and alerts on newly aired episode', async () => {
    await AsyncStorage.setItem('@adm_likes_v1', JSON.stringify([
      { id: 'tt1234567', name: 'Test Show', type: 'series' },
    ]));

    fetchMetaDetail.mockResolvedValueOnce({
      name: 'Test Show',
      videos: [{ season: 1, episode: 1, title: 'Ep 1', released: '2026-11-01T00:00:00Z' }],
    });

    const first = await checkNewEpisodesForLikedSeries({ force: true, nowMs: Date.UTC(2026, 10, 25) });
    expect(first).toEqual({ checked: 1, notified: 0 });
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    fetchMetaDetail.mockResolvedValueOnce({
      name: 'Test Show',
      videos: [
        { season: 1, episode: 1, title: 'Ep 1', released: '2026-11-01T00:00:00Z' },
        { season: 1, episode: 2, title: 'Ep 2', released: '2026-11-24T00:00:00Z' },
      ],
    });

    const second = await checkNewEpisodesForLikedSeries({ force: true, nowMs: Date.UTC(2026, 10, 25) });
    expect(second).toEqual({ checked: 1, notified: 1 });
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
  });
});

describe('i18n (English / Hindi)', () => {
  test('switches between English and Hindi with English fallback', async () => {
    await setUiLanguage('hi');
    expect(getUiLanguage()).toBe('hi');
    expect(translate('settings')).toBe('सेटिंग्स');
    await setUiLanguage('en');
    expect(getUiLanguage()).toBe('en');
    expect(translate('settings')).toBe('Settings');
  });
});

describe('Profiles & Kids PIN lock', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await hydrateProfiles();
  });

  test('enforces PIN when exiting Kids mode and filters mature content', async () => {
    await setKidsPin('1234');
    await switchProfile('kids');
    await expect(switchProfile('default', '0000')).rejects.toThrow('Incorrect PIN');
    const switched = await switchProfile('default', '1234');
    expect(switched.id).toBe('default');
    expect(await clearKidsPin('1234')).toBe(true);

    const kidsProfile = { id: 'kids', isKids: true };
    expect(isKidsSafeItem({ title: 'Toy Story', certification: 'G', genres: ['Animation'] }, kidsProfile)).toBe(true);
    expect(isKidsSafeItem({ title: 'Mature', certification: 'TV-MA' }, kidsProfile)).toBe(false);
    expect(isKidsSafeItem({ title: 'Adult', adult: true }, kidsProfile)).toBe(false);
  });
});

describe('Online Subtitle Search', () => {
  const origFetch = global.fetch;
  afterEach(() => {
    global.fetch = origFetch;
  });

  test('parses Stremio OpenSubtitles v3 results and enforces HTTPS', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        subtitles: [
          { id: '1', lang: 'eng', SubFileName: 'Show.S01E01.srt', url: 'http://subs.example.org/1.srt.gz' },
          { id: '2', lang: 'spa', SubFileName: 'Show.ES.srt', url: 'https://subs.example.org/2.srt' },
        ],
      }),
    });

    const results = await searchOnlineSubtitles({
      imdbId: 'tt0944947',
      isSeries: true,
      season: 1,
      episode: 1,
      lang: 'eng',
    });

    expect(results).toHaveLength(1);
    expect(results[0].url).toBe('https://subs.example.org/1.srt');
    expect(results[0].title).toBe('Show.S01E01.srt');
  });
});
