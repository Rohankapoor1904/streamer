import React, { useEffect, useRef, memo } from 'react';
import { StyleSheet, View, Platform, Animated } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * GlassCard — Premium glassmorphism container component.
 *
 * Props:
 *   children      – card content
 *   style         – extra styles forwarded to outer container
 *   intensity     – 'light' | 'default' | 'strong' — background opacity tint
 *   elevated      – drop-shadow elevation
 *   dark          – dark-glass override
 *   shimmer       – show animated shimmer sweep across the top edge
 *   variant       – 'default' | 'primary' | 'surface' — color tint
 *   borderGlow    – show dynamic accent border glow
 */

const GlassCard = ({
  children,
  style,
  intensity = 'default',
  elevated = false,
  dark = false,
  shimmer = false,
  variant = 'default',
  borderGlow = false,
}) => {
  const shimmerAnim = useRef(new Animated.Value(-1)).current;
  const { theme, isDark: contextIsDark } = useTheme();

  const isDark = dark || contextIsDark;

  useEffect(() => {
    if (!shimmer) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 2200,
          useNativeDriver: true,
        }),
        Animated.timing(shimmerAnim, {
          toValue: -1,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [shimmer, shimmerAnim]);

  let bg = theme.colors.glassBackground;
  if (variant === 'primary') {
    bg = theme.colors.primaryLight;
  } else if (variant === 'surface') {
    bg = theme.colors.surfaceElevated;
  } else {
    if (intensity === 'light') {
      bg = isDark ? 'rgba(11, 15, 25, 0.35)' : 'rgba(255, 255, 255, 0.45)';
    } else if (intensity === 'strong') {
      bg = isDark ? 'rgba(11, 15, 25, 0.85)' : 'rgba(255, 255, 255, 0.88)';
    }
  }

  const borderColor = borderGlow
    ? theme.colors.glassBorderGlow
    : theme.colors.glassBorder;

  return (
    <View
      style={[
        styles.container,
        elevated && (isDark ? styles.elevatedDark : styles.elevated),
        { backgroundColor: bg, borderColor },
        borderGlow && styles.glowBorder,
        style,
      ]}
    >
      {/* Top specular highlight edge */}
      <View
        style={[styles.topHighlight, { backgroundColor: theme.colors.glassHighlight }]}
        pointerEvents="none"
      />

      {/* Animated shimmer sweep */}
      {shimmer && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shimmerBar,
            {
              transform: [
                {
                  translateX: shimmerAnim.interpolate({
                    inputRange: [-1, 1],
                    outputRange: [-200, 400],
                  }),
                },
              ],
            },
          ]}
        />
      )}

      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    padding: 16,
  },
  elevated: {
    ...Platform.select({
      ios: {
        shadowColor: 'rgba(0, 0, 0, 0.08)',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 1,
        shadowRadius: 24,
      },
      android: { elevation: 6 },
    }),
  },
  elevatedDark: {
    ...Platform.select({
      ios: {
        shadowColor: 'rgba(0, 0, 0, 0.60)',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.7,
        shadowRadius: 32,
      },
      android: { elevation: 8 },
    }),
  },
  glowBorder: {
    borderWidth: 1.5,
  },
  topHighlight: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    borderRadius: 1,
    opacity: 0.8,
  },
  shimmerBar: {
    position: 'absolute',
    top: 0,
    width: 80,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    transform: [{ skewX: '-20deg' }],
  },
});

export default memo(GlassCard);
