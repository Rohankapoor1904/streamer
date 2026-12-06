import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDownloadApp, useDownloadData } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';

export default function CompletedScreen() {
  const { downloads } = useDownloadData();
  const { clearCompleted, cancelDownload, saveFileToMediaLibrary, settings } = useDownloadApp();
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const navigation = useNavigation();
  const [filterType, setFilterType] = useState('all'); // 'all' | 'full' | 'clips'

  const completedDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'Completed'),
    [downloads]
  );

  const displayedDownloads = useMemo(() => {
    if (filterType === 'clips') {
      return completedDownloads.filter((d) => d.isClip);
    }
    if (filterType === 'full') {
      return completedDownloads.filter((d) => !d.isClip);
    }
    return completedDownloads;
  }, [completedDownloads, filterType]);

  const clipsCount = useMemo(
    () => completedDownloads.filter((d) => d.isClip).length,
    [completedDownloads]
  );

  const handleShowInfo = async (item) => {
    if (!item.fileUri) {
      Alert.alert('No Path', 'Could not locate file path.');
      return;
    }
    const isPublic = item.fileUri.startsWith('content://') || item.fileUri.includes('/DCIM/') || item.fileUri.includes('/Pictures/') || !!item.publicUri;
    const storageLocation = isPublic ? 'Public Storage (Gallery / "Streamer" album)' : 'App Storage (clips/)';
    
    Alert.alert(
      item.isClip ? 'Video Clip Details' : 'File Storage Details',
      `File Name:\n${item.filename}\n\nStorage Area:\n${storageLocation}\n\nAbsolute Path:\n${item.fileUri}\n\n${item.isClip ? `Clip Duration: ${item.clipDuration || '30s'}\nTimeframe: ${item.startTimeFormatted || '00:00'} to ${item.endTimeFormatted || '00:30'}` : ''}`,
      [
        { text: 'OK' },
        {
          text: 'Copy Path',
          onPress: async () => {
            try {
              await Clipboard.setStringAsync(item.publicPath || item.fileUri);
              Alert.alert('Copied', 'File path copied to clipboard.');
            } catch (_) {
              Alert.alert('Error', 'Failed to copy path.');
            }
          }
        }
      ]
    );
  };

  const handleSaveToGallery = async (item) => {
    if (!item.fileUri) return;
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
  };

  const handleShare = async (itemOrUri) => {
    const fileUri = typeof itemOrUri === 'string' ? itemOrUri : (itemOrUri?.contentUri || itemOrUri?.fileUri);
    if (!fileUri) {
      Alert.alert('Unavailable', 'Could not locate the file to share.');
      return;
    }
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Unavailable', 'Sharing is not available on this platform.');
      return;
    }
    try {
      await Sharing.shareAsync(fileUri, {
        dialogTitle: typeof itemOrUri === 'object' && itemOrUri?.filename ? `Share ${itemOrUri.filename}` : 'Share Video',
        mimeType: typeof itemOrUri === 'object' && itemOrUri?.filename && isVideo(itemOrUri.filename) ? 'video/*' : undefined,
      });
    } catch (e) {
      const altUri = typeof itemOrUri === 'object' ? (fileUri === itemOrUri.contentUri ? itemOrUri.fileUri : itemOrUri.contentUri) : null;
      if (altUri) {
        try {
          await Sharing.shareAsync(altUri, {
            dialogTitle: itemOrUri?.filename ? `Share ${itemOrUri.filename}` : 'Share Video',
            mimeType: itemOrUri?.filename && isVideo(itemOrUri.filename) ? 'video/*' : undefined,
          });
          return;
        } catch (_) {}
      }
      Alert.alert('Share Failed', e?.message || 'Could not share this file.');
    }
  };

  const handlePlay = (item) => {
    // Prefer fileUri (direct file:// path) for reliable VLC local playback, falling back to contentUri
    const playUri = item.fileUri || item.contentUri;
    if (playUri) {
      navigation.navigate('Player', {
        url: playUri,
        contentUri: item.contentUri || null,
        fileUri: item.fileUri || null,
        title: item.filename,
        mediaTitle: item.filename,
        isLocalFile: true,
      });
    } else {
      Alert.alert('No file', 'Could not locate the downloaded file.');
    }
  };

  const handleDelete = (id) => {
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

  const renderItem = ({ item }) => (
    <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: item.isClip ? theme.colors.errorBorder : theme.colors.cardBorder }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.iconWrap, { backgroundColor: item.isClip ? theme.colors.errorLight : theme.colors.successLight, borderColor: item.isClip ? theme.colors.errorBorder : theme.colors.successBorder, borderWidth: 1 }]}>
          <Ionicons
            name={item.isClip ? 'cut' : isVideo(item.filename) ? 'videocam' : 'document'}
            size={16}
            color={item.isClip ? '#E50914' : theme.colors.success}
          />
        </View>
        <View style={styles.titleWrap}>
          <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
            {item.filename}
          </Text>
          <View style={styles.metaInline}>
            {item.isClip ? (
              <View style={styles.clipBadge}>
                <Ionicons name="timer-outline" size={10} color="#E50914" />
                <Text style={styles.clipBadgeText}>
                  {item.clipDuration || 'Clip'} ({item.startTimeFormatted || '00:00'} - {item.endTimeFormatted || '00:30'})
                </Text>
              </View>
            ) : null}
            <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
              {formatBytes(item.totalBytes || item.totalSize || 0)}
            </Text>
            <Text style={[styles.metaDot, { color: theme.colors.textSecondary }]}>•</Text>
            <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
              {timeAgo(item.timestamp || item.addedAt)}
            </Text>
          </View>
        </View>
        <View style={[styles.doneChip, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder, borderWidth: 1 }]}>
          <Ionicons name="checkmark" size={10} color={theme.colors.success} />
          <Text style={[styles.doneChipText, { color: theme.colors.success }]}>Done</Text>
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.actionBtn, styles.playBtn, { backgroundColor: theme.colors.primary }]}
          onPress={() => handlePlay(item)}
        >
          <Ionicons name="play" size={14} color={theme.colors.onPrimary || '#fff'} />
          <Text style={[styles.playBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Play</Text>
        </TouchableOpacity>

        {item.isClip && (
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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />

      <View style={styles.headerWrap}>
        <View>
          <Text style={[styles.title, { color: theme.colors.text }]}>Completed</Text>
          <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
            {completedDownloads.length} file{completedDownloads.length !== 1 ? 's' : ''}
          </Text>
        </View>
        {completedDownloads.length > 0 && (
          <TouchableOpacity onPress={clearCompleted} style={styles.clearBtn}>
            <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
            <Text style={[styles.clearBtnText, { color: theme.colors.error }]}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Tabs */}
      {clipsCount > 0 && (
        <View style={styles.filterRow}>
          <TouchableOpacity
            style={[
              styles.filterChip,
              {
                backgroundColor: filterType === 'all' ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                borderColor: filterType === 'all' ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                borderWidth: 1,
              },
            ]}
            onPress={() => setFilterType('all')}
          >
            <Text style={[styles.filterChipText, { color: filterType === 'all' ? theme.colors.primary : theme.colors.textSecondary }]}>
              All ({completedDownloads.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterChip,
              {
                backgroundColor: filterType === 'clips' ? theme.colors.errorLight : theme.colors.surfaceTinted,
                borderColor: filterType === 'clips' ? theme.colors.errorBorder : theme.colors.pillBorder,
                borderWidth: 1,
              },
            ]}
            onPress={() => setFilterType('clips')}
          >
            <Text style={[styles.filterChipText, { color: filterType === 'clips' ? '#E50914' : theme.colors.textSecondary }]}>
              ✂️ Clips ({clipsCount})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterChip,
              {
                backgroundColor: filterType === 'full' ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                borderColor: filterType === 'full' ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                borderWidth: 1,
              },
            ]}
            onPress={() => setFilterType('full')}
          >
            <Text style={[styles.filterChipText, { color: filterType === 'full' ? theme.colors.primary : theme.colors.textSecondary }]}>
              Full Downloads ({completedDownloads.length - clipsCount})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {displayedDownloads.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="checkmark-done-circle-outline" size={48} color={theme.colors.border} />
          <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
            {filterType === 'clips' ? 'No trimmed video clips yet.' : 'No completed downloads yet.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={displayedDownloads}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  titleWrap: {
    flex: 1,
    marginRight: 8,
  },
  filename: {
    fontSize: 14,
    fontWeight: '600',
  },
  metaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 4,
  },
  clipBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(229,9,20,0.12)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderCurve: 'continuous',
    marginRight: 4,
  },
  clipBadgeText: {
    color: '#E50914',
    fontSize: 10,
    fontWeight: '600',
  },
  metaText: {
    fontSize: 11,
  },
  metaDot: {
    fontSize: 11,
  },
  doneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  doneChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  playBtn: {
    paddingHorizontal: 14,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  playBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
  },
});
