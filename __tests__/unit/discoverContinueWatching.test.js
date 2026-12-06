jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    settings: { darkMode: true },
  }),
  useDownloadData: () => ({ downloads: [] }),
  useDownloadLikes: () => ({ likedItems: [] }),
  useDownloads: () => ({
    settings: { darkMode: true },
  }),
}));

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: null,
  }),
}));

jest.mock('expo-network', () => ({
  NetworkStateType: { WIFI: 'WIFI', ETHERNET: 'ETHERNET' },
  getNetworkStateAsync: jest.fn().mockResolvedValue({ isConnected: true, type: 'WIFI' }),
  addNetworkStateListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchCatalog: jest.fn().mockResolvedValue([]),
  fetchPopular: jest.fn().mockResolvedValue([]),
  searchMetas: jest.fn().mockResolvedValue([]),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    searchStreams: jest.fn(),
  },
}));

import { formatCwDuration, getCwSubtitle } from '../../src/screens/DiscoverScreen';

describe('DiscoverScreen Continue Watching Helpers', () => {
  describe('formatCwDuration', () => {
    it('returns empty string for zero, null, undefined, or negative values', () => {
      expect(formatCwDuration(0)).toBe('');
      expect(formatCwDuration(null)).toBe('');
      expect(formatCwDuration(undefined)).toBe('');
      expect(formatCwDuration(-50)).toBe('');
    });

    it('formats minutes correctly', () => {
      expect(formatCwDuration(45)).toBe('1m');
      expect(formatCwDuration(120)).toBe('2m');
      expect(formatCwDuration(3540)).toBe('59m');
    });

    it('formats hours and minutes correctly', () => {
      expect(formatCwDuration(3600)).toBe('1h');
      expect(formatCwDuration(5400)).toBe('1h 30m');
      expect(formatCwDuration(7260)).toBe('2h 1m');
    });
  });

  describe('getCwSubtitle', () => {
    it('formats series with remaining time when duration and position are present', () => {
      const item = {
        season: 1,
        episode: 3,
        position: 600,
        duration: 3000,
      };
      // Remaining: 2400s = 40m
      expect(getCwSubtitle(item)).toBe('S1 • E3 • 40m left');
    });

    it('formats series with "Almost done" when remaining time is less than 60s', () => {
      const item = {
        season: 2,
        episode: 5,
        position: 1770,
        duration: 1800,
      };
      // Remaining: 30s
      expect(getCwSubtitle(item)).toBe('S2 • E5 • Almost done');
    });

    it('formats series with "Finished" when position reaches or exceeds duration', () => {
      const item = {
        season: 1,
        episode: 1,
        position: 1800,
        duration: 1800,
      };
      expect(getCwSubtitle(item)).toBe('S1 • E1 • Finished');
    });

    it('formats series with watched time when only position is present', () => {
      const item = {
        season: 3,
        episode: 2,
        position: 900,
      };
      // 900s = 15m
      expect(getCwSubtitle(item)).toBe('S3 • E2 • 15m watched');
    });

    it('formats movie with remaining time when duration and position are present', () => {
      const item = {
        title: 'The Drama',
        position: 1800,
        duration: 7200,
        mediaType: 'movie',
      };
      // Remaining: 5400s = 1h 30m
      expect(getCwSubtitle(item)).toBe('1h 30m left');
    });

    it('formats movie with watched time when only position is present', () => {
      const item = {
        title: 'The Drama',
        position: 1200,
        mediaType: 'movie',
      };
      expect(getCwSubtitle(item)).toBe('20m watched');
    });

    it('formats movie with total duration when only duration is present', () => {
      const item = {
        title: 'The Drama',
        duration: 7200,
        mediaType: 'movie',
      };
      expect(getCwSubtitle(item)).toBe('2h');
    });

    it('formats movie with relative time from updatedAt when pos and dur are 0', () => {
      const item = {
        title: 'The Drama',
        updatedAt: Date.now() - 3600 * 1000,
        mediaType: 'movie',
      };
      expect(getCwSubtitle(item)).toBe('1h ago');
    });

    it('never displays series episode numbers for movies even if season and episode are present', () => {
      const movieWithAccidentalEp = {
        title: 'Inception',
        season: 1,
        episode: 1,
        position: 1800,
        duration: 7200,
        mediaType: 'movie',
      };
      expect(getCwSubtitle(movieWithAccidentalEp)).toBe('1h 30m left');

      const movieWithNoProgress = {
        title: 'Inception',
        season: 1,
        episode: 1,
        mediaType: 'movie',
      };
      expect(getCwSubtitle(movieWithNoProgress)).toBe('Movie');
    });

    it('falls back to mediaType descriptor if no progress or timestamp info is present', () => {
      expect(getCwSubtitle({ mediaType: 'movie' })).toBe('Movie');
      expect(getCwSubtitle({ mediaType: 'series' })).toBe('TV Series');
      expect(getCwSubtitle({})).toBe('Movie');
    });
  });
});
