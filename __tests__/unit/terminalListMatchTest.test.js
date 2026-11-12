import { isExactTitleAndYearMatch } from '../../src/utils/ExtensionManager';

describe('Title and Season matching for The Terminal List & Series Disparity', () => {
  const meta = { name: 'The Terminal List', year: '2022', releaseInfo: '2022', season: 1, episode: 1 };

  test('matches world4u titles', () => {
    const t1 = 'The Terminal List (Season 01 – 02) Dual Audio (Hindi 5.1 – English) (Fixed) WEB Series WEB-DL 1080p 720p 480p HEVC';
    const res1 = isExactTitleAndYearMatch(meta, t1, 'series');
    expect(res1.match).toBe(true);

    const t2 = 'The Terminal List S01 Dual Audio [Hindi 5.1 – Eng 5.1] WEB Series 720p HDRip ESub x264 | All Episode';
    const res2 = isExactTitleAndYearMatch(meta, t2, 'series');
    expect(res2.match).toBe(true);
  });

  test('matches zeefliz titles', () => {
    const t = 'Download The Terminal List – Amazon Original (2022) Season 1 Dual Audio {Hindi English} 480p | 720p | 1080p WEB DL';
    const res = isExactTitleAndYearMatch(meta, t, 'series');
    expect(res.match).toBe(true);
  });

  test('matches kmmovies titles', () => {
    const t = '4K WEB-DL HDR DV ⭐ 7.9 COMPLETED Hindi, English The Terminal List S01-S02 (2026) Series Action Thriller';
    const res = isExactTitleAndYearMatch(meta, t, 'series');
    expect(res.match).toBe(true);
  });

  test('preserves movie sequel distinction while permitting series multi-season titles', () => {
    // Movies: Avatar (1) must NOT match Avatar 2
    const movieMeta = { name: 'Avatar', year: '2009' };
    const avatar2 = 'Avatar 2: The Way of Water (2022) 1080p BluRay';
    const avatarMatch = isExactTitleAndYearMatch(movieMeta, avatar2, 'movie');
    expect(avatarMatch.match).toBe(false);

    // Series: Reacher must match Reacher S01-S02 even with channel digits
    const reacherMeta = { name: 'Reacher', year: '2022', season: 1, episode: 1 };
    const reacherPost = 'Reacher (Season 1 - 2) Dual Audio [Hindi 5.1 - Eng 5.1] WEB-DL 1080p';
    const reacherMatch = isExactTitleAndYearMatch(reacherMeta, reacherPost, 'series');
    expect(reacherMatch.match).toBe(true);
  });
});
