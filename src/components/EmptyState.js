import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';

const withAlpha = (color, alpha) => {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
    const hex = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
    return `${color}${hex}`;
  }
  return color;
};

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
      <View style={[styles.iconWrap, { backgroundColor: chipBg, borderColor: withAlpha(primary, 0.28) }]}>
        <LinearGradient
          colors={[withAlpha(primary, 0.34), withAlpha(primary, 0.04)]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <Ionicons name={icon} size={34} color={primary} />
      </View>
      {title ? <Text style={[styles.title, { color: text }]}>{title}</Text> : null}
      {subtitle ? (
        <Text style={[styles.subtitle, { color: muted }]}>{subtitle}</Text>
      ) : null}
      {action?.label ? (
        <Text
          style={[
            styles.actionBtn,
            { color: primary, borderColor: `${primary}55`, backgroundColor: withAlpha(primary, 0.12) },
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
    width: 84,
    height: 84,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
  },
  title: {
    fontFamily: 'Inter-Bold',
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
