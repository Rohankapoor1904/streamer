import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Animated,
  StyleSheet,
  Pressable,
  Platform,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * SmoothToggle
 * 100% crash-free, fluid, tactile toggle switch with spring physics.
 * Uses unified non-native driver animations for color interpolation & translation,
 * preventing any "node moved to native" crashes in React Native on Android.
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
  const isFirstMountRef = useRef(true);
  const prevValueRef = useRef(Boolean(value));

  // Synchronize only when external value actually changes (skip 70+ mount springs)
  useEffect(() => {
    const isVal = Boolean(value);
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      prevValueRef.current = isVal;
      return;
    }
    if (prevValueRef.current === isVal) {
      return;
    }
    prevValueRef.current = isVal;
    setInternalValue(isVal);
    Animated.spring(animValue, {
      toValue: isVal ? 1 : 0,
      tension: 160,
      friction: 10,
      useNativeDriver: false,
    }).start();
  }, [value, animValue]);

  const handleToggle = useCallback(() => {
    if (disabled) return;
    const nextVal = !internalValue;
    setInternalValue(nextVal);

    Animated.spring(animValue, {
      toValue: nextVal ? 1 : 0,
      tension: 160,
      friction: 10,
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
  const offColor = inactiveColor || (theme.dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.14)');
  const offBorder = theme.dark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(0, 0, 0, 0.18)';

  const trackBackground = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [offColor, onColor],
  });

  const trackBorder = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [offBorder, onColor],
  });

  // Track is 44 wide, thumb is 18 wide, padding 3 -> translateX: 3 to 21
  const thumbTranslateX = animValue.interpolate({
    inputRange: [0, 1],
    outputRange: [3, 21],
  });

  return (
    <Pressable
      onPress={handleToggle}
      disabled={disabled}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      accessibilityRole="switch"
      accessibilityState={{ checked: internalValue, disabled }}
      style={({ pressed }) => [
        styles.touchable,
        style,
        { opacity: disabled ? 0.45 : (pressed ? 0.85 : 1) },
      ]}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: trackBackground,
            borderColor: trackBorder,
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
    </Pressable>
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
