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
 * Unslopped: Artificial colored blobs/glows removed in favor of quiet,
 * content-first matte surfaces and natural image lighting.
 */
const AmbientGlow = memo(function AmbientGlow() {
  return null;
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
