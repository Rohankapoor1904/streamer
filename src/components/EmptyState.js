import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
  const text = colors.text || '#fff';
  const muted = colors.textSecondary || 'rgba(127,127,127,0.9)';
  const primary = colors.primary || '#8B5CF6';
  const chipBg = colors.chipNeutral || 'rgba(127,127,127,0.14)';

  return (
    <View style={styles.wrap}>
      <View style={[styles.iconWrap, { backgroundColor: chipBg }]}>
        <View style={[styles.iconGlow, { backgroundColor: primary }]} pointerEvents="none" />
        <Ionicons name={icon} size={34} color={muted} />
      </View>
      {title ? <Text style={[styles.title, { color: text }]}>{title}</Text> : null}
      {subtitle ? (
        <Text style={[styles.subtitle, { color: muted }]}>{subtitle}</Text>
      ) : null}
      {action?.label ? (
        <Text
          style={[styles.actionBtn, { color: primary, borderColor: `${primary}55` }]}
          onPress={action.onPress}
        >
          {action.label}
        </Text>
      ) : null}
    </View>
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
    width: 84,
    height: 84,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    overflow: 'hidden',
  },
  iconGlow: {
    position: 'absolute',
    top: -34,
    alignSelf: 'center',
    width: 120,
    height: 60,
    borderRadius: 60,
    opacity: 0.14,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  actionBtn: {
    marginTop: 18,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 22,
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: '700',
    overflow: 'hidden',
  },
});
