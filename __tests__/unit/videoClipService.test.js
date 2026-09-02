import { formatTimeSec, sanitizeFileName, downloadVideoClip } from '../../src/utils/videoClipService';
import { NativeModules, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock/documents/',
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  createDownloadResumable: jest.fn(),
}));

jest.mock('expo-media-library', () => ({
  getPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  createAssetAsync: jest.fn((uri) => Promise.resolve({ uri })),
  getAlbumAsync: jest.fn(() => Promise.resolve({ id: 'album_1' })),
  createAlbumAsync: jest.fn(),
  addAssetsToAlbumAsync: jest.fn(),
}));

describe('videoClipService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('formatTimeSec', () => {
    it('formats 0 seconds correctly', () => {
      expect(formatTimeSec(0)).toBe('00:00');
    });

    it('formats less than a minute correctly', () => {
      expect(formatTimeSec(45)).toBe('00:45');
    });

    it('formats minutes and seconds correctly', () => {
      expect(formatTimeSec(125)).toBe('02:05');
    });

    it('formats hours, minutes, and seconds correctly', () => {
      expect(formatTimeSec(3665)).toBe('01:01:05');
    });

    it('handles negative, NaN, null, and undefined values safely', () => {
      expect(formatTimeSec(-10)).toBe('00:00');
      expect(formatTimeSec(NaN)).toBe('00:00');
      expect(formatTimeSec(null)).toBe('00:00');
      expect(formatTimeSec(undefined)).toBe('00:00');
    });
  });

  describe('sanitizeFileName', () => {
    it('replaces special characters with underscores', () => {
      expect(sanitizeFileName('Movie: Episode #1 [1080p]')).toBe('Movie__Episode__1__1080p_');
    });

    it('handles empty and non-string inputs safely', () => {
      expect(sanitizeFileName('')).toBe('video_clip');
      expect(sanitizeFileName(null)).toBe('video_clip');
      expect(sanitizeFileName(undefined)).toBe('video_clip');
    });

    it('truncates excessively long titles', () => {
      const longTitle = 'a'.repeat(120);
      expect(sanitizeFileName(longTitle).length).toBe(80);
    });
  });

  describe('downloadVideoClip', () => {
    it('throws an error if streamUrl is missing or empty', async () => {
      await expect(
        downloadVideoClip({ streamUrl: '', title: 'Test', startTime: 0, endTime: 10 })
      ).rejects.toThrow('Stream URL is required');

      await expect(
        downloadVideoClip({ streamUrl: null, title: 'Test', startTime: 0, endTime: 10 })
      ).rejects.toThrow('Stream URL is required');
    });

    it('uses NativeModules.VideoTrimmer on Android when available', async () => {
      Platform.OS = 'android';
      NativeModules.VideoTrimmer = {
        trimVideo: jest.fn().mockResolvedValue({
          success: true,
          uri: 'file:///mock/documents/clips/Test_00_10_to_00_30.mp4',
          durationSec: 20,
          size: 1048576,
        }),
      };

      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1048576 });

      const result = await downloadVideoClip({
        streamUrl: 'https://example.com/video.mp4',
        title: 'Test',
        startTime: 10,
        endTime: 30,
        saveToGallery: false,
      });

      expect(NativeModules.VideoTrimmer.trimVideo).toHaveBeenCalledWith(
        'https://example.com/video.mp4',
        expect.stringContaining('Test_00_10_to_00_30.mp4'),
        10000,
        30000,
        {},
        expect.stringMatching(/^trim_\d+_[a-z0-9]+$/),
        0,
        ''
      );

      expect(result.durationSec).toBe(20);
      expect(result.clipDuration).toBe('00:20');
      expect(result.startTime).toBe(10);
      expect(result.endTime).toBe(30);
    });

    it('uses NativeModules.FFmpegTrimmer with accurate audioTrackName and audioTrackIndex when available', async () => {
      Platform.OS = 'android';
      NativeModules.FFmpegTrimmer = {
        trimWithFFmpeg: jest.fn().mockResolvedValue({
          success: true,
          uri: 'file:///mock/documents/clips/Test_00_10_to_00_30.mp4',
          durationSec: 20,
          size: 1048576,
        }),
      };

      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1048576 });

      const result = await downloadVideoClip({
        streamUrl: 'https://example.com/video.mp4',
        title: 'Test',
        startTime: 10,
        endTime: 30,
        saveToGallery: false,
        audioTrackIndex: 2,
        audioTrackName: 'Hindi [hin]',
      });

      expect(NativeModules.FFmpegTrimmer.trimWithFFmpeg).toHaveBeenCalledWith(
        'https://example.com/video.mp4',
        expect.stringContaining('Test_00_10_to_00_30.mp4'),
        10000,
        30000,
        {},
        expect.stringMatching(/^ffmpeg_\d+_[a-z0-9]+$/),
        2,
        'Hindi [hin]'
      );

      expect(result.durationSec).toBe(20);
      delete NativeModules.FFmpegTrimmer;
    });

    it('falls back gracefully if NativeModules.VideoTrimmer is unavailable', async () => {
      Platform.OS = 'ios';
      delete NativeModules.VideoTrimmer;

      const mockDownloadAsync = jest.fn().mockResolvedValue({
        uri: 'file:///mock/documents/clips/Fallback_00_00_to_00_15.mp4',
      });

      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 500000 });
      FileSystem.createDownloadResumable.mockReturnValue({
        downloadAsync: mockDownloadAsync,
      });

      const result = await downloadVideoClip({
        streamUrl: 'https://example.com/stream.mp4',
        title: 'Fallback',
        startTime: 0,
        endTime: 15,
        saveToGallery: false,
      });

      expect(result.filename).toBe('Fallback_00_00_to_00_15.mp4');
      expect(result.durationSec).toBe(15);
      expect(result.clipDuration).toBe('00:15');
    });
  });
});
