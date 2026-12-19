import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState, useCallback, memo } from 'react';
import {
    ActivityIndicator,
    Animated,
    DeviceEventEmitter,
    Dimensions,
    Easing,
    FlatList,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    KeyboardAvoidingView,
    Platform,
    useWindowDimensions,
    InteractionManager,
} from 'react-native';
import AnimatedSheetModal from '../components/AnimatedSheetModal';
import SegmentedControl from '../components/SegmentedControl';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchCatalog, fetchPopular, fetchTrending, fetchNewReleases, fetchNowPlaying, fetchComingSoon, searchMetas, getOptimizedImageUrl, getCachedListSync } from '../utils/cinemeta';
import { buildHeroImageCandidates, useImageRetry } from '../utils/useImageRetry';
import { useTheme } from '../context/ThemeContext';
import { useDownloadLikes } from '../context/DownloadContext';
import { lightTheme, darkTheme, timeAgo } from '../styles/theme';
import ContinueWatching, { CONTINUE_WATCHING_CHANGED_EVENT } from '../utils/continueWatching';
import { isMediaUnreleased, getReleaseStatusInfo } from '../utils/releaseStatus';
import { useFocusEffect } from '@react-navigation/native';
import AnimatedCard from '../components/AnimatedCard';
import AmbientGlow from '../components/AmbientGlow';
import EmptyState from '../components/EmptyState';
import { FlashList } from '@shopify/flash-list';
import { useProfiles, isKidsSafeItem } from '../utils/profiles';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const HERO_HEIGHT = 320;
const ITEMS_PER_PAGE = 50; // Stremio returns 50 items per page
const EMPTY_INITIAL_GRID = [];

const ALL_GENRES = [
    'All',
    'Action',
    'Adventure',
    'Animation',
    'Biography',
    'Comedy',
    'Crime',
    'Documentary',
    'Drama',
    'Family',
    'Fantasy',
    'History',
    'Horror',
    'Music',
    'Musical',
    'Mystery',
    'Romance',
    'Sci-Fi',
    'Sport',
    'Thriller',
    'War',
    'Western'
];

const MOVIE_GENRES = ALL_GENRES;
const SERIES_GENRES = ALL_GENRES;

