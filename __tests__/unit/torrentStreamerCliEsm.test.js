const fs = require('fs');
const path = require('path');

describe('torrent-streamer.js ESM dependency loading', () => {
  test('does not require ESM-only webtorrent or mime synchronously at top level', () => {
    const streamerPath = path.resolve(__dirname, '../../torrent-streamer.js');
    const source = fs.readFileSync(streamerPath, 'utf8');

    expect(source).not.toMatch(/^\s*(?:const|let|var)\s+\w+\s*=\s*require\(['"]webtorrent['"]\)/m);
    expect(source).not.toMatch(/^\s*(?:const|let|var)\s+\w+\s*=\s*require\(['"]mime['"]\)/m);
    expect(source).toMatch(/import\(['"]webtorrent['"]\)/);
    expect(source).toMatch(/import\(['"]mime['"]\)/);
  });

  test('resolves ESM default exports for webtorrent and mime@4 default.getType', async () => {
    jest.resetModules();

    const MockWebTorrent = jest.fn().mockImplementation(() => ({
      get: jest.fn(() => null),
      add: jest.fn(),
      remove: jest.fn(),
      destroy: jest.fn(),
    }));

    const mimeV4Instance = {
      _marker: 'mime-v4-instance',
      getType(filename) {
        if (this._marker !== 'mime-v4-instance') {
          throw new TypeError('Cannot read private member from an object whose class did not declare it');
        }
        return String(filename).endsWith('.mkv') ? 'video/x-matroska' : null;
      },
    };

    jest.doMock('webtorrent', () => ({
      __esModule: true,
      default: MockWebTorrent,
    }));
    jest.doMock('mime', () => ({
      __esModule: true,
      default: mimeV4Instance,
    }));

    const streamer = require('../../torrent-streamer');
    expect(streamer.client).toBeNull();

    const client = await streamer.ensureClient();
    expect(MockWebTorrent).toHaveBeenCalledTimes(1);
    expect(streamer.client).toBe(client);

    // Preserves `this` binding for mime@4 default.getType and falls back cleanly on unknown types
    expect(streamer.getMimeType('movie.mkv')).toBe('video/x-matroska');
    expect(streamer.getMimeType('episode.mp4')).toBe('video/mp4');
    expect(streamer.getMimeType('unknown.bin')).toBe('application/octet-stream');
  });
});
