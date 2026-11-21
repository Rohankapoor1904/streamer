import React, { memo } from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * GlassCard — Unslopped Matte Card Container
 * Content-first, quiet container with crisp hairlines, neutral surface steps,
 * and zero battery-draining continuous animation loops or neon glows.
 *
 * Props:
 *   children      – card content
 *   style         – extra styles forwarded to outer container
 *   intensity     – 'light' | 'default' | 'strong'
 *   elevated      – drop-shadow elevation
 *   dark          – dark-mode override
 *   shimmer       – ignored (unslopped: animated shimmers removed)
 *   variant       – 'default' | 'primary' | 'surface' — surface tint
 *   borderGlow    – ignored (unslopped: quiet hairline preserved)
 */

const GlassCard = ({
  children,
  style,
  intensity = 'default',
  elevated = false,
  dark = false,
  _shimmer = false,
  variant = 'default',
  _borderGlow = false,
}) => {
  const { theme, isDark: contextIsDark } = useTheme();
  const isDark = dark || contextIsDark;

  let bg = theme.colors.cardBackground;
  if (variant === 'primary') {
    bg = theme.colors.primaryLight;
  } else if (variant === 'surface') {
    bg = theme.colors.surfaceElevated;
  } else {
    if (intensity === 'light') {
      bg = isDark ? '#0E1119' : 'rgba(255, 255, 255, 0.65)';
    } else if (intensity === 'strong') {
      bg = isDark ? '#161B28' : '#FFFFFF';
    }
  }

  const borderColor = theme.colors.border || 'rgba(255, 255, 255, 0.08)';

  return (
    <View
      style={[
        styles.container,
        elevated && (isDark ? styles.elevatedDark : styles.elevated),
        { backgroundColor: bg, borderColor },
        style,
      ]}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 18,
    borderCurve: 'continuous',
    overflow: 'hidden',
    borderWidth: 1,
    padding: 16,
  },
  elevated: {
    ...Platform.select({
      ios: {
        shadowColor: 'rgba(0, 0, 0, 0.06)',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 1,
        shadowRadius: 12,
      },
      android: { elevation: 3 },
    }),
  },
  elevatedDark: {
    ...Platform.select({
      ios: {
        shadowColor: 'rgba(0, 0, 0, 0.40)',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.6,
        shadowRadius: 16,
      },
      android: { elevation: 4 },
    }),
  },
});

export default memo(GlassCard);
