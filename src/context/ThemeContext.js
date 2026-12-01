import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTheme, ACCENT_PALETTES } from '../styles/theme';

const THEME_STORAGE_KEY = '@adm_theme_config_v7';

const defaultAppTheme = getTheme({ mode: 'dark', accent: 'violet' });

const ThemeContext = createContext({
  theme: defaultAppTheme,
  isDark: true,
  isThemeReady: true,
  themeMode: 'dark', // 'dark' | 'light' | 'pureBlack'
  accentColor: 'violet',
  setThemeMode: () => {},
  setAccentColor: () => {},
  accents: ACCENT_PALETTES,
});

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    return {
      theme: defaultAppTheme,
      isDark: true,
      isThemeReady: true,
      themeMode: 'dark',
      accentColor: 'violet',
      setThemeMode: () => {},
      setAccentColor: () => {},
      accents: ACCENT_PALETTES,
    };
  }
  return context;
};

export const ThemeProvider = ({ children }) => {
  const [themeMode, setThemeModeState] = useState('dark');
  const [accentColor, setAccentColorState] = useState('violet');
  const [isThemeReady, setIsThemeReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const savedConfig = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (savedConfig) {
          const parsed = JSON.parse(savedConfig);
          if (parsed?.themeMode) setThemeModeState(parsed.themeMode);
          if (parsed?.accentColor && ACCENT_PALETTES[parsed.accentColor]) {
            setAccentColorState(parsed.accentColor);
          }
        }
      } catch (error) {
        console.warn('[ThemeContext] Error loading theme config:', error);
      } finally {
        setIsThemeReady(true);
      }
    })();
  }, []);

  const saveThemeConfig = useCallback(async (mode, accent) => {
    try {
      await AsyncStorage.setItem(
        THEME_STORAGE_KEY,
        JSON.stringify({ themeMode: mode, accentColor: accent })
      );
    } catch (error) {
      console.warn('[ThemeContext] Error saving theme config:', error);
    }
  }, []);

  const setThemeMode = useCallback((mode) => {
    setThemeModeState(mode);
    saveThemeConfig(mode, accentColor);
  }, [accentColor, saveThemeConfig]);

  const setAccentColor = useCallback((accent) => {
    if (ACCENT_PALETTES[accent]) {
      setAccentColorState(accent);
      saveThemeConfig(themeMode, accent);
    }
  }, [themeMode, saveThemeConfig]);

  const theme = useMemo(() => {
    return getTheme({ mode: themeMode, accent: accentColor });
  }, [themeMode, accentColor]);

  const isDark = theme.dark;

  const value = useMemo(
    () => ({
      theme,
      isDark,
      isThemeReady,
      themeMode,
      accentColor,
      setThemeMode,
      setAccentColor,
      accents: ACCENT_PALETTES,
    }),
    [theme, isDark, isThemeReady, themeMode, accentColor, setThemeMode, setAccentColor]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export default ThemeContext;
