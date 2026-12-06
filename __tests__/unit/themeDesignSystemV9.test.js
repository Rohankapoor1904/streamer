import React from 'react';
import fs from 'fs';
import path from 'path';
import { Text } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import {
  ACCENT_PALETTES,
  getTheme,
  darkTheme,
  lightTheme,
  contrastRatio,
} from '../../src/styles/theme';

let mockActiveTheme = darkTheme;
jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: mockActiveTheme,
    isDark: mockActiveTheme.dark,
    isThemeReady: true,
    themeMode: mockActiveTheme.mode || 'dark',
    accentColor: mockActiveTheme.accentKey || 'violet',
  }),
}));

const GlassCard = require('../../src/components/GlassCard').default;
const GradientButton = require('../../src/components/GradientButton').default;
const StatusChip = require('../../src/components/StatusChip').default;
const SegmentedControl = require('../../src/components/SegmentedControl').default;
const AmbientGlow = require('../../src/components/AmbientGlow').default;

const MODES = ['dark', 'pureBlack', 'light'];
const ACCENTS = Object.keys(ACCENT_PALETTES);

const REQUIRED_COLOR_TOKENS = [
  'surfaceTinted',
  'surfaceTintedStrong',
  'cardBackground',
  'cardBackgroundAlt',
  'cardBorder',
  'cardBorderActive',
  'glassBackground',
  'glassBackgroundStrong',
  'glassBorder',
  'glassBorderGlow',
  'glassHighlight',
  'onPrimary',
  'badgeBg',
  'badgeBorder',
  'goldBg',
  'goldBorder',
  'tabBarBackground',
  'tabBarBorder',
  'info',
  'infoLight',
  'infoBorder',
  'successBorder',
  'errorBorder',
  'warningBorder',
  'pillBackground',
  'pillBorder',
];

const REQUIRED_SHADOW_KEYS = ['sm', 'card', 'elevated', 'floatingBar', 'accentGlow'];

