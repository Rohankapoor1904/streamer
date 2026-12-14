import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Brightness from 'expo-brightness';
import * as FileSystem from 'expo-file-system/legacy';
import { requestBrightnessPermission, requestStoragePermission } from '../utils/permissions';
import { useTheme } from '../context/ThemeContext';
import { lightTheme, darkTheme } from '../styles/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ONBOARDING_STEPS = [
  {
    id: 'welcome',
    title: 'ADM Streamer',
    subtitle: 'BitTorrent Gateway & Debrid Media Client',
    icon: 'film-outline',
    gradient: ['#A78BFA', '#8B5CF6', '#7C3AED'],
    description: 'Direct on-device torrent streaming, Stremio addon scraping, and multi-provider Debrid resolution.',
  },
  {
    id: 'permissions',
    title: 'Device Permissions',
    subtitle: 'Local Storage & Video Controls',
    icon: 'shield-outline',
    gradient: ['#A78BFA', '#8B5CF6', '#7C3AED'],
    description: 'Storage permission saves your downloads to local disk. Brightness permission enables swipe adjustments in the video player.',
  },
  {
    id: 'features',
    title: 'Media Architecture',
    subtitle: 'Core Streaming Engines',
    icon: 'hardware-chip-outline',
    gradient: ['#A78BFA', '#8B5CF6', '#7C3AED'],
    description: 'High-performance components designed for low-latency playback and background transfers.',
    features: [
      {
        icon: 'library-outline',
        title: 'Cinemeta Catalog',
        desc: 'Metadata and discovery for movies and series',
      },
      {
        icon: 'extension-puzzle-outline',
        title: 'Stremio Protocol',
        desc: 'Parallel scraping across community addons',
      },
      {
        icon: 'cloud-download-outline',
        title: 'Embedded BitTorrent',
        desc: 'Local Node.js gateway streaming directly to HTTP',
      },
      {
        icon: 'play-circle-outline',
        title: 'VLC Playback',
        desc: 'Hardware decoding, dual audio, and subtitles',
      },
    ],
  },
  {
    id: 'ready',
    title: 'Ready',
    subtitle: 'System Ready to Stream',
    icon: 'checkmark-circle-outline',
    gradient: ['#38BDF8', '#3B82F6', '#2563EB'],
    description: 'Browse trending titles, configure debrid credentials in settings, or paste a magnet link.',
  },
];

const PERMISSIONS_LIST = [
  {
    id: 'storage',
    name: 'Storage Access',
    desc: 'Save downloads to your device',
    icon: 'folder-outline',
    gradient: ['#38BDF8', '#3B82F6', '#2563EB'],
  },
  ...(Platform.isTV ? [] : [{
    id: 'brightness',
    name: 'Brightness Control',
    desc: 'Adjust screen brightness in the player',
    icon: 'sunny-outline',
    gradient: ['#38BDF8', '#3B82F6', '#2563EB'],
  }, {
    id: 'notifications',
    name: 'Notifications',
    desc: 'Get notified for new episodes and provider updates',
    icon: 'notifications-outline',
    gradient: ['#38BDF8', '#3B82F6', '#2563EB'],
  }]),
];

