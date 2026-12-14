import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, NativeModules, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import {
  getContinueList,
  getSavedProgress,
  saveContinuePosition,
  removeContinueItem,
  markWatched,
  unmarkWatched,
  advanceContinueEpisode,
  clearContinueList,
} from '../../src/utils/continueWatching';
import {
  searchOnlineSubtitles,
  downloadSubtitleToCache,
} from '../../src/utils/subtitleSearch';
import { getPlaybackQuality } from '../../src/utils/playbackQuality';
import { downloadVideoClip } from '../../src/utils/videoClipService';
import VideoTrimModal from '../../src/components/VideoTrimModal';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  SafeAreaProvider: ({ children }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../src/utils/cinemeta', () => ({
  getCached: jest.fn(() => null),
}));

const STORAGE_KEY = '@adm_continue_watching_v1';

describe('Continue Watching, Subtitle Search, Playback Quality & Clip/Trim Fixes', () => {
  beforeEach(async () => {
    jest.useRealTimers();
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('1. continueWatching.js serialization, exact matching & episode-level removal', () => {
    it('serializes removeContinueItem, markWatched, advanceContinueEpisode, and clearContinueList behind queued saveContinuePosition ticks', async () => {
      // Queue saveContinuePosition followed immediately (without awaiting) by removeContinueItem
      const pSave = saveContinuePosition({
        id: 'tt1111111',
        url: 'https://cdn.example.com/movie.mp4',
        title: 'Race Movie',
        position: 500,
        duration: 3600,
        mediaType: 'movie',
      });
      const pRemove = removeContinueItem('tt1111111');
      await Promise.all([pSave, pRemove]);

      expect(await getContinueList()).toEqual([]);

      // Queue saveContinuePosition for S1E1 followed immediately by advanceContinueEpisode to S1E2
      const pEp1Save = saveContinuePosition({
        id: 'tt2222222',
        url: 'https://cdn.example.com/s1e1.mp4',
        title: 'Race Show',
        mediaTitle: 'Race Show',
        mediaType: 'series',
        season: 1,
        episode: 1,
        position: 2200,
        duration: 2400,
      });
      const pAdvance = advanceContinueEpisode({
        id: 'tt2222222',
        finishedSeason: 1,
        finishedEpisode: 1,
        nextEpisode: { season: 1, episode: 2, title: 'Episode Two' },
        title: 'Race Show',
        mediaType: 'series',
      });
      await Promise.all([pEp1Save, pAdvance]);

      const afterAdvance = await getContinueList();
      expect(afterAdvance).toHaveLength(1);
      expect(afterAdvance[0].season).toBe(1);
      expect(afterAdvance[0].episode).toBe(2);

      // Queue saveContinuePosition followed immediately by markWatched, then clearContinueList
      const pSave2 = saveContinuePosition({
        id: 'tt3333333',
        url: 'https://cdn.example.com/m2.mp4',
        title: 'Watched Race',
        position: 900,
        duration: 1000,
        mediaType: 'movie',
      });
      const pWatch = markWatched('tt3333333');
      await Promise.all([pSave2, pWatch]);

      const afterWatch = await getContinueList();
      expect(afterWatch.find((x) => x.id === 'tt3333333')).toBeUndefined();
      const watchedRaw = await AsyncStorage.getItem('@adm_watched_tt3333333');
      expect(JSON.parse(watchedRaw)).toEqual({ movie: true });

      const pUnwatch1 = unmarkWatched('tt2222222', 1, 1);
      const pClear = clearContinueList();
      await Promise.all([pUnwatch1, pClear]);

      expect(await getContinueList()).toEqual([]);
      const watchedSeriesRaw = await AsyncStorage.getItem('@adm_watched_tt2222222');
      expect(JSON.parse(watchedSeriesRaw)).toEqual({});
    });

    it('serializes load() migration writes so legacy migration never clobbers concurrent saveContinuePosition', async () => {
      // Seed legacy :8888 entry that triggers hasChanges migration on load()
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify([
          {
            id: 'tt0000001',
            url: 'http://127.0.0.1:8888/api/stream?infoHash=abc',
            title: 'Legacy Item',
            mediaTitle: 'Legacy Item',
            mediaType: 'movie',
            position: 100,
            duration: 1000,
            updatedAt: 1000,
          },
        ])
      );

      // Trigger getContinueList() (migration) and saveContinuePosition() concurrently
      const pList = getContinueList();
      const pNewSave = saveContinuePosition({
        id: 'tt0000002',
        url: 'https://cdn.example.com/new.mp4',
        title: 'Concurrent Movie',
        mediaType: 'movie',
        position: 250,
        duration: 2000,
      });

      await Promise.all([pList, pNewSave]);
      const finalList = await getContinueList();
      expect(finalList.map((i) => i.id)).toEqual(expect.arrayContaining(['tt0000001', 'tt0000002']));
      const legacyEntry = finalList.find((i) => i.id === 'tt0000001');
      expect(legacyEntry.url).toBe('http://127.0.0.1:3045/api/stream?infoHash=abc');
    });

    it('does NOT delete unrelated series with prefix-overlapping titles (You vs Young Sheldon, Dark vs Dark Matter)', async () => {
      await saveContinuePosition({
        id: 'tt6226232',
        title: 'Young Sheldon',
        mediaTitle: 'Young Sheldon',
        mediaType: 'series',
        season: 1,
        episode: 4,
        position: 300,
        duration: 1200,
      });
      await saveContinuePosition({
        id: 'tt7335184',
        title: 'You',
        mediaTitle: 'You',
        mediaType: 'series',
        season: 2,
        episode: 1,
        position: 400,
        duration: 2800,
      });
      await saveContinuePosition({
        id: 'tt19231492',
        title: 'Dark Matter',
        mediaTitle: 'Dark Matter',
        mediaType: 'series',
        season: 1,
        episode: 3,
        position: 600,
        duration: 3000,
      });
      await saveContinuePosition({
        id: 'tt5753856',
        title: 'Dark',
        mediaTitle: 'Dark',
        mediaType: 'series',
        season: 1,
        episode: 1,
        position: 500,
        duration: 3200,
      });

      const list = await getContinueList();
      expect(list).toHaveLength(4);
      expect(list.map((x) => x.mediaTitle)).toEqual(
        expect.arrayContaining(['Young Sheldon', 'You', 'Dark Matter', 'Dark'])
      );
    });

    it('removeContinueItem with season & episode removes only the targeted episode and keeps other episodes of the series', async () => {
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'https://cdn.example.com/bb-s1e1.mp4',
        title: 'Breaking Bad',
        mediaTitle: 'Breaking Bad',
        mediaType: 'series',
        season: 1,
        episode: 1,
        position: 600,
        duration: 2800,
      });
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'https://cdn.example.com/bb-s1e2.mp4',
        title: 'Breaking Bad',
        mediaTitle: 'Breaking Bad',
        mediaType: 'series',
        season: 1,
        episode: 2,
        position: 900,
        duration: 2800,
      });

      // Mark S1E1 watched / remove S1E1 while S1E2 is the active Continue Watching tile
      await markWatched('tt0903747', 1, 1);

      const listAfterS1E1 = await getContinueList();
      expect(listAfterS1E1).toHaveLength(1);
      expect(listAfterS1E1[0].id).toBe('tt0903747:1:2');
      expect(listAfterS1E1[0].season).toBe(1);
      expect(listAfterS1E1[0].episode).toBe(2);
      expect(await getSavedProgress({ id: 'tt0903747', season: 1, episode: 1 })).toBeNull();
      expect((await getSavedProgress({ id: 'tt0903747', season: 1, episode: 2 }))?.position).toBe(900);

      // Removing active episode S1E2 removes the S1E2 tile
      await removeContinueItem('tt0903747', 1, 2);
      expect(await getContinueList()).toEqual([]);
    });
  });

  describe('2. subtitleSearch.js Stremio v3 lookup & HTTP status validation', () => {
    const origFetch = global.fetch;

    afterEach(() => {
      global.fetch = origFetch;
    });

    it('queries Stremio opensubtitles-v3 even when query is pre-filled with the media title', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          subtitles: [
            { id: 'v3-1', lang: 'eng', SubFileName: 'Inception.2010.srt', url: 'https://subs.strem.io/1.srt' },
          ],
        }),
      });

      const results = await searchOnlineSubtitles({
        imdbId: 'tt1375666',
        query: 'Inception',
        isSeries: false,
        lang: 'eng',
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(global.fetch.mock.calls[0][0]).toContain('https://opensubtitles-v3.strem.io/subtitles/movie/tt1375666.json');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('v3-1');
    });

    it('normalizes composite imdbId (ttXXXX:s:e) before building Stremio v3 series URL', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          subtitles: [
            { id: 'ep-1', lang: 'eng', SubFileName: 'Show.S02E03.srt', url: 'https://subs.strem.io/ep.srt' },
          ],
        }),
      });

      await searchOnlineSubtitles({
        imdbId: 'tt0903747:2:3',
        query: 'Breaking Bad',
        isSeries: true,
        season: 2,
        episode: 3,
        lang: 'eng',
      });

      expect(global.fetch.mock.calls[0][0]).toBe(
        'https://opensubtitles-v3.strem.io/subtitles/series/tt0903747%3A2%3A3.json'
      );
    });

    it('rejects and deletes non-2xx HTTP responses (e.g. 403/404 HTML pages) in downloadSubtitleToCache', async () => {
      FileSystem.downloadAsync = jest.fn().mockResolvedValue({
        uri: '/mock/cache/adm_sub_err.srt',
        status: 403,
      });

      await expect(
        downloadSubtitleToCache({
          id: 'bad-sub',
          title: 'Bad.srt',
          url: 'https://subs.example.org/403.srt',
          format: 'srt',
        })
      ).rejects.toThrow('HTTP 403');

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('/mock/cache/adm_sub_err.srt', { idempotent: true });
      expect(FileSystem.getInfoAsync).not.toHaveBeenCalled();
    });

    it('accepts HTTP 200 subtitle downloads with valid file size', async () => {
      FileSystem.downloadAsync = jest.fn().mockResolvedValue({
        uri: '/mock/cache/adm_sub_ok.srt',
        status: 200,
      });
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 4096 });

      const saved = await downloadSubtitleToCache({
        id: 'ok-sub',
        title: 'Good.srt',
        url: 'https://subs.example.org/good.srt',
        format: 'srt',
      });

      expect(saved).toEqual({
        uri: '/mock/cache/adm_sub_ok.srt',
        name: 'Good.srt',
      });
    });
  });

  describe('3. playbackQuality.js release year misclassification fix', () => {
    it('does not misclassify 4-digit release years as 2160p / 4K', () => {
      expect(getPlaybackQuality(null, 'Deadpool & Wolverine 2024')).toEqual({ height: 0, label: 'Auto' });
      expect(getPlaybackQuality(null, 'The Matrix (1999)')).toEqual({ height: 0, label: 'Auto' });
      expect(getPlaybackQuality(null, 'Upcoming Movie 2025')).toEqual({ height: 0, label: 'Auto' });
      expect(getPlaybackQuality(null, 'Blade Runner 2049 1080p')).toEqual({ height: 1080, label: '1080p' });
      expect(getPlaybackQuality(null, 'Movie 2024 720p WEB-DL')).toEqual({ height: 720, label: '720p' });
      expect(getPlaybackQuality(null, '2001 A Space Odyssey HD')).toEqual({ height: 720, label: '720p' });
      expect(getPlaybackQuality(null, 'Movie 2024 4K UHD')).toEqual({ height: 2160, label: '4K' });
      expect(getPlaybackQuality(null, '1080')).toEqual({ height: 1080, label: '1080p' });
      expect(getPlaybackQuality(null, '1080i')).toEqual({ height: 1080, label: '1080p' });
    });
  });

  describe('4. videoClipService.js timer cleanup, timeout cancel ordering, HLS rejection & VideoTrimModal clamping', () => {
    const origPlatformOs = Platform.OS;

    afterEach(() => {
      Platform.OS = origPlatformOs;
      delete NativeModules.FFmpegTrimmer;
      delete NativeModules.VideoTrimmer;
    });

    it('clears timeout timers in finally when FFmpegTrimmer succeeds', async () => {
      jest.useFakeTimers();
      Platform.OS = 'android';
      NativeModules.FFmpegTrimmer = {
        trimWithFFmpeg: jest.fn().mockResolvedValue({
          success: true,
          durationSec: 10,
          size: 50000,
          hasAudio: true,
        }),
        cancelTrim: jest.fn().mockResolvedValue(true),
      };
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 50000 });

      const result = await downloadVideoClip({
        streamUrl: 'https://cdn.example.com/movie.mp4',
        title: 'TimerCheck',
        startTime: 10,
        endTime: 20,
        saveToGallery: false,
      });

      expect(result.durationSec).toBe(10);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('cancels FFmpegTrimmer on timeout before falling back to VideoTrimmer', async () => {
      jest.useFakeTimers();
      Platform.OS = 'android';

      const events = [];
      NativeModules.FFmpegTrimmer = {
        trimWithFFmpeg: jest.fn(() => new Promise(() => {})),
        cancelTrim: jest.fn(async () => {
          events.push('ffmpeg_cancel');
          return true;
        }),
      };
      NativeModules.VideoTrimmer = {
        trimVideo: jest.fn(async () => {
          events.push('videotrimmer_start');
          return {
            success: true,
            durationSec: 10,
            size: 40000,
            hasAudio: true,
          };
        }),
        cancelTrim: jest.fn(),
      };
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40000 });

      const clipPromise = downloadVideoClip({
        streamUrl: 'https://cdn.example.com/movie.mp4',
        title: 'TimeoutOrder',
        startTime: 5,
        endTime: 15,
        saveToGallery: false,
      });

      // Advance microtasks so trimWithFFmpeg promise & timeout are armed, then trigger 120s timeout
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.advanceTimersByTime(120000);
        await Promise.resolve();
        await Promise.resolve();
      });

      const result = await clipPromise;
      expect(events).toEqual(['ffmpeg_cancel', 'videotrimmer_start']);
      expect(result.durationSec).toBe(10);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('rejects HLS streams with a clear error instead of downloading raw .m3u8 via createDownloadResumable', async () => {
      Platform.OS = 'android';
      NativeModules.FFmpegTrimmer = {
        trimWithFFmpeg: jest.fn().mockRejectedValue(new Error('FFmpeg failed')),
        cancelTrim: jest.fn(),
      };
      NativeModules.VideoTrimmer = {
        trimVideo: jest.fn(),
      };
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(
        downloadVideoClip({
          streamUrl: 'https://cdn.example.com/master.m3u8',
          title: 'HlsTest',
          startTime: 0,
          endTime: 15,
          saveToGallery: false,
        })
      ).rejects.toThrow(/HLS/i);

      expect(NativeModules.VideoTrimmer.trimVideo).not.toHaveBeenCalled();
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    });

    it('rejects when native trimmers are unavailable instead of downloading the full untrimmed video from byte 0', async () => {
      Platform.OS = 'ios';
      delete NativeModules.FFmpegTrimmer;
      delete NativeModules.VideoTrimmer;
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(
        downloadVideoClip({
          streamUrl: 'https://cdn.example.com/full-movie.mp4',
          title: 'NoNative',
          startTime: 60,
          endTime: 75,
          saveToGallery: false,
        })
      ).rejects.toThrow(/Native video trimming is not available/i);

      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    });

    it('VideoTrimModal clamps initialStart and initialEnd when currentPosition > totalDuration > 0', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      Platform.OS = 'android';
      NativeModules.FFmpegTrimmer = {
        trimWithFFmpeg: jest.fn().mockResolvedValue({
          success: true,
          durationSec: 5,
          size: 25000,
          hasAudio: true,
        }),
      };
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 25000 });

      const rendered = render(
        <VideoTrimModal
          visible={true}
          onClose={jest.fn()}
          streamUrl="https://cdn.example.com/movie.mp4"
          videoTitle="Clamped Movie"
          currentPosition={120}
          totalDuration={100}
        />
      );

      // Should show valid 00:05 clip length (95s -> 100s) rather than inverted 115s -> 100s
      const downloadBtn = rendered.getByText(/Download 00:05 Clip/);
      expect(downloadBtn).toBeTruthy();

      await act(async () => {
        fireEvent.press(downloadBtn);
      });

      await waitFor(() => {
        expect(NativeModules.FFmpegTrimmer.trimWithFFmpeg).toHaveBeenCalledWith(
          'https://cdn.example.com/movie.mp4',
          expect.any(String),
          95000,
          100000,
          {},
          expect.any(String),
          0,
          ''
        );
      });
      expect(alertSpy).not.toHaveBeenCalledWith('Invalid Range', expect.anything());
      rendered.unmount();
    });
  });
});
