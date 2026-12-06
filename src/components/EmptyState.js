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
  const text = colors.text || '#F8FAFC';
  const muted = colors.textSecondary || '#94A3B8';
  const primary = colors.primary || '#3B82F6';
  const chipBg = colors.surfaceTintedStrong || colors.surfaceElevated || 'rgba(255, 255, 255, 0.06)';
  const chipBorder = colors.badgeBorder || colors.glassBorder || 'rgba(255, 255, 255, 0.12)';
  const actionText = colors.onPrimary || '#FFFFFF';

  return (
    <View style={styles.wrap}>
      <View style={[styles.iconWrap, { backgroundColor: chipBg, borderColor: chipBorder }]}>
        <Ionicons name={icon} size={30} color={primary} />
      </View>
      {title ? <Text style={[styles.title, { color: text }]}>{title}</Text> : null}
      {subtitle ? (
        <Text style={[styles.subtitle, { color: muted }]}>{subtitle}</Text>
      ) : null}
      {action?.label ? (
        <Text
          style={[
            styles.actionBtn,
            { color: actionText, backgroundColor: primary },
          ]}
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
  actionBtn: {
    marginTop: 18,
    borderRadius: 999,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: '600',
    overflow: 'hidden',
  },
});
