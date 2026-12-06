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
 * AmbientGlow
 * Soft atmospheric accent wash behind the screen header so dark/AMOLED views
 * retain subtle depth and warmth without loud blobs.
 */
const AmbientGlow = memo(function AmbientGlow({ color = '#8B5CF6', colors = null, opacity = 0.32, height = 310 }) {
  const gradientColors = Array.isArray(colors) && colors.length >= 2
    ? colors
    : [withAlpha(color, opacity), withAlpha(color, opacity * 0.35), 'transparent'];
  return (
    <LinearGradient
      pointerEvents="none"
      colors={gradientColors}
      locations={[0, 0.45, 1]}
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
