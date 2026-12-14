import React, { useMemo, useState, useCallback, memo, useRef } from 'react';
import {
  Alert,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  UIManager,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDownloadApp, useDownloadData } from '../context/DownloadContext';
import AmbientGlow from '../components/AmbientGlow';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import SegmentedControl from '../components/SegmentedControl';
import EmptyState from '../components/EmptyState';
import AnimatedCard from '../components/AnimatedCard';

// Enable LayoutAnimation on Android
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const LibraryGridItem = memo(({ item, theme, navigation, onRemove }) => {
  const [imgError, setImgError] = useState(false);
  const rawUri = item.poster || item.background || null;
  const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;
  const isSeries = item.type === 'series';

  const handleLongPress = useCallback(() => {
    if (!onRemove) return;
    Alert.alert(
      'Remove Bookmark',
      `Remove "${item.name || 'this title'}" from your saved library?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => onRemove(item) },
      ]
    );
  }, [item, onRemove]);

  return (
    <AnimatedCard
      style={[
        styles.likedCard,
        {
          backgroundColor: theme.colors.cardBackground,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      activeOpacity={0.85}
      onPress={() => navigation.navigate('Discover', { screen: 'MovieDetails', params: { item, type: item.type || 'movie' } })}
      onLongPress={handleLongPress}
      delayLongPress={450}
    >
      <View style={styles.poster}>
        <View style={[StyleSheet.absoluteFill, styles.posterSkeleton, { backgroundColor: theme.colors.skeletonBase }]} />
        {secureUri && !imgError ? (
          <Image
            source={{ uri: secureUri }}
            recyclingKey={secureUri}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={250}
            onError={() => setImgError(true)}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.posterFallback]}>
            <Ionicons name="film-outline" size={28} color={theme.colors.textTertiary} />
            <Text style={[styles.posterFallbackText, { color: theme.colors.textSecondary }]} numberOfLines={2}>
              {item.name || ''}
            </Text>
          </View>
        )}
      </View>

      {/* IMDb Rating Badge */}
      {Boolean(item.imdbRating) && (
        <View style={[styles.ratingBadge, { backgroundColor: theme.colors.glassBackgroundStrong, borderColor: theme.colors.goldBorder }]}>
          <Ionicons name="star" size={8} color={theme.colors.gold || '#F59E0B'} />
          <Text style={[styles.ratingText, { color: theme.colors.gold || '#F59E0B' }]}>{item.imdbRating}</Text>
        </View>
      )}

      {/* Media Type Badge */}
      <View style={[styles.typeBadge, {
        backgroundColor: isSeries ? 'rgba(17, 12, 4, 0.72)' : 'rgba(10, 12, 18, 0.72)',
        borderColor: isSeries ? theme.colors.goldBorder : 'rgba(255, 255, 255, 0.18)',
        borderWidth: 1,
      }]}>
        <Text style={[styles.typeBadgeText, { color: isSeries ? theme.colors.gold : '#fff' }]}>{isSeries ? 'Series' : 'Movie'}</Text>
      </View>

      {/* Title & Metadata Bottom Fade */}
      <LinearGradient
        colors={theme.colors.posterScrimGradient}
        style={styles.posterOverlay}
      >
        <Text style={styles.posterTitle} numberOfLines={2}>
          {item.name || ''}
        </Text>
        {Boolean(item.year) && <Text style={styles.posterYear}>{item.year}</Text>}
      </LinearGradient>
    </AnimatedCard>
  );
});

export default function LibraryScreen() {
  const { downloads = [] } = useDownloadData();
  const {
    clearCompleted = () => {},
    cancelDownload = () => {},
    saveFileToMediaLibrary,
    settings = {},
    likedItems = [],
    toggleLikeItem,
  } = useDownloadApp() || {};
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const navigation = useNavigation();

  const [activeSegment, setActiveSegment] = useState('liked'); // 'liked' or 'downloaded'
  const [searchQuery, setSearchQuery] = useState('');
  const [likedFilter, setLikedFilter] = useState('all'); // 'all', 'movie', 'series'
  const [downloadFilter, setDownloadFilter] = useState('all'); // 'all', 'video', 'clip'
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const segmentAnim = useRef(new Animated.Value(1)).current;
  const segmentDirRef = useRef(1);
  const filterFadeAnim = useRef(new Animated.Value(1)).current;

  const triggerFilterFade = useCallback(() => {
    filterFadeAnim.setValue(0);
    Animated.timing(filterFadeAnim, {
      toValue: 1,
      duration: 170,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [filterFadeAnim]);

  const switchSegment = useCallback((seg) => {
    if (seg === activeSegment) return;
    segmentDirRef.current = seg === 'downloaded' ? 1 : -1;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setActiveSegment(seg);
    segmentAnim.setValue(0);
    Animated.timing(segmentAnim, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeSegment, segmentAnim]);

  const changeLikedFilter = useCallback((f) => {
    if (f === likedFilter) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setLikedFilter(f);
    triggerFilterFade();
  }, [likedFilter, triggerFilterFade]);

  const changeDownloadFilter = useCallback((f) => {
    if (f === downloadFilter) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setDownloadFilter(f);
    triggerFilterFade();
  }, [downloadFilter, triggerFilterFade]);

  const completedDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status === 'Completed'),
    [downloads]
  );

  const safeLikedItems = useMemo(
    () => (likedItems || []).filter((item) => item && item.id),
    [likedItems]
  );

  // Filtered Liked Items
  const filteredLikedItems = useMemo(() => {
    return safeLikedItems.filter((item) => {
      const matchesType =
        likedFilter === 'all' ||
        (likedFilter === 'movie' && (item.type === 'movie' || !item.type)) ||
        (likedFilter === 'series' && item.type === 'series');
      if (!matchesType) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      const title = (item.name || item.title || '').toLowerCase();
      return title.includes(q);
    });
  }, [safeLikedItems, likedFilter, searchQuery]);

  // Filtered Completed Downloads
  const filteredDownloads = useMemo(() => {
    return completedDownloads.filter((item) => {
      const isClip = Boolean(item.isClip);
      const matchesType =
        downloadFilter === 'all' ||
        (downloadFilter === 'video' && !isClip) ||
        (downloadFilter === 'clip' && isClip);
      if (!matchesType) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      const name = (item.filename || item.title || '').toLowerCase();
      return name.includes(q);
    });
  }, [completedDownloads, downloadFilter, searchQuery]);

  const handleClearCompletedPrompt = useCallback(() => {
    Alert.alert(
      'Clear Completed Downloads',
      'Remove all completed downloads from this list? (Files saved to your device will not be deleted.)',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: clearCompleted },
      ]
    );
  }, [clearCompleted]);

  const handleShowInfo = useCallback(async (item) => {
    if (!item?.fileUri) {
      Alert.alert('No Path', 'Could not locate the file storage path.');
      return;
    }
    const isPublic = item.fileUri.startsWith('content://') || item.fileUri.includes('/DCIM/') || item.fileUri.includes('/Pictures/');
    const storageLocation = isPublic ? 'Public Storage (Gallery / "Streamer" album)' : 'App Sandbox Storage (Internal)';

    Alert.alert(
      'File Storage Details',
      `File Name:\n${item.filename || 'Unknown'}\n\nStorage Location:\n${storageLocation}\n\nAbsolute Path:\n${item.fileUri}\n\nYou can copy the exact URI or share the file to save it to your device's Files app.`,
      [
        { text: 'OK' },
        {
          text: 'Copy Path',
          onPress: async () => {
            try {
              await Clipboard.setStringAsync(item.fileUri);
              Alert.alert('Copied', 'File path copied to clipboard.');
            } catch (_) {
              Alert.alert('Error', 'Failed to copy path.');
            }
          },
        },
      ]
    );
  }, []);

  const handleShare = useCallback(async (itemOrUri) => {
    const fileUri = typeof itemOrUri === 'string' ? itemOrUri : (itemOrUri?.contentUri || itemOrUri?.fileUri);
    if (!fileUri) {
      Alert.alert('Unavailable', 'Could not locate the file to share.');
      return;
    }
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Unavailable', 'Sharing is not supported on this platform.');
        return;
      }
      await Sharing.shareAsync(fileUri);
    } catch (e) {
      const altUri = typeof itemOrUri === 'object' && itemOrUri
        ? (fileUri === itemOrUri.contentUri ? itemOrUri.fileUri : itemOrUri.contentUri)
        : null;
      if (altUri) {
        try {
          await Sharing.shareAsync(altUri);
          return;
        } catch (_) {}
      }
      Alert.alert('Share Failed', e?.message || 'Could not share this file.');
    }
  }, []);

  const handlePlay = useCallback((item) => {
    const playUri = item?.fileUri || item?.contentUri;
    if (playUri) {
      navigation.navigate('Player', {
        url: playUri,
        contentUri: item?.contentUri || null,
        fileUri: item?.fileUri || null,
        title: item?.filename || 'Video',
        mediaTitle: item?.filename || 'Video',
        isLocalFile: true,
      });
    } else {
      Alert.alert('File Missing', 'Could not locate the downloaded file.');
    }
  }, [navigation]);

  const handleDelete = useCallback((id) => {
    if (!id) return;
    Alert.alert('Delete Download', 'Remove this downloaded file from your device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => cancelDownload(id) },
    ]);
  }, [cancelDownload]);

  const handleSaveToGallery = useCallback(async (item) => {
    if (!item?.fileUri) return;
    try {
      if (saveFileToMediaLibrary) {
        const publicUri = await saveFileToMediaLibrary(item.fileUri, item.filename);
        if (publicUri) {
          Alert.alert('Saved to Gallery', 'Video clip has been saved to your phone\'s Gallery ("Streamer" album).');
          return;
        }
      }
      Alert.alert('Permission Needed', 'Please grant media gallery permissions to export this clip.');
    } catch (e) {
      Alert.alert('Save Error', e?.message || 'Failed to save to gallery.');
    }
  }, [saveFileToMediaLibrary]);

  const isVideo = (filename) => {
    if (!filename) return false;
    return ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(
      filename.split('.').pop()?.toLowerCase()
    );
  };

  const renderDownloadItem = useCallback(({ item }) => {
    if (!item) return null;
    const isItemClip = Boolean(item.isClip);
    const itemFilename = item.filename || item.title || 'video_file.mp4';
    const totalItemBytes = item.totalBytes || item.totalSize || item.downloadedBytes || 0;
    const itemDate = item.timestamp || item.addedAt || item.completedAt || Date.now();

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.cardBackground,
            borderColor: isItemClip ? theme.colors.errorBorder : theme.colors.cardBorder,
            overflow: 'hidden',
          },
        ]}
      >
        <LinearGradient
          colors={theme.colors.cardGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.cardHeader}>
          <View
            style={[
              styles.iconWrap,
              {
                backgroundColor: isItemClip ? theme.colors.errorLight : theme.colors.successLight,
                borderColor: isItemClip ? theme.colors.errorBorder : theme.colors.successBorder,
              },
            ]}
          >
            <Ionicons
              name={isItemClip ? 'cut' : isVideo(itemFilename) ? 'videocam' : 'document'}
              size={18}
              color={isItemClip ? '#E50914' : theme.colors.success}
            />
          </View>

          <View style={styles.titleWrap}>
            <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
              {itemFilename}
            </Text>
            <View style={styles.metaInline}>
              {isItemClip ? (
                <View style={styles.clipBadge}>
                  <Ionicons name="timer-outline" size={10} color="#E50914" />
                  <Text style={styles.clipBadgeText}>
                    {item.clipDuration || 'Clip'} ({item.startTimeFormatted || '00:00'} - {item.endTimeFormatted || '00:30'})
                  </Text>
                </View>
              ) : null}
              <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
                {formatBytes(totalItemBytes)}
              </Text>
              <Text style={[styles.metaDot, { color: theme.colors.textSecondary }]}>•</Text>
              <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
                {timeAgo(itemDate)}
              </Text>
            </View>
          </View>

          <View style={[styles.doneChip, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder }]}>
            <Ionicons name="checkmark-circle" size={12} color={theme.colors.success} />
            <Text style={[styles.doneChipText, { color: theme.colors.success }]}>Done</Text>
          </View>
        </View>

        <View style={styles.actions}>
          {(isVideo(itemFilename) || isItemClip) && (
            <TouchableOpacity
              style={[styles.playBtnWrap, { borderWidth: 1, borderColor: theme.colors.pillBorder }]}
              onPress={() => handlePlay(item)}
              activeOpacity={0.8}
            >
              <LinearGradient
                colors={theme.colors.primaryGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.playBtn}
              >
                <Ionicons name="play" size={14} color={theme.colors.onPrimary || '#fff'} />
                <Text style={[styles.playBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Play</Text>
              </LinearGradient>
            </TouchableOpacity>
          )}

          {isItemClip && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder, borderWidth: 1 }]}
              onPress={() => handleSaveToGallery(item)}
            >
              <Ionicons name="images-outline" size={14} color={theme.colors.success} />
              <Text style={[styles.actionBtnText, { color: theme.colors.success }]}>Gallery</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1 }]}
            onPress={() => handleShare(item)}
          >
            <Ionicons name="share-outline" size={14} color={theme.colors.primary} />
            <Text style={[styles.actionBtnText, { color: theme.colors.primary }]}>Share</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconActionBtn, { backgroundColor: theme.colors.chipNeutral }]}
            onPress={() => handleShowInfo(item)}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="folder-open-outline" size={15} color={theme.colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconActionBtn, { backgroundColor: theme.colors.errorLight }]}
            onPress={() => handleDelete(item.id)}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="trash-outline" size={15} color={theme.colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [theme, handlePlay, handleSaveToGallery, handleShare, handleShowInfo, handleDelete]);

  const renderLikedItem = useCallback(
    ({ item }) => (
      <LibraryGridItem
        item={item}
        theme={theme}
        navigation={navigation}
        onRemove={toggleLikeItem}
      />
    ),
    [theme, navigation, toggleLikeItem]
  );

  // Filter chip counts
  const likedMovieCount = useMemo(() => safeLikedItems.filter((i) => i.type !== 'series').length, [safeLikedItems]);
  const likedSeriesCount = useMemo(() => safeLikedItems.filter((i) => i.type === 'series').length, [safeLikedItems]);
  const downloadVideoCount = useMemo(() => completedDownloads.filter((i) => !i.isClip).length, [completedDownloads]);
  const downloadClipCount = useMemo(() => completedDownloads.filter((i) => Boolean(i.isClip)).length, [completedDownloads]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />
      <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} />

      {/* Screen Header */}
      <View style={styles.headerWrap}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.title, { color: theme.colors.text }]}>Library</Text>
          <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
            {activeSegment === 'liked'
              ? `${safeLikedItems.length} saved title${safeLikedItems.length !== 1 ? 's' : ''}`
              : `${completedDownloads.length} downloaded file${completedDownloads.length !== 1 ? 's' : ''}`}
          </Text>
        </View>

        {activeSegment === 'downloaded' && Boolean(completedDownloads.length) && (
          <TouchableOpacity style={styles.clearBtn} onPress={handleClearCompletedPrompt}>
            <LinearGradient
              colors={['rgba(239, 68, 68, 0.18)', 'rgba(239, 68, 68, 0.08)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.clearBtnGradient}
            >
              <Ionicons name="trash-outline" size={13} color={theme.colors.error} />
              <Text style={[styles.clearBtnText, { color: theme.colors.error }]}>Clear All</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}
      </View>

      {/* Segmented Controller */}
      <SegmentedControl
        segments={[
          { key: 'liked', label: 'Watchlist', icon: 'heart', count: safeLikedItems.length },
          { key: 'downloaded', label: 'Offline Media', icon: 'download', count: completedDownloads.length },
        ]}
        active={activeSegment}
        onChange={switchSegment}
        colors={{
          primary: theme.colors.primary,
          primaryGradient: theme.colors.primaryGradient,
          onPrimary: theme.colors.onPrimary,
          primaryLight: theme.colors.badgeBg,
          trackBg: theme.colors.surfaceTinted,
          trackBorder: theme.colors.pillBorder,
          labelMuted: theme.colors.textSecondary,
        }}
        style={styles.segmentWrap}
      />

      {/* Search Bar */}
      <View
        style={[
          styles.searchBar,
          {
            backgroundColor: theme.colors.glassBackground,
            borderColor: isSearchFocused ? theme.colors.cardBorderActive : theme.colors.glassBorder,
          },
          isSearchFocused ? theme.shadows?.sm : null,
        ]}
      >
        <Ionicons
          name="search-outline"
          size={17}
          color={isSearchFocused ? theme.colors.primary : theme.colors.textSecondary}
          style={styles.searchIcon}
        />
        <TextInput
          style={[styles.searchInput, { color: theme.colors.text }]}
          placeholder={activeSegment === 'liked' ? 'Search saved titles...' : 'Search downloaded files...'}
          placeholderTextColor={theme.colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
          onFocus={() => setIsSearchFocused(true)}
          onBlur={() => setIsSearchFocused(false)}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {Boolean(searchQuery) && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={17} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Capsules */}
      <View style={styles.filterRow}>
        {activeSegment === 'liked' ? (
          <>
            <TouchableOpacity
              style={[
                styles.filterCapsule,
                likedFilter === 'all'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeLikedFilter('all')}
            >
              <Text style={[styles.filterText, { color: likedFilter === 'all' ? theme.colors.primary : theme.colors.textSecondary }]}>
                All ({safeLikedItems.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterCapsule,
                likedFilter === 'movie'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeLikedFilter('movie')}
            >
              <Text style={[styles.filterText, { color: likedFilter === 'movie' ? theme.colors.primary : theme.colors.textSecondary }]}>
                Movies ({likedMovieCount})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterCapsule,
                likedFilter === 'series'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeLikedFilter('series')}
            >
              <Text style={[styles.filterText, { color: likedFilter === 'series' ? theme.colors.primary : theme.colors.textSecondary }]}>
                Series ({likedSeriesCount})
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[
                styles.filterCapsule,
                downloadFilter === 'all'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeDownloadFilter('all')}
            >
              <Text style={[styles.filterText, { color: downloadFilter === 'all' ? theme.colors.primary : theme.colors.textSecondary }]}>
                All ({completedDownloads.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterCapsule,
                downloadFilter === 'video'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeDownloadFilter('video')}
            >
              <Text style={[styles.filterText, { color: downloadFilter === 'video' ? theme.colors.primary : theme.colors.textSecondary }]}>
                Full Streams ({downloadVideoCount})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterCapsule,
                downloadFilter === 'clip'
                  ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                  : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
              ]}
              onPress={() => changeDownloadFilter('clip')}
            >
              <Text style={[styles.filterText, { color: downloadFilter === 'clip' ? theme.colors.primary : theme.colors.textSecondary }]}>
                Clips ({downloadClipCount})
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Main Content Area */}
      <Animated.View
        style={[
          styles.contentWrap,
          {
            opacity: Animated.multiply(
              segmentAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
              filterFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] })
            ),
            transform: [
              {
                translateX: segmentAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [segmentDirRef.current * 18, 0],
                }),
              },
              {
                translateY: filterFadeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [6, 0],
                }),
              },
            ],
          },
        ]}
      >
        {activeSegment === 'liked' ? (
          <FlashList
            key="liked-grid-list"
            data={filteredLikedItems}
            renderItem={renderLikedItem}
            keyExtractor={(item) => item.id}
            numColumns={3}
            estimatedItemSize={215}
            contentContainerStyle={styles.likedList}
            ListEmptyComponent={
              Boolean(searchQuery.trim()) ? (
                <EmptyState
                  icon="search-outline"
                  title="No Matching Titles"
                  subtitle={`No saved movies or series match "${searchQuery.trim()}".`}
                  colors={theme.colors}
                />
              ) : (
                <EmptyState
                  icon="heart-outline"
                  title="Your Watchlist is Empty"
                  subtitle="Explore the catalog and tap the heart icon to save your favorite movies and series."
                  action={{
                    label: 'Browse Discover',
                    onPress: () => navigation.navigate('Discover'),
                  }}
                  colors={theme.colors}
                />
              )
            }
          />
        ) : (
          <FlashList
            key="downloaded-linear-list"
            data={filteredDownloads}
            renderItem={renderDownloadItem}
            keyExtractor={(item) => item.id}
            estimatedItemSize={140}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              Boolean(searchQuery.trim()) ? (
                <EmptyState
                  icon="search-outline"
                  title="No Matching Downloads"
                  subtitle={`No downloaded files match "${searchQuery.trim()}".`}
                  colors={theme.colors}
                />
              ) : (
                <EmptyState
                  icon="checkmark-done-circle-outline"
                  title="No Downloaded Files"
                  subtitle="Finished streams and video clips will appear here ready for offline playback."
                  action={{
                    label: 'Find Movies & Series',
                    onPress: () => navigation.navigate('Discover'),
                  }}
                  colors={theme.colors}
                />
              )
            }
          />
        )}
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  contentWrap: { flex: 1 },

  // Header
  headerWrap: {
    marginHorizontal: 16,
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  headerTitleWrap: { flex: 1 },
  title: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { marginTop: 2, fontSize: 13, fontWeight: '500' },
  clearBtn: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  clearBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 12,
  },
  clearBtnText: { fontSize: 12, fontWeight: '700' },
  segmentWrap: { marginHorizontal: 16, marginVertical: 10 },

  // Search Bar
  searchBar: {
    marginHorizontal: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 13 },

  // Filter Capsules
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  filterCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    gap: 5,
  },
  filterText: { fontSize: 11, fontWeight: '600' },

  // Liked Grid
  likedList: { paddingHorizontal: 12, paddingBottom: 110 },
  likedCard: {
    flex: 1,
    aspectRatio: 2 / 3,
    borderRadius: 16,
    borderCurve: 'continuous',
    overflow: 'hidden',
    marginBottom: 10,
    marginHorizontal: 4,
    position: 'relative',
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.18,
        shadowRadius: 5,
      },
      android: {
        elevation: 0,
      },
    }),
  },
  poster: { flex: 1, backgroundColor: '#07090E' },
  posterSkeleton: {},
  posterFallback: { alignItems: 'center', justifyContent: 'center', padding: 8, gap: 6 },
  posterFallbackText: { color: '#8E8E9F', fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  ratingBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderCurve: 'continuous',
    gap: 2.5,
    zIndex: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  ratingText: { fontSize: 9, fontWeight: '700' },
  typeBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    zIndex: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  typeBadgeText: { color: '#fff', fontSize: 8, fontWeight: '600', letterSpacing: 0.3 },
  posterOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingTop: 24,
    paddingBottom: 8,
    zIndex: 1,
  },
  posterTitle: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  posterYear: { color: 'rgba(255, 255, 255, 0.75)', fontSize: 9, fontWeight: '500', marginTop: 2 },

  // Downloaded Linear List
  list: { paddingHorizontal: 16, paddingBottom: 110 },
  card: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 8,
      },
      android: {
        elevation: 0,
      },
    }),
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  titleWrap: { flex: 1, gap: 3 },
  filename: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  metaInline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  clipBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(229, 9, 20, 0.12)',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    marginRight: 4,
  },
  clipBadgeText: { fontSize: 10, color: '#E50914', fontWeight: '700' },
  metaText: { fontSize: 12 },
  metaDot: { fontSize: 11 },
  doneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    gap: 4,
  },
  doneChipText: { fontSize: 11, fontWeight: '600' },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
    alignItems: 'center',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  playBtnWrap: { borderRadius: 999, borderCurve: 'continuous', overflow: 'hidden' },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  playBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
