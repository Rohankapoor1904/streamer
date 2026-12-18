const http = require('http');

// mime@4 is ESM-only; mock it cleanly so CommonJS Jest transforms torrent-streamer.js without ESM loader flags.
jest.mock('mime', () => ({
  getType: (filename = '') => (String(filename).endsWith('.mkv') ? 'video/x-matroska' : 'video/mp4'),
}));

// Mock WebTorrent cleanly so importing torrent-streamer.js never binds DHT/UDP sockets in Jest.
const mockTorrentRegistry = new Map();
const mockAddedOptions = [];

jest.mock('webtorrent', () => {
  const MockEventEmitter = require('events');
  return jest.fn().mockImplementation(() => ({
    get: jest.fn((infoHash) => mockTorrentRegistry.get(infoHash) || null),
    add: jest.fn((magnet, opts) => {
      mockAddedOptions.push({ magnet, opts });
      const infoHashMatch = String(magnet).match(/btih:([a-zA-Z0-9]+)/i);
      const infoHash = infoHashMatch ? infoHashMatch[1].toLowerCase() : 'mockhash';
      const torrent = Object.assign(new MockEventEmitter(), {
        infoHash,
        name: `Torrent ${infoHash}`,
        path: opts.path,
        pieceLength: 1024 * 1024, // 1 MiB pieces
        ready: true,
        done: false,
        progress: 0,
        downloaded: 0,
        downloadSpeed: 0,
        uploaded: 0,
        ratio: 0,
        files: [],
        select: jest.fn(),
        deselect: jest.fn(),
        critical: jest.fn(),
        destroy: jest.fn(),
      });
      mockTorrentRegistry.set(infoHash, torrent);
      return torrent;
    }),
    remove: jest.fn((torrent) => {
      if (torrent?.infoHash) mockTorrentRegistry.delete(torrent.infoHash);
      if (typeof torrent?.destroy === 'function') torrent.destroy();
    }),
    destroy: jest.fn(),
  }));
});

const {
  app,
  activeTorrents,
  STORE_CACHE_SLOTS,
  computeSeekPieceWindow,
  prioritizeStreamRange,
  evictIdleTorrents,
  getOrCreateManaged,
} = require('../../torrent-streamer');

const {
  searchAllAddons,
  fetchStreamsFromAddon,
  extractBaseMediaId,
} = require('../../src/utils/addons');

const {
  rankEpisodeCandidates,
  pickPreferredStream,
} = require('../../src/utils/playbackQuality');

const {
  buildVlcInitOptions,
  shouldShowMidPlayBuffering,
  isSameGatewayTorrentSession,
} = require('../../src/screens/player/playerHelpers');

const {
  normalizeEpisodeTransitionInput,
} = require('../../src/screens/player/nextEpisodeHelpers');

