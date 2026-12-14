import fs from 'fs';
import path from 'path';
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';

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

const mockFetchMetaDetail = jest.fn();
jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: (...args) => mockFetchMetaDetail(...args),
}));

jest.mock('../../src/utils/addons', () => ({
  getInbuiltAddons: jest.fn(() => []),
  isStreamCapableAddon: jest.fn(() => false),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    getProviderPosts: jest.fn(() => Promise.resolve([])),
    getStreamForProvider: jest.fn(() => Promise.resolve([])),
  },
}));

const MovieDetailsScreenModule = require('../../src/screens/MovieDetailsScreen');
const MovieDetailsScreen = MovieDetailsScreenModule.default;
const { shouldShowPlotToggle } = MovieDetailsScreenModule;

const createMockNavigation = () => ({
  setOptions: jest.fn(),
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn(() => () => {}),
});

describe('MovieDetailsScreen Plot Show More / Show Less Toggle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchMetaDetail.mockResolvedValue(null);
  });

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

  it('shows Show more when onTextLayout measures >3 lines even if text is under 110 chars and survives meta reload', async () => {
    const shortWrappingPlot = 'A short plot under 110 chars that wraps onto four lines on mobile.';
    expect(shortWrappingPlot.length).toBeLessThan(110);

    mockFetchMetaDetail.mockResolvedValueOnce({
      id: 'tt1111111',
      name: 'Short Wrapping Movie',
      type: 'movie',
      description: shortWrappingPlot,
    });

    const { getByTestId, queryByTestId } = render(
      <MovieDetailsScreen
        navigation={createMockNavigation()}
        route={{
          params: {
            item: {
              id: 'tt1111111',
              name: 'Short Wrapping Movie',
              type: 'movie',
              description: shortWrappingPlot,
            },
            type: 'movie',
          },
        }}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(queryByTestId('plot-toggle-btn')).toBeNull();

    await act(async () => {
      fireEvent(getByTestId('plot-measure-text', { includeHiddenElements: true }), 'textLayout', {
        nativeEvent: { lines: [{}, {}, {}, {}] },
      });
    });

    await waitFor(() => {
      expect(getByTestId('plot-toggle-btn')).toBeTruthy();
    });
    expect(getByTestId('plot-description-text').props.numberOfLines).toBe(3);
  });

  it('expands on Show more and collapses cleanly back to 3 lines on Show less for both movies and series', async () => {
    const longSeriesPlot =
      'An epic multi-season sci-fi saga spanning generations across distant star systems, political intrigues, and forgotten ancient relics waiting beneath the ice.';
    mockFetchMetaDetail.mockResolvedValueOnce({
      id: 'tt2222222',
      name: 'Epic Series',
      type: 'series',
      description: longSeriesPlot,
      videos: [],
    });

    const { getByTestId, getByText } = render(
      <MovieDetailsScreen
        navigation={createMockNavigation()}
        route={{
          params: {
            item: {
              id: 'tt2222222',
              name: 'Epic Series',
              type: 'series',
              description: longSeriesPlot,
            },
            type: 'series',
          },
        }}
      />
    );

    await act(async () => {
      await Promise.resolve();
      fireEvent(getByTestId('plot-measure-text', { includeHiddenElements: true }), 'textLayout', {
        nativeEvent: { lines: [{}, {}, {}, {}, {}] },
      });
    });

    const toggleBtn = getByTestId('plot-toggle-btn');
    expect(getByText('Show more')).toBeTruthy();
    expect(getByTestId('plot-description-text').props.numberOfLines).toBe(3);

    await act(async () => {
      fireEvent.press(toggleBtn);
    });

    expect(getByText('Show less')).toBeTruthy();
    expect(getByTestId('plot-description-text').props.numberOfLines).toBeUndefined();

    await act(async () => {
      fireEvent.press(getByTestId('plot-toggle-btn'));
    });

    expect(getByText('Show more')).toBeTruthy();
    expect(getByTestId('plot-description-text').props.numberOfLines).toBe(3);
  });

  it('does not wipe measured line count when onTextLayout fires before updated meta description settles', async () => {
    let resolveMeta;
    mockFetchMetaDetail.mockImplementationOnce(
      () => new Promise((resolve) => { resolveMeta = resolve; })
    );

    const shortWrappingPlot = 'Four short lines\nwrapped cleanly\nfor testing\noverflow state.';
    const { getByTestId, getByText } = render(
      <MovieDetailsScreen
        navigation={createMockNavigation()}
        route={{
          params: {
            item: {
              id: 'tt3333333',
              name: 'Async Meta Movie',
              type: 'movie',
            },
            type: 'movie',
          },
        }}
      />
    );

    await act(async () => {
      resolveMeta({
        id: 'tt3333333',
        name: 'Async Meta Movie',
        type: 'movie',
        description: shortWrappingPlot,
      });
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent(getByTestId('plot-measure-text', { includeHiddenElements: true }), 'textLayout', {
        nativeEvent: { lines: [{}, {}, {}, {}] },
      });
    });

    expect(getByText('Show more')).toBeTruthy();
  });
});
