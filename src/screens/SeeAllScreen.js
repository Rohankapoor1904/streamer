import React, { useEffect, useState, useCallback, memo } from 'react';
import {
    ActivityIndicator,
    DeviceEventEmitter,
    Dimensions,
    Modal,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect } from '@react-navigation/native';
import ContinueWatching, { CONTINUE_WATCHING_CHANGED_EVENT } from '../utils/continueWatching';
import { useTheme } from '../context/ThemeContext';
import { useDownloadApp } from '../context/DownloadContext';
import { darkTheme, lightTheme } from '../styles/theme';
import EmptyState from '../components/EmptyState';
import AnimatedCard from '../components/AnimatedCard';
import { getOptimizedImageUrl } from '../utils/cinemeta';

const SeeAllCard = memo(({ item, navigation, theme, onShowMenu }) => {
    const [imgError, setImgError] = useState(false);
    const [isResuming, setIsResuming] = useState(false);

    const rawPoster = React.useMemo(() => {
        if (item.poster) return item.poster;
        if (item.background) return item.background;
        const match = String(item.id || '').match(/(tt\d+)/);
        return match ? `https://images.metahub.space/poster/small/${match[1]}/img` : '';
    }, [item.poster, item.background, item.id]);

    const securePoster = React.useMemo(() => {
        if (!rawPoster) return '';
        const secure = /^http:\/\//i.test(rawPoster) ? rawPoster.replace(/^http:\/\//i, 'https://') : rawPoster;
        return getOptimizedImageUrl(secure, 'poster');
    }, [rawPoster]);

    const hasPoster = !!securePoster && !imgError;
    const progress = item.duration > 0 ? Math.min(1, item.position / item.duration) : 0;

    return (
        <View style={styles.cardWrapper}>
            <AnimatedCard
                style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }]}
                onPress={() => {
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

                    if (typeof ContinueWatching?.resumeContinueWatchingItem === 'function') {
                        if (isResuming) return;
                        setIsResuming(true);
                        ContinueWatching.resumeContinueWatchingItem(resumeItem, navigation, {
                            onLoadingChange: (loading) => setIsResuming(loading),
                            onError: () => {
                                setIsResuming(false);
                                navigation.navigate('Player', resumeItem);
                            },
                        });
                    } else {
                        navigation.navigate('Player', resumeItem);
                    }
                }}
            >
                <View style={[styles.posterWrap, { backgroundColor: theme.colors.skeletonBase }]}>
                    {hasPoster ? (
                        <Image
                            source={{ uri: securePoster }}
                            recyclingKey={securePoster}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={200}
                            onError={() => setImgError(true)}
                        />
                    ) : (
                        <View style={[StyleSheet.absoluteFill, styles.posterFallback]}>
                            <Ionicons name="film-outline" size={28} color={theme.colors.textTertiary} />
                            <Text style={[styles.fallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>
                                {item.title || 'Video'}
                            </Text>
                        </View>
                    )}
                    {isResuming && (
                        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', zIndex: 10 }]}>
                            <ActivityIndicator size="small" color="#fff" />
                        </View>
                    )}
                    <LinearGradient
                        colors={theme.colors.posterScrimGradient}
                        style={styles.gradientOverlay}
                    />
                    {progress > 0 && (
                        <View style={styles.progressTrack}>
                            <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: theme.colors.primary }]} />
                        </View>
                    )}
                </View>
                <View style={styles.cardFooter}>
                    <Text style={[styles.itemTitle, { color: theme.colors.text }]} numberOfLines={2}>
                        {item.title || 'Untitled'}
                    </Text>
                </View>
            </AnimatedCard>

            <TouchableOpacity
                style={styles.menuButton}
                activeOpacity={0.7}
                onPress={() => onShowMenu(item)}
            >
                <Ionicons name="ellipsis-vertical" size={15} color="#fff" />
            </TouchableOpacity>
        </View>
    );
});

