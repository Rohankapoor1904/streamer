import React, { useState, useCallback } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View, KeyboardAvoidingView, Platform, Modal, ActivityIndicator, NativeModules } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDownloadApp } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import ErrorLogsModal from '../components/ErrorLogsModal';
import AmbientGlow from '../components/AmbientGlow';
import { clearContinueList } from '../utils/continueWatching';
import * as FileSystem from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import AppUpdateModal from '../components/AppUpdateModal';
import { checkForAppUpdates, getAppVersion } from '../utils/AppUpdateService';

import { Image } from 'expo-image';

const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const ONBOARDING_COMPLETED_KEY = '@adm_onboarding_completed';

const LANGUAGES = [
  { code: 'None', name: 'None / Original', flag: '🌐' },
  { code: 'English', name: 'English', flag: '🇬🇧' },
  { code: 'Hindi', name: 'Hindi', flag: '🇮🇳' },
  { code: 'Spanish', name: 'Spanish', flag: '🇪🇸' },
  { code: 'French', name: 'French', flag: '🇫🇷' },
  { code: 'German', name: 'German', flag: '🇩🇪' },
  { code: 'Italian', name: 'Italian', flag: '🇮🇹' },
  { code: 'Portuguese', name: 'Portuguese', flag: '🇵🇹' },
  { code: 'Russian', name: 'Russian', flag: '🇷🇺' },
  { code: 'Japanese', name: 'Japanese', flag: '🇯🇵' },
  { code: 'Korean', name: 'Korean', flag: '🇰🇷' },
  { code: 'Chinese', name: 'Chinese', flag: '🇨🇳' },
];

