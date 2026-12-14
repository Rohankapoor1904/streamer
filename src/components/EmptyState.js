import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

/**
 * EmptyState
 * Consistent, polished empty placeholder used across screens.
 *
 * Props:
 *   icon     – Ionicons icon name (outline variant recommended)
 *   title    – bold headline
 *   subtitle – supporting text
 *   action   – optional { label, onPress } rendered as a pill button
 *   colors   – { text, textSecondary, primary, chipNeutral } from theme
 */
const EmptyState = ({ icon = 'cube-outline', title, subtitle, action, colors = {} }) => {
  const text = colors.text || '#F8FAFC';
  const muted = colors.textSecondary || '#94A3B8';
  const primary = colors.primary || '#3B82F6';
  const chipBg = colors.surfaceTintedStrong || colors.surfaceElevated || 'rgba(255, 255, 255, 0.06)';
  const chipBorder = colors.badgeBorder || colors.glassBorder || 'rgba(255, 255, 255, 0.12)';
  const actionText = colors.onPrimary || '#FFFFFF';

  const enterAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    enterAnim.setValue(0);
    const anim = Animated.parallel([
      Animated.timing(enterAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [enterAnim]);

  return (
    <Animated.View
      style={[
        styles.wrap,
        {
          opacity: enterAnim,
          transform: [
            {
              translateY: enterAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [10, 0],
              }),
            },
            {
              scale: enterAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0.97, 1],
              }),
            },
          ],
        },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: chipBg, borderColor: chipBorder }]}>
        <Ionicons name={icon} size={30} color={primary} />
      </View>
      {title ? <Text style={[styles.title, { color: text }]}>{title}</Text> : null}
      {subtitle ? (
        <Text style={[styles.subtitle, { color: muted }]}>{subtitle}</Text>
      ) : null}
      {action?.label ? (
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={action.onPress}
          style={[styles.actionBtnWrap, { backgroundColor: primary }]}
        >
          <Text style={[styles.actionBtn, { color: actionText }]}>
            {action.label}
          </Text>
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  );
};

export default EmptyState;

const styles = StyleSheet.create({
  wrap: {
    marginTop: 48,
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
  },
  title: {
    fontFamily: 'Inter-Bold',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.1,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  actionBtnWrap: {
    marginTop: 18,
    borderRadius: 999,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
    paddingVertical: 10,
    overflow: 'hidden',
  },
  actionBtn: {
    fontSize: 13,
    fontWeight: '600',
  },
});
