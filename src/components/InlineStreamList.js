import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { ActivityIndicator, Alert, Animated, Easing, LayoutAnimation, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, UIManager, Vibration, View } from 'react-native';
import AnimatedSheetModal from './AnimatedSheetModal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { LinearGradient } from 'expo-linear-gradient';
import { isGatewayReady, waitForGatewayReady, markGatewayReady, startGatewayHealthPolling } from '../utils/GatewayReady';
import AnimatedCard from './AnimatedCard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '../context/ThemeContext';
import { darkTheme, lightTheme } from '../styles/theme';
import { settingsLanguageToCode, languageLabels } from '../utils/languages';
import LanguagePill from './LanguagePill';
import { getReleaseStatusInfo } from '../utils/releaseStatus';
import {
  GATEWAY_HOST_KEY,
  EMBEDDED_GATEWAY_TARGET,
  parseGatewayTarget,
  buildGatewayTorrentUrl,
  resolvePlayableUrl,
  extractStreamSpecs,
  checkGatewayReachable,
} from '../utils/streamPlayback';

const QUALITY_COLORS = {
  '4K':    '#F59E0B',   // cinema gold for 4K
  '2160p': '#F59E0B',
  '1080p': '#8EAEC6',   // icy slate blue for 1080p
  '720p':  '#A3C4A8',   // muted sage green for 720p
  '480p':  '#D4A865',   // warm muted amber for 480p
  'SD':    '#8FA5CC',   // muted blue-grey for SD
};

const QUALITY_RANK = { '4K': 0, '2160p': 0, '1080p': 1, '720p': 2, 'SD': 3, '480p': 3, 'Unknown': 4 };

const getQualityColor = (quality) => {
  if (!quality) return null;
  for (const [key, color] of Object.entries(QUALITY_COLORS)) {
    if (quality.toUpperCase().includes(key.toUpperCase())) return color;
  }
  return null;
};

