import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Animated, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

/**
 * AnimatedCard
 * Entrance animation (fadeIn / slideUp / scale) + press-feedback scale + theme aware focus.
 *
 * Props:
 *   children   – card content
 *   onPress    – optional press handler (renders as touchable when provided)
 *   delay      – entrance animation delay in ms (default 0)
 *   style      – extra styles forwarded to the root view
 *   animation  – 'fadeIn' | 'slideUp' | 'scale'  (default 'fadeIn')
 */
const AnimatedCard = ({
  children,
  onPress,
  delay = 0,
  style,
  animation = 'fadeIn',
  ...rest
}) => {
  const isTV = Platform.isTV;
  const enterAnim = useRef(new Animated.Value(isTV ? 1 : 0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;
  const focusScale = useRef(new Animated.Value(1)).current;
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useTheme();

  useEffect(() => {
    if (isTV) return;
    Animated.spring(enterAnim, {
      toValue: 1,
      delay,
      tension: 55,
      friction: 8,
      useNativeDriver: true,
    }).start();
  }, [delay, isTV, enterAnim]);

  useEffect(() => {
    if (!isTV) return;
    Animated.timing(focusScale, {
      toValue: isFocused ? 1.04 : 1,
      duration: 120,
      useNativeDriver: true,
    }).start();
  }, [isFocused, isTV, focusScale]);

  const handlePressIn = useCallback(() => {
    if (isTV) return;
    Animated.spring(pressScale, {
      toValue: 0.95,
      tension: 200,
      friction: 10,
      useNativeDriver: true,
    }).start();
  }, [pressScale, isTV]);

  const handlePressOut = useCallback(() => {
    if (isTV) return;
    Animated.spring(pressScale, {
      toValue: 1,
      tension: 80,
      friction: 5,
      useNativeDriver: true,
    }).start();
  }, [pressScale, isTV]);

  const handleFocus = useCallback(() => {
    setIsFocused(true);
  }, []);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
  }, []);

  const getEntranceStyle = () => {
    if (isTV) {
      return {
        transform: [{ scale: focusScale }],
      };
    }

    switch (animation) {
      case 'slideUp':
        return {
          opacity: enterAnim,
          transform: [
            {
              translateY: enterAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [28, 0],
              }),
            },
            { scale: pressScale },
          ],
        };
      case 'scale':
        return {
          opacity: enterAnim,
          transform: [
            {
              scale: enterAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0.84, 1],
              }),
            },
            { scale: pressScale },
          ],
        };
      default: // fadeIn
        return {
          opacity: enterAnim,
          transform: [{ scale: pressScale }],
        };
    }
  };

  const getCardStyle = () => {
    const baseStyle = getEntranceStyle();
    if (!isTV || !onPress) return [baseStyle, style];

    return [
      baseStyle,
      style,
      isFocused && {
        borderColor: theme.colors.primary,
        borderWidth: 1.5,
        backgroundColor: theme.colors.surfaceElevated,
        shadowColor: theme.colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.4,
        shadowRadius: 10,
        elevation: 6,
      },
    ];
  };

  if (onPress) {
    return (
      <AnimatedTouchable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onFocus={isTV ? handleFocus : undefined}
        onBlur={isTV ? handleBlur : undefined}
        activeOpacity={1}
        style={getCardStyle()}
        {...rest}
      >
        {children}
      </AnimatedTouchable>
    );
  }

  return (
    <Animated.View style={[getEntranceStyle(), style]}>
      {children}
    </Animated.View>
  );
};

export default AnimatedCard;
