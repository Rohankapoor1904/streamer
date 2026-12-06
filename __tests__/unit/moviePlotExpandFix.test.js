import fs from 'fs';
import path from 'path';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }), { virtual: true });
jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: require('../../src/styles/theme').darkTheme,
    isDark: true,
  }),
}));
jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    addDownload: jest.fn(),
    isLiked: jest.fn(() => false),
    toggleLikeItem: jest.fn(),
    settings: {},
  }),
}));

const { shouldShowPlotToggle } = require('../../src/screens/MovieDetailsScreen');

describe('MovieDetailsScreen Plot Show More / Show Less Toggle', () => {
  it('detects overflow consistently even for 115-179 char or multi-line descriptions before layout fires', () => {
    expect(shouldShowPlotToggle('', null, false)).toBe(false);
    expect(shouldShowPlotToggle('Short overview under 110 chars.', null, false)).toBe(false);

    const midLenOverview = 'A retired detective returns to a quiet coastal town when a decade-old disappearance resurfaces in strange ways across town.';
    expect(midLenOverview.length).toBeLessThan(180);
    expect(shouldShowPlotToggle(midLenOverview, null, false)).toBe(true);

    expect(shouldShowPlotToggle('Line 1\nLine 2\nLine 3\nLine 4', null, false)).toBe(true);
  });

  it('uses unconstrained measured line count and keeps the button visible after collapsing from Show less', () => {
    const shortAfterMeasure = 'First line\nSecond line\nThird line\nFourth line';
    // Even if initially expanded and collapsed back, unconstrained measurement > 3 keeps toggle visible
    expect(shouldShowPlotToggle(shortAfterMeasure, 4, true)).toBe(true);
    expect(shouldShowPlotToggle(shortAfterMeasure, 4, false)).toBe(true);

    // If fits in <= 3 lines cleanly when collapsed, button hides; if expanded somehow, Show less stays visible
    expect(shouldShowPlotToggle('Short', 2, false)).toBe(false);
    expect(shouldShowPlotToggle('Short', 2, true)).toBe(true);
  });

  it('uses unconstrained measure text + key reset without LayoutAnimation clipping on plot toggle in source', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/screens/MovieDetailsScreen.js'), 'utf8');
    expect(src).toContain('styles.plotMeasure');
    expect(src).toContain("key={isPlotExpanded ? 'plot-expanded' : 'plot-collapsed'}");
    expect(src).toContain("isPlotExpanded ? 'Show less' : 'Show more'");
    expect(src).not.toContain('meta.description.length > 180');
  });
});
