import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../context/ThemeContext';

/**
 * StatusChip
 * Compact badge/chip showing a status label with an optional icon.
 * Supports theme-aware glass tint, translucent background, or gradient fills.
 *
 * Props:
 *   status   – display text
 *   type     – 'success' | 'error' | 'warning' | 'primary' | 'info'
 *   icon     – Ionicons name (optional)
 *   gradient – fill with gradient (default false → glass/tint)
 *   size     – 'small' | 'medium'
 */

const StatusChip = ({
  status,
  type = 'info',
  icon,
  gradient = false,
  size = 'medium',
}) => {
  const { theme, isDark } = useTheme();

  const getPalette = () => {
    switch (type) {
      case 'success':
        return {
          grad: theme.colors.successGradient,
          flatBg: theme.colors.successLight,
          textColor: theme.colors.success,
          borderColor: theme.colors.successBorder || 'rgba(16, 185, 129, 0.34)',
        };
      case 'error':
        return {
          grad: theme.colors.errorGradient,
          flatBg: theme.colors.errorLight,
          textColor: theme.colors.error,
          borderColor: theme.colors.errorBorder || 'rgba(239, 68, 68, 0.34)',
        };
      case 'warning':
        return {
          grad: theme.colors.warningGradient,
          flatBg: theme.colors.warningLight,
          textColor: theme.colors.warning,
          borderColor: theme.colors.warningBorder || 'rgba(245, 158, 11, 0.36)',
        };
      case 'primary':
        return {
          grad: theme.colors.primaryGradient,
          flatBg: theme.colors.badgeBg || theme.colors.primaryLight,
          textColor: theme.colors.primary,
          borderColor: theme.colors.badgeBorder || theme.colors.cardBorderActive || 'rgba(255, 255, 255, 0.12)',
        };
      default: // info
        return {
          grad: [theme.colors.chipNeutral, theme.colors.pillBackground],
          flatBg: theme.colors.infoLight || (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)'),
          textColor: theme.colors.textSecondary,
          borderColor: theme.colors.glassBorder || theme.colors.border,
        };
    }
  };

  const palette = getPalette();
  const isSmall = size === 'small';
  // Ink on the filled accent chip follows the theme (dark ink on light tones).
  const gradientInk = type === 'primary' ? (theme.colors.onPrimary || '#FFFFFF') : '#FFFFFF';

  if (gradient) {
    return (
      <LinearGradient
        colors={palette.grad}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[
          styles.container,
          isSmall && styles.containerSmall,
          styles.containerGradient,
        ]}
      >
        {icon && (
          <Ionicons
            name={icon}
            size={isSmall ? 10 : 12}
            color={gradientInk}
          />
        )}
        <Text style={[styles.text, { color: gradientInk }, isSmall && styles.textSmall]}>
          {status}
        </Text>
      </LinearGradient>
    );
  }

  return (
    <View
      style={[
        styles.container,
        isSmall && styles.containerSmall,
        {
          backgroundColor: palette.flatBg,
          borderColor: palette.borderColor,
          borderWidth: 1,
        },
      ]}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={isSmall ? 10 : 12}
          color={palette.textColor}
        />
      )}
      <Text style={[styles.text, { color: palette.textColor }, isSmall && styles.textSmall]}>
        {status}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderCurve: 'continuous',
    gap: 4,
  },
  containerSmall: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    gap: 3,
  },
  containerGradient: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  textSmall: {
    fontSize: 10,
  },
});

export default StatusChip;
