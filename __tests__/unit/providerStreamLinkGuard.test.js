/**
 * Regression tests for the raw-postLink fallback guard in getStreamForProvider.
 *
 * MovieBox Web's stream module decodes `link` with JSON.parse (module-side
 * decodeLink contract) — passing the raw post URL used to crash every lookup
 * with: MovieBox Web stream failed: Unexpected token 'h', "https://of"...
 * is not valid JSON.
 */
jest.mock('../../src/utils/ProviderManager', () => ({
  providerManager: {
    getSearchPosts: jest.fn(),
    getMetaData: jest.fn(),
    getStream: jest.fn(),
    getEpisodes: jest.fn(),
  },
}));

jest.mock('axios', () => ({
  get: jest.fn(() => Promise.resolve({ data: '' })),
}));

import { extensionManager } from '../../src/utils/ExtensionManager';
import { providerManager } from '../../src/utils/ProviderManager';

describe('getStreamForProvider encoded-link guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    extensionManager.cachedModules.clear();
  });

  test('skips the raw postLink fallback for JSON-decoding stream modules (movieBoxWeb)', async () => {
    providerManager.getMetaData.mockResolvedValue({ linkList: [] });
    providerManager.getStream.mockResolvedValue([]);

    const results = await extensionManager.getStreamForProvider(
      'movieBoxWeb',
      'https://officialmoviebox.com/moviesDetail/some-detail-path',
      { name: 'Test Movie' },
      'movie',
    );

    expect(providerManager.getStream).not.toHaveBeenCalled();
    expect(results).toEqual([]);
  });

  test('still uses the raw postLink fallback for URL-based stream modules (drive)', async () => {
    providerManager.getMetaData.mockResolvedValue({ linkList: [] });
    providerManager.getStream.mockResolvedValue([
      { link: 'https://cdn.example/video.mp4', quality: '1080p' },
    ]);

    await extensionManager.getStreamForProvider(
      'drive',
      'https://moviesdrive.example/some-post',
      { name: 'Test Movie' },
      'movie',
    );

    expect(providerManager.getStream).toHaveBeenCalledTimes(1);
    expect(providerManager.getStream.mock.calls[0][0].link).toBe('https://moviesdrive.example/some-post');
  });

  test('meta linkList entries are still resolved for JSON-decoding modules', async () => {
    providerManager.getMetaData.mockResolvedValue({
      linkList: [
        { title: '1080p', link: JSON.stringify({ subject: { id: 1 }, resource: {} }) },
      ],
    });
    providerManager.getStream.mockResolvedValue([
      { link: 'https://cdn.example/video.m3u8', quality: '1080p' },
    ]);

    await extensionManager.getStreamForProvider(
      'movieBoxWeb',
      'https://officialmoviebox.com/moviesDetail/some-detail-path',
      { name: 'Test Movie' },
      'movie',
    );

    expect(providerManager.getStream).toHaveBeenCalledTimes(1);
    // The JSON-encoded link from the meta module must reach the stream
    // module untouched — not the raw post URL.
    expect(providerManager.getStream.mock.calls[0][0].link).toBe(
      JSON.stringify({ subject: { id: 1 }, resource: {} }),
    );
  });
});