// Horizontal search/result card poster — no external placeholder dependency,
// falls back to an icon tile if the image URL is missing or fails to load.
const HorizontalPoster = memo(({ item, theme }) => {
    const [failedUri, setFailedUri] = useState(null);
    const rawUri = item?.poster || item?.background || null;
    const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;
    const optimizedUri = secureUri ? getOptimizedImageUrl(secureUri, 'thumb') : null;
    const { retryCount, scheduleRetry } = useImageRetry(optimizedUri, 2);
    const imgError = Boolean(optimizedUri && failedUri === optimizedUri);
    const unreleased = isMediaUnreleased(item);

    const content = (!optimizedUri || imgError) ? (
        <View style={[styles.horizontalPoster, styles.horizontalPosterFallback, { backgroundColor: theme?.colors?.skeletonBase || '#111622' }]}>
            <Ionicons name="film-outline" size={24} color={theme?.colors?.textTertiary || '#64748B'} />
            <Text style={[styles.posterFallbackText, { color: theme?.colors?.textSecondary || '#94A3B8' }]} numberOfLines={2}>{item?.name}</Text>
        </View>
    ) : (
        <Image
            key={`${optimizedUri}:${retryCount}`}
            source={{ uri: optimizedUri }}
            recyclingKey={optimizedUri}
            style={[styles.horizontalPoster, { backgroundColor: theme?.colors?.skeletonBase || '#111622' }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={60}
            onError={() => {
                setFailedUri(optimizedUri);
                scheduleRetry(() => setFailedUri(null));
            }}
        />
    );

    if (unreleased) {
        return (
            <View style={{ position: 'relative' }}>
                {content}
                <View style={{ position: 'absolute', top: 5, left: 5, zIndex: 10, backgroundColor: '#F59E0B', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                    <Ionicons name="time" size={8} color="#000" />
                    <Text style={{ fontSize: 8, fontWeight: '800', color: '#000', letterSpacing: 0.3 }}>SOON</Text>
                </View>
            </View>
        );
    }
    return content;
});

const GridItem = memo(({ item, theme }) => {
    const [failedUri, setFailedUri] = useState(null);
    const rawUri = item?.poster || item?.background || null;
    const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;
    const optimizedUri = secureUri ? getOptimizedImageUrl(secureUri, 'poster') : null;
    const { retryCount, scheduleRetry } = useImageRetry(optimizedUri, 2);
    const imgError = Boolean(optimizedUri && failedUri === optimizedUri);

    return (
        <View
            style={[
                styles.card,
                {
                    shadowColor: theme.colors.cardShadow,
                    backgroundColor: theme.colors.cardBackground,
                    borderColor: theme.colors.cardBorder || theme.colors.glassBorder,
                }
            ]}
        >
            {/* Wrapper view owns the aspect-ratio */}
            <View style={[styles.poster, { backgroundColor: theme.colors.skeletonBase }]}>
                {optimizedUri && !imgError ? (
                    <Image
                        key={`${optimizedUri}:${retryCount}`}
                        source={{ uri: optimizedUri }}
                        recyclingKey={optimizedUri}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                        onError={() => {
                            setFailedUri(optimizedUri);
                            scheduleRetry(() => setFailedUri(null));
                        }}
                    />
                ) : (
                    <View style={[StyleSheet.absoluteFill, styles.posterFallback, { backgroundColor: theme.colors.cardBackground }]}>
                        <Ionicons name="film-outline" size={28} color={theme.colors.textTertiary} />
                        <Text style={[styles.posterFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>{item.name}</Text>
                    </View>
                )}
            </View>

            {/* IMDb Rating Badge */}
            {item.imdbRating ? (
                <View style={[styles.ratingBadge, { backgroundColor: theme.colors.glassBackgroundStrong || 'rgba(10, 13, 20, 0.82)', borderColor: theme.colors.goldBorder || theme.colors.glassBorder, borderWidth: 0.75 }]}>
                    <Ionicons name="star" size={9} color={theme.colors.gold} />
                    <Text style={[styles.ratingText, { color: theme.colors.gold }]}>{item.imdbRating}</Text>
                </View>
            ) : null}

            {/* Unreleased / Upcoming Badge */}
            {isMediaUnreleased(item) && (
                <View style={[styles.ratingBadge, { left: 8, right: undefined, backgroundColor: '#F59E0B', borderColor: 'rgba(255, 255, 255, 0.25)', borderWidth: 0.5, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2.5, flexDirection: 'row', alignItems: 'center', gap: 3 }]}>
                    <Ionicons name="time" size={9} color="#000" />
                    <Text style={{ fontSize: 8.5, fontWeight: '800', color: '#000', letterSpacing: 0.3 }}>COMING SOON</Text>
                </View>
            )}

            {/* Bottom Gradient Overlay */}
            <LinearGradient
                colors={theme.colors.posterScrimGradient || ['transparent', 'rgba(7,9,14,0.18)', 'rgba(7,9,14,0.72)', 'rgba(7,9,14,0.96)']}
                locations={[0, 0.35, 0.7, 1]}
                style={styles.posterOverlay}
            >
                <Text style={styles.posterTitle} numberOfLines={2}>{item.name}</Text>
                {item.year ? (
                    <View style={styles.posterYearContainer}>
                        <Text style={styles.posterYear}>{item.year}</Text>
                    </View>
                ) : null}
            </LinearGradient>
        </View>
    );
});

const DiscoverSkeleton = memo(({ theme, activeGenre, activeTab, isSearch = false }) => {
    const pulseAnim = useRef(new Animated.Value(0.35)).current;
    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, { toValue: 0.75, duration: 750, useNativeDriver: true }),
                Animated.timing(pulseAnim, { toValue: 0.35, duration: 750, useNativeDriver: true }),
            ])
        );
        loop.start();
        return () => loop.stop();
    }, [pulseAnim]);

    if (isSearch) {
        return (
            <View style={{ paddingHorizontal: 16, marginTop: 24 }}>
                {[0, 3].map((offset) => (
                    <View key={offset} style={{ flexDirection: 'row', gap: 14, marginBottom: offset === 0 ? 24 : 0 }}>
                        {[1, 2, 3].map((k) => (
                            <View key={offset + k} style={{ width: 130 }}>
                                <Animated.View style={[styles.horizontalPoster, { backgroundColor: theme.colors.skeletonBase, borderRadius: 12, opacity: pulseAnim }]} />
                                <Animated.View style={{ width: k === 2 ? 75 : 90, height: 12, borderRadius: 4, backgroundColor: theme.colors.skeletonBase, marginTop: 8, opacity: pulseAnim }} />
                            </View>
                        ))}
                    </View>
                ))}
            </View>
        );
    }

    const showHeroSkeleton = !activeGenre || activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular';
    const skeletonCards = [1, 2, 3, 4, 5, 6, 7, 8, 9];

    return (
        <ScrollView contentContainerStyle={styles.listContainer} showsVerticalScrollIndicator={false}>
            {showHeroSkeleton && (
                <View style={[styles.heroBanner, { borderColor: theme.colors.glassBorder }]}>
                    <Animated.View style={[
                        styles.heroImage,
                        styles.heroImageSkeleton,
                        {
                            opacity: pulseAnim,
                            backgroundColor: theme.colors.skeletonBase || 'rgba(255,255,255,0.06)',
                        }
                    ]} />
                    <LinearGradient
                        colors={theme.colors.heroGradient || ['transparent', 'rgba(7,9,14,0.6)', 'rgba(7,9,14,0.95)']}
                        style={styles.heroGradient}
                    />
                    <View style={styles.heroContent}>
                        <Animated.View style={{
                            width: 140,
                            height: 20,
                            borderRadius: 6,
                            backgroundColor: 'rgba(255,255,255,0.1)',
                            marginBottom: 8,
                            opacity: pulseAnim
                        }} />
                        <Animated.View style={{
                            width: '80%',
                            height: 14,
                            borderRadius: 4,
                            backgroundColor: 'rgba(255,255,255,0.06)',
                            opacity: pulseAnim
                        }} />
                    </View>
                </View>
            )}

            <View style={styles.catalogSectionHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                    <Ionicons
                        name={activeTab === 'movie' ? 'flame' : 'tv'}
                        size={19}
                        color={theme.colors.primary}
                    />
                    <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
                        {(!activeGenre || activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular')
                            ? (activeTab === 'movie' ? 'Popular Movies' : 'Popular Series')
                            : `${activeGenre} ${activeTab === 'movie' ? 'Movies' : 'Series'}`}
                    </Text>
                </View>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                {skeletonCards.map((n) => (
                    <View key={n} style={styles.gridCardWrapper}>
                        <View style={[
                            styles.card,
                            {
                                backgroundColor: theme.colors.cardBackground,
                                borderColor: theme.colors.borderLight || theme.colors.glassBorder,
                            }
                        ]}>
                            <Animated.View style={[
                                styles.poster,
                                {
                                    backgroundColor: theme.colors.skeletonBase || 'rgba(255,255,255,0.06)',
                                    opacity: pulseAnim
                                }
                            ]} />
                        </View>
                    </View>
                ))}
            </View>
        </ScrollView>
    );
});

export const formatCwDuration = (seconds) => {
    if (!seconds || seconds <= 0) return '';
    const totalSecs = Math.floor(seconds);
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    if (hrs > 0) {
        return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    }
    return `${Math.max(1, mins)}m`;
};

export const getCwSubtitle = (item) => {
    const isSeries = item?.mediaType === 'series' || (item?.mediaType !== 'movie' && Boolean(item?.season && item?.episode));
    const pos = Number(item.position) || 0;
    const dur = Number(item.duration) || 0;

    let timeText = '';
    if (dur > 0 && pos > 0) {
        const remaining = dur - pos;
        if (remaining > 60) {
            timeText = `${formatCwDuration(remaining)} left`;
        } else if (remaining > 0) {
            timeText = 'Almost done';
        } else {
            timeText = 'Finished';
        }
    } else if (pos > 0) {
        timeText = `${formatCwDuration(pos)} watched`;
    } else if (dur > 0) {
        timeText = formatCwDuration(dur);
    } else if (item.updatedAt) {
        timeText = timeAgo(item.updatedAt);
    }

    if (isSeries && item?.season !== undefined && item?.episode !== undefined && item?.season !== null && item?.episode !== null) {
        const epText = `S${item.season} • E${item.episode}`;
        return timeText ? `${epText} • ${timeText}` : epText;
    }

    if (timeText) {
        return timeText;
    }
    return item?.mediaType === 'series' ? 'TV Series' : 'Movie';
};

const CWCard = memo(({ item, progress, navigation, theme, onShowMenu }) => {
    const [failedUri, setFailedUri] = useState(null);
    const [isResuming, setIsResuming] = useState(false);
    
    const rawPoster = React.useMemo(() => {
        if (!item) return '';
        if (item.background) return item.background;
        if (item.poster) return item.poster;
        const match = String(item.id || '').match(/(tt\d+)/);
        return match ? `https://images.metahub.space/background/medium/${match[1]}/img` : '';
    }, [item?.background, item?.poster, item?.id]);

    const securePoster = React.useMemo(() => {
        if (!rawPoster) return '';
        const secure = /^http:\/\//i.test(rawPoster) ? rawPoster.replace(/^http:\/\//i, 'https://') : rawPoster;
        return getOptimizedImageUrl(secure, 'thumb');
    }, [rawPoster]);
    const { retryCount, scheduleRetry } = useImageRetry(securePoster, 2);
    const imgError = Boolean(securePoster && failedUri === securePoster);
    const hasPoster = !!securePoster && !imgError;
    const subtitleText = React.useMemo(() => getCwSubtitle(item), [item]);

    return (
        <View style={styles.cwCardContainer}>
            <AnimatedCard
                style={[
                    styles.cwCard,
                    {
                        backgroundColor: theme.colors.cardBackground,
                        borderColor: theme.colors.cardBorder || theme.colors.glassBorder,
                    }
                ]}
                onPress={() => {
                    if (isResuming) return;
                    setIsResuming(true);
                    const parts = String(item.id || '').split(':');
                    const isSeries = item.mediaType === 'series' || (item.season !== undefined && item.episode !== undefined) || parts.length > 1;
                    const rawId = item.seriesId || item.mediaId || parts[0];
                    const cleanId = rawId ? String(rawId).split(':')[0] : item.id;
                    const cleanSeason = item.season !== undefined && item.season !== null ? Number(item.season) : (parts.length > 1 ? Number(parts[1]) : undefined);
                    const cleanEpisode = item.episode !== undefined && item.episode !== null ? Number(item.episode) : (parts.length > 2 ? Number(parts[2]) : undefined);

                    const safeUrl = item.url ? item.url.replace(':8888', ':3045') : item.url;
                    if (safeUrl && safeUrl.includes('/api/stream')) {
                        fetch(safeUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
                    }

                    const resumeItem = {
                        ...item,
                        url: safeUrl,
                        title: item.title,
                        mediaTitle: item.mediaTitle || item.title,
                        poster: securePoster,
                        background: item.background || securePoster,
                        startTime: item.position,
                        id: cleanId,
                        season: cleanSeason,
                        episode: cleanEpisode,
                        seriesId: isSeries ? cleanId : undefined,
                        mediaType: isSeries ? 'series' : 'movie',
                        meta: item.meta || null,
                        quality: item.quality || undefined,
                        targetProvider: item.targetProvider || null,
                        targetProviderName: item.targetProviderName || null,
                        targetAddonId: item.targetAddonId || null,
                        targetAddonName: item.targetAddonName || null,
                        targetPostLink: item.targetPostLink || null,
                        targetPostTitle: item.targetPostTitle || null,
                        headers: item.headers || null,
                    };

                    ContinueWatching.resumeContinueWatchingItem(resumeItem, navigation, {
                        onLoadingChange: (loading) => setIsResuming(loading),
                        onError: () => {
                            setIsResuming(false);
                            navigation.navigate('Player', resumeItem);
                        },
                    });
                }}
            >
                {/* Poster container */}
                <View style={styles.cwPosterWrap}>
                    {hasPoster ? (
                        <Image
                            key={`${securePoster}:${retryCount}`}
                            source={{ uri: securePoster }}
                            recyclingKey={securePoster}
                            style={styles.cwPoster}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={200}
                            onError={() => {
                                setFailedUri(securePoster);
                                scheduleRetry(() => setFailedUri(null));
                            }}
                        />
                    ) : (
                        <View style={[styles.cwPoster, styles.cwPosterFallback, { backgroundColor: theme.colors.skeletonBase }]}>
                            <Ionicons name="play-circle-outline" size={32} color={theme.colors.textTertiary} />
                            <Text style={[styles.cwFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>{item.title || 'Video'}</Text>
                        </View>
                    )}

                    {/* Play Button Indicator */}
                    <View style={styles.cwPlayCenterIcon}>
                        <LinearGradient
                            colors={theme.colors.primaryGradient}
                            style={styles.cwPlayCircle}
                        >
                            {isResuming ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Ionicons name="play" size={14} color="#fff" style={{ marginLeft: 2 }} />
                            )}
                        </LinearGradient>
                    </View>

                    <LinearGradient
                        colors={theme.colors.posterScrimGradient || ['transparent', 'rgba(7,9,14,0.18)', 'rgba(7,9,14,0.72)', 'rgba(7,9,14,0.96)']}
                        locations={[0, 0.35, 0.7, 1]}
                        style={styles.cwGradient}
                    />

                    {/* Progress bar docked directly to bottom of poster image */}
                    <View style={styles.cwProgressTrack}>
                        {progress > 0 ? (
                            <LinearGradient
                                colors={theme.colors.primaryGradient}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={[styles.cwProgressFill, { width: `${Math.max(4, Math.min(100, Math.round(progress * 100)))}%` }]}
                            />
                        ) : null}
                    </View>
                </View>

                {/* Metadata container with uniform height for all cards */}
                <View style={[styles.cwMetaContainer, { backgroundColor: theme.colors.surfaceTinted || theme.colors.cardBackground }]}>
                    <Text style={[styles.cwTitle, { color: theme.colors.text }]} numberOfLines={1}>{item.title || 'Untitled'}</Text>
                    <Text style={[styles.cwSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                        {subtitleText}
                    </Text>
                </View>
            </AnimatedCard>

            <TouchableOpacity
                style={[
                    styles.cwMenuButton,
                    {
                        backgroundColor: theme.colors.glassBackgroundStrong || 'rgba(13, 16, 26, 0.78)',
                        borderColor: theme.colors.glassBorder,
                    }
                ]}
                activeOpacity={0.7}
                onPress={() => onShowMenu(item)}
            >
                <Ionicons name="ellipsis-vertical" size={14} color={theme.colors.text || '#fff'} />
            </TouchableOpacity>
        </View>
    );
});

const DiscoverScreen = ({ navigation }) => {
    const { theme: contextTheme, isDark } = useTheme();
    const { likedItems = [] } = useDownloadLikes() || {};
    const theme = contextTheme || (isDark ? darkTheme : lightTheme) || darkTheme;
    const [query, setQuery] = useState('');
    const [searchMovies, setSearchMovies] = useState([]);
    const [searchSeries, setSearchSeries] = useState([]);
    const [isSearchFocused, setIsSearchFocused] = useState(false);
    const searchInputRef = useRef(null);
    const searchSeqRef = useRef(0);
    const [searchHistory, setSearchHistory] = useState([]);

    useEffect(() => {
        AsyncStorage.getItem('@adm_search_history_v1')
            .then((res) => {
                if (res) {
                    const parsed = JSON.parse(res);
                    if (Array.isArray(parsed)) setSearchHistory(parsed);
                }
            })
            .catch(() => {});
    }, []);

    const handleClearSearchHistory = useCallback(async () => {
        setSearchHistory([]);
        try {
            await AsyncStorage.removeItem('@adm_search_history_v1');
        } catch (_) {}
    }, []);

    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const numColumns = useMemo(() => {
        if (windowWidth >= 900) return 5;
        if (windowWidth >= 600) return 4;
        if (windowWidth < 350) return 2;
        return 3;
    }, [windowWidth]);

    const [activeTab, setActiveTab] = useState('movie');
    const { activeProfile } = useProfiles();
    const [activeGenre, setActiveGenre] = useState('All');
    const [sortBy, setSortBy] = useState('Default'); // 'Default' | 'Rating' | 'Newest' | 'Oldest'
    const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
    const [selectedCwItem, setSelectedCwItem] = useState(null);

    // Seed feeds synchronously from pre-warmed in-memory cache so initial frame renders
    // full Hero artwork + carousels immediately without blank/skeleton wait.
    const [nowPlayingList, setNowPlayingList] = useState(() => (getCachedListSync('now_playing:movie') || []).slice(0, 15));
    const [trendingCarouselList, setTrendingCarouselList] = useState(() => (getCachedListSync('trending:movie:0') || []).slice(0, 15));
    const [comingSoonList, setComingSoonList] = useState(() => {
        const tomorrowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        return (getCachedListSync(`coming_soon:movie:${tomorrowIso}`) || []).slice(0, 15);
    });
    const [activeCategory, setActiveCategory] = useState('trending'); // 'trending' | 'new' | 'popular'

    // GPU-native transition drivers (zero Android LayoutAnimation jank on FlashList)
    const catalogTransitionAnim = useRef(new Animated.Value(1)).current;
    const isFirstCatalogMountRef = useRef(true);
    const heroRevealAnim = useRef(new Animated.Value(1)).current;
    const isFirstHeroMountRef = useRef(true);
    const heroLogoOpacity = useRef(new Animated.Value(0)).current;
    const searchHistoryAnim = useRef(new Animated.Value(0)).current;
    const activeCategoryRef = useRef('trending');

    const safeFetchTrending = typeof fetchTrending === 'function' ? fetchTrending : fetchPopular;
    const safeFetchNewReleases = typeof fetchNewReleases === 'function' ? fetchNewReleases : fetchPopular;
    const safeFetchNowPlaying = typeof fetchNowPlaying === 'function' ? fetchNowPlaying : fetchPopular;
    const safeFetchComingSoon = typeof fetchComingSoon === 'function' ? fetchComingSoon : (async () => []);

    // Pagination state
    const [catalogData, setCatalogData] = useState(() => getCachedListSync('trending:movie:0') || getCachedListSync('popular:movie:0') || []);
    const [, setSkip] = useState(0);
    const [isFetching, setIsFetching] = useState(() => !(getCachedListSync('trending:movie:0') || getCachedListSync('popular:movie:0'))?.length);
    const [, setHasMore] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [belowFoldReady, setBelowFoldReady] = useState(false);
    const belowFoldTimerRef = useRef(null);

    const [continueList, setContinueList] = useState([]);

    const refreshContinueWatching = useCallback(async () => {
        try {
            const list = await ContinueWatching.getContinueList();
            setContinueList(Array.isArray(list) ? list.slice(0, 8) : []);
        } catch (_) {
            setContinueList([]);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            void refreshContinueWatching();
        }, [refreshContinueWatching])
    );

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(CONTINUE_WATCHING_CHANGED_EVENT, () => {
            void refreshContinueWatching();
        });
        return () => sub.remove();
    }, [refreshContinueWatching]);

    // Refs keep the latest state accessible inside callbacks without stale closures or TDZ issues.
    const isFetchingRef = useRef(false);
    const hasMoreRef = useRef(true);
    const skipRef = useRef(0);
    const activeTabRef = useRef(activeTab);
    const activeGenreRef = useRef('All');
    const hasSearchedRef = useRef(false);
    const catalogDataRef = useRef(catalogData);
    catalogDataRef.current = catalogData;
    const nowPlayingListRef = useRef(nowPlayingList);
    nowPlayingListRef.current = nowPlayingList;
    const trendingCarouselListRef = useRef(trendingCarouselList);
    trendingCarouselListRef.current = trendingCarouselList;
    const comingSoonListRef = useRef(comingSoonList);
    comingSoonListRef.current = comingSoonList;

    // In-memory tab feeds cache (movies vs series) for instantaneous, buttery smooth tab switching
    // matching the Download screen's instant SegmentedControl feel without layout destruction.
    const tabCacheRef = useRef({
        movie: { catalog: [], nowPlaying: [], trending: [], comingSoon: [], skip: 0, hasMore: true },
        series: { catalog: [], nowPlaying: [], trending: [], comingSoon: [], skip: 0, hasMore: true },
    });
    
    // Dynamic genre list based on active tab
    const genresList = useMemo(() => {
        return activeTab === 'movie' ? MOVIE_GENRES : SERIES_GENRES;
    }, [activeTab]);

    const loadCarousels = useCallback(async (tab, forceRefresh = false) => {
        try {
            const [nowPlaying, trending, comingSoon] = await Promise.all([
                safeFetchNowPlaying(tab, forceRefresh),
                safeFetchTrending(tab, 0, forceRefresh),
                safeFetchComingSoon(tab, forceRefresh),
            ]);
            const validNowPlaying = Array.isArray(nowPlaying) ? nowPlaying.slice(0, 15) : [];
            const validTrending = Array.isArray(trending) ? trending.slice(0, 15) : [];
            const validComingSoon = Array.isArray(comingSoon) ? comingSoon.slice(0, 15) : [];
            if (activeTabRef.current === tab) {
                setNowPlayingList(validNowPlaying);
                setTrendingCarouselList(validTrending);
                setComingSoonList(validComingSoon);
            }
            if (tabCacheRef.current[tab]) {
                tabCacheRef.current[tab].nowPlaying = validNowPlaying;
                tabCacheRef.current[tab].trending = validTrending;
                tabCacheRef.current[tab].comingSoon = validComingSoon;
            }
        } catch (e) {
            console.warn('[DiscoverScreen] loadCarousels error:', e);
        }
    }, [safeFetchNowPlaying, safeFetchTrending, safeFetchComingSoon]);

    const loadCatalogPage = useCallback(async (currentSkip, isReset, tab, genre, category = activeCategoryRef.current, forceRefresh = false) => {
        if (isFetchingRef.current && !isReset) return;
        if (!isReset && !hasMoreRef.current) return;

        isFetchingRef.current = true;
        setIsFetching(true);
        try {
            let newItems = [];
            const isAllGenre = !genre || genre === 'All' || genre === 'Default' || genre === 'Popular';
            if (isAllGenre) {
                if (category === 'trending') {
                    newItems = await safeFetchTrending(tab, currentSkip, forceRefresh);
                } else if (category === 'new') {
                    newItems = await safeFetchNewReleases(tab, currentSkip, forceRefresh);
                } else {
                    newItems = await fetchPopular(tab, currentSkip, forceRefresh);
                }
            } else {
                newItems = await fetchCatalog(tab, 'top', genre, currentSkip, forceRefresh);
            }

            if (newItems && newItems.length > 0) {
                const nextSkip = currentSkip + ITEMS_PER_PAGE;
                setCatalogData(prev => {
                    let merged;
                    if (isReset) {
                        const seenReset = new Set();
                        merged = newItems.filter((item) => {
                            const key = item?.id || item?.imdb_id || item?.name;
                            if (!key) return true;
                            if (seenReset.has(key)) return false;
                            seenReset.add(key);
                            return true;
                        });
                    } else {
                        const seen = new Set(prev.map((item) => item?.id || item?.imdb_id || item?.name).filter(Boolean));
                        const uniqueNew = newItems.filter((item) => {
                            const key = item?.id || item?.imdb_id || item?.name;
                            if (!key) return true;
                            if (seen.has(key)) return false;
                            seen.add(key);
                            return true;
                        });
                        merged = [...prev, ...uniqueNew];
                    }
                    if (tabCacheRef.current[tab]) {
                        tabCacheRef.current[tab].catalog = merged;
                        tabCacheRef.current[tab].skip = nextSkip;
                        tabCacheRef.current[tab].hasMore = true;
                    }
                    return merged;
                });
                skipRef.current = nextSkip;
                setSkip(nextSkip);
            } else {
                hasMoreRef.current = false;
                setHasMore(false);
                if (tabCacheRef.current[tab]) {
                    tabCacheRef.current[tab].hasMore = false;
                }
            }
        } catch (error) {
            console.error('Error fetching catalog:', error);
        } finally {
            isFetchingRef.current = false;
            setIsFetching(false);
        }
    }, [safeFetchTrending, safeFetchNewReleases]);

    const handleTabSwitch = useCallback((tabKey) => {
        if (activeTabRef.current === tabKey) return;

        // Save current tab state in cache before switching (reads from refs for stable callback identity)
        const prevTab = activeTabRef.current;
        if (tabCacheRef.current[prevTab]) {
            tabCacheRef.current[prevTab].catalog = catalogDataRef.current;
            tabCacheRef.current[prevTab].nowPlaying = nowPlayingListRef.current;
            tabCacheRef.current[prevTab].trending = trendingCarouselListRef.current;
            tabCacheRef.current[prevTab].comingSoon = comingSoonListRef.current;
            tabCacheRef.current[prevTab].skip = skipRef.current;
            tabCacheRef.current[prevTab].hasMore = hasMoreRef.current;
        }

        activeTabRef.current = tabKey;
        activeGenreRef.current = 'All';
        setActiveTab(tabKey);
        setActiveGenre('All');

        const cached = tabCacheRef.current[tabKey];
        if (cached && cached.catalog && cached.catalog.length > 0) {
            // Instant zero-latency switch - keep UI 60fps buttery smooth without Android LayoutAnimation jank
            setCatalogData(cached.catalog);
            setNowPlayingList(cached.nowPlaying || []);
            setTrendingCarouselList(cached.trending || []);
            setComingSoonList(cached.comingSoon || []);
            skipRef.current = cached.skip || 0;
            setSkip(cached.skip || 0);
            hasMoreRef.current = cached.hasMore !== undefined ? cached.hasMore : true;
            setHasMore(cached.hasMore !== undefined ? cached.hasMore : true);
            if (!cached.comingSoon || cached.comingSoon.length === 0) {
                safeFetchComingSoon(tabKey, false)
                    .then((items) => {
                        const valid = Array.isArray(items) ? items.slice(0, 15) : [];
                        if (tabCacheRef.current[tabKey]) tabCacheRef.current[tabKey].comingSoon = valid;
                        if (activeTabRef.current === tabKey) setComingSoonList(valid);
                    })
                    .catch(() => {});
            }
        } else {
            setCatalogData([]);
            setComingSoonList([]);
            skipRef.current = 0;
            setSkip(0);
            hasMoreRef.current = true;
            setHasMore(true);
            isFetchingRef.current = false;
            skipNextTabLoadRef.current = `${tabKey}:All`;
            loadCarousels(tabKey, false);
            loadCatalogPage(0, true, tabKey, 'All', activeCategoryRef.current, false);
        }
    }, [loadCarousels, loadCatalogPage, safeFetchComingSoon]);

    // Prefetch alternative tab after initial interactions and ExtensionManager startup settle
    const prefetchAlternativeTab = useCallback(async (tabToPrefetch) => {
        if (!tabToPrefetch) return;
        const existing = tabCacheRef.current[tabToPrefetch];
        if (existing && existing.catalog && existing.catalog.length > 0) return;
        try {
            const [nowPlaying, trending, comingSoon] = await Promise.all([
                safeFetchNowPlaying(tabToPrefetch, false).catch(() => []),
                safeFetchTrending(tabToPrefetch, 0, false).catch(() => []),
                safeFetchComingSoon(tabToPrefetch, false).catch(() => []),
            ]);
            const validNowPlaying = Array.isArray(nowPlaying) ? nowPlaying.slice(0, 15) : [];
            const validTrending = Array.isArray(trending) ? trending : [];
            const validComingSoon = Array.isArray(comingSoon) ? comingSoon.slice(0, 15) : [];
            if (tabCacheRef.current[tabToPrefetch]) {
                tabCacheRef.current[tabToPrefetch].nowPlaying = validNowPlaying;
                tabCacheRef.current[tabToPrefetch].trending = validTrending.slice(0, 15);
                tabCacheRef.current[tabToPrefetch].comingSoon = validComingSoon;
                tabCacheRef.current[tabToPrefetch].catalog = validTrending;
                tabCacheRef.current[tabToPrefetch].skip = validTrending.length;
                tabCacheRef.current[tabToPrefetch].hasMore = validTrending.length >= ITEMS_PER_PAGE;
            }
        } catch (_) {}
    }, [safeFetchNowPlaying, safeFetchTrending, safeFetchComingSoon]);

    useEffect(() => {
        let timer = null;
        const interactionTask = InteractionManager.runAfterInteractions(() => {
            timer = setTimeout(() => {
                prefetchAlternativeTab('series');
            }, 4500);
        });
        return () => {
            interactionTask?.cancel?.();
            if (timer) clearTimeout(timer);
        };
    }, [prefetchAlternativeTab]);

    useEffect(() => {
        const subscription = DeviceEventEmitter.addListener('ResetDiscoverSearch', () => {
            setQuery('');
            activeTabRef.current = 'movie';
            activeGenreRef.current = 'All';
            setActiveTab('movie');
            setActiveGenre('All');
            setSortBy('Default');
        });
        return () => subscription.remove();
    }, []);

    const handleSearch = useCallback(async (rawQuery) => {
        const trimmed = (rawQuery ?? '').trim();
        if (!trimmed) {
            setSearchMovies([]);
            setSearchSeries([]);
            return;
        }

        const seq = ++searchSeqRef.current;
        setIsFetching(true);
        try {
            // Save search to history if >= 2 characters
            if (trimmed.length >= 2) {
                AsyncStorage.getItem('@adm_search_history_v1')
                    .then((res) => {
                        const prev = res ? JSON.parse(res) : [];
                        const updated = [trimmed, ...(Array.isArray(prev) ? prev.filter(q => q && q.toLowerCase() !== trimmed.toLowerCase()) : [])].slice(0, 8);
                        setSearchHistory(updated);
                        AsyncStorage.setItem('@adm_search_history_v1', JSON.stringify(updated)).catch(() => {});
                    })
                    .catch(() => {});
            }

            const [movieResults, seriesResults] = await Promise.all([
                searchMetas('movie', trimmed),
                searchMetas('series', trimmed),
            ]);

            // Request cancellation guard: ignore stale results if user typed a newer query
            if (seq !== searchSeqRef.current) return;

            const rankResults = (list) => {
                const lower = trimmed.toLowerCase();
                return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
                    const nameA = (a.name || a.title || '').toLowerCase().trim();
                    const nameB = (b.name || b.title || '').toLowerCase().trim();
                    const exactA = nameA === lower ? 1 : 0;
                    const exactB = nameB === lower ? 1 : 0;
                    if (exactA !== exactB) return exactB - exactA;

                    // Exact main title match before colon/dash (e.g. "Stree 2: Sarkate Ka Aatank" matches "stree 2")
                    const cleanA = nameA.split(/[:\-–—]/)[0].trim();
                    const cleanB = nameB.split(/[:\-–—]/)[0].trim();
                    const exactCleanA = cleanA === lower ? 1 : 0;
                    const exactCleanB = cleanB === lower ? 1 : 0;
                    if (exactCleanA !== exactCleanB) return exactCleanB - exactCleanA;

                    const startsA = nameA.startsWith(lower) ? 1 : 0;
                    const startsB = nameB.startsWith(lower) ? 1 : 0;
                    if (startsA !== startsB) return startsB - startsA;

                    // Items with valid poster image first
                    const hasPosterA = a.poster ? 1 : 0;
                    const hasPosterB = b.poster ? 1 : 0;
                    if (hasPosterA !== hasPosterB) return hasPosterB - hasPosterA;

                    // Newer release year first
                    const yearA = parseInt(a.year || a.releaseInfo || '0', 10) || 0;
                    const yearB = parseInt(b.year || b.releaseInfo || '0', 10) || 0;
                    if (yearA !== yearB) return yearB - yearA;

                    // TMDB popularity score
                    const popA = a.popularity || 0;
                    const popB = b.popularity || 0;
                    return popB - popA;
                });
            };

            setSearchMovies(rankResults(movieResults));
            setSearchSeries(rankResults(seriesResults));
        } catch (e) {
            console.warn('[DiscoverScreen] handleSearch error:', e);
        } finally {
            if (seq === searchSeqRef.current) {
                setIsFetching(false);
            }
        }
    }, []);

    useEffect(() => {
        const trimmed = query.trim();
        if (!trimmed) {
            if (!hasSearchedRef.current) return undefined;
            searchSeqRef.current += 1;
            setIsFetching(false);
            setSearchMovies([]);
            setSearchSeries([]);
            return undefined;
        }
        hasSearchedRef.current = true;
        const delayDebounce = setTimeout(() => {
            handleSearch(query);
        }, 600);
        return () => clearTimeout(delayDebounce);
    }, [query, handleSearch]);

    const handleCategoryChange = useCallback((category) => {
        if (activeCategoryRef.current === category) return;
        setActiveCategory(category);
        activeCategoryRef.current = category;
        setCatalogData([]);
        skipRef.current = 0;
        setSkip(0);
        hasMoreRef.current = true;
        setHasMore(true);
        isFetchingRef.current = false;
        loadCatalogPage(0, true, activeTabRef.current, activeGenreRef.current, category, false);
    }, [loadCatalogPage]);

    // Reset and load fresh data when tab or genre changes.
    // On initial mount, wait for splash/navigation interactions to settle so
    // carousel/catalog fetches and 50-card grid mounts don't stutter the handoff.
    const isInitialCatalogLoadRef = useRef(true);
    const skipNextTabLoadRef = useRef(null);
    useEffect(() => {
        activeTabRef.current = activeTab;
        activeGenreRef.current = activeGenre;
        if (!query.trim()) {
            const tabGenreKey = `${activeTab}:${activeGenre}`;
            if (skipNextTabLoadRef.current === tabGenreKey) {
                skipNextTabLoadRef.current = null;
                return undefined;
            }
            skipNextTabLoadRef.current = null;
            const cached = tabCacheRef.current[activeTab];
            if (activeGenre === 'All' && cached && cached.catalog && cached.catalog.length > 0) {
                // Cached tab data exists: skip network reset to prevent flicker
                return undefined;
            }
            const hadSeededInitialData = isInitialCatalogLoadRef.current && catalogData.length > 0;
            if (isInitialCatalogLoadRef.current) {
                isInitialCatalogLoadRef.current = false;
            }
            if (!hadSeededInitialData) {
                setCatalogData([]);
            }
            skipRef.current = 0;
            setSkip(0);
            hasMoreRef.current = true;
            setHasMore(true);
            isFetchingRef.current = false;
            if (hadSeededInitialData && nowPlayingList.length > 0 && trendingCarouselList.length > 0) {
                // Seeded catalog/carousels already painted from warm cache: defer network
                // revalidation past splash reveal so OkHttp CookieManager/Chromium init
                // never stalls the Hero Zoom Reveal on Android's UI thread.
                const revalidateTimer = setTimeout(() => {
                    loadCarousels(activeTab, false);
                    loadCatalogPage(0, true, activeTab, activeGenre, activeCategoryRef.current, false);
                }, 1300);
                return () => clearTimeout(revalidateTimer);
            }
            // Empty cache (first install or category reset): fetch immediately
            loadCarousels(activeTab, false);
            loadCatalogPage(0, true, activeTab, activeGenre, activeCategoryRef.current, false);
        }
        return undefined;
    }, [activeTab, activeGenre, loadCarousels, loadCatalogPage]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleLoadMore = useCallback(() => {
        if (!isFetchingRef.current && hasMoreRef.current && !query.trim()) {
            loadCatalogPage(skipRef.current, false, activeTabRef.current, activeGenreRef.current, activeCategoryRef.current, false);
        }
    }, [loadCatalogPage, query]);

    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        skipRef.current = 0;
        hasMoreRef.current = true;
        isFetchingRef.current = false;
        try {
            await Promise.all([
                refreshContinueWatching(),
                loadCarousels(activeTabRef.current, true),
                loadCatalogPage(0, true, activeTabRef.current, activeGenreRef.current, activeCategoryRef.current, true),
            ]);
        } catch (e) {
            console.error('Refresh error:', e);
        } finally {
            setRefreshing(false);
        }
    }, [loadCatalogPage, loadCarousels, refreshContinueWatching]);

    const featuredItem = useMemo(() => {
        return catalogData[0] || trendingCarouselList[0] || nowPlayingList[0] || null;
    }, [catalogData, trendingCarouselList, nowPlayingList]);

    const heroCandidates = useMemo(() => {
        if (!featuredItem) return [];
        return buildHeroImageCandidates(featuredItem);
    }, [featuredItem]);
    const [heroCandidateIdx, setHeroCandidateIdx] = useState(0);
    const heroUri = heroCandidates[heroCandidateIdx] || null;
    const { retryCount: heroRetryCount, scheduleRetry: scheduleHeroRetry } = useImageRetry(heroUri, 2);

    const [heroImgError, setHeroImgError] = useState(false);
    const [heroLogoError, setHeroLogoError] = useState(false);
    const [heroLogoLoaded, setHeroLogoLoaded] = useState(false);

    // Reset error flags whenever the featured item changes and notify splash handoff on first painted frame
    const currentFeaturedId = featuredItem ? (featuredItem.id || featuredItem.name || 'featured') : null;
    const prevFeaturedIdRef = useRef(currentFeaturedId);
    const hasSignaledReadyRef = useRef(false);
    const signalDiscoverReady = useCallback(() => {
        if (hasSignaledReadyRef.current) return;
        hasSignaledReadyRef.current = true;
        requestAnimationFrame(() => {
            DeviceEventEmitter.emit('DiscoverContentReady');
            if (!belowFoldTimerRef.current) {
                belowFoldTimerRef.current = setTimeout(() => {
                    belowFoldTimerRef.current = null;
                    setBelowFoldReady(true);
                }, 500);
            }
        });
    }, []);
    useEffect(() => {
        const fallbackReady = setTimeout(signalDiscoverReady, 140);
        return () => {
            clearTimeout(fallbackReady);
            if (belowFoldTimerRef.current) {
                clearTimeout(belowFoldTimerRef.current);
                belowFoldTimerRef.current = null;
            }
        };
    }, [signalDiscoverReady]);
    useEffect(() => {
        if (prevFeaturedIdRef.current !== currentFeaturedId) {
            prevFeaturedIdRef.current = currentFeaturedId;
            setHeroCandidateIdx(0);
            setHeroImgError(false);
            setHeroLogoError(false);
            setHeroLogoLoaded(false);
            heroLogoOpacity.setValue(0);
        }
    }, [currentFeaturedId, heroLogoOpacity]);

    useEffect(() => {
        if (heroLogoLoaded) {
            Animated.timing(heroLogoOpacity, {
                toValue: 1,
                duration: 200,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }).start();
        }
    }, [heroLogoLoaded, heroLogoOpacity]);

    useEffect(() => {
        if (isFirstHeroMountRef.current) {
            isFirstHeroMountRef.current = false;
            return;
        }
        heroRevealAnim.setValue(0);
        Animated.timing(heroRevealAnim, {
            toValue: 1,
            duration: 220,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [currentFeaturedId, activeTab, heroRevealAnim]);

    useEffect(() => {
        const showHist = isSearchFocused && !query.trim() && searchHistory.length > 0;
        if (!showHist) {
            searchHistoryAnim.setValue(0);
            return;
        }
        searchHistoryAnim.setValue(0);
        Animated.timing(searchHistoryAnim, {
            toValue: 1,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [isSearchFocused, query, searchHistory.length, searchHistoryAnim]);

    const isSearching = query.trim().length > 0;
    useEffect(() => {
        if (isFirstCatalogMountRef.current) {
            isFirstCatalogMountRef.current = false;
            return;
        }
        catalogTransitionAnim.setValue(0);
        Animated.timing(catalogTransitionAnim, {
            toValue: 1,
            duration: 200,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [activeTab, activeGenre, activeCategory, isSearching, catalogTransitionAnim]);

    const handleItemPress = useCallback((item, type) => {
        if (!item) return;
        navigation.navigate('MovieDetails', { item, type: item.type || type || 'movie' });
    }, [navigation]);

    const renderHeroBanner = () => {
        const isAllOrFeaturedGenre = !activeGenre || activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular';
        if (!isAllOrFeaturedGenre) return null;

        if (!featuredItem) {
            return (
                <View style={[styles.heroBanner, { borderColor: theme.colors.glassBorder }]} onLayout={signalDiscoverReady}>
                    <View style={[styles.heroImage, styles.heroImageSkeleton, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]}>
                        <Ionicons name="film-outline" size={48} color={theme.colors.textTertiary} />
                    </View>
                </View>
            );
        }

        const featuredReleaseInfo = featuredItem ? getReleaseStatusInfo(featuredItem) : null;
        const isHeroUnreleased = Boolean(featuredReleaseInfo?.isUnreleased);

        return (
            <Animated.View
                style={[
                    styles.heroBanner,
                    {
                        borderColor: theme.colors.glassBorder,
                        opacity: heroRevealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }),
                        transform: [{ scale: heroRevealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) }],
                    },
                ]}
                onLayout={signalDiscoverReady}
            >
                {/* Tap target for whole banner image & backdrop */}
                <TouchableOpacity
                    style={StyleSheet.absoluteFill}
                    activeOpacity={0.92}
                    onPress={() => handleItemPress(featuredItem, activeTab)}
                />
                {/* Dark skeleton shown while hero image is downloading */}
                <View style={[styles.heroImage, styles.heroImageSkeleton, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]} pointerEvents="none">
                    <Ionicons name="film-outline" size={48} color={theme.colors.textTertiary} />
                </View>
                {heroUri && !heroImgError && (
                    <Image
                        key={`${heroUri}:${heroRetryCount}`}
                        source={{ uri: heroUri }}
                        style={[styles.heroImage, { position: 'absolute' }]}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        priority="high"
                        transition={0}
                        onError={() => {
                            if (heroCandidateIdx + 1 < heroCandidates.length) {
                                setHeroCandidateIdx(heroCandidateIdx + 1);
                            } else {
                                setHeroImgError(true);
                                scheduleHeroRetry(() => {
                                    setHeroCandidateIdx(0);
                                    setHeroImgError(false);
                                });
                            }
                        }}
                    />
                )}
                {/* Top Soft Vignette Gradient */}
                <LinearGradient
                    colors={['rgba(7,9,14,0.45)', 'transparent']}
                    style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 64 }}
                    pointerEvents="none"
                />
                {/* Top Badge: Positioned at top-left of Hero Banner */}
                <View style={styles.heroTopTagContainer} pointerEvents="none">
                    {isHeroUnreleased ? (
                        <View style={[
                            styles.featuredBadge,
                            {
                                backgroundColor: '#F59E0B',
                                borderColor: 'rgba(255, 255, 255, 0.35)',
                            }
                        ]}>
                            <Ionicons name="time" size={11} color="#000" />
                            <Text style={[styles.featuredBadgeText, { color: '#000', fontWeight: '800' }]}>
                                {featuredReleaseInfo?.label ? featuredReleaseInfo.label.toUpperCase() : 'COMING SOON'}
                            </Text>
                        </View>
                    ) : (
                        <View style={[
                            styles.featuredBadge,
                            {
                                backgroundColor: theme.colors.glassBackgroundStrong || 'rgba(10, 13, 22, 0.78)',
                                borderColor: theme.colors.badgeBorder || theme.colors.glassBorderGlow,
                            }
                        ]}>
                            <Ionicons name="sparkles" size={11} color={theme.colors.primary} />
                            <Text style={[styles.featuredBadgeText, { color: theme.colors.primary }]}>
                                {activeTab === 'movie' ? 'FEATURED MOVIE' : 'FEATURED SERIES'}
                            </Text>
                        </View>
                    )}
                </View>

                {/* Bottom Rich Deep Gradient Blend */}
                <LinearGradient
                    colors={theme.colors.posterScrimGradient || ['transparent', 'rgba(7,9,14,0.18)', 'rgba(7,9,14,0.72)', 'rgba(7,9,14,0.96)']}
                    locations={[0, 0.35, 0.72, 1]}
                    style={styles.heroGradient}
                    pointerEvents="none"
                />
                
                <View style={styles.heroContent} pointerEvents="box-none">

                    {/* Title or Logo */}
                    {(() => {
                        const imdbId = featuredItem?.id || featuredItem?.imdb_id;
                        const cleanImdbId = imdbId ? String(imdbId).split(':')[0] : null;
                        const logoUrl = featuredItem.logo || (cleanImdbId && /^tt\d+/.test(cleanImdbId) ? `https://images.metahub.space/logo/medium/${cleanImdbId}/img` : null);
                        const secureLogo = logoUrl && typeof logoUrl === 'string' && /^http:\/\//i.test(logoUrl) ? logoUrl.replace(/^http:\/\//i, 'https://') : logoUrl;
                        
                        if (secureLogo && !heroLogoError) {
                            return (
                                <View style={styles.heroTitleSlot}>
                                    {!heroLogoLoaded && (
                                        <Text style={[styles.heroTitle, { color: theme.colors.text }]} numberOfLines={2}>
                                            {featuredItem.name}
                                        </Text>
                                    )}
                                    <Animated.View
                                        style={
                                            !heroLogoLoaded
                                                ? { position: 'absolute', opacity: 0 }
                                                : { opacity: heroLogoOpacity }
                                        }
                                    >
                                        <Image
                                            source={{ uri: secureLogo }}
                                            style={styles.heroTitleLogo}
                                            contentFit="contain"
                                            cachePolicy="memory-disk"
                                            priority="high"
                                            transition={0}
                                            onLoad={() => setHeroLogoLoaded(true)}
                                            onError={() => setHeroLogoError(true)}
                                        />
                                    </Animated.View>
                                </View>
                            );
                        }
                        return <Text style={[styles.heroTitle, { color: theme.colors.text }]} numberOfLines={2}>{featuredItem.name}</Text>;
                    })()}

                    {/* Metadata Pills */}
                    <View style={styles.heroMeta}>
                        {featuredItem.year ? (
                            <View style={[styles.heroPill, { backgroundColor: 'rgba(255, 255, 255, 0.16)', borderColor: 'rgba(255, 255, 255, 0.24)', borderWidth: 1 }]}>
                                <Text style={styles.heroPillText}>{featuredItem.year}</Text>
                            </View>
                        ) : null}
                        {featuredItem.imdbRating ? (
                            <View style={[styles.heroPill, styles.ratingPill, { backgroundColor: 'rgba(251, 191, 36, 0.16)', borderColor: 'rgba(251, 191, 36, 0.48)', borderWidth: 1 }]}>
                                <Ionicons name="star" size={10} color={theme.colors.gold} />
                                <Text style={[styles.heroPillText, { color: theme.colors.gold }]}>
                                    {featuredItem.imdbRating}
                                </Text>
                            </View>
                        ) : null}
                        {(() => {
                            // Show verified quality if available, or primary genre / media type (never hardcode fake 4K)
                            const rawQ = featuredItem.quality || (featuredItem.stream && featuredItem.stream.quality);
                            let qLabel = null;
                            if (rawQ) {
                                if (/\b(4k|2160p|uhd)\b/i.test(rawQ)) qLabel = '4K UHD';
                                else if (/\b(1080p|fhd)\b/i.test(rawQ)) qLabel = '1080p FHD';
                                else if (/\b(720p|hd)\b/i.test(rawQ)) qLabel = '720p HD';
                                else qLabel = String(rawQ).toUpperCase();
                            }
                            const badgeText = qLabel || (Array.isArray(featuredItem.genres) && featuredItem.genres[0]) || (Array.isArray(featuredItem.genre) && featuredItem.genre[0]) || (featuredItem.type === 'series' ? 'TV Series' : 'Movie');
                            if (!badgeText) return null;
                            return (
                                <View style={[styles.heroPill, { backgroundColor: 'rgba(255, 255, 255, 0.14)', borderColor: 'rgba(255, 255, 255, 0.22)', borderWidth: 1 }]}>
                                    <Text style={[styles.heroPillText, { color: '#F8FAFC', letterSpacing: 0.5 }]}>{badgeText}</Text>
                                </View>
                            );
                        })()}
                    </View>

                    {/* Action Buttons */}
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                        <AnimatedCard
                            activeOpacity={0.88}
                            onPress={() => handleItemPress(featuredItem, activeTab)}
                            style={[styles.heroPrimaryBtnContainer, !isHeroUnreleased && theme.shadows?.accentGlow]}
                        >
                            <LinearGradient
                                colors={isHeroUnreleased ? ['#F59E0B', '#D97706'] : theme.colors.primaryGradient}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={styles.heroPrimaryBtnGradient}
                            >
                                <Ionicons name={isHeroUnreleased ? "time-outline" : "play"} size={15} color={isHeroUnreleased ? '#000' : (theme.colors.onPrimary || '#fff')} />
                                <Text style={[styles.heroPrimaryBtnText, { color: isHeroUnreleased ? '#000' : (theme.colors.onPrimary || '#FFFFFF') }]}>
                                    {isHeroUnreleased ? 'Coming Soon' : 'Stream Now'}
                                </Text>
                            </LinearGradient>
                        </AnimatedCard>

                        <AnimatedCard
                            style={[
                                styles.heroSecondaryBtn,
                                {
                                    backgroundColor: theme.colors.glassBackground,
                                    borderColor: theme.colors.glassBorder,
                                }
                            ]}
                            activeOpacity={0.85}
                            onPress={() => handleItemPress(featuredItem, activeTab)}
                        >
                            <Ionicons name="information-circle-outline" size={17} color={theme.dark ? '#FFFFFF' : theme.colors.text} />
                            <Text style={[styles.heroSecondaryBtnText, { color: theme.dark ? '#FFFFFF' : theme.colors.text }]}>Details</Text>
                        </AnimatedCard>
                    </View>
                </View>
            </Animated.View>
        );
    };

    const sortedCatalogData = useMemo(() => {
        if (!catalogData || catalogData.length === 0) return [];
        const base = activeProfile?.isKids
            ? catalogData.filter((item) => isKidsSafeItem(item, activeProfile))
            : catalogData;
        if (sortBy === 'Default') return base;

        return [...base].sort((a, b) => {
            if (sortBy === 'Rating') {
                const rA = parseFloat(a.imdbRating || a.rating || 0) || 0;
                const rB = parseFloat(b.imdbRating || b.rating || 0) || 0;
                return rB - rA;
            }
            const yrA = parseInt(String(a.year || '').split('-')[0], 10) || 0;
            const yrB = parseInt(String(b.year || '').split('-')[0], 10) || 0;
            if (sortBy === 'Newest') {
                return yrB - yrA;
            } else {
                return yrA - yrB;
            }
        });
    }, [catalogData, sortBy, activeProfile]);

    const renderGridItem = useCallback(({ item }) => (
        <AnimatedCard
            style={styles.gridCardWrapper}
            onPress={() => handleItemPress(item, activeTab)}
        >
            <GridItem item={item} theme={theme} />
        </AnimatedCard>
    ), [theme, activeTab, handleItemPress]);

    const renderSeriesHorizontalItem = useCallback(({ item }) => (
        <AnimatedCard
            style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
            onPress={() => handleItemPress(item, 'series')}
        >
            <View style={styles.horizontalPosterWrap}>
                <HorizontalPoster item={item} theme={theme} />
                {item.imdbRating ? (
                    <View style={[styles.ratingBadge, styles.ratingBadgeSmall]}>
                        <Ionicons name="star" size={8} color={theme.colors.gold} />
                        <Text style={[styles.ratingText, { color: theme.colors.gold, fontSize: 9.5 }]}>{item.imdbRating}</Text>
                    </View>
                ) : null}
            </View>
            <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={2}>
                {item.name}
            </Text>
        </AnimatedCard>
    ), [theme, handleItemPress]);

    const renderMovieHorizontalItem = useCallback(({ item }) => (
        <AnimatedCard
            style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
            onPress={() => handleItemPress(item, 'movie')}
        >
            <View style={styles.horizontalPosterWrap}>
                <HorizontalPoster item={item} theme={theme} />
                {item.imdbRating ? (
                    <View style={[styles.ratingBadge, styles.ratingBadgeSmall]}>
                        <Ionicons name="star" size={8} color={theme.colors.gold} />
                        <Text style={[styles.ratingText, { color: theme.colors.gold, fontSize: 9.5 }]}>{item.imdbRating}</Text>
                    </View>
                ) : null}
            </View>
            <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={2}>
                {item.name}
            </Text>
        </AnimatedCard>
    ), [theme, handleItemPress]);

    const renderCarouselItem = useCallback(({ item }) => {
        const relInfo = item?.isComingSoon ? getReleaseStatusInfo(item) : null;
        const subtitleText = relInfo?.formattedDate || item.year || item.releaseInfo;
        return (
            <AnimatedCard
                style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
                onPress={() => handleItemPress(item, item.type || activeTab)}
            >
                <View style={styles.horizontalPosterWrap}>
                    <HorizontalPoster item={item} theme={theme} />
                    {item.imdbRating ? (
                        <View style={[styles.ratingBadge, styles.ratingBadgeSmall]}>
                            <Ionicons name="star" size={8} color={theme.colors.gold} />
                            <Text style={[styles.ratingText, { color: theme.colors.gold, fontSize: 9.5 }]}>{item.imdbRating}</Text>
                        </View>
                    ) : null}
                </View>
                <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={1}>
                    {item.name || item.title}
                </Text>
                {subtitleText ? (
                    <Text style={{ fontSize: 11, color: item?.isComingSoon ? theme.colors.gold : theme.colors.textTertiary, marginTop: 2 }} numberOfLines={1}>
                        {subtitleText}
                    </Text>
                ) : null}
            </AnimatedCard>
        );
    }, [theme, activeTab, handleItemPress]);

    const handleShowCwMenu = useCallback((selected) => {
        setSelectedCwItem(selected);
    }, []);

    const renderCwItem = useCallback(({ item }) => {
        const progress = item.duration > 0 ? Math.min(1, item.position / item.duration) : 0;
        return (
            <CWCard
                item={item}
                progress={progress}
                navigation={navigation}
                theme={theme}
                onShowMenu={handleShowCwMenu}
            />
        );
    }, [navigation, theme, handleShowCwMenu]);

    const hasSearchResults = searchMovies.length > 0 || searchSeries.length > 0;

    const renderFooter = useCallback(() => {
        if (!isFetching) return <View style={{ height: 40 }} />;
        return (
            <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
            </View>
        );
    }, [isFetching, theme.colors.primary]);

    const gridKeyExtractor = useCallback(
        (item, index) => item.id || item.imdb_id || `${item.name || 'item'}-${index}`,
        []
    );

    const listEmptyComponent = useMemo(() => {
        if (!belowFoldReady || isFetching) return null;
        return (
            <EmptyState
                icon="film-outline"
                title="No Titles Found"
                subtitle="Check your internet connection or try switching categories or refreshing."
                action={{
                    label: "Reload Catalog",
                    onPress: handleRefresh,
                }}
                colors={theme.colors}
            />
        );
    }, [belowFoldReady, isFetching, handleRefresh, theme.colors]);

    const renderMyListItem = useCallback(({ item }) => (
        <AnimatedCard
            style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
            onPress={() => handleItemPress(item, item.type || 'movie')}
        >
            <View style={[styles.horizontalPosterWrap, { borderColor: theme.colors.cardBorder || theme.colors.glassBorder }]}>
                <HorizontalPoster item={item} theme={theme} />
                {item.imdbRating ? (
                    <View style={[styles.ratingBadge, styles.ratingBadgeSmall, { backgroundColor: theme.colors.glassBackgroundStrong, borderColor: theme.colors.goldBorder || theme.colors.glassBorder }]}>
                        <Ionicons name="star" size={8} color={theme.colors.gold} />
                        <Text style={[styles.ratingText, { color: theme.colors.gold, fontSize: 9.5 }]}>{item.imdbRating}</Text>
                    </View>
                ) : null}
            </View>
            <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={1}>
                {item.name || item.title}
            </Text>
            {item.year || item.type ? (
                <Text style={{ fontSize: 11, color: theme.colors.textTertiary, marginTop: 2 }}>
                    {item.year ? `${item.year} • ` : ''}{item.type === 'series' ? 'Series' : 'Movie'}
                </Text>
            ) : null}
        </AnimatedCard>
    ), [theme, handleItemPress]);

    const visibleNowPlaying = useMemo(
        () => (belowFoldReady ? nowPlayingList : nowPlayingList.slice(0, 5)),
        [belowFoldReady, nowPlayingList]
    );
    const visibleTrendingCarousel = useMemo(
        () => (belowFoldReady ? trendingCarouselList : trendingCarouselList.slice(0, 4)),
        [belowFoldReady, trendingCarouselList]
    );

    const listHeaderComponent = useMemo(() => {
        return (
            <>
                {renderHeroBanner()}

                {/* Continue Watching Section */}
                {continueList && continueList.length > 0 && (
                    <View style={styles.cwSectionWrap}>
                        <View style={styles.cwHeaderRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Ionicons name="play-circle" size={19} color={theme.colors.primary} />
                                <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>Continue Watching</Text>
                            </View>
                            <TouchableOpacity
                                style={styles.seeAllBtn}
                                onPress={() => navigation.navigate('SeeAll', { title: 'Continue Watching' })}
                            >
                                <Text style={[styles.seeAllText, { color: theme.colors.primary }]}>See All</Text>
                                <Ionicons name="chevron-forward" size={13} color={theme.colors.primary} />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={continueList}
                            horizontal
                            keyExtractor={(i) => i.id}
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ paddingRight: 8 }}
                            keyboardShouldPersistTaps="handled"
                            initialNumToRender={4}
                            maxToRenderPerBatch={3}
                            windowSize={2}
                            removeClippedSubviews={false}
                            renderItem={renderCwItem}
                        />
                    </View>
                )}

                {/* My List / Saved Bookmarks Section (Phase 1) */}
                {belowFoldReady && likedItems && likedItems.length > 0 && (
                    <View style={styles.cwSectionWrap}>
                        <View style={styles.cwHeaderRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Ionicons name="bookmark" size={18} color="#EC4899" />
                                <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>My List</Text>
                                <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 10, backgroundColor: 'rgba(236, 72, 153, 0.15)' }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#EC4899' }}>{likedItems.length}</Text>
                                </View>
                            </View>
                            <TouchableOpacity
                                onPress={() => navigation.navigate('Library')}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                            >
                                <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.primary }}>See All</Text>
                                <Ionicons name="chevron-forward" size={14} color={theme.colors.primary} />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={likedItems}
                            horizontal
                            keyExtractor={(i) => i.id || i.name}
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.horizontalList}
                            keyboardShouldPersistTaps="handled"
                            initialNumToRender={4}
                            maxToRenderPerBatch={4}
                            windowSize={4}
                            removeClippedSubviews={false}
                            renderItem={renderMyListItem}
                        />
                    </View>
                )}

                {/* Now In Theaters / Just Released Section */}
                {nowPlayingList && nowPlayingList.length > 0 && (
                    <View style={styles.cwSectionWrap}>
                        <View style={styles.cwHeaderRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Ionicons name="film-outline" size={18} color={theme.colors.primary} />
                                <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>
                                    {activeTab === 'movie' ? 'Now in Cinemas' : 'Airing Today'}
                                </Text>
                            </View>
                            <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(239, 68, 68, 0.15)' }}>
                                <Text style={{ fontSize: 10, fontWeight: '700', color: '#EF4444' }}>JUST OUT</Text>
                            </View>
                        </View>
                        <FlatList
                            data={visibleNowPlaying}
                            horizontal
                            keyExtractor={(i) => i.id || i.tmdbId}
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.horizontalList}
                            keyboardShouldPersistTaps="handled"
                            initialNumToRender={4}
                            maxToRenderPerBatch={3}
                            windowSize={2}
                            removeClippedSubviews={false}
                            renderItem={renderCarouselItem}
                        />
                    </View>
                )}

                {/* Trending This Week Carousel */}
                {trendingCarouselList && trendingCarouselList.length > 0 && (
                    <View style={styles.cwSectionWrap}>
                        <View style={styles.cwHeaderRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Ionicons name="trending-up" size={18} color={theme.colors.primary} />
                                <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>
                                    {activeTab === 'movie' ? 'Trending Movies' : 'Trending Series'}
                                </Text>
                            </View>
                            <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(245, 158, 11, 0.15)' }}>
                                <Text style={{ fontSize: 10, fontWeight: '700', color: theme.colors.gold }}>HOT</Text>
                            </View>
                        </View>
                        <FlatList
                            data={visibleTrendingCarousel}
                            horizontal
                            keyExtractor={(i) => i.id || i.name}
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.horizontalList}
                            keyboardShouldPersistTaps="handled"
                            initialNumToRender={4}
                            maxToRenderPerBatch={3}
                            windowSize={2}
                            removeClippedSubviews={false}
                            renderItem={renderCarouselItem}
                        />
                    </View>
                )}

                {/* Coming Soon Movies / Series Carousel */}
                {belowFoldReady && (() => {
                    const visibleComingSoon = activeProfile?.isKids
                        ? (comingSoonList || []).filter(isKidsSafeItem)
                        : (comingSoonList || []);
                    if (!visibleComingSoon.length) return null;
                    return (
                        <View style={styles.cwSectionWrap}>
                            <View style={styles.cwHeaderRow}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Ionicons name="time-outline" size={18} color={theme.colors.gold} />
                                    <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>
                                        Coming Soon
                                    </Text>
                                </View>
                                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(245, 158, 11, 0.15)' }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: theme.colors.gold }}>
                                        {activeTab === 'movie' ? 'MOVIES' : 'SERIES'}
                                    </Text>
                                </View>
                            </View>
                            <FlatList
                                data={visibleComingSoon}
                                horizontal
                                keyExtractor={(i) => `coming-${i.id || i.tmdbId || i.name}`}
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.horizontalList}
                                keyboardShouldPersistTaps="handled"
                                initialNumToRender={4}
                                maxToRenderPerBatch={4}
                                windowSize={4}
                                removeClippedSubviews={false}
                                renderItem={renderCarouselItem}
                            />
                        </View>
                    );
                })()}

                {/* Category Selector Filter Pills */}
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ flexDirection: 'row', gap: 8, paddingHorizontal: 4 }}
                    style={{ marginBottom: 12 }}
                >
                    {[
                        { id: 'trending', label: 'Trending', icon: 'flame' },
                        { id: 'new', label: 'New Releases', icon: 'sparkles' },
                        { id: 'popular', label: 'Top Rated', icon: 'star' },
                    ].map((cat) => {
                        const isSelected = activeCategory === cat.id && (activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular');
                        return (
                            <TouchableOpacity
                                key={cat.id}
                                activeOpacity={0.7}
                                onPress={() => handleCategoryChange(cat.id)}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingHorizontal: 12,
                                    paddingVertical: 7,
                                    borderRadius: 20,
                                    backgroundColor: isSelected ? theme.colors.primary : (theme.colors.surfaceElevated || theme.colors.cardBackgroundAlt),
                                    borderWidth: 1,
                                    borderColor: isSelected ? theme.colors.primary : theme.colors.glassBorder,
                                    gap: 5,
                                }}
                            >
                                <Ionicons
                                    name={cat.icon}
                                    size={13}
                                    color={isSelected ? '#fff' : theme.colors.textSecondary}
                                />
                                <Text
                                    style={{
                                        fontSize: 12,
                                        fontWeight: isSelected ? '700' : '500',
                                        color: isSelected ? '#fff' : theme.colors.textSecondary,
                                    }}
                                >
                                    {cat.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>

                {/* Catalog Section Header */}
                <View style={styles.catalogSectionHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                        <Ionicons
                            name={activeTab === 'movie' ? 'film' : 'tv'}
                            size={19}
                            color={theme.colors.primary}
                        />
                        <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
                            {activeGenre !== 'All' && activeGenre !== 'Default' && activeGenre !== 'Popular'
                                ? `${activeGenre} ${activeTab === 'movie' ? 'Movies' : 'Series'}`
                                : activeCategory === 'trending'
                                    ? (activeTab === 'movie' ? 'Trending Movies' : 'Trending Series')
                                    : activeCategory === 'new'
                                        ? (activeTab === 'movie' ? 'Fresh New Releases' : 'New Series Releases')
                                        : (activeTab === 'movie' ? 'All-Time Top Movies' : 'All-Time Top Series')
                            }
                        </Text>
                    </View>

                    {/* Sort & Filter Button */}
                    <TouchableOpacity
                        style={[styles.filterButton, { backgroundColor: theme.colors.surfaceElevated || theme.colors.cardBackgroundAlt, borderColor: theme.colors.glassBorder }]}
                        onPress={() => setIsFilterModalVisible(true)}
                    >
                        <Ionicons name="filter-outline" size={14} color={theme.colors.textSecondary} style={{ marginRight: 4 }} />
                        <Text style={[styles.filterButtonText, { color: theme.colors.textSecondary }]}>
                            {sortBy !== 'Default' ? sortBy : 'Sort & Filter'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </>
        );
    }, [
        featuredItem, heroUri, heroRetryCount, heroCandidateIdx, heroCandidates.length, heroImgError, heroLogoError, heroLogoLoaded, activeGenre, activeTab, theme, scheduleHeroRetry,
        continueList, likedItems, renderCwItem, renderMyListItem, navigation,
        visibleNowPlaying, renderCarouselItem,
        visibleTrendingCarousel, nowPlayingList.length, trendingCarouselList.length,
        comingSoonList, activeProfile, belowFoldReady,
        activeCategory, handleCategoryChange, sortBy,
    ]);

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} height={280} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1 }}
            >
                {/* Header & Controls Area */}
                <View style={styles.header}>
                    <View style={styles.headlineRow}>
                        <View>
                            <Text style={[styles.headline, { color: theme.colors.text }]}>Discover</Text>
                            <Text style={[styles.subHeadline, { color: theme.colors.textSecondary }]}>Browse unlimited cinema & series</Text>
                        </View>

                        {/* Filter Shortcut Icon Button */}
                        <TouchableOpacity
                            style={[
                                styles.headerFilterBtn,
                                theme.shadows?.sm,
                                {
                                    backgroundColor: theme.colors.glassBackground,
                                    borderColor: theme.colors.glassBorder,
                                }
                            ]}
                            activeOpacity={0.8}
                            onPress={() => setIsFilterModalVisible(true)}
                        >
                            <Ionicons name="options" size={17} color={theme.colors.primary} />
                        </TouchableOpacity>
                    </View>

                    {/* Frosted Glass Search Bar */}
                    <TouchableOpacity
                        activeOpacity={1}
                        onPress={() => searchInputRef.current?.focus()}
                        style={[
                            styles.searchBar,
                            theme.shadows?.sm,
                            {
                                backgroundColor: isSearchFocused ? theme.colors.inputBackground : theme.colors.glassBackground,
                                borderColor: isSearchFocused ? (theme.colors.cardBorderActive || theme.colors.primary) : theme.colors.glassBorder,
                                borderWidth: isSearchFocused ? 1.5 : 1,
                            },
                        ]}
                    >
                        <Ionicons name="search" size={18} color={isSearchFocused ? theme.colors.primary : theme.colors.textSecondary} style={{ marginRight: 8 }} />
                        <TextInput
                            ref={searchInputRef}
                            style={[styles.searchInput, { color: theme.colors.text }]}
                            placeholder="Search titles, actors, genres..."
                            placeholderTextColor={theme.colors.textSecondary}
                            value={query}
                            onChangeText={setQuery}
                            onFocus={() => setIsSearchFocused(true)}
                            onBlur={() => setIsSearchFocused(false)}
                            returnKeyType="search"
                        />
                        {query.length > 0 && (
                            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
                            </TouchableOpacity>
                        )}
                    </TouchableOpacity>

                    {/* Recent Search History Chips (Phase 5) */}
                    {isSearchFocused && !query.trim() && searchHistory.length > 0 && (
                        <Animated.View
                            style={{
                                marginHorizontal: 0,
                                marginBottom: 2,
                                padding: 14,
                                borderRadius: 16,
                                backgroundColor: theme.colors.surfaceTinted || theme.colors.surfaceElevated,
                                borderWidth: 1,
                                borderColor: theme.colors.cardBorder || theme.colors.glassBorder,
                                opacity: searchHistoryAnim,
                                transform: [{ translateY: searchHistoryAnim.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }],
                            }}
                        >
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Ionicons name="time-outline" size={14} color={theme.colors.textSecondary} />
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>Recent Searches</Text>
                                </View>
                                <TouchableOpacity onPress={handleClearSearchHistory}>
                                    <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.primary }}>Clear All</Text>
                                </TouchableOpacity>
                            </View>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {searchHistory.map((hist, idx) => (
                                    <TouchableOpacity
                                        key={hist || idx}
                                        style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16, backgroundColor: theme.colors.pillBackground || theme.colors.cardBackgroundAlt, borderWidth: 1, borderColor: theme.colors.pillBorder || theme.colors.glassBorder }}
                                        onPress={() => setQuery(hist)}
                                    >
                                        <Text style={{ fontSize: 12, color: theme.colors.text }}>{hist}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </Animated.View>
                    )}

                    {/* Segmented Tab Switcher (Movies vs Series) */}
                    {!isSearching && (
                        <SegmentedControl
                            segments={[
                                { key: 'movie', label: 'Movies', icon: 'film' },
                                { key: 'series', label: 'TV Series', icon: 'tv' },
                            ]}
                            active={activeTab}
                            onChange={handleTabSwitch}
                            colors={{
                                primary: theme.colors.primary,
                                primaryGradient: theme.colors.primaryGradient,
                                primaryLight: theme.colors.primaryLight,
                                onPrimary: theme.colors.onPrimary,
                                trackBg: theme.colors.surfaceElevated || theme.colors.surface,
                                trackBorder: theme.colors.glassBorder || theme.colors.border,
                                labelMuted: theme.colors.textSecondary,
                            }}
                            style={styles.segmentedContainer}
                        />
                    )}
                </View>

                {/* Genre Filter Pill Carousel */}
                {!isSearching && (
                    <View style={styles.genreContainer}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.genreTabs}>
                            {genresList.map((genre) => {
                                const isGenreActive = activeGenre === genre;
                                return (
                                    <TouchableOpacity
                                        key={genre}
                                        style={[
                                            styles.genreTab,
                                            {
                                                backgroundColor: isGenreActive ? (theme.colors.badgeBg || theme.colors.primaryLight) : theme.colors.glassBackground,
                                                borderColor: isGenreActive ? (theme.colors.cardBorderActive || theme.colors.primary) : (theme.colors.pillBorder || theme.colors.glassBorder),
                                            },
                                        ]}
                                        activeOpacity={0.75}
                                        onPress={() => {
                                            if (activeGenre === genre) return;
                                            activeGenreRef.current = genre;
                                            setActiveGenre(genre);
                                        }}
                                    >
                                        <Text style={[
                                            styles.genreTabText,
                                            {
                                                color: isGenreActive ? theme.colors.primary : theme.colors.textSecondary,
                                                fontWeight: isGenreActive ? '800' : '600'
                                            }
                                        ]}>
                                            {genre}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <LinearGradient
                            colors={['transparent', theme.colors.background]}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.genreRightFade}
                            pointerEvents="none"
                        />
                    </View>
                )}

                {/* Content Area */}
                <Animated.View
                    style={{
                        flex: 1,
                        opacity: catalogTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }),
                        transform: [{ translateY: catalogTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
                    }}
                >
                {isSearching ? (
                    isFetching && !hasSearchResults ? (
                        <DiscoverSkeleton theme={theme} activeGenre={activeGenre} activeTab={activeTab} isSearch />
                    ) : hasSearchResults ? (
                        <ScrollView contentContainerStyle={{ paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
                            {searchSeries.length > 0 && (
                                <View style={styles.sectionContainer}>
                                    <View style={styles.sectionHeader}>
                                        <Ionicons name="tv-outline" size={18} color={theme.colors.primary} style={{ marginRight: 6 }} />
                                        <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Series</Text>
                                    </View>
                                    <FlatList
                                        horizontal
                                        data={searchSeries}
                                        keyExtractor={(item) => item.id}
                                        renderItem={renderSeriesHorizontalItem}
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.horizontalList}
                                        keyboardShouldPersistTaps="handled"
                                    />
                                </View>
                            )}
                            {searchMovies.length > 0 && (
                                <View style={styles.sectionContainer}>
                                    <View style={styles.sectionHeader}>
                                        <Ionicons name="film-outline" size={18} color={theme.colors.primary} style={{ marginRight: 6 }} />
                                        <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Movies</Text>
                                    </View>
                                    <FlatList
                                        horizontal
                                        data={searchMovies}
                                        keyExtractor={(item) => item.id}
                                        renderItem={renderMovieHorizontalItem}
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.horizontalList}
                                        keyboardShouldPersistTaps="handled"
                                    />
                                </View>
                            )}
                        </ScrollView>
                    ) : (
                        <EmptyState
                            icon="search-outline"
                            title="No results found"
                            subtitle="Try searching with a different movie title, series name, or actor."
                            colors={theme.colors}
                        />
                    )
                ) : (
                    sortedCatalogData.length === 0 && isFetching ? (
                        <DiscoverSkeleton theme={theme} activeGenre={activeGenre} activeTab={activeTab} />
                    ) : (
                        <FlashList
                            key={`discover-grid-${numColumns}`}
                            data={belowFoldReady ? sortedCatalogData : EMPTY_INITIAL_GRID}
                            keyExtractor={gridKeyExtractor}
                            renderItem={renderGridItem}
                            numColumns={numColumns}
                            estimatedItemSize={210}
                            estimatedListSize={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}
                            drawDistance={240}
                            contentContainerStyle={styles.listContainer}
                            onEndReached={handleLoadMore}
                            onEndReachedThreshold={0.5}
                            ListFooterComponent={renderFooter}
                            keyboardShouldPersistTaps="handled"
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={theme.colors.primary} />}
                            ListHeaderComponent={listHeaderComponent}
                            ListEmptyComponent={listEmptyComponent}
                        />
                    )
                )}
                </Animated.View>
            </KeyboardAvoidingView>

            {renderFilterModal()}
            {renderCwMenuModal()}
        </SafeAreaView>
    );

    function renderCwMenuModal() {
        if (!selectedCwItem) return null;
        const isSeries = selectedCwItem?.mediaType ? selectedCwItem.mediaType === 'series' : String(selectedCwItem?.id || '').split(':').length > 1;

        return (
            <AnimatedSheetModal
                visible={!!selectedCwItem}
                variant="sheet"
                backdropColor="rgba(0,0,0,0.5)"
                onRequestClose={() => setSelectedCwItem(null)}
            >
                    <View style={[
                        styles.modalContent,
                        {
                            backgroundColor: theme.colors.surfaceElevated || theme.colors.surface,
                            borderColor: theme.colors.glassBorder,
                            paddingBottom: 28,
                            maxHeight: Math.max(280, Math.round(windowHeight * 0.85)),
                        },
                    ]}>
                        <View style={[styles.modalHandle, { backgroundColor: theme.colors.border }]} />

                        <Text style={[styles.modalTitle, { color: theme.colors.text }]} numberOfLines={1}>
                            {selectedCwItem.title}
                        </Text>
                        <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary, marginBottom: 14 }]}>
                            {isSeries ? 'Series Progress' : 'Movie Progress'}
                        </Text>

                        <TouchableOpacity
                            style={[styles.cwMenuOption, { borderBottomColor: theme.colors.borderLight || theme.colors.border }]}
                            onPress={() => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                if (!item) return;
                                const parts = String(item.id || '').split(':');
                                const isSeriesVal = item?.mediaType ? item.mediaType === 'series' : parts.length > 1;
                                const metaId = parts[0];
                                navigation.navigate('MovieDetails', {
                                    item: { id: metaId, name: item.title, poster: item.poster, background: item.background },
                                    type: isSeriesVal ? 'series' : 'movie'
                                });
                            }}
                        >
                            <Ionicons name="information-circle-outline" size={20} color={theme.colors.text} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.text }]}>View Details & Streams</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.cwMenuOption, { borderBottomColor: theme.colors.borderLight || theme.colors.border }]}
                            onPress={() => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                const parts = String(item.id || '').split(':');
                                const isSeries = item.mediaType === 'series' || (item.season !== undefined && item.episode !== undefined) || parts.length > 1;
                                const rawId = item.seriesId || item.mediaId || parts[0];
                                const cleanId = rawId ? String(rawId).split(':')[0] : item.id;
                                const cleanSeason = item.season !== undefined && item.season !== null ? Number(item.season) : (parts.length > 1 ? Number(parts[1]) : undefined);
                                const cleanEpisode = item.episode !== undefined && item.episode !== null ? Number(item.episode) : (parts.length > 2 ? Number(parts[2]) : undefined);

                                const safeUrl = item.url ? item.url.replace(':8888', ':3045') : item.url;
                                if (safeUrl && safeUrl.includes('/api/stream')) {
                                    fetch(safeUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
                                }

                                const resumeItem = {
                                    ...item,
                                    url: safeUrl,
                                    title: item.title,
                                    mediaTitle: item.mediaTitle || item.title,
                                    poster: item.poster,
                                    background: item.background || item.poster,
                                    startTime: item.position,
                                    id: cleanId,
                                    season: cleanSeason,
                                    episode: cleanEpisode,
                                    seriesId: isSeries ? cleanId : undefined,
                                    mediaType: isSeries ? 'series' : 'movie',
                                    meta: item.meta || null,
                                    quality: item.quality || undefined,
                                    targetProvider: item.targetProvider || null,
                                    targetProviderName: item.targetProviderName || null,
                                    targetAddonId: item.targetAddonId || null,
                                    targetAddonName: item.targetAddonName || null,
                                    targetPostLink: item.targetPostLink || null,
                                    targetPostTitle: item.targetPostTitle || null,
                                    headers: item.headers || null,
                                };

                                ContinueWatching.resumeContinueWatchingItem(resumeItem, navigation);
                            }}
                        >
                            <Ionicons name="play-circle-outline" size={20} color={theme.colors.primary} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.primary, fontWeight: '700' }]}>Resume Playback</Text>
                        </TouchableOpacity>

                        {/* Mark as Watched (Phase 1) */}
                        <TouchableOpacity
                            style={[styles.cwMenuOption, { borderBottomColor: theme.colors.borderLight || theme.colors.border }]}
                            onPress={async () => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                try {
                                    await ContinueWatching.markWatched(item.id, item.season, item.episode);
                                } catch (e) {
                                    console.error('Failed to mark item watched:', e);
                                }
                            }}
                        >
                            <Ionicons name="checkmark-done-circle-outline" size={20} color={theme.colors.primary || '#38BDF8'} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.text }]}>Mark as Watched</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.cwMenuOption}
                            onPress={async () => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                try {
                                    await ContinueWatching.removeContinueItem(item.id, item.season, item.episode);
                                } catch (e) {
                                    console.error('Failed to remove item:', e);
                                }
                            }}
                        >
                            <Ionicons name="trash-outline" size={20} color={theme.colors.error || '#ff4d4d'} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.error || '#ff4d4d' }]}>Remove from Continue Watching</Text>
                        </TouchableOpacity>
                    </View>
            </AnimatedSheetModal>
        );
    }

    function renderFilterModal() {
        return (
            <AnimatedSheetModal
                visible={isFilterModalVisible}
                variant="sheet"
                backdropColor="rgba(0,0,0,0.5)"
                onRequestClose={() => setIsFilterModalVisible(false)}
            >
                    <View style={[
                        styles.modalContent,
                        theme.shadows?.elevated,
                        {
                            backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surfaceElevated,
                            borderColor: theme.colors.glassHighlight || theme.colors.glassBorder,
                            maxHeight: Math.max(320, Math.round(windowHeight * 0.85)),
                        }
                    ]}>
                        <View style={[styles.modalHandle, { backgroundColor: theme.colors.glassHighlight || theme.colors.border }]} />

                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                            <Text style={[styles.modalTitle, { color: theme.colors.text, marginBottom: 0 }]}>Sort & Filter</Text>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => {
                                    activeGenreRef.current = 'All';
                                    setActiveGenre('All');
                                    activeCategoryRef.current = 'trending';
                                    setActiveCategory('trending');
                                    setSortBy('Default');
                                }}
                            >
                                <Text style={{ color: theme.colors.primary, fontSize: 13, fontWeight: '700' }}>Reset</Text>
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            style={{ flexShrink: 1 }}
                            showsVerticalScrollIndicator={false}
                            nestedScrollEnabled={true}
                            bounces={false}
                            contentContainerStyle={{ paddingBottom: 35 }}
                        >
                            {/* Media Type Switcher */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>CONTENT TYPE</Text>
                            <SegmentedControl
                                segments={[
                                    { key: 'movie', label: 'Movies', icon: 'film' },
                                    { key: 'series', label: 'TV Series', icon: 'tv' },
                                ]}
                                active={activeTab}
                                onChange={handleTabSwitch}
                                colors={{
                                    primary: theme.colors.primary,
                                    primaryLight: theme.colors.primaryLight,
                                    trackBg: theme.colors.surfaceElevated || theme.colors.surface,
                                    trackBorder: theme.colors.glassBorder || theme.colors.border,
                                    labelMuted: theme.colors.textSecondary,
                                }}
                                style={{ marginBottom: 14 }}
                            />

                            {/* Feed / Category */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>CATEGORY & RELEASES</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                                {[
                                    { id: 'trending', label: 'Trending', icon: 'flame' },
                                    { id: 'new', label: 'New Releases', icon: 'sparkles' },
                                    { id: 'popular', label: 'Top Rated', icon: 'star' },
                                ].map((cat) => {
                                    const isSelected = activeCategory === cat.id && (activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular');
                                    return (
                                        <TouchableOpacity
                                            key={cat.id}
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                paddingHorizontal: 13,
                                                paddingVertical: 8,
                                                borderRadius: 12,
                                                backgroundColor: isSelected ? theme.colors.primary : 'transparent',
                                                borderWidth: 1,
                                                borderColor: isSelected ? theme.colors.primary : theme.colors.glassBorder,
                                                gap: 6,
                                            }}
                                            onPress={() => {
                                                activeGenreRef.current = 'All';
                                                setActiveGenre('All');
                                                handleCategoryChange(cat.id);
                                            }}
                                        >
                                            <Ionicons
                                                name={cat.icon}
                                                size={14}
                                                color={isSelected ? '#fff' : theme.colors.textSecondary}
                                            />
                                            <Text style={{
                                                color: isSelected ? '#fff' : theme.colors.textSecondary,
                                                fontWeight: isSelected ? '700' : '500',
                                                fontSize: 12.5,
                                            }}>
                                                {cat.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            <View style={[styles.modalSeparator, { backgroundColor: theme.colors.borderLight || theme.colors.border }]} />

                            {/* Sort Options */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>SORT BY</Text>
                            <View style={[styles.sortOptionsRow, { flexWrap: 'wrap', gap: 8, marginBottom: 14 }]}>
                                {[
                                    { label: 'Popular', value: 'Default', icon: 'flame-outline' },
                                    { label: 'Highest Rated', value: 'Rating', icon: 'star-outline' },
                                    { label: 'Newest First', value: 'Newest', icon: 'calendar-outline' },
                                    { label: 'Oldest First', value: 'Oldest', icon: 'time-outline' }
                                ].map((opt) => (
                                    <TouchableOpacity
                                        key={opt.value}
                                        style={[
                                            styles.sortOptionChip,
                                            {
                                                borderColor: sortBy === opt.value ? theme.colors.primary : theme.colors.border,
                                                backgroundColor: sortBy === opt.value ? theme.colors.primaryLight : 'transparent',
                                                marginBottom: 4,
                                            }
                                        ]}
                                        onPress={() => setSortBy(opt.value)}
                                    >
                                        <Ionicons
                                            name={opt.icon}
                                            size={13}
                                            color={sortBy === opt.value ? theme.colors.primary : theme.colors.textSecondary}
                                            style={{ marginRight: 5 }}
                                        />
                                        <Text style={[
                                            styles.sortOptionChipText,
                                            { color: sortBy === opt.value ? theme.colors.primary : theme.colors.textSecondary }
                                        ]}>
                                            {opt.label}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <View style={[styles.modalSeparator, { backgroundColor: theme.colors.borderLight || theme.colors.border }]} />

                            {/* Genres Grid */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>FILTER BY GENRE</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                {genresList.map((g) => {
                                    const isSelected = activeGenre === g || (g === 'All' && (!activeGenre || activeGenre === 'All' || activeGenre === 'Default' || activeGenre === 'Popular'));
                                    return (
                                        <TouchableOpacity
                                            key={g}
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                paddingHorizontal: 12,
                                                paddingVertical: 7,
                                                borderRadius: 10,
                                                backgroundColor: isSelected ? theme.colors.primaryLight : 'transparent',
                                                borderWidth: 1,
                                                borderColor: isSelected ? theme.colors.primary : theme.colors.glassBorder,
                                                gap: 5,
                                            }}
                                            onPress={() => {
                                                activeGenreRef.current = g;
                                                setActiveGenre(g);
                                                setIsFilterModalVisible(false);
                                            }}
                                        >
                                            <Text style={{
                                                fontSize: 12.5,
                                                color: isSelected ? theme.colors.primary : theme.colors.text,
                                                fontWeight: isSelected ? '800' : '500',
                                            }}>
                                                {g}
                                            </Text>
                                            {isSelected && (
                                                <Ionicons name="checkmark" size={14} color={theme.colors.primary} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </ScrollView>
                    </View>
            </AnimatedSheetModal>
        );
    }
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: {
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 10,
        gap: 12,
    },
    headlineRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    headline: {
        fontFamily: 'Inter-Bold',
        fontSize: 28,
        fontWeight: '700',
        letterSpacing: -0.5,
    },
    subHeadline: {
        fontSize: 12.5,
        fontWeight: '500',
        marginTop: 2,
    },
    headerFilterBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 16,
        paddingHorizontal: 14,
        height: 48,
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.12,
        shadowRadius: 8,
        elevation: 2,
    },
    searchInput: {
        flex: 1,
        fontSize: 14.5,
        fontWeight: '500',
    },
    segmentedContainer: {
        marginHorizontal: 0,
        marginVertical: 2,
    },
    segmentedTab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 999,
        borderCurve: 'continuous',
    },
    segmentedTabActive: {
        borderWidth: 1,
    },
    segmentedTabText: {
        fontSize: 13,
    },
    // Genre Tabs (pill style)
    genreContainer: {
        position: 'relative',
        marginBottom: 6,
    },
    genreTabs: {
        paddingHorizontal: 16,
        paddingRight: 32,
        paddingVertical: 4,
        gap: 8,
    },
    genreRightFade: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: 0,
        width: 28,
    },
    genreTab: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 999,
        borderCurve: 'continuous',
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderWidth: 1,
    },
    genreTabText: {
        fontSize: 12.5,
    },
    // Hero Banner
    heroBanner: {
        width: '100%',
        height: HERO_HEIGHT,
        borderRadius: 24,
        overflow: 'hidden',
        marginBottom: 22,
        elevation: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 18,
        borderWidth: 1,
    },
    heroImage: {
        width: '100%',
        height: '100%',
    },
    heroImageSkeleton: {
        backgroundColor: '#0A0D14',
    },
    heroGradient: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: '75%',
    },
    heroContent: {
        position: 'absolute',
        bottom: 16,
        left: 16,
        right: 16,
    },
    heroTopTagContainer: {
        position: 'absolute',
        top: 14,
        left: 14,
        zIndex: 15,
    },
    featuredBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        paddingHorizontal: 10,
        paddingVertical: 3.5,
        borderRadius: 999,
        borderCurve: 'continuous',
        gap: 4.5,
    },
    featuredBadgeText: {
        fontSize: 10,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    heroTitleSlot: {
        minHeight: 40,
        justifyContent: 'flex-end',
    },
    heroTitleLogo: {
        maxWidth: '85%',
        width: 240,
        height: 75,
        resizeMode: 'contain',
        alignSelf: 'flex-start',
        marginBottom: 8,
    },
    heroTitle: {
        fontFamily: 'Inter-Bold',
        fontSize: 22,
        fontWeight: '700',
        letterSpacing: -0.3,
        marginBottom: 6,
    },
    heroMeta: {
        flexDirection: 'row',
        gap: 6,
        marginBottom: 12,
        alignItems: 'center',
    },
    heroPill: {
        paddingHorizontal: 10,
        paddingVertical: 3.5,
        borderRadius: 999,
        borderCurve: 'continuous',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
    },
    heroPillText: {
        color: '#fff',
        fontSize: 10.5,
        fontWeight: '700',
    },
    ratingPill: {
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    heroPrimaryBtnContainer: {
        borderRadius: 999,
        borderCurve: 'continuous',
        overflow: 'hidden',
    },
    heroPrimaryBtnGradient: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 18,
        borderRadius: 999,
        borderCurve: 'continuous',
        gap: 6,
    },
    heroPrimaryBtnText: {
        color: '#FFFFFF',
        fontWeight: '600',
        fontSize: 13,
    },
    heroSecondaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        gap: 6,
    },
    heroSecondaryBtnText: {
        fontWeight: '700',
        fontSize: 13,
    },
    // Grid
    listContainer: {
        paddingHorizontal: 12,
        paddingBottom: 100,
    },
    card: {
        width: '100%',
        borderRadius: 16,
        borderCurve: 'continuous',
        overflow: 'hidden',
        borderWidth: 1,
        ...Platform.select({
            ios: {
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.15,
                shadowRadius: 8,
            },
            android: {
                elevation: 0,
            },
        }),
    },
    gridCardWrapper: {
        flex: 1,
        marginHorizontal: 5,
        marginBottom: 12,
    },
    poster: {
        width: '100%',
        aspectRatio: 2 / 3,
    },
    posterFallback: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    posterSkeleton: {},
    posterFallbackText: {
        fontSize: 10,
        fontWeight: '600',
        textAlign: 'center',
        paddingHorizontal: 6,
        lineHeight: 13,
    },
    posterOverlay: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 7,
        paddingTop: 26,
        paddingBottom: 8,
    },
    posterTitle: {
        fontSize: 11.5,
        color: '#fff',
        fontWeight: '700',
        lineHeight: 14,
    },
    posterYearContainer: {
        marginTop: 2,
    },
    posterYear: {
        fontSize: 9.5,
        color: 'rgba(255,255,255,0.75)',
        fontWeight: '600',
    },
    ratingBadge: {
        position: 'absolute',
        top: 6,
        right: 6,
        paddingHorizontal: 6,
        paddingVertical: 2.5,
        borderRadius: 999,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(10, 13, 20, 0.84)',
        borderWidth: 0.5,
        borderColor: 'rgba(255, 255, 255, 0.14)',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2.5,
        zIndex: 2,
    },
    ratingBadgeSmall: {
        top: 5,
        right: 5,
    },
    ratingText: {
        fontSize: 10,
        fontWeight: '700',
    },
    // Sections
    sectionContainer: {
        marginBottom: 22,
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        marginBottom: 10,
    },
    catalogSectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 4,
        marginTop: 6,
        marginBottom: 14,
    },
    sectionTitle: {
        fontFamily: 'Inter-Bold',
        fontSize: 18,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    horizontalList: {
        paddingHorizontal: 16,
        gap: 12,
    },
    horizontalCard: {
        width: 122,
    },
    horizontalPosterWrap: {
        position: 'relative',
        borderRadius: 14,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    horizontalPoster: {
        width: '100%',
        aspectRatio: 2 / 3,
        borderRadius: 14,
    },
    horizontalPosterFallback: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
    },
    horizontalTitle: {
        marginTop: 6,
        fontSize: 12.5,
        fontWeight: '600',
        lineHeight: 16,
    },
    // Continue Watching
    cwSectionWrap: {
        marginBottom: 20,
    },
    cwHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 4,
        marginBottom: 10,
    },
    cwSectionTitle: {
        fontFamily: 'Inter-Bold',
        fontSize: 18,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    seeAllBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    seeAllText: {
        fontWeight: '700',
        fontSize: 12.5,
    },
    cwCardContainer: {
        position: 'relative',
        marginRight: 12,
    },
    cwCard: {
        width: 175,
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
    },
    cwPosterWrap: {
        width: '100%',
        height: 104,
        position: 'relative',
        overflow: 'hidden',
    },
    cwPoster: {
        width: '100%',
        height: '100%',
    },
    cwPosterFallback: {
        justifyContent: 'center',
        alignItems: 'center',
        padding: 8,
        gap: 6,
    },
    cwFallbackText: {
        fontSize: 11,
        fontWeight: '600',
        textAlign: 'center',
    },
    cwPlayCenterIcon: {
        position: 'absolute',
        top: '50%',
        left: '50%',
        marginTop: -18,
        marginLeft: -18,
        zIndex: 5,
    },
    cwPlayCircle: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.4,
        shadowRadius: 5,
        elevation: 4,
    },
    cwGradient: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 48,
    },
    cwProgressTrack: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 3,
        backgroundColor: 'rgba(255,255,255,0.2)',
        zIndex: 10,
    },
    cwProgressFill: {
        height: '100%',
        borderRadius: 999,
    },
    cwMetaContainer: {
        paddingHorizontal: 9,
        paddingVertical: 6,
        height: 48,
        justifyContent: 'center',
        backgroundColor: 'rgba(7, 9, 14, 0.95)',
    },
    cwTitle: {
        color: '#fff',
        fontSize: 11.5,
        fontWeight: '700',
    },
    cwSubtitle: {
        fontSize: 10,
        fontWeight: '500',
        marginTop: 1.5,
    },
    cwMenuButton: {
        position: 'absolute',
        top: 6,
        right: 6,
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 20,
        elevation: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
        shadowRadius: 3,
    },
    filterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
    },
    filterButtonText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    // Modal / Bottom Sheet
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderCurve: 'continuous',
        borderTopWidth: 1,
        borderLeftWidth: 1,
        borderRightWidth: 1,
        paddingHorizontal: 20,
        paddingTop: 12,
    },
    modalHandle: {
        width: 36,
        height: 4,
        borderRadius: 999,
        alignSelf: 'center',
        marginBottom: 14,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 16,
        textAlign: 'center',
    },
    modalSectionTitle: {
        fontSize: 10.5,
        fontWeight: '600',
        letterSpacing: 0.4,
        marginBottom: 10,
        marginTop: 4,
    },
    sortOptionsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 12,
    },
    sortOptionChip: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderRadius: 999,
        borderCurve: 'continuous',
        paddingHorizontal: 14,
        paddingVertical: 7,
    },
    sortOptionChipText: {
        fontSize: 12,
        fontWeight: '700',
    },
    modalSeparator: {
        height: 1,
        marginVertical: 14,
    },
    genreOptionRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 13,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    },
    genreOptionText: {
        fontSize: 14.5,
    },
    cwMenuOption: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    cwMenuOptionText: {
        fontSize: 14.5,
        fontWeight: '600',
    },
});

export default DiscoverScreen;
