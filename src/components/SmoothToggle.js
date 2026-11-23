import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Animated,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * SmoothToggle
 * Hardware-accelerated, glitch-free, tactile toggle switch with spring physics.
 * Solves Android transform scaling hit-test bugs and controlled-switch bounce glitch.
 */
export default function SmoothToggle({
  value = false,
  onValueChange,
  disabled = false,
  activeColor,
  inactiveColor,
  style,
}) {
  const { theme } = useTheme();
  const [internalValue, setInternalValue] = useState(Boolean(value));
  const animValue = useRef(new Animated.Value(value ? 1 : 0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  // Synchronize when external value changes
  useEffect(() => {
    const isVal = Boolean(value);
    setInternalValue(isVal);
    Animated.spring(animValue, {
      toValue: isVal ? 1 : 0,
      tension: 140,
      friction: 9,
      useNativeDriver: false,
    }).start();
  }, [value, animValue]);

  const handlePressIn = useCallback(() => {
    if (disabled) return;
    Animated.spring(pressScale, {
      toValue: 0.94,
      tension: 200,
      friction: 8,
      useNativeDriver: true,
    }).start();
  }, [disabled, pressScale]);

  const handlePressOut = useCallback(() => {
    if (disabled) return;
    Animated.spring(pressScale, {
      toValue: 1,
      tension: 140,
      friction: 6,
      useNativeDriver: true,
    }).start();
  }, [disabled, pressScale]);

  const handleToggle = useCallback(() => {
    if (disabled) return;
    const nextVal = !internalValue;
    setInternalValue(nextVal);

    // Optimistic, instantaneous fluid spring animation
    Animated.spring(animValue, {
      toValue: nextVal ? 1 : 0,
      tension: 150,
      friction: 8,
      useNativeDriver: false,
    }).start();

    if (onValueChange) {
      try {
        onValueChange(nextVal);
      } catch (err) {
        console.warn('[SmoothToggle] onValueChange error:', err);
      }
    }
  }, [disabled, internalValue, animValue, onValueChange]);

  const onColor = activeColor || theme.colors.primary;
  const offColor = inactiveColor || (theme.dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.12)');
  const offBorder = theme.dark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.15)';

  const trackBackground = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [offColor, onColor],
  });

  const trackBorder = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [offBorder, onColor],
  });

  // Track is 44 wide, thumb is 20 wide, margin is 2 -> translateX: 2 to 20
  const thumbTranslateX = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 20],
  });

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={handleToggle}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      accessibilityRole="switch"
      accessibilityState={{ checked: internalValue, disabled }}
      style={[styles.touchable, style]}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: trackBackground,
            borderColor: trackBorder,
            opacity: disabled ? 0.45 : 1,
            transform: [{ scale: pressScale }],
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              transform: [{ translateX: thumbTranslateX }],
            },
          ]}
        />
      </Animated.View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  touchable: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  thumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.25,
        shadowRadius: 2.5,
      },
      android: {
        elevation: 3,
      },
    }),
  },
});
