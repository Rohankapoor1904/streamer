import { isExactTitleAndYearMatch } from '../../src/utils/ExtensionManager';

/**
 * Regression coverage for the "clicked movie A, played movie B" bug.
 * Provider post titles are matched against the requested title; the old
 * substring + 30% word-overlap rules accepted releases that merely shared a
 * generic word ("The Fix" -> "Masters of the Universe FIX", "The Fixer").
 */
describe('isExactTitleAndYearMatch relevance', () => {
  const movie = (name, year = '2026') => ({ name, year });

  test('matches the requested title across alternate release spellings', () => {
    expect(isExactTitleAndYearMatch(movie('The Love Hypothesis'), 'The Love Hypothesis 2026 1080p', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('The Love Hypothesis'), 'The.Love.Hypothesis.2026.1080p.ITA-ENG.MULTI.WEBRip', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('The Love Hypothesis'), "The Love Hypothesis Il teorema dell'amore (2026) WEBRip", 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('Heartstopper: Forever'), 'Heartstopper Forever 2026 1080p', 'movie').match).toBe(true);
  });

  test('rejects posts that only share a generic word with the title', () => {
    expect(isExactTitleAndYearMatch(movie('The Fix'), 'The Fixer 2026 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('The Fix'), 'Masters of the Universe FIX 2026 2160p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Runner'), 'The Runner 2026 1080p WEBRip', 'movie').match).toBe(false);
  });

  test('rejects a conflicting release year', () => {
    expect(isExactTitleAndYearMatch(movie('Obsession'), 'Obsession 1976 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Colony'), 'The Colony 2013 1080p', 'movie').match).toBe(false);
  });

  test('matches franchise sequels with colon, subtitles, and numerals', () => {
    expect(isExactTitleAndYearMatch(movie('Avatar: The Way of Water', '2022'), 'Avatar 2 The Way of Water 2022 1080p UHD', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('Avatar: The Way of Water', '2022'), 'Avatar The Way of Water 2022 2160p', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('Deadpool & Wolverine', '2024'), 'Deadpool and Wolverine (2024) 1080p Dual Audio', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('Dune: Part Two', '2024'), 'Dune Part 2 2024 1080p WEBRip', 'movie').match).toBe(true);
  });

  test('rejects predecessor when sequel is requested or vice versa', () => {
    // 2009 Avatar should not match Avatar: The Way of Water (2022)
    expect(isExactTitleAndYearMatch(movie('Avatar: The Way of Water', '2022'), 'Avatar 2009 1080p BluRay', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Avatar', '2009'), 'Avatar 2 The Way of Water 2022 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Stree', '2018'), 'Stree 2 2024 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Stree 2', '2024'), 'Stree 2018 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Stree 2: Sarkate Ka Aatank', '2024'), 'Stree 2 2024 1080p', 'movie').match).toBe(true);
    expect(isExactTitleAndYearMatch(movie('Singham', '2011'), 'Singham Again 2024 1080p', 'movie').match).toBe(false);
    expect(isExactTitleAndYearMatch(movie('Alien', '1979'), 'Alien Romulus 2024 1080p', 'movie').match).toBe(false);
  });
});
