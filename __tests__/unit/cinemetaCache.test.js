import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  cache,
  getCached,
  getCachedListSync,
  getCachedOnboardingSync,
  prefetchStartupCatalog,
  setCache,
  MAX_CACHE_ENTRIES,
} from '../../src/utils/cinemeta';

describe('Cinemeta In-Memory LRU Cache', () => {
  beforeEach(() => {
    cache.clear();
  });

  it('stores and retrieves cached items', () => {
    setCache('key-1', { title: 'Movie 1' });
    const cached = getCached('key-1');
    expect(cached).not.toBeNull();
    expect(cached.data).toEqual({ title: 'Movie 1' });
  });

  it('strictly caps cache size at MAX_CACHE_ENTRIES (25) and evicts oldest items', () => {
    expect(MAX_CACHE_ENTRIES).toBe(25);

    // Insert 30 items
    for (let i = 1; i <= 30; i++) {
      setCache(`key-${i}`, { index: i });
    }

    expect(cache.size).toBe(MAX_CACHE_ENTRIES);
    // Keys 1 through 5 should have been evicted
    for (let i = 1; i <= 5; i++) {
      expect(getCached(`key-${i}`)).toBeNull();
    }
    // Keys 6 through 30 should still be present
    for (let i = 6; i <= 30; i++) {
      expect(getCached(`key-${i}`)).not.toBeNull();
    }
  });

  it('promotes accessed items in LRU order when getCached is called', () => {
    // Fill up to 25 items
    for (let i = 1; i <= 25; i++) {
      setCache(`key-${i}`, { index: i });
    }

    // Access key-1 so it becomes most recently used
    const item1 = getCached('key-1');
    expect(item1).not.toBeNull();

    // Now insert key-26, which should evict key-2 instead of key-1
    setCache('key-26', { index: 26 });

    expect(cache.size).toBe(MAX_CACHE_ENTRIES);
    expect(getCached('key-1')).not.toBeNull(); // key-1 survived!
    expect(getCached('key-2')).toBeNull();     // key-2 was evicted
  });

  it('updates existing key without increasing cache size', () => {
    setCache('same-key', { version: 1 });
    expect(cache.size).toBe(1);

    setCache('same-key', { version: 2 });
    expect(cache.size).toBe(1);
    expect(getCached('same-key').data).toEqual({ version: 2 });
  });

  it('pre-warms startup feeds via multiGet and exposes synchronous list reads', async () => {
    await AsyncStorage.setItem(
      '@cinemeta_trending:movie:0',
      JSON.stringify({ data: [{ id: 'tt1', name: 'Sample Movie' }], ts: Date.now() })
    );
    await AsyncStorage.setItem(
      '@cinemeta_now_playing:movie',
      JSON.stringify({ data: [{ id: 'tt2', name: 'Cinema Movie' }], ts: Date.now() })
    );

    expect(getCachedListSync('trending:movie:0')).toBeNull();
    await AsyncStorage.setItem('@adm_onboarding_completed', 'true');
    await prefetchStartupCatalog('movie');

    expect(getCachedOnboardingSync()).toBe(true);
    expect(getCachedListSync('trending:movie:0')).toEqual([{ id: 'tt1', name: 'Sample Movie' }]);
    expect(getCachedListSync('now_playing:movie')).toEqual([{ id: 'tt2', name: 'Cinema Movie' }]);
  });
});
