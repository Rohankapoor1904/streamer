/**
 * ErrorLogsModal
 * Full-screen viewer for the app's persistent error log. Shows every captured
 * error source in one merged list:
 *   - APP      manual logError/logWarning/logInfo calls
 *   - CONSOLE  console.error / console.warn (incl. unhandled promise rejections)
 *   - GLOBAL   fatal JS errors (ErrorUtils global handler)
 *   - NATIVE   Java/Kotlin uncaught exceptions (e.g. OutOfMemoryError)
 *   - SYSTEM   lifecycle markers (app starts)
 * Supports level filtering, per-entry detail expansion, share-as-text, clear.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  LayoutAnimation,
  Platform,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import AnimatedSheetModal from './AnimatedSheetModal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getAllLogs, exportLogsAsText, clearLogs } from '../utils/logger';
import { useTheme } from '../context/ThemeContext';

const LEVEL_COLORS = {
  ERROR: '#EF4444',
  WARNING: '#F59E0B',
  INFO: '#3B82F6',
};

const SOURCE_LABELS = {
  app: 'APP',
  console: 'CONSOLE',
  global: 'GLOBAL',
  native: 'NATIVE',
  lifecycle: 'SYSTEM',
  render: 'RENDER',
};

const FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'ERROR', label: 'Errors' },
  { key: 'WARNING', label: 'Warnings' },
  { key: 'INFO', label: 'Info' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatTimestamp = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getDate())} ${MONTHS[date.getMonth()]} · ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const LogRow = ({ entry, expanded, onToggle, colors }) => {
  const levelColor = LEVEL_COLORS[entry.level] || colors.textTertiary;
  const sourceKey = entry.metadata?.source;
  const sourceLabel = SOURCE_LABELS[sourceKey] || null;
  const stack = entry.metadata?.stack || entry.metadata?.componentStack || '';
  const metadata = entry.metadata || {};
  const metadataJson = useMemo(() => {
    try {
      return JSON.stringify(metadata, null, 2);
    } catch (_) {
      return '';
    }
  }, [metadata]);

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onToggle}
      style={[styles.row, { backgroundColor: colors.surfaceElevated, borderLeftColor: levelColor }]}
    >
      <View style={styles.rowHeader}>
        <View style={[styles.levelBadge, { backgroundColor: `${levelColor}22` }]}>
          <Text style={[styles.levelBadgeText, { color: levelColor }]}>{entry.level}</Text>
        </View>
        {sourceLabel ? (
          <View style={[styles.sourceBadge, { borderColor: colors.border }]}>
            <Text style={[styles.sourceBadgeText, { color: colors.textTertiary }]}>{sourceLabel}</Text>
          </View>
        ) : null}
        <Text style={[styles.timeText, { color: colors.textTertiary }]}>
          {formatTimestamp(entry.timestamp)}
        </Text>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={14}
          color={colors.textTertiary}
        />
      </View>

      <Text
        style={[styles.messageText, { color: colors.text }]}
        numberOfLines={expanded ? undefined : 3}
      >
        {entry.message}
      </Text>

      {expanded ? (
        <View style={styles.detailBlock}>
          {metadataJson && metadataJson !== '{}' ? (
            <Text style={[styles.detailText, { color: colors.textSecondary }]}>
              {metadataJson}
            </Text>
          ) : null}
          {stack ? (
            <View style={[styles.stackBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.stackText, { color: colors.textSecondary }]} selectable>
                {stack}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const ErrorLogsModal = ({ visible, onClose }) => {
  const { theme } = useTheme();
  const colors = theme.colors;
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [expandedKey, setExpandedKey] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const entries = await getAllLogs();
      setLogs([...entries].reverse()); // newest first
    } catch (_) {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      setExpandedKey(null);
      loadLogs();
    }
  }, [visible, loadLogs]);

  const counts = useMemo(() => {
    const map = { ALL: logs.length, ERROR: 0, WARNING: 0, INFO: 0 };
    logs.forEach((entry) => {
      if (map[entry.level] != null) map[entry.level] += 1;
    });
    return map;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    if (filter === 'ALL') return logs;
    return logs.filter((entry) => entry.level === filter);
  }, [logs, filter]);

  const handleShare = useCallback(async () => {
    try {
      const text = await exportLogsAsText();
      await Share.share({ message: text });
    } catch (_) { /* user cancelled or share unavailable */ }
  }, []);

  const handleClear = useCallback(() => {
    Alert.alert('Clear Logs', 'Delete all captured error logs?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await clearLogs();
          await loadLogs();
        },
      },
    ]);
  }, [loadLogs]);

  const renderItem = useCallback(({ item, index }) => {
    const key = `${item.timestamp}-${index}`;
    return (
      <LogRow
        entry={item}
        expanded={expandedKey === key}
        onToggle={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setExpandedKey(expandedKey === key ? null : key);
        }}
        colors={colors}
      />
    );
  }, [expandedKey, colors]);

  return (
    <AnimatedSheetModal
      visible={visible}
      variant="fullscreen"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity style={styles.headerBtn} onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Error Logs</Text>
            <Text style={[styles.headerSubtitle, { color: colors.textTertiary }]}>
              {loading ? 'Loading…' : `${logs.length} entries`}
            </Text>
          </View>
          <TouchableOpacity style={styles.headerBtn} onPress={handleShare} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="share-social-outline" size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {/* Level filter chips */}
        <View style={styles.filterRow}>
          {FILTERS.map(({ key, label }) => {
            const active = filter === key;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => {
                  if (filter === key) return;
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  setFilter(key);
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? (colors.badgeBg || colors.primaryLight) : (colors.surfaceTinted || colors.surfaceElevated),
                    borderColor: active ? (colors.cardBorderActive || colors.primary) : (colors.pillBorder || colors.border),
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? colors.primary : colors.textSecondary },
                  ]}
                >
                  {label}{counts[key] != null ? ` (${counts[key]})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Log list */}
        {loading && logs.length === 0 ? (
          <View style={styles.centerBlock}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : filteredLogs.length === 0 ? (
          <View style={styles.centerBlock}>
            <Ionicons name="checkmark-done-circle-outline" size={52} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No logs</Text>
            <Text style={[styles.emptySubtitle, { color: colors.textTertiary }]}>
              Errors, warnings and crashes will appear here as they happen.
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredLogs}
            keyExtractor={(item, index) => `${item.timestamp}-${index}`}
            renderItem={renderItem}
            contentContainerStyle={styles.listContent}
            initialNumToRender={12}
            maxToRenderPerBatch={12}
          />
        )}

        {/* Footer actions */}
        <View style={[styles.footer, { borderTopColor: colors.glassBorder || colors.border, backgroundColor: colors.glassBackgroundStrong || colors.surface }]}>
          <TouchableOpacity style={[styles.footerBtn, { backgroundColor: colors.surfaceTinted || colors.surfaceElevated, borderColor: colors.cardBorder || colors.border }]} onPress={handleShare}>
            <Ionicons name="share-outline" size={16} color={colors.primary} />
            <Text style={[styles.footerBtnText, { color: colors.primary }]}>Share All</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.footerBtn, { backgroundColor: colors.errorLight, borderColor: colors.errorBorder || LEVEL_COLORS.ERROR }]} onPress={handleClear}>
            <Ionicons name="trash-outline" size={16} color={LEVEL_COLORS.ERROR} />
            <Text style={[styles.footerBtnText, { color: LEVEL_COLORS.ERROR }]}>Clear</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </AnimatedSheetModal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  listContent: {
    padding: 12,
    paddingBottom: 24,
    gap: 8,
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  row: {
    borderRadius: 14,
    borderCurve: 'continuous',
    borderLeftWidth: 3,
    padding: 12,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  levelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  levelBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  sourceBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  sourceBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  timeText: {
    fontSize: 11,
    marginLeft: 'auto',
    marginRight: 4,
  },
  messageText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  detailBlock: {
    marginTop: 10,
    gap: 8,
  },
  detailText: {
    fontSize: 11,
    fontFamily: 'monospace',
  },
  stackBox: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    maxHeight: 220,
  },
  stackText: {
    fontSize: 10,
    fontFamily: 'monospace',
    lineHeight: 14,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  footerBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default ErrorLogsModal;
