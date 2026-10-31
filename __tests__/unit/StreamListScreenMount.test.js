import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      colors: {
        background: '#000000',
        surface: '#111111',
        text: '#ffffff',
        textSecondary: '#aaaaaa',
        textTertiary: '#666666',
        primary: '#2563eb',
        cardBackground: '#1e1e1e',
        chipNeutral: '#333333',
        inputBackground: '#222222',
        border: '#333333',
      },
    },
  }),
}));

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    settings: { darkMode: true, audioLanguage: 'English' },
    addons: [],
    addDownload: jest.fn(),
  }),
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(() => Promise.resolve({ name: 'Resident Evil', imdb_id: 'tt123456' })),
}));

jest.mock('../../src/utils/addons', () => ({
  getInbuiltAddons: jest.fn(() => []),
  fetchStreamsFromAddon: jest.fn(() => Promise.resolve([])),
  isStreamCapableAddon: jest.fn(() => false),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    getStreamForProvider: jest.fn(() => Promise.resolve([
      {
        link: 'https://example.com/video.mp4',
        name: 'Resident Evil 1080p',
        quality: '1080p',
      },
    ])),
    getProviderPosts: jest.fn(() => Promise.resolve([])),
  },
}));

jest.mock('expo-network', () => ({
  getIpAddressAsync: jest.fn(() => Promise.resolve('127.0.0.1')),
}));

global.fetch = jest.fn(() => Promise.resolve({
  ok: true,
  json: () => Promise.resolve({ imdb_id: 'tt123456' }),
}));

import StreamListScreen from '../../src/screens/StreamListScreen';

describe('StreamListScreen Mount & Targeted Flow', () => {
  const mockNavigation = {
    setOptions: jest.fn(),
    navigate: jest.fn(),
    goBack: jest.fn(),
    addListener: jest.fn(() => () => {}),
  };

  test('mounts cleanly without throwing and displays target provider card and controls', () => {
    const mockRoute = {
      params: {
        meta: { name: 'Resident Evil', year: '2026', imdbId: 'tt123456' },
        streamType: 'movie',
        id: 'tt123456',
        targetProvider: 'world4u',
        targetProviderName: 'World4uFree',
        targetPostLink: 'https://example.com/post',
        targetPostTitle: 'Resident Evil 2026 Hindi [Line] 1080p 720p 480p',
        targetQuality: '1080p',
        targetSize: '1.2 GB',
        targetLanguages: ['Hindi'],
        targetAltPostLinks: [],
      },
    };

    const { getAllByText, getByText } = render(
      <StreamListScreen navigation={mockNavigation} route={mockRoute} />
    );

    expect(getAllByText('World4uFree').length).toBeGreaterThanOrEqual(1);
    expect(getByText('Resident Evil 2026 Hindi [Line] 1080p 720p 480p')).toBeTruthy();
    expect(getByText('Search All Sources')).toBeTruthy();
  });
});
