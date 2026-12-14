import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

const SPLASH_STAR_IMAGE = require('../../assets/splash-star.png');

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

// Exact 48-point perimeter contour extracted from assets/icon.png (mapped to 124x124 stage)
const STAR_STAGE_SIZE = 124;
const CONTOUR_XS = [
  -0.24, 7.05, 10.45, 13.86, 17.26, 27.28, 37.48, 47.89, 54.22, 49.24, 41.45, 33.52,
  28.93, 31.85, 34.77, 37.2, 31.13, 22.13, 13.92, 5.56, -2.51, -10.73, -18.94, -27.3,
  -35.74, -35.77, -32.88, -29.99, -21.64, -12.44, -3.24, 5.96, 15.06, 8.79, -1.42, -11.42,
  -21.63, -31.7, -40.83, -48.7, -54.22, -48.46, -38.25, -28.05, -17.67, -14.09, -10.52, -7.28,
];
const CONTOUR_YS = [
  -51.3, -45.91, -36.91, -27.91, -18.91, -18.24, -17.75, -17.75, -11.11, -3.05, 3.28, 9.27,
  16.4, 25.6, 34.8, 44.2, 50.82, 47.42, 42.12, 37.17, 35.09, 40.39, 45.69, 50.64,
  47.9, 38.69, 29.48, 20.27, 23.1, 20.18, 17.26, 14.35, 11.19, 9.48, 9.0, 8.02,
  7.54, 6.72, 3.65, -2.5, -10.33, -17.26, -17.75, -18.24, -18.31, -27.24, -36.17, -45.23,
];

const STAR_VERTICES = CONTOUR_XS.map((x, idx) => ({ x, y: CONTOUR_YS[idx] }));
const VERTEX_COUNT = STAR_VERTICES.length;

const STAR_EDGES = STAR_VERTICES.map((p1, idx) => {
  const p2 = STAR_VERTICES[(idx + 1) % VERTEX_COUNT];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Number(Math.hypot(dx, dy).toFixed(2));
  const midX = Number(((p1.x + p2.x) / 2).toFixed(2));
  const midY = Number(((p1.y + p2.y) / 2).toFixed(2));
  const angleDeg = `${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(2)}deg`;
  return { id: idx, length, midX, midY, angleDeg };
});

const SPARK_INPUT_RANGE = Array.from({ length: VERTEX_COUNT + 1 }, (_, idx) => idx / VERTEX_COUNT);
const SPARK_OUTPUT_X = [...STAR_VERTICES.map((v) => v.x), STAR_VERTICES[0].x];
const SPARK_OUTPUT_Y = [...STAR_VERTICES.map((v) => v.y), STAR_VERTICES[0].y];

// Precompute smooth 25-stop trailing energy curve (~28% Star perimeter arc) per edge
const EDGE_INPUT_RANGE = Array.from({ length: 25 }, (_, idx) => idx / 24);
const EDGE_OUTPUT_CURVES = STAR_EDGES.map((_, idx) => {
  const centerPhase = (idx + 0.5) / VERTEX_COUNT;
  return EDGE_INPUT_RANGE.map((p) => {
    const lag = (p - centerPhase + 1) % 1;
    if (lag <= 0.28) {
      return Number(Math.pow(1 - lag / 0.28, 1.65).toFixed(3));
    }
    if (lag >= 0.93) {
      return Number((Math.pow((lag - 0.93) / 0.07, 1.4) * 0.85).toFixed(3));
    }
    return 0;
  });
});

/**
 * Minimalist luminous Star splash screen displaying the exact Streamer app icon star
 * (with zero background circle). Uses only two monotonic linear native-driver loops
 * (trace + breath) with precomputed interpolations for locked 60/120 FPS motion.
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
    ]);

    exitAnim.start(() => {
      completeExitOnce();
    });

    return () => {
      exitAnim.stop();
    };
  }, [isReady, stageOpacity, exitScale]);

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
    const starBreathOpacity = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.92, 1, 0.92],
    });
    const starBreathScale = breathDriver.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.985, 1.03, 0.985],
    });
    return { starBreathOpacity, starBreathScale };
  }, [breathDriver]);

  const backlightColors = useMemo(
    () => [
      'transparent',
      hexToRgba(primary, isDark ? 0.10 : 0.055),
      hexToRgba(secondary, isDark ? 0.14 : 0.075),
      hexToRgba(primary, isDark ? 0.07 : 0.035),
      'transparent',
    ],
    [primary, secondary, isDark]
  );

  const traceCoreColor = useMemo(
    () => mixHex(primary, '#FFFFFF', isDark ? 0.58 : 0.28),
    [primary, isDark]
  );

  const starFillColor = useMemo(
    () => (isDark ? mixHex('#FFFFFF', primary, 0.05) : mixHex(primary, '#FFFFFF', 0.12)),
    [primary, isDark]
  );

  const sparkHaloColor = useMemo(
    () => hexToRgba(secondary, isDark ? 0.48 : 0.36),
    [secondary, isDark]
  );

  return (
    <Animated.View
      style={[styles.container, { backgroundColor: bg, opacity: stageOpacity }]}
      accessibilityLabel="Loading"
    >
      {/* Layer 1: Static non-scaling fullscreen ambient backlight (no round circle behind star) */}
      <View pointerEvents="none" style={styles.ambientWrap}>
        <LinearGradient
          colors={backlightColors}
          locations={[0.14, 0.34, 0.5, 0.66, 0.86]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Layer 2: Exact App-Icon Star Emblem + Luminous Boundary Trace */}
      <Animated.View
        style={[
          styles.starStage,
          {
            opacity: breathInterpolations.starBreathOpacity,
            transform: [
              { scale: exitScale },
              { scale: entranceScale },
              { scale: breathInterpolations.starBreathScale },
            ],
          },
        ]}
      >
        <View style={styles.starBodyWrap} pointerEvents="none">
          <Image
            source={SPLASH_STAR_IMAGE}
            style={[styles.starIconImage, { tintColor: starFillColor }]}
            resizeMode="contain"
          />
        </View>

        {/* Flowing glowing boundary energy trace hugging the exact app-icon contour */}
        <View style={styles.starBodyWrap} pointerEvents="none">
          {STAR_EDGES.map((edge, idx) => (
            <Animated.View
              key={`trace-${edge.id}`}
              style={[
                styles.traceEdgeWrap,
                {
                  width: edge.length + 3,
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
                    width: edge.length + 4,
                    backgroundColor: secondary,
                  },
                ]}
              />
              <View
                style={[
                  styles.traceCoreStroke,
                  {
                    width: edge.length + 1.5,
                    backgroundColor: traceCoreColor,
                  },
                ]}
              />
            </Animated.View>
          ))}

          {/* Gliding luminous leading comet spark along exact icon contour */}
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
    width: STAR_STAGE_SIZE,
    height: STAR_STAGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starBodyWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starIconImage: {
    width: STAR_STAGE_SIZE,
    height: STAR_STAGE_SIZE,
  },
  traceEdgeWrap: {
    position: 'absolute',
    height: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  traceSoftGlow: {
    position: 'absolute',
    height: 5.5,
    borderRadius: 2.75,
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
});
