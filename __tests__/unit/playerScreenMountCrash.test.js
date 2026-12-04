import React from 'react';
import { act, render } from '@testing-library/react-native';

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

jest.mock('expo-screen-orientation', () => ({
  lockAsync: jest.fn(() => Promise.resolve()),
  unlockAsync: jest.fn(() => Promise.resolve()),
  OrientationLock: {
    LANDSCAPE: 6,
    PORTRAIT_UP: 1,
  },
}));

jest.mock('expo-navigation-bar', () => ({
  setVisibilityAsync: jest.fn(() => Promise.resolve()),
  setBehaviorAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('@react-navigation/native', () => {
  const ReactActual = require('react');
  return {
    useNavigation: () => ({
      setOptions: jest.fn(),
      navigate: jest.fn(),
      goBack: jest.fn(),
      replace: jest.fn(),
      addListener: jest.fn(() => () => {}),
    }),
    useRoute: () => ({
      params: {
        url: 'https://cdn.example.com/episode1.mp4',
        title: 'Test Series S1 E1',
        mediaTitle: 'Test Series',
        mediaType: 'series',
        id: 'tt1234567',
        season: 1,
        episode: 1,
        episodesList: [
          { season: 1, episode: 1, title: 'Pilot', link: 'https://provider.example/ep1' },
          { season: 1, episode: 2, title: 'Second', link: 'https://provider.example/ep2' },
        ],
        meta: { name: 'Test Series', imdb_id: 'tt1234567', runtime: 45 },
      },
    }),
    useFocusEffect: (cb) => {
      ReactActual.useEffect(() => {
        const cleanup = cb?.();
        return typeof cleanup === 'function' ? cleanup : undefined;
      }, [cb]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    setIsPlayerActive: jest.fn(),
    theme: {
      colors: {
        background: '#000000',
        surface: '#111111',
        text: '#ffffff',
        textSecondary: '#aaaaaa',
        textTertiary: '#666666',
        primary: '#e50914',
        accent: '#e50914',
        cardBackground: '#1e1e1e',
        chipNeutral: '#333333',
        border: '#333333',
      },
    },
  }),
}));

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    setIsPlayerActive: jest.fn(),
    settings: { darkMode: true, audioLanguage: 'English', preferEmbeddedAudio: true },
    addons: [],
    addDownload: jest.fn(),
    addClipDownload: jest.fn(),
  }),
}));

jest.mock('../../src/utils/addons', () => ({
  searchAllAddons: jest.fn(() => Promise.resolve([])),
  getInbuiltAddons: jest.fn(() => []),
  fetchStreamsFromAddon: jest.fn(() => Promise.resolve([])),
}));

jest.mock('../../src/components/VideoTrimModal', () => () => null);

jest.mock('react-native-vlc-media-player', () => ({
  VLCPlayer: () => null,
}));

jest.mock('../../src/utils/systemVolume', () => ({
  getSystemVolume: jest.fn(() => Promise.resolve(0.5)),
  setSystemVolume: jest.fn(),
  addVolumeListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('../../src/utils/continueWatching', () => ({
  __esModule: true,
  default: {
    getSavedProgress: jest.fn(() => Promise.resolve(0)),
    getContinueItem: jest.fn(() => Promise.resolve(null)),
    saveContinuePosition: jest.fn(() => Promise.resolve()),
    removeContinueItem: jest.fn(() => Promise.resolve()),
    markWatched: jest.fn(() => Promise.resolve()),
    advanceContinueEpisode: jest.fn(() => Promise.resolve()),
  },
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    getStreamForProvider: jest.fn(() => Promise.resolve([])),
    getProviderPosts: jest.fn(() => Promise.resolve([])),
    setPreferredProvider: jest.fn(() => Promise.resolve()),
  },
}));

import PlayerScreen from '../../src/screens/PlayerScreen';

describe('PlayerScreen mount safety & declaration ordering', () => {
  test('mounts PlayerScreen for a series without throwing undefined .current TDZ crash', async () => {
    let mounted = null;
    expect(() => {
      mounted = render(<PlayerScreen />);
    }).not.toThrow();
    await act(async () => {});
    mounted?.unmount();
  });
});
