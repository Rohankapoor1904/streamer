const fs = require('fs');
const path = require('path');
const { matchesRequestedTitle, normalizeInfoHash } = require('../../torrentio_addon/server');

describe('Torrentio Addon Security Configuration', () => {
  test('disables x-powered-by header on Express app instance', () => {
    const serverPath = path.join(__dirname, '../../torrentio_addon/server.js');
    const serverCode = fs.readFileSync(serverPath, 'utf8');

    expect(serverCode).toMatch(/app\.disable\(\s*['"]x-powered-by['"]\s*\)/);
  });
});

describe('Torrentio Addon relevance guard', () => {
  test('keeps legitimate releases for the requested title', () => {
    expect(matchesRequestedTitle('The Love Hypothesis (2026) [1080p] [BluRay]', 'The Love Hypothesis', '2026')).toBe(true);
    expect(matchesRequestedTitle('The.Love.Hypothesis.2026.1080p.ITA-ENG.MULTI.WEBRip', 'The Love Hypothesis', '2026')).toBe(true);
    expect(matchesRequestedTitle('Verity 2026 1080p WEB-DL', 'Verity', '2026')).toBe(true);
    expect(matchesRequestedTitle('Heartstopper Forever 2026 1080p', 'Heartstopper: Forever', '2026')).toBe(true);
  });

  test('rejects fuzzy apibay matches that are a different title', () => {
    // "The Fix 2026" search returns unrelated releases that merely contain "fix".
    expect(matchesRequestedTitle('Masters.Of.The.Universe.2026.FIX.2160p.WEB-DL', 'The Fix', '2026')).toBe(false);
    expect(matchesRequestedTitle('[OnlyFans] My Landlord Showed Up to Fix The Walls (2026)', 'The Fix', '2026')).toBe(false);
    expect(matchesRequestedTitle('Flames Dot Malik - The Fix 2 (2026)', 'The Fix', '2026')).toBe(false);
    // Single-word title must lead the release name, not merely appear.
    expect(matchesRequestedTitle('The Runner 2026 1080p WEBRip', 'Runner', '2026')).toBe(false);
  });

  test('rejects releases carrying an explicit conflicting year', () => {
    expect(matchesRequestedTitle('Obsession 1976 1080p', 'Obsession', '2026')).toBe(false);
    expect(matchesRequestedTitle('The Colony 2013 1080p', 'Colony', '2026')).toBe(false);
  });

  test('normalizes info hashes consistently', () => {
    expect(normalizeInfoHash('948E3BAA685137616649CCFFC34BB6E3A95C2082')).toBe('948e3baa685137616649ccffc34bb6e3a95c2082');
  });
});
