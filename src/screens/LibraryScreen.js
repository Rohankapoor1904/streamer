import React, { useMemo, useState, useCallback, memo } from 'react';
import {
  Alert,
  LayoutAnimation,
  Platform,
  UIManager,
  FlatList,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Dimensions,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const COLUMN_WIDTH = (SCREEN_WIDTH - 48) / 3;

const LibraryGridItem = memo(({ item, theme, navigation }) => {
  const [imgError, setImgError] = useState(false);
  const rawUri = item.poster || item.background || null;
  const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;

  return (
    <TouchableOpacity
      style={[styles.likedCard, { shadowColor: theme.colors.cardShadow }]}
      activeOpacity={0.85}
      onPress={() => navigation.navigate('Discover', { screen: 'MovieDetails', params: { item, type: item.type || 'movie' } })}
    >
      <View style={styles.poster}>
        <View style={[StyleSheet.absoluteFill, styles.posterSkeleton]} />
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
          <View style={[StyleSheet.absoluteFill, styles.posterFallback]}>
            <Ionicons name="film-outline" size={28} color="#4A4A5A" />
            <Text style={styles.posterFallbackText} numberOfLines={2}>{item.name || ''}</Text>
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
        <Text style={styles.posterTitle} numberOfLines={2}>{item.name || ''}</Text>
        {item.year ? <Text style={styles.posterYear}>{item.year}</Text> : null}
      </LinearGradient>
    </TouchableOpacity>
  );
});

export default function LibraryScreen() {
  const { 
    downloads = [], 
    clearCompleted = () => {}, 
    cancelDownload = () => {}, 
    settings = {}, 
    likedItems = [] 
  } = useDownloads() || {};
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme);
  const navigation = useNavigation();
  const [activeSegment, setActiveSegment] = useState('liked'); // 'liked' or 'downloaded'

  // Enable LayoutAnimation on Android
  if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }

  const switchSegment = (seg) => {
    if (seg === activeSegment) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setActiveSegment(seg);
  };

  const completedDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status === 'Completed'),
    [downloads]
  );

  const safeLikedItems = useMemo(
    () => (likedItems || []).filter((item) => item && item.id),
    [likedItems]
  );

  const handleShowInfo = async (item) => {
    if (!item || !item.fileUri) {
      Alert.alert('No Path', 'Could not locate file path.');
      return;
    }
    const isPublic = item.fileUri.startsWith('content://') || item.fileUri.includes('/DCIM/') || item.fileUri.includes('/Pictures/');
    const storageLocation = isPublic ? 'Public Storage (Gallery / "Streamer" album)' : 'App Private Storage (Sandbox)';
    
    Alert.alert(
      'File Storage Details',
      `File Name:\n${item.filename || 'Unknown'}\n\nStorage Area:\n${storageLocation}\n\nAbsolute File Path:\n${item.fileUri}\n\nTo access this file outside the app, you can copy the path below or tap "Share" to save it to your device's Files app.`,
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
          }
        }
      ]
    );
  };

  const handleShare = async (fileUri) => {
    if (!fileUri) return;
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Unavailable', 'Sharing is not available on this platform.');
      return;
    }
    await Sharing.shareAsync(fileUri);
  };

  const handlePlay = (item) => {
    if (item && item.fileUri) {
      navigation.navigate('Player', { url: item.fileUri, title: item.filename || 'Video' });
    } else {
      Alert.alert('No file', 'Could not locate the downloaded file.');
    }
  };

  const handleDelete = (id) => {
    if (!id) return;
    Alert.alert('Delete file', 'Remove this downloaded file from your device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => cancelDownload(id) },
    ]);
  };

  const isVideo = (filename) => {
    if (!filename) return false;
    return ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(
      filename.split('.').pop()?.toLowerCase()
    );
  };

  const renderDownloadItem = ({ item }) => {
    if (!item) return null;
    const isItemClip = Boolean(item.isClip);
    const itemFilename = item.filename || item.title || 'video_file.mp4';
    const totalItemBytes = item.totalBytes || item.totalSize || item.downloadedBytes || 0;
    const itemDate = item.timestamp || item.addedAt || item.completedAt || Date.now();

    return (
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: isItemClip ? 'rgba(229,9,20,0.3)' : theme.colors.border }]}>
        <View style={styles.cardHeader}>
          <View style={[styles.iconWrap, { backgroundColor: isItemClip ? 'rgba(229,9,20,0.15)' : theme.colors.successLight }]}>
            <Ionicons
              name={isItemClip ? 'cut' : isVideo(itemFilename) ? 'videocam' : 'document'}
              size={16}
              color={isItemClip ? '#E50914' : theme.colors.success}
            />
          </View>
          <View style={styles.titleWrap}>
            <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
              {itemFilename}
            </Text>
            <View style={styles.metaInline}>
              {isItemClip ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(229,9,20,0.12)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginRight: 6 }}>
                  <Ionicons name="timer-outline" size={10} color="#E50914" />
                  <Text style={{ fontSize: 10, color: '#E50914', fontWeight: '700' }}>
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
          <View style={[styles.doneChip, { backgroundColor: theme.colors.successLight }]}>
            <Ionicons name="checkmark" size={10} color={theme.colors.success} />
            <Text style={[styles.doneChipText, { color: theme.colors.success }]}>Done</Text>
          </View>
        </View>

        <View style={styles.actions}>
          {(isVideo(itemFilename) || isItemClip) && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.playBtn, { backgroundColor: theme.colors.primary }]}
              onPress={() => handlePlay(item)}
            >
              <Ionicons name="play" size={14} color="#fff" />
              <Text style={styles.playBtnText}>Play</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.primaryLight }]}
            onPress={() => handleShare(item.fileUri)}
          >
            <Ionicons name="share-outline" size={14} color={theme.colors.primary} />
            <Text style={[styles.actionBtnText, { color: theme.colors.primary }]}>Share</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.chipNeutral }]}
            onPress={() => handleShowInfo(item)}
          >
            <Ionicons name="folder-open-outline" size={14} color={theme.colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.errorLight }]}
            onPress={() => handleDelete(item.id)}
          >
            <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderLikedItem = useCallback(({ item }) => (
    <LibraryGridItem item={item} theme={theme} navigation={navigation} />
  ), [theme, navigation]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />

      <View style={styles.headerWrap}>
        <View>
          <Text style={[styles.title, { color: theme.colors.text }]}>Library</Text>
          <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
            {activeSegment === 'liked'
              ? `${safeLikedItems.length} item${safeLikedItems.length !== 1 ? 's' : ''} saved`
              : `${completedDownloads.length} file${completedDownloads.length !== 1 ? 's' : ''} completed`
            }
          </Text>
        </View>
        {activeSegment === 'downloaded' && !!completedDownloads.length && (
          <TouchableOpacity style={[styles.clearBtn, { backgroundColor: theme.colors.errorLight }]} onPress={clearCompleted}>
            <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
            <Text style={[styles.clearBtnText, { color: theme.colors.error }]}>Clear All</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Segmented Controller */}
      <View style={[styles.segmentContainer, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        <TouchableOpacity
          style={[styles.segmentButton, activeSegment === 'liked' && { backgroundColor: theme.colors.primary }]}
          onPress={() => switchSegment('liked')}
        >
          <Ionicons name="heart" size={16} color={activeSegment === 'liked' ? '#fff' : theme.colors.textSecondary} />
          <Text style={[styles.segmentText, { color: activeSegment === 'liked' ? '#fff' : theme.colors.textSecondary }]}>Liked</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.segmentButton, activeSegment === 'downloaded' && { backgroundColor: theme.colors.primary }]}
          onPress={() => switchSegment('downloaded')}
        >
          <Ionicons name="download" size={16} color={activeSegment === 'downloaded' ? '#fff' : theme.colors.textSecondary} />
          <Text style={[styles.segmentText, { color: activeSegment === 'downloaded' ? '#fff' : theme.colors.textSecondary }]}>Downloaded</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>

      {activeSegment === 'liked' ? (
        <FlashList
          key="liked-grid-list"
          data={safeLikedItems}
          renderItem={renderLikedItem}
          keyExtractor={(item) => item.id}
          numColumns={3}
          estimatedItemSize={210}
          contentContainerStyle={styles.likedList}
          ListEmptyComponent={(
            <View style={styles.emptyWrap}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.colors.chipNeutral }]}>
                <Ionicons name="heart-dislike-outline" size={36} color={theme.colors.textSecondary} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No liked movies or series</Text>
              <Text style={[styles.emptySubtitle, { color: theme.colors.textSecondary }]}>
                Save favorites while browsing discover catalog.
              </Text>
            </View>
          )}
        />
      ) : (
        <FlashList
          key="downloaded-linear-list"
          data={completedDownloads}
          renderItem={renderDownloadItem}
          keyExtractor={(item) => item.id}
          estimatedItemSize={120}
          contentContainerStyle={styles.list}
          ListEmptyComponent={(
            <View style={styles.emptyWrap}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.colors.chipNeutral }]}>
                <Ionicons name="checkmark-done-outline" size={36} color={theme.colors.textSecondary} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No completed downloads</Text>
              <Text style={[styles.emptySubtitle, { color: theme.colors.textSecondary }]}>
                Finished downloads will appear here.
              </Text>
            </View>
          )}
        />
      )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerWrap: {
    marginHorizontal: 16, marginTop: 8,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 4,
  },
  title: { fontSize: 32, fontWeight: '800', letterSpacing: -0.8 },
  subtitle: { marginTop: 2, fontSize: 14 },
  clearBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12,
  },
  clearBtnText: { fontSize: 13, fontWeight: '700' },
  segmentContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
  },
  segmentButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  list: { paddingHorizontal: 16, paddingBottom: 100 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, marginBottom: 12, elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 8 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1 },
  filename: { fontSize: 15, fontWeight: '700', marginBottom: 3 },
  metaInline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 13 },
  metaDot: { fontSize: 12 },
  doneChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, gap: 3 },
  doneChipText: { fontSize: 11, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  actionBtnText: { fontSize: 14, fontWeight: '700' },
  playBtn: { paddingHorizontal: 16 },
  playBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyWrap: { marginTop: 60, alignItems: 'center', paddingHorizontal: 32 },
  emptyIcon: { width: 80, height: 80, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  emptySubtitle: { marginTop: 6, fontSize: 13, textAlign: 'center' },

  // Grid Styles for Liked
  likedList: { paddingHorizontal: 12, paddingBottom: 100 },
  likedRow: { justifyContent: 'flex-start', gap: 8 },
  likedCard: {
    flex: 1,
    aspectRatio: 2 / 3,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 8,
    marginHorizontal: 4,
    position: 'relative',
    elevation: 4,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  poster: { flex: 1, backgroundColor: '#0c101b' },
  posterSkeleton: { backgroundColor: '#141a29' },
  posterFallback: { alignItems: 'center', justifyContent: 'center', padding: 8 },
  posterFallbackText: { color: '#8E8E9F', fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  ratingBadge: {
    position: 'absolute', top: 8, left: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 6, paddingVertical: 3,
    borderRadius: 6, gap: 2, zIndex: 2,
  },
  ratingText: { fontSize: 9, fontWeight: '900' },
  posterOverlay: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    paddingHorizontal: 8, paddingTop: 20, paddingBottom: 8,
    zIndex: 1,
  },
  posterTitle: { color: '#fff', fontSize: 11, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  posterYear: { color: '#A0A0B0', fontSize: 9, fontWeight: '700', marginTop: 2 },
});
