import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getContinueList,
  getSavedProgress,
  buildUniqueMediaId,
  saveContinuePosition,
  removeContinueItem,
  clearContinueList,
  markWatched,
} from '../../src/utils/continueWatching';

describe('ContinueWatching Service Unit Tests', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  describe('buildUniqueMediaId', () => {
    it('returns empty string if id is missing', () => {
      expect(buildUniqueMediaId()).toBe('');
      expect(buildUniqueMediaId(null)).toBe('');
    });

    it('returns base id when season and episode are undefined', () => {
      expect(buildUniqueMediaId('tt1234567')).toBe('tt1234567');
    });

    it('builds series episode id formatted as baseId:season:episode', () => {
      expect(buildUniqueMediaId('tt0903747', 1, 2)).toBe('tt0903747:1:2');
      expect(buildUniqueMediaId('tt0903747:1:1', 2, 5)).toBe('tt0903747:2:5');
    });
  });

  describe('saveContinuePosition & getSavedProgress for Movies', () => {
    it('saves and retrieves movie playback position accurately', async () => {
      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream.example.com/movie.mp4',
        title: 'Inception',
        position: 1850,
        duration: 8880,
        targetProvider: 'vegamovies',
        headers: { Referer: 'https://hubcloud.com' },
      });

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt1375666');
      expect(list[0].title).toBe('Inception');
      expect(list[0].position).toBe(1850);
      expect(list[0].duration).toBe(8880);
      expect(list[0].targetProvider).toBe('vegamovies');
      expect(list[0].headers).toEqual({ Referer: 'https://hubcloud.com' });

      const matchedById = await getSavedProgress({ id: 'tt1375666' });
      expect(matchedById).toBeTruthy();
      expect(matchedById.position).toBe(1850);

      const matchedByUrl = await getSavedProgress({ url: 'http://stream.example.com/movie.mp4' });
      expect(matchedByUrl).toBeTruthy();
      expect(matchedByUrl.position).toBe(1850);

      const matchedByTitle = await getSavedProgress({ title: 'inception' });
      expect(matchedByTitle).toBeTruthy();
      expect(matchedByTitle.position).toBe(1850);
    });

    it('deduplicates movie entry when same movie is played with different stream url', async () => {
      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream1.example.com/movie.mp4',
        title: 'Inception',
        position: 500,
        duration: 8880,
      });

      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream2.example.com/movie.mp4',
        title: 'Inception',
        position: 1200,
        duration: 8880,
      });

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].position).toBe(1200);
      expect(list[0].url).toBe('http://stream2.example.com/movie.mp4');
    });

    it('strips season and episode when mediaType is movie even if passed in save params', async () => {
      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream.example.com/movie.mp4',
        title: 'Inception',
        position: 1000,
        duration: 8000,
        season: 1,
        episode: 1,
        mediaType: 'movie',
      });

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt1375666');
      expect(list[0].season).toBeUndefined();
      expect(list[0].episode).toBeUndefined();
      expect(list[0].mediaType).toBe('movie');
    });

    it('sanitizes legacy movie entries on load by removing episode/season and colons from id', async () => {
      const legacyItems = [
        {
          id: 'tt1375666:1:1',
          url: 'http://stream.example.com/movie.mp4',
          title: 'Inception',
          position: 1000,
          duration: 8000,
          season: 1,
          episode: 1,
          mediaType: 'movie',
        },
      ];
      await AsyncStorage.setItem('@adm_continue_watching_v1', JSON.stringify(legacyItems));

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt1375666');
      expect(list[0].season).toBeUndefined();
      expect(list[0].episode).toBeUndefined();
      expect(list[0].mediaType).toBe('movie');
    });
  });

  describe('saveContinuePosition & getSavedProgress for TV Series Episodes', () => {
    it('shows ONLY ONE tile per series where user left off when multiple episodes are watched', async () => {
      // User watches S1E1
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e1.mp4',
        title: 'Breaking Bad',
        mediaTitle: 'Breaking Bad - Pilot',
        season: 1,
        episode: 1,
        mediaType: 'series',
        position: 600,
        duration: 3400,
        targetProvider: 'vegamovies',
      });

      // User watches S1E2
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e2.mp4',
        title: 'Breaking Bad',
        mediaTitle: "Breaking Bad - Cat's in the Bag...",
        season: 1,
        episode: 2,
        mediaType: 'series',
        position: 1540,
        duration: 2880,
        targetProvider: 'vegamovies',
      });

      // User watches S1E3
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e3.mp4',
        title: 'Breaking Bad',
        mediaTitle: "Breaking Bad - ...And the Bag's in the River",
        season: 1,
        episode: 3,
        mediaType: 'series',
        position: 720,
        duration: 2900,
        targetProvider: 'vegamovies',
      });

      const list = await getContinueList();
      // MUST only have 1 single tile for the series!
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt0903747:1:3');
      expect(list[0].season).toBe(1);
      expect(list[0].episode).toBe(3);
      expect(list[0].position).toBe(720);
      expect(list[0].targetProvider).toBe('vegamovies');

      // Verify progress for each episode is preserved and retrievable
      const ep3 = await getSavedProgress({ id: 'tt0903747', season: 1, episode: 3 });
      expect(ep3).toBeTruthy();
      expect(ep3.position).toBe(720);

      const ep2 = await getSavedProgress({ id: 'tt0903747', season: 1, episode: 2 });
      expect(ep2).toBeTruthy();
      expect(ep2.position).toBe(1540);

      const ep1 = await getSavedProgress({ id: 'tt0903747', season: 1, episode: 1 });
      expect(ep1).toBeTruthy();
      expect(ep1.position).toBe(600);

      // Verify unwatched next episode (S1E4) strictly returns null and does NOT inherit another episode's progress
      const ep4 = await getSavedProgress({ id: 'tt0903747', season: 1, episode: 4 });
      expect(ep4).toBeNull();

      const ep4ByTitle = await getSavedProgress({ title: 'Breaking Bad', season: 1, episode: 4 });
      expect(ep4ByTitle).toBeNull();

      const ep4ByUrl = await getSavedProgress({ url: 'http://stream.example.com/s1e1.mp4', season: 1, episode: 4 });
      expect(ep4ByUrl).toBeNull();
    });

    it('collapses legacy multiple-episode tiles for the same series into a single tile on load', async () => {
      const legacyItems = [
        {
          id: 'tt0903747:1:3',
          seriesId: 'tt0903747',
          title: 'Breaking Bad',
          mediaTitle: 'Breaking Bad',
          season: 1,
          episode: 3,
          position: 1000,
          duration: 3000,
          updatedAt: 3000,
        },
        {
          id: 'tt0903747:1:2',
          seriesId: 'tt0903747',
          title: 'Breaking Bad',
          mediaTitle: 'Breaking Bad',
          season: 1,
          episode: 2,
          position: 1500,
          duration: 3000,
          updatedAt: 2000,
        },
        {
          id: 'tt0903747:1:1',
          seriesId: 'tt0903747',
          title: 'Breaking Bad',
          mediaTitle: 'Breaking Bad',
          season: 1,
          episode: 1,
          position: 2500,
          duration: 3000,
          updatedAt: 1000,
        },
      ];
      await AsyncStorage.setItem('@adm_continue_watching_v1', JSON.stringify(legacyItems));

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].episode).toBe(3);
      expect(list[0].position).toBe(1000);
    });

    it('updates existing episode progress when replayed without creating duplicate cards', async () => {
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e1.mp4',
        title: 'Breaking Bad',
        season: 1,
        episode: 1,
        position: 200,
        duration: 3000,
      });

      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e1_alt.mp4',
        title: 'Breaking Bad',
        season: 1,
        episode: 1,
        position: 800,
        duration: 3000,
      });

      const list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt0903747:1:1');
      expect(list[0].position).toBe(800);
    });
  });

  describe('removeContinueItem and clearContinueList', () => {
    it('removes a specific item by id or series episode', async () => {
      await saveContinuePosition({
        id: 'tt0903747',
        url: 'http://stream.example.com/s1e1.mp4',
        title: 'Breaking Bad',
        season: 1,
        episode: 1,
        position: 500,
        duration: 3000,
      });

      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream.example.com/movie.mp4',
        title: 'Inception',
        position: 1000,
        duration: 8000,
      });

      let list = await getContinueList();
      expect(list.length).toBe(2);

      await removeContinueItem('tt0903747', 1, 1);
      list = await getContinueList();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('tt1375666');

      await clearContinueList();
      list = await getContinueList();
      expect(list.length).toBe(0);
    });

    it('marks item watched by removing it from the active continue watching list', async () => {
      await saveContinuePosition({
        id: 'tt1375666',
        url: 'http://stream.example.com/movie.mp4',
        title: 'Inception',
        position: 1000,
        duration: 8000,
      });

      let list = await getContinueList();
      expect(list.length).toBe(1);

      await markWatched('tt1375666');
      list = await getContinueList();
      expect(list.length).toBe(0);
    });
  });
});
