import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { NavigationContainer, DarkTheme as NavDarkTheme, DefaultTheme as NavDefaultTheme, getFocusedRouteNameFromRoute, useIsFocused } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DownloadProvider, useDownloadApp, useDownloadData } from '../context/DownloadContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import HomeScreen from '../screens/HomeScreen';
import LibraryScreen from '../screens/LibraryScreen';
import SettingsScreen from '../screens/SettingsScreen';
import DiscoverScreen from '../screens/DiscoverScreen';
import MovieDetailsScreen from '../screens/MovieDetailsScreen';
import StreamListScreen from '../screens/StreamListScreen';
import SeeAllScreen from '../screens/SeeAllScreen';
import AddonsScreen from '../screens/AddonsScreen';
import PlayerScreen from '../screens/PlayerScreen';
import DevTorrentScreen from '../screens/DevTorrentScreen';
import OnboardingScreen from '../screens/OnboardingScreen';
import Ionicons from '@expo/vector-icons/Ionicons';
import { lightTheme, darkTheme } from '../styles/theme';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { DeviceEventEmitter, View, StyleSheet, Animated, Easing, InteractionManager } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ErrorBoundary from '../components/ErrorBoundary';
import BrandedSplash from '../components/BrandedSplash';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from './navigationRef';
import AppUpdateModal from '../components/AppUpdateModal';
import { checkForAppUpdates } from '../utils/AppUpdateService';
import { useTranslation } from '../utils/i18n';
import { getCachedOnboardingSync } from '../utils/cinemeta';

const ONBOARDING_COMPLETED_KEY = '@adm_onboarding_completed';
// Track cold-start animation per process lifetime so warm restarts open in 0ms without replaying splash timers.
let _coldStartRevealDone = false;

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

const DiscoverStack = React.memo(function DiscoverStack({ navigation }) {
    const { theme } = useTheme();
    return (
        <TabScene tabNavigation={navigation}>
            <Stack.Navigator
                screenOptions={{
                    headerStyle: { backgroundColor: theme.colors.surface },
                    headerTintColor: theme.colors.text,
                    headerShadowVisible: false,
                    headerBackTitleVisible: false,
                    animation: 'slide_from_right',
                    // Snappier-than-default push/pop keeps navigation feeling fluid
                    animationDuration: 260,
                    gestureEnabled: true,
                    fullScreenGestureEnabled: true,
                }}
            >
                <Stack.Screen name="DiscoverHome" component={DiscoverScreen} options={{ headerShown: false }} />
                <Stack.Screen name="MovieDetails" component={MovieDetailsScreen} options={{ title: 'Details' }} />
                <Stack.Screen name="StreamList" component={StreamListScreen} options={{ title: 'Streams' }} />
                <Stack.Screen name="SeeAll" component={SeeAllScreen} options={({ route }) => ({ title: route.params?.title || 'Continue Watching' })} />
            </Stack.Navigator>
        </TabScene>
    );
});

// Lives inside MainTabs but outside the navigator: it subscribes to the
// high-frequency downloads array and only notifies the parent when the active
// count actually changes, so progress ticks don't re-render the whole tab tree.
const ActiveDownloadsSync = React.memo(function ActiveDownloadsSync({ onChange }) {
    const { downloads } = useDownloadData();
    const activeCount = useMemo(
        () => (downloads ? downloads.filter(d => d.status !== 'Completed').length : 0),
        [downloads]
    );
    useEffect(() => {
        onChange(activeCount);
    }, [activeCount, onChange]);
    return null;
});

