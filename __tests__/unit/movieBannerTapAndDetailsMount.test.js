import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('../../src/context/ThemeContext', () => {
  const { darkTheme } = require('../../src/styles/theme');
  return {
    useTheme: () => ({
      theme: darkTheme,
      isDark: true,
    }),
  };
});

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    settings: { darkMode: true, audioLanguage: 'English' },
    addons: [],
    addDownload: jest.fn(),
    likedItems: [],
    toggleLikeItem: jest.fn(),
  }),
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(() => Promise.resolve({
    id: 'tt1234567',
    name: 'Test Movie',
    genres: ['Action', 'Sci-Fi'],
  })),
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

import MovieDetailsScreen from '../../src/screens/MovieDetailsScreen';

describe('MovieDetailsScreen Banner Tap & Mount Robustness', () => {
  const mockNavigation = {
    setOptions: jest.fn(),
    navigate: jest.fn(),
    goBack: jest.fn(),
    addListener: jest.fn(() => () => {}),
  };

  test('Mounts with standard Cinemeta item without crashing', () => {
    const route = {
      params: {
        item: {
          id: 'tt15239678',
          name: 'Dune: Part Two',
          type: 'movie',
          poster: 'https://image.tmdb.org/t/p/w342/poster.jpg',
          background: 'https://image.tmdb.org/t/p/w780/bg.jpg',
          genres: ['Action', 'Adventure', 'Sci-Fi'],
          imdbRating: '8.5',
          year: '2024',
        },
        type: 'movie',
      },
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });

  test('Mounts when genre is a string (e.g. genre: "Action")', () => {
    const route = {
      params: {
        item: {
          id: 'tt9999999',
          name: 'Movie With String Genre',
          type: 'movie',
          genre: 'Action, Thriller',
        },
        type: 'movie',
      },
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });

  test('Mounts when genres is a string (e.g. genres: "Drama")', () => {
    const route = {
      params: {
        item: {
          id: 'tt8888888',
          name: 'Movie With String Genres',
          type: 'movie',
          genres: 'Drama',
        },
        type: 'movie',
      },
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });

  test('Mounts when id is a numeric ID (e.g. TMDB id: 12345)', () => {
    const route = {
      params: {
        item: {
          id: 12345,
          name: 'Numeric ID Movie',
          type: 'movie',
        },
        type: 'movie',
      },
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });

  test('Mounts when director or writer is a string or non-array', () => {
    const route = {
      params: {
        item: {
          id: 'tt7777777',
          name: 'String Director Movie',
          director: 'Christopher Nolan',
          writer: 'Jonathan Nolan',
          type: 'movie',
        },
        type: 'movie',
      },
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });

  test('Mounts when item is undefined or empty params', () => {
    const route = {
      params: {},
    };

    expect(() => {
      render(<MovieDetailsScreen navigation={mockNavigation} route={route} />);
    }).not.toThrow();
  });
});
