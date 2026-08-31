const fs = require('fs');
const path = require('path');

describe('torrent-streamer.js security configuration', () => {
  test('disables x-powered-by header on Express app', () => {
    const streamerPath = path.resolve(__dirname, '../../torrent-streamer.js');
    const content = fs.readFileSync(streamerPath, 'utf8');

    expect(content).toMatch(/app\.disable\s*\(\s*['"]x-powered-by['"]\s*\)/);
  });
});