const OnboardingScreen = ({ onComplete, theme: passedTheme }) => {
  const { theme: contextTheme, isDark } = useTheme();
  const theme = contextTheme || passedTheme || (isDark ? darkTheme : lightTheme);
  const insets = useSafeAreaInsets();
  const [currentStep, setCurrentStep] = useState(0);
  const [permissionsGranted, setPermissionsGranted] = useState({
    storage: false,
    brightness: Platform.isTV,
    notifications: Platform.isTV,
  });
  const slideAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const mountAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    mountAnim.setValue(0);
    Animated.timing(mountAnim, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [mountAnim]);

  const step = ONBOARDING_STEPS[currentStep];
  const isLastStep = currentStep === ONBOARDING_STEPS.length - 1;

  const handleNext = () => {
    if (isLastStep) {
      onComplete();
      return;
    }

    // Animate transition
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH,
        duration: 260,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setCurrentStep(currentStep + 1);
      slideAnim.setValue(SCREEN_WIDTH);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(slideAnim, {
          toValue: 0,
          tension: 65,
          friction: 10,
          useNativeDriver: true,
        }),
      ]).start();
    });
  };

  const handleSkip = () => {
    onComplete();
  };

  const renderWelcomeStep = () => (
    <View style={styles.stepContent}>
      {step.id === 'welcome' ? (
        <View style={[styles.brandLogoFrame, { borderColor: theme.colors.glassBorderGlow || theme.colors.border, shadowColor: theme.colors.primary }]}>
          <Image source={require('../../assets/splash-icon.png')} style={styles.brandLogoImage} resizeMode="cover" />
        </View>
      ) : (
        <View style={[styles.iconCircle, { backgroundColor: theme.colors.primaryLight }]}>
          <Ionicons name={step.icon} size={64} color={theme.colors.primary} />
        </View>
      )}
      <Text style={[styles.title, { color: theme.colors.text }]}>{step.title}</Text>
      <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>{step.subtitle}</Text>
      <Text style={[styles.description, { color: theme.colors.textSecondary }]}>{step.description}</Text>
    </View>
  );

  const renderFeaturesStep = () => (
    <View style={styles.stepContent}>
      <View style={[styles.iconCircle, { backgroundColor: theme.colors.warningLight }]}>
        <Ionicons name={step.icon} size={64} color={theme.colors.warning} />
      </View>
      <Text style={[styles.title, { color: theme.colors.text }]}>{step.title}</Text>
      <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>{step.subtitle}</Text>

      <View style={styles.featuresList}>
        {(step.features || []).map((feature, index) => (
          <View
            key={feature?.title || feature?.icon || index}
            style={[styles.featureCard, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}
          >
            <View style={[styles.featureIcon, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1 }]}>
              <Ionicons name={feature.icon} size={24} color={theme.colors.primary} />
            </View>
            <View style={styles.featureInfo}>
              <Text style={[styles.featureTitle, { color: theme.colors.text }]}>{feature.title}</Text>
              <Text style={[styles.featureDesc, { color: theme.colors.textSecondary }]}>{feature.desc}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );

  const requestPermission = async (permId) => {
    try {
      if (permId === 'brightness') {
        // Try the dedicated utility first; fall back to Brightness.requestPermissionsAsync.
        const result = await requestBrightnessPermission();
        if (!result.granted) {
          const direct = await Brightness.requestPermissionsAsync();
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setPermissionsGranted((prev) => ({ ...prev, brightness: direct?.status === 'granted' }));
        } else {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setPermissionsGranted((prev) => ({ ...prev, brightness: true }));
        }
      } else if (permId === 'storage') {
        // Storage access on Android >= 10 is scoped — use the shared helper
        // (it verifies documentDirectory and persists the grant), then fall
        // back to a direct FileSystem probe only if granted isn't already known.
        const result = await requestStoragePermission();
        let granted = Boolean(result?.granted);
        if (!granted && FileSystem.documentDirectory) {
          const dirInfo = await FileSystem.getInfoAsync(FileSystem.documentDirectory);
          granted = Boolean(dirInfo?.exists);
        }
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setPermissionsGranted((prev) => ({ ...prev, storage: granted }));
      } else if (permId === 'notifications') {
        let granted = false;
        try {
          const notifeeMod = require('@notifee/react-native');
          const notifee = notifeeMod?.default || notifeeMod;
          if (notifee?.requestPermission) {
            const settings = await notifee.requestPermission();
            const authorizedVal = notifeeMod?.AuthorizationStatus?.AUTHORIZED ?? 1;
            const provisionalVal = notifeeMod?.AuthorizationStatus?.PROVISIONAL ?? 2;
            const authStatus = settings?.authorizationStatus;
            granted = Boolean(
              settings &&
              (authStatus === authorizedVal ||
                authStatus === provisionalVal ||
                settings.granted === true)
            );
          }
        } catch (_) {
          granted = false;
        }
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setPermissionsGranted((prev) => ({ ...prev, notifications: granted }));
      }
    } catch (_) {
      setPermissionsGranted((prev) => ({ ...prev, [permId]: false }));
    }
  };

  const renderPermissionsStep = () => (
    <View style={styles.stepContent}>
      <View style={[styles.iconCircle, { backgroundColor: theme.colors.successLight }]}>
        <Ionicons name={step.icon} size={64} color={theme.colors.success} />
      </View>
      <Text style={[styles.title, { color: theme.colors.text }]}>{step.title}</Text>
      <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>{step.subtitle}</Text>
      <View style={styles.permissionsList}>
        {PERMISSIONS_LIST.map((perm) => {
          const granted = permissionsGranted[perm.id];
          return (
            <View
              key={perm.id}
              style={[styles.permissionCard, { backgroundColor: theme.colors.cardBackground, borderColor: granted ? theme.colors.successBorder : theme.colors.cardBorder, borderWidth: 1 }, theme.shadows?.sm]}
            >
              <View style={styles.permissionHeader}>
                <View style={[styles.permissionIcon, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1 }]}>
                  <Ionicons name={perm.icon} size={22} color={theme.colors.primary} />
                </View>
                <View style={styles.permissionInfo}>
                  <Text style={[styles.permissionName, { color: theme.colors.text }]}>{perm.name}</Text>
                  <Text style={[styles.permissionDesc, { color: theme.colors.textSecondary }]}>{perm.desc}</Text>
                </View>
              </View>
              <View style={styles.permissionAction}>
                {granted ? (
                  <View style={[styles.grantedBadge, { backgroundColor: theme.colors.successLight }]}>
                    <Ionicons name="checkmark-circle" size={16} color={theme.colors.success} />
                    <Text style={[styles.grantedText, { color: theme.colors.success }]}>Granted</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.grantButton, { backgroundColor: theme.colors.primary }]}
                    onPress={() => requestPermission(perm.id)}
                  >
                    <Text style={[styles.grantButtonText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Grant</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>
      <Text style={[styles.permissionNote, { color: theme.colors.textSecondary }]}>
        You can configure permissions later in Settings.
      </Text>
    </View>
  );

  const renderStepContent = () => {
    switch (step.id) {
      case 'welcome':
        return renderWelcomeStep();
      case 'permissions':
        return renderPermissionsStep();
      case 'features':
        return renderFeaturesStep();
      case 'ready':
      default:
        return renderWelcomeStep();
    }
  };

  return (
    <LinearGradient colors={theme.colors.backgroundGradient} style={styles.container}>
      {/* Skip Button positioned cleanly below system status bar */}
      {!isLastStep && (
        <TouchableOpacity
          style={[
            styles.skipButton,
            {
              top: Math.max(insets?.top || 0, 24) + 10,
              backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surfaceElevated || theme.colors.surface,
              borderColor: theme.colors.glassBorder || theme.colors.border,
            },
            theme.shadows?.sm,
          ]}
          onPress={handleSkip}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.75}
        >
          <Text style={[styles.skipText, { color: theme.colors.textSecondary }]}>Skip</Text>
        </TouchableOpacity>
      )}
      <SafeAreaView style={styles.safeArea}>
        {/* Progress Indicators */}
        <View style={[styles.progressContainer, { marginTop: 56 }]}>
          {ONBOARDING_STEPS.map((_, index) => (
            <View
              key={index}
              style={[
                styles.progressDot,
                {
                  backgroundColor: index === currentStep ? theme.colors.primary : theme.colors.border,
                  width: index === currentStep ? 20 : 6,
                },
              ]}
            />
          ))}
        </View>

        {/* Content */}
        <Animated.View
          style={[
            styles.content,
            {
              opacity: Animated.multiply(fadeAnim, mountAnim),
              transform: [
                { translateX: slideAnim },
                { translateY: mountAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
              ],
            },
          ]}
        >
          {renderStepContent()}
        </Animated.View>

        {/* Navigation Buttons */}
        <View style={styles.navigation}>
          <TouchableOpacity
            style={[styles.nextButton, theme.shadows?.accentGlow]}
            onPress={handleNext}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={theme.colors.primaryGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.nextButtonGradient}
            >
              <Text style={[styles.nextButtonText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>
                {isLastStep ? 'Get Started' : 'Continue'}
              </Text>
              <Ionicons name={isLastStep ? 'checkmark-circle' : 'arrow-forward'} size={18} color={theme.colors.onPrimary || '#FFFFFF'} />
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  skipButton: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 56,
    marginBottom: 20,
  },
  progressDot: {
    height: 6,
    borderRadius: 3,
  },
  content: {
    flex: 1,
    paddingHorizontal: 24,
  },
  stepContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  brandLogoFrame: {
    width: 100,
    height: 100,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 28,
    elevation: 12,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
  },
  brandLogoImage: {
    width: '100%',
    height: '100%',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 14,
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 16,
  },
  permissionsList: {
    width: '100%',
    marginTop: 20,
    gap: 12,
  },
  permissionCard: {
    borderRadius: 18,
    borderCurve: 'continuous',
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  permissionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  permissionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionInfo: {
    flex: 1,
  },
  permissionName: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  permissionDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  permissionAction: {
    marginLeft: 8,
  },
  grantButton: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  grantButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  grantedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  grantedText: {
    fontSize: 12,
    fontWeight: '600',
  },
  permissionNote: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 16,
  },
  featuresList: {
    width: '100%',
    marginTop: 20,
    gap: 10,
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: 1,
    gap: 12,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureInfo: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  navigation: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  nextButton: {
    borderRadius: 999,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  nextButtonDisabled: {
    opacity: 0.5,
  },
  nextButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  nextButtonText: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
});

export default OnboardingScreen;
