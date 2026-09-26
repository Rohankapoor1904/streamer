import React from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

/**
 * SegmentedControl
 * Pill-style segmented tab selector with a spring-sliding active thumb.
 * Colors are passed in via props (primary, trackBg, trackBorder, labelColor,
 * labelMuted) so the component stays theme-agnostic and cheap to render.
 *
 * Props:
 *   segments – [{ key, label, icon?, count? }]
 *   active   – active segment key
 *   onChange – callback(key)
 *   colors  – { primary, trackBg, trackBorder, labelColor, labelMuted }
 *   style   – extra styles for the outer track
 */
const SegmentedControl = ({ segments = [], active, onChange, colors = {}, style }) => {
  const thumbScale = React.useRef(new Animated.Value(0.96)).current;
  const activeIndex = Math.max(0, segments.findIndex((s) => s.key === active));
  const segmentWidth = segments.length > 0 ? 100 / segments.length : 100;

  React.useEffect(() => {
    Animated.timing(thumbScale, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.back(1.6)),
      useNativeDriver: true,
    }).start();
  }, [active, thumbScale]);

  const thumbBg = colors.primary || '#8B5CF6';
  const trackBg = colors.trackBg || 'rgba(127,127,127,0.12)';
  const trackBorder = colors.trackBorder || 'rgba(127,127,127,0.16)';

  return (
    <View style={[styles.track, { backgroundColor: trackBg, borderColor: trackBorder }, style]}>
      {/* Sliding active thumb rendered under the active segment */}
      <Animated.View
        style={[
          styles.thumb,
          {
            left: `${activeIndex * segmentWidth}%`,
            width: `${segmentWidth}%`,
            backgroundColor: thumbBg,
            shadowColor: thumbBg,
            transform: [{ scaleX: thumbScale }],
          },
        ]}
        pointerEvents="none"
      />
      {segments.map((seg) => {
        const isActive = seg.key === active;
        const labelColor = isActive ? '#fff' : (colors.labelMuted || 'rgba(127,127,127,0.9)');
        return (
          <TouchableOpacity
            key={seg.key}
            style={styles.segment}
            activeOpacity={0.7}
            onPress={() => onChange?.(seg.key)}
          >
            {seg.icon ? (
              <Ionicons name={seg.icon} size={15} color={isActive ? '#fff' : labelColor} />
            ) : null}
            <Text style={[styles.label, { color: labelColor }]} numberOfLines={1}>
              {seg.label}
            </Text>
            {typeof seg.count === 'number' && seg.count > 0 && (
              <View style={[styles.countBadge, { backgroundColor: isActive ? 'rgba(255,255,255,0.25)' : (colors.primaryLight || 'rgba(127,127,127,0.16)') }]}>
                <Text style={[styles.countText, { color: isActive ? '#fff' : (colors.primary || '#8B5CF6') }]}>{seg.count}</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export default SegmentedControl;

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    position: 'relative',
  },
  thumb: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    borderRadius: 10,
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    zIndex: 2,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  countBadge: {
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  countText: {
    fontSize: 10,
    fontWeight: '800',
  },
});

