import React, { useState, useEffect } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DownloadProvider, useDownloads } from '../context/DownloadContext';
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
import { DeviceEventEmitter, View, ActivityIndicator, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import ErrorBoundary from '../components/ErrorBoundary';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
                animationDuration: 280,
            }}
        >
            <Stack.Screen name="DiscoverHome" component={DiscoverScreen} options={{ headerShown: false }} />
            <Stack.Screen name="MovieDetails" component={MovieDetailsScreen} options={{ title: 'Details' }} />
            <Stack.Screen name="StreamList" component={StreamListScreen} options={{ title: 'Streams' }} />
            <Stack.Screen name="SeeAll" component={SeeAllScreen} options={({ route }) => ({ title: route.params?.title || 'Continue Watching' })} />
        </Stack.Navigator>
    );
});

const MainTabs = React.memo(function MainTabs() {
    const { downloads } = useDownloads();
    const { theme, isDark } = useTheme();
    const activeCount = downloads ? downloads.filter(d => d.status !== 'Completed').length : 0;
    const insets = useSafeAreaInsets();

    return (
        <Tab.Navigator
            screenOptions={({ route }) => ({
                tabBarIcon: ({ focused, color }) => {
                    let iconName;

                    if (route.name === 'Discover') {
                        iconName = focused ? 'compass' : 'compass-outline';
                    } else if (route.name === 'Download') {
                        iconName = focused ? 'download' : 'download-outline';
                    } else if (route.name === 'Library') {
                        iconName = focused ? 'film' : 'film-outline';
                    } else if (route.name === 'Addons') {
                        iconName = focused ? 'extension-puzzle' : 'extension-puzzle-outline';
                    } else if (route.name === 'Settings') {
                        iconName = focused ? 'settings-sharp' : 'settings-outline';
                    }

                    return (
                        <View style={navStyles.tabItemContainer}>
                            <View style={focused ? [navStyles.activeIconGlow, { shadowColor: color }] : null}>
                                <Ionicons
                                    name={iconName}
                                    size={focused ? 23 : 21}
                                    color={color}
                                />
                            </View>
                            {focused && (
                                <View
                                    style={[
                                        navStyles.activeIndicatorPill,
                                        { backgroundColor: color }
                                    ]}
                                />
                            )}
                        </View>
                    );
                },
                tabBarActiveTintColor: theme.colors.primary,
                tabBarInactiveTintColor: isDark ? 'rgba(255, 255, 255, 0.48)' : 'rgba(0, 0, 0, 0.45)',
                tabBarBackground: () => (
                    <LinearGradient
                        colors={isDark
                            ? ['rgba(10, 10, 16, 0.0)', 'rgba(10, 10, 16, 0.82)', 'rgba(10, 10, 16, 0.98)']
                            : ['rgba(255, 255, 255, 0.0)', 'rgba(255, 255, 255, 0.85)', 'rgba(255, 255, 255, 0.98)']}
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
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: '800',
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
    );
});

function AppContent() {
    const { isContextReady } = useDownloads();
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
        <RootStack.Navigator screenOptions={{ headerShown: false, presentation: 'card', animationDuration: 280 }}>
            <RootStack.Screen name="MainTabs" component={MainTabs} />
            <RootStack.Screen
                name="Player"
                component={PlayerScreen}
                options={{
                    gestureEnabled: false,
                    animation: 'none',
                }}
            />
            <RootStack.Screen name="DevTorrent" component={DevTorrentScreen} options={{ animation: 'slide_from_right' }} />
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

export default function AppNavigator() {
    return (
        <ErrorBoundary>
            <DownloadProvider>
                <ThemeProvider>
                    <NavigationContainer linking={linking}>
                        <AppContent />
                    </NavigationContainer>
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
        height: 32,
    },
    activeIconGlow: {
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.5,
        shadowRadius: 9,
    },
    activeIndicatorPill: {
        width: 16,
        height: 2.5,
        borderRadius: 2,
        marginTop: 3,
    },
});