describe('Torrent Gateway Seek Prioritization, VLC Options & Episode Resolution Helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    activeTorrents.clear();
    mockTorrentRegistry.clear();
    mockAddedOptions.length = 0;
  });

  describe('1. torrent-streamer.js cache slots, Range piece prioritization, and abort cleanup', () => {
    test('uses valid sequential strategy and increased storeCacheSlots (120-150)', async () => {
      expect(STORE_CACHE_SLOTS).toBeGreaterThanOrEqual(120);
      expect(STORE_CACHE_SLOTS).toBeLessThanOrEqual(150);

      const hash = 'a'.repeat(40);
      await getOrCreateManaged(hash, []);
      expect(mockAddedOptions).toHaveLength(1);
      expect(mockAddedOptions[0].opts.strategy).toBe('sequential');
      expect(mockAddedOptions[0].opts.storeCacheSlots).toBe(STORE_CACHE_SLOTS);
    });

    test('computeSeekPieceWindow computes exact piece indices, 8-12 critical pieces, and 20-30MB lookahead', () => {
      const oneMB = 1024 * 1024;
      const win = computeSeekPieceWindow({
        fileOffset: 10 * oneMB,
        fileLength: 500 * oneMB,
        pieceLength: oneMB,
        rangeStart: 100 * oneMB,
        rangeEnd: 101 * oneMB, // small 1MB player probe range
      });

      expect(win).not.toBeNull();
      // reqStartPiece = Math.floor((10 + 100) * 1MB / 1MB) = 110
      expect(win.reqStartPiece).toBe(110);
      expect(win.reqEndPiece).toBe(111);
      // Critical count between 8 and 12 pieces
      const critCount = win.criticalEndPiece - win.criticalStartPiece + 1;
      expect(critCount).toBeGreaterThanOrEqual(8);
      expect(critCount).toBeLessThanOrEqual(12);
      // Lookahead window covers ~20-30MB (20-30 pieces at 1MB/piece)
      const lookaheadCount = win.lookaheadEndPiece - win.lookaheadStartPiece + 1;
      expect(lookaheadCount).toBeGreaterThanOrEqual(20);
      expect(lookaheadCount).toBeLessThanOrEqual(30);
    });

    test('prioritizeStreamRange marks critical + lookahead pieces and deselects superseded rapid seeks', () => {
      const oneMB = 1024 * 1024;
      const torrent = {
        pieceLength: oneMB,
        select: jest.fn(),
        deselect: jest.fn(),
        critical: jest.fn(),
      };
      const file = { name: 'episode.mkv', path: 'episode.mkv', offset: 0, length: 400 * oneMB };
      const managed = { torrent, seekSelections: new Map() };

      const w1 = prioritizeStreamRange(managed, file, 50 * oneMB, 52 * oneMB);
      expect(torrent.critical).toHaveBeenCalledWith(w1.criticalStartPiece, w1.criticalEndPiece);
      expect(torrent.select).toHaveBeenCalledWith(w1.lookaheadStartPiece, w1.lookaheadEndPiece, true);
      expect(torrent.deselect).not.toHaveBeenCalled();

      // Rapid second seek supersedes first seek selection cleanly
      const w2 = prioritizeStreamRange(managed, file, 150 * oneMB, 152 * oneMB);
      expect(torrent.deselect).toHaveBeenCalledTimes(1);
      expect(torrent.deselect).toHaveBeenCalledWith(w1.lookaheadStartPiece, w1.lookaheadEndPiece, true);
      expect(torrent.critical).toHaveBeenLastCalledWith(w2.criticalStartPiece, w2.criticalEndPiece);
      expect(torrent.select).toHaveBeenLastCalledWith(w2.lookaheadStartPiece, w2.lookaheadEndPiece, true);
    });

    test('evictIdleTorrents removes idle activeStreams===0 torrents on new infoHash while keeping active ones', async () => {
      const hashIdle = 'b'.repeat(40);
      const hashActive = 'c'.repeat(40);
      const hashNew = 'd'.repeat(40);

      const managedIdle = await getOrCreateManaged(hashIdle, []);
      managedIdle.activeStreams = 0;

      const managedActive = await getOrCreateManaged(hashActive, []);
      managedActive.activeStreams = 1;

      await getOrCreateManaged(hashNew, []);
      expect(activeTorrents.has(hashIdle)).toBe(false);
      expect(activeTorrents.has(hashActive)).toBe(true);
      expect(activeTorrents.has(hashNew)).toBe(true);

      // Keep clean empty map after test
      evictIdleTorrents('');
    });

    test('HTTP /api/stream prioritizes seek Range offset and cleanly destroys readStream once on rapid client abort', async () => {
      const oneMB = 1024 * 1024;
      const hash = 'e'.repeat(40);
      const createdStreams = [];
      let allowAutoPush = false;

      const fakeFile = {
        name: 'show-ep1.mkv',
        path: 'show-ep1.mkv',
        offset: 0,
        length: 200 * oneMB,
        select: jest.fn(),
        deselect: jest.fn(),
        createReadStream: jest.fn(({ start } = {}) => {
          const { Readable } = require('stream');
          const rs = new Readable({
            read() {
              if (!allowAutoPush) return;
              this.push(Buffer.from('first-chunk-bytes'));
              allowAutoPush = false;
            },
          });
          rs.destroy = jest.fn(rs.destroy.bind(rs));
          createdStreams.push({ start, rs });
          return rs;
        }),
      };

      const managed = {
        torrent: {
          infoHash: hash,
          name: 'Show',
          path: 'mock',
          pieceLength: oneMB,
          ready: true,
          done: false,
          files: [fakeFile],
          select: jest.fn(),
          deselect: jest.fn(),
          critical: jest.fn(),
          destroy: jest.fn(),
        },
        lastAccess: Date.now(),
        activeStreams: 0,
        pendingPrepares: 0,
        readyPromise: Promise.resolve(),
        seekSelections: new Map(),
      };
      activeTorrents.set(hash, managed);

      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();

      try {
        allowAutoPush = true;
        await new Promise((resolve, reject) => {
          const req = http.get(
            {
              host: '127.0.0.1',
              port,
              path: `/api/stream?infoHash=${hash}&fileIdx=0`,
              headers: { Range: `bytes=${60 * oneMB}-${62 * oneMB}` },
            },
            (res) => {
              expect(res.statusCode).toBe(206);
              res.once('data', () => {
                // Simulate rapid seek abort on client HTTP range socket
                req.destroy();
                setTimeout(resolve, 40);
              });
            }
          );
          req.on('error', (err) => {
            if (err?.code !== 'ECONNRESET') reject(err);
          });
        });

        expect(createdStreams).toHaveLength(1);
        expect(createdStreams[0].start).toBe(60 * oneMB);
        expect(createdStreams[0].rs.destroy).toHaveBeenCalled();
        expect(managed.torrent.critical).toHaveBeenCalledWith(60, expect.any(Number));
        expect(managed.activeStreams).toBe(0);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  describe('2. VLC localhost tuning & mid-play buffering suppression', () => {
    test('buildVlcInitOptions removes frame-skipping flags and lowers caching on localhost gateway streams', () => {
      const remoteOpts = buildVlcInitOptions({}, true);
      const localOpts = buildVlcInitOptions({}, true, { isLocalhost: true });

      expect(remoteOpts).toContain('--network-caching=5000');
      expect(localOpts).toContain('--network-caching=4000');
      expect(localOpts).toContain('--file-caching=2000');

      [remoteOpts, localOpts].forEach((opts) => {
        expect(opts).not.toContain('--drop-late-frames');
        expect(opts).not.toContain('--skip-frames');
        expect(opts).toContain('--input-fast-seek');
        expect(opts).toContain('--http-reconnect');
      });
    });

    test('shouldShowMidPlayBuffering suppresses brief seek refills while showing genuine stalls', () => {
      const now = 50000;
      expect(
        shouldShowMidPlayBuffering({
          overlayDismissed: true,
          isBufferingSignal: true,
          lastBufferRate: 25,
          hasResumeWatchdog: false,
          isSeeking: false,
          pendingSeekActive: false,
          nowMs: now,
          lastProgressRealTimeMs: now - 3000,
          lastSeekIssuedMs: now - 400, // 400ms after seek
        })
      ).toBe(false);

      expect(
        shouldShowMidPlayBuffering({
          overlayDismissed: true,
          isBufferingSignal: true,
          lastBufferRate: 25,
          hasResumeWatchdog: false,
          isSeeking: false,
          pendingSeekActive: false,
          nowMs: now,
          lastProgressRealTimeMs: now - 3000,
          lastSeekIssuedMs: now - 3000, // real stall long after seek
        })
      ).toBe(true);
    });

    test('isSameGatewayTorrentSession distinguishes same season-pack infoHash from different torrent hashes', () => {
      const h1 = '1'.repeat(40);
      const h2 = '2'.repeat(40);
      expect(
        isSameGatewayTorrentSession(
          `http://127.0.0.1:3045/api/stream?infoHash=${h1}&fileIdx=0`,
          `http://127.0.0.1:3045/api/stream?infoHash=${h1}&fileIdx=1`
        )
      ).toBe(true);
      expect(
        isSameGatewayTorrentSession(
          `http://127.0.0.1:3045/api/stream?infoHash=${h1}&fileIdx=0`,
          `http://127.0.0.1:3045/api/stream?infoHash=${h2}&fileIdx=0`
        )
      ).toBe(false);
    });
  });

  describe('3. Episode query ID normalization, incremental addon search & stream ranking', () => {
    test('extractBaseMediaId & fetchStreamsFromAddon preserve tmdb: prefixes and handle season 0 specials', async () => {
      expect(extractBaseMediaId('tmdb:1399')).toBe('tmdb:1399');
      expect(extractBaseMediaId('tmdb:1399:1:2')).toBe('tmdb:1399');
      expect(extractBaseMediaId('tt0944947:1:5')).toBe('tt0944947');

      const mockResolver = jest.fn().mockResolvedValue([{ title: 'Special S0E1', url: 'https://cdn.example/s0e1.mp4' }]);
      const addon = { id: 'test.specials', name: 'Specials', resolver: mockResolver };
      const res = await fetchStreamsFromAddon(addon, 'series', 'tmdb:1399:0:1', 0, 1);

      expect(mockResolver).toHaveBeenCalledWith(expect.objectContaining({
        id: 'tmdb:1399',
        season: 0,
        episode: 1,
      }));
      expect(res).toHaveLength(1);
    });

    test('searchAllAddons keeps streams from fast addons even if another addon hangs and caller aborts', async () => {
      const ctrl = new AbortController();
      const fastAddon = {
        id: 'addon.fast',
        name: 'Fast Addon',
        resolver: jest.fn(async () => [{ title: 'Fast S1E2 1080p', url: 'https://cdn.example/fast.mp4', quality: '1080p' }]),
      };
      const slowHangingAddon = {
        id: 'addon.slow',
        name: 'Slow Hanging Addon',
        resolver: () => new Promise(() => {}),
      };

      const streamedBatches = [];
      const promise = searchAllAddons(
        [fastAddon, slowHangingAddon],
        'series',
        'tt0944947',
        1,
        2,
        (chunk) => streamedBatches.push(chunk),
        ctrl.signal
      );

      setTimeout(() => ctrl.abort(), 80);
      const result = await promise;
      expect(streamedBatches.length).toBeGreaterThanOrEqual(1);
      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result[0].title).toBe('Fast S1E2 1080p');
    });

    test('normalizeEpisodeTransitionInput cleans provider.* from addonId and aligns metadata across entrypoints', () => {
      const normalized = normalizeEpisodeTransitionInput({
        targetSeason: 0,
        targetEpisode: 4,
        targetTitle: 'Special 4',
        isAutoNext: true,
        episodeObj: { season: 0, episodeNumber: 4, link: 'https://prov.example/ep4' },
        routeParams: {
          targetProvider: 'moviesdrive',
          targetAddonId: 'provider.moviesdrive',
          quality: '1080p',
          targetPostLink: 'https://prov.example/show',
        },
        activeUrl: `http://127.0.0.1:3045/api/stream?infoHash=${'f'.repeat(40)}&fileIdx=2`,
      });

      expect(normalized.season).toBe(0);
      expect(normalized.episode).toBe(4);
      expect(normalized.provider).toBe('moviesdrive');
      expect(normalized.addonId).toBeNull();
      expect(normalized.quality).toBe('1080p');
      expect(normalized.infoHash).toBe('f'.repeat(40));
      expect(normalized.episodeLink).toBe('https://prov.example/ep4');
    });

    test('rankEpisodeCandidates enforces same provider+quality > same provider closest quality > cross-provider fallback', () => {
      const sameProv1080 = { addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '1080p', url: 'same-1080' };
      const sameProv720 = { addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '720p', url: 'same-720' };
      const sameProv360 = { addonId: 'provider.moviesdrive', server: 'FilePress', quality: '360p', url: 'same-360' };
      const otherProv1080 = { addonId: 'provider.other', server: 'Other', quality: '1080p', url: 'other-1080' };

      const pref = { targetProvider: 'moviesdrive', addonId: 'provider.moviesdrive', server: 'HubCloud', quality: '1080p' };

      // 1. Same provider + exact resolution beats other provider + same resolution
      const r1 = rankEpisodeCandidates([otherProv1080, sameProv720, sameProv1080], pref, pickPreferredStream([otherProv1080, sameProv720, sameProv1080], pref));
      expect(r1[0].url).toBe('same-1080');
      expect(r1[1].url).toBe('same-720');

      // 2. When 1080p is missing on same provider, same provider closest resolution (720p) beats 360p and beats other provider
      const r2 = rankEpisodeCandidates([sameProv360, otherProv1080, sameProv720], pref);
      expect(r2[0].url).toBe('same-720');
      expect(r2[1].url).toBe('same-360');
      expect(r2[2].url).toBe('other-1080');
    });
  });
});
