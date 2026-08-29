import React, { useEffect, useMemo, useRef, useState, useCallback, memo } from 'react';
import {
    ActivityIndicator,
    Animated,
    DeviceEventEmitter,
    Dimensions,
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
    Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Network from 'expo-network';
import { fetchCatalog, fetchPopular, searchMetas } from '../utils/cinemeta';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { lightTheme, darkTheme } from '../styles/theme';
import ContinueWatching, { CONTINUE_WATCHING_CHANGED_EVENT } from '../utils/continueWatching';
import { useFocusEffect } from '@react-navigation/native';
import AnimatedCard from '../components/AnimatedCard';
import { FlashList } from '@shopify/flash-list';
import { extensionManager } from '../utils/ExtensionManager';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = 260;
const ITEMS_PER_PAGE = 50; // Stremio returns 50 items per page

const ALL_GENRES = [
    'Default',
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

// Horizontal search/result card poster â€” no external placeholder dependency,
// falls back to an icon tile if the image URL is missing or fails to load.
const HorizontalPoster = memo(({ item, theme }) => {
    const [imgError, setImgError] = useState(false);
    const rawUri = item.poster || item.background || null;
    const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;
    if (!secureUri || imgError) {
        return (
            <View style={[styles.horizontalPoster, styles.horizontalPosterFallback, { backgroundColor: theme.colors.skeletonBase }]}>
                <Ionicons name="film-outline" size={22} color={theme.colors.textTertiary} />
                <Text style={[styles.posterFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>{item.name}</Text>
            </View>
        );
    }
    return (
        <Image
            source={{ uri: secureUri }}
            style={[styles.horizontalPoster, { backgroundColor: theme.colors.skeletonBase }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={200}
            onError={() => setImgError(true)}
        />
    );
});

const GridItem = memo(({ item, theme }) => {
    const [imgError, setImgError] = useState(false);
    const rawUri = item.poster || item.background || null;
    const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;

    return (
        <View
            style={[styles.card, { shadowColor: theme.colors.cardShadow, backgroundColor: theme.colors.cardBackground, width: '100%' }]}
        >
            {/* Wrapper view owns the aspect-ratio; skeleton & image layer inside with absoluteFill */}
            <View style={[styles.poster, { backgroundColor: theme.colors.skeletonBase }]}>
                {/* Skeleton: always rendered as dark background until image loads */}
                <View style={[StyleSheet.absoluteFill, styles.posterSkeleton, { backgroundColor: theme.colors.skeletonBase }]} />
                {secureUri && !imgError ? (
                    <Image
                        source={{ uri: secureUri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={250}
                        onError={() => setImgError(true)}
                    />
                ) : (
                    <View style={[StyleSheet.absoluteFill, styles.posterFallback, { backgroundColor: theme.colors.cardBackground }]}>
                        <Ionicons name="film-outline" size={28} color={theme.colors.textTertiary} />
                        <Text style={[styles.posterFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>{item.name}</Text>
                    </View>
                )}
            </View>
            {item.imdbRating ? (
                <View style={styles.ratingBadge}>
                    <Ionicons name="star" size={8} color={theme.colors.gold} />
                    <Text style={[styles.ratingText, { color: theme.colors.gold }]}>{item.imdbRating}</Text>
                </View>
            ) : null}
            <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.85)']}
                style={styles.posterOverlay}
            >
                <Text style={styles.posterTitle} numberOfLines={2}>{item.name}</Text>
                {item.year ? <Text style={styles.posterYear}>{item.year}</Text> : null}
            </LinearGradient>
        </View>
    );
});

const CWCard = memo(({ item, progress, navigation, theme, onShowMenu }) => {
    const [imgError, setImgError] = useState(false);
    
    const rawPoster = React.useMemo(() => {
        if (item.poster) return item.poster;
        const match = String(item.id || '').match(/(tt\d+)/);
        return match ? `https://images.metahub.space/poster/small/${match[1]}/img` : '';
    }, [item.poster, item.id]);

    const securePoster = rawPoster && /^http:\/\//i.test(rawPoster) ? rawPoster.replace(/^http:\/\//i, 'https://') : (rawPoster || '');
    const hasPoster = !!securePoster && !imgError;

    return (
        <View style={styles.cwCardContainer}>
            <TouchableOpacity
                style={[styles.cwCard, { backgroundColor: theme.colors.cardBackground }]}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('Player', {
                    url: item.url,
                    title: item.title,
                    mediaTitle: item.title,
                    poster: securePoster,
                    background: item.background || securePoster,
                    startTime: item.position,
                    id: item.id
                })}
            >
                {hasPoster ? (
                    <Image source={{ uri: securePoster }} style={styles.cwPoster} contentFit="cover" cachePolicy="memory-disk" transition={200} onError={() => setImgError(true)} />
                ) : (
                    <View style={[styles.cwPoster, styles.cwPosterFallback, { backgroundColor: theme.colors.skeletonBase }]}>
                        <Ionicons name="film-outline" size={32} color={theme.colors.textTertiary} />
                        <Text style={[styles.cwFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>{item.title || 'Video'}</Text>
                    </View>
                )}
                <LinearGradient
                    colors={['transparent', 'rgba(0,0,0,0.85)']}
                    style={styles.cwGradient}
                />
                {progress > 0 && (
                    <View style={styles.cwProgressTrack}>
                        <View style={[styles.cwProgressFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: theme.colors.primary }]} />
                    </View>
                )}
                <Text style={styles.cwTitle} numberOfLines={1}>{item.title || 'Untitled'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
                style={styles.cwMenuButton}
                activeOpacity={0.7}
                onPress={() => onShowMenu(item)}
            >
                <Ionicons name="ellipsis-vertical" size={15} color="#fff" />
            </TouchableOpacity>
        </View>
    );
});

const DiscoverScreen = ({ navigation }) => {
    const { settings, providers } = useDownloads();
    const { theme: contextTheme } = useTheme();
    const theme = contextTheme || (settings.darkMode ? darkTheme : lightTheme);
    const [query, setQuery] = useState('');
    const [searchMovies, setSearchMovies] = useState([]);
    const [searchSeries, setSearchSeries] = useState([]);
    const [searchProviderPosts, setSearchProviderPosts] = useState([]);
    const [isSearchFocused, setIsSearchFocused] = useState(false);
    const searchInputRef = useRef(null);

    const [selectedSource, setSelectedSource] = useState('cinemeta'); // 'cinemeta' or provider.value
    const [providerCatalogs, setProviderCatalogs] = useState([]);
    const [activeTab, setActiveTab] = useState('movie');
    const [activeGenre, setActiveGenre] = useState('Default');
    const [sortBy, setSortBy] = useState('Default'); // 'Default' | 'Newest' | 'Oldest'
    const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
    const [selectedCwItem, setSelectedCwItem] = useState(null);

    // Pagination state
    const [catalogData, setCatalogData] = useState([]);
    const [skip, setSkip] = useState(0);
    const [isFetching, setIsFetching] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [isCellular, setIsCellular] = useState(false);
    const [continueList, setContinueList] = useState([]);

    // Determine whether the current connection is cellular (or unknown/limited).
    const updateNetworkType = useCallback((state) => {
        const { WIFI, ETHERNET } = Network.NetworkStateType;
        const isHighBandwidth = state.isConnected && (
            state.type === WIFI || state.type === ETHERNET
        );
        setIsCellular(!isHighBandwidth);
    }, []);

    // Subscribe to network state changes
    useEffect(() => {
        Network.getNetworkStateAsync()
            .then(updateNetworkType)
            .catch(() => setIsCellular(true));

        const subscription = Network.addNetworkStateListener(updateNetworkType);
        return () => subscription?.remove();
    }, [updateNetworkType]);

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
        void refreshContinueWatching();
        const sub = DeviceEventEmitter.addListener(CONTINUE_WATCHING_CHANGED_EVENT, () => {
            void refreshContinueWatching();
        });
        return () => sub.remove();
    }, [refreshContinueWatching]);

    // Refs keep the latest flag values accessible inside callbacks without stale closures.
    const isFetchingRef = useRef(false);
    const hasMoreRef = useRef(true);
    const skipRef = useRef(0);
    const activeTabRef = useRef(activeTab);
    const activeGenreRef = useRef('Default');
    const selectedSourceRef = useRef(selectedSource);

    // Dynamic genre list based on active source
    const genresList = useMemo(() => {
        if (selectedSource === 'cinemeta') {
            return activeTab === 'movie' ? MOVIE_GENRES : SERIES_GENRES;
        }
        if (providerCatalogs && providerCatalogs.length > 0) {
            return providerCatalogs.map(c => c.title || c.filter || 'All');
        }
        return ['All', 'Latest', 'Movies', 'Series'];
    }, [selectedSource, activeTab, providerCatalogs]);

    useEffect(() => {
        const subscription = DeviceEventEmitter.addListener('ResetDiscoverSearch', () => {
            setQuery('');
            activeTabRef.current = 'movie';
            activeGenreRef.current = 'Default';
            selectedSourceRef.current = 'cinemeta';
            setSelectedSource('cinemeta');
            setActiveTab('movie');
            setActiveGenre('Default');
            setSortBy('Default');
        });
        return () => subscription.remove();
    }, []);

    useEffect(() => {
        const delayDebounce = setTimeout(() => {
            handleSearch();
        }, 600);
        return () => clearTimeout(delayDebounce);
    }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

    // When selectedSource changes, load its catalog filters
    useEffect(() => {
        selectedSourceRef.current = selectedSource;
        if (selectedSource !== 'cinemeta') {
            extensionManager.getCatalog(selectedSource).then(cats => {
                const list = Array.isArray(cats) ? cats : [];
                setProviderCatalogs(list);
                if (list.length > 0) {
                    const firstTitle = list[0].title || list[0].filter || 'All';
                    activeGenreRef.current = firstTitle;
                    setActiveGenre(firstTitle);
                } else {
                    activeGenreRef.current = 'All';
                    setActiveGenre('All');
                }
            }).catch(() => {
                setProviderCatalogs([]);
                activeGenreRef.current = 'All';
                setActiveGenre('All');
            });
        }
    }, [selectedSource]);

    // Reset and load fresh data when source, tab or genre changes.
    useEffect(() => {
        activeTabRef.current = activeTab;
        activeGenreRef.current = activeGenre;
        selectedSourceRef.current = selectedSource;
        if (!query.trim()) {
            setCatalogData([]);
            skipRef.current = 0;
            setSkip(0);
            hasMoreRef.current = true;
            setHasMore(true);
            isFetchingRef.current = false;
            loadCatalogPage(0, true, activeTab, activeGenre, selectedSource);
        }
    }, [activeTab, activeGenre, selectedSource]); // eslint-disable-line react-hooks/exhaustive-deps

    const loadCatalogPage = useCallback(async (currentSkip, isReset, tab, genre, source = selectedSourceRef.current) => {
        if (isFetchingRef.current && !isReset) return;
        if (!isReset && !hasMoreRef.current) return;

        isFetchingRef.current = true;
        setIsFetching(true);
        try {
            let newItems = [];
            if (source === 'cinemeta') {
                if (genre === 'Default' || genre === 'Popular') {
                    newItems = await fetchPopular(tab, currentSkip);
                } else {
                    newItems = await fetchCatalog(tab, 'top', genre, currentSkip);
                }
            } else {
                const matchedCat = (providerCatalogs || []).find(c => (c.title === genre || c.filter === genre));
                const filterParam = matchedCat ? (matchedCat.filter ?? matchedCat.title) : (genre === 'All' || genre === 'Default' ? '' : genre);
                const pageNum = Math.floor(currentSkip / 20) + 1;
                const providerPosts = await extensionManager.getPosts({
                    filter: filterParam,
                    page: pageNum,
                    providerValue: source
                });
                if (Array.isArray(providerPosts)) {
                    newItems = providerPosts.map(p => ({
                        id: p.link || p.id || p.title,
                        name: p.title || p.name,
                        title: p.title || p.name,
                        poster: p.image || p.poster,
                        background: p.image || p.poster,
                        link: p.link,
                        provider: source,
                        type: p.type || 'movie'
                    }));
                }
            }

            if (newItems && newItems.length > 0) {
                const step = source === 'cinemeta' ? ITEMS_PER_PAGE : 20;
                const nextSkip = currentSkip + step;
                setCatalogData(prev => isReset ? newItems : [...prev, ...newItems]);
                skipRef.current = nextSkip;
                setSkip(nextSkip);
            } else {
                hasMoreRef.current = false;
                setHasMore(false);
            }
        } catch (error) {
            console.error('Error fetching catalog:', error);
        } finally {
            isFetchingRef.current = false;
            setIsFetching(false);
        }
    }, [providerCatalogs]);

    const handleLoadMore = useCallback(() => {
        if (!isFetchingRef.current && hasMoreRef.current && !query.trim()) {
            loadCatalogPage(skipRef.current, false, activeTabRef.current, activeGenreRef.current, selectedSourceRef.current);
        }
    }, [loadCatalogPage, query]);

    const handleSearch = async () => {
        if (!query.trim()) {
            setSearchMovies([]);
            setSearchSeries([]);
            setSearchProviderPosts([]);
            return;
        }
        setIsFetching(true);
        const [movieResults, seriesResults, providerResults] = await Promise.all([
            searchMetas('movie', query),
            searchMetas('series', query),
            extensionManager.searchAllProvidersPosts({ searchQuery: query })
        ]);
        setSearchMovies(movieResults);
        setSearchSeries(seriesResults);
        setSearchProviderPosts(Array.isArray(providerResults) ? providerResults : []);
        setIsFetching(false);
    };

    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        skipRef.current = 0;
        hasMoreRef.current = true;
        isFetchingRef.current = false;
        try {
            await loadCatalogPage(0, true, activeTabRef.current, activeGenreRef.current, selectedSourceRef.current);
        } catch (e) {
            console.error('Refresh error:', e);
        } finally {
            setRefreshing(false);
        }
    }, [loadCatalogPage]);

    const featuredItem = useMemo(() => catalogData[0] || null, [catalogData]);

    // Keep track of featuredItem and sync the selected URI once to prevent dynamic toggling/flicker
    const [featuredItemId, setFeaturedItemId] = useState(null);
    const [heroUri, setHeroUri] = useState(null);
    const [heroImgError, setHeroImgError] = useState(false);
    const [heroLogoError, setHeroLogoError] = useState(false);

    if (!featuredItem && featuredItemId !== null) {
        setFeaturedItemId(null);
        setHeroUri(null);
        setHeroImgError(false);
        setHeroLogoError(false);
    } else if (featuredItem && (featuredItem.id || featuredItem.name || 'featured') !== featuredItemId) {
        setFeaturedItemId(featuredItem.id || featuredItem.name || 'featured');
        const rawBgUri = isCellular
            ? (featuredItem.poster || featuredItem.background)
            : (featuredItem.background || featuredItem.poster);
        const secured = rawBgUri && /^http:\/\//i.test(rawBgUri) ? rawBgUri.replace(/^http:\/\//i, 'https://') : rawBgUri;
        setHeroUri(secured);
        setHeroImgError(false);
        setHeroLogoError(false);
    }

    const handleItemPress = (item, type) => {
        // Open the details screen for both movies and series so
        // MovieDetailsScreen can show metadata and inline sources.
        navigation.navigate('MovieDetails', { item, type: item.type || type || 'movie' });
    };

    const renderHeroBanner = () => {
        if (!featuredItem || query.trim() || (activeGenre !== 'Default' && activeGenre !== 'Popular')) return null;

        return (
            <View style={[styles.heroBanner, { borderColor: theme.colors.glassBorder, borderWidth: 1 }]}>
                {/* Dark skeleton shown while hero image is downloading */}
                <View style={[styles.heroImage, styles.heroImageSkeleton, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]}>
                    <Ionicons name="film-outline" size={48} color={theme.colors.textTertiary} />
                </View>
                {heroUri && !heroImgError && (
                    <Image
                        source={{ uri: heroUri }}
                        style={[styles.heroImage, { position: 'absolute' }]}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={400}
                        onError={() => setHeroImgError(true)}
                    />
                )}
                <LinearGradient
                    colors={theme.colors.heroGradient}
                    style={styles.heroGradient}
                />
                <View style={styles.heroContent}>
                    {/* Featured Tag */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                        <View style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: theme.colors.primaryLight,
                            borderColor: theme.colors.glassBorderGlow,
                            borderWidth: 1,
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 6,
                            gap: 4,
                        }}>
                            <Ionicons name="sparkles" size={10} color={theme.colors.primary} />
                            <Text style={{ color: theme.colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 }}>
                                {activeTab === 'movie' ? 'FEATURED MOVIE' : 'FEATURED SERIES'}
                            </Text>
                        </View>
                    </View>

                    {(() => {
                        const imdbId = featuredItem?.id || featuredItem?.imdb_id;
                        const cleanImdbId = imdbId ? imdbId.split(':')[0] : null;
                        const logoUrl = featuredItem.logo || (cleanImdbId && /^tt\d+/.test(cleanImdbId) ? `https://images.metahub.space/logo/medium/${cleanImdbId}/img` : null);
                        const secureLogo = logoUrl && /^http:\/\//i.test(logoUrl) ? logoUrl.replace(/^http:\/\//i, 'https://') : logoUrl;
                        
                        if (secureLogo && !heroLogoError) {
                            return (
                                <Image
                                    source={{ uri: secureLogo }}
                                    style={styles.heroTitleLogo}
                                    contentFit="contain"
                                    cachePolicy="memory-disk"
                                    transition={200}
                                    onError={() => setHeroLogoError(true)}
                                />
                            );
                        }
                        return <Text style={[styles.heroTitle, { color: theme.colors.text }]} numberOfLines={2}>{featuredItem.name}</Text>;
                    })()}
                    <View style={styles.heroMeta}>
                        {featuredItem.year ? (
                            <View style={[styles.heroPill, { backgroundColor: theme.colors.pillBackground, borderColor: theme.colors.pillBorder, borderWidth: 1 }]}>
                                <Text style={[styles.heroPillText, { color: theme.colors.textSecondary }]}>{featuredItem.year}</Text>
                            </View>
                        ) : null}
                        {featuredItem.imdbRating ? (
                            <View style={[styles.heroPill, styles.ratingPill, { borderColor: 'rgba(251, 191, 36, 0.3)', borderWidth: 1 }]}>
                                <Ionicons name="star" size={10} color={theme.colors.gold} />
                                <Text style={[styles.heroPillText, { color: theme.colors.gold }]}>
                                    {featuredItem.imdbRating}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                        <TouchableOpacity
                            activeOpacity={0.88}
                            onPress={() => handleItemPress(featuredItem, activeTab)}
                            style={{ flex: 1, maxWidth: 160, borderRadius: 14, overflow: 'hidden', elevation: 4 }}
                        >
                            <LinearGradient
                                colors={theme.colors.primaryGradient}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    paddingVertical: 11,
                                    paddingHorizontal: 16,
                                    gap: 6,
                                }}
                            >
                                <Ionicons name="play" size={14} color="#fff" />
                                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Stream Now</Text>
                            </LinearGradient>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                paddingVertical: 10,
                                paddingHorizontal: 16,
                                borderRadius: 14,
                                backgroundColor: theme.colors.glassBackground,
                                borderColor: theme.colors.glassBorder,
                                borderWidth: 1,
                                gap: 6,
                            }}
                            activeOpacity={0.85}
                            onPress={() => handleItemPress(featuredItem, activeTab)}
                        >
                            <Ionicons name="information-circle-outline" size={16} color={theme.colors.text} />
                            <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 13 }}>Details</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        );
    };

    const sortedCatalogData = useMemo(() => {
        if (!catalogData || catalogData.length === 0) return [];
        if (sortBy === 'Default') return catalogData;

        return [...catalogData].sort((a, b) => {
            const yrA = parseInt(String(a.year || '').split('-')[0], 10) || 0;
            const yrB = parseInt(String(b.year || '').split('-')[0], 10) || 0;
            if (sortBy === 'Newest') {
                return yrB - yrA;
            } else {
                return yrA - yrB;
            }
        });
    }, [catalogData, sortBy]);

    const renderGridItem = useCallback(({ item, index }) => (
        <AnimatedCard
            animation="scale"
            delay={Math.min(240, (index % 12) * 45)}
            style={{ flex: 1, marginHorizontal: 6, marginBottom: 14 }}
            onPress={() => handleItemPress(item, activeTab)}
        >
            <GridItem item={item} theme={theme} />
        </AnimatedCard>
    ), [theme, activeTab]);

    const renderHorizontalItem = (type) => ({ item }) => (
        <TouchableOpacity
            style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
            activeOpacity={0.85}
            onPress={() => handleItemPress(item, type)}
        >
            <View style={styles.horizontalPosterWrap}>
                <HorizontalPoster item={item} theme={theme} />
                {item.imdbRating ? (
                    <View style={[styles.ratingBadge, styles.ratingBadgeSmall]}>
                        <Ionicons name="star" size={7} color={theme.colors.gold} />
                        <Text style={[styles.ratingText, { color: theme.colors.gold, fontSize: 9 }]}>{item.imdbRating}</Text>
                    </View>
                ) : null}
            </View>
            <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={2}>
                {item.name}
            </Text>
        </TouchableOpacity>
    );

    const isSearching = query.trim().length > 0;
    const hasSearchResults = searchMovies.length > 0 || searchSeries.length > 0 || searchProviderPosts.length > 0;

    const renderFooter = () => {
        if (!isFetching) return <View style={{ height: 40 }} />;
        return (
            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
            </View>
        );
    };

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1 }}
            >
                <View style={styles.header}>
                    <Text style={[styles.headline, { color: theme.colors.text }]}>Discover</Text>

                    <TouchableOpacity
                        activeOpacity={1}
                        onPress={() => searchInputRef.current?.focus()}
                        onFocus={() => setIsSearchFocused(true)}
                        onBlur={() => setIsSearchFocused(false)}
                        style={[
                            styles.searchBar,
                            {
                                backgroundColor: isSearchFocused ? 'rgba(18, 22, 36, 0.85)' : theme.colors.glassBackground,
                                borderColor: isSearchFocused ? theme.colors.primary : theme.colors.glassBorder,
                                borderWidth: isSearchFocused ? 1.5 : 1.2,
                                shadowColor: theme.colors.glassShadow,
                                shadowOffset: { width: 0, height: 4 },
                                shadowOpacity: 0.15,
                                shadowRadius: 8,
                                elevation: 3,
                            },
                        ]}
                    >
                        <Ionicons name="search" size={18} color={theme.colors.textSecondary} style={{ marginRight: 8 }} />
                        <TextInput
                            ref={searchInputRef}
                            style={[styles.searchInput, { color: theme.colors.text }]}
                            placeholder="Search titles, actors, genres..."
                            placeholderTextColor={theme.colors.textSecondary}
                            value={query}
                            onChangeText={setQuery}
                            onFocus={() => setIsSearchFocused(true)}
                            onBlur={() => setIsSearchFocused(false)}
                        />
                        {query.length > 0 && (
                            <TouchableOpacity onPress={() => setQuery('')} focusable={false}>
                                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
                            </TouchableOpacity>
                        )}
                    </TouchableOpacity>

                    {!isSearching && (
                        <View style={styles.typeChipRow}>
                            {['movie', 'series'].map((tab) => (
                                <TouchableOpacity
                                    key={tab}
                                    style={[
                                        styles.typeChip,
                                        {
                                            borderColor: activeTab === tab ? theme.colors.primary : theme.colors.border,
                                            backgroundColor: activeTab === tab ? theme.colors.primaryLight : theme.colors.surface,
                                        },
                                    ]}
                                    onPress={() => { activeTabRef.current = tab; activeGenreRef.current = 'Popular'; setActiveTab(tab); setActiveGenre('Popular'); }}
                                >
                                    <Ionicons
                                        name={tab === 'movie' ? 'film-outline' : 'tv-outline'}
                                        size={14}
                                        color={activeTab === tab ? theme.colors.primary : theme.colors.textSecondary}
                                        style={{ marginRight: 4 }}
                                    />
                                    <Text
                                        style={[
                                            styles.typeChipText,
                                            { color: activeTab === tab ? theme.colors.primary : theme.colors.textSecondary },
                                        ]}
                                    >
                                        {tab === 'movie' ? 'Movies' : 'Series'}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                </View>

                {!isSearching && (
                    <View style={{ marginBottom: 4 }}>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 4, gap: 8 }}>
                            <TouchableOpacity
                                style={[
                                    styles.typeChip,
                                    {
                                        borderColor: selectedSource === 'cinemeta' ? theme.colors.primary : theme.colors.border,
                                        backgroundColor: selectedSource === 'cinemeta' ? theme.colors.primaryLight : theme.colors.surface,
                                    }
                                ]}
                                onPress={() => {
                                    if (selectedSource !== 'cinemeta') {
                                        setSelectedSource('cinemeta');
                                        setActiveGenre('Default');
                                    }
                                }}
                            >
                                <Ionicons name="sparkles" size={13} color={selectedSource === 'cinemeta' ? theme.colors.primary : theme.colors.textSecondary} style={{ marginRight: 4 }} />
                                <Text style={[styles.typeChipText, { color: selectedSource === 'cinemeta' ? theme.colors.primary : theme.colors.textSecondary }]}>
                                    All (Cinemeta)
                                </Text>
                            </TouchableOpacity>
                            {(providers || []).filter(p => !extensionManager.isProviderDisabled(p.value)).map(p => (
                                <TouchableOpacity
                                    key={p.value}
                                    style={[
                                        styles.typeChip,
                                        {
                                            borderColor: selectedSource === p.value ? theme.colors.primary : theme.colors.border,
                                            backgroundColor: selectedSource === p.value ? theme.colors.primaryLight : theme.colors.surface,
                                        }
                                    ]}
                                    onPress={() => {
                                        if (selectedSource !== p.value) {
                                            setSelectedSource(p.value);
                                        }
                                    }}
                                >
                                    <Ionicons name="film-outline" size={13} color={selectedSource === p.value ? theme.colors.primary : theme.colors.textSecondary} style={{ marginRight: 4 }} />
                                    <Text style={[styles.typeChipText, { color: selectedSource === p.value ? theme.colors.primary : theme.colors.textSecondary }]}>
                                        {p.display_name || p.value}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                )}

                {!isSearching && (
                    <View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.genreTabs}>
                            {genresList.map((genre) => (
                                <TouchableOpacity
                                    key={genre}
                                    style={[
                                        styles.genreTab,
                                        { borderBottomColor: activeGenre === genre ? theme.colors.primary : 'transparent' }
                                    ]}
                                    onPress={() => { activeGenreRef.current = genre; setActiveGenre(genre); }}
                                >
                                    <Text style={[
                                        styles.genreTabText,
                                        { color: activeGenre === genre ? theme.colors.text : theme.colors.textSecondary, fontWeight: activeGenre === genre ? '800' : '600' }
                                    ]}>
                                        {genre}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                )}

                {isSearching ? (
                    isFetching && !hasSearchResults ? (
                        <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginTop: 40 }} />
                    ) : hasSearchResults ? (
                        <ScrollView contentContainerStyle={{ paddingBottom: 100 }} keyboardShouldPersistTaps="handled">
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
                                        renderItem={renderHorizontalItem('movie')}
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.horizontalList}
                                        keyboardShouldPersistTaps="handled"
                                    />
                                </View>
                            )}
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
                                        renderItem={renderHorizontalItem('series')}
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.horizontalList}
                                        keyboardShouldPersistTaps="handled"
                                    />
                                </View>
                            )}
                            {searchProviderPosts.length > 0 && (
                                <View style={styles.sectionContainer}>
                                    <View style={styles.sectionHeader}>
                                        <Ionicons name="globe-outline" size={18} color={theme.colors.primary} style={{ marginRight: 6 }} />
                                        <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Direct Provider Releases</Text>
                                    </View>
                                    <FlatList
                                        horizontal
                                        data={searchProviderPosts}
                                        keyExtractor={(item, idx) => `${item.provider}-${item.link || item.id || idx}`}
                                        renderItem={({ item }) => (
                                            <TouchableOpacity
                                                style={[styles.horizontalCard, { shadowColor: theme.colors.cardShadow }]}
                                                activeOpacity={0.85}
                                                onPress={() => handleItemPress(item, 'movie')}
                                            >
                                                <View style={styles.horizontalPosterWrap}>
                                                    <HorizontalPoster item={{ poster: item.poster || item.image, name: item.title || item.name }} theme={theme} />
                                                    {item.provider && (
                                                        <View style={[styles.ratingBadge, styles.ratingBadgeSmall, { backgroundColor: 'rgba(99, 102, 241, 0.9)' }]}>
                                                            <Text style={{ color: '#fff', fontSize: 8, fontWeight: '800' }}>{item.provider.toUpperCase()}</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={[styles.horizontalTitle, { color: theme.colors.text }]} numberOfLines={2}>
                                                    {item.title || item.name}
                                                </Text>
                                            </TouchableOpacity>
                                        )}
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.horizontalList}
                                        keyboardShouldPersistTaps="handled"
                                    />
                                </View>
                            )}
                        </ScrollView>
                    ) : (
                        <View style={styles.emptyState}>
                            <Ionicons name="search-outline" size={40} color={theme.colors.textSecondary} />
                            <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No results found</Text>
                            <Text style={[styles.emptySubtitle, { color: theme.colors.textSecondary }]}>
                                Try another title or a shorter keyword.
                            </Text>
                        </View>
                    )
                ) : (
                    <FlashList
                        key="discover-grid-list"
                        data={sortedCatalogData}
                        keyExtractor={(item, index) => `${item.id}-${index}`}
                        renderItem={renderGridItem}
                        numColumns={3}
                        estimatedItemSize={210}
                        contentContainerStyle={styles.listContainer}
                        onEndReached={handleLoadMore}
                        onEndReachedThreshold={0.5}
                        ListFooterComponent={renderFooter}
                        keyboardShouldPersistTaps="handled"
                        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={theme.colors.primary} />}
                        ListHeaderComponent={
                            <>
                                {renderHeroBanner()}
                                {continueList && continueList.length > 0 && (
                                    <View style={{ marginTop: 12, marginBottom: 16 }}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                            <Text style={[styles.cwSectionTitle, { color: theme.colors.text }]}>Continue Watching</Text>
                                            <TouchableOpacity onPress={() => { /* TODO: navigate to See All */ }}>
                                                <Text style={{ color: theme.colors.primary, fontWeight: '700', fontSize: 13 }}>SEE ALL ›</Text>
                                            </TouchableOpacity>
                                        </View>
                                        <FlatList
                                            data={continueList}
                                            horizontal
                                            keyExtractor={(i) => i.id}
                                            showsHorizontalScrollIndicator={false}
                                            contentContainerStyle={{ paddingRight: 4 }}
                                            keyboardShouldPersistTaps="handled"
                                            renderItem={({ item }) => {
                                                const progress = item.duration > 0 ? Math.min(1, item.position / item.duration) : 0;
                                                return (
                                                    <CWCard
                                                        item={item}
                                                        progress={progress}
                                                        navigation={navigation}
                                                        theme={theme}
                                                        onShowMenu={(selected) => setSelectedCwItem(selected)}
                                                    />
                                                );
                                            }}
                                        />
                                    </View>
                                )}
                                <View style={[styles.sectionHeader, { paddingHorizontal: 0, marginTop: (activeGenre !== 'Default' && activeGenre !== 'Popular') ? 12 : 4, marginBottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
                                    <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
                                        {activeGenre === 'Default' || activeGenre === 'Popular'
                                            ? (activeTab === 'movie' ? '🔥 Popular Movies' : '🔥 Popular Series')
                                            : `${activeGenre} ${activeTab === 'movie' ? 'Movies' : 'Series'}`
                                        }
                                    </Text>
                                    <TouchableOpacity
                                        style={[styles.filterButton, { backgroundColor: theme.colors.cardBackgroundAlt }]}
                                        onPress={() => setIsFilterModalVisible(true)}
                                    >
                                        <Ionicons name="options-outline" size={16} color={theme.colors.text} style={{ marginRight: 4 }} />
                                        <Text style={[styles.filterButtonText, { color: theme.colors.text }]}>Sort & Filter</Text>
                                    </TouchableOpacity>
                                </View>
                            </>
                        }
                    />
                )}
            </KeyboardAvoidingView>
            {renderFilterModal()}
            {renderCwMenuModal()}
        </SafeAreaView>
    );

    function renderCwMenuModal() {
        if (!selectedCwItem) return null;

        const isSeries = selectedCwItem.id.split(':').length > 1;

        return (
            <Modal
                visible={!!selectedCwItem}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedCwItem(null)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setSelectedCwItem(null)}
                >
                    <View style={[styles.modalContent, { backgroundColor: theme.colors.surfaceGlass || theme.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: 1, borderColor: theme.colors.border }]}>
                        {/* Drag Handle */}
                        <View style={[styles.modalHandle, { backgroundColor: theme.colors.border }]} />

                        {/* Title Info */}
                        <Text style={[styles.modalTitle, { color: theme.colors.text, textAlign: 'left', fontSize: 18, marginBottom: 4 }]} numberOfLines={1}>
                            {selectedCwItem.title}
                        </Text>
                        <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary, marginTop: 4, marginBottom: 15 }]}>
                            {isSeries ? 'Series Episode Progress' : 'Movie Progress'}
                        </Text>

                        {/* Options */}
                        <TouchableOpacity
                            style={[styles.cwMenuOption, { borderBottomColor: theme.colors.border }]}
                            onPress={() => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                const parts = item.id.split(':');
                                const isSeriesVal = parts.length > 1;
                                const metaId = parts[0];
                                navigation.navigate('MovieDetails', {
                                    item: { id: metaId, name: item.title, poster: item.poster, background: item.background },
                                    type: isSeriesVal ? 'series' : 'movie'
                                });
                            }}
                        >
                            <Ionicons name="information-circle-outline" size={20} color={theme.colors.text} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.text }]}>View Details / Episodes List</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.cwMenuOption, { borderBottomColor: theme.colors.border }]}
                            onPress={() => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                navigation.navigate('Player', {
                                    url: item.url,
                                    title: item.title,
                                    mediaTitle: item.title,
                                    poster: item.poster,
                                    background: item.background || item.poster,
                                    startTime: item.position,
                                    id: item.id
                                });
                            }}
                        >
                            <Ionicons name="play-outline" size={20} color={theme.colors.primary} style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: theme.colors.primary, fontWeight: '700' }]}>Play / Resume</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.cwMenuOption}
                            onPress={async () => {
                                const item = selectedCwItem;
                                setSelectedCwItem(null);
                                try {
                                    await ContinueWatching.removeContinueItem(item.id);
                                } catch (e) {
                                    console.error('Failed to remove item:', e);
                                }
                            }}
                        >
                            <Ionicons name="trash-outline" size={20} color="#ff4d4d" style={{ marginRight: 12 }} />
                            <Text style={[styles.cwMenuOptionText, { color: '#ff4d4d' }]}>Remove from Continue Watching</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </Modal>
        );
    }

    function renderFilterModal() {
        return (
            <Modal
                visible={isFilterModalVisible}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setIsFilterModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setIsFilterModalVisible(false)}
                >
                    <View style={[styles.modalContent, { backgroundColor: theme.colors.surface }]}>
                        {/* Drag indicator handle */}
                        <View style={[styles.modalHandle, { backgroundColor: theme.colors.border }]} />

                        <Text style={[styles.modalTitle, { color: theme.colors.text }]}>Sort & Filter</Text>

                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
                            {/* Sort Options */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>RELEASE TIME</Text>
                            <View style={styles.sortOptionsRow}>
                                {[
                                    { label: 'Popular', value: 'Default' },
                                    { label: 'Newest First', value: 'Newest' },
                                    { label: 'Oldest First', value: 'Oldest' }
                                ].map((opt) => (
                                    <TouchableOpacity
                                        key={opt.value}
                                        style={[
                                            styles.sortOptionChip,
                                            {
                                                borderColor: sortBy === opt.value ? theme.colors.primary : theme.colors.border,
                                                backgroundColor: sortBy === opt.value ? theme.colors.primaryLight : 'transparent'
                                            }
                                        ]}
                                        onPress={() => setSortBy(opt.value)}
                                    >
                                        <Text style={[
                                            styles.sortOptionChipText,
                                            { color: sortBy === opt.value ? theme.colors.primary : theme.colors.textSecondary }
                                        ]}>
                                            {opt.label}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            <View style={[styles.modalSeparator, { backgroundColor: theme.colors.border }]} />

                            {/* Genres List */}
                            <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>GENRES</Text>
                            {genresList.map((g) => (
                                <TouchableOpacity
                                    key={g}
                                    style={styles.genreOptionRow}
                                    onPress={() => {
                                        activeGenreRef.current = g;
                                        setActiveGenre(g);
                                        setIsFilterModalVisible(false);
                                    }}
                                >
                                    <Text style={[
                                        styles.genreOptionText,
                                        {
                                            color: activeGenre === g ? theme.colors.primary : theme.colors.text,
                                            fontWeight: activeGenre === g ? '800' : '500'
                                        }
                                    ]}>
                                        {g}
                                    </Text>
                                    {activeGenre === g && (
                                        <Ionicons name="checkmark" size={18} color={theme.colors.primary} />
                                    )}
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                </TouchableOpacity>
            </Modal>
        );
    }
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 12,
        gap: 10,
    },
    headline: {
        fontSize: 34,
        fontWeight: '800',
        letterSpacing: -1,
    },
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 16,
        borderWidth: 1,
        paddingHorizontal: 16,
        height: 50,
    },
    searchInput: { flex: 1, fontSize: 15 },
    typeChip: {
        borderWidth: 1,
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 10,
        marginRight: 10,
        flexDirection: 'row',
        alignItems: 'center',
    },
    typeChipRow: { flexDirection: 'row' },
    typeChipText: { fontSize: 13, fontWeight: '700' },
    // Genre Tabs
    genreTabs: { paddingHorizontal: 16, paddingBottom: 12 },
    genreTab: { backgroundColor: 'transparent', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, marginRight: 8 },
    genreTabText: { fontSize: 14, fontWeight: '600' },
    // Hero Banner
    heroBanner: {
        width: '100%',
        height: HERO_HEIGHT,
        borderRadius: 20,
        overflow: 'hidden',
        marginBottom: 16,
    },
    heroImage: {
        width: '100%',
        height: '100%',
        position: 'absolute',
    },
    heroImageSkeleton: {
        backgroundColor: '#0A0D14',
    },
    heroGradient: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: '70%',
    },
    heroContent: {
        position: 'absolute',
        bottom: 16,
        left: 16,
        right: 16,
    },
    heroTitleLogo: {
        width: 260,
        height: 90,
        resizeMode: 'contain',
        alignSelf: 'flex-start',
        marginBottom: 10,
    },
    heroTitle: {
        color: '#fff',
        fontSize: 24,
        fontWeight: '800',
        textShadowColor: 'rgba(0,0,0,0.6)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
        marginBottom: 6,
    },
    heroMeta: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    heroPill: {
        backgroundColor: 'rgba(255,255,255,0.2)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
    },
    heroPillText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    ratingPill: { backgroundColor: 'rgba(0,0,0,0.4)' },
    heroButton: {
        backgroundColor: '#2563EB',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        paddingHorizontal: 24,
        borderRadius: 14,
        alignSelf: 'flex-start',
        gap: 6,
    },
    heroButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
    // Grid
    listContainer: { paddingHorizontal: 16, paddingBottom: 100 },
    row: { justifyContent: 'space-between' },
    card: {
        width: '31.5%',
        marginBottom: 14,
        borderRadius: 16,
        overflow: 'hidden',
        position: 'relative',
        elevation: 8,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
    },
    poster: {
        width: '100%',
        aspectRatio: 2 / 3,
        borderRadius: 16,
    },
    posterFallback: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    posterSkeleton: {
    },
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
        paddingHorizontal: 8,
        paddingTop: 24,
        paddingBottom: 10,
        borderBottomLeftRadius: 16,
        borderBottomRightRadius: 16,
    },
    posterTitle: {
        fontSize: 12,
        color: '#fff',
        fontWeight: '700',
        lineHeight: 14,
    },
    posterYear: {
        fontSize: 10,
        color: 'rgba(255,255,255,0.7)',
        marginTop: 2,
    },
    ratingBadge: {
        position: 'absolute',
        top: 6,
        right: 6,
        backgroundColor: 'rgba(0,0,0,0.65)',
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        zIndex: 2,
    },
    ratingBadgeSmall: { top: 4, right: 4 },
    ratingText: { fontSize: 10, fontWeight: '700' },
    // Sections
    sectionContainer: { marginBottom: 20 },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        marginBottom: 10,
    },
    sectionTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
    horizontalList: { paddingHorizontal: 16, gap: 12 },
    horizontalCard: { width: 122 },
    horizontalPosterWrap: { position: 'relative' },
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
        marginTop: 8,
        fontSize: 13,
        fontWeight: '600',
        lineHeight: 16,
    },
    emptyState: {
        marginTop: 56,
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    emptyTitle: { marginTop: 12, fontSize: 18, fontWeight: '700' },
    emptySubtitle: { marginTop: 6, textAlign: 'center', fontSize: 13 },
    // Continue Watching
    cwSectionTitle: { fontSize: 20, fontWeight: '800' },
    cwCard: {
        width: 130,
        marginRight: 12,
        borderRadius: 16,
        overflow: 'hidden',
    },
    cwPoster: { width: '100%', height: 180 },
    cwPosterFallback: {
        justifyContent: 'center',
        alignItems: 'center',
        padding: 8,
        gap: 8,
    },
    cwFallbackText: { fontSize: 11, fontWeight: '600', textAlign: 'center' },
    cwGradient: {
        position: 'absolute', bottom: 0, left: 0, right: 0, height: 80,
    },
    cwProgressTrack: {
        position: 'absolute', bottom: 22, left: 0, right: 0, height: 4,
        backgroundColor: 'rgba(255,255,255,0.25)',
    },
    cwProgressFill: { height: '100%', borderRadius: 999 },
    cwTitle: {
        color: '#fff', fontSize: 12, fontWeight: '700',
        paddingHorizontal: 6, paddingVertical: 4, height: 22,
        backgroundColor: 'rgba(0,0,0,0.7)',
    },
    filterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        gap: 4,
    },
    filterButtonText: {
        fontSize: 12,
        fontWeight: '700',
    },
    // Modal / Bottom Sheet
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 10,
        height: '65%',
    },
    modalHandle: {
        width: 40,
        height: 5,
        borderRadius: 3,
        alignSelf: 'center',
        marginBottom: 16,
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: '800',
        marginBottom: 20,
        textAlign: 'center',
    },
    modalSectionTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1,
        marginBottom: 12,
        marginTop: 6,
    },
    sortOptionsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 12,
    },
    sortOptionChip: {
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    sortOptionChipText: {
        fontSize: 12,
        fontWeight: '700',
    },
    modalSeparator: {
        height: 1,
        marginVertical: 16,
    },
    genreOptionRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: 0.5,
        borderBottomColor: 'rgba(148, 163, 184, 0.08)',
    },
    genreOptionText: {
        fontSize: 15,
    },
    cwCardContainer: {
        position: 'relative',
        marginRight: 12,
    },
    cwMenuButton: {
        position: 'absolute',
        top: 8,
        right: 8,
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: 'rgba(10, 13, 20, 0.75)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 20,
        elevation: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
        shadowRadius: 3,
    },
    cwMenuOption: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 15,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    cwMenuOptionText: {
        fontSize: 15,
        fontWeight: '600',
    },
});

export default DiscoverScreen;
