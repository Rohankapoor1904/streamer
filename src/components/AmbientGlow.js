import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

const withAlpha = (color, alpha) => {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
    const hex = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
    return `${color}${hex}`;
  }
  return color;
};

/**
 * Soft accent wash behind a screen header. Decorative only: absolutely
 * positioned, non-interactive, and rendered first so siblings paint above it.
 */
const AmbientGlow = memo(function AmbientGlow({ color = '#8B5CF6', opacity = 0.20, height = 260 }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[withAlpha(color, opacity), withAlpha(color, 0)]}
      locations={[0, 1]}
      style={[styles.glow, { height }]}
    />
  );
});

export default AmbientGlow;

const styles = StyleSheet.create({
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
