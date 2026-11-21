import { isMediaUnreleased, getReleaseStatusInfo } from '../../src/utils/releaseStatus';
import ContinueWatching, {
  WATCHED_CHANGED_EVENT,
  resumeContinueWatchingItem,
  getSavedProgress,
} from '../../src/utils/continueWatching';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter } from 'react-native';

describe('releaseStatus utility tests', () => {
  test('detects unreleased media by status string', () => {
    expect(isMediaUnreleased({ status: 'In Production' })).toBe(true);
    expect(isMediaUnreleased({ status: 'Post Production' })).toBe(true);
    expect(isMediaUnreleased({ status: 'Planned' })).toBe(true);
    expect(isMediaUnreleased({ status: 'Upcoming' })).toBe(true);
    expect(isMediaUnreleased({ status: 'Released' })).toBe(false);
  });

  test('detects unreleased media by future release date', () => {
    const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 60).toISOString().split('T')[0];
    const pastDate = '2020-05-15';
    expect(isMediaUnreleased({ release_date: futureDate })).toBe(true);
    expect(isMediaUnreleased({ first_air_date: futureDate })).toBe(true);
    expect(isMediaUnreleased({ release_date: pastDate })).toBe(false);
  });

  test('detects unreleased media by future year', () => {
    const nextYear = new Date().getFullYear() + 2;
    expect(isMediaUnreleased({ year: String(nextYear) })).toBe(true);
    expect(isMediaUnreleased({ year: '2021' })).toBe(false);
  });

  test('detects unreleased series with only future episodes', () => {
    const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 90).toISOString();
    const media = {
      type: 'series',
      videos: [
        { season: 1, episode: 1, released: futureDate },
        { season: 1, episode: 2, released: futureDate },
      ],
    };
    expect(isMediaUnreleased(media)).toBe(true);

    const releasedMedia = {
      type: 'series',
      videos: [
        { season: 1, episode: 1, released: '2022-01-01T00:00:00.000Z' },
        { season: 1, episode: 2, released: futureDate },
      ],
    };
    expect(isMediaUnreleased(releasedMedia)).toBe(false);
  });

  test('getReleaseStatusInfo returns formatted label and isUnreleased flag', () => {
    const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().split('T')[0];
    const info = getReleaseStatusInfo({ release_date: futureDate, status: 'In Production' });
    expect(info.isUnreleased).toBe(true);
    expect(info.label).toMatch(/Releases/i);

    const releasedInfo = getReleaseStatusInfo({ release_date: '2019-01-01', status: 'Released' });
    expect(releasedInfo.isUnreleased).toBe(false);
    expect(releasedInfo.label).toBe('');
  });
});

describe('ContinueWatching resolution and watched tests', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  test('saves and persists quality and server', async () => {
    await ContinueWatching.saveContinuePosition({
      id: 'movie:test123',
      url: 'https://stream.example/video.mp4',
      title: 'Action Movie',
      position: 120,
      duration: 7200,
      quality: '1080p',
      server: 'Server Fast',
      mediaType: 'movie',
    });

    const item = await getSavedProgress({ id: 'movie:test123' });
    expect(item).toBeTruthy();
    expect(item.quality).toBe('1080p');
    expect(item.server).toBe('Server Fast');
  });

  test('saves quality and server per-episode for series', async () => {
    await ContinueWatching.saveContinuePosition({
      id: 'series:show456',
      url: 'https://stream.example/ep1.mp4',
      title: 'TV Series',
      position: 300,
      duration: 2400,
      season: 1,
      episode: 1,
      quality: '720p',
      server: 'Server Cloud',
      mediaType: 'series',
    });

    const item = await getSavedProgress({ id: 'series:show456', season: 1, episode: 1 });
    expect(item).toBeTruthy();
    expect(item.quality).toBe('720p');
    expect(item.server).toBe('Server Cloud');
    expect(item.episodes?.['1:1']?.quality).toBe('720p');
  });

  test('resumeContinueWatchingItem prefers matching target quality over 360p first stream', async () => {
    const item = {
      id: 'movie:target-quality-test',
      url: 'https://stream.example/old.mp4',
      title: 'Target Quality Movie',
      quality: '1080p',
      server: 'FastCDN',
      mediaType: 'movie',
    };

    const streams = [
      { name: 'Server A 360p', quality: '360p', url: 'https://stream.example/360.mp4' },
      { name: 'Server A 720p', quality: '720p', url: 'https://stream.example/720.mp4' },
      { name: 'FastCDN 1080p', quality: '1080p', server: 'FastCDN', url: 'https://stream.example/1080.mp4' },
      { name: 'Server A 4K', quality: '4K', url: 'https://stream.example/4k.mp4' },
    ];

    const navigation = { navigate: jest.fn() };
    await resumeContinueWatchingItem(item, navigation, {
      customFetchStreams: async () => streams,
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Player', expect.objectContaining({
      url: 'https://stream.example/1080.mp4',
      quality: '1080p',
      stream: expect.objectContaining({ url: 'https://stream.example/1080.mp4' }),
    }));
  });

  test('resumeContinueWatchingItem sorts descending by quality if exact quality missing', async () => {
    const item = {
      id: 'movie:high-res-fallback',
      url: 'https://stream.example/old.mp4',
      title: 'High Res Movie',
      quality: '1440p',
      mediaType: 'movie',
    };

    const streams = [
      { name: 'Stream SD', quality: '480p', url: 'https://stream.example/480.mp4' },
      { name: 'Stream HD', quality: '1080p', url: 'https://stream.example/1080.mp4' },
      { name: 'Stream 720', quality: '720p', url: 'https://stream.example/720.mp4' },
    ];

    const navigation = { navigate: jest.fn() };
    await resumeContinueWatchingItem(item, navigation, {
      customFetchStreams: async () => streams,
    });

    expect(navigation.navigate).toHaveBeenCalledWith('Player', expect.objectContaining({
      url: 'https://stream.example/1080.mp4',
      stream: expect.objectContaining({ quality: '1080p' }),
    }));
  });

  test('markWatched and unmarkWatched update AsyncStorage and emit WATCHED_CHANGED_EVENT', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');

    await ContinueWatching.markWatched('tt9999999');
    expect(emitSpy).toHaveBeenCalledWith(WATCHED_CHANGED_EVENT, expect.objectContaining({
      baseId: 'tt9999999',
      videoId: 'movie',
      watched: true,
    }));

    const stored = await AsyncStorage.getItem('@adm_watched_tt9999999');
    expect(JSON.parse(stored)).toEqual({ movie: true });

    await ContinueWatching.unmarkWatched('tt9999999');
    expect(emitSpy).toHaveBeenCalledWith(WATCHED_CHANGED_EVENT, expect.objectContaining({
      baseId: 'tt9999999',
      videoId: 'movie',
      watched: false,
    }));

    const storedAfter = await AsyncStorage.getItem('@adm_watched_tt9999999');
    expect(JSON.parse(storedAfter)).toEqual({});
    emitSpy.mockRestore();
  });
});
