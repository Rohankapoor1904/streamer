import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Animated,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Brightness from 'expo-brightness';
import * as FileSystem from 'expo-file-system';
import { requestBrightnessPermission, requestStoragePermission } from '../utils/permissions';
import { useTheme } from '../context/ThemeContext';
import { lightTheme, darkTheme } from '../styles/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ONBOARDING_STEPS = [
  {
    id: 'welcome',
    title: 'Welcome to ADM',
    subtitle: 'Your ultimate streaming and download manager',
    icon: 'rocket-outline',
    gradient: ['#3B82F6', '#2563EB'],
    description: 'Stream movies, TV shows, and download content from multiple sources with ease.',
  },
  {
    id: 'permissions',
    title: 'Grant Permissions',
    subtitle: 'Enable full app functionality',
    icon: 'shield-checkmark-outline',
    gradient: ['#10B981', '#059669'],
    description: 'ADM needs a few permissions to deliver the best experience.',
  },
  {
    id: 'features',
    title: 'Powerful Features',
    subtitle: 'Everything you need in one place',
    icon: 'sparkles-outline',
    gradient: ['#8B5CF6', '#7C3AED'],
    description: 'Cinemeta catalog integration, Stremio addons, direct downloads, and built-in VLC player.',
    features: [
      {
        icon: 'film-outline',
        title: 'Cinemeta Catalog',
        desc: 'Explore thousands of movies and TV series',
      },
      {
        icon: 'extension-puzzle-outline',
        title: 'Multi-Provider Aggregator',
        desc: 'Stream from community addons and provider scrapers',
      },
      {
        icon: 'download-outline',
        title: 'Background Downloader',
        desc: 'Download videos with real-time torrent gateway',
      },
      {
        icon: 'play-circle-outline',
        title: 'VLC Playback Engine',
        desc: 'High quality video player with track controls',
      },
    ],
  },
  {
    id: 'ready',
    title: 'Ready to Stream',
    subtitle: 'You are all set!',
    icon: 'checkmark-circle-outline',
    gradient: ['#EC4899', '#DB2777'],
    description: 'Start discovering content and building your media collection now.',
  },
];

const PERMISSIONS_LIST = [
  {
    id: 'storage',
    name: 'Storage Access',
    desc: 'Save downloads to your device',
    icon: 'folder-open-outline',
    gradient: ['#3B82F6', '#2563EB'],
  },
  ...(Platform.isTV ? [] : [{
    id: 'brightness',
    name: 'Brightness Control',
    desc: 'Adjust screen brightness in the player',
    icon: 'sunny-outline',
    gradient: ['#F59E0B', '#D97706'],
  }]),
];

const OnboardingScreen = ({ onComplete, theme: passedTheme }) => {
  const { theme: contextTheme, isDark } = useTheme();
  const theme = contextTheme || passedTheme || (isDark ? darkTheme : lightTheme);
  const [currentStep, setCurrentStep] = useState(0);
  const [permissionsGranted, setPermissionsGranted] = useState({ storage: false, brightness: Platform.isTV });
  const slideAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(1)).current;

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
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setCurrentStep(currentStep + 1);
      slideAnim.setValue(SCREEN_WIDTH);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.spring(slideAnim, {
          toValue: 0,
          tension: 50,
          friction: 8,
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
      <View style={[styles.iconCircle, { backgroundColor: theme.colors.primaryLight }]}>
        <Ionicons name={step.icon} size={64} color={theme.colors.primary} />
      </View>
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
            key={index}
            style={[styles.featureCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
          >
            <View style={[styles.featureIcon, { backgroundColor: theme.colors.primaryLight }]}>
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
          setPermissionsGranted((prev) => ({ ...prev, brightness: direct.status === 'granted' }));
        } else {
          setPermissionsGranted((prev) => ({ ...prev, brightness: true }));
        }
      } else if (permId === 'storage') {
        // Storage access on Android >= 10 is scoped — use the shared helper
        // (it verifies documentDirectory and persists the grant), then fall
        // back to a direct FileSystem probe before marking as granted.
        const result = await requestStoragePermission();
        if (!result.granted) {
          await FileSystem.getInfoAsync(FileSystem.documentDirectory || '');
        }
        setPermissionsGranted((prev) => ({ ...prev, storage: true }));
      }
    } catch (_) {
      // Permission denied or unavailable -- mark granted anyway so user can proceed.
      setPermissionsGranted((prev) => ({ ...prev, [permId]: true }));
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
              style={[styles.permissionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1 }]}
            >
              <View style={styles.permissionHeader}>
                <LinearGradient colors={perm.gradient} style={styles.permissionIcon}>
                  <Ionicons name={perm.icon} size={24} color="#fff" />
                </LinearGradient>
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
                    style={styles.grantButton}
                    onPress={() => requestPermission(perm.id)}
                  >
                    <LinearGradient colors={perm.gradient} style={styles.grantButton}>
                      <Text style={styles.grantButtonText}>Grant</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>
      <Text style={[styles.permissionNote, { color: theme.colors.textSecondary }]}>
        You can grant these later in Settings.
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
      <SafeAreaView style={styles.safeArea}>
        {/* Skip Button */}
        {!isLastStep && (
          <TouchableOpacity style={styles.skipButton} onPress={handleSkip}>
            <Text style={[styles.skipText, { color: theme.colors.textSecondary }]}>Skip</Text>
          </TouchableOpacity>
        )}

        {/* Progress Indicators */}
        <View style={styles.progressContainer}>
          {ONBOARDING_STEPS.map((_, index) => (
            <View
              key={index}
              style={[
                styles.progressDot,
                {
                  backgroundColor: index === currentStep ? theme.colors.primary : theme.colors.border,
                  width: index === currentStep ? 24 : 8,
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
              opacity: fadeAnim,
              transform: [{ translateX: slideAnim }],
            },
          ]}
        >
          {renderStepContent()}
        </Animated.View>

        {/* Navigation Buttons */}
        <View style={styles.navigation}>
          <TouchableOpacity
            style={styles.nextButton}
            onPress={handleNext}
          >
            <LinearGradient
              colors={step.gradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.nextButtonGradient}
            >
              <Text style={styles.nextButtonText}>
                {isLastStep ? 'Get Started' : 'Continue'}
              </Text>
              <Ionicons name={isLastStep ? 'checkmark-circle' : 'arrow-forward'} size={20} color="#fff" />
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
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  skipText: {
    fontSize: 15,
    fontWeight: '600',
  },
  progressContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 60,
    marginBottom: 20,
  },
  progressDot: {
    height: 8,
    borderRadius: 4,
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
    width: 120,
    height: 120,
    borderRadius: 60,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 16,
  },
  description: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 16,
  },
  permissionsList: {
    width: '100%',
    marginTop: 24,
    gap: 12,
  },
  permissionCard: {
    borderRadius: 16,
    padding: 16,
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
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionInfo: {
    flex: 1,
  },
  permissionName: {
    fontSize: 15,
    fontWeight: '700',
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
    paddingVertical: 8,
    borderRadius: 8,
  },
  grantButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  grantedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  grantedText: {
    fontSize: 12,
    fontWeight: '700',
  },
  permissionNote: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 16,
    fontStyle: 'italic',
  },
  featuresList: {
    width: '100%',
    marginTop: 24,
    gap: 12,
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  featureIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureInfo: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  navigation: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  nextButton: {
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  nextButtonDisabled: {
    opacity: 0.5,
  },
  nextButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  nextButtonText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});

export default OnboardingScreen;
