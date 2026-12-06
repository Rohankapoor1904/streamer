import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

function normalizeHex(hex) {
  if (typeof hex !== 'string') return null;
  const cleaned = hex.replace('#', '').trim();
  const full = cleaned.length === 3
    ? cleaned.split('').map((c) => c + c).join('')
    : cleaned;
  if (full.length !== 6) return null;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return null;
  return { r, g, b };
}

function hexToRgba(hex, alpha) {
  const rgb = normalizeHex(hex);
  if (!rgb) return `rgba(139, 92, 246, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function mixHex(hexA, hexB, amount) {
  const a = normalizeHex(hexA) || { r: 7, g: 9, b: 14 };
  const b = normalizeHex(hexB) || { r: 139, g: 92, b: 246 };
  const t = Math.max(0, Math.min(1, amount));
  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// Streamer symmetrical rounded 5-point Star silhouette geometry (centered at 0,0)
const STAR_OUTER_R = 46;
const STAR_INNER_R = 21;
const STAR_ARM_BASE_HALF = STAR_INNER_R * Math.sin(Math.PI / 5); // ~12.34
const STAR_ARM_Y_INNER = STAR_INNER_R * Math.cos(Math.PI / 5); // ~16.99
const STAR_ARM_HEIGHT = STAR_OUTER_R - STAR_ARM_Y_INNER; // ~29.01
const STAR_ARM_OFFSET_Y = -(STAR_OUTER_R + STAR_ARM_Y_INNER) / 2; // ~-31.50
const STAR_ARM_ANGLES = ['0deg', '72deg', '144deg', '216deg', '288deg'];

const STAR_VERTICES = Array.from({ length: 10 }, (_, idx) => {
  const angle = -Math.PI / 2 + (idx * Math.PI) / 5;
  const radius = idx % 2 === 0 ? STAR_OUTER_R : STAR_INNER_R;
  return {
    x: Number((radius * Math.cos(angle)).toFixed(2)),
    y: Number((radius * Math.sin(angle)).toFixed(2)),
  };
});

const STAR_EDGES = STAR_VERTICES.map((p1, idx) => {
  const p2 = STAR_VERTICES[(idx + 1) % 10];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Number(Math.hypot(dx, dy).toFixed(2));
  const midX = Number(((p1.x + p2.x) / 2).toFixed(2));
  const midY = Number(((p1.y + p2.y) / 2).toFixed(2));
  const angleDeg = `${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(2)}deg`;
  return { id: idx, length, midX, midY, angleDeg };
});

const SPARK_INPUT_RANGE = Array.from({ length: 11 }, (_, idx) => idx / 10);
const SPARK_OUTPUT_X = [...STAR_VERTICES.map((v) => v.x), STAR_VERTICES[0].x];
const SPARK_OUTPUT_Y = [...STAR_VERTICES.map((v) => v.y), STAR_VERTICES[0].y];

// Precompute smooth 21-stop trailing energy curve (~34% Star perimeter arc) per edge
const EDGE_INPUT_RANGE = Array.from({ length: 21 }, (_, idx) => idx / 20);
const EDGE_OUTPUT_CURVES = STAR_EDGES.map((_, idx) => {
  const centerPhase = (idx + 0.5) / 10;
  return EDGE_INPUT_RANGE.map((p) => {
    const lag = (p - centerPhase + 1) % 1;
    if (lag <= 0.34) {
      return Number(Math.pow(1 - lag / 0.34, 1.65).toFixed(3));
    }
    if (lag >= 0.92) {
      return Number((Math.pow((lag - 0.92) / 0.08, 1.4) * 0.85).toFixed(3));
    }
    return 0;
  });
});

/**
 * Minimalist luminous Star splash screen for Streamer.
 * Uses only two monotonic linear native-driver loops (trace + breath) with precomputed
 * interpolations so the boundary energy trace runs at locked 60/120 FPS without JS jitter.
 */
export default function BrandedSplash({ theme, isReady = false, onExitComplete }) {
  const isDark = theme?.dark !== false;
  const bg = theme?.colors?.background || (isDark ? '#07090E' : '#F6F8FC');
  const primary = theme?.colors?.primary || '#8B5CF6';
  const secondary = theme?.colors?.primaryGradient?.[1] || theme?.colors?.accent || primary;

  // Kept visible immediately at 1 for test contract and zero blank-frame boot
  const stageOpacity = useRef(new Animated.Value(1)).current;
  const entranceScale = useRef(new Animated.Value(0.92)).current;
  const exitScale = useRef(new Animated.Value(1)).current;
  const exitLift = useRef(new Animated.Value(0)).current;

  // Strictly two single-step monotonic loops without chained sequences
  const traceDriver = useRef(new Animated.Value(0)).current;
  const breathDriver = useRef(new Animated.Value(0)).current;

  const onExitCompleteRef = useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;
  const exitTriggeredRef = useRef(false);
  const exitCompletedRef = useRef(false);
  const isMountedRef = useRef(true);
  const entranceAnimRef = useRef(null);
  const traceLoopRef = useRef(null);
  const breathLoopRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const entranceAnim = Animated.timing(entranceScale, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    const traceLoop = Animated.loop(
      Animated.timing(traceDriver, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const breathLoop = Animated.loop(
      Animated.timing(breathDriver, {
        toValue: 1,
        duration: 2800,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    entranceAnimRef.current = entranceAnim;
    traceLoopRef.current = traceLoop;
    breathLoopRef.current = breathLoop;

    entranceAnim.start();
    traceLoop.start();
    breathLoop.start();

    return () => {
      entranceAnim.stop();
      traceLoop.stop();
      breathLoop.stop();
      entranceAnimRef.current = null;
      traceLoopRef.current = null;
      breathLoopRef.current = null;
    };
  }, [entranceScale, traceDriver, breathDriver]);

  useEffect(() => {
    if (!isReady || exitTriggeredRef.current) return undefined;
    exitTriggeredRef.current = true;

    // Free 100% of GPU compositing immediately for the 340ms exit handoff
    entranceAnimRef.current?.stop?.();
    traceLoopRef.current?.stop?.();
    breathLoopRef.current?.stop?.();

    const completeExitOnce = () => {
      if (exitCompletedRef.current || !isMountedRef.current) return;
      exitCompletedRef.current = true;
      onExitCompleteRef.current?.();
    };

    const exitCurve = Easing.bezier(0.22, 1, 0.36, 1);

    const exitAnim = Animated.parallel([
      Animated.timing(stageOpacity, {
        toValue: 0,
        duration: 340,
        easing: exitCurve,
        useNativeDriver: true,
      }),
      Animated.timing(exitScale, {
        toValue: 1.22,
        duration: 340,
        easing: exitCurve,
        useNativeDriver: true,
      }),
      Animated.timing(exitLift, {
        toValue: 1,
        duration: 220,
        easing: exitCurve,
        useNativeDriver: true,
      }),
    ]);

    exitAnim.start(() => {
      completeExitOnce();
    });

    return () => {
      exitAnim.stop();
    };
  }, [isReady, stageOpacity, exitScale, exitLift]);

  const traceInterpolations = useMemo(() => {
    const edgeGlowOpacities = EDGE_OUTPUT_CURVES.map((outputRange) =>
      traceDriver.interpolate({
        inputRange: EDGE_INPUT_RANGE,
        outputRange,
      })
    );
    const sparkX = traceDriver.interpolate({
      inputRange: SPARK_INPUT_RANGE,
      outputRange: SPARK_OUTPUT_X,
    });
    const sparkY = traceDriver.interpolate({
      inputRange: SPARK_INPUT_RANGE,
      outputRange: SPARK_OUTPUT_Y,
    });
    return { edgeGlowOpacities, sparkX, sparkY };
  }, [traceDriver]);

  const breathInterpolations = useMemo(() => {
    const ambientOpacity = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.76, 1, 0.76],
    });
    const ambientScale = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.97, 1.04, 0.97],
    });
    const luminanceOpacity = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.85, 1, 0.85],
    });
    const luminanceScale = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.96, 1.06, 0.96],
    });
    return { ambientOpacity, ambientScale, luminanceOpacity, luminanceScale };
  }, [breathDriver]);

  const exitFlashOpacity = useMemo(
    () =>
      exitLift.interpolate({
        inputRange: [0, 1],
        outputRange: [0, isDark ? 0.24 : 0.16],
      }),
    [exitLift, isDark]
  );

  const backlightColors = useMemo(
    () => [
      'transparent',
      hexToRgba(primary, isDark ? 0.12 : 0.065),
      hexToRgba(secondary, isDark ? 0.16 : 0.085),
      hexToRgba(primary, isDark ? 0.08 : 0.04),
      'transparent',
    ],
    [primary, secondary, isDark]
  );

  const traceCoreColor = useMemo(
    () => mixHex(primary, '#FFFFFF', isDark ? 0.52 : 0.3),
    [primary, isDark]
  );

  const starAuraColor = useMemo(
    () => hexToRgba(primary, isDark ? 0.12 : 0.08),
    [primary, isDark]
  );

  const starFillColor = useMemo(
    () => mixHex(bg, primary, isDark ? 0.16 : 0.11),
    [bg, primary, isDark]
  );

  const subtleOutlineColor = useMemo(
    () => hexToRgba(primary, isDark ? 0.22 : 0.28),
    [primary, isDark]
  );

  const sparkHaloColor = useMemo(
    () => hexToRgba(secondary, isDark ? 0.44 : 0.32),
    [secondary, isDark]
  );

  return (
    <Animated.View
      style={[styles.container, { backgroundColor: bg, opacity: stageOpacity }]}
      accessibilityLabel="Loading"
    >
      {/* Layer 1: Static non-scaling fullscreen ambient backlight (avoids per-frame shader re-rasterization) */}
      <View pointerEvents="none" style={styles.ambientWrap}>
        <LinearGradient
          colors={backlightColors}
          locations={[0.14, 0.34, 0.5, 0.66, 0.86]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Layer 2 & 3: Sculpted Star Emblem + Luminous Boundary Trace + Zoom-Through Exit */}
      <Animated.View
        style={[
          styles.starStage,
          {
            transform: [{ scale: exitScale }, { scale: entranceScale }],
          },
        ]}
      >
        {/* Lightweight local breathing aura disc behind the star */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.starAuraDisc,
            {
              backgroundColor: starAuraColor,
              opacity: breathInterpolations.ambientOpacity,
              transform: [{ scale: breathInterpolations.ambientScale }],
            },
          ]}
        />
        {/* Layer 2A: Sculpted opaque glass/metallic Star silhouette */}
        <View style={styles.starBodyWrap} pointerEvents="none">
          <View style={[styles.starCoreDisc, { backgroundColor: starFillColor }]} />
          {STAR_ARM_ANGLES.map((angleDeg, idx) => (
            <View
              key={`arm-${idx}`}
              style={[
                styles.starArmPositioner,
                { transform: [{ rotate: angleDeg }, { translateY: STAR_ARM_OFFSET_Y }] },
              ]}
            >
              <View style={[styles.starArmTriangle, { borderBottomColor: starFillColor }]} />
              <View style={[styles.starTipCap, { backgroundColor: starFillColor }]} />
            </View>
          ))}

          {/* Subtle breathing inner luminance */}
          <Animated.View
            style={[
              styles.innerLuminanceWrap,
              {
                opacity: breathInterpolations.luminanceOpacity,
                transform: [{ scale: breathInterpolations.luminanceScale }],
              },
            ]}
          >
            <LinearGradient
              colors={[hexToRgba('#FFFFFF', isDark ? 0.14 : 0.42), 'transparent']}
              start={{ x: 0.25, y: 0.15 }}
              end={{ x: 0.85, y: 0.85 }}
              style={styles.innerLuminanceCircle}
            />
          </Animated.View>

          {/* Faint base perimeter outline */}
          {STAR_EDGES.map((edge) => (
            <View
              key={`outline-${edge.id}`}
              style={[
                styles.baseOutlineEdge,
                {
                  width: edge.length + 1.6,
                  backgroundColor: subtleOutlineColor,
                  transform: [
                    { translateX: edge.midX },
                    { translateY: edge.midY },
                    { rotate: edge.angleDeg },
                  ],
                },
              ]}
            />
          ))}
        </View>

        {/* Layer 2B: Flowing glowing boundary energy trace + soft aura */}
        <View style={styles.starBodyWrap} pointerEvents="none">
          {STAR_EDGES.map((edge, idx) => (
            <Animated.View
              key={`trace-${edge.id}`}
              style={[
                styles.traceEdgeWrap,
                {
                  width: edge.length + 6,
                  opacity: traceInterpolations.edgeGlowOpacities[idx],
                  transform: [
                    { translateX: edge.midX },
                    { translateY: edge.midY },
                    { rotate: edge.angleDeg },
                  ],
                },
              ]}
            >
              <View
                style={[
                  styles.traceSoftGlow,
                  {
                    width: edge.length + 6,
                    backgroundColor: secondary,
                  },
                ]}
              />
              <View
                style={[
                  styles.traceCoreStroke,
                  {
                    width: edge.length + 2.4,
                    backgroundColor: traceCoreColor,
                  },
                ]}
              />
            </Animated.View>
          ))}

          {/* Gliding luminous leading comet spark along exact Star vertices */}
          <Animated.View
            style={[
              styles.sparkWrap,
              {
                transform: [
                  { translateX: traceInterpolations.sparkX },
                  { translateY: traceInterpolations.sparkY },
                ],
              },
            ]}
          >
            <View style={[styles.sparkHalo, { backgroundColor: sparkHaloColor }]}>
              <View style={styles.sparkCore} />
            </View>
          </Animated.View>
        </View>

        {/* Layer 3 brightness lift during zoom-through dissolve */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.exitLiftGlow,
            {
              backgroundColor: primary,
              opacity: exitFlashOpacity,
            },
          ]}
        />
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
  ambientWrap: {
    ...StyleSheet.absoluteFillObject,
  },
  starStage: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starAuraDisc: {
    position: 'absolute',
    width: 112,
    height: 112,
    borderRadius: 56,
  },
  starBodyWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starCoreDisc: {
    position: 'absolute',
    width: STAR_INNER_R * 2,
    height: STAR_INNER_R * 2,
    borderRadius: STAR_INNER_R,
  },
  starArmPositioner: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  starArmTriangle: {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: STAR_ARM_BASE_HALF,
    borderRightWidth: STAR_ARM_BASE_HALF,
    borderBottomWidth: STAR_ARM_HEIGHT,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  starTipCap: {
    position: 'absolute',
    top: 3.5,
    width: 4.8,
    height: 4.8,
    borderRadius: 2.4,
  },
  innerLuminanceWrap: {
    position: 'absolute',
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerLuminanceCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  baseOutlineEdge: {
    position: 'absolute',
    height: 1.5,
    borderRadius: 0.75,
  },
  traceEdgeWrap: {
    position: 'absolute',
    height: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  traceSoftGlow: {
    position: 'absolute',
    height: 6,
    borderRadius: 3,
    opacity: 0.28,
  },
  traceCoreStroke: {
    position: 'absolute',
    height: 2.2,
    borderRadius: 1.1,
  },
  sparkWrap: {
    position: 'absolute',
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkHalo: {
    width: 13,
    height: 13,
    borderRadius: 6.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sparkCore: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#FFFFFF',
  },
  exitLiftGlow: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
});
