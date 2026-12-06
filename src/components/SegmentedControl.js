import React, { useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
  const segmentCount = Math.max(1, segments.length);
  const activeIndex = Math.max(0, segments.findIndex((s) => s.key === active));
  // Measure the first segment instead of the track: its x/width live in the
  // same coordinate space as the thumb, so the slide stays pixel-accurate
  // regardless of track padding/border.
  const [segmentBox, setSegmentBox] = useState(null);
  // Driving translateX (instead of animating `left` percentages) keeps the
  // slide entirely on the native thread.
  const thumbIndex = React.useRef(new Animated.Value(activeIndex)).current;
  const thumbScale = React.useRef(new Animated.Value(1)).current;
  const lastIndexRef = React.useRef(activeIndex);

  React.useEffect(() => {
    if (lastIndexRef.current !== activeIndex) {
      lastIndexRef.current = activeIndex;
      thumbScale.setValue(0.94);
      Animated.spring(thumbScale, {
        toValue: 1,
        tension: 220,
        friction: 14,
        useNativeDriver: true,
      }).start();
    }
    Animated.spring(thumbIndex, {
      toValue: activeIndex,
      tension: 180,
      friction: 22,
      useNativeDriver: true,
    }).start();
  }, [activeIndex, thumbIndex, thumbScale]);

  const translateX = segmentCount > 1
    ? thumbIndex.interpolate({
        inputRange: [0, segmentCount - 1],
        outputRange: [0, (segmentCount - 1) * (segmentBox?.width || 0)],
      })
    : 0;

  const thumbBg = colors.primary || '#3B82F6';
  const trackBg = colors.trackBg || colors.surfaceTinted || 'rgba(255,255,255,0.04)';
  const trackBorder = colors.trackBorder || colors.pillBorder || 'rgba(255,255,255,0.09)';

  return (
    <View style={[styles.track, { backgroundColor: trackBg, borderColor: trackBorder }, style]}>
      {/* Sliding active thumb rendered under the active segment */}
      {segmentBox && segmentBox.width > 0 && (
        <Animated.View
          style={[
            styles.thumb,
            {
              left: segmentBox.x,
              width: segmentBox.width,
              backgroundColor: thumbBg,
              borderColor: colors.glassHighlight || 'rgba(255,255,255,0.18)',
              borderWidth: StyleSheet.hairlineWidth,
              overflow: 'hidden',
              transform: [{ translateX }, { scaleX: thumbScale }],
            },
          ]}
          pointerEvents="none"
        >
          {Array.isArray(colors.primaryGradient) && colors.primaryGradient.length >= 2 && (
            <LinearGradient
              colors={colors.primaryGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          )}
        </Animated.View>
      )}
      {segments.map((seg, index) => {
        const isActive = seg.key === active;
        const labelColor = isActive ? (colors.onPrimary || '#FFFFFF') : (colors.labelMuted || 'rgba(255,255,255,0.65)');
        return (
          <TouchableOpacity
            key={seg.key}
            style={styles.segment}
            activeOpacity={0.7}
            onPress={() => onChange?.(seg.key)}
            onLayout={index === 0 ? (e) => {
              const { x, width } = e.nativeEvent.layout;
              setSegmentBox((prev) => (prev && prev.x === x && prev.width === width ? prev : { x, width }));
            } : undefined}
          >
            {seg.icon ? (
              <Ionicons name={seg.icon} size={17} color={isActive ? (colors.onPrimary || '#FFFFFF') : labelColor} />
            ) : null}
            <Text style={[styles.label, { color: labelColor }]} numberOfLines={1}>
              {seg.label}
            </Text>
            {typeof seg.count === 'number' && seg.count > 0 && (
              <View style={[styles.countBadge, { backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : (colors.primaryLight || 'rgba(255,255,255,0.08)') }]}>
                <Text style={[styles.countText, { color: isActive ? (colors.onPrimary || '#FFFFFF') : (colors.primary || '#3B82F6') }]}>{seg.count}</Text>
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
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: 4,
    position: 'relative',
  },
  thumb: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    borderRadius: 999,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 999,
    borderCurve: 'continuous',
    zIndex: 2,
  },
  label: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  countBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
});

