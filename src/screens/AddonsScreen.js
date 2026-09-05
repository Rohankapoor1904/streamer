import React, { useState, useRef, memo } from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator, Linking, KeyboardAvoidingView, Platform, Switch } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { fetchAddonManifest } from '../utils/addons';
import { lightTheme, darkTheme } from '../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { extensionManager } from '../utils/ExtensionManager';
import EmptyState from '../components/EmptyState';

const AddonLogo = memo(({ uri, isCommunity, theme }) => {
  const [imgError, setImgError] = useState(false);
  const secureUri = uri && /^http:\/\//i.test(uri) ? uri.replace(/^http:\/\//i, 'https://') : uri;
  
  if (secureUri && !imgError) {
    return (
      <Image
        source={{ uri: secureUri }}
        style={{ width: 28, height: 28, borderRadius: 6 }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={150}
        onError={() => setImgError(true)}
      />
    );
  }

  return (
    <Ionicons
      name={isCommunity ? "people" : "extension-puzzle"}
      size={24}
      color={theme.colors.text}
    />
  );
});

export default function AddonsScreen() {
  const { settings, addons, addAddon, removeAddon, refreshAddons, providers, installProvider, uninstallProvider, toggleProvider, enableAllProviders, syncProviders } = useDownloads();
  const { theme: contextTheme, isDark: themeIsDark } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;
  const isDark = themeIsDark;

  const [newAddonUrl, setNewAddonUrl] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  // Track installs per-addon so only the active addon shows a loading spinner
  const [installingUrls, setInstallingUrls] = useState([]);
  const [isInstallingCustom, setIsInstallingCustom] = useState(false);

  const [availableProviders, setAvailableProviders] = useState([]);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [installingProviders, setInstallingProviders] = useState([]);
  const [newProviderSourceUrl, setNewProviderSourceUrl] = useState('');
  const [activeSource, setActiveSource] = useState(extensionManager.activeSource);

  const filters = ['All', 'Installed', 'Built-in', 'Community', 'Providers'];

  const loadProviderManifest = async (forceSource = null) => {
    setManifestLoading(true);
    try {
      const list = await extensionManager.fetchManifest(forceSource || activeSource);
      setAvailableProviders(list);
    } catch (e) {
      Alert.alert('Fetch Failed', 'Could not load providers manifest. Check the repository URL.');
    } finally {
      setManifestLoading(false);
    }
  };

  React.useEffect(() => {
    loadProviderManifest();
  }, []);

  React.useEffect(() => {
    if (activeFilter === 'Providers' && availableProviders.length === 0 && !manifestLoading) {
      loadProviderManifest();
    }
  }, [activeFilter]);

  const [communityAddons, setCommunityAddons] = useState([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState('');

  const isInbuiltAddon = (addon) =>
    (addon.id && typeof addon.id === 'string' && addon.id.startsWith('inapp.')) || !addon.url;

  // Filter addons by active tab
  const filteredAddons = (addons || []).filter(addon => {
    if (!addon.name) return false;
    if (activeFilter === 'Installed') {
      // User-installed + default manifest addons (have a URL) AND inbuilt ones
      return !isInbuiltAddon(addon);
    }
    if (activeFilter === 'Built-in') {
      return isInbuiltAddon(addon);
    }
    // 'All' shows everything with a name
    return true;
  }).filter(addon => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      addon.name?.toLowerCase().includes(q) ||
      addon.description?.toLowerCase().includes(q)
    );
  });

  // Filter providers for display
  const filteredProviders = (providers || []).filter(prov => {
    if (!prov || !prov.display_name) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      prov.display_name.toLowerCase().includes(q) ||
      (prov.value && prov.value.toLowerCase().includes(q))
    );
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const count = await refreshAddons();
      Alert.alert('Refreshed', `${count} addon${count !== 1 ? 's' : ''} updated successfully.`);
    } catch (e) {
      Alert.alert('Refresh Failed', 'Could not refresh addons. Check your internet connection.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchCommunityAddons = async () => {
    setCommunityLoading(true);
    setCommunityError('');
    try {
      // Central Stremio Addon collection (public)
      const res = await fetch('https://api.strem.io/addonscollection.json', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      // The registry contains groups of addons; flatten to list of manifest URLs and basic metadata
      const list = [];
      if (Array.isArray(json)) {
        json.forEach(entry => {
          // Entries may include a `transportUrl` (string) or an inline
          // `manifest` object. Build a consistent representation with:
          // { url, name, description } where `url` is the installable
          // manifest URL (string) when available.
          if (entry && typeof entry === 'object') {
            const transportUrl = (typeof entry.transportUrl === 'string' && entry.transportUrl) || null;
            const explicitUrl = (typeof entry.manifest === 'string' && entry.manifest) || (typeof entry.url === 'string' && entry.url) || (typeof entry.manifest_url === 'string' && entry.manifest_url) || (typeof entry.manifestUrl === 'string' && entry.manifestUrl) || null;
            const url = transportUrl || explicitUrl || null;

            const manifestObj = (entry.manifest && typeof entry.manifest === 'object') ? entry.manifest : null;
            const deriveNameFromUrl = (candidateUrl) => {
              try {
                const u = new URL(candidateUrl);
                // Prefer a meaningful path segment if present
                const segments = (u.pathname || '').split('/').filter(Boolean);
                for (let i = segments.length - 1; i >= 0; i--) {
                  const seg = segments[i];
                  if (!seg) continue;
                  if (seg.toLowerCase().includes('manifest')) continue;
                  // strip common file extensions
                  const clean = seg.replace(/\.json$/i, '').replace(/[-_.]/g, ' ').trim();
                  if (clean.length > 0 && clean.length < 40) return clean.split(' ').map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
                }

                // Fallback to hostname; strip long hex prefixes like 8e53c55af949-
                let host = u.hostname;
                host = host.replace(/^[0-9a-f]{6,}-/i, '');
                // take first label (before dot) and humanize
                const label = host.split('.').filter(Boolean)[0] || host;
                const human = label.replace(/[-_.]/g, ' ').replace(/(^|\s)\S/g, l => l.toUpperCase());
                return human;
              } catch (_) {
                return 'Community Addon';
              }
            };

            const name = entry.name || entry.title || (manifestObj && (manifestObj.name || manifestObj.title)) || (url ? deriveNameFromUrl(url) : 'Community Addon');
            const description = entry.description || entry.desc || (manifestObj && manifestObj.description) || '';

            list.push({ url, name, description });
          }
        });
      } else if (json && typeof json === 'object') {
        // some registries return an object keyed by id
        Object.keys(json).forEach(k => {
          const entry = json[k];
          if (!entry) return;
          const transportUrl = (typeof entry.transportUrl === 'string' && entry.transportUrl) || null;
          const explicitUrl = (typeof entry.manifest === 'string' && entry.manifest) || (typeof entry.url === 'string' && entry.url) || (typeof entry.manifest_url === 'string' && entry.manifest_url) || (typeof entry.manifestUrl === 'string' && entry.manifestUrl) || null;
          const url = transportUrl || explicitUrl || null;

          const manifestObj = (entry.manifest && typeof entry.manifest === 'object') ? entry.manifest : null;
          const name = entry.name || entry.title || (manifestObj && manifestObj.name) || k;
          const description = entry.description || entry.desc || (manifestObj && manifestObj.description) || '';
          list.push({ url, name, description });
        });
      }
      setCommunityAddons(list.slice(0, 200));

      // Resolve manifest logos for community entries in the background so
      // icons can be displayed. Do not block the UI while fetching manifests.
      (async () => {
        try {
          const work = list.slice(0, 200).map(async (entry) => {
            if (!entry || !entry.url) return entry;
            try {
              const manifest = await fetchAddonManifest(entry.url, 8000);
              if (manifest && manifest.logo) return { ...entry, logo: manifest.logo };
            } catch (_) {
              // ignore per-entry fetch failures
            }
            return entry;
          });
          const resolved = await Promise.all(work);
          setCommunityAddons(resolved.slice(0, 200));
        } catch (_) {
          // ignore background errors
        }
      })();
    } catch (e) {
      console.warn('Failed to fetch community addons:', e?.message || e);
      setCommunityError('Failed to load community addons.');
    } finally {
      setCommunityLoading(false);
    }
  };

  React.useEffect(() => {
    if (activeFilter === 'Community' && communityAddons.length === 0 && !communityLoading) {
      void fetchCommunityAddons();
    }
  }, [activeFilter]);

  // Filter community addons by search query when viewing Community tab
  const filteredCommunityAddons = communityAddons.filter(c => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.description && c.description.toLowerCase().includes(q)) ||
      (c.url && c.url.toLowerCase().includes(q))
    );
  });

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <View style={styles.header}>
          <View style={styles.searchRow}>
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => searchInputRef.current?.focus()}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              style={[
                styles.searchBar,
                {
                  flex: 1,
                  backgroundColor: theme.colors.inputBackground,
                  borderColor: isSearchFocused ? theme.colors.primary : theme.colors.border,
                  borderWidth: isSearchFocused ? 1.5 : 1,
                }
              ]}
            >
              <Ionicons name="search" size={20} color={theme.colors.textSecondary} style={styles.searchIcon} />
              <TextInput
                ref={searchInputRef}
                style={[styles.searchInput, { color: theme.colors.text }]}
                placeholder="Search addons..."
                placeholderTextColor={theme.colors.textSecondary}
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoCapitalize="none"
                autoCorrect={false}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setIsSearchFocused(false)}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')} focusable={false}>
                  <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.refreshBtn, { backgroundColor: theme.colors.inputBackground }]}
              onPress={handleRefresh}
              disabled={isRefreshing}
            >
              {isRefreshing
                ? <ActivityIndicator size="small" color={theme.colors.primary} />
                : <Ionicons name="refresh" size={20} color={theme.colors.primary} />
              }
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.filterStrip}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
            {filters.map(filter => {
               const isFilterActive = activeFilter === filter;
               return (
                 <TouchableOpacity
                   key={filter}
                   style={[
                     styles.filterChip,
                     {
                       backgroundColor: isFilterActive ? theme.colors.primary : theme.colors.surface,
                       borderColor: isFilterActive ? theme.colors.primary : theme.colors.border,
                     },
                   ]}
                   activeOpacity={0.75}
                   onPress={() => setActiveFilter(filter)}
                 >
                   <Text style={[
                     styles.filterText,
                     { color: isFilterActive ? '#fff' : theme.colors.textSecondary, fontWeight: isFilterActive ? '700' : '500' }
                   ]}>
                     {filter}
                   </Text>
                 </TouchableOpacity>
               );
            })}
          </ScrollView>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {activeFilter === 'Providers' && (
            <View style={{ marginBottom: 12 }}>
              {/* Repository Source Config */}
              <View style={[styles.addonCard, { backgroundColor: theme.colors.surface, padding: 18, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                <Text style={[styles.addonName, { color: theme.colors.text, fontSize: 16 }]}>Active Repository Source</Text>
                <Text style={[styles.addonDescription, { color: theme.colors.textSecondary, fontSize: 13, marginVertical: 8 }]}>
                  Current: {activeSource.author} ({activeSource.url})
                </Text>
                
                <TextInput
                  value={newProviderSourceUrl}
                  onChangeText={setNewProviderSourceUrl}
                  placeholder="vega-org or custom github raw URL"
                  placeholderTextColor={theme.colors.textSecondary}
                  style={[styles.installInput, { backgroundColor: theme.colors.inputBackground, color: theme.colors.text, borderColor: theme.colors.border, marginBottom: 12 }]}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                
                <TouchableOpacity
                  style={[styles.installBtn, { backgroundColor: theme.colors.primary }]}
                  onPress={async () => {
                    const val = newProviderSourceUrl.trim();
                    if (!val) return;
                    let target = { author: 'custom', url: val };
                    if (val === 'vega-org') {
                      target = {
                        author: 'vega-org',
                        url: 'https://raw.githubusercontent.com/vega-org/vega-providers/main',
                      };
                    } else {
                      if (!/^https?:\/\//i.test(val)) {
                        Alert.alert('Invalid URL', 'Please enter a URL beginning with http:// or https://');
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
                      loadProviderManifest(target);
                    } catch (e) {
                      Alert.alert('Update Failed', 'Failed to update repository source.');
                    }
                  }}
                >
                  <Text style={styles.installBtnText}>Change Source</Text>
                </TouchableOpacity>
              </View>

              {/* Action Buttons Bar: Sync All & Enable All */}
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
                <TouchableOpacity
                  style={[styles.installBtn, { flex: 1, backgroundColor: theme.colors.primary, flexDirection: 'row', gap: 6 }]}
                  disabled={isSyncingAll}
                  onPress={async () => {
                    setIsSyncingAll(true);
                    try {
                      await syncProviders(true);
                      await loadProviderManifest();
                      Alert.alert('Sync Complete', `Successfully synced all ${providers.length} providers from repository.`);
                    } catch (e) {
                      Alert.alert('Sync Failed', e?.message || 'Failed to sync providers');
                    } finally {
                      setIsSyncingAll(false);
                    }
                  }}
                >
                  {isSyncingAll ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="sync" size={16} color="#fff" />
                      <Text style={[styles.installBtnText, { fontSize: 14 }]}>Sync & Update All</Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.uninstallBtn, { flex: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
                  onPress={async () => {
                    await enableAllProviders();
                    Alert.alert('Enabled', 'All installed scraper providers are now enabled.');
                  }}
                >
                  <Ionicons name="checkmark-done" size={16} color={theme.colors.text} style={{ marginRight: 4 }} />
                  <Text style={[styles.uninstallBtnText, { color: theme.colors.text, fontSize: 14 }]}>Enable All</Text>
                </TouchableOpacity>
              </View>

              {/* Providers Header */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, marginTop: 4 }}>
                <Text style={[styles.heroTitle, { color: theme.colors.text, fontSize: 18 }]}>
                  All Scrapers ({availableProviders.length > 0 ? availableProviders.length : providers.length})
                </Text>
                <TouchableOpacity onPress={() => loadProviderManifest()}>
                  <Text style={{ color: theme.colors.textSecondary, fontWeight: '700' }}>REFRESH</Text>
                </TouchableOpacity>
              </View>

              {manifestLoading && <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 20 }} />}

              {(!manifestLoading && (availableProviders.length > 0 ? availableProviders : providers).length === 0) && (
                <Text style={{ color: theme.colors.textSecondary, fontStyle: 'italic', paddingLeft: 4 }}>No providers found.</Text>
              )}

              {(availableProviders.length > 0 ? availableProviders : providers)
                .filter(prov => {
                  if (!searchQuery.trim()) return true;
                  const q = searchQuery.toLowerCase();
                  return prov.display_name?.toLowerCase().includes(q) || prov.value?.toLowerCase().includes(q);
                })
                .map((prov, i) => {
                  const isInstalled = (providers || []).some(p => p.value === prov.value);
                  const isInstalling = installingProviders.includes(prov.value);
                  const isEnabled = !extensionManager.isProviderDisabled(prov.value);

                  return (
                    <View key={`prov-${i}`} style={[styles.addonCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                      <View style={styles.addonHeader}>
                        <View style={[styles.iconContainer, { backgroundColor: theme.colors.inputBackground }]}>
                          <Ionicons name="cloud-download-outline" size={24} color={theme.colors.text} />
                        </View>
                        <View style={styles.addonTitleBlock}>
                          <View style={styles.addonTitleRow}>
                            <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>{prov.display_name}</Text>
                            <View style={[styles.builtinBadge, { backgroundColor: theme.colors.primary + '22', borderColor: theme.colors.primary + '55' }]}>
                              <Text style={[styles.builtinBadgeText, { color: theme.colors.primary }]}>Scraper</Text>
                            </View>
                          </View>
                          <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>ID: {prov.value}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>v{prov.version || '1.0'}</Text>
                          {isInstalled && (
                            <Switch
                              value={isEnabled}
                              onValueChange={() => toggleProvider(prov.value)}
                              trackColor={{ false: '#767577', true: theme.colors.primary }}
                              thumbColor="#fff"
                              style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
                            />
                          )}
                        </View>
                      </View>

                      <Text style={[styles.addonDescription, { color: theme.colors.text }]}>
                        Direct multi-quality stream scraper extension. Runs sandboxed on device with fast direct locker extractors.
                      </Text>

                      <View style={{ marginTop: 6 }}>
                        {isInstalled ? (
                          <TouchableOpacity
                            style={[styles.uninstallBtn, { borderColor: theme.colors.border }]}
                            onPress={async () => {
                              Alert.alert('Uninstall Provider', `Are you sure you want to remove ${prov.display_name}?`, [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Uninstall',
                                  style: 'destructive',
                                  onPress: async () => {
                                    await uninstallProvider(prov.value);
                                  },
                                },
                              ]);
                            }}
                          >
                            <Text style={[styles.uninstallBtnText, { color: theme.colors.error }]}>Uninstall</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={[styles.installBtn, { backgroundColor: theme.colors.primary }]}
                            disabled={isInstalling}
                            onPress={async () => {
                              setInstallingProviders(prev => [...prev, prov.value]);
                              try {
                                await installProvider(prov);
                              } catch (e) {
                                Alert.alert('Install Failed', `Failed to compile/install: ${e.message}`);
                              } finally {
                                setInstallingProviders(prev => prev.filter(v => v !== prov.value));
                              }
                            }}
                          >
                            {isInstalling ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.installBtnText}>Install Scraper</Text>}
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
            </View>
          )}

          {activeFilter === 'Community' && (
            <View style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[styles.heroTitle, { color: theme.colors.text, fontSize: 18 }]}>Community Addons</Text>
                <TouchableOpacity onPress={() => fetchCommunityAddons()}>
                  <Text style={{ color: theme.colors.textSecondary, fontWeight: '700' }}>REFRESH</Text>
                </TouchableOpacity>
              </View>
              {communityLoading && <ActivityIndicator size="small" color={theme.colors.primary} />}
              {communityError ? <Text style={{ color: theme.colors.error, marginTop: 8 }}>{communityError}</Text> : null}
              {(!communityLoading && filteredCommunityAddons.length === 0 && !communityError) && (
                <Text style={{ color: theme.colors.textSecondary }}>{searchQuery ? 'No community addons match your search.' : 'No community addons found.'}</Text>
              )}
              {filteredCommunityAddons.map((c, i) => {
                const installed = (addons || []).some(a => a.url && c.url && a.url === c.url);
                return (
                  <View key={`comm-${i}`} style={[styles.addonCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                    <View style={styles.addonHeader}>
                      <View style={[styles.iconContainer, { backgroundColor: theme.colors.inputBackground }]}>
                        <AddonLogo uri={c.logo} isCommunity={true} theme={theme} />
                      </View>
                      <View style={styles.addonTitleBlock}>
                        <View style={styles.addonTitleRow}>
                          <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>{c.name || c.url}</Text>
                        </View>
                        <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]} numberOfLines={1}>{c.description || ''}</Text>
                      </View>
                      {c.url ? (
                        <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>{installed ? 'Installed' : ''}</Text>
                      ) : (
                        <Text style={[styles.addonVersion, { color: theme.colors.error }]}>Unavailable</Text>
                      )}
                    </View>

                    <Text style={[styles.addonDescription, { color: theme.colors.text }]} numberOfLines={3}>{c.description || 'No description available.'}</Text>

                    <View style={{ marginTop: 6 }}>
                      {installed ? (
                        <TouchableOpacity
                          style={[styles.installBtn, { backgroundColor: theme.colors.primary }]}
                          onPress={() => {
                            Alert.alert('Configure', 'Open configuration for this addon in the Installed list.');
                          }}
                        >
                          <Text style={styles.installBtnText}>Configure</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.installBtn, { backgroundColor: c.url ? theme.colors.primary : theme.colors.inputBackground, opacity: c.url ? 1 : 0.6 }]}
                          disabled={!c.url || installingUrls.includes(c.url)}
                          onPress={async () => {
                            if (!c.url) {
                              Alert.alert('Unavailable', 'This addon has no installable manifest URL.');
                              return;
                            }
                            setInstallingUrls(prev => [...prev, c.url]);
                            try {
                              const result = await addAddon(c.url);
                              const ok = result?.success ?? result === true;
                              if (ok) {
                                // Silently installed
                              } else if (result?.reason === 'already_exists') {
                                Alert.alert('Already Installed', 'This addon is already in your list.');
                              } else if (result?.reason === 'invalid_url') {
                                Alert.alert('Invalid URL', 'The addon URL appears invalid.');
                              } else {
                                Alert.alert('Install failed', 'Could not install addon.');
                              }
                            } finally {
                              setInstallingUrls(prev => prev.filter(u => u !== c.url));
                            }
                          }}
                        >
                          {installingUrls.includes(c.url) ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.installBtnText}>Install</Text>}
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Render Scraper Providers when on 'All' or 'Installed' tab */}
          {(activeFilter === 'All' || activeFilter === 'Installed') && filteredProviders.length > 0 && (
            <View style={{ marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <Text style={[styles.heroTitle, { color: theme.colors.text, fontSize: 16 }]}>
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
                >
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: '700' }}>
                    {isSyncingAll ? 'SYNCING...' : 'SYNC'}
                  </Text>
                </TouchableOpacity>
              </View>

              {filteredProviders.map((prov, index) => {
                const isEnabled = !extensionManager.isProviderDisabled(prov.value);
                return (
                  <View key={`scraper-prov-${index}`} style={[styles.addonCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                    <View style={styles.addonHeader}>
                      <View style={[styles.iconContainer, { backgroundColor: theme.colors.inputBackground }]}>
                        <Ionicons name="cloud-download-outline" size={24} color={theme.colors.text} />
                      </View>
                      <View style={styles.addonTitleBlock}>
                        <View style={styles.addonTitleRow}>
                          <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>{prov.display_name}</Text>
                          <View style={[styles.builtinBadge, { backgroundColor: theme.colors.primary + '22', borderColor: theme.colors.primary + '55' }]}>
                            <Text style={[styles.builtinBadgeText, { color: theme.colors.primary }]}>Scraper</Text>
                          </View>
                        </View>
                        <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>ID: {prov.value}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>v{prov.version || '1.0'}</Text>
                        <Switch
                          value={isEnabled}
                          onValueChange={() => toggleProvider(prov.value)}
                          trackColor={{ false: '#767577', true: theme.colors.primary }}
                          thumbColor="#fff"
                          style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }}
                        />
                      </View>
                    </View>

                    <Text style={[styles.addonDescription, { color: theme.colors.text }]}>
                      Fast multi-quality scraper provider. Local Hermes JS execution.
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* Render Stremio Addons */}
          {(activeFilter === 'All' || activeFilter === 'Installed' || activeFilter === 'Built-in') && (
            <View>
              {(activeFilter === 'All' || activeFilter === 'Installed') && filteredAddons.length > 0 && (
                <Text style={[styles.heroTitle, { color: theme.colors.text, fontSize: 16, marginBottom: 12 }]}>
                  Stremio Addons ({filteredAddons.length})
                </Text>
              )}

              {filteredAddons.map((addon, index) => (
                <View key={index} style={[styles.addonCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
                  <View style={styles.addonHeader}>
                    <View style={[styles.iconContainer, { backgroundColor: theme.colors.inputBackground }]}>
                      <AddonLogo uri={addon.logo} isCommunity={false} theme={theme} />
                    </View>
                    <View style={styles.addonTitleBlock}>
                      <View style={styles.addonTitleRow}>
                        <Text style={[styles.addonName, { color: theme.colors.text }]} numberOfLines={1}>{addon.name}</Text>
                        {isInbuiltAddon(addon)
                          ? <View style={[styles.builtinBadge, { backgroundColor: theme.colors.primary + '22', borderColor: theme.colors.primary + '55' }]}>
                              <Text style={[styles.builtinBadgeText, { color: theme.colors.primary }]}>Built-in</Text>
                            </View>
                          : <Ionicons name="checkmark-circle" size={16} color={theme.colors.textSecondary} style={{ marginLeft: 5 }} />
                        }
                        {(!isInbuiltAddon(addon) && (addon.configure || addon.configureUrl)) && (
                          <TouchableOpacity
                            onPress={async () => {
                              let url = addon.configure || addon.configureUrl;
                              if (!url) {
                                Alert.alert('Open failed', 'No configuration URL available.');
                                return;
                              }
                              try {
                                if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
                                const can = await Linking.canOpenURL(url);
                                if (!can) {
                                  Alert.alert('Open failed', 'Cannot open configuration URL on this device.');
                                  return;
                                }
                                await Linking.openURL(url);
                              } catch (e) {
                                Alert.alert('Open failed', 'Could not open configuration URL.');
                              }
                            }}
                            style={{ marginLeft: 8 }}
                          >
                            <Ionicons name="settings" size={18} color={theme.colors.primary} />
                          </TouchableOpacity>
                        )}
                      </View>
                      <Text style={[styles.addonTypes, { color: theme.colors.textSecondary }]}>Movies, Series</Text>
                    </View>
                    <Text style={[styles.addonVersion, { color: theme.colors.textSecondary }]}>v{addon.version || '1.0.0'}</Text>
                  </View>

                  <Text style={[styles.addonDescription, { color: theme.colors.text }]}>
                    {addon.description || 'This addon provides streams for movies and series.'}
                  </Text>

                  {isInbuiltAddon(addon) ? (
                    <View style={[styles.uninstallBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.inputBackground }]}>
                      <Ionicons name="lock-closed-outline" size={14} color={theme.colors.textSecondary} style={{ marginRight: 6 }} />
                      <Text style={[styles.uninstallBtnText, { color: theme.colors.textSecondary }]}>Protected — always active</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.uninstallBtn, { borderColor: theme.colors.border }]}
                      onPress={() => {
                        Alert.alert('Uninstall Addon', `Are you sure you want to remove ${addon.name}?`, [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Uninstall', style: 'destructive', onPress: () => removeAddon(addon.url) }
                        ]);
                      }}
                    >
                      <Text style={[styles.uninstallBtnText, { color: theme.colors.textSecondary }]}>Uninstall</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          )}

          {activeFilter !== 'Providers' && activeFilter !== 'Community' && filteredAddons.length === 0 && filteredProviders.length === 0 && (
            <EmptyState
              icon="extension-puzzle-outline"
              title="No extensions found"
              subtitle="Install one below or switch to the Providers tab."
              colors={theme.colors}
            />
          )}

          {/* Input for adding custom manifests */}
          <View style={[styles.addonCard, { backgroundColor: theme.colors.surface, padding: 20, borderColor: theme.colors.border, shadowColor: theme.colors.cardShadow }]}>
             <Text style={[styles.addonName, { color: theme.colors.text, marginBottom: 10 }]}>Install Custom Addon</Text>
             <Text style={[styles.addonDescription, { color: theme.colors.textSecondary, marginBottom: 15 }]}>
                Paste a Stremio manifest.json URL here to install community addons.
             </Text>
             <TextInput
                value={newAddonUrl} 
                onChangeText={setNewAddonUrl}
                placeholder="https://addon.strem.fun/manifest.json"
                placeholderTextColor={theme.colors.textSecondary}
                style={[styles.installInput, { backgroundColor: theme.colors.inputBackground, color: theme.colors.text, borderColor: theme.colors.border }]}
                autoCapitalize="none"
                autoCorrect={false}
             />
             <TouchableOpacity
                style={[styles.installBtn, { backgroundColor: isInstallingCustom ? (theme.colors.textSecondary || '#888') : theme.colors.primary }]}
                disabled={isInstallingCustom}
                onPress={async () => {
                  if (!newAddonUrl.trim() || isInstallingCustom) return;
                  setIsInstallingCustom(true);
                    try {
                      const result = await addAddon(newAddonUrl.trim());
                      const ok = result?.success ?? result === true;
                      if (ok && result?.partial) {
                        Alert.alert('Installed (offline)', 'Addon URL saved as a placeholder — manifest fetch failed. The app will retry fetching the manifest later.');
                        setNewAddonUrl('');
                      } else if (ok) {
                        // Silently installed
                        setNewAddonUrl('');
                      } else if (result?.reason === 'already_exists') {
                        Alert.alert('Already Installed', 'This addon is already in your list.');
                      } else if (result?.reason === 'invalid_url') {
                        Alert.alert('Invalid URL', 'Please enter a valid Stremio manifest URL.');
                      } else {
                        Alert.alert('Installation Failed', 'Could not fetch the addon manifest. Check the URL and your internet connection.');
                      }
                    } finally {
                      setIsInstallingCustom(false);
                    }
                }}
             >
                {isInstallingCustom ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <Ionicons name="add-circle-outline" size={16} color="#fff" />
                    <Text style={styles.installBtnText}>Install Addon</Text>
                  </View>
                )}
             </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 15,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 50,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  filterStrip: {
    paddingBottom: 10,
  },
  filterScroll: {
    paddingHorizontal: 15,
    gap: 10,
  },
  filterChip: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
  },
  filterText: {
    fontSize: 14,
    fontWeight: '500',
  },
  content: {
    padding: 16,
    paddingBottom: 120,
  },
  addonCard: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
  },
  addonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  iconContainer: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  addonTitleBlock: {
    flex: 1,
  },
  addonTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addonName: {
    fontSize: 18,
    fontWeight: '700',
  },
  addonTypes: {
    fontSize: 13,
    marginTop: 2,
  },
  addonVersion: {
    fontSize: 12,
    fontWeight: '500',
  },
  addonDescription: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 16,
  },
  uninstallBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uninstallBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  builtinBadge: {
    marginLeft: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  builtinBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  installInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    marginBottom: 15,
  },
  installBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  installBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  }
});
