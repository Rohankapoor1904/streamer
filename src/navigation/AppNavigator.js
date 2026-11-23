import React, { useState, useEffect, useMemo } from 'react';
import { NavigationContainer, DarkTheme as NavDarkTheme, DefaultTheme as NavDefaultTheme } from '@react-navigation/native';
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
import { DeviceEventEmitter, View, ActivityIndicator, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ErrorBoundary from '../components/ErrorBoundary';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from './navigationRef';
import AppUpdateModal from '../components/AppUpdateModal';
import { checkForAppUpdates } from '../utils/AppUpdateService';

const ONBOARDING_COMPLETED_KEY = '@adm_onboarding_completed';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

const DiscoverStack = React.memo(function DiscoverStack() {
    const { theme } = useTheme();
    return (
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

const TabBarCustomButton = React.memo((props) => {
    const pressScale = React.useRef(new Animated.Value(1)).current;
    const handlePressIn = (e) => {
        Animated.spring(pressScale, { toValue: 0.90, tension: 240, friction: 10, useNativeDriver: true }).start();
        props.onPressIn?.(e);
    };
    const handlePressOut = (e) => {
        Animated.spring(pressScale, { toValue: 1, tension: 160, friction: 7, useNativeDriver: true }).start();
        props.onPressOut?.(e);
    };

    return (
        <TouchableOpacity
            {...props}
            activeOpacity={0.88}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            style={[props.style, { transform: [{ scale: pressScale }] }]}
        />
    );
});

const AnimatedTabIcon = React.memo(({ routeName, focused, color }) => {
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
                    focused && [
                        navStyles.iconPillActive,
                        {
                            backgroundColor: withAlpha(color, 0.14),
                            borderColor: withAlpha(color, 0.28),
                        },
                    ],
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

const MainTabs = React.memo(function MainTabs() {
    const [activeCount, setActiveCount] = useState(0);
    const { theme, isDark } = useTheme();
    const insets = useSafeAreaInsets();

    return (
        <>
            <ActiveDownloadsSync onChange={setActiveCount} />
            <Tab.Navigator
            sceneContainerStyle={{ backgroundColor: theme.colors.background }}
            screenOptions={({ route }) => ({
                animation: 'none',
                tabBarButton: (props) => <TabBarCustomButton {...props} />,
                tabBarIcon: ({ focused, color }) => (
                    <AnimatedTabIcon routeName={route.name} focused={focused} color={color} />
                ),
                tabBarActiveTintColor: theme.colors.primary,
                tabBarInactiveTintColor: isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(0, 0, 0, 0.45)',
                tabBarBackground: () => (
                    <LinearGradient
                        colors={isDark
                            ? ['rgba(11, 13, 20, 0.0)', 'rgba(11, 13, 20, 0.88)', 'rgba(11, 13, 20, 0.98)']
                            : ['rgba(255, 255, 255, 0.0)', 'rgba(255, 255, 255, 0.88)', 'rgba(255, 255, 255, 0.98)']}
                        locations={[0, 0.35, 1]}
                        style={StyleSheet.absoluteFill}
                        pointerEvents="none"
                    />
                ),
                tabBarStyle: {
                    position: 'absolute',
                    backgroundColor: 'transparent',
                    borderTopWidth: 0,
                    elevation: 0,
                    shadowOpacity: 0,
                    height: 58 + (insets.bottom || 0),
                    paddingBottom: Math.max(insets.bottom || 0, 6),
                    paddingTop: 6,
                    bottom: 0,
                    left: 0,
                    right: 0,
                },
                tabBarItemStyle: {
                    paddingVertical: 2,
                },
                tabBarHideOnKeyboard: true,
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
                component={HomeScreen}
                options={{
                    tabBarBadge: activeCount > 0 ? activeCount : undefined,
                    tabBarBadgeStyle: {
                        backgroundColor: theme.colors.primary,
                        color: '#FFFFFF',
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
            <Tab.Screen name="Library" component={LibraryScreen} />
            <Tab.Screen name="Addons" component={AddonsScreen} />
            <Tab.Screen name="Settings" component={SettingsScreen} />
            </Tab.Navigator>
        </>
    );
});

function AppContent() {
    const { isContextReady } = useDownloadApp();
    const { theme, isDark } = useTheme();
    const [showOnboarding, setShowOnboarding] = useState(null);

    useEffect(() => {
        checkOnboardingStatus();
    }, []);

    const checkOnboardingStatus = async () => {
        try {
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

    if (!isContextReady || showOnboarding === null) {
        return (
            <View style={[styles.loadingContainer, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </View>
        );
    }

    if (showOnboarding) {
        return (
            <OnboardingScreen
                onComplete={handleOnboardingComplete}
                theme={isDark ? darkTheme : lightTheme}
            />
        );
    }

    return (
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
                    url:   (v) => decodeURIComponent(v),
                    title: (v) => decodeURIComponent(v),
                },
            },
            DevTorrent: 'devtorrent',
        },
    },
};

const ThemedAppContainer = React.memo(function ThemedAppContainer() {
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
            } catch (_) {}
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
                <AppContent />
            </NavigationContainer>
            <AppUpdateModal
                visible={showUpdateModal}
                updateInfo={pendingUpdate}
                onClose={() => setShowUpdateModal(false)}
            />
        </>
    );
});

export default function AppNavigator() {
    return (
        <ErrorBoundary>
            <DownloadProvider>
                <ThemeProvider>
                    <ThemedAppContainer />
                </ThemeProvider>
            </DownloadProvider>
        </ErrorBoundary>
    );
}

const styles = StyleSheet.create({
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
});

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
        borderWidth: 1,
        borderColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconPillActive: {
        borderWidth: 1,
    },
});

const withAlpha = (color, alpha) => {
    if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) {
        const hex = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
        return `${color}${hex}`;
    }
    return color;
};
