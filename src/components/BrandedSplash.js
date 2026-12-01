import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(139, 92, 246, ${alpha})`;
  const cleaned = hex.replace('#', '').trim();
  const full = cleaned.length === 3
    ? cleaned.split('').map((c) => c + c).join('')
    : cleaned;
  if (full.length !== 6) return `rgba(139, 92, 246, ${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return `rgba(139, 92, 246, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Pure kinetic prism emblem splash screen.
 * Keeps background colors 1:1 with the resolved app theme and animates the entire
 * 3-blade emblem in a single native-driver pass so it never freezes mid-assembly
 * or washes hues across the transition.
 */
export default function BrandedSplash({ theme }) {
  const isDark = theme?.dark !== false;
  const bg = theme?.colors?.background || (isDark ? '#07090E' : '#F6F8FC');
  const primary = theme?.colors?.primary || '#8B5CF6';
  const secondary = theme?.colors?.primaryGradient?.[1] || theme?.colors?.accent || primary;

  // Kept visible immediately at 1 for test contract and zero blank-frame boot
  const stageOpacity = useRef(new Animated.Value(1)).current;
  const emblemScale = useRef(new Animated.Value(0.74)).current;
  const orbitSpin = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const entrance = Animated.spring(emblemScale, {
      toValue: 1,
      tension: 240,
      friction: 16,
      useNativeDriver: true,
    });
    entrance.start();

    const orbitLoop = Animated.loop(
      Animated.timing(orbitSpin, {
        toValue: 1,
        duration: 4200,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    orbitLoop.start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();

    return () => {
      entrance.stop();
      orbitLoop.stop();
      pulseLoop.stop();
    };
  }, [emblemScale, orbitSpin, pulseAnim]);

  const spinDeg = orbitSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const haloScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1.06],
  });

  const haloOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.22, 0.42],
  });

  const ambientColors = useMemo(
    () => [
      hexToRgba(primary, isDark ? 0.24 : 0.1),
      hexToRgba(secondary, isDark ? 0.08 : 0.03),
      'transparent',
    ],
    [primary, secondary, isDark]
  );

  const bladeColors = useMemo(
    () => [primary, secondary],
    [primary, secondary]
  );

  const bevelColors = useMemo(
    () => (isDark ? ['#FFFFFF', hexToRgba(primary, 0.92)] : ['#FFFFFF', primary]),
    [isDark, primary]
  );

  return (
    <Animated.View
      style={[styles.container, { backgroundColor: bg, opacity: stageOpacity }]}
      accessibilityLabel="Loading"
    >
      {/* Smooth top ambient gradient matching AmbientGlow — no sharp circular disc cutoff */}
      <LinearGradient
        colors={ambientColors}
        locations={[0, 0.45, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.topGlow}
        pointerEvents="none"
      />

      <Animated.View
        style={[
          styles.emblemStage,
          { transform: [{ scale: emblemScale }] },
        ]}
      >
        {/* Subtle breathing halo directly behind emblem */}
        <Animated.View
          style={[
            styles.haloRing,
            {
              borderColor: hexToRgba(primary, isDark ? 0.45 : 0.3),
              backgroundColor: hexToRgba(primary, isDark ? 0.08 : 0.05),
              opacity: haloOpacity,
              transform: [{ scale: haloScale }],
            },
          ]}
        />

        {/* Continuous delicate gyroscope ring */}
        <Animated.View
          style={[
            styles.orbitWrap,
            { transform: [{ rotate: '-18deg' }, { scaleY: 0.38 }, { rotate: spinDeg }] },
          ]}
        >
          <View
            style={[
              styles.orbitRing,
              { borderColor: hexToRgba(secondary, isDark ? 0.55 : 0.4) },
            ]}
          />
        </Animated.View>

        {/* Assembled 3-Blade Kinetic Play Prism — all blades locked together cleanly */}
        <View style={styles.prismCluster}>
          {/* Left Vertical Spine */}
          <LinearGradient
            colors={bladeColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.bladeLeft}
          />
          {/* Upper Slanted Wing */}
          <LinearGradient
            colors={bladeColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.bladeTop}
          />
          {/* Lower Slanted Wing */}
          <LinearGradient
            colors={bladeColors}
            start={{ x: 0, y: 1 }}
            end={{ x: 1, y: 0 }}
            style={styles.bladeBottom}
          />
          {/* Inner Highlight Core Jewel */}
          <LinearGradient
            colors={bevelColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.coreJewel}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
  },
  emblemStage: {
    width: 160,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloRing: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 1,
  },
  orbitWrap: {
    position: 'absolute',
    width: 152,
    height: 152,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitRing: {
    width: 152,
    height: 152,
    borderRadius: 76,
    borderWidth: 1.5,
  },
  prismCluster: {
    width: 72,
    height: 76,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bladeLeft: {
    position: 'absolute',
    left: 8,
    top: 6,
    width: 12,
    height: 64,
    borderRadius: 6,
  },
  bladeTop: {
    position: 'absolute',
    left: 10.5,
    top: 19.5,
    width: 52,
    height: 11,
    borderRadius: 5.5,
    transform: [{ rotate: '30deg' }],
  },
  bladeBottom: {
    position: 'absolute',
    left: 10.5,
    top: 45.5,
    width: 52,
    height: 11,
    borderRadius: 5.5,
    transform: [{ rotate: '-30deg' }],
  },
  coreJewel: {
    position: 'absolute',
    left: 23.5,
    top: 32.5,
    width: 11,
    height: 11,
    borderRadius: 3,
    transform: [{ rotate: '45deg' }],
  },
});
