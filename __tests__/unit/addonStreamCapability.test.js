/**
 * Catalog-only Stremio addons (TMDB, TorrentFreaks Top-10, Torrent Catalogs,
 * ...) never declare a 'stream' resource. Querying their /stream/... endpoints
 * 404s on every search — fetchStreamsFromAddon must skip them up front.
 */
import { isStreamCapableAddon, fetchStreamsFromAddon } from '../../src/utils/addons';

describe('addon stream capability gating', () => {
  test('isStreamCapableAddon handles the manifest resource shapes', () => {
    // Unknown / legacy manifests without resources → still attempted.
    expect(isStreamCapableAddon(null)).toBe(true);
    expect(isStreamCapableAddon(undefined)).toBe(true);
    expect(isStreamCapableAddon([])).toBe(true);

    // Modern object-shaped resources.
    expect(isStreamCapableAddon([{ name: 'stream', types: ['movie'] }])).toBe(true);
    expect(isStreamCapableAddon([{ name: 'catalog', types: ['movie'] }])).toBe(false);
    expect(isStreamCapableAddon([
      { name: 'catalog', types: ['movie'] },
      { name: 'meta', types: ['movie'] },
    ])).toBe(false);

    // Legacy string-shaped resources.
    expect(isStreamCapableAddon(['catalog', 'stream', 'meta'])).toBe(true);
    expect(isStreamCapableAddon(['catalog', 'meta'])).toBe(false);
  });

  test('fetchStreamsFromAddon skips catalog-only addons without any HTTP call', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({}),
    });

    const results = await fetchStreamsFromAddon(
      {
        id: 'tmdb-addon',
        name: 'The Movie Database Addon',
        baseUrl: 'https://94c8cb9f702d-tmdb-addon.baby-beamup.club',
        resources: [{ name: 'catalog', types: ['movie', 'series'] }],
      },
      'movie',
      'tt1234567',
      null,
      null,
      null,
    );

    expect(results).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  test('fetchStreamsFromAddon still queries addons that declare streams', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ streams: [{ title: '1080p', url: 'https://cdn.example/v.mp4' }] }),
    });

    const results = await fetchStreamsFromAddon(
      {
        id: 'torrentio',
        name: 'Torrentio',
        baseUrl: 'https://torrentio.strem.fun',
        resources: [{ name: 'stream', types: ['movie', 'series'] }],
      },
      'movie',
      'tt1234567',
      null,
      null,
      null,
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(results.length).toBe(1);
    expect(results[0].addonName).toBe('Torrentio');
    fetchSpy.mockRestore();
  });
});
