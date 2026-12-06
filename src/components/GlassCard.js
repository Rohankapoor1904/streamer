import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';

/**
 * GlassCard — ADM v9 Cinematic Glass Surface Container
 * Layered depth with crisp specular rim borders, optional subtle card gradient,
 * and cross-platform shadow presets from the active theme.
 *
 * Props:
 *   children      – card content
 *   style         – extra styles forwarded to outer container
 *   intensity     – 'light' | 'default' | 'strong'
 *   elevated      – drop-shadow elevation
 *   dark          – dark-mode override
 *   variant       – 'default' | 'primary' | 'surface' | 'tinted' | 'featured'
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
  const c = theme?.colors || {};

  let bg = c.cardBackground;
  let borderColor = c.cardBorder || c.glassBorder || 'rgba(255, 255, 255, 0.09)';
  let gradColors = null;

  if (variant === 'primary' || variant === 'featured') {
    bg = c.surfaceTintedStrong || c.primaryLight;
    borderColor = c.cardBorderActive || c.glassBorderGlow || c.primary;
    gradColors = c.featuredCardGradient || c.cardGradient || null;
  } else if (variant === 'tinted') {
    bg = c.surfaceTinted || c.cardBackground;
    borderColor = c.cardBorder || c.glassBorder;
  } else if (variant === 'surface') {
    bg = c.surfaceElevated || c.cardBackgroundAlt;
    gradColors = c.cardGradient || null;
  } else if (intensity === 'light') {
    bg = c.glassBackground || (isDark ? 'rgba(18, 23, 35, 0.68)' : 'rgba(255, 255, 255, 0.72)');
    borderColor = c.glassBorder || borderColor;
    gradColors = c.glassGradient || null;
  } else if (intensity === 'strong') {
    bg = c.glassBackgroundStrong || c.surfaceElevated;
    borderColor = c.glassBorder || borderColor;
  } else {
    gradColors = c.cardGradient || null;
  }

  const shadowPreset = elevated ? (theme?.shadows?.card || styles.elevatedFallback) : null;

  return (
    <View
      style={[
        styles.container,
        shadowPreset,
        { backgroundColor: bg, borderColor },
        style,
      ]}
    >
      {Array.isArray(gradColors) && gradColors.length >= 2 && (
        <LinearGradient
          colors={gradColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.4, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      <View
        pointerEvents="none"
        style={[
          styles.topSpecularRim,
          { backgroundColor: c.glassHighlight || 'rgba(255, 255, 255, 0.14)' },
        ]}
      />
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
  topSpecularRim: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: StyleSheet.hairlineWidth,
    opacity: 0.7,
  },
  elevatedFallback: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 4,
  },
});

export default memo(GlassCard);