describe('ADM Design System v9', () => {
  describe('Theme matrix (3 modes x 10 accents)', () => {
    it('covers 10 curated accent palettes and 3 display modes', () => {
      expect(ACCENTS).toHaveLength(10);
      expect(MODES).toEqual(['dark', 'pureBlack', 'light']);
    });

    it('preserves baseline backward-compatible canvas and text tokens', () => {
      expect(darkTheme.colors.background).toBe('#07090E');
      expect(darkTheme.colors.surface).toBe('#0F131C');
      expect(darkTheme.colors.surfaceElevated).toBe('#161B27');
      expect(darkTheme.colors.text).toBe('#EEF1F6');

      const oled = getTheme({ mode: 'pureBlack', accent: 'violet' });
      expect(oled.colors.background).toBe('#000000');
      expect(oled.colors.surface).toBe('#0C0C0E');
      expect(oled.colors.surfaceElevated).toBe('#141417');
      expect(oled.colors.text).not.toBe('#FFFFFF');

      expect(lightTheme.colors.background).toBe('#F5F7FB');
      expect(lightTheme.colors.text).toBe('#111827');
      expect(lightTheme.colors.textSecondary).toBe('#4B5565');
    });

    it('generates complete v9 tokens, gradients, shadows, and accessible contrast for all 30 mode x accent pairs', () => {
      for (const mode of MODES) {
        for (const accent of ACCENTS) {
          const theme = getTheme({ mode, accent });
          const { colors, shadows } = theme;

          for (const key of REQUIRED_COLOR_TOKENS) {
            expect(typeof colors[key]).toBe('string');
            expect(colors[key].length).toBeGreaterThan(0);
          }

          expect(Array.isArray(colors.primaryGradient)).toBe(true);
          expect(colors.primaryGradient).toHaveLength(3);
          expect(Array.isArray(colors.backgroundGlowGradient)).toBe(true);
          expect(colors.backgroundGlowGradient).toHaveLength(3);
          expect(Array.isArray(colors.posterScrimGradient)).toBe(true);
          expect(colors.posterScrimGradient).toHaveLength(4);
          expect(Array.isArray(colors.cardGradient)).toBe(true);
          expect(colors.cardGradient.length).toBeGreaterThanOrEqual(2);
          expect(Array.isArray(colors.featuredCardGradient)).toBe(true);
          expect(colors.featuredCardGradient.length).toBeGreaterThanOrEqual(2);
          expect(Array.isArray(colors.glassGradient)).toBe(true);
          expect(colors.glassGradient.length).toBeGreaterThanOrEqual(2);

          expect(shadows).toBeDefined();
          for (const shadowKey of REQUIRED_SHADOW_KEYS) {
            const s = shadows[shadowKey];
            expect(s).toBeDefined();
            expect(typeof s.shadowColor).toBe('string');
            expect(s.shadowOffset).toEqual(
              expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) })
            );
            expect(typeof s.shadowOpacity).toBe('number');
            expect(typeof s.shadowRadius).toBe('number');
            expect(typeof s.elevation).toBe('number');
          }

          // Text contrast & onPrimary CTA contrast invariants
          expect(contrastRatio(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(3);
          expect(contrastRatio(colors.text, colors.background)).toBeGreaterThanOrEqual(7);
          if (colors.surfaceTinted.startsWith('#')) {
            expect(contrastRatio(colors.text, colors.surfaceTinted)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });
  });

  describe('Core Design System Components across dark, pureBlack, and light modes', () => {
    afterEach(() => {
      mockActiveTheme = darkTheme;
    });

    it.each(MODES)('renders GlassCard, GradientButton, StatusChip, SegmentedControl, and AmbientGlow cleanly in %s mode', (mode) => {
      mockActiveTheme = getTheme({ mode, accent: mode === 'light' ? 'sapphire' : 'cyan' });
      const { colors } = mockActiveTheme;

      const onPressBtn = jest.fn();
      const onChangeSegment = jest.fn();

      const { getByText } = render(
        <>
          <AmbientGlow colors={colors.backgroundGlowGradient} color={colors.primary} />
          <GlassCard variant="tinted">
            <Text>Tinted Card</Text>
          </GlassCard>
          <GlassCard variant="featured">
            <Text>Featured Card</Text>
          </GlassCard>
          <GlassCard variant="primary">
            <Text>Primary Card</Text>
          </GlassCard>
          <GradientButton title="Watch Now" variant="primary" onPress={onPressBtn} />
          <GradientButton title="Secondary Glass" variant="glass" onPress={onPressBtn} />
          <StatusChip status="Cached" type="success" />
          <StatusChip status="4K HDR" type="accent" />
          <StatusChip status="Info" type="info" />
          <SegmentedControl
            segments={[
              { key: 'a', label: 'Watchlist', count: 3 },
              { key: 'b', label: 'Downloads', count: 1 },
            ]}
            active="a"
            onChange={onChangeSegment}
            colors={{
              primary: colors.primary,
              primaryGradient: colors.primaryGradient,
              onPrimary: colors.onPrimary,
              primaryLight: colors.badgeBg,
              trackBg: colors.surfaceTinted,
              trackBorder: colors.pillBorder,
              labelMuted: colors.textSecondary,
            }}
          />
        </>
      );

      expect(getByText('Tinted Card')).toBeTruthy();
      expect(getByText('Featured Card')).toBeTruthy();
      expect(getByText('Primary Card')).toBeTruthy();
      expect(getByText('Cached')).toBeTruthy();
      expect(getByText('4K HDR')).toBeTruthy();
      expect(getByText('Info')).toBeTruthy();

      fireEvent.press(getByText('Watch Now'));
      expect(onPressBtn).toHaveBeenCalledTimes(1);

      fireEvent.press(getByText('Downloads'));
      expect(onChangeSegment).toHaveBeenCalledWith('b');
    });
  });

  describe('Navigation & Screen v9 Adoption', () => {
    it('keeps floating tab bar shadow-free with seamless gradient fade and v9 badge tokens in AppNavigator', () => {
      const navPath = path.resolve(__dirname, '../../src/navigation/AppNavigator.js');
      const src = fs.readFileSync(navPath, 'utf8');

      expect(src).toContain('tabBarBackground');
      expect(src).toContain('elevation: 0');
      expect(src).toContain('shadowOpacity: 0');
      expect(src).toContain('theme.colors.badgeBg');
      expect(src).toContain('theme.colors.onPrimary');
    });

    it('uses v9 tokens across upgraded screens without flat dark-only Continue Watching meta boxes', () => {
      const discoverSrc = fs.readFileSync(path.resolve(__dirname, '../../src/screens/DiscoverScreen.js'), 'utf8');
      const streamListSrc = fs.readFileSync(path.resolve(__dirname, '../../src/screens/StreamListScreen.js'), 'utf8');
      const inlineListSrc = fs.readFileSync(path.resolve(__dirname, '../../src/components/InlineStreamList.js'), 'utf8');

      expect(discoverSrc).toContain('theme.colors.surfaceTinted');
      expect(discoverSrc).toContain('theme.colors.posterScrimGradient');
      expect(discoverSrc).toContain('theme.colors.backgroundGlowGradient');

      expect(streamListSrc).toContain('featuredCardGradient');
      expect(streamListSrc).toContain('theme.colors.cardBorderActive');

      expect(inlineListSrc).toContain('featuredCardGradient');
      expect(inlineListSrc).toContain('theme.colors.glassBackgroundStrong');
      expect(inlineListSrc).toContain('theme.colors.onPrimary');
    });
  });
});
