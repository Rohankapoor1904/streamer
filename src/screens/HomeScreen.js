import React, { useMemo, useState, useCallback, useRef } from 'react';
import {
  Alert,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  UIManager,
  FlatList,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Keyboard,
  View,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useDownloadApp, useDownloadData } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import SegmentedControl from '../components/SegmentedControl';
import EmptyState from '../components/EmptyState';
import AmbientGlow from '../components/AmbientGlow';

const getFileIcon = (filename) => {
  if (!filename) return 'document-outline';
  const ext = filename.split('.').pop()?.toLowerCase();
  if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'flv', 'wmv'].includes(ext)) return 'videocam';
  if (['mp3', 'flac', 'aac', 'ogg', 'wav', 'm4a'].includes(ext)) return 'musical-notes';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'file-tray-full';
  return 'document-outline';
};

const getEta = (item) => {
  if (!item || item.status !== 'Downloading' || !item.speed || item.speed <= 0) return null;
  const total = item.totalSize || 0;
  const downloaded = item.downloadedSize || 0;
  if (total <= downloaded || total <= 0) return null;
  const remaining = total - downloaded;
  const seconds = Math.round(remaining / item.speed);
  if (seconds <= 0) return null;
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  }
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${mins}m`;
};

// Enable LayoutAnimation on Android
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export default function HomeScreen() {
  const { downloads } = useDownloadData();
  const {
    addDownload,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCompleted,
    saveFileToMediaLibrary,
    moveQueueItem,
    settings,
  } = useDownloadApp();
  const [url, setUrl] = useState('');
  const [activeSegment, setActiveSegment] = useState('queue'); // 'queue' or 'finished'
  const [isInputFocused, setIsInputFocused] = useState(false);
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const navigation = useNavigation();
  const segmentAnim = useRef(new Animated.Value(1)).current;
  const segmentDirRef = useRef(1);

  const switchSegment = useCallback((seg) => {
    if (seg === activeSegment) return;
    segmentDirRef.current = seg === 'finished' ? 1 : -1;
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

  const activeDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status !== 'Completed'),
    [downloads]
  );

  const completedDownloads = useMemo(
    () => (downloads || []).filter((d) => d && d.status === 'Completed'),
    [downloads]
  );

  const totalSpeed = useMemo(() => {
    return activeDownloads.reduce((acc, d) => {
      return acc + (d.status === 'Downloading' && d.speed ? Number(d.speed) : 0);
    }, 0);
  }, [activeDownloads]);

  const handlePaste = useCallback(async () => {
    try {
      const content = (await Clipboard.getStringAsync())?.trim();
      if (!content) {
        Alert.alert('Clipboard Empty', 'Copy a Stremio stream URL, direct media link, or magnet URI and try again.');
        return;
      }
      setUrl(content);
    } catch (_) {
      Alert.alert('Error', 'Unable to read from clipboard.');
    }
  }, []);

  const handleAdd = useCallback(() => {
    if (!url?.trim()) {
      Alert.alert('Missing Link', 'Paste a valid HTTP/HTTPS media stream or magnet link.');
      return;
    }
    Keyboard.dismiss();
    addDownload(url.trim());
    setUrl('');
  }, [url, addDownload]);

  const handleClearInput = useCallback(() => {
    setUrl('');
  }, []);

  const handleClearCompletedPrompt = useCallback(() => {
    Alert.alert(
      'Clear Finished Downloads',
      'Remove all finished items from this list? (Downloaded files on your device will not be deleted.)',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: clearCompleted },
      ]
    );
  }, [clearCompleted]);

  const handleShowInfo = useCallback(async (item) => {
    if (!item.fileUri) {
      Alert.alert('No Path', 'Could not locate the file storage path.');
      return;
    }
    const isPublic = item.fileUri.startsWith('content://') || item.fileUri.includes('/DCIM/') || item.fileUri.includes('/Pictures/');
    const storageLocation = isPublic ? 'Public Storage (Gallery / "Streamer" album)' : 'App Sandbox Storage (Internal)';

    Alert.alert(
      'File Storage Details',
      `File Name:\n${item.filename}\n\nStorage Location:\n${storageLocation}\n\nAbsolute Path:\n${item.fileUri}\n\nYou can copy the exact URI or share the file to save it to your device's Files app.`,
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
    Alert.alert('Delete Download', 'Remove this downloaded file from your device?', [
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
      case 'Finalizing':
        return { color: theme.colors.gold || '#F59E0B', bg: 'rgba(245, 158, 11, 0.18)', icon: 'sync-circle' };
      case 'Error':
        return { color: theme.colors.error, bg: theme.colors.errorLight, icon: 'alert-circle' };
      case 'Queued':
        return { color: theme.colors.textSecondary, bg: theme.colors.chipNeutral, icon: 'time-outline' };
      default:
        return { color: theme.colors.textSecondary, bg: theme.colors.chipNeutral, icon: 'ellipsis-horizontal' };
    }
  };

  const renderActiveItem = useCallback(({ item }) => {
    if (!item) return null;
    const percent = Math.min(100, Math.max(0, Number(((item.progress || 0) * 100).toFixed(1))));
    const isDownloading = item.status === 'Downloading';
    const isFinalizing = item.status === 'Finalizing';
    const primaryActionLabel = isDownloading ? 'Pause' : isFinalizing ? 'Finalizing' : item.status === 'Error' ? 'Retry' : 'Resume';
    const primaryAction = isDownloading ? pauseDownload : isFinalizing ? null : resumeDownload;
    const statusCfg = getStatusConfig(item.status);
    const fileIcon = getFileIcon(item.filename);
    const eta = getEta(item);

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDownloading ? theme.colors.surfaceTintedStrong : theme.colors.cardBackground,
            borderColor: isDownloading ? theme.colors.cardBorderActive : theme.colors.cardBorder,
          },
        ]}
      >
        <LinearGradient
          colors={isDownloading ? theme.colors.featuredCardGradient : theme.colors.cardGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.cardHeader}>
          <View
            style={[
              styles.fileIconWrap,
              {
                backgroundColor: statusCfg.bg,
                borderColor: `${String(statusCfg.color).startsWith('#') ? statusCfg.color : theme.colors.primary}33`,
              },
            ]}
          >
            <Ionicons name={fileIcon} size={18} color={statusCfg.color} />
          </View>

          <View style={styles.cardTitleWrap}>
            <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
              {item.filename}
            </Text>
            {item.status === 'Error' && Boolean(item.failureReason) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, backgroundColor: 'rgba(239, 68, 68, 0.12)', paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 999, borderCurve: 'continuous' }}>
                <Ionicons name="alert-circle" size={11} color={theme.colors.error} />
                <Text style={{ fontSize: 10, color: theme.colors.error, flex: 1 }} numberOfLines={1}>
                  {item.failureReason}
                </Text>
              </View>
            )}
            <View style={styles.badgeRow}>
              <View style={[styles.statusBadge, { backgroundColor: statusCfg.bg }]}>
                <Ionicons name={statusCfg.icon} size={11} color={statusCfg.color} />
                <Text style={[styles.statusText, { color: statusCfg.color }]}>{item.status}</Text>
              </View>

              {item.source === 'stremio-discover' && (
                <View style={[styles.sourceBadge, { backgroundColor: 'rgba(142, 174, 198, 0.15)', borderColor: 'rgba(142, 174, 198, 0.35)' }]}>
                  <Ionicons name="compass-outline" size={10} color="#8EAEC6" />
                  <Text style={[styles.sourceText, { color: '#8EAEC6' }]}>Stremio</Text>
                </View>
              )}
              {item.source === 'magnet' && (
                <View style={[styles.sourceBadge, { backgroundColor: 'rgba(168, 85, 247, 0.15)', borderColor: 'rgba(168, 85, 247, 0.35)' }]}>
                  <Ionicons name="magnet-outline" size={10} color="#A855F7" />
                  <Text style={[styles.sourceText, { color: '#A855F7' }]}>Magnet</Text>
                </View>
              )}
              {(item.source === 'manual' || item.source === 'deeplink') && (
                <View style={[styles.sourceBadge, { backgroundColor: 'rgba(56, 189, 248, 0.15)', borderColor: 'rgba(56, 189, 248, 0.35)' }]}>
                  <Ionicons name="globe-outline" size={10} color="#38BDF8" />
                  <Text style={[styles.sourceText, { color: '#38BDF8' }]}>Direct</Text>
                </View>
              )}
            </View>
          </View>

          <TouchableOpacity
            style={[styles.quickHeaderBtn, { backgroundColor: statusCfg.bg, opacity: isFinalizing ? 0.65 : 1 }]}
            disabled={isFinalizing}
            onPress={() => {
              if (!isFinalizing && primaryAction) primaryAction(item.id);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={isDownloading ? 'pause' : isFinalizing ? 'sync' : 'play'}
              size={15}
              color={statusCfg.color}
            />
          </TouchableOpacity>
        </View>

        {/* Cinematic Glowing Progress Bar */}
        <View style={[styles.progressTrack, { backgroundColor: theme.colors.borderLight || 'rgba(255, 255, 255, 0.08)' }]}>
          <LinearGradient
            colors={isDownloading ? theme.colors.primaryGradient : [theme.colors.primary, theme.colors.primary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.progressFill, { width: `${percent}%` }]}
          />
        </View>

        {/* Telemetry & Metrics Row */}
        <View style={styles.statsRow}>
          <View style={styles.statsLeft}>
            <Text style={[styles.statsSizeText, { color: theme.colors.textSecondary }]}>
              {formatBytes(item.downloadedSize)} / {item.totalSize ? formatBytes(item.totalSize) : '?'}
            </Text>

            <View style={styles.telemetryPills}>
              {isDownloading && Boolean(item.speed) && (
                <View style={[styles.telemetryPill, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1 }]}>
                  <Ionicons name="speedometer-outline" size={11} color={theme.colors.primary} />
                  <Text style={[styles.telemetryText, { color: theme.colors.primary }]}>
                    {formatBytes(item.speed)}/s
                  </Text>
                </View>
              )}

              {Boolean(item.numPeers) && Number(item.numPeers) > 0 && (
                <View style={[styles.telemetryPill, { backgroundColor: theme.colors.infoLight, borderColor: theme.colors.infoBorder, borderWidth: 1 }]}>
                  <Ionicons name="people-outline" size={11} color={theme.colors.info} />
                  <Text style={[styles.telemetryText, { color: theme.colors.info }]}>
                    {item.numPeers} peers
                  </Text>
                </View>
              )}

              {Boolean(eta) && (
                <View style={[styles.telemetryPill, { backgroundColor: theme.colors.chipNeutral }]}>
                  <Ionicons name="timer-outline" size={11} color={theme.colors.textSecondary} />
                  <Text style={[styles.telemetryText, { color: theme.colors.textSecondary }]}>
                    ETA {eta}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <Text style={[styles.percentText, { color: isDownloading ? theme.colors.primary : theme.colors.text }]}>
            {percent}%
          </Text>
        </View>

        {/* Card Action Row */}
        <View style={styles.actionRow}>
          {item.status === 'Queued' && typeof moveQueueItem === 'function' && (
            <View style={{ flexDirection: 'row', gap: 4, marginRight: 'auto' }}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: theme.colors.chipNeutral, paddingHorizontal: 8 }]}
                onPress={() => moveQueueItem(item.id, 'up')}
                accessibilityLabel="Move up in download queue"
              >
                <Ionicons name="arrow-up" size={13} color={theme.colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: theme.colors.chipNeutral, paddingHorizontal: 8 }]}
                onPress={() => moveQueueItem(item.id, 'down')}
                accessibilityLabel="Move down in download queue"
              >
                <Ionicons name="arrow-down" size={13} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
          )}

          {!isFinalizing && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1 }]}
              onPress={() => primaryAction && primaryAction(item.id)}
            >
              <Ionicons name={isDownloading ? 'pause' : 'play'} size={14} color={theme.colors.primary} />
              <Text style={[styles.actionBtnText, { color: theme.colors.primary }]}>{primaryActionLabel}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: theme.colors.errorLight, borderColor: theme.colors.errorBorder, borderWidth: 1 }]}
            onPress={() => cancelDownload(item.id)}
          >
            <Ionicons name="close" size={14} color={theme.colors.error} />
            <Text style={[styles.actionBtnText, { color: theme.colors.error }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [theme, pauseDownload, resumeDownload, cancelDownload, moveQueueItem]);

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
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.cardBackground,
            borderColor: isItemClip ? theme.colors.errorBorder : theme.colors.cardBorder,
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
              styles.fileIconWrap,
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

          <View style={styles.cardTitleWrap}>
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

        <View style={styles.actionRow}>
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
                <Ionicons name="play" size={14} color={theme.colors.onPrimary || '#FFFFFF'} />
                <Text style={[styles.playBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Play</Text>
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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />
      <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} />

      {/* Cinematic Header */}
      <View style={styles.headerWrap}>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.heroTitle, { color: theme.colors.text }]}>Transfers</Text>
          <View style={styles.subtitleRow}>
            <Text style={[styles.heroSubtitle, { color: theme.colors.textSecondary }]}>
              {activeSegment === 'queue'
                ? `${activeDownloads.length} active transfer${activeDownloads.length !== 1 ? 's' : ''}`
                : `${completedDownloads.length} completed file${completedDownloads.length !== 1 ? 's' : ''}`}
            </Text>
            {activeSegment === 'queue' && totalSpeed > 0 && (
              <View style={[styles.speedHeaderBadge, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
                <Ionicons name="speedometer" size={11} color={theme.colors.primary} />
                <Text style={[styles.speedHeaderBadgeText, { color: theme.colors.primary }]}>
                  {formatBytes(totalSpeed)}/s
                </Text>
              </View>
            )}
          </View>
        </View>

        {activeSegment === 'finished' && Boolean(completedDownloads.length) && (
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
          { key: 'queue', label: 'Active Queue', icon: 'time', count: activeDownloads.length },
          { key: 'finished', label: 'Completed', icon: 'checkmark-circle', count: completedDownloads.length },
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

      <Animated.View
        style={[
          styles.contentWrap,
          {
            opacity: segmentAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
            transform: [{
              translateX: segmentAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [segmentDirRef.current * 18, 0],
              }),
            }],
          },
        ]}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
          style={styles.keyboardWrap}
        >
          {activeSegment === 'queue' ? (
            <FlatList
              key="active-downloads-list"
              data={activeDownloads}
              renderItem={renderActiveItem}
              keyExtractor={(item, index) => item?.id || item?.url || index.toString()}
              contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={6}
              maxToRenderPerBatch={8}
              windowSize={7}
              removeClippedSubviews={false}
              ListHeaderComponent={
                <View
                  style={[
                    styles.composer,
                    {
                      backgroundColor: theme.colors.cardBackground,
                      borderColor: isInputFocused ? theme.colors.cardBorderActive : theme.colors.cardBorder,
                    },
                    theme.shadows?.card,
                  ]}
                >
                  <LinearGradient
                    colors={theme.colors.cardGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.composerGradient}
                  >
                    <View style={styles.composerInner}>
                      <View style={styles.composerHeaderRow}>
                        <View style={[styles.composerIconWrap, { backgroundColor: theme.colors.primaryLight }]}>
                          <Ionicons name="cloud-download-outline" size={14} color={theme.colors.primary} />
                        </View>
                        <Text style={[styles.composerTitle, { color: theme.colors.text }]}>
                          Add Media Stream or Magnet
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.inputRow,
                          {
                            backgroundColor: theme.colors.inputBackground,
                            borderColor: isInputFocused ? theme.colors.primary : theme.colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="link-outline"
                          size={18}
                          color={isInputFocused ? theme.colors.primary : theme.colors.textSecondary}
                          style={styles.inputLeadingIcon}
                        />
                        <TextInput
                          style={[styles.input, { color: theme.colors.text }]}
                          placeholder="Paste HTTP stream, torrent or magnet link..."
                          placeholderTextColor={theme.colors.textSecondary}
                          value={url}
                          onChangeText={setUrl}
                          onFocus={() => setIsInputFocused(true)}
                          onBlur={() => setIsInputFocused(false)}
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                        {Boolean(url) && (
                          <TouchableOpacity onPress={handleClearInput} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={styles.composerActions}>
                        <TouchableOpacity
                          style={[styles.ghostBtn, { borderColor: theme.colors.pillBorder, backgroundColor: theme.colors.surfaceTinted }]}
                          onPress={handlePaste}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="clipboard-outline" size={15} color={theme.colors.text} />
                          <Text style={[styles.ghostBtnText, { color: theme.colors.text }]}>Paste Link</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.primaryBtn, theme.shadows?.accentGlow]}
                          onPress={handleAdd}
                          activeOpacity={0.8}
                        >
                          <LinearGradient
                            colors={theme.colors.primaryGradient}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.primaryBtnGradient}
                          >
                            <Ionicons name="arrow-down-circle-outline" size={15} color={theme.colors.onPrimary || '#FFFFFF'} />
                            <Text style={[styles.primaryBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Start Download</Text>
                          </LinearGradient>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </LinearGradient>
                </View>
              }
              ListEmptyComponent={
                <EmptyState
                  icon="cloud-download-outline"
                  title="Queue is Empty"
                  subtitle="Paste a Stremio stream URL, direct media link, or torrent magnet above to download offline."
                  colors={theme.colors}
                />
              }
            />
          ) : (
            <FlatList
              key="completed-downloads-list"
              data={completedDownloads}
              renderItem={renderCompletedItem}
              keyExtractor={(item, index) => item?.id || item?.url || index.toString()}
              contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={6}
              maxToRenderPerBatch={8}
              windowSize={7}
              removeClippedSubviews={false}
              ListEmptyComponent={
                <EmptyState
                  icon="checkmark-done-circle-outline"
                  title="No Completed Downloads"
                  subtitle="Finished video streams, audio, and trimmed clips will appear here ready for playback."
                  colors={theme.colors}
                />
              }
            />
          )}
        </KeyboardAvoidingView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  contentWrap: { flex: 1 },
  keyboardWrap: { flex: 1 },
  list: { padding: 16, paddingBottom: 110 },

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
  heroTitle: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  heroSubtitle: { fontSize: 13, fontWeight: '500' },
  speedHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  speedHeaderBadgeText: { fontSize: 11, fontWeight: '700' },
  clearBtn: {
    borderRadius: 999,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  clearBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  clearBtnText: { fontSize: 12, fontWeight: '700' },
  segmentWrap: { marginHorizontal: 16, marginVertical: 12 },

  // Composer
  composer: {
    borderWidth: 1,
    borderRadius: 20,
    borderCurve: 'continuous',
    marginBottom: 16,
    overflow: 'hidden',
    elevation: 4,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
  },
  composerGradient: { flex: 1 },
  composerInner: { padding: 16 },
  composerHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },
  composerIconWrap: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerTitle: { fontSize: 13, fontWeight: '700' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    height: 48,
  },
  inputLeadingIcon: { marginRight: 8 },
  input: { flex: 1, fontSize: 14 },
  composerActions: {
    marginTop: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  ghostBtn: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  ghostBtnText: { fontSize: 13, fontWeight: '600' },
  primaryBtn: {
    flex: 1.35,
    height: 44,
    borderRadius: 999,
    overflow: 'hidden',
  },
  primaryBtnGradient: {
    flex: 1,
    height: '100%',
    width: '100%',
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },

  // Download Cards
  card: {
    borderWidth: 1,
    borderRadius: 18,
    borderCurve: 'continuous',
    padding: 16,
    marginBottom: 14,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 10,
      },
      android: {
        elevation: 0,
      },
    }),
    overflow: 'hidden',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  fileIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cardTitleWrap: { flex: 1, gap: 4 },
  filename: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderCurve: 'continuous',
    gap: 4,
  },
  statusText: { fontSize: 11, fontWeight: '600' },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    gap: 3,
  },
  sourceText: { fontSize: 10, fontWeight: '700' },
  quickHeaderBtn: {
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Progress Bar
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressFill: { height: '100%', borderRadius: 999 },

  // Stats & Telemetry
  statsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statsLeft: { flex: 1, gap: 4 },
  statsSizeText: { fontSize: 12, fontWeight: '600' },
  telemetryPills: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  telemetryText: { fontSize: 11, fontWeight: '600' },
  percentText: { fontSize: 14, fontWeight: '600', letterSpacing: -0.2, marginLeft: 8 },

  // Action Buttons
  actionRow: {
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
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  playBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
});
