import React, { useState, useCallback } from 'react';
import { Alert, BackHandler, LayoutAnimation, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, UIManager, View, KeyboardAvoidingView, Platform, ActivityIndicator, NativeModules, InteractionManager } from 'react-native';
import AnimatedSheetModal from '../components/AnimatedSheetModal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDownloadApp, useDownloadData } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import ErrorLogsModal from '../components/ErrorLogsModal';
import AmbientGlow from '../components/AmbientGlow';
import { clearContinueList } from '../utils/continueWatching';
import * as FileSystem from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import AppUpdateModal from '../components/AppUpdateModal';
import { checkForAppUpdates, getAppVersion } from '../utils/AppUpdateService';
import { exportBackup, pickBackupFile, parseBackup, describeBackup, restoreBackupEntries } from '../utils/backup';
import { UPLOAD_LIMIT_OPTIONS, applyUploadLimit, normalizeUploadLimit, describeUploadLimit } from '../utils/gatewayConfig';
import { SCHEDULE_PRESETS, formatScheduleWindow } from '../utils/downloadScheduler';
import { UI_LANGUAGES, useTranslation } from '../utils/i18n';
import { useProfiles } from '../utils/profiles';
import {
  clearCustomTmdbApiKey,
  getBundledTmdbApiKey,
  getCustomTmdbApiKey,
  hydrateTmdbApiKey,
  setCustomTmdbApiKey,
} from '../config/tmdb';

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

const isTempCacheEntry = (name) =>
  typeof name === 'string' &&
  (name.startsWith('tmp_') || name.startsWith('cache_') || name.endsWith('.tmp') || name.startsWith('hls_'));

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

const SectionHeader = React.memo(({ icon, title }) => {
  const { theme } = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <View style={[styles.sectionIcon, { backgroundColor: theme.colors.primaryLight, borderColor: theme.colors.glassBorderGlow }]}>
        <Ionicons name={icon} size={14} color={theme.colors.primary} />
      </View>
      <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>{title}</Text>
    </View>
  );
});

