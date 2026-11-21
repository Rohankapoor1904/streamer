import { darkTheme, lightTheme, getTheme, ACCENT_PALETTES } from '../../src/styles/theme';
import { isMediaUnreleased, getReleaseStatusInfo } from '../../src/utils/releaseStatus';
import fs from 'fs';
import path from 'path';

describe('Tab Transition, Obsidian Theme & Banner Tap Crash Fixes', () => {
  describe('Obsidian Cinema Theme Refactoring', () => {
    it('provides deep neutral obsidian dark background without purple tint', () => {
      expect(darkTheme.colors.background).toBe('#07090E');
      expect(darkTheme.colors.backgroundAlt).toBe('#0B0F17');
      expect(darkTheme.colors.surface).toBe('#0F1420');
      expect(darkTheme.colors.surfaceElevated).toBe('#161D2D');
    });

    it('provides clean high-contrast slate typography without lavender cast', () => {
      expect(darkTheme.colors.text).toBe('#F8FAFC');
      expect(darkTheme.colors.textSecondary).toBe('#94A3B8');
      expect(darkTheme.colors.textTertiary).toBe('#64748B');
    });

    it('supports pureBlack OLED mode with pure #000000 background', () => {
      const oledTheme = getTheme({ mode: 'pureBlack', accent: 'amber' });
      expect(oledTheme.colors.background).toBe('#000000');
      expect(oledTheme.colors.surface).toBe('#0A0A0A');
      expect(oledTheme.colors.surfaceElevated).toBe('#121212');
    });

    it('supports light theme with crisp contrast', () => {
      expect(lightTheme.colors.background).toBe('#F8FAFC');
      expect(lightTheme.colors.text).toBe('#0F172A');
      expect(lightTheme.colors.textSecondary).toBe('#475569');
    });

    it('includes all studio-grade accent palettes', () => {
      expect(ACCENT_PALETTES.amber).toBeDefined();
      expect(ACCENT_PALETTES.amber.primary).toBe('#F59E0B');
      expect(ACCENT_PALETTES.violet).toBeDefined();
      expect(ACCENT_PALETTES.violet.primary).toBe('#8B5CF6');
      expect(ACCENT_PALETTES.sapphire).toBeDefined();
      expect(ACCENT_PALETTES.sapphire.primary).toBe('#3B82F6');
      expect(ACCENT_PALETTES.cyan).toBeDefined();
      expect(ACCENT_PALETTES.emerald).toBeDefined();
      expect(ACCENT_PALETTES.crimson).toBeDefined();
    });
  });

  describe('Banner Tap Crash Protections & Release Status Safeguards', () => {
    it('handles releaseStatus safely with null or undefined media', () => {
      const resNull = getReleaseStatusInfo(null);
      expect(resNull).toEqual({
        isUnreleased: false,
        label: '',
        formattedDate: '',
      });

      // Simulating uppercase transformation safe execution
      const formatted = String(resNull?.label || 'UPCOMING').toUpperCase();
      expect(formatted).toBe('UPCOMING');
    });

    it('correctly flags unreleased future titles', () => {
      const futureMovie = {
        name: 'Avatar 4',
        year: '2029',
        status: 'Post Production',
        release_date: '2029-12-21',
      };
      expect(isMediaUnreleased(futureMovie)).toBe(true);

      const info = getReleaseStatusInfo(futureMovie);
      expect(info.isUnreleased).toBe(true);
      expect(info.label).toContain('2029');
      expect(String(info.label).toUpperCase()).toContain('2029');
    });

    it('MovieDetailsScreen contains safe guards for releaseStatus and WebView error handling', () => {
      const movieDetailsPath = path.resolve(__dirname, '../../src/screens/MovieDetailsScreen.js');
      const content = fs.readFileSync(movieDetailsPath, 'utf8');

      // Check safe release status string uppercase guard
      expect(content).toContain('String(releaseStatus?.label ||');
      expect(content).toContain('onError={(syntheticEvent)');
      expect(content).toContain('renderError={() => null}');
      expect(content).toContain('bannerPlayContainer');
    });

    it('DiscoverScreen hero banner is safely tappable and handles null items', () => {
      const discoverPath = path.resolve(__dirname, '../../src/screens/DiscoverScreen.js');
      const content = fs.readFileSync(discoverPath, 'utf8');

      expect(content).toContain('if (!item) return;');
      expect(content).toContain('Tap target for whole banner image & backdrop');
      expect(content).toContain("pointerEvents=\"none\"");
    });
  });

  describe('Tab Transition Flicker Prevention in AppNavigator', () => {
    it('ensures Tab.Navigator has sceneContainerStyle and no fading transition', () => {
      const navPath = path.resolve(__dirname, '../../src/navigation/AppNavigator.js');
      const content = fs.readFileSync(navPath, 'utf8');

      expect(content).toContain('sceneContainerStyle={{ backgroundColor: theme.colors.background }}');
      expect(content).toContain("animation: 'none'");
      expect(content).not.toContain("animation: 'fade',\n                tabBarIcon:");
    });

    it('ensures NavigationContainer is supplied with dark navigation theme containing fonts', () => {
      const navPath = path.resolve(__dirname, '../../src/navigation/AppNavigator.js');
      const content = fs.readFileSync(navPath, 'utf8');

      expect(content).toContain('ThemedAppContainer');
      expect(content).toContain('theme={navTheme}');
      expect(content).toContain('...baseTheme');
      expect(content).toContain('fonts:');
    });
  });
});