const formatBytes = (bytes) => {
  if (bytes === 0 || bytes == null) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const getDirectorySizeRecursive = async (dirUri) => {
  let total = 0;
  try {
    const info = await FileSystem.getInfoAsync(dirUri);
    if (!info.exists) return 0;
    if (!info.isDirectory) return info.size || 0;
    const entries = await FileSystem.readDirectoryAsync(dirUri).catch(() => []);
    for (const entry of entries) {
      const entryUri = dirUri.endsWith('/') ? `${dirUri}${entry}` : `${dirUri}/${entry}`;
      try {
        const entryInfo = await FileSystem.getInfoAsync(entryUri);
        if (entryInfo.exists) {
          if (entryInfo.isDirectory) {
            total += await getDirectorySizeRecursive(entryUri);
          } else {
            total += entryInfo.size || 0;
          }
        }
      } catch (_) {}
    }
  } catch (_) {}
  return total;
};

export default function SettingsScreen() {
  const { settings, updateSettings, clearCompleted } = useDownloadApp();
  const safeSettings = settings || {};
  const { theme, themeMode, setThemeMode, accentColor, setAccentColor, accents } = useTheme();
  const navigation = useNavigation();
  const [cacheSize, setCacheSize] = useState(null);
  const [showLangModal, setShowLangModal] = useState(false);
  const [logsModalVisible, setLogsModalVisible] = useState(false);

  const [gatewayInfo, setGatewayInfo] = useState({
    status: 'checking',
    host: '127.0.0.1',
    port: 3045,
    uptimeSec: 0,
    torrents: 0,
    activeStreams: 0,
  });
  const [isTesting, setIsTesting] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [pendingUpdate, setPendingUpdate] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  const handleManualCheckUpdates = async () => {
    setIsCheckingUpdate(true);
    try {
      const update = await checkForAppUpdates({ force: true });
      if (update && update.hasUpdate) {
        setPendingUpdate(update);
        setShowUpdateModal(true);
      } else {
        Alert.alert('Streamer is up to date', `You are on the latest version (v${getAppVersion()}).`);
      }
    } catch (err) {
      Alert.alert('Update Check Failed', err?.message || 'Could not connect to update server.');
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const fetchGatewayInfo = async (showFeedback = false) => {
    if (showFeedback) setIsTesting(true);
    try {
      const stored = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
      let targetHost = '127.0.0.1';
      let targetPort = 3045;
      if (stored) {
        const cleaned = stored.trim().replace(/^https?:\/\//i, '').split('/')[0];
        const [h, pStr] = cleaned.split(':');
        if (h) targetHost = h;
        if (pStr && Number(pStr)) targetPort = Number(pStr);
      }

      const ctrl = new AbortController();
      const tmo = setTimeout(() => ctrl.abort(), 2000);
      const res = await fetch(`http://${targetHost}:${targetPort}/api/health`, { signal: ctrl.signal });
      clearTimeout(tmo);

      if (res.ok) {
        const data = await res.json();
        setGatewayInfo({
          status: 'online',
          host: data.host || targetHost,
          port: data.port || targetPort,
          uptimeSec: data.uptimeSec || 0,
          torrents: data.torrents || 0,
          activeStreams: data.activeStreams || 0,
        });
        if (showFeedback) {
          Alert.alert('Connection Successful', `Connected to local torrent gateway at ${targetHost}:${targetPort}.`);
        }
      } else {
        throw new Error('non-ok response');
      }
    } catch (_) {
      setGatewayInfo(prev => ({
        ...prev,
        status: 'offline',
      }));
      if (showFeedback) {
        Alert.alert('Connection Failed', 'Could not reach local torrent gateway. Make sure the app is running in an environment with Node.js support.');
      }
    } finally {
      if (showFeedback) setIsTesting(false);
    }
  };

  const restartGateway = async () => {
    try {
      const node = require('nodejs-mobile-react-native');
      if (node && node.channel) {
        node.channel.send(JSON.stringify({ type: 'gatewayStart' }));
        Alert.alert('Gateway Restarted', 'Sent start command to embedded Node.js process.');
        setTimeout(() => fetchGatewayInfo(false), 1500);
      } else {
        Alert.alert('Not Supported', 'Node.js background module is not active in this environment.');
      }
    } catch (e) {
      Alert.alert('Error', 'Failed to restart Node.js background process.');
    }
  };

  const computeCacheSize = async () => {
    let total = 0;
    try {
      // 1. Check Native Android AppStorage module first for OS-level accuracy
      if (Platform.OS === 'android' && NativeModules?.AppStorage?.getTotalStorageSize) {
        try {
          const nativeStorage = await NativeModules.AppStorage.getTotalStorageSize();
          if (nativeStorage && typeof nativeStorage.totalBytes === 'number' && nativeStorage.totalBytes > 0) {
            total = nativeStorage.totalBytes;
          }
        } catch (_) {}
      }

      // 2. If total is not populated by native module, calculate via FileSystem recursively
      if (total === 0) {
        // A. FileSystem cache directory (expo-image, http cache, etc.)
        const cacheDir = FileSystem.cacheDirectory;
        if (cacheDir) {
          total += await getDirectorySizeRecursive(cacheDir);
        }

        // B. Document directory (all clips, downloaded files, and streaming temp buffers)
        const docDir = FileSystem.documentDirectory;
        if (docDir) {
          total += await getDirectorySizeRecursive(docDir);
        }
      }

      // 3. Embedded Torrent gateway cache
      try {
        const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        let targetHost = '127.0.0.1';
        let targetPort = 3045;
        if (storedHost) {
          const cleaned = storedHost.trim().replace(/^https?:\/\//i, '').split('/')[0];
          const [h, pStr] = cleaned.split(':');
          if (h) targetHost = h;
          if (pStr && Number(pStr)) targetPort = Number(pStr);
        }
        const ctrl = new AbortController();
        const tmo = setTimeout(() => ctrl.abort(), 1500);
        const res = await fetch(`http://${targetHost}:${targetPort}/api/cache-size`, { signal: ctrl.signal });
        clearTimeout(tmo);
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data.size === 'number') {
            total += data.size;
          }
        }
      } catch (_) { }

      setCacheSize(total);
    } catch (_) {
      setCacheSize(0);
    }
  };

  const clearCache = async () => {
    try {
      let freedBytes = 0;

      // 1. Native AppStorage clean if available on Android
      //    Returns { success, freedBytes } reflecting the true cleared size.
      if (Platform.OS === 'android' && NativeModules?.AppStorage?.clearAppCache) {
        try {
          const clearResult = await NativeModules.AppStorage.clearAppCache(true);
          if (clearResult && typeof clearResult.freedBytes === 'number') {
            freedBytes += clearResult.freedBytes;
          }
        } catch (_) {}
      }

      // 2. Native image disk and memory caches
      try {
        if (Image && Image.clearDiskCache) {
          await Image.clearDiskCache();
        }
        if (Image && Image.clearMemoryCache) {
          await Image.clearMemoryCache();
        }
      } catch (_) {}

      // 3. Clear FileSystem.cacheDirectory
      const cacheDir = FileSystem.cacheDirectory;
      if (cacheDir) {
        const entries = await FileSystem.readDirectoryAsync(cacheDir).catch(() => []);
        await Promise.all(entries.map(async (e) => {
          try {
            const entryUri = cacheDir.endsWith('/') ? `${cacheDir}${e}` : `${cacheDir}/${e}`;
            await FileSystem.deleteAsync(entryUri, { idempotent: true });
          } catch (_) { }
        }));
      }

      // 4. Clear temporary files and clips in document directory
      const docDir = FileSystem.documentDirectory;
      if (docDir) {
        const docEntries = await FileSystem.readDirectoryAsync(docDir).catch(() => []);
        await Promise.all(
          docEntries
            .filter((name) => 
              name.startsWith('tmp_') || 
              name.startsWith('cache_') || 
              name.endsWith('.tmp') || 
              name.startsWith('hls_') ||
              name === 'clips'
            )
            .map(async (name) => {
              try {
                const entryUri = docDir.endsWith('/') ? `${docDir}${name}` : `${docDir}/${name}`;
                await FileSystem.deleteAsync(entryUri, { idempotent: true });
              } catch (_) { }
            })
        );
      }

      // 5. Torrent gateway cache
      try {
        const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        let targetHost = '127.0.0.1';
        let targetPort = 3045;
        if (storedHost) {
          const cleaned = storedHost.trim().replace(/^https?:\/\//i, '').split('/')[0];
          const [h, pStr] = cleaned.split(':');
          if (h) targetHost = h;
          if (pStr && Number(pStr)) targetPort = Number(pStr);
        }
        await fetch(`http://${targetHost}:${targetPort}/api/clear-cache`, { method: 'GET' }).catch(() => {});
      } catch (_) {}

      await computeCacheSize();
      Alert.alert(
        'Done',
        freedBytes > 0
          ? `Cleared ${formatBytes(freedBytes)} of app cache and temporary media.`
          : 'App cache and temporary media cleared.'
      );
    } catch (err) {
      Alert.alert('Error', 'Failed to clear cache.');
    }
  };

  useFocusEffect(
    useCallback(() => {
      computeCacheSize();
      fetchGatewayInfo();
    }, [])
  );

  const SectionHeader = ({ icon, title }) => (
    <View style={styles.sectionHeader}>
      <View style={[styles.sectionIcon, { backgroundColor: theme.colors.primaryLight, borderColor: theme.colors.glassBorderGlow }]}>
        <Ionicons name={icon} size={14} color={theme.colors.primary} />
      </View>
      <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>{title}</Text>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <AmbientGlow color={theme.colors.primary} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.pageTitle, { color: theme.colors.text }]}>Settings</Text>

          {/* Appearance & Theme */}
          <SectionHeader icon="color-palette-outline" title="Appearance & Theme" />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            {/* Theme Mode Selector */}
            <Text style={[styles.label, { color: theme.colors.text, marginBottom: 8 }]}>Theme Mode</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
              {[
                { key: 'dark', label: 'Dark', icon: 'moon-outline' },
                { key: 'pureBlack', label: 'OLED Black', icon: 'ellipse' },
                { key: 'light', label: 'Light', icon: 'sunny-outline' },
              ].map(({ key, label, icon }) => {
                const isActive = themeMode === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingVertical: 9,
                      borderRadius: 999,
                      borderCurve: 'continuous',
                      borderWidth: 1,
                      borderColor: isActive ? theme.colors.primary : theme.colors.border,
                      backgroundColor: isActive ? theme.colors.primaryLight : theme.colors.inputBackground,
                      gap: 6,
                    }}
                    onPress={() => setThemeMode(key)}
                  >
                    <Ionicons name={icon} size={14} color={isActive ? theme.colors.primary : theme.colors.textSecondary} />
                    <Text style={{ color: isActive ? theme.colors.primary : theme.colors.textSecondary, fontWeight: isActive ? '800' : '600', fontSize: 12 }}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Accent Color Picker */}
            <Text style={[styles.label, { color: theme.colors.text, marginBottom: 10 }]}>Accent Color</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, alignItems: 'center', paddingVertical: 4, marginBottom: 4 }}>
              {Object.keys(accents || {}).map((key) => {
                const item = accents?.[key];
                if (!item) return null;
                const isActive = accentColor === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[
                      styles.accentSwatchOuter,
                      { borderColor: isActive ? item.primary : 'transparent' },
                    ]}
                    onPress={() => setAccentColor?.(key)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.accentSwatch,
                        {
                          backgroundColor: item.primary,
                          elevation: isActive ? 6 : 2,
                          shadowColor: item.primary,
                          shadowOpacity: isActive ? 0.55 : 0.2,
                        },
                      ]}
                    >
                      {isActive && (
                        <Ionicons name="checkmark" size={16} color="#fff" />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={{ fontSize: 12, color: theme?.colors?.textSecondary || '#A1A8BA', fontWeight: '600', marginTop: 2 }}>
              {accents?.[accentColor]?.name || 'Custom'}
            </Text>
          </View>

          {/* Downloads */}
          <SectionHeader icon="speedometer-outline" title="Downloads" />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="refresh-outline" size={18} color={theme.colors.textSecondary} />
                <Text style={[styles.label, { color: theme.colors.text }]}>Auto retry on failure</Text>
              </View>
              <Switch
                value={safeSettings.autoRetry ?? true}
                onValueChange={(val) => updateSettings?.({ autoRetry: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(245, 158, 11, 0.16)' }}
                thumbColor={(safeSettings.autoRetry ?? true) ? (theme?.colors?.primary || '#F59E0B') : '#F4F4F5'}
              />
            </View>

            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="wifi-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>Wi-Fi Only</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>Download media only when connected to Wi-Fi</Text>
                </View>
              </View>
              <Switch
                value={safeSettings.wifiOnly ?? false}
                onValueChange={(val) => updateSettings?.({ wifiOnly: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(245, 158, 11, 0.16)' }}
                thumbColor={(safeSettings.wifiOnly ?? false) ? (theme?.colors?.primary || '#F59E0B') : '#F4F4F5'}
              />
            </View>

            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="warning-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>Low storage warning</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>Warn before starting downloads if space &lt; 250MB</Text>
                </View>
              </View>
              <Switch
                value={safeSettings.lowStorageWarning ?? true}
                onValueChange={(val) => updateSettings?.({ lowStorageWarning: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(245, 158, 11, 0.16)' }}
                thumbColor={(safeSettings.lowStorageWarning ?? true) ? (theme?.colors?.primary || '#F59E0B') : '#F4F4F5'}
              />
            </View>

            <View style={[styles.row, styles.rowNoBorder]}>
              <View style={styles.rowLabel}>
                <Ionicons name="layers-outline" size={18} color={theme?.colors?.textSecondary || '#A1A8BA'} />
                <Text style={[styles.label, { color: theme?.colors?.text || '#FFFFFF' }]}>Max concurrent</Text>
              </View>
              <View style={styles.counter}>
                <TouchableOpacity
                  style={[styles.countBtn, { backgroundColor: theme?.colors?.inputBackground || 'rgba(20, 22, 29, 0.85)' }]}
                  onPress={() => updateSettings?.({ maxConcurrent: Math.max(1, (safeSettings.maxConcurrent || 3) - 1) })}
                >
                  <Ionicons name="remove" size={16} color={theme?.colors?.text || '#FFFFFF'} />
                </TouchableOpacity>
                <Text style={[styles.countValue, { color: theme?.colors?.text || '#FFFFFF' }]}>{safeSettings.maxConcurrent ?? 3}</Text>
                <TouchableOpacity
                  style={[styles.countBtn, { backgroundColor: theme?.colors?.inputBackground || 'rgba(20, 22, 29, 0.85)' }]}
                  onPress={() => updateSettings?.({ maxConcurrent: Math.min(5, (safeSettings.maxConcurrent || 3) + 1) })}
                >
                  <Ionicons name="add" size={16} color={theme?.colors?.text || '#FFFFFF'} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Audio Preference */}
          <SectionHeader icon="volume-high-outline" title="Audio Preference" />
          <View style={[styles.card, { backgroundColor: theme?.colors?.surface || '#14161D', borderColor: theme?.colors?.border || '#1F2432' }]}>
            <Text style={[styles.hint, { color: theme?.colors?.textSecondary || '#A1A8BA', marginBottom: 12 }]}>
              Prioritize torrent and stream sources matching your preferred language.
            </Text>
            <TouchableOpacity
              style={[styles.selectBox, { backgroundColor: theme?.colors?.inputBackground || 'rgba(20, 22, 29, 0.85)', borderColor: theme?.colors?.border || '#1F2432' }]}
              onPress={() => setShowLangModal(true)}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 18 }}>
                  {LANGUAGES.find(l => l.code === (safeSettings.audioLanguage || 'None'))?.flag || '🌐'}
                </Text>
                <Text style={[styles.selectValue, { color: theme?.colors?.text || '#FFFFFF' }]}>
                  {LANGUAGES.find(l => l.code === (safeSettings.audioLanguage || 'None'))?.name || 'None / Original'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme?.colors?.textSecondary || '#A1A8BA'} />
            </TouchableOpacity>
          </View>


          {/* Torrent Gateway */}
          <SectionHeader icon="server-outline" title="Torrent Gateway" />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[
                  styles.statusDot,
                  {
                    backgroundColor: gatewayInfo.status === 'online' ? theme.colors.success : gatewayInfo.status === 'checking' ? theme.colors.warning : theme.colors.error,
                  },
                ]} />
                <Text style={[styles.label, { color: theme.colors.text }]}>
                  {gatewayInfo.status === 'online' ? 'Online' : gatewayInfo.status === 'checking' ? 'Checking...' : 'Offline'}
                </Text>
                {gatewayInfo.status === 'online' && (
                  <View style={[styles.gatewayBadge, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.border, borderWidth: 1 }]}>
                    <Text style={[styles.gatewayBadgeText, { color: theme.colors.success }]}>Live</Text>
                  </View>
                )}
              </View>
              {gatewayInfo.status === 'online' && (
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, fontWeight: '600' }}>
                  Port: {gatewayInfo.port}
                </Text>
              )}
            </View>

            {gatewayInfo.status === 'online' && (
              <View style={{ marginBottom: 12, padding: 12, borderRadius: 12, backgroundColor: theme.colors.inputBackground, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="time-outline" size={13} color={theme.colors.textSecondary} />
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                    Uptime: {Math.floor(gatewayInfo.uptimeSec / 60)}m {gatewayInfo.uptimeSec % 60}s
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="play-circle-outline" size={13} color={theme.colors.textSecondary} />
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                    Active Streams: {gatewayInfo.activeStreams}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="magnet-outline" size={13} color={theme.colors.textSecondary} />
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                    Loaded Torrents: {gatewayInfo.torrents}
                  </Text>
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.primary, flex: 1, justifyContent: 'center' }]}
                onPress={() => fetchGatewayInfo(true)}
                disabled={isTesting}
              >
                {isTesting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="refresh" size={14} color="#fff" />
                    <Text style={styles.smallBtnText}>Test Connection</Text>
                  </>
                )}
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border, borderWidth: 1, flex: 1, justifyContent: 'center' }]}
                onPress={restartGateway}
              >
                <Ionicons name="power" size={14} color={theme.colors.text} />
                <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>Start/Restart</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Dev Tools */}
          <SectionHeader icon="code-outline" title="Developer Tools" />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <TouchableOpacity style={styles.linkRow} onPress={() => navigation.navigate('DevTorrent')}>
              <Ionicons name="bug-outline" size={18} color={theme.colors.primary} />
              <Text style={[styles.linkText, { color: theme.colors.primary }]}>Dev Torrent Tools</Text>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />
            </TouchableOpacity>

            <View style={[styles.row, { borderBottomWidth: 0, paddingVertical: 0, marginTop: 8 }]}>
              <TouchableOpacity
                style={[styles.linkRow, { paddingVertical: 12 }]}
                onPress={() => setLogsModalVisible(true)}
              >
                <Ionicons name="document-text-outline" size={18} color={theme.colors.primary} />
                <Text style={[styles.linkText, { color: theme.colors.primary }]}>View Error Logs</Text>
                <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />
              </TouchableOpacity>
            </View>

            <View style={[styles.row, { borderBottomWidth: 0, paddingVertical: 0, marginTop: 8 }]}>
              <TouchableOpacity
                style={[styles.linkRow, { paddingVertical: 12 }]}
                onPress={async () => {
                  Alert.alert('Reset Onboarding', 'This will show the welcome screen again on next app launch.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Reset',
                      style: 'destructive',
                      onPress: async () => {
                        try {
                          await AsyncStorage.removeItem(ONBOARDING_COMPLETED_KEY);
                          Alert.alert('Success', 'Onboarding reset. Restart the app to see the welcome screen.');
                        } catch (error) {
                          Alert.alert('Error', 'Failed to reset onboarding.');
                        }
                      },
                    },
                  ]);
                }}
              >
                <Ionicons name="refresh-outline" size={18} color={theme.colors.warning} />
                <Text style={[styles.linkText, { color: theme.colors.warning }]}>Reset Onboarding</Text>
                <Ionicons name="chevron-forward" size={16} color={theme.colors.warning} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Danger Zone */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <TouchableOpacity
              style={styles.linkRow}
              onPress={() => {
                Alert.alert('Confirm', 'Clear completed download and watch history?', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: async () => {
                      clearCompleted();
                      await clearContinueList();
                      Alert.alert('Done', 'Completed download and watch history cleared.');
                    }
                  },
                ]);
              }}
            >
              <Ionicons name="trash-outline" size={18} color={theme.colors.error} />
              <Text style={[styles.linkText, { color: theme.colors.error }]}>Clear Download and Watch History</Text>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.error} />
            </TouchableOpacity>

            <View style={[styles.row, { borderBottomWidth: 0, paddingVertical: 0, marginTop: 4 }]}>
              <TouchableOpacity
                style={styles.linkRow}
                onPress={() => {
                  Alert.alert('Clear Cache', `App cache: ${formatBytes(cacheSize)}\n\nThis will remove all cached data.`, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Clear', style: 'destructive', onPress: clearCache },
                  ]);
                }}
              >
                <Ionicons name="file-tray-outline" size={18} color={theme.colors.warning} />
                <Text style={[styles.linkText, { color: theme.colors.warning }]}>Clear Cache</Text>
                <Text style={{ color: theme.colors.textSecondary, fontSize: 13, fontWeight: '600', marginRight: 4 }}>{cacheSize != null ? formatBytes(cacheSize) : '…'}</Text>
                <Ionicons name="chevron-forward" size={16} color={theme.colors.warning} />
              </TouchableOpacity>
            </View>
          </View>

          {/* App Updates Section */}
          <Text style={[styles.sectionHeader, { color: theme.colors.primary }]}>APP UPDATES</Text>
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={[styles.row, { borderBottomWidth: 0, paddingVertical: 12 }]}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Text style={[styles.settingLabel, { color: theme.colors.text }]}>Streamer Auto-Update</Text>
                  <View style={{ backgroundColor: `${theme.colors.primary}20`, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                    <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '700' }}>
                      v{getAppVersion()}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.settingDescription, { color: theme.colors.textSecondary }]}>
                  Instant OTA updates powered by Glacierhosting bot server.
                </Text>
              </View>

              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: theme.colors.primary,
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  borderRadius: 10,
                  gap: 6,
                }}
                onPress={handleManualCheckUpdates}
                disabled={isCheckingUpdate}
                activeOpacity={0.8}
              >
                {isCheckingUpdate ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="cloud-download-outline" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>Check</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.footerWrap, { borderColor: theme?.colors?.border || '#1F2432' }]}>
            <View style={[styles.footerLogo, { backgroundColor: theme?.colors?.primaryLight || 'rgba(245, 158, 11, 0.14)', borderColor: theme?.colors?.border || 'rgba(255, 255, 255, 0.08)' }]}>
              <Ionicons name="play-circle" size={16} color={theme?.colors?.primary || '#F59E0B'} />
            </View>
            <Text style={[styles.footer, { color: theme?.colors?.textSecondary || '#A1A8BA' }]}>
              ADM Stream Downloader v{Constants?.expoConfig?.version ?? Constants?.manifest?.version ?? Constants?.nativeAppVersion ?? '1.2.97'}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Language Selection Modal */}
      <Modal
        visible={showLangModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowLangModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.colors.background }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>Select Language</Text>
              <TouchableOpacity onPress={() => setShowLangModal(false)}>
                <Ionicons name="close" size={24} color={theme.colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
              {LANGUAGES.map((lang) => {
                const active = (safeSettings.audioLanguage || 'None') === lang.code;
                return (
                  <TouchableOpacity
                    key={lang.code}
                    style={[
                      styles.modalOptionRow,
                      { borderBottomColor: theme?.colors?.border || '#1F2432' },
                      active && { backgroundColor: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.18)' }
                    ]}
                    onPress={() => {
                      updateSettings?.({ audioLanguage: lang.code });
                      setShowLangModal(false);
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Text style={{ fontSize: 20 }}>{lang.flag}</Text>
                      <Text style={[styles.modalOptionText, { color: theme.colors.text, fontWeight: active ? '700' : '500' }]}>
                        {lang.name}
                      </Text>
                    </View>
                    {active && <Ionicons name="checkmark" size={18} color={theme.colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Error Logs Viewer */}
      <ErrorLogsModal
        visible={logsModalVisible}
        onClose={() => setLogsModalVisible(false)}
      />

      {/* OTA App Update Modal */}
      <AppUpdateModal
        visible={showUpdateModal}
        updateInfo={pendingUpdate}
        onClose={() => setShowUpdateModal(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, paddingBottom: 100 },
  pageTitle: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.5, marginBottom: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, marginTop: 14 },
  sectionIcon: {
    width: 26, height: 26, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  sectionTitle: { fontFamily: 'Inter-Bold', fontSize: 15, fontWeight: '700', letterSpacing: 0.1 },
  card: { borderWidth: 1, borderRadius: 18, borderCurve: 'continuous', padding: 16, marginBottom: 14, overflow: 'hidden' },
  statusDot: {
    width: 10, height: 10, borderRadius: 5,
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 0 },
    elevation: 2,
  },
  gatewayBadge: {
    paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 999, borderCurve: 'continuous',
  },
  gatewayBadgeText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },
  accentSwatchOuter: {
    width: 44, height: 44, borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  accentSwatch: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
  },



  row: {
    paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(148,163,184,0.25)',
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  rowNoBorder: { borderBottomWidth: 0 },
  rowLabel: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 12 },
  label: { fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  counter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  countBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  countValue: { minWidth: 26, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  smallBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, borderCurve: 'continuous',
  },
  smallBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  providerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  providerPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderCurve: 'continuous',
  },
  providerText: { fontSize: 13, fontWeight: '700' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  linkText: { flex: 1, fontSize: 16, fontWeight: '700' },
  footer: { marginTop: 4, textAlign: 'center', fontSize: 13, fontWeight: '600' },
  footerWrap: {
    marginTop: 22, marginBottom: 8,
    borderTopWidth: 1,
    paddingTop: 16,
    alignItems: 'center',
    gap: 6,
  },
  footerLogo: {
    width: 30, height: 30, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  selectValue: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  modalOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
  },
  modalOptionText: {
    fontSize: 16,
  },
});