const StreamCardItem = React.memo(({ stream, index = 0, theme, selectedTab, onPlay, onLongPress }) => {
  const streamName = stream?.name;
  const streamAddonName = stream?.addonName;
  const streamProviderName = stream?.providerName;
  const streamAddonId = stream?.addonId;

  // Strip redundant provider name prefix when scoped inside that provider's tab
  const cleanDisplayName = useMemo(() => {
    if (!stream) return '';
    const raw = streamName || streamAddonName || 'Stream';
    const providerName = streamAddonName || streamProviderName || '';
    if (selectedTab && selectedTab !== 'All' && selectedTab !== 'all' && providerName) {
      const isMatchingTab =
        providerName.toLowerCase() === selectedTab.toLowerCase() ||
        (streamAddonId && streamAddonId.toLowerCase().includes(selectedTab.toLowerCase()));
      if (isMatchingTab) {
        const escapedProvider = String(providerName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const prefixRegex = new RegExp(`^${escapedProvider}\\s*[•·\\-|]\\s*`, 'i');
        if (prefixRegex.test(raw)) {
          const stripped = raw.replace(prefixRegex, '').trim();
          if (stripped.length > 0) return stripped;
        }
      }
    }
    return raw;
  }, [stream, streamName, streamAddonName, streamProviderName, streamAddonId, selectedTab]);

  const handlePress = useCallback(() => {
    if (!stream) return;
    try { Vibration.vibrate(12); } catch (_) {}
    onPlay?.(stream);
  }, [onPlay, stream]);

  const handleLongPress = useCallback(() => {
    if (!stream) return;
    onLongPress?.(stream);
  }, [onLongPress, stream]);

  if (!stream) return null;

  const qColor = getQualityColor(stream.quality);
  const isDirectHttp = stream.isDirectHttp;
  const isLoopback = stream.isLoopback;
  const isCachedDebrid = !!(stream.isCached && isDirectHttp);
  const isTopPick = index === 0;
  const specs = extractStreamSpecs(stream.title || stream.name || '');

  const cardBorder = isTopPick
    ? theme.colors.cardBorderActive
    : isCachedDebrid
      ? theme.colors.successBorder
      : stream.isTorrent
        ? theme.colors.infoBorder
        : isDirectHttp
          ? theme.colors.successBorder
          : theme.colors.cardBorder;

  const playIconBg = isCachedDebrid
    ? theme.colors.success
    : stream.isTorrent
      ? theme.colors.info
      : isDirectHttp
        ? theme.colors.success
        : theme.colors.primary;
  const playIconInk = playIconBg === theme.colors.primary ? (theme.colors.onPrimary || '#fff') : '#fff';

  const seederLabel = stream.seeders != null
    ? stream.seeders >= 1000
      ? `${(stream.seeders / 1000).toFixed(1)}k`
      : `${stream.seeders}`
    : null;

  const numSeeds = Number(stream.seeders || 0);
  const isHighSeeds = numSeeds >= 50;
  const isMediumSeeds = numSeeds >= 10 && numSeeds < 50;

  return (
    <AnimatedCard
      style={[
        localStyles.streamCard,
        {
          backgroundColor: isTopPick ? theme.colors.surfaceTintedStrong : theme.colors.cardBackground,
          borderColor: cardBorder,
        },
      ]}
      onPress={handlePress}
      onLongPress={handleLongPress}
      delayLongPress={2000}
    >
      <LinearGradient
        colors={isTopPick ? theme.colors.featuredCardGradient : theme.colors.cardGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* Uncluttered Header: only play icon, title (full flex: 1), and primary quality badge on right */}
      <View style={localStyles.streamHeader}>
        <View style={[localStyles.playIconContainer, { backgroundColor: playIconBg }]}>
          <Ionicons name={stream.isTorrent ? 'magnet-outline' : 'play'} size={12} color={playIconInk} />
        </View>
        <Text style={[localStyles.streamName, { color: theme.colors.text }]} numberOfLines={1}>
          {cleanDisplayName}
        </Text>
        {isTopPick && (
          <View style={[localStyles.topPickBadge, { backgroundColor: theme.colors.badgeBg, borderColor: theme.colors.badgeBorder }]}>
            <Ionicons name="sparkles" size={10} color={theme.colors.primary} />
            <Text style={[localStyles.topPickText, { color: theme.colors.primary }]}>Top</Text>
          </View>
        )}
        {stream.quality && stream.quality !== 'Unknown' && (
          <View style={[
            localStyles.qualityBadge,
            stream.quality === '4K' || stream.quality === '2160p'
              ? { backgroundColor: theme.colors.goldBg, borderColor: theme.colors.goldBorder, borderWidth: 1 }
              : qColor
                ? { backgroundColor: qColor + '22', borderColor: qColor + '55' }
                : { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.pillBorder }
          ]}>
            <Text style={[
              localStyles.qualityText,
              (stream.quality === '4K' || stream.quality === '2160p')
                ? { color: '#F59E0B', fontWeight: '600', letterSpacing: 0.1 }
                : qColor ? { color: qColor, fontWeight: '500' } : { color: theme.colors.textSecondary }
            ]}>
              {stream.quality}
            </Text>
          </View>
        )}
      </View>

      <Text style={[localStyles.streamTitle, { color: theme.colors.text }]} numberOfLines={2}>{stream.title}</Text>

      {/* Stream Footer with badges & metadata wrapped gracefully */}
      <View style={[localStyles.streamFooter, { flexWrap: 'wrap', gap: 6 }]}>
        {/* Debrid provider tag (RD / AD / PM …) */}
        {stream.debridTag && (
          <View style={[localStyles.streamPill, { backgroundColor: 'rgba(163,196,168,0.18)', borderColor: 'rgba(163,196,168,0.45)', borderWidth: 1 }]}>
            <Text style={[localStyles.streamPillText, { color: '#A3C4A8', fontWeight: '600' }]}>{stream.debridTag}</Text>
          </View>
        )}
        {/* Cached badge — guaranteed instant playback */}
        {isCachedDebrid && (
          <View style={[localStyles.streamPill, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder, borderWidth: 1.2 }]}>
            <Ionicons name="flash" size={10} color={theme.colors.success} />
            <Text style={[localStyles.streamPillText, { color: theme.colors.success, fontWeight: '600', letterSpacing: 0.2 }]}>Cached</Text>
          </View>
        )}
        {isDirectHttp && !isCachedDebrid && (
          <View style={[localStyles.streamPill, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder, borderWidth: 1 }]}>
            <Ionicons name="flash-outline" size={9} color={theme.colors.success} />
            <Text style={[localStyles.streamPillText, { color: theme.colors.success, fontWeight: '700' }]}>Direct</Text>
          </View>
        )}
        {isLoopback && (
          <View style={[localStyles.streamPill, { backgroundColor: 'rgba(212,168,101,0.15)', borderColor: 'rgba(212,168,101,0.35)', borderWidth: 1 }]}>
            <Text style={[localStyles.streamPillText, { color: '#D4A865' }]}>Gateway</Text>
          </View>
        )}
        {stream.isTorrent && (
          <View style={[localStyles.streamPill, { backgroundColor: 'rgba(142,174,198,0.15)', borderColor: 'rgba(142,174,198,0.35)', borderWidth: 1 }]}>
            <Text style={[localStyles.streamPillText, { color: '#8EAEC6' }]}>Torrent</Text>
          </View>
        )}
        {stream.isProvider && (
          <View style={[localStyles.streamPill, { backgroundColor: 'rgba(142,174,198,0.15)', borderColor: 'rgba(142,174,198,0.35)', borderWidth: 1 }]}>
            <Text style={[localStyles.streamPillText, { color: '#8EAEC6' }]}>Site Stream</Text>
          </View>
        )}
        {stream.size ? (
          <View style={[localStyles.metaPill, { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.3)', borderWidth: 1 }]}>
            <Ionicons name="save-outline" size={11} color="#10B981" />
            <Text style={[localStyles.metaPillText, { color: '#10B981', fontWeight: '600' }]}>{stream.size}</Text>
          </View>
        ) : null}
        {seederLabel && (
          <View style={[
            localStyles.metaPill,
            isHighSeeds
              ? { backgroundColor: 'rgba(16, 185, 129, 0.16)', borderColor: 'rgba(16, 185, 129, 0.38)', borderWidth: 1 }
              : isMediumSeeds
                ? { backgroundColor: 'rgba(56, 189, 248, 0.14)', borderColor: 'rgba(56, 189, 248, 0.35)', borderWidth: 1 }
                : { backgroundColor: theme.colors.inputBackground }
          ]}>
            <Ionicons
              name={isHighSeeds ? "flame" : isMediumSeeds ? "people" : "people-outline"}
              size={11}
              color={isHighSeeds ? "#10B981" : isMediumSeeds ? "#38BDF8" : theme.colors.textSecondary}
            />
            <Text style={[
              localStyles.metaPillText,
              {
                color: isHighSeeds ? "#10B981" : isMediumSeeds ? "#38BDF8" : theme.colors.textSecondary,
                fontWeight: isHighSeeds ? '800' : '700',
              }
            ]}>
              {seederLabel} seeds
            </Text>
          </View>
        )}
        <LanguagePill languages={stream.languages} theme={theme} />
        {specs.map((spec, idx) => {
          const isHdrOrDv = spec === 'DV' || spec === 'HDR';
          const isAtmos = spec === 'Atmos';
          return (
            <View
              key={`stream-spec-${idx}`}
              style={[
                localStyles.metaPill,
                isHdrOrDv
                  ? { backgroundColor: 'rgba(245, 158, 11, 0.16)', borderColor: 'rgba(245, 158, 11, 0.4)', borderWidth: 1 }
                  : isAtmos
                    ? { backgroundColor: 'rgba(167, 139, 250, 0.16)', borderColor: 'rgba(167, 139, 250, 0.4)', borderWidth: 1 }
                    : { backgroundColor: theme.colors.inputBackground },
                { marginRight: 0 }
              ]}
            >
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: '600',
                  color: isHdrOrDv ? '#F59E0B' : isAtmos ? '#38BDF8' : theme.colors.textSecondary,
                  letterSpacing: 0.2,
                }}
              >
                {spec}
              </Text>
            </View>
          );
        })}
        {stream.addonName && (
          <View style={[localStyles.metaPill, { backgroundColor: theme.colors.inputBackground }]}>
            <Ionicons name="extension-puzzle-outline" size={11} color={theme.colors.textSecondary} />
            <Text style={[localStyles.metaPillText, { color: theme.colors.textSecondary }]}>{stream.addonName}</Text>
          </View>
        )}
      </View>
    </AnimatedCard>
  );
});