const AnimatedTabIcon = React.memo(({ routeName, focused, color, activeBg, activeBorder }) => {
    const scaleAnim = React.useRef(new Animated.Value(focused ? 1.05 : 1)).current;
    const rotateAnim = React.useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (focused) {
            Animated.sequence([
                Animated.timing(scaleAnim, { toValue: 0.84, duration: 80, useNativeDriver: true }),
                Animated.spring(scaleAnim, { toValue: 1.15, friction: 4, tension: 160, useNativeDriver: true }),
                Animated.spring(scaleAnim, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }),
            ]).start();

            if (routeName === 'Addons') {
                rotateAnim.setValue(0);
                Animated.sequence([
                    Animated.timing(rotateAnim, { toValue: 1, duration: 110, useNativeDriver: true }),
                    Animated.timing(rotateAnim, { toValue: -1, duration: 110, useNativeDriver: true }),
                    Animated.spring(rotateAnim, { toValue: 0, friction: 5, tension: 120, useNativeDriver: true }),
                ]).start();
            }
        } else {
            Animated.spring(scaleAnim, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }).start();
            rotateAnim.setValue(0);
        }
    }, [focused, routeName, scaleAnim, rotateAnim]);

    let iconName;
    if (routeName === 'Discover') {
        iconName = focused ? 'compass' : 'compass-outline';
    } else if (routeName === 'Download') {
        iconName = focused ? 'download' : 'download-outline';
    } else if (routeName === 'Library') {
        iconName = focused ? 'film' : 'film-outline';
    } else if (routeName === 'Addons') {
        iconName = focused ? 'extension-puzzle' : 'extension-puzzle-outline';
    } else if (routeName === 'Settings') {
        iconName = focused ? 'settings-sharp' : 'settings-outline';
    }

    const spin = rotateAnim.interpolate({
        inputRange: [-1, 0, 1],
        outputRange: ['-14deg', '0deg', '14deg'],
    });

    return (
        <View style={navStyles.tabItemContainer}>
            <Animated.View
                style={[
                    navStyles.iconPill,
                    focused && {
                        backgroundColor: activeBg || 'rgba(139, 92, 246, 0.16)',
                        borderColor: activeBorder || 'rgba(139, 92, 246, 0.35)',
                        borderWidth: 1,
                    },
                    {
                        transform: [
                            { scale: scaleAnim },
                            ...(routeName === 'Addons' ? [{ rotate: spin }] : []),
                        ],
                    },
                ]}
            >
                <Ionicons
                    name={iconName}
                    size={focused ? 21 : 20}
                    color={color}
                />
            </Animated.View>
        </View>
    );
});

const HIDE_TAB_ROUTES = new Set(['MovieDetails', 'StreamList', 'SeeAll']);

