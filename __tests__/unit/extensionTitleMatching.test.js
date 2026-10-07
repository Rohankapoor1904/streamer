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
});
