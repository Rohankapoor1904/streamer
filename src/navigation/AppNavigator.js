import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { NavigationContainer, DarkTheme as NavDarkTheme, DefaultTheme as NavDefaultTheme, getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DownloadProvider, useDownloadReady, useDownloadData } from '../context/DownloadContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DiscoverScreen from '../screens/DiscoverScreen';
import Ionicons from '@expo/vector-icons/Ionicons';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { DeviceEventEmitter, View, StyleSheet, Animated, Easing } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ErrorBoundary from '../components/ErrorBoundary';
import BrandedSplash from '../components/BrandedSplash';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from './navigationRef';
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
                <Stack.Screen name="MovieDetails" getComponent={() => require('../screens/MovieDetailsScreen').default} options={{ title: 'Details' }} />
                <Stack.Screen name="StreamList" getComponent={() => require('../screens/StreamListScreen').default} options={{ title: 'Streams' }} />
                <Stack.Screen name="SeeAll" getComponent={() => require('../screens/SeeAllScreen').default} options={({ route }) => ({ title: route.params?.title || 'Continue Watching' })} />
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
// Secondary tabs use true on-demand lazy mounting (`lazy: true`) paired with
// lazy `require()` factories so non-initial screens neither parse at boot nor
// collide with startup/scrolling, while mounting immediately on first tap.
// `freezeOnBlur: true` keeps visited tabs frozen when hidden.
const TabScene = React.memo(function TabScene({ children, tabNavigation }) {
    const enter = useRef(new Animated.Value(1)).current;
    const isInitialMountRef = useRef(true);
    const playEnter = useCallback(() => {
        if (isInitialMountRef.current) {
            isInitialMountRef.current = false;
            return;
        }
        enter.setValue(0);
        Animated.timing(enter, {
            toValue: 1,
            duration: 140,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [enter]);
    useEffect(() => {
        if (tabNavigation && typeof tabNavigation.addListener === 'function') {
            return tabNavigation.addListener('focus', playEnter);
        }
        return undefined;
    }, [tabNavigation, playEnter]);
    const animatedStyle = useMemo(() => ({
        flex: 1,
        opacity: enter.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }),
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
    }), [enter]);
    return (
        <Animated.View style={animatedStyle}>
            {children}
        </Animated.View>
    );
});

const TabBarBackground = React.memo(function TabBarBackground({ colors }) {
    return (
        <LinearGradient
            colors={colors}
            locations={[0, 0.52, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
        />
    );
});

const makeTabScreen = (loadComponent) => {
    const TabScreen = (props) => {
        const ScreenComponent = useMemo(() => loadComponent(), []);
        return (
            <TabScene tabNavigation={props.navigation}>
                <ScreenComponent {...props} />
            </TabScene>
        );
    };
    TabScreen.displayName = 'LazyTabScreen';
    return React.memo(TabScreen);
};

// Module-level so the component identity is stable across renders.
const DownloadTab = makeTabScreen(() => require('../screens/HomeScreen').default);
const LibraryTab = makeTabScreen(() => require('../screens/LibraryScreen').default);
const AddonsTab = makeTabScreen(() => require('../screens/AddonsScreen').default);
const SettingsTab = makeTabScreen(() => require('../screens/SettingsScreen').default);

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

    const tabBarGradientColors = useMemo(() => (
        isDark
            ? [
                'transparent',
                theme.mode === 'pureBlack' ? 'rgba(0, 0, 0, 0.80)' : 'rgba(7, 9, 14, 0.82)',
                theme.colors.background,
            ]
            : [
                'rgba(245, 247, 251, 0.0)',
                'rgba(245, 247, 251, 0.86)',
                theme.colors.background,
            ]
    ), [isDark, theme.mode, theme.colors.background]);

    const renderTabBarBackground = useCallback(
        () => <TabBarBackground colors={tabBarGradientColors} />,
        [tabBarGradientColors]
    );

    const activeBg = theme.colors.badgeBg || theme.colors.primaryLight;
    const activeBorder = theme.colors.badgeBorder || theme.colors.cardBorderActive;
    const inactiveTint = isDark ? 'rgba(255, 255, 255, 0.48)' : 'rgba(15, 23, 42, 0.48)';

    const tabScreenOptions = useCallback(({ route }) => ({
        animation: 'none',
        lazy: true,
        freezeOnBlur: true,
        tabBarIcon: ({ focused, color }) => (
            <AnimatedTabIcon
                routeName={route.name}
                focused={focused}
                color={color}
                activeBg={activeBg}
                activeBorder={activeBorder}
            />
        ),
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: inactiveTint,
        tabBarBackground: renderTabBarBackground,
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
    }), [activeBg, activeBorder, theme.colors.primary, inactiveTint, renderTabBarBackground, baseTabBarStyle]);

    const discoverTabOptions = useCallback(({ route }) => {
        const focusedRoute = getFocusedRouteNameFromRoute(route) ?? 'DiscoverHome';
        return {
            title: t('tabDiscover'),
            tabBarStyle: HIDE_TAB_ROUTES.has(focusedRoute) ? { display: 'none' } : baseTabBarStyle,
        };
    }, [t, baseTabBarStyle]);

    const discoverTabListeners = useCallback(({ navigation }) => ({
        tabPress: (e) => {
            if (!navigation.isFocused()) return;
            e.preventDefault();
            DeviceEventEmitter.emit('ResetDiscoverSearch');
            navigation.navigate('Discover', { screen: 'DiscoverHome' });
        },
    }), []);

    const downloadTabOptions = useMemo(() => ({
        title: t('tabDownloads'),
        lazy: true,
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
    }), [t, activeCount, theme.colors.primary, theme.colors.onPrimary, theme.colors.background]);

    const libraryTabOptions = useMemo(() => ({ title: t('tabLibrary'), lazy: true }), [t]);
    const addonsTabOptions = useMemo(() => ({ title: t('tabAddons'), lazy: true }), [t]);
    const settingsTabOptions = useMemo(() => ({ title: t('tabSettings'), lazy: true }), [t]);

    return (
        <>
            <ActiveDownloadsSync onChange={setActiveCount} />
            <Tab.Navigator
                sceneContainerStyle={{ backgroundColor: theme.colors.background }}
                screenOptions={tabScreenOptions}
            >
                <Tab.Screen
                    name="Discover"
                    component={DiscoverStack}
                    options={discoverTabOptions}
                    listeners={discoverTabListeners}
                />
                <Tab.Screen name="Download" component={DownloadTab} options={downloadTabOptions} />
                <Tab.Screen name="Library" component={LibraryTab} options={libraryTabOptions} />
                <Tab.Screen name="Addons" component={AddonsTab} options={addonsTabOptions} />
                <Tab.Screen name="Settings" component={SettingsTab} options={settingsTabOptions} />
            </Tab.Navigator>
        </>
    );
});

function AppContent({ fontsReady = true }) {
    const { isContextReady, initialOnboardingCompleted } = useDownloadReady();
    const { theme, isThemeReady = true } = useTheme();
    const [showOnboarding, setShowOnboarding] = useState(() => {
        const cached = typeof getCachedOnboardingSync === 'function' ? getCachedOnboardingSync() : null;
        if (cached !== null) return !cached;
        return initialOnboardingCompleted === null ? null : !initialOnboardingCompleted;
    });
    // Branded loading splash replaces bare ActivityIndicator during font, theme + context hydration
    const isSplashLoading = !fontsReady || !isContextReady || !isThemeReady || showOnboarding === null;
    const appReady = !isSplashLoading;
    const isColdSplashRef = useRef(!_coldStartRevealDone);
    const [splashMounted, setSplashMounted] = useState(!_coldStartRevealDone);
    const [handoffReady, setHandoffReady] = useState(false);

    const handleSplashExitComplete = useCallback(() => {
        setSplashMounted(false);
    }, []);

    useEffect(() => {
        const cached = typeof getCachedOnboardingSync === 'function' ? getCachedOnboardingSync() : null;
        if (cached === null && !isContextReady && initialOnboardingCompleted === null) {
            return;
        }
        checkOnboardingStatus();
    }, [isContextReady, initialOnboardingCompleted]);

    useEffect(() => {
        if (!appReady) return undefined;
        if (!isColdSplashRef.current) {
            _coldStartRevealDone = true;
            setSplashMounted(false);
            return undefined;
        }
        let cancelled = false;
        let handoffTriggered = false;
        let layoutFallbackTimer = null;
        let rafId = null;

        const triggerHandoff = () => {
            if (cancelled || handoffTriggered) return;
            handoffTriggered = true;
            _coldStartRevealDone = true;
            setHandoffReady(true);
        };

        if (showOnboarding) {
            rafId = requestAnimationFrame(triggerHandoff);
            return () => {
                cancelled = true;
                if (rafId !== null) cancelAnimationFrame(rafId);
            };
        }

        // Coordinate exit the instant Discover commits its Hero frame (350ms fallback guard).
        const readySub = DeviceEventEmitter.addListener('DiscoverContentReady', () => {
            if (!cancelled && !handoffTriggered) {
                clearTimeout(layoutFallbackTimer);
                rafId = requestAnimationFrame(triggerHandoff);
            }
        });
        layoutFallbackTimer = setTimeout(() => {
            if (!cancelled && !handoffTriggered) {
                rafId = requestAnimationFrame(triggerHandoff);
            }
        }, 350);

        return () => {
            cancelled = true;
            readySub?.remove?.();
            clearTimeout(layoutFallbackTimer);
            if (rafId !== null) cancelAnimationFrame(rafId);
        };
    }, [appReady, showOnboarding]);

    useEffect(() => {
        if (!handoffReady || !splashMounted) return undefined;
        const safetyTimer = setTimeout(() => {
            setSplashMounted(false);
        }, 900);
        return () => clearTimeout(safetyTimer);
    }, [handoffReady, splashMounted]);

    const checkOnboardingStatus = async () => {
        try {
            const cached = typeof getCachedOnboardingSync === 'function' ? getCachedOnboardingSync() : null;
            if (cached !== null) {
                setShowOnboarding(!cached);
                return;
            }
            if (initialOnboardingCompleted !== null) {
                setShowOnboarding(!initialOnboardingCompleted);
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

    const OnboardingScreen = showOnboarding ? require('../screens/OnboardingScreen').default : null;

    return (
        <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
            {appReady && (
                <View style={{ flex: 1 }}>
                    {showOnboarding ? (
                        <OnboardingScreen
                            onComplete={handleOnboardingComplete}
                            theme={theme}
                        />
                    ) : (
                        <RootStack.Navigator screenOptions={{ headerShown: false, presentation: 'card', animationDuration: 260, contentStyle: { backgroundColor: theme.colors.background } }}>
                            <RootStack.Screen name="MainTabs" component={MainTabs} />
                            <RootStack.Screen
                                name="Player"
                                getComponent={() => require('../screens/PlayerScreen').default}
                                options={{
                                    gestureEnabled: false,
                                    animation: 'fade',
                                    animationDuration: 220,
                                    contentStyle: { backgroundColor: '#000' },
                                }}
                            />
                            <RootStack.Screen name="DevTorrent" getComponent={() => require('../screens/DevTorrentScreen').default} options={{ animation: 'slide_from_right', animationDuration: 240, contentStyle: { backgroundColor: theme.colors.background } }} />
                        </RootStack.Navigator>
                    )}
                </View>
            )}
            {splashMounted && (
                <View
                    pointerEvents={handoffReady ? 'none' : 'auto'}
                    style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}
                >
                    <BrandedSplash
                        theme={theme}
                        isReady={handoffReady}
                        onExitComplete={handleSplashExitComplete}
                    />
                </View>
            )}
        </View>
    );
}

const safeDecodeUriComponent = (v) => {
    if (typeof v !== 'string') return v;
    try {
        return decodeURIComponent(v);
    } catch (_) {
        return v;
    }
};

const linking = {
    prefixes: ['admclone://'],
    config: {
        screens: {
            MainTabs: '',
            Player: {
                path: 'player',
                parse: {
                    url: safeDecodeUriComponent,
                    title: safeDecodeUriComponent,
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
        let cancelled = false;
        // Delayed background check after startup settles to avoid any cold-start contention
        const timer = setTimeout(async () => {
            try {
                const { checkForAppUpdates } = require('../utils/AppUpdateService');
                const info = await checkForAppUpdates({ force: false });
                if (!cancelled && info && info.hasUpdate) {
                    setPendingUpdate(info);
                    setShowUpdateModal(true);
                }
            } catch (_) { }
        }, 5500);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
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

    const AppUpdateModal = showUpdateModal ? require('../components/AppUpdateModal').default : null;

    return (
        <>
            <NavigationContainer ref={navigationRef} linking={linking} theme={navTheme}>
                <AppContent fontsReady={fontsReady} />
            </NavigationContainer>
            {AppUpdateModal && (
                <AppUpdateModal
                    visible={showUpdateModal}
                    updateInfo={pendingUpdate}
                    onClose={() => setShowUpdateModal(false)}
                />
            )}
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