const SeeAllScreen = ({ navigation }) => {
    const { settings } = useDownloadApp() || {};
    const { theme: contextTheme } = useTheme();
    const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;

    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedItem, setSelectedItem] = useState(null);

    const refreshList = useCallback(async () => {
        try {
            const list = await ContinueWatching.getContinueList();
            setItems(Array.isArray(list) ? list : []);
        } catch (_) {
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            void refreshList();
        }, [refreshList])
    );

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(CONTINUE_WATCHING_CHANGED_EVENT, () => {
            void refreshList();
        });
        return () => sub.remove();
    }, [refreshList]);

    const renderItem = useCallback(({ item }) => (
        <SeeAllCard
            item={item}
            navigation={navigation}
            theme={theme}
            onShowMenu={(selected) => setSelectedItem(selected)}
        />
    ), [navigation, theme]);

    return (
        <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['bottom', 'left', 'right']}>
            {loading ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={theme.colors.primary} />
                </View>
            ) : items.length === 0 ? (
                <EmptyState
                    icon="time-outline"
                    title="No Continue Watching items"
                    subtitle="Movies or series you start watching will show up here."
                    colors={theme.colors}
                />
            ) : (
                <FlashList
                    key="see-all-grid-list"
                    data={items}
                    keyExtractor={(item) => item.id || item.title}
                    renderItem={renderItem}
                    numColumns={3}
                    estimatedItemSize={210}
                    drawDistance={Math.round(Dimensions.get('window').height * 0.8)}
                    contentContainerStyle={styles.listContainer}
                />
            )}

            {renderCwMenuModal()}
        </SafeAreaView>
    );

    function renderCwMenuModal() {
        if (!selectedItem) return null;

        const isSeries = selectedItem?.mediaType ? selectedItem.mediaType === 'series' : selectedItem.id.split(':').length > 1;

        return (
            <Modal
                visible={!!selectedItem}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedItem(null)}
            >
                <TouchableOpacity
                    style={[styles.modalOverlay, { backgroundColor: theme.colors.modalOverlay }]}
                    activeOpacity={1}
                    onPress={() => setSelectedItem(null)}
                >
                    <View style={[
                        styles.modalContent,
                        {
                            backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surface,
                            borderTopLeftRadius: 24,
                            borderTopRightRadius: 24,
                            borderLeftWidth: 1,
                            borderRightWidth: 1,
                            borderTopWidth: 1,
                            borderColor: theme.colors.glassBorder,
                        },
                        theme.shadows?.elevated,
                    ]}>
                        <View style={[styles.modalHandle, { backgroundColor: theme.colors.borderStrong }]} />

                        <Text style={[styles.modalTitle, { color: theme.colors.text }]} numberOfLines={1}>
                            {selectedItem.title}
                        </Text>
                        <Text style={[styles.modalSectionTitle, { color: theme.colors.textSecondary }]}>
                            {isSeries ? 'Series Episode Progress' : 'Movie Progress'}
                        </Text>

                        <TouchableOpacity
                            style={[styles.menuOption, { borderBottomColor: theme.colors.border }]}
                            onPress={() => {
                                const item = selectedItem;
                                setSelectedItem(null);
                                if (!item) return;
                                const parts = String(item.id || '').split(':');
                                const isSeriesVal = item?.mediaType ? item.mediaType === 'series' : parts.length > 1;
                                const metaId = parts[0];
                                navigation.navigate('MovieDetails', {
                                    item: { id: metaId, name: item.title, poster: item.poster, background: item.background },
                                    type: isSeriesVal ? 'series' : 'movie',
                                });
                            }}
                        >
                            <Ionicons name="information-circle-outline" size={20} color={theme.colors.text} style={{ marginRight: 12 }} />
                            <Text style={[styles.menuOptionText, { color: theme.colors.text }]}>{isSeries ? 'View Details / Episodes List' : 'View Details'}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.menuOption, { borderBottomColor: theme.colors.border }]}
                            onPress={() => {
                                const item = selectedItem;
                                setSelectedItem(null);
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
                                navigation.navigate('Player', {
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
                                });
                            }}
                        >
                            <Ionicons name="play-outline" size={20} color={theme.colors.primary} style={{ marginRight: 12 }} />
                            <Text style={[styles.menuOptionText, { color: theme.colors.primary, fontWeight: '700' }]}>Play / Resume</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.menuOption}
                            onPress={async () => {
                                const item = selectedItem;
                                setSelectedItem(null);
                                try {
                                    await ContinueWatching.removeContinueItem(item.id, item.season, item.episode);
                                } catch (e) {
                                    console.error('Failed to remove item:', e);
                                }
                            }}
                        >
                            <Ionicons name="trash-outline" size={20} color="#ff4d4d" style={{ marginRight: 12 }} />
                            <Text style={[styles.menuOptionText, { color: '#ff4d4d' }]}>Remove from Continue Watching</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </Modal>
        );
    }
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    listContainer: {
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 100,
    },
    cardWrapper: {
        flex: 1,
        marginHorizontal: 4,
        marginBottom: 16,
        position: 'relative',
    },
    card: {
        borderRadius: 16,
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
    posterWrap: {
        width: '100%',
        aspectRatio: 2 / 3,
        position: 'relative',
    },
    posterFallback: {
        alignItems: 'center',
        justifyContent: 'center',
        padding: 8,
        gap: 6,
    },
    fallbackText: {
        fontSize: 10,
        fontWeight: '600',
        textAlign: 'center',
    },
    gradientOverlay: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 60,
    },
    progressTrack: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 4,
        backgroundColor: 'rgba(255,255,255,0.25)',
    },
    progressFill: {
        height: '100%',
    },
    cardFooter: {
        padding: 8,
    },
    itemTitle: {
        fontSize: 12,
        fontWeight: '700',
        lineHeight: 15,
    },
    menuButton: {
        position: 'absolute',
        top: 6,
        right: 6,
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: 'rgba(10, 13, 20, 0.75)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 20,
        elevation: 5,
    },
    modalOverlay: {        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 30,
    },
    modalHandle: {
        width: 40,
        height: 5,
        borderRadius: 3,
        alignSelf: 'center',
        marginBottom: 16,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 4,
    },
    modalSectionTitle: {
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.5,
        marginBottom: 15,
    },
    menuOption: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 15,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    menuOptionText: {
        fontSize: 15,
        fontWeight: '600',
    },
});

export default SeeAllScreen;