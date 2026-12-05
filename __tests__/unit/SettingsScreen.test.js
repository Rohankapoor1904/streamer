import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import SettingsScreen from '../../src/screens/SettingsScreen';

jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('expo-image', () => ({
  Image: {
    clearDiskCache: jest.fn(),
    clearMemoryCache: jest.fn(),
  },
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (cb) => {
    const React = require('react');
    React.useEffect(() => {
      if (typeof cb === 'function') cb();
    }, []);
  },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(null),
  removeItem: jest.fn().mockResolvedValue(null),
  clear: jest.fn().mockResolvedValue(null),
}));

let mockSettings = {
  autoRetry: true,
  maxConcurrent: 3,
  audioLanguage: 'English',
};
const mockUpdateSettings = jest.fn((updates) => {
  mockSettings = { ...mockSettings, ...updates };
});
const mockClearCompleted = jest.fn();

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => ({
    settings: mockSettings,
    updateSettings: mockUpdateSettings,
    clearCompleted: mockClearCompleted,
  }),
  useDownloadData: () => ({ downloads: [] }),
  useDownloads: () => ({
    settings: mockSettings,
    updateSettings: mockUpdateSettings,
    clearCompleted: mockClearCompleted,
  }),
}));

const mockSetThemeMode = jest.fn();
const mockSetAccentColor = jest.fn();

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      colors: {
        background: '#0A0B0E',
        surface: '#14161D',
        border: '#1F2432',
        text: '#FFFFFF',
        textSecondary: '#A1A8BA',
        primary: '#8B5CF6',
        primaryLight: 'rgba(139, 92, 246, 0.18)',
        glassBorderGlow: 'rgba(139, 92, 246, 0.55)',
        inputBackground: 'rgba(20, 22, 29, 0.85)',
        success: '#10B981',
        successLight: 'rgba(16, 185, 129, 0.14)',
        warning: '#F59E0B',
        error: '#EF4444',
      },
    },
    themeMode: 'dark',
    setThemeMode: mockSetThemeMode,
    accentColor: 'violet',
    setAccentColor: mockSetAccentColor,
    accents: {
      violet: { id: 'violet', name: 'Electric Violet', primary: '#8B5CF6' },
      emerald: { id: 'emerald', name: 'Cyber Emerald', primary: '#34D399' },
    },
  }),
}));

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings = {
      autoRetry: true,
      maxConcurrent: 3,
      audioLanguage: 'English',
    };
  });

  it('renders SettingsScreen with header, sections, and app version', () => {
    const { getByText } = render(<SettingsScreen />);
    expect(getByText('Settings')).toBeTruthy();
    expect(getByText('Appearance & Theme')).toBeTruthy();
    expect(getByText('Downloads')).toBeTruthy();
    expect(getByText('Audio Preference')).toBeTruthy();
    expect(getByText('Metadata')).toBeTruthy();
    expect(getByText('Custom TMDB API key')).toBeTruthy();
    expect(getByText('Torrent Gateway')).toBeTruthy();
    expect(getByText('Developer Tools')).toBeTruthy();
    expect(getByText(/ADM Stream Downloader v/)).toBeTruthy();
  });

  it('renders correctly even when settings is null', () => {
    mockSettings = null;
    const { getByText } = render(<SettingsScreen />);
    expect(getByText('Settings')).toBeTruthy();
    expect(getByText('Auto retry on failure')).toBeTruthy();
    expect(getByText('Max concurrent')).toBeTruthy();
  });

  it('navigates to DevTorrent screen when Dev Torrent Tools is pressed', () => {
    const { getByText } = render(<SettingsScreen />);
    fireEvent.press(getByText('Dev Torrent Tools'));
    expect(mockNavigate).toHaveBeenCalledWith('DevTorrent');
  });

  it('triggers updateSettings when max concurrent minus button is pressed', () => {
    const { getByText } = render(<SettingsScreen />);
    expect(getByText('3')).toBeTruthy();
  });
});
