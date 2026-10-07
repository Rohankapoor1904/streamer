const {
  _chooseStreamFileForTests: chooseStreamFile,
  _parseFileIndexForTests: parseFileIndex,
} = require('../../nodejs-assets/nodejs-project/torrent-gateway');

/**
 * Regression coverage for the gateway serving a torrent's readme .txt instead
 * of the movie. `Number(null) === 0`, so an absent fileIdx selected file 0 —
 * the first file of a YIFY release is "AhaShare.com.txt".
 */
describe('torrent-gateway stream file selection', () => {
  const files = [
    { name: 'AhaShare.com.txt', length: 59 },
    { name: 'Torrent downloaded from Demonoid.com - Copy.txt', length: 47 },
    { name: 'The.Shawshank.Redemption.1994.1080p.x264.YIFY.srt', length: 133443 },
    { name: 'The.Shawshank.Redemption.1994.1080p.x264.YIFY.mp4', length: 1722009470 },
    { name: 'WWW.YIFY-TORRENTS.COM.jpg', length: 130677 },
  ];

  test('treats absent fileIdx as "pick a video", not file 0', () => {
    expect(Number.isNaN(parseFileIndex(null))).toBe(true);
    expect(Number.isNaN(parseFileIndex(undefined))).toBe(true);
    expect(Number.isNaN(parseFileIndex(''))).toBe(true);
    expect(parseFileIndex('0')).toBe(0);
    expect(parseFileIndex('3')).toBe(3);
  });

  test('falls back to the largest video file when fileIdx is null', () => {
    const picked = chooseStreamFile({ files }, null);
    expect(picked.name).toBe('The.Shawshank.Redemption.1994.1080p.x264.YIFY.mp4');
  });

  test('honours an explicit fileIdx', () => {
    expect(chooseStreamFile({ files }, 2).name).toBe('The.Shawshank.Redemption.1994.1080p.x264.YIFY.srt');
  });

  test('falls back to the largest file when no video extension exists', () => {
    const noVideo = [
      { name: 'readme.txt', length: 59 },
      { name: 'big.bin', length: 9999 },
    ];
    expect(chooseStreamFile({ files: noVideo }, null).name).toBe('big.bin');
  });
});