// ── Smooth tab switching ─────────────────────────────────────────────────────
// Root cause of the ~1 s "stuck" feel on Addons / Settings / Library: tabs are
// lazy, so the FIRST tap mounted a very large screen synchronously on the JS
// thread while the tab bar waited. Download felt smooth because its screen is
// light. Fix:
//  1. Heavy tabs are pre-mounted in the background shortly after startup
//     (cheap placeholder first, real screen after interactions), so a tap
//     only has to show an already-built screen.
//  2. If the user taps before that, the real screen mounts right AFTER the
//     tap's interactions instead of blocking them.
//  3. Every tab gets the same light, native-driver entrance (fade + 8px
//     rise). No cross-fade between scenes (that caused the old flicker), so the
//     navigator animation stays 'none'.
//  4. freezeOnBlur stops hidden tabs re-rendering on download progress ticks.
const TabScene = React.memo(function TabScene({ children, tabNavigation }) {
    const isFocused = useIsFocused();
    const enter = useRef(new Animated.Value(1)).current;
    const isInitialMountRef = useRef(true);
    const playEnter = useCallback(() => {
        if (isInitialMountRef.current) {
            isInitialMountRef.current = false;
            return;
        }
        enter.setValue(0.92);
        Animated.timing(enter, {
            toValue: 1,
            duration: 75,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [enter]);
    useEffect(() => {
        if (tabNavigation && typeof tabNavigation.addListener === 'function') {
            return tabNavigation.addListener('focus', playEnter);
        }
        if (isFocused) playEnter();
        return undefined;
    }, [tabNavigation, isFocused, playEnter]);
    return (
        <Animated.View
            style={{
                flex: 1,
                opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
                transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }],
            }}
        >
            {children}
        </Animated.View>
    );
});

const TabPlaceholder = React.memo(function TabPlaceholder() {
    const { theme } = useTheme();
    return <View style={{ flex: 1, backgroundColor: theme.colors.background }} />;
});

const makeTabScreen = (Component, preMountDelayMs = 0) => {
    const TabScreen = (props) => {
        const isFocused = useIsFocused();
        const [ready, setReady] = useState(preMountDelayMs === 0);
        useEffect(() => {
            if (ready) return undefined;
            // Mount immediately when the user actively selects the tab — waiting
            // on InteractionManager here stalled Addons & Settings behind a blank screen.
            if (isFocused) {
                setReady(true);
                return undefined;
            }
            let cancelled = false;
            let handle = null;
            const timer = setTimeout(() => {
                handle = InteractionManager.runAfterInteractions(() => {
                    if (!cancelled) setReady(true);
                });
            }, preMountDelayMs);
            return () => {
                cancelled = true;
                clearTimeout(timer);
                handle?.cancel?.();
            };
        }, [isFocused, ready]);
        return (
            <TabScene tabNavigation={props.navigation}>
                {ready ? <Component {...props} /> : <TabPlaceholder />}
            </TabScene>
        );
    };
    TabScreen.displayName = `TabScreen(${Component.displayName || Component.name || 'Screen'})`;
    return React.memo(TabScreen);
};

// Module-level so the component identity is stable across renders.
const DownloadTab = makeTabScreen(HomeScreen, 1800);
const LibraryTab = makeTabScreen(LibraryScreen, 2200);
const AddonsTab = makeTabScreen(AddonsScreen, 2600);
const SettingsTab = makeTabScreen(SettingsScreen, 3600);

const MainTabs = React.memo(function MainTabs() {
    const [activeCount, setActiveCount] = useState(0);
    const { theme, isDark } = useTheme();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();

    const baseTabBarStyle = useMemo(() => ({
        position: 'absolute',
        backgroundColor: 'transparent',
        borderTopWidth: 0,
        elevation: 0,
        shadowOpacity: 0,
        shadowRadius: 0,
        height: 58 + (insets.bottom || 0),
        paddingBottom: Math.max(insets.bottom || 0, 6),
        paddingTop: 6,
        bottom: 0,
        left: 0,
        right: 0,
    }), [insets.bottom]);

    return (
        <>
            <ActiveDownloadsSync onChange={setActiveCount} />
            <Tab.Navigator
                sceneContainerStyle={{ backgroundColor: theme.colors.background }}
                screenOptions={({ route }) => ({
                    animation: 'none',
                    freezeOnBlur: true,
                    tabBarIcon: ({ focused, color }) => (
                        <AnimatedTabIcon
                            routeName={route.name}
                            focused={focused}
                            color={color}
                            activeBg={theme.colors.badgeBg || theme.colors.primaryLight}
                            activeBorder={theme.colors.badgeBorder || theme.colors.cardBorderActive}
                        />
                    ),
                    tabBarActiveTintColor: theme.colors.primary,
                    tabBarInactiveTintColor: isDark ? 'rgba(255, 255, 255, 0.48)' : 'rgba(15, 23, 42, 0.48)',
                    tabBarBackground: () => (
                        <LinearGradient
                            colors={isDark
                                ? [
                                    'transparent',
                                    theme.mode === 'pureBlack' ? 'rgba(0, 0, 0, 0.80)' : 'rgba(7, 9, 14, 0.82)',
                                    theme.colors.background,
                                ]
                                : [
                                    'rgba(245, 247, 251, 0.0)',
                                    'rgba(245, 247, 251, 0.86)',
                                    theme.colors.background,
                                ]}
                            locations={[0, 0.52, 1]}
                            style={StyleSheet.absoluteFill}
                            pointerEvents="none"
                        />
                    ),
                    tabBarStyle: baseTabBarStyle,
                    tabBarItemStyle: {
                        paddingVertical: 2,
                    },
                    tabBarHideOnKeyboard: false,
                    tabBarLabelStyle: {
                        fontSize: 10.5,
                        fontWeight: '600',
                        letterSpacing: 0.2,
                        marginTop: 1,
                    },
                    headerShown: false,
                })}
            >
                <Tab.Screen
                    name="Discover"
                    component={DiscoverStack}
                    options={({ route }) => {
                        const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'DiscoverHome';
                        return {
                            title: t('tabDiscover'),
                            tabBarStyle: HIDE_TAB_ROUTES.has(focusedRoute) ? { display: 'none' } : baseTabBarStyle,
                        };
                    }}
                    listeners={({ navigation }) => ({
                        tabPress: (e) => {
                            e.preventDefault();
                            DeviceEventEmitter.emit('ResetDiscoverSearch');
                            navigation.navigate('Discover', { screen: 'DiscoverHome' });
                        },
                    })}
                />
                <Tab.Screen
                    name="Download"
                    component={DownloadTab}
                    options={{
                        title: t('tabDownloads'),
                        tabBarBadge: activeCount > 0 ? activeCount : undefined,
                        tabBarBadgeStyle: {
                            backgroundColor: theme.colors.primary,
                            color: theme.colors.onPrimary || '#FFFFFF',
                            fontSize: 11,
                            fontWeight: '700',
                            minWidth: 18,
                            height: 18,
                            lineHeight: 18,
                            borderRadius: 9,
                            borderWidth: 1.5,
                            borderColor: theme.colors.background,
                        },
                    }}
                />
                {/* lazy: false = mounted in the background (placeholder first, real screen after startup). */}
                <Tab.Screen name="Library" component={LibraryTab} options={{ title: t('tabLibrary'), lazy: false }} />
                <Tab.Screen name="Addons" component={AddonsTab} options={{ title: t('tabAddons'), lazy: false }} />
                <Tab.Screen name="Settings" component={SettingsTab} options={{ title: t('tabSettings'), lazy: false }} />
            </Tab.Navigator>
        </>
    );
});

function AppContent({ fontsReady = true }) {
    const { isContextReady } = useDownloadApp();
    const { theme, isDark, isThemeReady = true } = useTheme();
    const [showOnboarding, setShowOnboarding] = useState(() => {
        const cached = typeof getCachedOnboardingSync === 'function' ? getCachedOnboardingSync() : null;
        return cached === null ? null : !cached;
    });
    // Branded loading splash replaces bare ActivityIndicator during font, theme + context hydration
    const isSplashLoading = !fontsReady || !isContextReady || !isThemeReady || showOnboarding === null;
    const appReady = !isSplashLoading;
    const isColdSplashRef = useRef(!_coldStartRevealDone);
    const [splashMounted, setSplashMounted] = useState(!_coldStartRevealDone);
    const splashFade = useRef(new Animated.Value(_coldStartRevealDone ? 0 : 1)).current;
    const splashScale = useRef(new Animated.Value(1)).current;
    // Keep underlying content opaque behind BrandedSplash so crossfade never
    // bleeds raw background color or shifts theme hue mid-transition.
    const contentOpacity = useRef(new Animated.Value(1)).current;
    const contentScale = useRef(new Animated.Value(_coldStartRevealDone ? 1 : 0.965)).current;

    useEffect(() => {
        checkOnboardingStatus();
    }, []);

    useEffect(() => {
        if (!appReady) return undefined;
        if (!isColdSplashRef.current) {
            _coldStartRevealDone = true;
            contentScale.setValue(1);
            setSplashMounted(false);
            return undefined;
        }
        let cancelled = false;
        let handoffStarted = false;
        let anim = null;
        let safetyTimer = null;
        let layoutFallbackTimer = null;
        let rafId = null;

        const startHandoff = () => {
            if (cancelled || handoffStarted) return;
            handoffStarted = true;
            _coldStartRevealDone = true;
            const revealCurve = Easing.out(Easing.cubic);
            anim = Animated.parallel([
                Animated.timing(splashFade, {
                    toValue: 0,
                    duration: 165,
                    easing: revealCurve,
                    useNativeDriver: true,
                }),
                Animated.timing(splashScale, {
                    toValue: 1.14,
                    duration: 165,
                    easing: revealCurve,
                    useNativeDriver: true,
                }),
                Animated.timing(contentScale, {
                    toValue: 1,
                    duration: 185,
                    easing: revealCurve,
                    useNativeDriver: true,
                }),
            ]);
            anim.start(({ finished }) => {
                if (!cancelled && finished) setSplashMounted(false);
            });
            safetyTimer = setTimeout(() => {
                if (!cancelled) {
                    splashFade.setValue(0);
                    splashScale.setValue(1);
                    contentOpacity.setValue(1);
                    contentScale.setValue(1);
                    setSplashMounted(false);
                }
            }, 450);
        };

        if (showOnboarding) {
            rafId = requestAnimationFrame(startHandoff);
            return () => {
                cancelled = true;
                if (rafId !== null) cancelAnimationFrame(rafId);
                if (anim) anim.stop();
                if (safetyTimer) clearTimeout(safetyTimer);
            };
        }

        // Dismiss with Hero Zoom Reveal the instant Discover commits & lays out its Hero frame
        // (zero fixed min-hold delay; 240ms safety guard only if Hero isn't rendered).
        const readySub = DeviceEventEmitter.addListener('DiscoverContentReady', () => {
            if (!cancelled && !handoffStarted) {
                clearTimeout(layoutFallbackTimer);
                rafId = requestAnimationFrame(startHandoff);
            }
        });
        layoutFallbackTimer = setTimeout(() => {
            if (!cancelled && !handoffStarted) {
                rafId = requestAnimationFrame(startHandoff);
            }
        }, 240);

        return () => {
            cancelled = true;
            readySub?.remove?.();
            clearTimeout(layoutFallbackTimer);
            if (rafId !== null) cancelAnimationFrame(rafId);
            if (anim) anim.stop();
            if (safetyTimer) clearTimeout(safetyTimer);
        };
    }, [appReady, showOnboarding, splashFade, splashScale, contentOpacity, contentScale]);

    const checkOnboardingStatus = async () => {
        try {
            const cached = typeof getCachedOnboardingSync === 'function' ? getCachedOnboardingSync() : null;
            if (cached !== null) {
                setShowOnboarding(!cached);
                return;
            }
            // Timeout guard: if AsyncStorage hangs, fall back to onboarding
            // instead of leaving the spinner on screen indefinitely.
            const completed = await Promise.race([
                AsyncStorage.getItem(ONBOARDING_COMPLETED_KEY),
                new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
            ]);
            setShowOnboarding(completed !== 'true');
        } catch (error) {
            console.error('Error checking onboarding status:', error);
            setShowOnboarding(true);
        }
    };

    const handleOnboardingComplete = async () => {
        try {
            await AsyncStorage.setItem(ONBOARDING_COMPLETED_KEY, 'true');
            setShowOnboarding(false);
        } catch (error) {
            console.error('Error saving onboarding status:', error);
            setShowOnboarding(false);
        }
    };

    return (
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
            {appReady && (
                <Animated.View
                    style={{
                        flex: 1,
                        opacity: contentOpacity,
                        transform: [{ scale: contentScale }],
                    }}
                >
                    {showOnboarding ? (
                        <OnboardingScreen
                            onComplete={handleOnboardingComplete}
                            theme={isDark ? darkTheme : lightTheme}
                        />
                    ) : (
                        <RootStack.Navigator screenOptions={{ headerShown: false, presentation: 'card', animationDuration: 260, contentStyle: { backgroundColor: theme.colors.background } }}>
                            <RootStack.Screen name="MainTabs" component={MainTabs} />
                            <RootStack.Screen
                                name="Player"
                                component={PlayerScreen}
                                options={{
                                    gestureEnabled: false,
                                    animation: 'fade',
                                    animationDuration: 220,
                                    contentStyle: { backgroundColor: '#000' },
                                }}
                            />
                            <RootStack.Screen name="DevTorrent" component={DevTorrentScreen} options={{ animation: 'slide_from_right', animationDuration: 240, contentStyle: { backgroundColor: theme.colors.background } }} />
                        </RootStack.Navigator>
                    )}
                </Animated.View>
            )}
            {splashMounted && (
                <Animated.View
                    pointerEvents={appReady ? 'none' : 'auto'}
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            opacity: splashFade,
                            zIndex: 9999,
                            transform: [{ scale: splashScale }],
                        },
                    ]}
                >
                    <BrandedSplash theme={theme} />
                </Animated.View>
            )}
        </View>
    );
}

