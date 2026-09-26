import React, { useRef, useCallback } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../context/ThemeContext';

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

/**
 * GradientButton
 * Theme-aware gradient-filled button with icon support, loading indicator,
 * spring press animation, and shadow glow.
 *
 * Props:
 *   title     – button label
 *   onPress   – press handler
 *   colors    – LinearGradient colour array (optional; defaults to theme.colors.primaryGradient)
 *   icon      – Ionicons icon name (optional)
 *   loading   – show spinner instead of label
 *   disabled  – visually dim and block interaction
 *   size      – 'small' | 'medium' | 'large'
 *   variant   – 'filled' | 'glass'
 *   style     – extra styles for the outer wrapper
 */
const SIZE_MAP = {
  small:  { py: 8,  px: 16, fs: 13, iconSize: 15 },
  medium: { py: 12, px: 20, fs: 15, iconSize: 17 },
  large:  { py: 16, px: 28, fs: 17, iconSize: 19 },
};

const GradientButton = ({
  title,
  onPress,
  colors,
  icon,
  loading = false,
  disabled = false,
  size = 'medium',
  variant = 'filled',
  style,
}) => {
  const pressScale = useRef(new Animated.Value(1)).current;
  const { theme, isDark } = useTheme();

  const sz = SIZE_MAP[size] ?? SIZE_MAP.medium;
  const activeColors = disabled
    ? [theme.colors.skeletonBase, theme.colors.skeletonHighlight]
    : colors || theme.colors.primaryGradient;

  const handlePressIn = useCallback(() => {
    Animated.spring(pressScale, {
      toValue: 0.95,
      tension: 240,
      friction: 10,
      useNativeDriver: true,
    }).start();
  }, [pressScale]);

  const handlePressOut = useCallback(() => {
    Animated.spring(pressScale, {
      toValue: 1,
      tension: 90,
      friction: 5,
      useNativeDriver: true,
    }).start();
  }, [pressScale]);

  return (
    <AnimatedTouchable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled || loading}
      activeOpacity={0.9}
      style={[
        styles.container,
        { transform: [{ scale: pressScale }], shadowColor: activeColors[0] || theme.colors.primary },
        variant === 'glass' && {
          backgroundColor: theme.colors.glassBackground,
          borderColor: theme.colors.glassBorder,
          borderWidth: 1,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={variant === 'glass' ? ['transparent', 'transparent'] : activeColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[
          styles.gradient,
          { paddingVertical: sz.py, paddingHorizontal: sz.px },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={variant === 'glass' ? theme.colors.text : '#fff'} size="small" />
        ) : (
          <>
            {icon ? (
              <Ionicons
                name={icon}
                size={sz.iconSize}
                color={disabled ? theme.colors.textTertiary : (variant === 'glass' ? theme.colors.primary : '#fff')}
              />
            ) : null}
            <Text
              style={[
                styles.label,
                {
                  fontSize: sz.fs,
                  color: disabled
                    ? theme.colors.textTertiary
                    : (variant === 'glass' ? theme.colors.text : '#fff'),
                },
              ]}
            >
              {title}
            </Text>
          </>
        )}
      </LinearGradient>
    </AnimatedTouchable>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 10,
      },
      android: { elevation: 6 },
    }),
  },
  gradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});

export default GradientButton;
