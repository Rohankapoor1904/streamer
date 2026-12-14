import React, { useState, useRef, memo, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Linking,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  StatusBar,
  Animated,
  Easing,
  InteractionManager,
  LayoutAnimation,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useDownloadApp } from '../context/DownloadContext';
import AmbientGlow from '../components/AmbientGlow';
import SmoothToggle from '../components/SmoothToggle';
import { useTheme } from '../context/ThemeContext';
import { fetchAddonManifest, RECOMMENDED_ADDONS } from '../utils/addons';
import { lightTheme, darkTheme } from '../styles/theme';
import Ionicons from '@expo/vector-icons/Ionicons';
import { extensionManager } from '../utils/ExtensionManager';
import EmptyState from '../components/EmptyState';

const SCRAPER_PALETTES = [
  { bg: 'rgba(59, 130, 246, 0.16)', border: 'rgba(59, 130, 246, 0.36)', text: '#60A5FA' },
  { bg: 'rgba(6, 182, 212, 0.16)', border: 'rgba(6, 182, 212, 0.36)', text: '#22D3EE' },
  { bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.36)', text: '#34D399' },
  { bg: 'rgba(139, 92, 246, 0.16)', border: 'rgba(139, 92, 246, 0.36)', text: '#A78BFA' },
  { bg: 'rgba(244, 63, 94, 0.16)', border: 'rgba(244, 63, 94, 0.36)', text: '#FB7185' },
  { bg: 'rgba(245, 158, 11, 0.16)', border: 'rgba(245, 158, 11, 0.36)', text: '#FBBF24' },
];

const getScraperVisualMeta = (prov) => {
  const raw = String(prov?.display_name || prov?.value || 'SC').trim();
  const initials = raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'SC';
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) % SCRAPER_PALETTES.length;
  }
  return { initials, palette: SCRAPER_PALETTES[Math.abs(hash) % SCRAPER_PALETTES.length] };
};

const AnimatedIconContainer = memo(({ children, style, onPress }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const rotate = useRef(new Animated.Value(0)).current;

  const handlePressIn = () => {
    Animated.spring(scale, { toValue: 0.88, tension: 240, friction: 8, useNativeDriver: true }).start();
  };

  const handlePressOut = () => {
    Animated.sequence([
      Animated.spring(scale, { toValue: 1.12, tension: 160, friction: 4, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, tension: 140, friction: 6, useNativeDriver: true }),
    ]).start();
  };

  const handleTap = () => {
    rotate.setValue(0);
    Animated.sequence([
      Animated.timing(rotate, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(rotate, { toValue: -1, duration: 90, useNativeDriver: true }),
      Animated.spring(rotate, { toValue: 0, friction: 4, tension: 120, useNativeDriver: true }),
    ]).start();
    onPress?.();
  };

  const spin = rotate.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-12deg', '0deg', '12deg'],
  });

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={handleTap}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      <Animated.View style={[style, { transform: [{ scale }, { rotate: spin }] }]}>
        {children}
      </Animated.View>
    </TouchableOpacity>
  );
});

