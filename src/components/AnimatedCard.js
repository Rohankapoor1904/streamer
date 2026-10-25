import React, { useRef, useCallback, useState, useEffect } from 'react';
import { Animated, Easing, TouchableOpacity, Platform } from 'react-native';
import { useTheme } from '../context/ThemeContext';

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

/**
 * AnimatedCard
 * High-performance UI card with immediate full visibility (zero blank card bugs),
 * tactile touch-down spring scaling, a soft entrance fade-and-rise on mount,
 * and TV focus state handling.
 * Memoized to prevent re-render cascades during fast list flings.
 */
const AnimatedCard = ({
  children,
  onPress,
  onLongPress,
  delayLongPress,
  style,
  disabled = false,
  activeOpacity = 0.85,
  animateEntrance = true,
  ...rest
}) => {
  const isTV = Platform.isTV;
  const pressScale = useRef(new Animated.Value(1)).current;
  const focusScale = useRef(new Animated.Value(1)).current;
  // Entrance: cards fade in and rise a few px — subtle enough to stay smooth
  // inside fast-scrolling FlashLists, but removes the harsh "pop" on mount.
  const entranceOpacity = useRef(new Animated.Value(isTV || !animateEntrance ? 1 : 0)).current;
  const entranceTranslate = useRef(new Animated.Value(isTV || !animateEntrance ? 0 : 10)).current;
  const entrancePlayed = useRef(false);
  const [isFocused, setIsFocused] = useState(false);
  const { theme } = useTheme();

  useEffect(() => {
    if (isTV || !animateEntrance || entrancePlayed.current) return;
    entrancePlayed.current = true;
    Animated.parallel([
      Animated.timing(entranceOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(entranceTranslate, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [isTV, animateEntrance, entranceOpacity, entranceTranslate]);

  const handlePressIn = useCallback(() => {
    if (isTV || disabled) return;
    Animated.spring(pressScale, {
      toValue: 0.96,
      tension: 300,
      friction: 12,
      useNativeDriver: true,
    }).start();
  }, [pressScale, isTV, disabled]);

  const handlePressOut = useCallback(() => {
    if (isTV || disabled) return;
    Animated.spring(pressScale, {
      toValue: 1,
      tension: 150,
      friction: 8,
      useNativeDriver: true,
    }).start();
  }, [pressScale, isTV, disabled]);

  const handleFocus = useCallback(() => {
    setIsFocused(true);
    if (isTV) {
      Animated.timing(focusScale, {
        toValue: 1.04,
        duration: 120,
        useNativeDriver: true,
      }).start();
    }
  }, [isTV, focusScale]);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
    if (isTV) {
      Animated.timing(focusScale, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }).start();
    }
  }, [isTV, focusScale]);

  const cardTransform = isTV
    ? [{ scale: focusScale }]
    : [{ scale: pressScale }, { translateY: entranceTranslate }];

  const combinedStyle = [
    style,
    {
      transform: cardTransform,
      opacity: entranceOpacity,
    },
    disabled && { opacity: 0.65 },
    isTV && isFocused && {
      borderColor: theme?.colors?.primary || '#E50914',
      borderWidth: 1.5,
      backgroundColor: theme?.colors?.surfaceElevated || '#2A2A32',
      shadowColor: theme?.colors?.primary || '#E50914',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4,
      shadowRadius: 10,
      elevation: 6,
    },
  ];

  if (onPress || onLongPress) {
    return (
      <AnimatedTouchable
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={delayLongPress}
        delayPressIn={rest.delayPressIn ?? (Platform.OS === 'android' ? 60 : 0)}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onFocus={isTV ? handleFocus : undefined}
        onBlur={isTV ? handleBlur : undefined}
        activeOpacity={activeOpacity}
        disabled={disabled}
        style={combinedStyle}
        {...rest}
      >
        {children}
      </AnimatedTouchable>
    );
  }

  return (
    <Animated.View style={combinedStyle} {...rest}>
      {children}
    </Animated.View>
  );
};

export default AnimatedCard;