const linking = {
    prefixes: ['admclone://'],
    config: {
        screens: {
            MainTabs: '',
            Player: {
                path: 'player',
                parse: {
                    url: (v) => decodeURIComponent(v),
                    title: (v) => decodeURIComponent(v),
                },
            },
            DevTorrent: 'devtorrent',
        },
    },
};

const ThemedAppContainer = React.memo(function ThemedAppContainer({ fontsReady = true }) {
    const { theme, isDark } = useTheme();
    const [pendingUpdate, setPendingUpdate] = useState(null);
    const [showUpdateModal, setShowUpdateModal] = useState(false);

    useEffect(() => {
        // Delayed background check 4s after app startup to avoid any cold-start contention
        const timer = setTimeout(async () => {
            try {
                const info = await checkForAppUpdates({ force: false });
                if (info && info.hasUpdate) {
                    setPendingUpdate(info);
                    setShowUpdateModal(true);
                }
            } catch (_) { }
        }, 4000);
        return () => clearTimeout(timer);
    }, []);

    const baseTheme = isDark ? NavDarkTheme : NavDefaultTheme;
    const navTheme = useMemo(() => ({
        ...baseTheme,
        dark: Boolean(isDark),
        colors: {
            ...baseTheme.colors,
            primary: theme?.colors?.primary || baseTheme.colors.primary,
            background: theme?.colors?.background || baseTheme.colors.background,
            card: theme?.colors?.surface || baseTheme.colors.card,
            text: theme?.colors?.text || baseTheme.colors.text,
            border: theme?.colors?.border || baseTheme.colors.border,
            notification: theme?.colors?.primary || baseTheme.colors.notification,
        },
        fonts: baseTheme?.fonts || {
            regular: { fontFamily: 'sans-serif', fontWeight: 'normal' },
            medium: { fontFamily: 'sans-serif-medium', fontWeight: '500' },
            bold: { fontFamily: 'sans-serif', fontWeight: 'bold' },
            heavy: { fontFamily: 'sans-serif', fontWeight: '700' },
        },
    }), [baseTheme, isDark, theme]);

    return (
        <>
            <NavigationContainer ref={navigationRef} linking={linking} theme={navTheme}>
                <AppContent fontsReady={fontsReady} />
            </NavigationContainer>
            <AppUpdateModal
                visible={showUpdateModal}
                updateInfo={pendingUpdate}
                onClose={() => setShowUpdateModal(false)}
            />
        </>
    );
});

export default function AppNavigator({ fontsReady = true }) {
    return (
        <ErrorBoundary>
            <DownloadProvider>
                <ThemeProvider>
                    <ThemedAppContainer fontsReady={fontsReady} />
                </ThemeProvider>
            </DownloadProvider>
        </ErrorBoundary>
    );
}

const navStyles = StyleSheet.create({
    tabItemContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        height: 34,
    },
    iconPill: {
        width: 40,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