const AddonLogo = memo(({ uri, isCommunity, theme }) => {
  const [imgError, setImgError] = useState(false);
  const rawUri = uri && typeof uri === 'string' ? uri : null;
  const secureUri = rawUri && /^http:\/\//i.test(rawUri) ? rawUri.replace(/^http:\/\//i, 'https://') : rawUri;

  if (secureUri && !imgError) {
    return (
      <Image
        source={{ uri: secureUri }}
        style={{ width: 32, height: 32, borderRadius: 9 }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={150}
        onError={() => setImgError(true)}
      />
    );
  }

  return (
    <Ionicons
      name={isCommunity ? 'people-outline' : 'extension-puzzle-outline'}
      size={24}
      color={theme.colors.primary}
    />
  );
});

export default function AddonsScreen() {
  const {
    settings,
    addons,
    addAddon,
    removeAddon,
    toggleAddon,
    refreshAddons,
    providers,
    installProvider,
    uninstallProvider,
    toggleProvider,
    enableAllProviders,
    syncProviders,
  } = useDownloadApp();

  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;

  const [newAddonUrl, setNewAddonUrl] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef(null);
  const filterTransitionAnim = useRef(new Animated.Value(1)).current;
  const isFirstFilterMountRef = useRef(true);
  React.useEffect(() => {
    if (isFirstFilterMountRef.current) {
      isFirstFilterMountRef.current = false;
      return;
    }
    filterTransitionAnim.setValue(0);
    Animated.timing(filterTransitionAnim, {
      toValue: 1,
      duration: 190,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeFilter, filterTransitionAnim]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [installingUrls, setInstallingUrls] = useState([]);
  const [isInstallingCustom, setIsInstallingCustom] = useState(false);

  const [availableProviders, setAvailableProviders] = useState([]);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [installingProviders, setInstallingProviders] = useState([]);
  const [newProviderSourceUrl, setNewProviderSourceUrl] = useState('');
  const [activeSource, setActiveSource] = useState(extensionManager.activeSource);

  const filters = ['All', 'Installed', 'Built-in', 'Community', 'Providers'];

  const loadProviderManifest = useCallback(async (forceSource = null) => {
    setManifestLoading(true);
    try {
      const list = await extensionManager.fetchManifest(forceSource || activeSource);
      setAvailableProviders(list || []);
    } catch (e) {
      Alert.alert('Fetch Failed', 'Could not load scraper providers manifest. Check repository source.');
    } finally {
      setManifestLoading(false);
    }
  }, [activeSource]);

  React.useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      void loadProviderManifest();
    });
    return () => task?.cancel?.();
  }, [loadProviderManifest]);

  React.useEffect(() => {
    if (activeFilter === 'Providers' && availableProviders.length === 0 && !manifestLoading) {
      void loadProviderManifest();
    }
  }, [activeFilter, availableProviders.length, manifestLoading, loadProviderManifest]);

  const [communityAddons, setCommunityAddons] = useState([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState('');
  const isMountedRef = useRef(true);
  const communityAbortRef = useRef(null);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      communityAbortRef.current?.abort();
    };
  }, []);

  const isInbuiltAddon = (addon) =>
    Boolean((addon?.id && typeof addon.id === 'string' && addon.id.startsWith('inapp.')) || !addon?.url);

  // Filter addons by active tab and search query
  const filteredAddons = useMemo(() => {
    return (addons || [])
      .filter((addon) => {
        if (!addon?.name) return false;
        if (activeFilter === 'Installed') return !isInbuiltAddon(addon);
        if (activeFilter === 'Built-in') return isInbuiltAddon(addon);
        return true;
      })
      .filter((addon) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          addon.name?.toLowerCase().includes(q) ||
          addon.description?.toLowerCase().includes(q)
        );
      });
  }, [addons, activeFilter, searchQuery]);

  // Filter providers for display
  const filteredProviders = useMemo(() => {
    return (providers || []).filter((prov) => {
      if (!prov?.display_name) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        prov.display_name.toLowerCase().includes(q) ||
        (prov.value && prov.value.toLowerCase().includes(q))
      );
    });
  }, [providers, searchQuery]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const count = await refreshAddons();
      Alert.alert('Refreshed', `${count} addon${count !== 1 ? 's' : ''} updated successfully.`);
    } catch (e) {
      Alert.alert('Refresh Failed', 'Could not refresh addons. Check internet connectivity.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchCommunityAddons = useCallback(async () => {
    communityAbortRef.current?.abort();
    const controller = new AbortController();
    communityAbortRef.current = controller;

    setCommunityLoading(true);
    setCommunityError('');
    try {
      const res = await fetch('https://api.strem.io/addonscollection.json', {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!isMountedRef.current || controller.signal.aborted) return;
      const list = [];

      const deriveNameFromUrl = (candidateUrl) => {
        try {
          const u = new URL(candidateUrl);
          const segments = (u.pathname || '').split('/').filter(Boolean);
          for (let i = segments.length - 1; i >= 0; i--) {
            const seg = segments[i];
            if (!seg || seg.toLowerCase().includes('manifest')) continue;
            const clean = seg.replace(/\.json$/i, '').replace(/[-_.]/g, ' ').trim();
            if (clean.length > 0 && clean.length < 40) {
              return clean.split(' ').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
            }
          }
          let host = u.hostname.replace(/^[0-9a-f]{6,}-/i, '');
          const label = host.split('.').filter(Boolean)[0] || host;
          return label.replace(/[-_.]/g, ' ').replace(/(^|\s)\S/g, (l) => l.toUpperCase());
        } catch (_) {
          return 'Community Addon';
        }
      };

      if (Array.isArray(json)) {
        json.forEach((entry) => {
          if (entry && typeof entry === 'object') {
            const transportUrl = (typeof entry.transportUrl === 'string' && entry.transportUrl) || null;
            const explicitUrl =
              (typeof entry.manifest === 'string' && entry.manifest) ||
              (typeof entry.url === 'string' && entry.url) ||
              (typeof entry.manifest_url === 'string' && entry.manifest_url) ||
              (typeof entry.manifestUrl === 'string' && entry.manifestUrl) ||
              null;
            const url = transportUrl || explicitUrl || null;
            const manifestObj = entry.manifest && typeof entry.manifest === 'object' ? entry.manifest : null;
            const name = entry.name || entry.title || (manifestObj && (manifestObj.name || manifestObj.title)) || (url ? deriveNameFromUrl(url) : 'Community Addon');
            const description = entry.description || entry.desc || (manifestObj && manifestObj.description) || '';
            list.push({ url, name, description });
          }
        });
      } else if (json && typeof json === 'object') {
        Object.keys(json).forEach((k) => {
          const entry = json[k];
          if (!entry) return;
          const transportUrl = (typeof entry.transportUrl === 'string' && entry.transportUrl) || null;
          const explicitUrl =
            (typeof entry.manifest === 'string' && entry.manifest) ||
            (typeof entry.url === 'string' && entry.url) ||
            (typeof entry.manifest_url === 'string' && entry.manifest_url) ||
            (typeof entry.manifestUrl === 'string' && entry.manifestUrl) ||
            null;
          const url = transportUrl || explicitUrl || null;
          const manifestObj = entry.manifest && typeof entry.manifest === 'object' ? entry.manifest : null;
          const name = entry.name || entry.title || (manifestObj && manifestObj.name) || k;
          const description = entry.description || entry.desc || (manifestObj && manifestObj.description) || '';
          list.push({ url, name, description });
        });
      }

      const capped = list.slice(0, 200);
      setCommunityAddons(capped);

      // Resolve manifest logos in bounded chunks with unmount/abort guard
      const CHUNK_SIZE = 8;
      (async () => {
        try {
          const resolved = [...capped];
          for (let i = 0; i < capped.length; i += CHUNK_SIZE) {
            if (!isMountedRef.current || controller.signal.aborted) return;
            const chunk = capped.slice(i, i + CHUNK_SIZE);
            const chunkResults = await Promise.all(
              chunk.map(async (entry) => {
                if (!entry?.url || controller.signal.aborted || !isMountedRef.current) return entry;
                try {
                  const manifest = await fetchAddonManifest(entry.url, 8000);
                  if (manifest?.logo) return { ...entry, logo: manifest.logo };
                } catch (_) {}
                return entry;
              })
            );
            if (!isMountedRef.current || controller.signal.aborted) return;
            let changed = false;
            for (let j = 0; j < chunkResults.length; j += 1) {
              if (chunkResults[j] !== resolved[i + j]) {
                resolved[i + j] = chunkResults[j];
                changed = true;
              }
            }
            if (changed) {
              setCommunityAddons([...resolved]);
            }
          }
        } catch (_) {}
      })();
    } catch (e) {
      if (!isMountedRef.current || controller.signal.aborted) return;
      setCommunityError('Failed to load community catalog.');
    } finally {
      if (isMountedRef.current && !controller.signal.aborted) {
        setCommunityLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    if (activeFilter === 'Community' && communityAddons.length === 0 && !communityLoading) {
      void fetchCommunityAddons();
    }
  }, [activeFilter, communityAddons.length, communityLoading, fetchCommunityAddons]);

  const filteredCommunityAddons = useMemo(() => {
    return communityAddons.filter((c) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.description && c.description.toLowerCase().includes(q)) ||
        (c.url && c.url.toLowerCase().includes(q))
      );
    });
  }, [communityAddons, searchQuery]);

  // Tab counts
  const tabCounts = useMemo(() => {
    const totalInstalled = (addons || []).filter((a) => !isInbuiltAddon(a)).length + (providers || []).length;
    const totalBuiltin = (addons || []).filter(isInbuiltAddon).length;
    return {
      all: (addons || []).length + (providers || []).length,
      installed: totalInstalled,
      builtin: totalBuiltin,
      community: communityAddons.length > 0 ? communityAddons.length : '150+',
      providers: (providers || []).length,
    };
  }, [addons, providers, communityAddons.length]);

  const listData = useMemo(() => {
    if (activeFilter === 'Providers') {
      const sourceList = availableProviders.length > 0 ? availableProviders : providers;
      const q = searchQuery.trim().toLowerCase();
      return sourceList
        .filter((prov) => !q || prov.display_name?.toLowerCase().includes(q) || prov.value?.toLowerCase().includes(q))
        .map((prov, i) => ({ key: `avail-${prov.value || i}`, kind: 'avail_prov', prov }));
    }
    if (activeFilter === 'Community') {
      return filteredCommunityAddons.map((c, i) => ({
        key: `comm-${c.url || c.name || i}`,
        kind: 'comm_addon',
        c,
      }));
    }
    const items = [];
    if ((activeFilter === 'All' || activeFilter === 'Installed') && filteredProviders.length > 0) {
      items.push({ key: 'scrapers-header', kind: 'scrapers_header' });
      filteredProviders.forEach((prov, index) => {
        items.push({ key: `scraper-${prov.value || index}`, kind: 'inst_prov', prov });
      });
    }
    if (activeFilter === 'All' || activeFilter === 'Installed' || activeFilter === 'Built-in') {
      if ((activeFilter === 'All' || activeFilter === 'Installed') && filteredAddons.length > 0) {
        items.push({ key: 'addons-header', kind: 'addons_header' });
      }
      filteredAddons.forEach((addon, index) => {
        items.push({ key: `addon-${addon.url || addon.id || index}`, kind: 'addon', addon });
      });
    }
    if (filteredAddons.length === 0 && filteredProviders.length === 0) {
      items.push({ key: 'empty-all', kind: 'empty_all' });
    }
    return items;
  }, [activeFilter, availableProviders, providers, searchQuery, filteredCommunityAddons, filteredProviders, filteredAddons]);

  const listHeaderElement = useMemo(() => {
    if (activeFilter === 'Providers') {
      const availSource = availableProviders.length > 0 ? availableProviders : providers;
      return (
        <View style={styles.sectionWrap}>
          {/* Repository Source Configuration */}
          <View
            style={[
              styles.addonCard,
              {
                backgroundColor: theme.colors.cardBackground,
                borderColor: theme.colors.cardBorder,
              },
              theme.shadows?.sm,
            ]}
          >
            <LinearGradient
              colors={theme.colors.cardGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View style={styles.repoHeaderRow}>
              <View style={[styles.iconContainer, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
                <Ionicons name="git-branch-outline" size={20} color={theme.colors.primary} />
              </View>
              <View style={styles.addonTitleBlock}>
                <Text style={[styles.addonName, { color: theme.colors.text }]}>Scraper Repository</Text>
                <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>
                  Active: {activeSource.author}
                </Text>
              </View>
            </View>

            <Text style={[styles.addonDescription, { color: theme.colors.textSecondary, marginTop: 8 }]}>
              {activeSource.url}
            </Text>

            <View style={styles.presetRow}>
              <TouchableOpacity
                style={[styles.presetChip, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder }]}
                onPress={() => setNewProviderSourceUrl('vega-org')}
              >
                <Ionicons name="shield-checkmark-outline" size={12} color={theme.colors.primary} />
                <Text style={[styles.presetChipText, { color: theme.colors.text }]}>Official (vega-org)</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              value={newProviderSourceUrl}
              onChangeText={setNewProviderSourceUrl}
              placeholder="vega-org or custom raw URL..."
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.installInput,
                {
                  backgroundColor: theme.colors.inputBackground,
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                },
              ]}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <TouchableOpacity
              style={styles.primaryGradientBtn}
              onPress={async () => {
                const val = newProviderSourceUrl.trim();
                if (!val) return;
                Keyboard.dismiss();
                let target = { author: 'custom', url: val };
                if (val === 'vega-org') {
                  target = {
                    author: 'vega-org',
                    url: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
                  };
                } else {
                  if (!/^https?:\/\//i.test(val)) {
                    Alert.alert('Invalid URL', 'Please enter a URL starting with http:// or https://');
                    return;
                  }
                  const match = val.match(/github\.com\/([^/]+)\/([^/]+)/);
                  const author = match ? `${match[1]}-${match[2]}` : 'custom';
                  target = { author, url: val.replace(/\/+$/, '') };
                }
                try {
                  await extensionManager.setActiveSource(target);
                  setActiveSource(target);
                  setNewProviderSourceUrl('');
                  Alert.alert('Source Updated', `Repository source changed to ${target.author}.`);
                  void loadProviderManifest(target);
                } catch (e) {
                  Alert.alert('Update Failed', 'Failed to update repository source.');
                }
              }}
            >
              <LinearGradient
                colors={theme.colors.primaryGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryBtnGradient}
              >
                <Ionicons name="checkmark-done" size={15} color={theme.colors.onPrimary || '#FFFFFF'} />
                <Text style={[styles.primaryBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Switch Repository</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* Action Buttons Bar: Sync & Enable All */}
          <View style={styles.actionGridRow}>
            <TouchableOpacity
              style={[styles.halfActionBtn, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}
              disabled={isSyncingAll}
              onPress={async () => {
                setIsSyncingAll(true);
                try {
                  await syncProviders(true);
                  await loadProviderManifest();
                  Alert.alert('Sync Complete', `Successfully synced ${providers.length} scrapers from repository.`);
                } catch (e) {
                  Alert.alert('Sync Failed', e?.message || 'Failed to sync providers');
                } finally {
                  setIsSyncingAll(false);
                }
              }}
            >
              {isSyncingAll ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <>
                  <Ionicons name="sync-outline" size={16} color={theme.colors.primary} />
                  <Text style={[styles.halfActionText, { color: theme.colors.primary }]}>Sync All</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.halfActionBtn, { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.cardBorder }, theme.shadows?.sm]}
              onPress={async () => {
                try {
                  await enableAllProviders();
                  Alert.alert('Enabled', 'All installed scrapers are now active.');
                } catch (err) {
                  Alert.alert('Error', err?.message || 'Could not enable all scrapers.');
                }
              }}
            >
              <Ionicons name="checkmark-done-circle-outline" size={16} color={theme.colors.success} />
              <Text style={[styles.halfActionText, { color: theme.colors.success }]}>Enable All</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
              All Scrapers ({availSource.length})
            </Text>
            <TouchableOpacity onPress={() => void loadProviderManifest()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.sectionActionText, { color: theme.colors.primary }]}>REFRESH</Text>
            </TouchableOpacity>
          </View>

          {manifestLoading && <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 20 }} />}

          {!manifestLoading && availSource.length === 0 && (
            <EmptyState
              icon="cloud-offline-outline"
              title="No Scrapers Available"
              subtitle="Check repository source URL or verify network connection."
              colors={theme.colors}
            />
          )}
        </View>
      );
    }
    if (activeFilter === 'Community') {
      return (
        <View style={styles.sectionWrap}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Stremio Community Catalog</Text>
            <TouchableOpacity onPress={() => void fetchCommunityAddons()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.sectionActionText, { color: theme.colors.primary }]}>REFRESH</Text>
            </TouchableOpacity>
          </View>

          {communityLoading && <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 20 }} />}
          {Boolean(communityError) && <Text style={[styles.errorText, { color: theme.colors.error }]}>{communityError}</Text>}

          {!communityLoading && filteredCommunityAddons.length === 0 && !communityError && (
            <EmptyState
              icon="globe-outline"
              title="No Community Addons"
              subtitle={searchQuery ? 'No community addons match your search query.' : 'Catalog is temporarily unavailable.'}
              colors={theme.colors}
            />
          )}
        </View>
      );
    }
    return null;
  }, [
    activeFilter, availableProviders, providers, theme, activeSource, newProviderSourceUrl,
    isSyncingAll, manifestLoading, communityLoading, communityError, filteredCommunityAddons.length,
    searchQuery, syncProviders, loadProviderManifest, enableAllProviders, fetchCommunityAddons,
  ]);

  const listFooterElement = useMemo(() => (
    <View style={{ marginTop: 8 }}>
      {/* Recommended Addons — nothing auto-installs; one tap to add */}
      <View
        style={[
          styles.addonCard,
          {
            backgroundColor: theme.colors.cardBackground,
            borderColor: theme.colors.cardBorder,
            marginTop: 8,
          },
          theme.shadows?.sm,
        ]}
      >
        <LinearGradient
          colors={theme.colors.cardGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.repoHeaderRow}>
          <AnimatedIconContainer style={[styles.iconContainer, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
            <Ionicons name="star-outline" size={20} color={theme.colors.primary} />
          </AnimatedIconContainer>
          <View style={styles.addonTitleBlock}>
            <Text style={[styles.addonName, { color: theme.colors.text }]}>Recommended Addons</Text>
            <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>
              Nothing is auto-installed — add only what you need
            </Text>
          </View>
        </View>

        <View style={{ marginTop: 10, gap: 8 }}>
          {RECOMMENDED_ADDONS.map((rec) => {
            const installed = (addons || []).some((a) => a.url === rec.url);
            const isInstalling = installingUrls.includes(rec.url);
            return (
              <View key={rec.url} style={[styles.recommendedRow, { borderColor: theme.colors.border }]}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={[styles.recommendedName, { color: theme.colors.text }]}>{rec.name}</Text>
                  <Text style={[styles.recommendedDesc, { color: theme.colors.textSecondary }]} numberOfLines={2}>
                    {rec.description}
                  </Text>
                </View>
                {installed ? (
                  <View style={[styles.recommendedAddedBadge, { borderColor: theme.colors.border }]}>
                    <Ionicons name="checkmark-circle" size={13} color={theme.colors.success} />
                    <Text style={[styles.recommendedAddedText, { color: theme.colors.success }]}>Added</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.recommendedInstallBtn}
                    disabled={isInstalling}
                    onPress={async () => {
                      setInstallingUrls((prev) => [...prev, rec.url]);
                      try {
                        const result = await addAddon(rec.url);
                        const ok = result?.success === true || result === true;
                        if (ok && result?.partial) {
                          Alert.alert('Installed (Offline)', 'Addon URL saved as placeholder; will retry manifest sync.');
                        } else if (ok) {
                          Alert.alert('Addon Installed', `${rec.name} added to your catalog.`);
                        } else if (result?.reason === 'already_exists') {
                          Alert.alert('Already Installed', `${rec.name} is already in your list.`);
                        } else if (result?.reason === 'invalid_url') {
                          Alert.alert('Invalid URL', 'This addon has an invalid manifest URL.');
                        } else {
                          Alert.alert('Install Failed', result?.error || 'Could not fetch this addon manifest. Check your internet.');
                        }
                      } catch (err) {
                        Alert.alert('Install Failed', err?.message || 'Could not fetch this addon manifest. Check your internet.');
                      } finally {
                        setInstallingUrls((prev) => prev.filter((u) => u !== rec.url));
                      }
                    }}
                  >
                    <LinearGradient
                      colors={theme.colors.primaryGradient}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.recommendedInstallGradient}
                    >
                      {isInstalling ? (
                        <ActivityIndicator size="small" color={theme.colors.onPrimary || '#FFFFFF'} />
                      ) : (
                        <>
                          <Ionicons name="add-circle-outline" size={13} color={theme.colors.onPrimary || '#FFFFFF'} />
                          <Text style={[styles.recommendedInstallText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Install</Text>
                        </>
                      )}
                    </LinearGradient>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      </View>

      {/* Custom Addon Manifest Installer */}
      <View
        style={[
          styles.addonCard,
          {
            backgroundColor: theme.colors.cardBackground,
            borderColor: theme.colors.cardBorder,
            marginTop: 8,
          },
          theme.shadows?.sm,
        ]}
      >
        <LinearGradient
          colors={theme.colors.cardGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.repoHeaderRow}>
          <View style={[styles.iconContainer, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
            <Ionicons name="link-outline" size={20} color={theme.colors.primary} />
          </View>
          <View style={styles.addonTitleBlock}>
            <Text style={[styles.addonName, { color: theme.colors.text }]}>Install Custom Addon</Text>
            <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>
              Stremio manifest.json URL
            </Text>
          </View>
        </View>

        <Text style={[styles.addonDescription, { color: theme.colors.textSecondary, marginTop: 8 }]}>
          Paste any public or self-hosted Stremio manifest URL to register external providers.
        </Text>

        <TextInput
          value={newAddonUrl}
          onChangeText={setNewAddonUrl}
          placeholder="https://addon.strem.fun/manifest.json"
          placeholderTextColor={theme.colors.textSecondary}
          style={[
            styles.installInput,
            {
              backgroundColor: theme.colors.inputBackground,
              color: theme.colors.text,
              borderColor: theme.colors.border,
            },
          ]}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <TouchableOpacity
          style={styles.primaryGradientBtn}
          disabled={isInstallingCustom}
          onPress={async () => {
            if (!newAddonUrl.trim() || isInstallingCustom) return;
            Keyboard.dismiss();
            setIsInstallingCustom(true);
            try {
              const result = await addAddon(newAddonUrl.trim());
              const ok = result?.success === true || result === true;
              if (ok && result?.partial) {
                Alert.alert('Installed (Offline)', 'Addon URL saved as placeholder; will retry manifest sync.');
                setNewAddonUrl('');
              } else if (ok) {
                Alert.alert('Installed', 'Addon installed successfully.');
                setNewAddonUrl('');
              } else if (result?.reason === 'already_exists') {
                Alert.alert('Already Installed', 'This addon is already present.');
              } else if (result?.reason === 'invalid_url') {
                Alert.alert('Invalid URL', 'Please enter a valid Stremio manifest URL.');
              } else {
                Alert.alert('Install Failed', result?.error || 'Could not fetch addon manifest.');
              }
            } catch (err) {
              Alert.alert('Install Failed', err?.message || 'Could not fetch addon manifest.');
            } finally {
              setIsInstallingCustom(false);
            }
          }}
        >
          <LinearGradient
            colors={theme.colors.primaryGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.primaryBtnGradient}
          >
            {isInstallingCustom ? (
              <ActivityIndicator size="small" color={theme.colors.onPrimary || '#FFFFFF'} />
            ) : (
              <>
                <Ionicons name="add-circle-outline" size={15} color={theme.colors.onPrimary || '#FFFFFF'} />
                <Text style={[styles.primaryBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Install Manifest</Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </View>
  ), [theme, addons, installingUrls, newAddonUrl, isInstallingCustom, addAddon]);

  const renderListItem = useCallback(({ item }) => {
    if (item.kind === 'scrapers_header') {
      return (
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
            Scraper Providers ({filteredProviders.length})
          </Text>
          <TouchableOpacity
            onPress={async () => {
              setIsSyncingAll(true);
              try {
                await syncProviders(false);
              } finally {
                setIsSyncingAll(false);
              }
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={[styles.sectionActionText, { color: theme.colors.primary }]}>
              {isSyncingAll ? 'SYNCING...' : 'SYNC'}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (item.kind === 'addons_header') {
      return (
        <View style={[styles.sectionHeaderRow, { marginTop: 4 }]}>
          <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
            Stremio Addons ({filteredAddons.length})
          </Text>
        </View>
      );
    }

    if (item.kind === 'empty_all') {
      return (
        <EmptyState
          icon="extension-puzzle-outline"
          title="No Extensions Found"
          subtitle="No installed addons or scrapers match your search criteria."
          colors={theme.colors}
        />
      );
    }

    if (item.kind === 'avail_prov') {
      const prov = item.prov;
      const isInstalled = (providers || []).some((p) => p.value === prov.value);
      const isInstalling = installingProviders.includes(prov.value);
      const isEnabled = !extensionManager.isProviderDisabled(prov.value);
      const { initials, palette } = getScraperVisualMeta(prov);
      return (
        <View
          style={[
            styles.addonCard,
            {
              backgroundColor: theme.colors.cardBackground,
              borderColor: isInstalled ? theme.colors.cardBorderActive : theme.colors.cardBorder,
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
          <View style={styles.addonHeader}>
            <AnimatedIconContainer style={[styles.iconContainer, { backgroundColor: palette.bg, borderColor: palette.border }]}>
              <Text style={[styles.scraperMonogram, { color: palette.text }]}>{initials}</Text>
            </AnimatedIconContainer>
            <View style={styles.addonTitleBlock}>
              <View style={styles.addonTitleRow}>
                <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>
                  {prov.display_name}
                </Text>
                <View style={[styles.builtinBadge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                  <Text style={[styles.builtinBadgeText, { color: palette.text }]}>Scraper</Text>
                </View>
              </View>
              <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>ID: {prov.value}</Text>
            </View>
            <View style={styles.rightHeaderControls}>
              <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>
                v{prov.version || '1.0'}
              </Text>
              {isInstalled && (
                <SmoothToggle
                  value={isEnabled}
                  onValueChange={(val) => toggleProvider(prov.value, val)}
                  activeColor={theme.colors.primary}
                />
              )}
            </View>
          </View>

          <View style={styles.scraperMetaRow}>
            <View style={[styles.scraperMetaPill, { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.border }]}>
              <Ionicons name="flash-outline" size={11} color={palette.text} />
              <Text style={[styles.scraperMetaText, { color: theme.colors.textSecondary }]}>Hermes JS</Text>
            </View>
            <View style={[styles.scraperMetaPill, { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.border }]}>
              <Ionicons name="film-outline" size={11} color={theme.colors.textSecondary} />
              <Text style={[styles.scraperMetaText, { color: theme.colors.textSecondary }]}>{prov.type || 'Multi-Quality'}</Text>
            </View>
          </View>

          <View style={styles.cardActionsRow}>
            {isInstalled ? (
              <TouchableOpacity
                style={[styles.uninstallBtn, { borderColor: 'rgba(239, 68, 68, 0.3)', backgroundColor: 'rgba(239, 68, 68, 0.08)' }]}
                onPress={() => {
                  Alert.alert('Uninstall Scraper', `Remove ${prov.display_name} from your device?`, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Uninstall',
                      style: 'destructive',
                      onPress: async () => {
                        try {
                          await uninstallProvider(prov.value);
                        } catch (err) {
                          Alert.alert('Uninstall Failed', err?.message || `Could not uninstall ${prov.display_name}.`);
                        }
                      },
                    },
                  ]);
                }}
              >
                <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
                <Text style={[styles.uninstallBtnText, { color: theme.colors.error }]}>Uninstall</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.primaryGradientBtn}
                disabled={isInstalling}
                onPress={async () => {
                  setInstallingProviders((prev) => [...prev, prov.value]);
                  try {
                    await installProvider(prov);
                  } catch (e) {
                    Alert.alert('Install Failed', `Failed to compile/install: ${e.message}`);
                  } finally {
                    setInstallingProviders((prev) => prev.filter((v) => v !== prov.value));
                  }
                }}
              >
                <LinearGradient
                  colors={theme.colors.primaryGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryBtnGradient}
                >
                  {isInstalling ? (
                    <ActivityIndicator size="small" color={theme.colors.onPrimary || '#FFFFFF'} />
                  ) : (
                    <>
                      <Ionicons name="cloud-download-outline" size={14} color={theme.colors.onPrimary || '#FFFFFF'} />
                      <Text style={[styles.primaryBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Install Scraper</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    }

    if (item.kind === 'comm_addon') {
      const c = item.c;
      const installed = (addons || []).some((a) => a.url && c.url && a.url === c.url);
      return (
        <View
          style={[
            styles.addonCard,
            {
              backgroundColor: theme.colors.cardBackground,
              borderColor: installed ? theme.colors.successBorder : theme.colors.cardBorder,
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
          <View style={styles.addonHeader}>
            <AnimatedIconContainer style={[styles.iconContainer, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder }]}>
              <AddonLogo uri={c.logo} isCommunity={true} theme={theme} />
            </AnimatedIconContainer>
            <View style={styles.addonTitleBlock}>
              <View style={styles.addonTitleRow}>
                <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>
                  {c.name || c.url}
                </Text>
                {installed && (
                  <View style={[styles.builtinBadge, { backgroundColor: theme.colors.successLight, borderColor: 'rgba(16, 185, 129, 0.35)' }]}>
                    <Text style={[styles.builtinBadgeText, { color: theme.colors.success }]}>Installed</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                {c.description || 'Community Stremio Addon'}
              </Text>
            </View>
          </View>

          <Text style={[styles.addonDescription, { color: theme.colors.textSecondary }]} numberOfLines={3}>
            {c.description || 'No description provided.'}
          </Text>

          <View style={styles.cardActionsRow}>
            {installed ? (
              <View style={[styles.uninstallBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.chipNeutral }]}>
                <Ionicons name="checkmark-circle" size={14} color={theme.colors.success} />
                <Text style={[styles.uninstallBtnText, { color: theme.colors.text }]}>Installed in Library</Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.primaryGradientBtn, { opacity: c.url ? 1 : 0.5 }]}
                disabled={!c.url || installingUrls.includes(c.url)}
                onPress={async () => {
                  if (!c.url) {
                    Alert.alert('Unavailable', 'This addon has no valid manifest URL.');
                    return;
                  }
                  setInstallingUrls((prev) => [...prev, c.url]);
                  try {
                    const result = await addAddon(c.url);
                    const ok = result?.success === true || result === true;
                    if (ok && result?.partial) {
                      Alert.alert('Installed (Offline)', 'Addon URL saved as placeholder; will retry manifest sync.');
                    } else if (ok) {
                      Alert.alert('Addon Installed', `${c.name || 'Addon'} added to your catalog.`);
                    } else if (result?.reason === 'already_exists') {
                      Alert.alert('Already Installed', 'This addon is already in your list.');
                    } else if (result?.reason === 'invalid_url') {
                      Alert.alert('Invalid URL', 'This addon has an invalid manifest URL.');
                    } else {
                      Alert.alert('Install Failed', result?.error || 'Could not install addon from this URL.');
                    }
                  } catch (err) {
                    Alert.alert('Install Failed', err?.message || 'Could not install addon from this URL.');
                  } finally {
                    setInstallingUrls((prev) => prev.filter((u) => u !== c.url));
                  }
                }}
              >
                <LinearGradient
                  colors={theme.colors.primaryGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryBtnGradient}
                >
                  {installingUrls.includes(c.url) ? (
                    <ActivityIndicator size="small" color={theme.colors.onPrimary || '#FFFFFF'} />
                  ) : (
                    <>
                      <Ionicons name="add-circle-outline" size={15} color={theme.colors.onPrimary || '#FFFFFF'} />
                      <Text style={[styles.primaryBtnText, { color: theme.colors.onPrimary || '#FFFFFF' }]}>Install Addon</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    }

    if (item.kind === 'inst_prov') {
      const prov = item.prov;
      const isEnabled = !extensionManager.isProviderDisabled(prov.value);
      const { initials, palette } = getScraperVisualMeta(prov);
      return (
        <View
          style={[
            styles.addonCard,
            {
              backgroundColor: theme.colors.cardBackground,
              borderColor: isEnabled ? theme.colors.cardBorderActive : theme.colors.cardBorder,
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
          <View style={styles.addonHeader}>
            <AnimatedIconContainer style={[styles.iconContainer, { backgroundColor: palette.bg, borderColor: palette.border }]}>
              <Text style={[styles.scraperMonogram, { color: palette.text }]}>{initials}</Text>
            </AnimatedIconContainer>
            <View style={styles.addonTitleBlock}>
              <View style={styles.addonTitleRow}>
                <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>
                  {prov.display_name}
                </Text>
                <View style={[styles.builtinBadge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                  <Text style={[styles.builtinBadgeText, { color: palette.text }]}>Scraper</Text>
                </View>
              </View>
              <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>ID: {prov.value}</Text>
            </View>
            <View style={styles.rightHeaderControls}>
              <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>
                v{prov.version || '1.0'}
              </Text>
              <SmoothToggle
                value={isEnabled}
                onValueChange={(val) => toggleProvider(prov.value, val)}
                activeColor={theme.colors.primary}
              />
            </View>
          </View>

          <View style={styles.scraperMetaRow}>
            <View style={[
              styles.scraperMetaPill,
              {
                backgroundColor: isEnabled ? 'rgba(16, 185, 129, 0.12)' : theme.colors.chipNeutral,
                borderColor: isEnabled ? 'rgba(16, 185, 129, 0.3)' : theme.colors.border,
              },
            ]}>
              <View style={[styles.scraperStatusDot, { backgroundColor: isEnabled ? theme.colors.success : theme.colors.textTertiary }]} />
              <Text style={[styles.scraperMetaText, { color: isEnabled ? theme.colors.success : theme.colors.textSecondary }]}>
                {isEnabled ? 'Active' : 'Paused'}
              </Text>
            </View>
            <View style={[styles.scraperMetaPill, { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.border }]}>
              <Ionicons name="flash-outline" size={11} color={palette.text} />
              <Text style={[styles.scraperMetaText, { color: theme.colors.textSecondary }]}>Hermes JS</Text>
            </View>
            <View style={[styles.scraperMetaPill, { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.border }]}>
              <Ionicons name="film-outline" size={11} color={theme.colors.textSecondary} />
              <Text style={[styles.scraperMetaText, { color: theme.colors.textSecondary }]}>{prov.type || 'Multi-Quality'}</Text>
            </View>
          </View>
        </View>
      );
    }

    if (item.kind === 'addon') {
      const addon = item.addon;
      const isBuiltin = isInbuiltAddon(addon);
      return (
        <View
          style={[
            styles.addonCard,
            {
              backgroundColor: theme.colors.cardBackground,
              borderColor: theme.colors.cardBorder,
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
          <View style={styles.addonHeader}>
            <AnimatedIconContainer style={[styles.iconContainer, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder }]}>
              <AddonLogo uri={addon.logo} isCommunity={false} theme={theme} />
            </AnimatedIconContainer>
            <View style={styles.addonTitleBlock}>
              <View style={styles.addonTitleRow}>
                <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>
                  {addon.name}
                </Text>
                {isBuiltin ? (
                  <View style={[styles.builtinBadge, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
                    <Text style={[styles.builtinBadgeText, { color: theme.colors.primary }]}>Built-in</Text>
                  </View>
                ) : (
                  <Ionicons name="checkmark-circle" size={15} color={theme.colors.success} style={{ marginLeft: 4 }} />
                )}
                {!isBuiltin && Boolean(addon.configure || addon.configureUrl) && (
                  <TouchableOpacity
                    onPress={async () => {
                      let url = String(addon.configure || addon.configureUrl || '').trim();
                      if (!url) return;
                      try {
                        if (!/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('//')) {
                          url = `https://${url}`;
                        }
                        let parsed = null;
                        try {
                          parsed = new URL(url);
                        } catch (_) {
                          parsed = null;
                        }
                        if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
                          Alert.alert('Invalid URL', 'Only http:// and https:// configuration URLs are supported.');
                          return;
                        }
                        const safeUrl = parsed.toString();
                        const can = await Linking.canOpenURL(safeUrl);
                        if (can) await Linking.openURL(safeUrl);
                      } catch (_) {
                        Alert.alert('Open Failed', 'Could not launch configuration URL.');
                      }
                    }}
                    style={{ marginLeft: 6 }}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="settings-outline" size={16} color={theme.colors.primary} />
                  </TouchableOpacity>
                )}
              </View>
              <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>Movies, Series Streams</Text>
            </View>
            <View style={styles.rightHeaderControls}>
              <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>
                v{addon.version || '1.0.0'}
              </Text>
              <SmoothToggle
                value={addon.enabled !== false}
                onValueChange={(val) => toggleAddon?.(addon.id || addon.url, val)}
                activeColor={theme.colors.primary}
              />
            </View>
          </View>

          <Text style={[styles.addonDescription, { color: theme.colors.textSecondary }]}>
            {addon.description || 'Provides video streaming links for catalog titles.'}
          </Text>

          <View style={styles.cardActionsRow}>
            {isBuiltin ? (
              <View style={[styles.uninstallBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.chipNeutral }]}>
                <Ionicons name="shield-checkmark-outline" size={14} color={theme.colors.textSecondary} style={{ marginRight: 5 }} />
                <Text style={[styles.uninstallBtnText, { color: theme.colors.textSecondary }]}>Protected System Addon</Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.uninstallBtn, { borderColor: 'rgba(239, 68, 68, 0.3)', backgroundColor: 'rgba(239, 68, 68, 0.08)' }]}
                onPress={() => {
                  Alert.alert('Uninstall Addon', `Remove ${addon.name} from your extensions?`, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Uninstall', style: 'destructive', onPress: () => removeAddon(addon.url) },
                  ]);
                }}
              >
                <Ionicons name="trash-outline" size={14} color={theme.colors.error} />
                <Text style={[styles.uninstallBtnText, { color: theme.colors.error }]}>Uninstall</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    }

    return null;
  }, [
    theme, filteredProviders.length, filteredAddons.length, isSyncingAll, providers,
    installingProviders, addons, installingUrls, syncProviders, toggleProvider,
    uninstallProvider, installProvider, addAddon, toggleAddon, removeAddon,
  ]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} backgroundColor={theme.colors.background} />

      <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
        style={styles.keyboardWrap}
      >
        {/* Header & Title */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <View>
              <Text style={[styles.title, { color: theme.colors.text }]}>Extensions</Text>
              <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
                Stremio Addons & Direct Stream Scrapers
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.refreshBtn, { backgroundColor: theme.colors.glassBackground, borderColor: theme.colors.glassBorder }, theme.shadows?.sm]}
              onPress={handleRefresh}
              disabled={isRefreshing}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              {isRefreshing ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <Ionicons name="sync-outline" size={20} color={theme.colors.primary} />
              )}
            </TouchableOpacity>
          </View>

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
              size={18}
              color={isSearchFocused ? theme.colors.primary : theme.colors.textSecondary}
              style={styles.searchIcon}
            />
            <TextInput
              ref={searchInputRef}
              style={[styles.searchInput, { color: theme.colors.text }]}
              placeholder="Search addons, scrapers, sources..."
              placeholderTextColor={theme.colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
            />
            {Boolean(searchQuery) && (
              <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Filter Strip */}
        <View style={styles.filterStrip}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
            {filters.map((filter) => {
              const isFilterActive = activeFilter === filter;
              let count = null;
              if (filter === 'All') count = tabCounts.all;
              else if (filter === 'Installed') count = tabCounts.installed;
              else if (filter === 'Built-in') count = tabCounts.builtin;
              else if (filter === 'Community') count = tabCounts.community;
              else if (filter === 'Providers') count = tabCounts.providers;

              return (
                <TouchableOpacity
                  key={filter}
                  style={[
                    styles.filterCapsule,
                    isFilterActive
                      ? { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.cardBorderActive }
                      : { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.pillBorder },
                  ]}
                  activeOpacity={0.75}
                  onPress={() => {
                    if (activeFilter === filter) return;
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setActiveFilter(filter);
                  }}
                >
                  <Text
                    style={[
                      styles.filterText,
                      { color: isFilterActive ? theme.colors.primary : theme.colors.textSecondary },
                    ]}
                  >
                    {filter}
                  </Text>
                  {count !== null && (
                    <View
                      style={[
                        styles.filterBadge,
                        {
                          backgroundColor: isFilterActive ? theme.colors.primary : theme.colors.chipNeutral,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterBadgeText,
                          { color: isFilterActive ? (theme.colors.onPrimary || '#FFFFFF') : theme.colors.textSecondary },
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <Animated.View
          style={{
            flex: 1,
            opacity: filterTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
            transform: [{ translateY: filterTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
          }}
        >
        <FlatList
          data={listData}
          keyExtractor={(item) => item.key}
          renderItem={renderListItem}
          ListHeaderComponent={listHeaderElement}
          ListFooterComponent={listFooterElement}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={7}
          maxToRenderPerBatch={6}
          updateCellsBatchingPeriod={40}
          windowSize={5}
          removeClippedSubviews={false}
        />
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardWrap: { flex: 1 },

  // Header
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { marginTop: 2, fontSize: 13, fontWeight: '500' },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 46,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 13 },

  // Filter Strip
  filterStrip: { paddingBottom: 8 },
  filterScroll: { paddingHorizontal: 16, gap: 8 },
  filterCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    gap: 6,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  filterBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
  },
  filterBadgeText: { fontSize: 10, fontWeight: '600' },

  // Content
  content: { padding: 16, paddingBottom: 110 },
  sectionWrap: { marginBottom: 16 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontFamily: 'Inter-Bold', fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },
  sectionActionText: { fontSize: 12, fontWeight: '600' },
  errorText: { fontSize: 13, marginBottom: 8 },

  // Card
  addonCard: {
    borderRadius: 18,
    borderCurve: 'continuous',
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 0,
  },
  addonHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  iconContainer: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
  },
  addonTitleBlock: { flex: 1, gap: 2 },
  addonTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  addonName: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  addonTypes: { fontSize: 12, fontWeight: '500' },
  addonVersion: { fontSize: 11, fontWeight: '600' },
  rightHeaderControls: { alignItems: 'flex-end', gap: 4 },
  switchControl: { transform: [{ scaleX: 0.82 }, { scaleY: 0.82 }] },
  builtinBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  builtinBadgeText: { fontSize: 9, fontWeight: '600', letterSpacing: 0.3 },
  addonDescription: { fontSize: 13, lineHeight: 18, marginBottom: 12 },
  scraperMonogram: { fontSize: 15, fontWeight: '800', letterSpacing: 0.4 },
  scraperMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2, marginBottom: 4 },
  scraperMetaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  scraperMetaText: { fontSize: 11, fontWeight: '600' },
  scraperStatusDot: { width: 6, height: 6, borderRadius: 3 },

  // Actions
  cardActionsRow: { marginTop: 2 },
  uninstallBtn: {
    height: 40,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  uninstallBtnText: { fontSize: 13, fontWeight: '600' },
  primaryGradientBtn: { borderRadius: 999, borderCurve: 'continuous', overflow: 'hidden' },
  primaryBtnGradient: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },

  // Recommended Addons (manual one-tap installs)
  recommendedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: 12,
  },
  recommendedName: { fontSize: 14.5, fontWeight: '600', letterSpacing: 0.1 },
  recommendedDesc: { fontSize: 12, fontWeight: '500', lineHeight: 16, marginTop: 2 },
  recommendedInstallBtn: { borderRadius: 999, borderCurve: 'continuous', overflow: 'hidden' },
  recommendedInstallGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  recommendedInstallText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  recommendedAddedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 999,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  recommendedAddedText: { fontSize: 11.5, fontWeight: '600', marginLeft: 4 },

  // Repository & Preset
  repoHeaderRow: { flexDirection: 'row', alignItems: 'center' },
  presetRow: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  presetChipText: { fontSize: 11, fontWeight: '700' },
  installInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    fontSize: 13,
    marginBottom: 10,
  },
  actionGridRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  halfActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  halfActionText: { fontSize: 13, fontWeight: '700' },
});
