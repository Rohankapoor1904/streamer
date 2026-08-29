import React, { useMemo } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../utils/formatters';
import { darkTheme, lightTheme, timeAgo } from '../styles/theme';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';

export default function CompletedScreen() {
  const { downloads, clearCompleted, cancelDownload, settings } = useDownloads();
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const navigation = useNavigation();
  const completedDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'Completed'),
    [downloads]
  );

  const handleShowInfo = async (item) => {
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
  };

  const handleShare = async (fileUri) => {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert('Unavailable', 'Sharing is not available on this platform.');
      return;
    }
    await Sharing.shareAsync(fileUri);
  };

  const handlePlay = (item) => {
    if (item.fileUri) {
      navigation.navigate('Player', { url: item.fileUri, title: item.filename });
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
    <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.iconWrap, { backgroundColor: theme.colors.successLight }]}>
          <Ionicons
            name={isVideo(item.filename) ? 'videocam' : 'document'}
            size={16}
            color={theme.colors.success}
          />
        </View>
        <View style={styles.titleWrap}>
          <Text style={[styles.filename, { color: theme.colors.text }]} numberOfLines={1}>
            {item.filename}
          </Text>
          <View style={styles.metaInline}>
            <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
              {formatBytes(item.totalSize)}
            </Text>
            <Text style={[styles.metaDot, { color: theme.colors.textSecondary }]}>•</Text>
            <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>
              {timeAgo(item.addedAt)}
            </Text>
          </View>
        </View>
        <View style={[styles.doneChip, { backgroundColor: theme.colors.successLight }]}>
          <Ionicons name="checkmark" size={10} color={theme.colors.success} />
          <Text style={[styles.doneChipText, { color: theme.colors.success }]}>Done</Text>
        </View>
      </View>

      <View style={styles.actions}>
        {isVideo(item.filename) && (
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
        {!!completedDownloads.length && (
          <TouchableOpacity style={[styles.clearBtn, { backgroundColor: theme.colors.errorLight }]} onPress={clearCompleted}>
            <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
            <Text style={[styles.clearBtnText, { color: theme.colors.error }]}>Clear All</Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        data={completedDownloads}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={(
          <View style={styles.emptyWrap}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.colors.chipNeutral }]}>
              <Ionicons name="checkmark-done-outline" size={36} color={theme.colors.textSecondary} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No completed downloads</Text>
            <Text style={[styles.emptySubtitle, { color: theme.colors.textSecondary }]}>
              Finished files will appear here.
            </Text>
          </View>
        )}
      />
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
  list: { padding: 16, paddingBottom: 100 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, marginBottom: 12 },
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
  emptyWrap: { marginTop: 40, alignItems: 'center' },
  emptyIcon: { width: 80, height: 80, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySubtitle: { marginTop: 6, fontSize: 13 },
});