// Phase 1 Source Card — shown when user searches (fast, no streams yet)
// Tap triggers Phase 2 (getMeta + getStream) for this specific provider
const SourceCardItem = React.memo(({ source, theme, onTap, isLoading }) => {
  if (!source) return null;
  const qColor = getQualityColor(source.quality);
  const specs = extractStreamSpecs(source.postTitle);
  const isAddon = !!source.isAddon;

  return (
    <AnimatedCard
      style={[
        localStyles.streamCard,
        {
          backgroundColor: theme.colors.cardBackground,
          borderColor: isAddon ? theme.colors.infoBorder : theme.colors.cardBorderActive,
          opacity: isLoading ? 0.7 : 1,
        },
      ]}
      onPress={() => onTap(source)}
    >
      <LinearGradient
        colors={theme.colors.cardGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={localStyles.streamHeader}>
        <View style={[localStyles.playIconContainer, { backgroundColor: isAddon ? theme.colors.info : theme.colors.primary }]}>
          {isLoading
            ? <ActivityIndicator size={12} color={isAddon ? '#fff' : (theme.colors.onPrimary || '#fff')} />
            : <Ionicons name={isAddon ? "extension-puzzle-outline" : "server-outline"} size={13} color={isAddon ? '#fff' : (theme.colors.onPrimary || '#fff')} />}
        </View>
        <Text style={[localStyles.streamName, { color: theme.colors.text }]} numberOfLines={1}>
          {source.providerName}
        </Text>
        {isAddon ? (
          <View style={[localStyles.qualityBadge, { backgroundColor: theme.colors.infoLight, borderColor: theme.colors.infoBorder, borderWidth: 1 }]}>
            <Text style={[localStyles.qualityText, { color: theme.colors.info, fontWeight: '700' }]}>
              ADDON
            </Text>
          </View>
        ) : (
          source.quality && source.quality !== 'Unknown' && (
            <View style={[localStyles.qualityBadge, qColor
              ? { backgroundColor: qColor + '22', borderColor: qColor + '55' }
              : { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.pillBorder }]}>
              <Text style={[localStyles.qualityText, qColor ? { color: qColor } : { color: theme.colors.textSecondary }]}>
                {source.quality}
              </Text>
            </View>
          )
        )}
        <View style={[localStyles.streamPill, {
          backgroundColor: isAddon ? theme.colors.infoLight : theme.colors.goldBg,
          borderColor: isAddon ? theme.colors.infoBorder : theme.colors.goldBorder,
          borderWidth: 1,
        }]}>
          <Ionicons name={isLoading ? "sync" : "flash-outline"} size={10} color={isAddon ? theme.colors.info : theme.colors.gold} />
          <Text style={[localStyles.streamPillText, { color: isAddon ? theme.colors.info : theme.colors.gold, fontWeight: '600' }]}>
            {isLoading ? 'Loading...' : 'Load'}
          </Text>
        </View>
      </View>

      <Text style={[localStyles.streamTitle, { color: theme.colors.text }]} numberOfLines={2}>
        {source.postTitle}
      </Text>

      <View style={localStyles.streamFooter}>
        {source.size ? (
          <View style={[localStyles.metaPill, { backgroundColor: theme.colors.successLight, borderColor: theme.colors.successBorder, borderWidth: 1 }]}>
            <Ionicons name="save-outline" size={11} color={theme.colors.success} />
            <Text style={[localStyles.metaPillText, { color: theme.colors.success, fontWeight: '600' }]}>{source.size}</Text>
          </View>
        ) : null}
        <LanguagePill languages={source.languages} theme={theme} />
        {specs.map((spec, idx) => (
          <View key={`spec-${idx}`} style={[localStyles.metaPill, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder, borderWidth: 1, marginRight: 0 }]}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: theme.colors.textSecondary }}>{spec}</Text>
          </View>
        ))}
      </View>
    </AnimatedCard>
  );
});