export default function SettingsScreen() {
  const { settings, updateSettings, clearCompleted } = useDownloadApp();
  const downloadData = useDownloadData();
  const downloads = Array.isArray(downloadData?.downloads) ? downloadData.downloads : [];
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
  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const { lang, setLanguage, t } = useTranslation();
  const { profiles, activeProfile, hasPin, switchProfile, setKidsPin, clearKidsPin } = useProfiles();
  const [pinModalState, setPinModalState] = useState({ visible: false, mode: 'unlock', targetProfileId: null, pin: '', error: '' });
  const [savedTmdbKey, setSavedTmdbKey] = useState(() => getCustomTmdbApiKey());
  const [tmdbKeyInput, setTmdbKeyInput] = useState(() => getCustomTmdbApiKey());
  const [showTmdbKey, setShowTmdbKey] = useState(false);
  const uploadLimit = normalizeUploadLimit(safeSettings.uploadLimitKBps);

  const handleUploadLimitChange = (value) => {
    updateSettings?.({ uploadLimitKBps: value });
    applyUploadLimit(value);
  };

  const handleExportBackup = async () => {
    if (isBackupBusy) return;
    setIsBackupBusy(true);
    try {
      const result = await exportBackup({ appVersion: getAppVersion() });
      if (!result.shared) {
        Alert.alert('Backup saved', `Backup file saved to:\n${result.uri}`);
      }
    } catch (err) {
      Alert.alert('Backup failed', err?.message || 'Could not create a backup.');
    } finally {
      setIsBackupBusy(false);
    }
  };

  const handleImportBackup = async () => {
    if (isBackupBusy) return;
    setIsBackupBusy(true);
    try {
      const picked = await pickBackupFile();
      if (picked.canceled) return;
      const parsed = parseBackup(picked.text);
      const createdLabel = parsed.createdAt ? new Date(parsed.createdAt).toLocaleString() : 'unknown date';
      Alert.alert(
        'Restore backup?',
        `Includes: ${describeBackup(parsed)}\nCreated: ${createdLabel}\n\nThis replaces the matching data on this device.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            style: 'destructive',
            onPress: async () => {
              try {
                await restoreBackupEntries(parsed.entries);
                Alert.alert(
                  'Backup restored',
                  'Close and reopen Streamer to load the restored data. Changes made before restarting may overwrite it.',
                  [
                    ...(Platform.OS === 'android' ? [{ text: 'Close app now', onPress: () => BackHandler.exitApp() }] : []),
                    { text: 'Later', style: 'cancel' },
                  ],
                );
              } catch (restoreErr) {
                Alert.alert('Restore failed', restoreErr?.message || 'Could not write the restored data.');
              }
            },
          },
        ],
      );
    } catch (err) {
      Alert.alert('Restore failed', err?.message || 'Could not read the backup file.');
    } finally {
      setIsBackupBusy(false);
    }
  };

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

        // B. Document directory — only count temporary cache/buffer entries,
        // excluding saved user clips (`clips/`) and completed download files.
        const docDir = FileSystem.documentDirectory;
        if (docDir) {
          const completedUris = new Set();
          const completedNames = new Set();
          for (const d of downloads) {
            if (d && d.status === 'Completed') {
              if (d.fileUri) {
                completedUris.add(d.fileUri);
                const base = String(d.fileUri).split('/').pop();
                if (base) completedNames.add(base);
              }
              if (d.filename) completedNames.add(d.filename);
            }
          }
          const docEntries = await FileSystem.readDirectoryAsync(docDir).catch(() => []);
          for (const name of docEntries) {
            if (name === 'clips' || !isTempCacheEntry(name)) continue;
            const entryUri = docDir.endsWith('/') ? `${docDir}${name}` : `${docDir}/${name}`;
            if (completedUris.has(entryUri) || completedNames.has(name)) continue;
            total += await getDirectorySizeRecursive(entryUri);
          }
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

      // 4. Clear temporary cache files in document directory (never delete saved clips or completed downloads)
      const docDir = FileSystem.documentDirectory;
      if (docDir) {
        const completedUris = new Set();
        const completedNames = new Set();
        for (const d of downloads) {
          if (d && d.status === 'Completed') {
            if (d.fileUri) {
              completedUris.add(d.fileUri);
              const base = String(d.fileUri).split('/').pop();
              if (base) completedNames.add(base);
            }
            if (d.filename) completedNames.add(d.filename);
          }
        }
        const docEntries = await FileSystem.readDirectoryAsync(docDir).catch(() => []);
        await Promise.all(
          docEntries
            .filter((name) => {
              if (name === 'clips' || !isTempCacheEntry(name)) return false;
              const entryUri = docDir.endsWith('/') ? `${docDir}${name}` : `${docDir}/${name}`;
              return !completedUris.has(entryUri) && !completedNames.has(name);
            })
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
      let active = true;
      hydrateTmdbApiKey()
        .then((key) => {
          if (!active) return;
          const next = key || '';
          setSavedTmdbKey(next);
          setTmdbKeyInput(next);
        })
        .catch(() => {});
      // Defer the cache-size scan + gateway probe slightly after interactions so
      // tab switch completes cleanly before disk/network probes trigger re-renders.
      let timer = null;
      const task = InteractionManager.runAfterInteractions(() => {
        timer = setTimeout(() => {
          computeCacheSize();
          fetchGatewayInfo();
        }, 120);
      });
      return () => {
        active = false;
        task?.cancel?.();
        if (timer) clearTimeout(timer);
      };
    }, [])
  );

  const normalizedTmdbInput = tmdbKeyInput.trim();
  const isTmdbDirty = normalizedTmdbInput !== savedTmdbKey;
  const hasEnvTmdbKey = Boolean(getBundledTmdbApiKey());

  const handleSaveTmdbKey = async () => {
    try {
      const saved = await setCustomTmdbApiKey(normalizedTmdbInput);
      setSavedTmdbKey(saved);
      setTmdbKeyInput(saved);
      Alert.alert(
        saved ? 'TMDB API Key Saved' : 'TMDB API Key Cleared',
        saved
          ? 'Custom TMDB API v3 key is now active for carousels, search, and cast.'
          : (hasEnvTmdbKey ? 'Reverted to bundled environment TMDB key.' : 'TMDB features will use Cinemeta fallbacks.'),
      );
    } catch (_) {
      Alert.alert('Error', 'Could not save TMDB API key.');
    }
  };

  const handleClearTmdbKey = async () => {
    try {
      await clearCustomTmdbApiKey();
      setSavedTmdbKey('');
      setTmdbKeyInput('');
      Alert.alert(
        'TMDB API Key Cleared',
        hasEnvTmdbKey ? 'Using bundled environment TMDB key.' : 'Custom TMDB key removed. Cinemeta fallbacks remain active.',
      );
    } catch (_) {
      Alert.alert('Error', 'Could not clear TMDB API key.');
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.pageTitle, { color: theme.colors.text }]}>{t('settings')}</Text>

          {/* Profiles & Kids Lock */}
          <SectionHeader icon="people-outline" title={t('profilesSection')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {profiles.map((prof) => {
                const isSelected = activeProfile?.id === prof.id;
                return (
                  <TouchableOpacity
                    key={prof.id}
                    style={[
                      styles.limitChip,
                      {
                        borderColor: isSelected ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                        backgroundColor: isSelected ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                      },
                    ]}
                    onPress={async () => {
                      if (isSelected) return;
                      if (activeProfile?.isKids && !prof.isKids && hasPin) {
                        setPinModalState({ visible: true, mode: 'unlock', targetProfileId: prof.id, pin: '', error: '' });
                        return;
                      }
                      try {
                        await switchProfile(prof.id);
                      } catch (err) {
                        Alert.alert('Profile', err?.message || 'Could not switch profile.');
                      }
                    }}
                  >
                    <Text style={{ fontSize: 14 }}>{prof.avatar}</Text>
                    <Text style={[styles.limitChipText, { color: isSelected ? theme.colors.primary : theme.colors.text }]}>
                      {prof.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={[styles.row, styles.rowNoBorder, { paddingVertical: 6 }]}>
              <View style={styles.rowLabel}>
                <Ionicons name="lock-closed-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>{t('pinLock')}</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
                    {hasPin ? 'PIN required to exit Kids profile' : 'Optional PIN to lock Kids mode'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: hasPin ? theme.colors.surfaceTinted : theme.colors.primary, borderWidth: 1, borderColor: hasPin ? theme.colors.cardBorder : theme.colors.pillBorder }]}
                onPress={() => setPinModalState({
                  visible: true,
                  mode: hasPin ? 'clear' : 'set',
                  targetProfileId: null,
                  pin: '',
                  error: '',
                })}
              >
                <Text style={[styles.smallBtnText, { color: hasPin ? theme.colors.text : (theme.colors.onPrimary || '#fff') }]}>
                  {hasPin ? 'Remove PIN' : 'Set PIN'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* App Language */}
          <SectionHeader icon="language-outline" title={t('languageSection')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {UI_LANGUAGES.map((item) => {
                const active = lang === item.code;
                return (
                  <TouchableOpacity
                    key={item.code}
                    style={[
                      styles.limitChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                        backgroundColor: active ? theme.colors.primaryLight : theme.colors.inputBackground,
                      },
                    ]}
                    onPress={() => void setLanguage(item.code)}
                  >
                    <Text style={[styles.limitChipText, { color: active ? theme.colors.primary : theme.colors.text }]}>
                      {item.nativeLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Appearance & Theme */}
          <SectionHeader icon="color-palette-outline" title={t('appearanceTheme')} />
          <View style={[styles.card, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorderActive, overflow: 'hidden' }, theme.shadows?.sm]}>
            <LinearGradient
              colors={theme.colors.cardGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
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
                      borderColor: isActive ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                      backgroundColor: isActive ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                      gap: 6,
                    }}
                    onPress={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setThemeMode(key);
                    }}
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
            <View style={styles.accentGrid}>
              {Object.keys(accents || {}).map((key) => {
                const item = accents?.[key];
                if (!item) return null;
                const isActive = accentColor === key;
                return (
                  <View key={key} style={styles.accentGridCell}>
                    <TouchableOpacity
                      style={[
                        styles.accentSwatchOuter,
                        { borderColor: isActive ? item.primary : 'transparent' },
                      ]}
                      onPress={() => {
                        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                        setAccentColor?.(key);
                      }}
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
                  </View>
                );
              })}
            </View>
            <Text style={{ fontSize: 12, color: theme?.colors?.textSecondary || '#A1A8BA', fontWeight: '600', marginTop: 4 }}>
              {accents?.[accentColor]?.name || 'Custom'}
            </Text>
          </View>

          {/* Downloads */}
          <SectionHeader icon="speedometer-outline" title={t('downloads')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="refresh-outline" size={18} color={theme.colors.textSecondary} />
                <Text style={[styles.label, { color: theme.colors.text }]}>{t('autoRetry')}</Text>
              </View>
              <Switch
                value={safeSettings.autoRetry ?? true}
                onValueChange={(val) => updateSettings?.({ autoRetry: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.20)' }}
                thumbColor={(safeSettings.autoRetry ?? true) ? (theme?.colors?.primary || '#8B5CF6') : '#F4F4F5'}
              />
            </View>

            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="wifi-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>{lang === 'hi' ? t('wifiOnly') : 'Wi-Fi Only'}</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>Download media only when connected to Wi-Fi</Text>
                </View>
              </View>
              <Switch
                value={safeSettings.wifiOnly ?? false}
                onValueChange={(val) => updateSettings?.({ wifiOnly: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.20)' }}
                thumbColor={(safeSettings.wifiOnly ?? false) ? (theme?.colors?.primary || '#8B5CF6') : '#F4F4F5'}
              />
            </View>

            <View style={styles.row}>
              <View style={styles.rowLabel}>
                <Ionicons name="notifications-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>{t('newEpisodeAlerts')}</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>{t('newEpisodeAlertsHint')}</Text>
                </View>
              </View>
              <Switch
                value={safeSettings.episodeAlerts ?? true}
                onValueChange={(val) => updateSettings?.({ episodeAlerts: val })}
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.20)' }}
                thumbColor={(safeSettings.episodeAlerts ?? true) ? (theme?.colors?.primary || '#8B5CF6') : '#F4F4F5'}
              />
            </View>

            <View style={{ paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(148,163,184,0.25)' }}>
              <View style={styles.rowLabel}>
                <Ionicons name="time-outline" size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: theme.colors.text }]}>{t('downloadScheduler')}</Text>
                  <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
                    {formatScheduleWindow(safeSettings)}
                  </Text>
                </View>
              </View>
              <View style={styles.scheduleGrid}>
                {SCHEDULE_PRESETS.map((preset) => {
                  const isActive = preset.enabled
                    ? Boolean(safeSettings.downloadScheduleEnabled)
                      && (safeSettings.downloadScheduleStart ?? 23) === preset.startHour
                      && (safeSettings.downloadScheduleEnd ?? 7) === preset.endHour
                    : !safeSettings.downloadScheduleEnabled;
                  return (
                    <TouchableOpacity
                      key={preset.id}
                      style={[
                        styles.limitChip,
                        styles.scheduleGridChip,
                        {
                          borderColor: isActive ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                          backgroundColor: isActive ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                        },
                      ]}
                      onPress={() => updateSettings?.({
                        downloadScheduleEnabled: preset.enabled,
                        downloadScheduleStart: preset.startHour,
                        downloadScheduleEnd: preset.endHour,
                      })}
                    >
                      <Text style={[styles.limitChipText, { color: isActive ? theme.colors.primary : theme.colors.text }]} numberOfLines={1}>
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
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
                trackColor={{ false: theme?.colors?.border || '#1F2432', true: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.20)' }}
                thumbColor={(safeSettings.lowStorageWarning ?? true) ? (theme?.colors?.primary || '#8B5CF6') : '#F4F4F5'}
              />
            </View>

            <View style={[styles.row, styles.rowNoBorder]}>
              <View style={styles.rowLabel}>
                <Ionicons name="layers-outline" size={18} color={theme?.colors?.textSecondary || '#A1A8BA'} />
                <Text style={[styles.label, { color: theme?.colors?.text || '#FFFFFF' }]}>{t('maxConcurrent')}</Text>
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
          <SectionHeader icon="volume-high-outline" title={t('audioPreference')} />
          <View style={[styles.card, { backgroundColor: theme?.colors?.cardBackground || '#14161D', borderColor: theme?.colors?.cardBorder || '#1F2432' }, theme.shadows?.sm]}>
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


          {/* Metadata / TMDB API Key */}
          <SectionHeader icon="film-outline" title="Metadata" />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <View style={styles.tmdbHeaderRow}>
              <Text style={[styles.label, { color: theme.colors.text }]}>Custom TMDB API key</Text>
              <View
                style={[
                  styles.gatewayBadge,
                  {
                    backgroundColor: (savedTmdbKey || hasEnvTmdbKey) ? theme.colors.successLight : theme.colors.inputBackground,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.gatewayBadgeText,
                    { color: (savedTmdbKey || hasEnvTmdbKey) ? theme.colors.success : theme.colors.textSecondary },
                  ]}
                >
                  {savedTmdbKey ? 'Custom' : (hasEnvTmdbKey ? 'Default' : 'Unset')}
                </Text>
              </View>
            </View>
            <Text style={[styles.hint, styles.tmdbHint, { color: theme.colors.textSecondary }]}>
              A custom TMDB API v3 key takes priority over the key bundled with Streamer. Clear it to return to the default.
            </Text>
            <View
              style={[
                styles.tmdbInputWrap,
                {
                  backgroundColor: theme.colors.inputBackground,
                  borderColor: savedTmdbKey ? theme.colors.primary : theme.colors.border,
                },
              ]}
            >
              <TextInput
                value={tmdbKeyInput}
                onChangeText={setTmdbKeyInput}
                onSubmitEditing={handleSaveTmdbKey}
                placeholder="Enter TMDB API v3 key"
                placeholderTextColor={theme.colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!showTmdbKey}
                returnKeyType="done"
                style={[styles.tmdbInput, { color: theme.colors.text }]}
              />
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={showTmdbKey ? 'Hide TMDB API key' : 'Show TMDB API key'}
                onPress={() => setShowTmdbKey((prev) => !prev)}
                style={styles.tmdbEyeBtn}
              >
                <Ionicons
                  name={showTmdbKey ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={theme.colors.primary}
                />
              </TouchableOpacity>
            </View>
            <View style={styles.btnRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Clear custom TMDB API key"
                disabled={!savedTmdbKey && !tmdbKeyInput}
                onPress={handleClearTmdbKey}
                style={[
                  styles.smallBtn,
                  styles.tmdbActionBtn,
                  {
                    backgroundColor: theme.colors.inputBackground,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                    opacity: !savedTmdbKey && !tmdbKeyInput ? 0.45 : 1,
                  },
                ]}
              >
                <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Save custom TMDB API key"
                disabled={!isTmdbDirty || !normalizedTmdbInput}
                onPress={handleSaveTmdbKey}
                style={[
                  styles.smallBtn,
                  styles.tmdbActionBtn,
                  {
                    backgroundColor: theme.colors.primary,
                    opacity: !isTmdbDirty || !normalizedTmdbInput ? 0.45 : 1,
                  },
                ]}
              >
                <Text style={[styles.smallBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Torrent Gateway */}
          <SectionHeader icon="server-outline" title={t('torrentGateway')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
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

            <View style={{ marginBottom: 12 }}>
              <View style={styles.rowLabel}>
                <Ionicons name="cloud-upload-outline" size={18} color={theme.colors.textSecondary} />
                <Text style={[styles.label, { color: theme.colors.text }]}>Torrent upload limit</Text>
              </View>
              <Text style={[styles.hint, { color: theme.colors.textSecondary, marginTop: 4 }]}>{describeUploadLimit(uploadLimit)}</Text>
              <View style={styles.limitChipRow}>
                {UPLOAD_LIMIT_OPTIONS.map((opt) => {
                  const active = opt.value === uploadLimit;
                  return (
                    <TouchableOpacity
                      key={String(opt.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => handleUploadLimitChange(opt.value)}
                      style={[
                        styles.limitChip,
                        {
                          backgroundColor: active ? theme.colors.badgeBg : theme.colors.surfaceTinted,
                          borderColor: active ? theme.colors.cardBorderActive : theme.colors.pillBorder,
                        },
                      ]}
                    >
                      <Text style={[styles.limitChipText, { color: active ? theme.colors.primary : theme.colors.text }]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.primary, flex: 1, justifyContent: 'center' }]}
                onPress={() => fetchGatewayInfo(true)}
                disabled={isTesting}
              >
                {isTesting ? (
                  <ActivityIndicator size="small" color={theme.colors.onPrimary || '#fff'} />
                ) : (
                  <>
                    <Ionicons name="refresh" size={14} color={theme.colors.onPrimary || '#fff'} />
                    <Text style={[styles.smallBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Test Connection</Text>
                  </>
                )}
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder, borderWidth: 1, flex: 1, justifyContent: 'center' }]}
                onPress={restartGateway}
              >
                <Ionicons name="power" size={14} color={theme.colors.text} />
                <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>Start/Restart</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Backup & Restore */}
          <SectionHeader icon="archive-outline" title={t('backupRestore')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <Text style={[styles.hint, { color: theme.colors.textSecondary, marginBottom: 12 }]}>
              Save My List, Continue Watching, addons, providers and settings to a file, or restore them on a new device. Addon links can contain debrid API keys, so keep the file private.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.primary, flex: 1, justifyContent: 'center' }]}
                onPress={handleExportBackup}
                disabled={isBackupBusy}
                accessibilityRole="button"
              >
                <Ionicons name="download-outline" size={14} color={theme.colors.onPrimary || '#fff'} />
                <Text style={[styles.smallBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Create Backup</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder, borderWidth: 1, flex: 1, justifyContent: 'center' }]}
                onPress={handleImportBackup}
                disabled={isBackupBusy}
                accessibilityRole="button"
              >
                {isBackupBusy ? (
                  <ActivityIndicator size="small" color={theme.colors.text} />
                ) : (
                  <>
                    <Ionicons name="push-outline" size={14} color={theme.colors.text} />
                    <Text style={[styles.smallBtnText, { color: theme.colors.text }]}>Restore Backup</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Dev Tools */}
          <SectionHeader icon="code-outline" title={t('developerTools')} />
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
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
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.errorBorder }, theme.shadows?.sm]}>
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
                  Alert.alert('Clear Cache', `App cache: ${formatBytes(cacheSize)}\n\nThis will remove temporary cache and image cache. Saved clips and downloads will not be deleted.`, [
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
          <View style={[styles.card, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}>
            <View style={[styles.row, { borderBottomWidth: 0, paddingVertical: 12 }]}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Text style={[styles.settingLabel, { color: theme.colors.text }]}>Streamer Auto-Update</Text>
                  <View style={{ backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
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
                style={[
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: theme.colors.primary,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 10,
                    gap: 6,
                  },
                  theme.shadows?.sm,
                ]}
                onPress={handleManualCheckUpdates}
                disabled={isCheckingUpdate}
                activeOpacity={0.8}
              >
                {isCheckingUpdate ? (
                  <ActivityIndicator size="small" color={theme.colors.onPrimary || '#fff'} />
                ) : (
                  <>
                    <Ionicons name="cloud-download-outline" size={16} color={theme.colors.onPrimary || '#fff'} />
                    <Text style={{ color: theme.colors.onPrimary || '#fff', fontSize: 13, fontWeight: '600' }}>Check</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.footerWrap, { borderColor: theme?.colors?.border || '#1F2432' }]}>
            <View style={[styles.footerLogo, { backgroundColor: theme?.colors?.primaryLight || 'rgba(139, 92, 246, 0.18)', borderColor: theme?.colors?.border || 'rgba(255, 255, 255, 0.08)' }]}>
              <Ionicons name="play-circle" size={16} color={theme?.colors?.primary || '#8B5CF6'} />
            </View>
            <Text style={[styles.footer, { color: theme?.colors?.textSecondary || '#A1A8BA' }]}>
              ADM Stream Downloader v{Constants?.expoConfig?.version ?? Constants?.manifest?.version ?? Constants?.nativeAppVersion ?? '1.2.98'}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Language Selection Modal — mount only while open */}
      {showLangModal && (
        <AnimatedSheetModal
          visible={showLangModal}
          variant="sheet"
          backdropColor={theme.colors.modalOverlay || 'rgba(0,0,0,0.65)'}
          onRequestClose={() => setShowLangModal(false)}
        >
            <View style={[
              styles.modalContent,
              {
                backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surface,
                borderColor: theme.colors.glassBorder,
                borderTopWidth: 1,
              },
              theme.shadows?.elevated,
            ]}>
              <View style={[styles.modalGrabHandle, { backgroundColor: theme.colors.borderStrong }]} />
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: theme.colors.text }]}>Select Language</Text>
                <TouchableOpacity
                  onPress={() => setShowLangModal(false)}
                  style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.colors.surfaceTinted, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="close" size={18} color={theme.colors.text} />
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
        </AnimatedSheetModal>
      )}

      {/* Error Logs Viewer */}
      {logsModalVisible && (
        <ErrorLogsModal
          visible={logsModalVisible}
          onClose={() => setLogsModalVisible(false)}
        />
      )}

      {/* OTA App Update Modal */}
      {showUpdateModal && (
        <AppUpdateModal
          visible={showUpdateModal}
          updateInfo={pendingUpdate}
          onClose={() => setShowUpdateModal(false)}
        />
      )}

      {/* Kids Profile PIN Modal */}
      {pinModalState.visible && (
        <AnimatedSheetModal
          visible={pinModalState.visible}
          variant="sheet"
          backdropColor={theme.colors.modalOverlay || 'rgba(0,0,0,0.65)'}
          onRequestClose={() => setPinModalState((prev) => ({ ...prev, visible: false }))}
        >
            <View style={[
              styles.modalContent,
              {
                backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surface,
                borderColor: theme.colors.glassBorder,
                borderTopWidth: 1,
              },
              theme.shadows?.elevated,
            ]}>
              <View style={[styles.modalGrabHandle, { backgroundColor: theme.colors.borderStrong }]} />
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
                  {pinModalState.mode === 'set'
                    ? 'Set Kids Mode PIN'
                    : pinModalState.mode === 'clear'
                      ? 'Enter PIN to Remove'
                      : 'Enter Kids PIN'}
                </Text>
                <TouchableOpacity
                  onPress={() => setPinModalState((prev) => ({ ...prev, visible: false }))}
                  style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.colors.surfaceTinted, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="close" size={18} color={theme.colors.text} />
                </TouchableOpacity>
              </View>
              <TextInput
                value={pinModalState.pin}
                onChangeText={(txt) => setPinModalState((prev) => ({ ...prev, pin: txt.replace(/[^0-9]/g, ''), error: '' }))}
                keyboardType="number-pad"
                secureTextEntry={true}
                maxLength={8}
                placeholder="4-8 digit PIN"
                placeholderTextColor={theme.colors.textSecondary}
                style={[styles.input, { color: theme.colors.text, borderColor: theme.colors.border, marginBottom: 10 }]}
              />
              {pinModalState.error ? (
                <Text style={{ color: theme.colors.error, fontSize: 13, marginBottom: 10 }}>{pinModalState.error}</Text>
              ) : null}
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: theme.colors.primary, justifyContent: 'center', paddingVertical: 12 }]}
                onPress={async () => {
                  try {
                    if (pinModalState.mode === 'set') {
                      await setKidsPin(pinModalState.pin);
                    } else if (pinModalState.mode === 'clear') {
                      const ok = await clearKidsPin(pinModalState.pin);
                      if (!ok) {
                        setPinModalState((prev) => ({ ...prev, error: 'Incorrect PIN' }));
                        return;
                      }
                    } else if (pinModalState.targetProfileId) {
                      await switchProfile(pinModalState.targetProfileId, pinModalState.pin);
                    }
                    setPinModalState({ visible: false, mode: 'unlock', targetProfileId: null, pin: '', error: '' });
                  } catch (err) {
                    setPinModalState((prev) => ({ ...prev, error: err?.message || 'Invalid PIN' }));
                  }
                }}
              >
                <Text style={[styles.smallBtnText, { color: theme.colors.onPrimary || '#fff' }]}>Confirm</Text>
              </TouchableOpacity>
            </View>
        </AnimatedSheetModal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, paddingBottom: 136 },
  pageTitle: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.5, marginBottom: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, marginTop: 14 },
  sectionIcon: {
    width: 26, height: 26, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  sectionTitle: { fontFamily: 'Inter-Bold', fontSize: 15, fontWeight: '700', letterSpacing: 0.1 },
  card: { borderWidth: 1, borderRadius: 18, borderCurve: 'continuous', padding: 16, marginBottom: 14, overflow: 'hidden' },
  limitChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  scheduleGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginTop: 10 },
  scheduleGridChip: { width: '48.5%', alignItems: 'center', paddingHorizontal: 10 },
  limitChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1 },
  limitChipText: { fontSize: 12, fontWeight: '600' },
  accentGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, paddingVertical: 4 },
  accentGridCell: { width: '20%', alignItems: 'center' },
  statusDot: {
    width: 10, height: 10, borderRadius: 5,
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
  tmdbHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  tmdbHint: { marginBottom: 12 },
  tmdbInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 6,
  },
  tmdbInput: { flex: 1, fontSize: 15, paddingVertical: 12 },
  tmdbEyeBtn: { padding: 10, alignItems: 'center', justifyContent: 'center' },
  tmdbActionBtn: { flex: 1, justifyContent: 'center' },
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
  modalGrabHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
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
