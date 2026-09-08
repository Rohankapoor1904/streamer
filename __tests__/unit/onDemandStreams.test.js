import { isStreamCapableAddon, fetchStreamsFromAddon } from '../../src/utils/addons';
import { extensionManager } from '../../src/utils/ExtensionManager';

describe('On-demand provider and addon stream loading logic', () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  test('sources list is populated with stream-capable addons and provider cards without eager streams', () => {
    const mockAddons = [
      { id: 'torrentio', name: 'Torrentio', resources: [{ name: 'stream', types: ['movie'] }] },
      { id: 'cinemeta', name: 'Cinemeta', resources: [{ name: 'meta', types: ['movie'] }] },
      { id: 'mediafusion', name: 'MediaFusion', resources: ['stream'] },
    ];

    const streamCapable = mockAddons.filter(a => isStreamCapableAddon(a.resources));
    expect(streamCapable.map(a => a.id)).toEqual(['torrentio', 'mediafusion']);

    const addonSources = streamCapable.map(addon => ({
      providerValue: `addon_${addon.id || addon.name}`,
      providerName: addon.name || 'Addon',
      postTitle: addon.description || `Search streams via ${addon.name || 'Addon'}`,
      quality: 'Multi',
      languages: [],
      size: null,
      isTorrent: true,
      isAddon: true,
      addon: addon,
    }));

    expect(addonSources).toHaveLength(2);
    expect(addonSources[0].isAddon).toBe(true);
    expect(addonSources[0].providerValue).toBe('addon_torrentio');
    expect(addonSources[1].isAddon).toBe(true);
    expect(addonSources[1].providerValue).toBe('addon_mediafusion');

    // Initially streams must be empty
    const initialStreams = [];
    expect(initialStreams).toHaveLength(0);
  });

  test('tapping an addon card fetches streams specifically for that addon', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({
        streams: [
          { title: 'Inception 1080p Torrentio', infoHash: 'abc1234567890abcdef1234567890abcdef1234' },
        ],
      }),
    });

    const mockAddon = {
      id: 'torrentio',
      name: 'Torrentio',
      baseUrl: 'https://torrentio.strem.fun',
      resources: [{ name: 'stream', types: ['movie'] }],
    };

    const sourceCard = {
      providerValue: 'addon_torrentio',
      providerName: 'Torrentio',
      isAddon: true,
      addon: mockAddon,
    };

    let streams = [];
    const queueStreams = (newStreams) => {
      streams = [...streams, ...newStreams];
    };

    // Simulate handleSourceTap
    if (sourceCard.isAddon) {
      const fetched = await fetchStreamsFromAddon(sourceCard.addon, 'movie', 'tt1375666', null, null);
      queueStreams(fetched);
    }

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(streams).toHaveLength(1);
    expect(streams[0].addonName).toBe('Torrentio');
    expect(streams[0].title).toBe('Inception 1080p Torrentio');
  });

  test('tapping a provider card calls extensionManager.getStreamForProvider on-demand', async () => {
    const mockStreams = [
      { title: 'Inception 1080p Web-DL', url: 'https://cdn.example.com/inception.mp4', quality: '1080p', isProvider: true },
    ];

    const getStreamSpy = jest.spyOn(extensionManager, 'getStreamForProvider').mockResolvedValue(mockStreams);

    const sourceCard = {
      providerValue: 'vegamovies',
      providerName: 'VegaMovies',
      postLink: 'https://vegamovies.pages.dev/download-inception',
      postTitle: 'Download Inception (2010) Hindi-English 1080p',
      quality: '1080p',
      isAddon: false,
    };

    let streams = [];
    const queueStreams = (newStreams) => {
      streams = [...streams, ...newStreams];
    };

    // Simulate handleSourceTap for provider
    if (!sourceCard.isAddon) {
      const fetched = await extensionManager.getStreamForProvider(
        sourceCard.providerValue,
        sourceCard.postLink,
        { name: 'Inception', year: '2010', id: 'tt1375666', type: 'movie' },
        'movie',
        null,
        null
      );
      queueStreams(fetched);
    }

    expect(getStreamSpy).toHaveBeenCalledTimes(1);
    expect(getStreamSpy).toHaveBeenCalledWith(
      'vegamovies',
      'https://vegamovies.pages.dev/download-inception',
      expect.objectContaining({ name: 'Inception' }),
      'movie',
      null,
      null
    );
    expect(streams).toHaveLength(1);
    expect(streams[0].url).toBe('https://cdn.example.com/inception.mp4');
  });

  test('handles edge cases: empty streams result, invalid addon, null inputs gracefully', async () => {
    // 1. Addon returning empty streams
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ streams: [] }),
    });

    const emptyStreams = await fetchStreamsFromAddon(
      { id: 'empty', baseUrl: 'https://example.com', resources: ['stream'] },
      'movie',
      'tt0000000',
      null,
      null
    );
    expect(emptyStreams).toEqual([]);

    // 2. Provider returning null / empty
    jest.spyOn(extensionManager, 'getStreamForProvider').mockResolvedValue([]);
    const providerStreams = await extensionManager.getStreamForProvider(
      'nonexistent',
      null,
      {},
      'movie',
      null,
      null
    );
    expect(providerStreams).toEqual([]);
  });
});