const InlineStreamList = ({
  meta,
  streams = [],
  sources = [],        // Phase 1 source cards from getProviderPosts
  providerStatuses = {},
  onSourceTap,         // (sourceCard) => Promise<void> — Phase 2 trigger
  loadingStreams = false,
  navigation,
  addDownload,
  settings,
}) => {
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme);
  const [activeAddonTab, setActiveAddonTab] = useState('All');
  const [selectedStreamDetails, setSelectedStreamDetails] = useState(null);
  const [isGatewayConnecting, setIsGatewayConnecting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [loadingSourceIds, setLoadingSourceIds] = useState(() => new Set()); // providerValues being loaded
  const tabTransitionAnim = useRef(new Animated.Value(1)).current;
  const isFirstTabMountRef = useRef(true);

  useEffect(() => {
    if (isFirstTabMountRef.current) {
      isFirstTabMountRef.current = false;
      return;
    }
    tabTransitionAnim.setValue(0);
    Animated.timing(tabTransitionAnim, {
      toValue: 1,
      duration: 170,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeAddonTab, tabTransitionAnim]);

  const handleSourceTap = useCallback(async (source) => {
    // Per-source guard: tapping a different provider while one resolves is
    // allowed (parallel Phase-2 extraction); only the same card is blocked.
    if (loadingSourceIds.has(source.providerValue)) return;
    setLoadingSourceIds(prev => new Set(prev).add(source.providerValue));
    try {
      if (onSourceTap) await onSourceTap(source);
    } finally {
      setLoadingSourceIds(prev => {
        const next = new Set(prev);
        next.delete(source.providerValue);
        return next;
      });
    }
  }, [onSourceTap, loadingSourceIds]);

  const handlePlay = useCallback(async (stream) => {
    try {
      if (stream.isTorrent) {
        if (!stream.infoHash) { Alert.alert('Stream Not Playable', 'This torrent stream has no info hash.'); return; }
        const storedTarget = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        const parsedTarget = parseGatewayTarget(storedTarget || EMBEDDED_GATEWAY_TARGET);
        const target = parsedTarget || parseGatewayTarget(EMBEDDED_GATEWAY_TARGET);
        const streamUrl = buildGatewayTorrentUrl(target, stream.infoHash, stream.fileIdx, stream.trackers || []);
        if (!streamUrl) { Alert.alert('Error', 'Could not build a playable URL for this torrent.'); return; }
        // Stremio-style pre-warm: start WebTorrent session immediately so DHT +
        // peer discovery runs while we await gateway readiness. By the time VLC
        // connects the torrent often already has metadata + first pieces ready.
        fetch(streamUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => { });
        // Stremio-style: never block the user waiting for the gateway.
        // Do a quick non-blocking check (up to 8 s on first cold-boot) then
        // navigate regardless. VLC's auto-retry + the player loading indicator
        // handle the case where the gateway is still warming up.
        if (!isGatewayReady()) {
          startGatewayHealthPolling(target.host, target.port);
          setIsGatewayConnecting(true);
          const quickUp = await waitForGatewayReady(8000);
          if (!quickUp) {
            const directOk = await checkGatewayReachable(target.host, target.port);
            if (directOk) markGatewayReady(target.host, target.port);
          }
          setIsGatewayConnecting(false);
        }
        // Always navigate — player handles buffering and auto-retries.
        navigation.navigate('Player', {
          url: streamUrl,
          title: stream.title || stream.name || meta?.name || 'Torrent Stream',
          mediaTitle: meta?.name || 'Torrent Stream',
          poster: meta?.poster || '',
          background: meta?.background || '',
          id: meta?.id || meta?.imdb_id,
          mediaType: meta?.type || 'movie',
          availableStreams: streams,
          stream: stream,
          selectedStream: stream,
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || null,
          targetProviderName: stream.addonName || stream.providerName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: stream.postLink || null,
          targetPostTitle: stream.postTitle || null,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
        });
      } else if (stream.url) {
        const playableUrl = await resolvePlayableUrl(stream.url);
        if (!playableUrl) { Alert.alert('Error', 'Could not resolve a playable URL for this stream.'); return; }
        navigation.navigate('Player', {
          url: playableUrl,
          title: stream.title || stream.name || 'Streaming Video',
          mediaTitle: meta?.name || 'Streaming Video',
          poster: meta?.poster || '',
          background: meta?.background || '',
          id: meta?.id || meta?.imdb_id,
          mediaType: meta?.type || 'movie',
          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
          availableStreams: streams,
          stream: stream,
          selectedStream: stream,
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || null,
          targetProviderName: stream.addonName || stream.providerName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: stream.postLink || null,
          targetPostTitle: stream.postTitle || null,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
        });
      } else {
        Alert.alert('Stream Not Playable', 'The addon cannot provide a playable link for this stream.');
      }
    } catch (error) {
      console.error('handlePlay error:', error);
      Alert.alert('Playback Error', error?.message || 'An unexpected error occurred while trying to play this stream.');
    }
  }, [navigation, meta, streams]);

  const handleLongPress = useCallback((stream) => {
    Vibration.vibrate(20);
    setSelectedStreamDetails(stream);
  }, []);

  const renderDetailsModal = () => {
    if (!selectedStreamDetails) return null;
    const stream = selectedStreamDetails;
    return (
      <AnimatedSheetModal
        visible={true}
        variant="sheet"
        backdropColor={theme.colors.modalOverlay || 'rgba(0,0,0,0.6)'}
        onRequestClose={() => setSelectedStreamDetails(null)}
      >
          <View style={[
            localStyles.modalContent,
            {
              backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surface,
              borderColor: theme.colors.glassBorder,
              borderTopWidth: 1,
            },
            theme.shadows?.elevated,
          ]}>
            <View style={[localStyles.modalGrabHandle, { backgroundColor: theme.colors.borderStrong }]} />
            <View style={localStyles.modalHeader}>
              <Text style={[localStyles.modalTitle, { color: theme.colors.text }]}>Stream Details</Text>
              <TouchableOpacity
                onPress={() => setSelectedStreamDetails(null)}
                style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.colors.surfaceTinted, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="close" size={18} color={theme.colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={localStyles.modalBody}>
              <Text style={[localStyles.modalLabel, { color: theme.colors.textSecondary }]}>Addon</Text>
              <Text style={[localStyles.modalValue, { color: theme.colors.text }]}>{stream.addonName || 'Unknown'}</Text>
              <Text style={[localStyles.modalValue, { color: theme.colors.text }]} selectable={true}>{stream.title || stream.name || 'Untitled'}</Text>
              {stream.size && (<><Text style={[localStyles.modalLabel, { color: theme.colors.textSecondary }]}>Size</Text><Text style={[localStyles.modalValue, { color: theme.colors.text }]}>{stream.size}</Text></>)}
              {Array.isArray(stream.languages) && stream.languages.length > 0 && (<><Text style={[localStyles.modalLabel, { color: theme.colors.textSecondary }]}>Languages</Text><Text style={[localStyles.modalValue, { color: theme.colors.text }]}>{languageLabels(stream.languages).join(', ')}</Text></>)}
              {stream.infoHash && (<><Text style={[localStyles.modalLabel, { color: theme.colors.textSecondary }]}>Info Hash</Text><Text style={[localStyles.modalValue, { color: theme.colors.text }]} selectable>{stream.infoHash}</Text></>)}
            </ScrollView>
            <View style={localStyles.modalActions}>
              <TouchableOpacity
                style={[localStyles.modalButton, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder, borderWidth: 1 }]}
                onPress={async () => { const link = stream.url || (stream.infoHash ? `magnet:?xt=urn:btih:${stream.infoHash}` : null); if (link) { await Clipboard.setStringAsync(link); Alert.alert('Copied', 'Stream URL/Magnet copied to clipboard.'); } else { Alert.alert('Error', 'No URL or magnet link available.'); } }}
              >
                <Ionicons name="copy-outline" size={18} color={theme.colors.text} />
                <Text style={[localStyles.modalButtonText, { color: theme.colors.text }]}>Copy Link</Text>
              </TouchableOpacity>

              {(selectedStreamDetails.url || selectedStreamDetails.isTorrent) && (
                <TouchableOpacity
                  style={[localStyles.modalButton, { overflow: 'hidden' }, theme.shadows?.accentGlow]}
                  onPress={async () => {
                    let downloadUrl = selectedStreamDetails.url;
                    if (selectedStreamDetails.isTorrent) {
                      try { const storedTarget = await AsyncStorage.getItem(GATEWAY_HOST_KEY); const parsedTarget = parseGatewayTarget(storedTarget || EMBEDDED_GATEWAY_TARGET); const target = parsedTarget || parseGatewayTarget(EMBEDDED_GATEWAY_TARGET); downloadUrl = buildGatewayTorrentUrl(target, selectedStreamDetails.infoHash, selectedStreamDetails.fileIdx, selectedStreamDetails.trackers || []); } catch (_) { Alert.alert('Error', 'Could not parse gateway target for download.'); return; }
                    } else {
                      try {
                        downloadUrl = await resolvePlayableUrl(selectedStreamDetails.url);
                      } catch (err) {
                        Alert.alert('Download Error', err?.message || 'Could not resolve stream URL for download.');
                        return;
                      }
                    }
                    if (!downloadUrl) {
                      Alert.alert('Error', 'Could not resolve a downloadable URL for this stream.');
                      return;
                    }
                    try {
                      const filenameHint = selectedStreamDetails.title || selectedStreamDetails.name || meta.name || 'Stream';
                      const sourceTag = selectedStreamDetails.isTorrent ? 'magnet' : 'stremio-discover';
                      const success = await addDownload(downloadUrl, { source: sourceTag, filenameHint, headers: selectedStreamDetails.headers || null });
                      if (success) { setSelectedStreamDetails(null); Alert.alert('Download Added', `"${filenameHint}" added to queue.`); navigation.getParent()?.navigate('Download'); }
                    } catch (err) {
                      Alert.alert('Download Error', err?.message || 'Failed to add download.');
                    }
                  }}
                >
                  <LinearGradient colors={theme.colors.primaryGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Ionicons name="download-outline" size={18} color={theme.colors.onPrimary || '#fff'} />
                  <Text style={[localStyles.modalButtonText, { color: theme.colors.onPrimary || '#fff' }]}>Download</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
      </AnimatedSheetModal>
    );
  };

  const sortedStreams = React.useMemo(() => {
    const rankMap = (typeof QUALITY_RANK !== 'undefined' && QUALITY_RANK) || { '4K': 0, '2160p': 0, '1080p': 1, '720p': 2, 'SD': 3, '480p': 3, 'Unknown': 4 };
    const LOOPBACK_RE = /^(127\.0\.0\.1|localhost|::1)/i;
    const rawStreams = Array.isArray(streams) ? streams : [];

    const mapped = rawStreams.filter(Boolean).map(s => {
      let hostname = '';
      if (s.url) {
        const match = s.url.match(/^https?:\/\/([^/?#:]+)/i);
        hostname = match ? match[1] : '';
      }
      const isLoopback = LOOPBACK_RE.test(hostname);
      const isDirectHttp = !!(s.url && s.url.startsWith('http') && !isLoopback);
      return {
        ...s,
        hostname,
        isLoopback,
        isDirectHttp,
      };
    });

    return mapped.sort((a, b) => {
      const prefLang = settingsLanguageToCode(settings?.audioLanguage);
      if (prefLang) {
        const matches = (s) => Array.isArray(s?.languages)
          && (s.languages.includes(prefLang) || s.languages.includes('MULTI') || s.languages.includes('DUAL'));
        const hasA = matches(a);
        const hasB = matches(b);
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
      }

      // Tier 0: debrid-cached direct HTTP (instant, guaranteed to work)
      // Tier 1: non-cached direct non-loopback HTTP
      // Tier 2: loopback HTTP (gateway)
      // Tier 3: torrent infoHash (needs gateway + seeding)
      const tier = (s) => {
        if (s.isCached && s.url && s.url.startsWith('http')) return 0;
        if (!s.url || !s.url.startsWith('http')) return 3;
        return s.isLoopback ? 2 : 1;
      };
      const ta = tier(a), tb = tier(b);
      if (ta !== tb) return ta - tb;
      // Within same tier from the SAME addon: preserve the addon original ordering.
      // Critical for addons like Torrentio that sort by language (e.g. language=hindi).
      // Re-sorting by quality would destroy the intended language priority.
      const sameAddon = (a.addonId || a.addonName) === (b.addonId || b.addonName);
      if (sameAddon) {
        const oa = (a.addonOrder != null) ? a.addonOrder : 0;
        const ob = (b.addonOrder != null) ? b.addonOrder : 0;
        return oa - ob;
      }
      // Across different addons in the same tier: sort by quality then seeders
      const qa = (rankMap[a.quality] != null) ? rankMap[a.quality] : 4;
      const qb = (rankMap[b.quality] != null) ? rankMap[b.quality] : 4;
      if (qa !== qb) return qa - qb;
      // Higher seeders is better for torrent streams
      const sa = (a.seeders != null) ? a.seeders : -1;
      const sb = (b.seeders != null) ? b.seeders : -1;
      return sb - sa;
    });
  }, [streams, settings?.audioLanguage]);

  const uniqueAddons = ['All', ...new Set([
    ...sources.map((s) => s.providerName || s.providerValue || 'Provider'),
    ...sortedStreams.map((s) => s.addonName || s.addonId || 'Unknown')
  ])];

   const safeSources = Array.isArray(sources) ? sources.filter(Boolean) : [];
  const filteredSources = activeAddonTab === 'All'
    ? safeSources
    : safeSources.filter(s => (s.providerName || s.providerValue) === activeAddonTab);

  const displayStreams = activeAddonTab === 'All'
    ? sortedStreams
    : (Array.isArray(sortedStreams) ? sortedStreams : []).filter(s => s && (s.addonName || s.addonId || 'Unknown') === activeAddonTab);

  // Live per-provider status roll-up (searching / available / unavailable / error)
  const statusEntries = Object.values(providerStatuses || {});
  const statusCounts = statusEntries.reduce((acc, s) => {
    const key = s?.status === 'available' ? 'available'
      : s?.status === 'searching' ? 'searching'
        : (s?.status === 'error' ? 'error' : 'unavailable');
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, { available: 0, unavailable: 0, searching: 0, error: 0 });
  const activeTabStatus = activeAddonTab !== 'All'
    ? statusEntries.find(s => s.providerName === activeAddonTab || s.providerValue === activeAddonTab)
    : null;

  return (
    <View style={{ marginTop: 18 }}>
      {(() => {
        const relInfo = getReleaseStatusInfo(meta);
        if (!relInfo?.isUnreleased) return null;
        return (
          <View style={[localStyles.unreleasedBanner, { backgroundColor: theme.colors.warningLight, borderColor: theme.colors.warningBorder }]}>
            <Ionicons name="alert-circle" size={19} color={theme.colors.warning} style={{ marginTop: 1 }} />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[localStyles.unreleasedBannerTitle, { color: theme.colors.warning }]}>
                {`Unreleased Title (${relInfo?.label || 'Coming Soon'})`}
              </Text>
              <Text style={[localStyles.unreleasedBannerText, { color: theme.colors.textSecondary }]}>
                This title has not officially released yet. Streams scraped from providers may be trailers, teasers, or incorrect matches.
              </Text>
            </View>
          </View>
        );
      })()}
      {isGatewayConnecting && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.65)', zIndex: 99, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={{ color: '#fff', marginTop: 14, fontSize: 15, fontWeight: '600' }}>Starting gateway…</Text>
          <Text style={{ color: '#aaa', marginTop: 6, fontSize: 13 }}>Connecting to local torrent server (up to ~35 s on first launch)</Text>
        </View>
      )}

      <View style={{ marginBottom: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '700' }}>Sources</Text>
          {loadingStreams && (
            <ActivityIndicator size="small" color={theme.colors.primary} />
          )}
          {statusEntries.length > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
              {statusCounts.available > 0 && (
                <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: theme.colors.successLight, borderWidth: 1, borderColor: theme.colors.successBorder }}>
                  <Text style={{ color: theme.colors.success, fontSize: 10.5, fontWeight: '700' }}>
                    {statusCounts.available} found
                  </Text>
                </View>
              )}
              {statusCounts.searching > 0 && (
                <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: theme.colors.badgeBg, borderWidth: 1, borderColor: theme.colors.badgeBorder }}>
                  <Text style={{ color: theme.colors.primary, fontSize: 10.5, fontWeight: '700' }}>
                    {statusCounts.searching} checking
                  </Text>
                </View>
              )}
              {statusCounts.searching === 0 && statusCounts.unavailable > 0 && (
                <Text style={{ color: theme.colors.textTertiary || theme.colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                  {statusCounts.unavailable} no match
                </Text>
              )}
            </View>
          )}
        </View>
        {statusEntries.length > 0 && statusCounts.searching > 0 && (
          <View style={{ height: 3, borderRadius: 999, backgroundColor: theme.colors.chipNeutral || 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 8 }}>
            <View
              style={{
                height: '100%',
                borderRadius: 999,
                backgroundColor: theme.colors.primary,
                width: `${Math.max(8, Math.round(((statusEntries.length - statusCounts.searching) / statusEntries.length) * 100))}%`,
              }}
            />
          </View>
        )}
      </View>

      {uniqueAddons.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ paddingHorizontal: 4 }}>
          {uniqueAddons.map((addonName) => {
            const isActiveTab = activeAddonTab === addonName;
            return (
              <TouchableOpacity key={addonName}
                style={[localStyles.addonTab, { borderColor: isActiveTab ? theme.colors.cardBorderActive : theme.colors.pillBorder, backgroundColor: isActiveTab ? theme.colors.badgeBg : theme.colors.surfaceTinted }]}
                onPress={() => { setActiveAddonTab(addonName); setShowAll(false); }}>
                <Text style={[localStyles.addonTabText, { color: isActiveTab ? theme.colors.primary : theme.colors.textSecondary }]}>{addonName}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      <Animated.View
        style={{
          opacity: tabTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }),
          transform: [{ translateY: tabTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
        }}
      >
        {/* Phase 1 Source Cards — provider matches (fast 2-3s discovery) */}
        {filteredSources.map((source, idx) => (
          <SourceCardItem
            key={`source-${source.providerValue}`}
            source={source}
            index={idx}
            theme={theme}
            onTap={handleSourceTap}
            isLoading={loadingSourceIds.has(source.providerValue)}
          />
        ))}

        {filteredSources.length > 0 && displayStreams.length === 0 && !loadingStreams && (
          <View style={{ paddingVertical: 14, alignItems: 'center' }}>
            <Ionicons name="flash-outline" size={20} color={theme.colors.primary} style={{ opacity: 0.75, marginBottom: 4 }} />
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: theme.colors.textSecondary }}>
              Tap any provider or addon above to load streams
            </Text>
          </View>
        )}

        {displayStreams.length > 0 && (
          <View style={{ marginTop: 14, marginBottom: 8 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary, letterSpacing: 0.3 }}>
              Playable Streams ({displayStreams.length})
            </Text>
          </View>
        )}

        {/* Provider tab status: why a selected provider has no card/streams */}
        {activeTabStatus && filteredSources.length === 0 && displayStreams.length === 0 && (
          <View style={[localStyles.providerStatusRow, { backgroundColor: theme.colors.surfaceTinted, borderColor: theme.colors.cardBorder }]}>
            <Ionicons
              name={activeTabStatus.status === 'searching' ? 'search' : activeTabStatus.status === 'error' ? 'alert-circle-outline' : 'information-circle-outline'}
              size={15}
              color={activeTabStatus.status === 'error' ? (theme?.colors?.error || '#EF4444') : (theme?.colors?.textSecondary || '#94A3B8')}
            />
            <Text style={{ color: theme?.colors?.textSecondary || '#94A3B8', fontSize: 12.5, fontWeight: '600', flex: 1 }}>
              {activeTabStatus.status === 'searching'
                ? `Searching ${activeTabStatus.providerName}…`
                : activeTabStatus.status === 'error'
                  ? `${activeTabStatus.providerName}: ${activeTabStatus.reason || 'error'}`
                  : `${activeTabStatus.providerName}: ${activeTabStatus.reason || 'no match found'}`}
            </Text>
          </View>
        )}

        {/* Addon/Torrent streams — already have URLs, play directly */}
        {displayStreams.slice(0, showAll ? undefined : 10).map((stream, idx) => (
          <StreamCardItem
            key={`inline-stream-${idx}`}
            stream={stream}
            index={idx}
            theme={theme}
            selectedTab={activeAddonTab}
            onPlay={handlePlay}
            onLongPress={handleLongPress}
          />
        ))}

        {displayStreams.length > 10 && !showAll && (
          <TouchableOpacity
            style={[
              localStyles.showMoreButton,
              {
                backgroundColor: theme.colors.surfaceTinted,
                borderColor: theme.colors.cardBorderActive,
                borderWidth: 1,
              },
            ]}
            activeOpacity={0.8}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setShowAll(true);
            }}
          >
            <Ionicons name="chevron-down" size={16} color={theme.colors.primary} />
            <Text style={[localStyles.showMoreText, { color: theme.colors.primary }]}>
              Show More (+{displayStreams.length - 10} sources)
            </Text>
          </TouchableOpacity>
        )}

        {loadingStreams && (
          <View style={{ alignItems: 'center', marginVertical: 20 }}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={{ color: theme.colors.textSecondary, marginTop: 10, fontSize: 13, textAlign: 'center', fontWeight: '600' }}>
              {displayStreams.length > 0
                ? `Searching additional sources... Found ${displayStreams.length} streams`
                : (filteredSources.length > 0 ? `Searching providers... Found ${filteredSources.length} source(s)` : 'Searching addons & providers...')}
            </Text>
          </View>
        )}

        {!loadingStreams && streams.length === 0 && sources.length === 0 && (
          <View style={{ alignItems: 'center', paddingVertical: 20 }}>
            <Ionicons name="cloud-offline-outline" size={48} color={theme.colors.textSecondary} style={{ opacity: 0.5 }} />
            <Text style={{ color: theme.colors.textSecondary, marginTop: 12 }}>No sources found.</Text>
          </View>
        )}
      </Animated.View>

      {renderDetailsModal()}
    </View>
  );
};

const localStyles = StyleSheet.create({
  addonTab: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1, marginRight: 8, justifyContent: 'center' },
  addonTabText: { fontWeight: '600', fontSize: 12 },
  providerStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1, marginBottom: 12 },
  streamCard: { padding: 14, borderRadius: 16, borderCurve: 'continuous', marginBottom: 12, borderWidth: 1, overflow: 'hidden' },
  topPickBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 999, borderWidth: 1 },
  topPickText: { fontSize: 10, fontWeight: '800' },
  streamHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 },
  playIconContainer: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  streamName: { fontSize: 15, fontWeight: '700', flex: 1 },
  qualityBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1 },
  qualityText: { fontSize: 11, fontWeight: '600' },
  streamPill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderCurve: 'continuous' },
  streamPillText: { fontSize: 10, fontWeight: '600' },
  streamTitle: { fontSize: 13, marginBottom: 10, lineHeight: 18 },
  streamFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  metaPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderCurve: 'continuous', paddingHorizontal: 8, paddingVertical: 3.5, marginRight: 8, gap: 4 },
  metaPillText: { fontSize: 11, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderCurve: 'continuous', padding: 20, maxHeight: '80%' },
  modalGrabHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalBody: { marginBottom: 20 },
  modalLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4, marginTop: 12 },
  modalValue: { fontSize: 15, fontWeight: '500', lineHeight: 22 },
  modalActions: { flexDirection: 'row', gap: 12, paddingBottom: 10 },
  modalButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 999, borderCurve: 'continuous', gap: 6 },
  modalButtonText: { fontSize: 15, fontWeight: '700' },
  showMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 999,
    borderCurve: 'continuous',
    marginTop: 4,
    marginBottom: 16,
    gap: 8,
  },
  showMoreText: {
    fontSize: 14,
    fontWeight: '700',
  },
  unreleasedBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  unreleasedBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  unreleasedBannerText: {
    fontSize: 11.5,
    lineHeight: 16,
  },
});

export default InlineStreamList;
