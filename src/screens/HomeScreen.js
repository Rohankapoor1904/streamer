import React, { useMemo, useState, useCallback } from 'react';
import {
  Alert,
  LayoutAnimation,
  Platform,
  UIManager,
  FlatList,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import SegmentedControl from '../components/SegmentedControl';
import EmptyState from '../components/EmptyState';

const getFileIcon = (filename) => {
  if (!filename) return 'document-outline';
  const ext = filename.split('.').pop()?.toLowerCase();
  if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(ext)) return 'videocam';
  if (['mp3', 'flac', 'aac', 'ogg', 'wav', 'm4a'].includes(ext)) return 'musical-notes';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'file-tray-full';
  return 'document-outline';
};

export default function HomeScreen() {
  const {
    downloads,
    addDownload,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCompleted,
    saveFileToMediaLibrary,
    settings,
  } = useDownloads();
  const [url, setUrl] = useState('');
  const [activeSegment, setActiveSegment] = useState('queue'); // 'queue' or 'finished'
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const navigation = useNavigation();

  // Enable LayoutAnimation on Android
  if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  }

  const switchSegment = useCallback((seg) => {
    if (seg === activeSegment) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setActiveSegment(seg);
  }, [activeSegment]);

  const activeDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status !== 'Completed'),
    [downloads]
  );

  const completedDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status === 'Completed'),
    [downloads]
  );

  const handlePaste = useCallback(async () => {
    const content = (await Clipboard.getStringAsync())?.trim();
    if (!content) {
      Alert.alert('Clipboard empty', 'Copy a Stremio, direct HTTP link, or magnet link and try again.');
      return;
    }
    setUrl(content);
  }, []);

  const handleAdd = useCallback(() => {
    if (!url?.trim()) {
      Alert.alert('Missing link', 'Paste a valid HTTP/HTTPS URL or magnet link.');
      return;
    }
    addDownload(url.trim());
    setUrl('');
  }, [url, addDownload]);

  const handleShowInfo = useCallback(async (item) => {
    if (!item.fileUri) {
      Alert.alert('No Path', 'Could not locate file path.');
      return;
    }
    const isPublic = item.fileUri.startsWith('content://') || item.fileUri.includes('/DCIM/') || item.fileUri.includes('/Pictures/');
    const storageLocation = isPublic ? 'Public Storage (Gallery / "Streamer" album)' : 'App Private Storage (Sandbox)';
    
    Alert.alert(
      'File Storage Details',
      `File Name:\n${item.filename}\n\nStorage Area:\n${storageLocation}\n\nAbsolute File Path:\n${item.fileUri}\n\nTo access this file outside the app, you can copy the path below or tap "Share" to save it to your device's Files app.`,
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
  }, []);

  const handleShare = useCallback(async (fileUri) => {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Unavailable', 'Sharing is not available on this platform.');
      return;
    }
    await Sharing.shareAsync(fileUri);
  }, []);

  const handlePlay = useCallback((item) => {
    if (item.fileUri) {
      navigation.navigate('Player', { url: item.fileUri, title: item.filename });
    } else {
      Alert.alert('No file', 'Could not locate the downloaded file.');
    }
  }, [navigation]);

  const handleDelete = useCallback((id) => {
    Alert.alert('Delete file', 'Remove this downloaded file from your device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => cancelDownload(id) },
    ]);
  }, [cancelDownload]);

  const isVideo = (filename) => {
    if (!filename) return false;
    return ['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(
      filename.split('.').pop()?.toLowerCase()
    );
  };

  const getStatusConfig = (status) => {
    switch (status) {
      case 'Downloading':
        return { color: theme.colors.primary, bg: theme.colors.primaryLight, icon: 'arrow-down-circle' };
      case 'Paused':
        return { color: theme.colors.warning, bg: theme.colors.warningLight, icon: 'pause-circle' };
      case 'Error':
        return { color: theme.colors.error, bg: theme.colors.errorLight, icon: 'alert-circle' };
      case 'Queued':
        return { color: theme.colors.textSecondary, bg: theme.colors.chipNeutral, icon: 'time' };
      default:
        return { color: theme.colors.textSecondary, bg: theme.colors.chipNeutral, icon: 'ellipsis-horizontal' };
    }
  };

  const renderActiveItem = useCallback(({ item }) => {
    if (!item) return null;
    const percent = ((item.progress || 0) * 100).toFixed(1);
    const isDownloading = item.status === 'Downloading';
    const primaryActionLabel = isDownloading ? 'Pause' : item.status === 'Error' ? 'Retry' : 'Resume';
    const primaryAction = isDownloading ? pauseDownload : resumeDownload;
    const statusCfg = getStatusConfig(item.status);
    const fileIcon = getFileIcon(item.filename);

    return (
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
        <View style={styles.cardHeader}>
          <View style={[styles.fileIconWrap, { backgroundColor: statusCfg.bg, borderColor: `${String(statusCfg.color).startsWith('#') ? statusCfg.color : theme.colors.primary}26` }]}>
            <Ionicons name={fileIcon} size={17} color={statusCfg.color} />
          </View>
          <View style={styles.cardTitleWrap}>
            <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
              {item.filename}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[styles.statusBadge, { backgroundColor: statusCfg.bg }]}>
                <Ionicons name={statusCfg.icon} size={10} color={statusCfg.color} />
                <Text style={[styles.statusText, { color: statusCfg.color }]}>{item.status}</Text>
              </View>
              {item.source === 'stremio-discover' && (
                <View style={[styles.statusBadge, { backgroundColor: 'rgba(142,174,198,0.15)', marginLeft: 4 }]}>
                  <Ionicons name="compass-outline" size={10} color="#8EAEC6" />
                  <Text style={[styles.statusText, { color: '#8EAEC6' }]}>Stremio</Text>
                </View>
              )}
              {item.source === 'magnet' && (
                <View style={[styles.statusBadge, { backgroundColor: 'rgba(168, 85, 247, 0.15)', marginLeft: 4 }]}>
                  <Ionicons name="magnet-outline" size={10} color="#A855F7" />
                  <Text style={[styles.statusText, { color: '#A855F7' }]}>Magnet</Text>
                </View>
              )}
            </View>
          </View>
        </View>
        {/* Progress Bar */}
        <View style={[styles.progressTrack, { backgroundColor: theme.colors.border }]}>
          <LinearGradient
            colors={isDownloading ? theme.colors.primaryGradient : [theme.colors.primary, theme.colors.primary]}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, Number(percent)))}%` }]}
          />
        </View>

        <View style={styles.statsRow}>
          <Text style={[styles.statsText, { color: theme.colors.textSecondary }]}>
            {formatBytes(item.downloadedSize)} / {item.totalSize ? formatBytes(item.totalSize) : '?'}
          </Text>
          {isDownloading && item.speed ? (
            <View style={styles.speedWrap}>
              <Ionicons name="speedometer-outline" size={12} color={theme.colors.primary} />
              <Text style={[styles.speedText, { color: theme.colors.primary }]}>{formatBytes(item.speed)}/s</Text>
            </View>
          ) : null}
          <Text style={[styles.percentText, { color: theme.colors.text }]}>{percent}%</Text>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.primaryLight }]}
            onPress={() => primaryAction(item.id)}
          >
            <Ionicons name={isDownloading ? 'pause' : 'play'} size={14} color={theme.colors.primary} />
            <Text style={[styles.actionBtnText, { color: theme.colors.primary }]}>{primaryActionLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.errorLight }]}
            onPress={() => cancelDownload(item.id)}
          >
            <Ionicons name="close" size={14} color={theme.colors.error} />
            <Text style={[styles.actionBtnText, { color: theme.colors.error }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [theme, pauseDownload, resumeDownload, cancelDownload]);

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

  const renderCompletedItem = useCallback(({ item }) => {
    if (!item) return null;
    const isItemClip = Boolean(item.isClip);
    const itemFilename = item.filename || item.title || 'video_file.mp4';
    const totalItemBytes = item.totalBytes || item.totalSize || item.downloadedBytes || 0;
    const itemDate = item.timestamp || item.addedAt || item.completedAt || Date.now();

    return (
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: isItemClip ? 'rgba(229,9,20,0.3)' : theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
        <View style={styles.cardHeader}>
          <View style={[styles.fileIconWrap, { backgroundColor: isItemClip ? 'rgba(229,9,20,0.15)' : theme.colors.successLight, borderColor: isItemClip ? 'rgba(229,9,20,0.3)' : 'rgba(16,185,129,0.3)' }]}>
            <Ionicons
              name={isItemClip ? 'cut' : isVideo(itemFilename) ? 'videocam' : 'document'}
              size={17}
              color={isItemClip ? '#E50914' : theme.colors.success}
            />
          </View>
          <View style={styles.cardTitleWrap}>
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

        <View style={styles.actionRow}>
          {(isVideo(itemFilename) || isItemClip) && (
            <TouchableOpacity
              style={styles.playBtnWrap}
              onPress={() => handlePlay(item)}
            >
              <LinearGradient
                colors={theme.colors.primaryGradient}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                style={styles.playBtn}
              >
                <Ionicons name="play" size={14} color="#fff" />
                <Text style={styles.playBtnText}>Play</Text>
              </LinearGradient>
            </TouchableOpacity>
          )}

          {isItemClip && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: 'rgba(16,185,129,0.15)' }]}
              onPress={() => handleSaveToGallery(item)}
            >
              <Ionicons name="images-outline" size={14} color="#10B981" />
              <Text style={[styles.actionBtnText, { color: '#10B981' }]}>Gallery</Text>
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
            style={[styles.iconActionBtn, { backgroundColor: theme.colors.chipNeutral }]}
            onPress={() => handleShowInfo(item)}
          >
            <Ionicons name="folder-open-outline" size={14} color={theme.colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconActionBtn, { backgroundColor: theme.colors.errorLight }]}
            onPress={() => handleDelete(item.id)}
          >
            <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [theme, handlePlay, handleSaveToGallery, handleShare, handleShowInfo, handleDelete]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />

      <View style={styles.headerWrap}>
        <View>
          <Text style={[styles.heroTitle, { color: theme.colors.text }]}>Downloads</Text>
          <Text style={[styles.heroSubtitle, { color: theme.colors.textSecondary }]}>
            {activeSegment === 'queue'
              ? `${activeDownloads.length} active download${activeDownloads.length !== 1 ? 's' : ''}`
              : `${completedDownloads.length} finished file${completedDownloads.length !== 1 ? 's' : ''}`
            }
          </Text>
        </View>
        {activeSegment === 'finished' && !!completedDownloads.length && (
          <TouchableOpacity style={styles.clearBtn} onPress={clearCompleted}>
            <LinearGradient
              colors={['rgba(239,68,68,0.18)', 'rgba(239,68,68,0.10)']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={styles.clearBtnGradient}
            >
              <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
              <Text style={[styles.clearBtnText, { color: theme.colors.error }]}>Clear All</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}
      </View>

      {/* Segmented Controller */}
      <SegmentedControl
        segments={[
          { key: 'queue', label: 'Queue', icon: 'time', count: activeDownloads.length },
          { key: 'finished', label: 'Finished', icon: 'checkmark-circle', count: completedDownloads.length },
        ]}
        active={activeSegment}
        onChange={switchSegment}
        colors={{
          primary: theme.colors.primary,
          primaryLight: theme.colors.primaryLight,
          trackBg: theme.colors.surface,
          trackBorder: theme.colors.border,
          labelMuted: theme.colors.textSecondary,
        }}
        style={styles.segmentWrap}
      />

      <View style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
        {activeSegment === 'queue' ? (
          <FlatList
            key="active-downloads-list"
            data={activeDownloads}
            renderItem={renderActiveItem}
            keyExtractor={(item, index) => item?.id || item?.url || index.toString()}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={(
              <>
                <View style={[styles.composer, { borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                  <LinearGradient
                    colors={[theme.colors.surface, theme.colors.cardBackgroundAlt]}
                    start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
                    style={styles.composerGradient}
                  >
                    <View style={styles.composerInner}>
                      <View style={[styles.inputRow, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border }]}>
                        <Ionicons name="link-outline" size={18} color={theme.colors.textSecondary} style={{ marginRight: 8 }} />
                        <TextInput
                          style={[styles.input, { color: theme.colors.text }]}
                          placeholder="Paste URL or magnet link..."
                          placeholderTextColor={theme.colors.textSecondary}
                          value={url}
                          onChangeText={setUrl}
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                      </View>

                      <View style={styles.composerActions}>
                        <TouchableOpacity style={[styles.ghostBtn, { borderColor: theme.colors.border }]} onPress={handlePaste}>
                          <Ionicons name="clipboard-outline" size={15} color={theme.colors.text} />
                          <Text style={[styles.ghostBtnText, { color: theme.colors.text }]}>Paste</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.primaryBtn}
                          onPress={handleAdd}
                        >
                          <LinearGradient
                            colors={theme.colors.primaryGradient}
                            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                            style={styles.primaryBtnGradient}
                          >
                            <Ionicons name="add-circle-outline" size={15} color="#fff" />
                            <Text style={styles.primaryBtnText}>Add Download</Text>
                          </LinearGradient>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </LinearGradient>
                </View>
              </>
            )}
            ListEmptyComponent={(
              <EmptyState
                icon="cloud-download-outline"
                title="No active downloads"
                subtitle="Add a link above to start downloading."
                colors={theme.colors}
              />
            )}
          />
        ) : (
          <FlatList
            key="completed-downloads-list"
            data={completedDownloads}
            renderItem={renderCompletedItem}
            keyExtractor={(item, index) => item?.id || item?.url || index.toString()}
            contentContainerStyle={styles.list}
            ListEmptyComponent={(
              <EmptyState
                icon="checkmark-done-outline"
                title="No completed downloads"
                subtitle="Finished files will appear here."
                colors={theme.colors}
              />
            )}
          />
        )}
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 100 },
  headerWrap: {
    marginHorizontal: 16, marginTop: 8,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 4,
  },
  heroTitle: { fontSize: 32, fontWeight: '800', letterSpacing: -0.8 },
  heroSubtitle: { fontSize: 14, marginTop: 2 },
  clearBtn: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  clearBtnGradient: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 14, paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
  },
  clearBtnText: { fontSize: 13, fontWeight: '700' },
  segmentWrap: { marginHorizontal: 16, marginVertical: 12 },
  composer: {
    borderWidth: 1,
    borderRadius: 20,
    marginBottom: 16,
    overflow: 'hidden',
    elevation: 4,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
  },
  composerGradient: { flex: 1 },
  composerInner: { padding: 16 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 50,
  },
  input: { flex: 1, fontSize: 14 },
  composerActions: { marginTop: 12, flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  ghostBtn: {
    flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  ghostBtnText: { fontSize: 14, fontWeight: '600' },
  primaryBtn: {
    flex: 1.4, borderRadius: 12,
    overflow: 'hidden',
  },
  primaryBtnGradient: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10,
  },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  // Card
  card: {
    borderWidth: 1, borderRadius: 20, padding: 16, marginBottom: 14,
    elevation: 4, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 10,
    overflow: 'hidden',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  fileIconWrap: {
    width: 42, height: 42, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  cardTitleWrap: { flex: 1, gap: 4 },
  filename: { fontSize: 15, fontWeight: '700' },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start',
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, gap: 4,
  },
  statusText: { fontSize: 11, fontWeight: '700' },
  progressTrack: { height: 8, borderRadius: 999, overflow: 'hidden', marginBottom: 8 },
  progressFill: { height: '100%', borderRadius: 999 },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  statsText: { fontSize: 13, fontWeight: '600' },
  speedWrap: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  speedText: { fontSize: 12, fontWeight: '700' },
  percentText: { fontSize: 14, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, alignItems: 'center' },
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10,
  },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
  playBtnWrap: { borderRadius: 10, overflow: 'hidden' },
  playBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  playBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  iconActionBtn: {
    width: 34, height: 34, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  doneChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, gap: 3 },
  doneChipText: { fontSize: 11, fontWeight: '700' },
  metaInline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 13 },
  metaDot: { fontSize: 12 },
});
