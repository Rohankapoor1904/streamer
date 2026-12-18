import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  Vibration,
  View,
} from 'react-native';
import AnimatedSheetModal from '../components/AnimatedSheetModal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { FlashList } from '@shopify/flash-list';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import AmbientGlow from '../components/AmbientGlow';
import { getInbuiltAddons, fetchStreamsFromAddon, isStreamCapableAddon } from '../utils/addons';
import { fetchMetaDetail } from '../utils/cinemeta';
import { useDownloadApp } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { darkTheme, lightTheme } from '../styles/theme';
import { isGatewayReady, startGatewayHealthPolling, verifyAndRestartPolling } from '../utils/GatewayReady';
import { extensionManager } from '../utils/ExtensionManager';
import { settingsLanguageToCode, languageLabels } from '../utils/languages';
import AnimatedCard from '../components/AnimatedCard';
import LanguagePill from '../components/LanguagePill';
import { getReleaseStatusInfo } from '../utils/releaseStatus';
import {
  GATEWAY_HOST_KEY,
  LOOPBACK_HOST_PATTERN,
  EMBEDDED_GATEWAY_TARGET,
  parseGatewayTarget,
  buildGatewayTorrentUrl,
  resolvePlayableUrl,
  extractStreamSpecs,
} from '../utils/streamPlayback';

const normalizeStreamForUI = (stream) => {
  // 1. Detect loopback
  let hostname = '';
  if (stream.url && typeof stream.url === 'string' && stream.url.startsWith('http')) {
    try {
      const match = stream.url.match(/^https?:\/\/([^/?#:]+)/i);
      if (match) hostname = match[1];
    } catch (_) {}
  }
  const isLoopback = !!(stream.url && LOOPBACK_HOST_PATTERN.test(hostname));
  const isDirectHttp = !!(stream.url && stream.url.startsWith('http') && !isLoopback);

  // 2. Pre-calculate sorting tier
  let tier = 3;
  if (stream.isCached && stream.url && stream.url.startsWith('http')) {
    tier = 0;
  } else if (stream.url && stream.url.startsWith('http')) {
    tier = isLoopback ? 2 : 1;
  }

  // 3. Pre-calculate and standardize quality robustly
  let rawQuality = stream.quality || '';
  const combinedText = `${stream.name || ''} ${stream.title || ''} ${stream.description || ''} ${stream.server || ''}`;
  if (!rawQuality || rawQuality === 'Unknown' || rawQuality === 'HD') {
    const qMatch = combinedText.match(/\b(4K|2160p?|1080p?|720p?|480p?|360p?|UHD|FHD|HD|SD)\b/i);
    if (qMatch) {
      rawQuality = qMatch[1];
    }
  }
  let quality = 'HD';
  if (rawQuality) {
    const qUpper = String(rawQuality).toUpperCase().trim();
    if (/\b(4K|2160P?|UHD)\b/i.test(qUpper)) quality = '4K';
    else if (/\b(1080P?|FHD)\b/i.test(qUpper)) quality = '1080p';
    else if (/\b(720P?)\b/i.test(qUpper)) quality = '720p';
    else if (/\b(480P?|SD)\b/i.test(qUpper)) quality = '480p';
    else if (/\b(360P?)\b/i.test(qUpper)) quality = '360p';
    else if (/^\d+p$/i.test(qUpper)) quality = qUpper.toLowerCase();
    else if (/^\d+$/.test(qUpper)) quality = qUpper + 'p';
    else quality = qUpper;
  }

  // 4. Pre-calculate and standardize size representation robustly
  let size = stream.size || '';
  const bytes = stream.behaviorHints?.videoSize || stream.size || stream.filesize;
  if (typeof bytes === 'number' && bytes > 0) {
    if (bytes >= 1024 * 1024 * 1024) {
      size = `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    } else if (bytes >= 1024 * 1024) {
      size = `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    } else {
      size = `${(bytes / 1024).toFixed(0)} KB`;
    }
  } else if (typeof bytes === 'string' && /^\d+$/.test(bytes.trim())) {
    const bytesNum = parseInt(bytes.trim(), 10);
    if (bytesNum >= 1024 * 1024 * 1024) {
      size = `${(bytesNum / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    } else if (bytesNum >= 1024 * 1024) {
      size = `${(bytesNum / (1024 * 1024)).toFixed(1)} MB`;
    } else {
      size = `${(bytesNum / 1024).toFixed(0)} KB`;
    }
  } else if (typeof size === 'string' && size.trim() && size.trim() !== '?') {
    const sizeMatch = size.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:GB|MB|GiB|MiB|gib|mib|gb|mb|kb|KB))\s*(?:\]|\)|\})?/i);
    if (sizeMatch) {
      const raw = sizeMatch[1].trim();
      const parts = raw.match(/([\d.]+)\s*([a-zA-Z]+)/);
      if (parts) {
        size = `${parts[1]} ${parts[2].toUpperCase().replace('I', '')}`;
      }
    }
  } else if (combinedText) {
    const sizeMatch = combinedText.match(/(?:\[|\(|\{)?\s*([\d.]+\s*(?:GB|MB|GiB|MiB|gib|mib|gb|mb|kb|KB))\s*(?:\]|\)|\})?/i);
    if (sizeMatch) {
      const val = parseFloat(sizeMatch[1]);
      const unitMatch = sizeMatch[1].match(/[a-zA-Z]+/);
      const unit = unitMatch ? unitMatch[0].toUpperCase().replace('I', '') : 'GB';
      if (!isNaN(val)) {
        size = `${val} ${unit}`;
      }
    }
  }

  return {
    ...stream,
    isLoopback,
    isDirectHttp,
    tier,
    quality,
    size: size && size !== '?' ? size : null,
  };
};

const getStreamDedupKey = (stream) => {
  if (!stream) return '';
  const baseKey = `${stream.addonId || stream.addonName || 'stream'}::${stream.url || stream.infoHash || stream.link || ''}`;
  return [
    baseKey,
    stream.fileIdx ?? '',
    stream.quality ?? '',
    stream.title ?? '',
    stream.server ?? '',
  ].join('::');
};


const QUALITY_COLORS = {
  '4K':    '#F59E0B',   // Cinema Amber for 4K
  '2160p': '#F59E0B',
  '1080p': '#8EAEC6',   // icy slate blue for 1080p
  '720p':  '#A3C4A8',   // muted sage green for 720p
  '480p':  '#D4A865',   // warm muted amber for 480p
  'SD':    '#8FA5CC',   // muted for SD
};

const QUALITY_RANK = { '4K': 0, '2160p': 0, '1080p': 1, '720p': 2, 'SD': 3, '480p': 3, 'Unknown': 4 };

/**
 * Resolve a numeric TMDB id to its IMDb id through the shared SWR cache in
 * cinemeta. This screen used to `fetch()` external_ids directly at up to three
 * call sites, so tapping one provider could fire the same TMDB request several
 * times and none of it was cached across screens.
 */
const resolveImdbFromTmdb = async (numericId, streamType, signal) => {
  if (!numericId || signal?.aborted) return null;
  try {
    const meta = await fetchMetaDetail(streamType === 'series' ? 'series' : 'movie', `tmdb:${numericId}`);
    // The caller may have navigated away while the cached lookup was pending.
    if (signal?.aborted) return null;
    const imdb = meta?.imdb_id || meta?.imdbId;
    if (typeof imdb === 'string' && imdb.startsWith('tt')) return imdb;
  } catch (_) {}
  return null;
};

const getQualityColor = (quality) => {
  if (!quality) return null;
  for (const [key, color] of Object.entries(QUALITY_COLORS)) {
    if (quality.toUpperCase().includes(key.toUpperCase())) return color;
  }
  return null;
};

const StreamCardItem = React.memo(({ stream, index = -1, theme, selectedTab, onPlay, onLongPress }) => {
  const qColor = getQualityColor(stream.quality);
  const isFeatured = index === 0;
  // Determine stream "type" for visual treatment using precomputed values
  const isDirectHttp = stream.isDirectHttp;
  const isLoopback = stream.isLoopback;
  const isCachedDebrid = !!(stream.isCached && isDirectHttp);
  const specs = extractStreamSpecs(stream.title || stream.name || '');

  // Strip redundant provider name prefix when scoped inside that provider's tab
  const cleanDisplayName = useMemo(() => {
    const raw = stream.name || stream.addonName || 'Stream';
    const providerName = stream.addonName || stream.providerName || '';
    if (selectedTab && selectedTab !== 'All' && selectedTab !== 'all' && providerName) {
      const isMatchingTab =
        providerName.toLowerCase() === selectedTab.toLowerCase() ||
        (stream.addonId && stream.addonId.toLowerCase().includes(selectedTab.toLowerCase()));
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
  }, [stream.name, stream.addonName, stream.providerName, stream.addonId, selectedTab]);

  const cardBorder = isFeatured
    ? (theme.colors.cardBorderActive || theme.colors.primary)
    : isCachedDebrid
      ? (theme.colors.successBorder || 'rgba(16, 185, 129, 0.45)')
      : stream.isTorrent
        ? (theme.colors.infoBorder || 'rgba(56, 189, 248, 0.35)')
        : isDirectHttp
          ? (theme.colors.successBorder || 'rgba(16, 185, 129, 0.32)')
          : (theme.colors.cardBorder || theme.colors.glassBorder || theme.colors.border);

  const playIconBg = isCachedDebrid
    ? '#10B981'                     // emerald for cached
    : stream.isProvider
      ? '#8EAEC6'                   // icy blue for providers
      : stream.isTorrent
        ? '#8EAEC6'                 // icy blue for torrent
        : isDirectHttp
          ? '#10B981'               // emerald for direct
          : theme.colors.primary;

  // Format seeder count as compact string
  const seederLabel = stream.seeders != null
    ? stream.seeders >= 1000
      ? `${(stream.seeders / 1000).toFixed(1)}k`
      : `${stream.seeders}`
    : null;

  const numSeeds = Number(stream.seeders || 0);
  const isHighSeeds = numSeeds >= 50;
  const isMediumSeeds = numSeeds >= 10 && numSeeds < 50;

  const handlePress = useCallback(() => {
    try { Vibration.vibrate(12); } catch (_) {}
    onPlay(stream);
  }, [onPlay, stream]);

  const handleLongPress = useCallback(() => {
    onLongPress(stream);
  }, [onLongPress, stream]);

  return (
    <AnimatedCard
      style={[
        styles.streamCard,
        {
          backgroundColor: isFeatured ? (theme.colors.surfaceTintedStrong || theme.colors.cardBackground) : theme.colors.cardBackground,
          borderColor: cardBorder,
          overflow: 'hidden',
        },
      ]}
      onPress={handlePress}
      onLongPress={handleLongPress}
      delayLongPress={2000}
    >
      {isFeatured && Array.isArray(theme.colors.featuredCardGradient) && (
        <LinearGradient
          colors={theme.colors.featuredCardGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      {/* Uncluttered Header: only play icon, title (full flex: 1), and primary quality badge on right */}
      <View style={styles.streamHeader}>
        <View style={[styles.playIconContainer, { backgroundColor: playIconBg }]}>
          <Ionicons name={stream.isTorrent ? 'magnet-outline' : 'play'} size={12} color="#fff" />
        </View>
        <Text style={[styles.streamName, { color: theme.colors.text }]} numberOfLines={1}>
          {cleanDisplayName}
        </Text>
        {isFeatured && (
          <View style={[styles.qualityBadge, { backgroundColor: theme.colors.badgeBg || theme.colors.primaryLight, borderColor: theme.colors.badgeBorder || theme.colors.primary }]}>
            <Text style={[styles.qualityText, { color: theme.colors.primary, fontWeight: '700' }]}>Top</Text>
          </View>
        )}
        {stream.quality && stream.quality !== 'Unknown' && (
          <View style={[
            styles.qualityBadge,
            stream.quality === '4K' || stream.quality === '2160p'
              ? { backgroundColor: theme.colors.goldBg || 'rgba(245, 158, 11, 0.16)', borderColor: theme.colors.goldBorder || 'rgba(245, 158, 11, 0.45)', borderWidth: 1 }
              : qColor
                ? { backgroundColor: qColor + '22', borderColor: qColor + '55' }
                : { backgroundColor: theme.colors.chipNeutral, borderColor: theme.colors.pillBorder || 'transparent' }
          ]}>
            <Text style={[
              styles.qualityText,
              (stream.quality === '4K' || stream.quality === '2160p')
                ? { color: theme.colors.gold || '#F59E0B', fontWeight: '600', letterSpacing: 0.2 }
                : qColor ? { color: qColor } : { color: theme.colors.textSecondary }
            ]}>
              {stream.quality}
            </Text>
          </View>
        )}
      </View>

      <Text style={[styles.streamTitle, { color: theme.colors.text }]} numberOfLines={2}>{stream.title}</Text>

      {/* Stream Footer with badges & metadata wrapped gracefully */}
      <View style={[styles.streamFooter, { flexWrap: 'wrap', gap: 6 }]}>
        {/* Debrid provider tag (RD / AD / PM …) */}
        {stream.debridTag && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(163,196,168,0.18)', borderColor: 'rgba(163,196,168,0.45)', borderWidth: 1 }]}>
            <Text style={[styles.streamPillText, { color: '#A3C4A8', fontWeight: '600' }]}>{stream.debridTag}</Text>
          </View>
        )}
        {/* Cached badge — guaranteed instant playback */}
        {isCachedDebrid && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(16,185,129,0.22)', borderColor: '#10B981', borderWidth: 1.2 }]}>
            <Ionicons name="flash" size={10} color="#10B981" />
            <Text style={[styles.streamPillText, { color: '#10B981', fontWeight: '600', letterSpacing: 0.2 }]}>Cached</Text>
          </View>
        )}
        {isDirectHttp && !isCachedDebrid && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.3)', borderWidth: 1 }]}>
            <Ionicons name="flash-outline" size={9} color="#10B981" />
            <Text style={[styles.streamPillText, { color: '#10B981', fontWeight: '700' }]}>Direct</Text>
          </View>
        )}
        {isLoopback && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(212,168,101,0.15)', borderColor: 'rgba(212,168,101,0.35)', borderWidth: 1 }]}>
            <Text style={[styles.streamPillText, { color: '#D4A865' }]}>Gateway</Text>
          </View>
        )}
        {stream.isTorrent && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(142,174,198,0.15)', borderColor: 'rgba(142,174,198,0.35)', borderWidth: 1 }]}>
            <Text style={[styles.streamPillText, { color: '#8EAEC6' }]}>Torrent</Text>
          </View>
        )}
        {stream.isProvider && (
          <View style={[styles.streamPill, { backgroundColor: 'rgba(142,174,198,0.15)', borderColor: 'rgba(142,174,198,0.35)', borderWidth: 1 }]}>
            <Text style={[styles.streamPillText, { color: '#8EAEC6' }]}>Site Stream</Text>
          </View>
        )}
        {stream.size && stream.size !== '?' ? (
          <View style={[styles.metaPill, { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.3)', borderWidth: 1 }]}>
            <Ionicons name="save-outline" size={11} color="#10B981" />
            <Text style={[styles.metaPillText, { color: '#10B981', fontWeight: '600' }]}>{stream.size}</Text>
          </View>
        ) : null}
        {/* Seeder count badge */}
        {seederLabel && (
          <View style={[
            styles.metaPill,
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
              styles.metaPillText,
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
              key={`series-stream-spec-${idx}`}
              style={[
                styles.metaPill,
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
      </View>
    </AnimatedCard>
  );
});

// Phase 1 Source Card for StreamListScreen (Vega Architecture)
const SourceCardItem = React.memo(({ source, theme, onTap, isLoading, hasError }) => {
  const qColor = getQualityColor(source.quality);
  const specs = extractStreamSpecs(source.postTitle);
  const isAddon = !!source.isAddon;

  return (
    <AnimatedCard
      style={[
        styles.streamCard,
        {
          backgroundColor: theme.colors.surface,
          borderColor: hasError
            ? 'rgba(248,113,113,0.45)'
            : isAddon ? 'rgba(59,130,246,0.35)' : 'rgba(167,139,250,0.3)',
          opacity: isLoading ? 0.7 : 1,
        },
      ]}
      onPress={() => onTap(source)}
    >
      <View style={styles.streamHeader}>
        <View style={[styles.playIconContainer, { backgroundColor: hasError ? '#B91C1C' : isAddon ? '#2563EB' : '#7C5CBF' }]}>
          {isLoading
            ? <ActivityIndicator size={12} color="#fff" />
            : <Ionicons name={hasError ? "refresh" : isAddon ? "extension-puzzle-outline" : "server-outline"} size={13} color="#fff" />}
        </View>
        <Text style={[styles.streamName, { color: theme.colors.text }]} numberOfLines={1}>
          {source.providerName}
        </Text>
        {isAddon ? (
          <View style={[styles.qualityBadge, { backgroundColor: 'rgba(59,130,246,0.15)', borderColor: 'rgba(59,130,246,0.35)', borderWidth: 1 }]}>
            <Text style={[styles.qualityText, { color: '#3B82F6', fontWeight: '700' }]}>
              ADDON
            </Text>
          </View>
        ) : (
          source.quality && source.quality !== 'Unknown' && (
            <View style={[styles.qualityBadge, qColor
              ? { backgroundColor: qColor + '22', borderColor: qColor + '55' }
              : { backgroundColor: theme.colors.chipNeutral }]}>
              <Text style={[styles.qualityText, qColor ? { color: qColor } : { color: theme.colors.textSecondary }]}>
                {source.quality}
              </Text>
            </View>
          )
        )}
        <View style={[styles.streamPill, {
          backgroundColor: hasError
            ? 'rgba(248,113,113,0.15)'
            : isAddon ? 'rgba(59,130,246,0.18)' : 'rgba(245,158,11,0.16)',
          borderColor: hasError
            ? 'rgba(248,113,113,0.4)'
            : isAddon ? 'rgba(59,130,246,0.4)' : 'rgba(245,158,11,0.4)',
          borderWidth: 1,
        }]}>
          <Ionicons
            name={isLoading ? "sync" : hasError ? "alert-circle-outline" : "flash-outline"}
            size={10}
            color={hasError ? '#F87171' : isAddon ? "#3B82F6" : (theme.colors.primary || '#F59E0B')}
          />
          <Text style={[styles.streamPillText, {
            color: hasError ? '#F87171' : isAddon ? "#3B82F6" : (theme.colors.primary || '#F59E0B'),
            fontWeight: '600',
          }]}>
            {isLoading ? 'Loading...' : hasError ? 'Retry' : 'Load'}
          </Text>
        </View>
      </View>

      <Text style={[styles.streamTitle, { color: theme.colors.text }]} numberOfLines={2}>
        {source.postTitle}
      </Text>

      <View style={styles.streamFooter}>
        {source.size ? (
          <View style={[styles.metaPill, { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.3)', borderWidth: 1 }]}>
            <Ionicons name="save-outline" size={11} color="#10B981" />
            <Text style={[styles.metaPillText, { color: '#10B981', fontWeight: '600' }]}>{source.size}</Text>
          </View>
        ) : null}
        <LanguagePill languages={source.languages} theme={theme} />
        {specs.map((spec, idx) => (
          <View key={`series-spec-${idx}`} style={[styles.metaPill, { backgroundColor: theme.colors.inputBackground, marginRight: 0 }]}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: theme.colors.textSecondary }}>{spec}</Text>
          </View>
        ))}
      </View>
    </AnimatedCard>
  );
});

const StreamListScreen = ({ route, navigation }) => {
  const {
    meta,
    streamType,
    id,
    season,
    episode,
    targetProvider,
    targetProviderName,
    targetPostLink,
    targetPostTitle,
    targetQuality,
    targetSize,
    targetLanguages,
    targetAltPostLinks,
    targetSource,
    initialSources,
    targetAddon,
    targetAddonId,
    targetAddonName,
  } = route.params || {};

  const unreleasedInfo = useMemo(() => getReleaseStatusInfo(meta) || { isUnreleased: false, label: '' }, [meta]);
  const hasTargetChoice = Boolean(targetProvider || targetAddon || targetAddonId);

  const targetSourceCard = useMemo(() => {
    if (targetSource) return targetSource;
    if (targetProvider) {
      return {
        providerValue: targetProvider,
        providerName: targetProviderName || targetProvider,
        postLink: targetPostLink || null,
        altPostLinks: targetAltPostLinks || [],
        postTitle: targetPostTitle || meta?.name || 'Media',
        quality: targetQuality || 'HD',
        languages: targetLanguages || [],
        size: targetSize || null,
        isTorrent: false,
        isProvider: true,
      };
    }
    return null;
  }, [targetSource, targetProvider, targetProviderName, targetPostLink, targetAltPostLinks, targetPostTitle, meta?.name, targetQuality, targetLanguages, targetSize]);
  const { settings, addons, addDownload } = useDownloadApp();
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme);

  useEffect(() => {
    navigation.setOptions({ title: meta?.name || 'Streams' });
  }, [meta?.name]);

  const initialAddonKey = targetSourceCard?.providerValue
    || (targetAddon?.id ? `addon_${targetAddon.id}`
      : targetAddonId ? (String(targetAddonId).startsWith('addon_') ? String(targetAddonId) : `addon_${targetAddonId}`)
      : targetAddon?.name ? `addon_${targetAddon.name}`
      : (targetAddonName || targetAddonId));

  const [streams, setStreams] = useState([]);
  const [sources, setSources] = useState(() => {
    if (Array.isArray(initialSources) && initialSources.length > 0) return initialSources;
    if (targetSourceCard) return [targetSourceCard];
    return [];
  });
  const [providerStatuses, setProviderStatuses] = useState({});
  const [loadingStreams, setLoadingStreams] = useState(true);
  const skeletonPulse = useRef(new Animated.Value(0.35)).current;
  const tabTransitionAnim = useRef(new Animated.Value(1)).current;
  const isFirstTabMountRef = useRef(true);
  const [loadingSourceIds, setLoadingSourceIds] = useState(() => {
    if (targetProvider) return new Set([targetProvider]);
    if (targetAddon || targetAddonId) {
      return new Set([initialAddonKey]);
    }
    return new Set();
  });
  const [failedSourceIds, setFailedSourceIds] = useState(() => new Set());
  const [activeAddonTab, setActiveAddonTab] = useState(targetProviderName || 'All');
  const [selectedStreamDetails, setSelectedStreamDetails] = useState(null);
  const pendingStreamBatchRef = useRef([]);
  const streamFlushTimerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const tapAbortControllersRef = useRef(new Map());

  const abortAllTapLoaders = useCallback(() => {
    tapAbortControllersRef.current.forEach((ctrl) => {
      try { ctrl.abort(); } catch (_) {}
    });
    tapAbortControllersRef.current.clear();
  }, []);

  // Abort on going back
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', () => {
      console.log('[StreamListScreen] beforeRemove triggered, aborting in-flight loaders');
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      abortAllTapLoaders();
      if (streamFlushTimerRef.current) {
        clearTimeout(streamFlushTimerRef.current);
        streamFlushTimerRef.current = null;
      }
      pendingStreamBatchRef.current = [];
    });
    return unsubscribe;
  }, [navigation, abortAllTapLoaders]);

  useEffect(() => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStreams([]);
    setFailedSourceIds(new Set());
    setProviderStatuses({});
    if (Array.isArray(initialSources) && initialSources.length > 0) {
      setSources(initialSources);
    } else if (targetSourceCard) {
      setSources([targetSourceCard]);
    } else {
      setSources([]);
    }
    if (targetProvider) {
      setLoadingSourceIds(new Set([targetProvider]));
    } else if (targetAddon || targetAddonId) {
      setLoadingSourceIds(new Set([initialAddonKey]));
    } else {
      setLoadingSourceIds(new Set());
    }
    void loadStreams(controller.signal);
    return () => {
      controller.abort();
      abortAllTapLoaders();
      if (streamFlushTimerRef.current) {
        clearTimeout(streamFlushTimerRef.current);
        streamFlushTimerRef.current = null;
      }
      pendingStreamBatchRef.current = [];
    };
  }, [id, season, episode, targetProvider, targetPostLink, targetAddonId]);

  const sortStreams = useCallback((arr) => {
    // PERF: the language preference used to be resolved *inside* the comparator,
    // so settingsLanguageToCode() (a linear scan over LANGUAGE_DEFS) ran on every
    // single comparison — O(n log n) lookups per progressive flush. Resolve it
    // once and decorate each item with its match flag.
    const rankMap = (typeof QUALITY_RANK !== 'undefined' && QUALITY_RANK) || { '4K': 0, '2160p': 0, '1080p': 1, '720p': 2, 'SD': 3, '480p': 3, 'Unknown': 4 };
    const prefLang = settingsLanguageToCode(settings?.audioLanguage);
    const matchesLang = prefLang
      ? (s) => Array.isArray(s?.languages)
        && (s.languages.includes(prefLang) || s.languages.includes('MULTI') || s.languages.includes('DUAL'))
      : null;
    const decorated = arr.map((stream, index) => ({
      stream,
      index,
      pref: matchesLang ? matchesLang(stream) : false,
      tier: stream?.tier,
      quality: rankMap[stream?.quality] ?? 4,
      addonId: stream?.addonId || stream?.addonName,
      addonOrder: stream?.addonOrder ?? 0,
      seeders: stream?.seeders ?? -1,
    }));
    decorated.sort((a, b) => {
      if (a.pref !== b.pref) return a.pref ? -1 : 1;
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.addonId === b.addonId) return a.addonOrder - b.addonOrder;
      if (a.quality !== b.quality) return a.quality - b.quality;
      if (b.seeders !== a.seeders) return b.seeders - a.seeders;
      // Stable tie-break so equal streams keep their arrival order across flushes.
      return a.index - b.index;
    });
    return decorated.map((d) => d.stream);
  }, [settings?.audioLanguage]);

  const flushQueuedStreams = useCallback((signal) => {
    if (streamFlushTimerRef.current) {
      clearTimeout(streamFlushTimerRef.current);
      streamFlushTimerRef.current = null;
    }

    if (signal?.aborted) {
      pendingStreamBatchRef.current = [];
      return;
    }

    const queued = pendingStreamBatchRef.current;
    pendingStreamBatchRef.current = [];

    if (queued.length === 0) return;

    setStreams(prev => {
      const existingSet = new Set(prev.map(s => getStreamDedupKey(s)));
      const uniqueNew = queued.filter(s => {
        const key = getStreamDedupKey(s);
        return !existingSet.has(key);
      });
      return uniqueNew.length > 0 ? sortStreams([...prev, ...uniqueNew]) : prev;
    });
  }, [sortStreams]);

  const queueStreams = useCallback((newStreams, signal) => {
    if (signal?.aborted || !Array.isArray(newStreams) || newStreams.length === 0) return;
    const normalized = newStreams.map(s => normalizeStreamForUI(s));
    pendingStreamBatchRef.current.push(...normalized);
    // If no streams are currently visible, flush immediately for instant display!
    if (streams.length === 0) {
      flushQueuedStreams(signal);
      return;
    }
    if (streamFlushTimerRef.current) return;
    streamFlushTimerRef.current = setTimeout(() => flushQueuedStreams(signal), 50);
  }, [flushQueuedStreams, streams.length]);

  const loadStreams = useCallback(async (signal) => {
    setLoadingStreams(true);
    setStreams([]);
    setFailedSourceIds(new Set());

    const hasTargetProv = Boolean(targetProvider);
    const hasTargetAddn = Boolean(targetAddon || targetAddonId);
    const isSingleTargetFlow = hasTargetProv || hasTargetAddn;

    const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
    const effectiveAddons = (Array.isArray(addons) ? [...addons] : []).filter(a => a?.enabled !== false);
    (Array.isArray(inbuilt) ? inbuilt : []).forEach((ib) => {
      if (!effectiveAddons.some(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url))) {
        effectiveAddons.push(ib);
      }
    });

    if (signal?.aborted) return;

    if (!isSingleTargetFlow) {
      // General view: Populate stream-capable addons as initial source cards
      const addonSources = effectiveAddons
        .filter(a => isStreamCapableAddon(a.resources))
        .map(addon => ({
          providerValue: `addon_${addon.id || addon.name}`,
          providerName: addon.name || 'Addon',
          postTitle: addon.description || `Search streams via ${addon.name || 'Addon'}`,
          quality: 'Multi',
          languages: [],
          size: null,
          isTorrent: true,
          isAddon: true,
          addon: addon,
        }));
      setSources(addonSources);
    } else if (Array.isArray(initialSources) && initialSources.length > 0) {
      setSources(initialSources);
    } else if (targetSourceCard) {
      setSources([targetSourceCard]);
    }

    try {
      let effectiveMeta = {
        ...(typeof meta === 'object' ? meta : {}),
        name: meta?.name || meta?.title || 'Media',
        year: meta?.year || meta?.releaseInfo || '',
        imdbId: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        imdb_id: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        tmdbId: meta?.tmdb_id || meta?.tmdbId || (String(id).startsWith('tmdb:') ? String(id).replace('tmdb:', '') : (/^\d+$/.test(String(id)) ? String(id) : '')),
        id,
        type: streamType,
        season,
        episode,
      };

      if (!effectiveMeta?.name || effectiveMeta.name === 'Media' || !effectiveMeta.imdb_id) {
        try {
          const resolved = await fetchMetaDetail(streamType || 'movie', id);
          if (resolved?.name || resolved?.title) {
            effectiveMeta = { ...effectiveMeta, ...resolved };
          }
        } catch (_) {}
      }

      let effectiveStreamId = effectiveMeta?.imdb_id || effectiveMeta?.imdbId || (String(id).startsWith('tt') ? id : '') || id;

      // Parallel/asynchronous IMDb ID resolution for Stremio addons (does not block site scrapers)
      const resolveImdbPromise = (async () => {
        let streamId = effectiveStreamId;
        if (!String(streamId).startsWith('tt')) {
          const rawId = String(id || effectiveMeta?.tmdbId || '');
          const numericId = effectiveMeta?.tmdbId || (rawId.startsWith('tmdb:') ? rawId.replace('tmdb:', '') : (/^\d+$/.test(rawId) ? rawId : ''));
          if (numericId) {
            const imdbId = await resolveImdbFromTmdb(numericId, streamType, signal);
            if (imdbId) {
              streamId = imdbId;
              effectiveStreamId = imdbId;
              effectiveMeta.imdb_id = imdbId;
              effectiveMeta.imdbId = imdbId;
            }
          }
        }
        return streamId;
      })();

      if (hasTargetProv) {
        // Targeted provider flow: prioritize and request streams ONLY for the chosen provider!
        // No full provider fan-out or auto-extraction of 15 other providers.
        setLoadingSourceIds(prev => new Set(prev).add(targetProvider));
        try {
          const fetched = await extensionManager.getStreamForProvider(
            targetProvider,
            targetPostLink || null,
            { ...effectiveMeta, targetProvider, targetPostLink, targetPostTitle },
            streamType,
            season,
            episode,
            signal,
            // PROGRESSIVE: stream rows appear as each server resolves (deduped on flush).
            (partial) => {
              queueStreams(partial, signal);
              setActiveAddonTab(targetProviderName || targetProvider);
            },
            targetAltPostLinks || (targetSource?.altPostLinks) || null
          );
          if (Array.isArray(fetched) && fetched.length > 0) {
            queueStreams(fetched, signal);
            setActiveAddonTab(targetProviderName || targetProvider);
            setFailedSourceIds(prev => {
              if (!prev.has(targetProvider)) return prev;
              const next = new Set(prev);
              next.delete(targetProvider);
              return next;
            });
          } else {
            setFailedSourceIds(prev => new Set(prev).add(targetProvider));
          }
        } catch (err) {
          console.warn('[StreamListScreen] targetProvider stream error:', err?.message);
          setFailedSourceIds(prev => new Set(prev).add(targetProvider));
        } finally {
          setLoadingSourceIds(prev => {
            const next = new Set(prev);
            next.delete(targetProvider);
            return next;
          });
          if (!signal?.aborted) {
            setLoadingStreams(false);
          }
        }
      } else if (hasTargetAddn) {
        // Targeted addon flow: search effectiveAddons (includes inbuilt addons) so inbuilt targets resolve cleanly.
        const foundAddon = targetAddon || effectiveAddons.find(a =>
          (targetAddonId && (a.id === targetAddonId || `addon_${a.id}` === targetAddonId)) ||
          (targetAddonName && a.name === targetAddonName)
        );
        const addonKey = targetSourceCard?.providerValue
          || (foundAddon?.id ? `addon_${foundAddon.id}`
            : targetAddonId ? (String(targetAddonId).startsWith('addon_') ? String(targetAddonId) : `addon_${targetAddonId}`)
            : foundAddon?.name ? `addon_${foundAddon.name}`
            : (targetAddonName || targetAddonId));
        if (foundAddon) {
          setLoadingSourceIds(prev => new Set(prev).add(addonKey));
          try {
            const targetStreamId = await resolveImdbPromise;
            const fetched = await fetchStreamsFromAddon(
              foundAddon,
              streamType,
              targetStreamId,
              season,
              episode,
              signal
            );
            if (Array.isArray(fetched) && fetched.length > 0) {
              queueStreams(fetched, signal);
              setActiveAddonTab(foundAddon.name || 'Addon');
              setFailedSourceIds(prev => {
                if (!prev.has(addonKey)) return prev;
                const next = new Set(prev);
                next.delete(addonKey);
                return next;
              });
            } else {
              setFailedSourceIds(prev => new Set(prev).add(addonKey));
            }
          } catch (err) {
            console.warn('[StreamListScreen] targetAddon stream error:', err?.message);
            setFailedSourceIds(prev => new Set(prev).add(addonKey));
          } finally {
            setLoadingSourceIds(prev => {
              const next = new Set(prev);
              next.delete(addonKey);
              if (initialAddonKey) next.delete(initialAddonKey);
              if (targetAddonName) next.delete(targetAddonName);
              if (targetAddonId) next.delete(targetAddonId);
              return next;
            });
            if (!signal?.aborted) {
              setLoadingStreams(false);
            }
          }
        } else {
          setFailedSourceIds(prev => new Set(prev).add(addonKey));
          setLoadingSourceIds(prev => {
            const next = new Set(prev);
            next.delete(addonKey);
            if (initialAddonKey) next.delete(initialAddonKey);
            if (targetAddonName) next.delete(targetAddonName);
            if (targetAddonId) next.delete(targetAddonId);
            return next;
          });
          if (!signal?.aborted) {
            setLoadingStreams(false);
          }
        }
      } else {
        // General Search view: strictly Phase 1 provider/addon source cards only.
        // Addon cards are already populated in `sources` above; streams are NEVER
        // auto-fetched until the user explicitly selects a provider or addon.
        const addSource = (sourceCard) => {
          if (signal?.aborted) return;
          setSources(prev => {
            if (prev.some(s => s.providerValue === sourceCard.providerValue)) return prev;
            return [...prev, sourceCard];
          });
        };

        const handleProviderStatus = (statusObj) => {
          if (signal?.aborted || !statusObj?.providerValue) return;
          setProviderStatuses(prev => ({
            ...prev,
            [statusObj.providerValue]: {
              ...(prev[statusObj.providerValue] || {}),
              ...statusObj,
            },
          }));
        };

        // PHASE 1 ONLY: Discover matching provider source cards.
        // Do not auto-extract streams across all providers in the background.
        // Streams are extracted on-demand when the user taps their chosen provider.
        await extensionManager.getProviderPosts(
          effectiveMeta,
          streamType,
          signal,
          addSource,
          handleProviderStatus,
          null, // No auto-extraction across all providers
          0     // autoExtractLimit = 0: strictly Phase 1 provider discovery
        ).catch(err => {
          console.warn('[StreamListScreen] Phase1 Provider search error:', err?.message || err);
          return [];
        });
      }
    } catch (e) {
      console.warn('[StreamListScreen] loadStreams error:', e?.message || e);
    } finally {
      if (!signal?.aborted) {
        setLoadingStreams(false);
      }
    }
  }, [addons, queueStreams, meta, streamType, id, season, episode, targetProvider, targetProviderName, targetPostLink, targetPostTitle, targetAltPostLinks, targetSource, initialSources, targetAddon, targetAddonId, targetAddonName, targetSourceCard]);

  // On-demand search all providers when requested from a single-target flow
  const handleSearchAllProviders = useCallback(async () => {
    if (loadingStreams) return;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoadingStreams(true);
    try {
      let effectiveMeta = {
        ...(typeof meta === 'object' ? meta : {}),
        name: meta?.name || meta?.title || 'Media',
        year: meta?.year || meta?.releaseInfo || '',
        imdbId: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        imdb_id: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        tmdbId: meta?.tmdb_id || meta?.tmdbId || (String(id).startsWith('tmdb:') ? String(id).replace('tmdb:', '') : (/^\d+$/.test(String(id)) ? String(id) : '')),
        id,
        type: streamType,
        season,
        episode,
      };

      const addSource = (sourceCard) => {
        if (controller.signal.aborted) return;
        setSources(prev => {
          if (prev.some(s => s.providerValue === sourceCard.providerValue)) return prev;
          return [...prev, sourceCard];
        });
      };

      const handleProviderStatus = (statusObj) => {
        if (controller.signal.aborted || !statusObj?.providerValue) return;
        setProviderStatuses(prev => ({
          ...prev,
          [statusObj.providerValue]: {
            ...(prev[statusObj.providerValue] || {}),
            ...statusObj,
          },
        }));
      };

      await extensionManager.getProviderPosts(
        effectiveMeta,
        streamType,
        abortControllerRef.current?.signal,
        addSource,
        handleProviderStatus,
        null, // No auto-extraction: discover provider source cards only
        0     // autoExtractLimit = 0
      );
    } catch (e) {
      console.warn('[StreamListScreen] handleSearchAllProviders error:', e?.message || e);
    } finally {
      if (!controller.signal.aborted) {
        setLoadingStreams(false);
      }
    }
  }, [loadingStreams, meta, id, streamType, season, episode]);

  // PHASE 2: When user taps a provider or addon source card, abort any ongoing
  // provider discovery immediately and extract streams ONLY for the chosen source.
  const handleSourceTap = useCallback(async (source) => {
    if (!source?.providerValue || loadingSourceIds.has(source.providerValue)) return;

    // Immediately stop in-flight Phase 1 provider discovery so sockets/JS thread
    // are 100% dedicated to loading streams for the selected provider.
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoadingStreams(false);
    abortAllTapLoaders();

    const tapController = new AbortController();
    tapAbortControllersRef.current.set(source.providerValue, tapController);
    const tapSignal = tapController.signal;

    const markFailed = () => {
      if (!tapSignal.aborted) setFailedSourceIds(prev => new Set(prev).add(source.providerValue));
    };
    const markOk = () => {
      if (!tapSignal.aborted) {
        setFailedSourceIds(prev => {
          if (!prev.has(source.providerValue)) return prev;
          const next = new Set(prev);
          next.delete(source.providerValue);
          return next;
        });
      }
    };
    setLoadingSourceIds(new Set([source.providerValue]));
    try {
      let effectiveStreamId = meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : '') || id;
      // SPEED FIX: the TMDB -> IMDb lookup is only needed by Stremio addons.
      // It used to block EVERY provider tap for a full network round-trip
      // before the provider even started fetching.
      if (source.isAddon && !String(effectiveStreamId).startsWith('tt')) {
        const rawId = String(id || meta?.tmdbId || '');
        const numericId = meta?.tmdbId || (rawId.startsWith('tmdb:') ? rawId.replace('tmdb:', '') : (/^\d+$/.test(rawId) ? rawId : ''));
        if (numericId) {
          const imdbId = await resolveImdbFromTmdb(numericId, streamType, tapSignal);
          if (imdbId) effectiveStreamId = imdbId;
        }
      }

      if (tapSignal.aborted) return;

      if (source.isAddon) {
        const fetchedStreams = await fetchStreamsFromAddon(
          source.addon,
          streamType,
          effectiveStreamId,
          season,
          episode,
          tapSignal
        );

        if (tapSignal.aborted) return;
        if (!fetchedStreams || fetchedStreams.length === 0) {
          // Inline card state instead of a blocking alert — the user stays in
          // context and can tap other sources or retry.
          markFailed();
          return;
        }

        markOk();
        queueStreams(fetchedStreams, tapSignal);
        if (source.providerName) {
          setActiveAddonTab(source.providerName);
        }
        return;
      }

      // Start from raw meta as the base layer, then override with explicitly
      // resolved/normalized fields — so we always pass the correct IDs even
      // when raw meta uses snake_case (imdb_id) vs camelCase (imdbId).
      let effectiveMeta = {
        ...(typeof meta === 'object' ? meta : {}),
        name: meta?.name || meta?.title || 'Media',
        year: meta?.year || meta?.releaseInfo || '',
        imdbId: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        imdb_id: meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : ''),
        tmdbId: meta?.tmdb_id || meta?.tmdbId || (String(id).startsWith('tmdb:') ? String(id).replace('tmdb:', '') : (/^\d+$/.test(String(id)) ? String(id) : '')),
        id,
        type: streamType,
        season,
        episode,
        targetProvider: source.providerValue,
        targetPostLink: source.postLink,
        targetPostTitle: source.postTitle,
      };

      // PROGRESSIVE: show each server's streams as soon as it resolves.
      let shownPartial = false;
      const onPartialStreams = (partial) => {
        if (tapSignal.aborted || !Array.isArray(partial) || partial.length === 0) return;
        if (!shownPartial) {
          shownPartial = true;
          markOk();
          if (source.providerName) setActiveAddonTab(source.providerName);
        }
        queueStreams(partial, tapSignal);
      };

      const fetchedStreams = await extensionManager.getStreamForProvider(
        source.providerValue,
        source.postLink,
        effectiveMeta,
        streamType,
        season,
        episode,
        tapSignal,
        onPartialStreams,
        // Phase-1 matched alternate posts — retried automatically when the
        // primary post's page is dead or stream-less.
        source.altPostLinks
      );

      if (tapSignal.aborted) return;
      if (!fetchedStreams || fetchedStreams.length === 0) {
        markFailed();
        return;
      }

      markOk();
      // Add to streams state so they appear in the UI
      queueStreams(fetchedStreams, tapSignal);

      // Switch active tab to this provider so the user immediately sees the extracted streams
      if (source.providerName) {
        setActiveAddonTab(source.providerName);
      }
    } catch (e) {
      if (!tapSignal.aborted) {
        console.warn('[StreamListScreen] handleSourceTap error:', e?.message || e);
        markFailed();
      }
    } finally {
      if (tapAbortControllersRef.current.get(source.providerValue) === tapController) {
        tapAbortControllersRef.current.delete(source.providerValue);
      }
      setLoadingSourceIds(prev => {
        if (!prev.has(source.providerValue)) return prev;
        const next = new Set(prev);
        next.delete(source.providerValue);
        return next;
      });
    }
  }, [loadingSourceIds, meta, id, streamType, season, episode, queueStreams, abortAllTapLoaders]);

  const handlePlay = useCallback(async (stream) => {
    // Abort loading immediately to free up network and JS thread for VLC/gateway warm-up
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    try {
      if (stream.isTorrent) {
        if (!stream.infoHash) {
          Alert.alert('Stream Not Playable', 'This torrent stream has no info hash.');
          return;
        }
        const storedTarget = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        const parsedTarget = parseGatewayTarget(storedTarget || EMBEDDED_GATEWAY_TARGET);
        const target = parsedTarget || parseGatewayTarget(EMBEDDED_GATEWAY_TARGET);
        const streamUrl = buildGatewayTorrentUrl(target, stream.infoHash, stream.fileIdx, stream.trackers || []);
        if (!streamUrl) {
          Alert.alert('Error', 'Could not build a playable URL for this torrent.');
          return;
        }
        // Pre-warm: kick off DHT + peer discovery before VLC connects.
        fetch(streamUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => { });
        // Start health polling in the background (non-blocking) so GatewayReady
        // is updated for future plays. Player handles initial buffering + auto-retry.
        if (!isGatewayReady()) {
          startGatewayHealthPolling(target.host, target.port);
        } else {
          // Asynchronously check and restart the gateway if it went down
          verifyAndRestartPolling().catch(() => {});
        }
        // Navigate immediately — no waiting, no overlay.
        navigation.navigate('Player', {
          url: streamUrl,
          title: stream.title || stream.name || meta?.name || 'Torrent Stream',
          mediaTitle: meta?.name || 'Torrent Stream',
          poster: meta?.poster || '',
          background: meta?.background || '',
          startTime: stream.position || route.params?.resumePosition || 0,
          id: meta?.id || id,
          season: season,
          episode: episode,
          mediaType: streamType || meta?.type,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
          quality: stream.quality || undefined,
          stream: stream,
          selectedStream: stream,
          availableStreams: sortStreams(streams),
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || targetProvider || null,
          targetProviderName: stream.addonName || targetProviderName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: targetPostLink || null,
          targetPostTitle: targetPostTitle || null,
        });
      } else if (stream.url) {
        const playableUrl = await resolvePlayableUrl(stream.url);
        if (!playableUrl) {
          Alert.alert('Error', 'Could not resolve a playable URL for this stream.');
          return;
        }
        navigation.navigate('Player', {
          url: playableUrl,
          title: stream.title || stream.name || 'Streaming Video',
          mediaTitle: meta?.name || 'Streaming Video',
          poster: meta?.poster || '',
          background: meta?.background || '',
          startTime: stream.position || route.params?.resumePosition || 0,
          id: meta?.id || id,
          season: season,
          episode: episode,
          mediaType: streamType || meta?.type,
          meta: meta,
          episodeList: Array.isArray(meta?.videos) ? meta.videos : undefined,
          quality: stream.quality || undefined,
          stream: stream,
          selectedStream: stream,
          headers: stream.headers || stream.behaviorHints?.proxyHeaders?.request || null,
          availableStreams: sortStreams(streams),
          targetProvider: stream.addonId?.replace('provider.', '') || stream.providerValue || targetProvider || null,
          targetProviderName: stream.addonName || targetProviderName || null,
          targetAddonId: stream.addonId || null,
          targetAddonName: stream.addonName || null,
          targetPostLink: targetPostLink || null,
          targetPostTitle: targetPostTitle || null,
        });
      } else {
        Alert.alert('Stream Not Playable', 'The addon cannot provide a playable link for this stream.');
      }
    } catch (error) {
      console.error('handlePlay error:', error);
      Alert.alert('Playback Error', error?.message || 'An unexpected error occurred while trying to play this stream.');
    }
  }, [navigation, meta, id, season, episode, streamType, targetProvider, streams, sortStreams]);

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
        backdropColor={theme.colors.overlay || 'rgba(0,0,0,0.65)'}
        onRequestClose={() => setSelectedStreamDetails(null)}
      >
          <View style={[
            styles.modalContent,
            theme.shadows?.elevated,
            {
              backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surfaceElevated,
              borderTopColor: theme.colors.glassHighlight || theme.colors.glassBorder,
              borderLeftColor: theme.colors.glassBorder,
              borderRightColor: theme.colors.glassBorder,
              borderWidth: 1,
              borderBottomWidth: 0,
            }
          ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.text }]}>Stream Details</Text>
              <TouchableOpacity onPress={() => setSelectedStreamDetails(null)}>
                <Ionicons name="close" size={24} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody}>
              <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Addon</Text>
              <Text style={[styles.modalValue, { color: theme.colors.text }]}>{stream.addonName || 'Unknown'}</Text>

              <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Title</Text>
              <Text style={[styles.modalValue, { color: theme.colors.text }]} selectable={true}>{stream.title || stream.name || 'Untitled'}</Text>

              {stream.quality && stream.quality !== 'Unknown' && (
                <>
                  <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Quality</Text>
                  <Text style={[styles.modalValue, { color: theme.colors.text }]}>{stream.quality}</Text>
                </>
              )}

              {stream.size && (
                <>
                  <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Size</Text>
                  <Text style={[styles.modalValue, { color: theme.colors.text }]}>{stream.size}</Text>
                </>
              )}

              {Array.isArray(stream.languages) && stream.languages.length > 0 && (
                <>
                  <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Languages</Text>
                  <Text style={[styles.modalValue, { color: theme.colors.text }]}>{languageLabels(stream.languages).join(', ')}</Text>
                </>
              )}

              {stream.infoHash && (
                <>
                  <Text style={[styles.modalLabel, { color: theme.colors.textSecondary }]}>Info Hash</Text>
                  <Text style={[styles.modalValue, { color: theme.colors.text }]} selectable={true}>{stream.infoHash}</Text>
                </>
              )}

            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, { backgroundColor: theme.colors.inputBackground }]}
                onPress={async () => {
                  let link = stream.url || (stream.infoHash ? `magnet:?xt=urn:btih:${stream.infoHash}` : null);
                  if (link) {
                    await Clipboard.setStringAsync(link);
                    Alert.alert("Copied", "Stream URL/Magnet copied to clipboard.");
                  } else {
                    Alert.alert("Error", "No URL or magnet link available.");
                  }
                }}>
                <Ionicons name="copy-outline" size={18} color={theme.colors.text} />
                <Text style={[styles.modalButtonText, { color: theme.colors.text }]}>Copy Link</Text>
              </TouchableOpacity>

              {/* Provide Download button for HTTP URLs and Torrents */}
              {(stream.url || stream.isTorrent) && (
                <TouchableOpacity
                  style={[styles.modalButton, { backgroundColor: theme.colors.primary }]}
                  onPress={async () => {
                    let downloadUrl = stream.url;
                    if (stream.isTorrent) {
                      try {
                        const storedTarget = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
                        const parsedTarget = parseGatewayTarget(storedTarget || EMBEDDED_GATEWAY_TARGET);
                        const target = parsedTarget || parseGatewayTarget(EMBEDDED_GATEWAY_TARGET);
                        downloadUrl = buildGatewayTorrentUrl(target, stream.infoHash, stream.fileIdx, stream.trackers || []);
                      } catch (_) {
                        Alert.alert('Error', 'Could not parse gateway target for download.');
                        return;
                      }
                    } else {
                      try {
                        downloadUrl = await resolvePlayableUrl(stream.url);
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
                      const filenameHint = stream.title || stream.name || meta.name || 'Stream';
                      const sourceTag = stream.isTorrent ? 'magnet' : 'stremio-discover';
                      const success = await addDownload(downloadUrl, { source: sourceTag, filenameHint, headers: stream.headers || null });
                      if (success) {
                        setSelectedStreamDetails(null);
                        Alert.alert('Download Added', `"${filenameHint}" added to queue.`);
                        navigation.getParent()?.navigate('Download');
                      }
                    } catch (err) {
                      Alert.alert('Download Error', err?.message || 'Failed to add download.');
                    }
                  }}>
                  <Ionicons name="download-outline" size={18} color="#fff" />
                  <Text style={[styles.modalButtonText, { color: '#fff' }]}>Download</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
      </AnimatedSheetModal>
    );
  };

  // PERF: these derived arrays were rebuilt on every render. During progressive
  // stream delivery that is every ~50ms flush, and each rebuild allocates new
  // arrays/objects that FlashList must diff from scratch.
  const uniqueAddons = useMemo(() => ['All', ...new Set([
    ...sources.map((s) => s.providerName || s.providerValue || 'Provider'),
    ...streams.map((s) => s.addonName || s.addonId || 'Unknown')
  ])], [sources, streams]);

  const filteredSources = useMemo(() => (
    activeAddonTab === 'All'
      ? sources
      : sources.filter(s => (s.providerName || s.providerValue) === activeAddonTab)
  ), [activeAddonTab, sources]);

  const displayStreams = useMemo(() => (
    activeAddonTab === 'All'
      ? streams
      : streams.filter((s) => (s.addonName || s.addonId || 'Unknown') === activeAddonTab)
  ), [activeAddonTab, streams]);

  const showSkeletonPulse = loadingStreams && (displayStreams.length + filteredSources.length) === 0;
  useEffect(() => {
    if (!showSkeletonPulse) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonPulse, { toValue: 0.72, duration: 700, useNativeDriver: true }),
        Animated.timing(skeletonPulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [showSkeletonPulse, skeletonPulse]);

  useEffect(() => {
    if (isFirstTabMountRef.current) {
      isFirstTabMountRef.current = false;
      return;
    }
    tabTransitionAnim.setValue(0);
    Animated.timing(tabTransitionAnim, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeAddonTab, tabTransitionAnim]);

  const renderItem = useCallback(({ item, index }) => (
    <StreamCardItem
      stream={item}
      index={index}
      theme={theme}
      selectedTab={activeAddonTab}
      onPlay={handlePlay}
      onLongPress={handleLongPress}
    />
  ), [theme, activeAddonTab, handlePlay, handleLongPress]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <AmbientGlow colors={theme.colors.backgroundGlowGradient} color={theme.colors.primary} height={240} />

      {/* Header Info */}
      <View style={[styles.headerInfo, { borderBottomColor: theme.colors.cardBorder || theme.colors.border, backgroundColor: theme.colors.surfaceTinted || theme.colors.surfaceGlass || theme.colors.surface, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: theme.colors.text }]} numberOfLines={1}>{meta.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <Text style={[styles.headerSubtitle, { color: theme.colors.textSecondary }]}>
              {streamType === 'series' ? `Season ${season} • Episode ${episode}` : (meta.year ? `${meta.year} • Movie` : 'Movie')}
            </Text>
            {(streams.length > 0 || sources.length > 0) && (
              <View style={{ backgroundColor: theme.colors.badgeBg || theme.colors.primaryLight, borderColor: theme.colors.badgeBorder || theme.colors.glassBorderGlow, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '600' }}>
                  {streams.length > 0
                    ? `${streams.length} stream${streams.length === 1 ? '' : 's'} • ${sources.length} source${sources.length === 1 ? '' : 's'}`
                    : `${sources.length} source${sources.length === 1 ? '' : 's'}`}
                </Text>
              </View>
            )}
          </View>
        </View>
        {loadingStreams && (
          <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginLeft: 10 }} />
        )}
      </View>

      <View style={styles.streamsSection}>
        {uniqueAddons.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.addonTabs} contentContainerStyle={{ paddingHorizontal: 16 }}>
            {uniqueAddons.map((addonName) => (
              <TouchableOpacity key={addonName}
                style={[styles.addonTab, { borderColor: activeAddonTab === addonName ? theme.colors.primary : theme.colors.border, backgroundColor: activeAddonTab === addonName ? theme.colors.primaryLight : theme.colors.surface }]}
                onPress={() => {
                  if (activeAddonTab === addonName) return;
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  setActiveAddonTab(addonName);
                }}>
                <Text style={[styles.addonTabText, { color: activeAddonTab === addonName ? theme.colors.primary : theme.colors.textSecondary }]}>{addonName}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <Animated.View
          style={[
            styles.streamsList,
            {
              opacity: tabTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }),
              transform: [{ translateY: tabTransitionAnim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
            },
          ]}
        >
          <FlashList
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
            data={displayStreams}
          renderItem={renderItem}
          keyExtractor={(item, index) => `${item.addonId || item.addonName || 'stream'}-${item.url || item.infoHash || ''}-${index}`}
          estimatedItemSize={95}
          ListHeaderComponent={
            <View style={{ marginBottom: 16 }}>
              {unreleasedInfo?.isUnreleased && (
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: theme.colors.goldBg || 'rgba(245, 158, 11, 0.12)',
                  borderColor: theme.colors.goldBorder || 'rgba(245, 158, 11, 0.35)',
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 14,
                  gap: 10,
                }}>
                  <Ionicons name="information-circle" size={20} color={theme.colors.gold || '#F59E0B'} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.gold || '#F59E0B', marginBottom: 2 }}>
                      {unreleasedInfo.label || 'Upcoming Release'}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: theme.colors.textSecondary, lineHeight: 16 }}>
                      This title has not been officially released yet. Any available streams may be trailers, teasers, or placeholders.
                    </Text>
                  </View>
                </View>
              )}
              {filteredSources.length > 0 && (
                <View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary, letterSpacing: 0.3 }}>
                      Available Sources ({filteredSources.length})
                    </Text>
                    {hasTargetChoice ? (
                      <TouchableOpacity onPress={handleSearchAllProviders} disabled={loadingStreams} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Ionicons name="search-outline" size={12} color={theme.colors.primary} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: theme.colors.primary }}>
                          Search All Sources
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.primary }}>
                        Tap to load streams
                      </Text>
                    )}
                  </View>
                  {Object.keys(providerStatuses).length > 0 && (
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: theme.colors.textSecondary, marginBottom: 6 }}>
                      {Object.values(providerStatuses).filter(s => s?.status === 'available').length} found
                      {Object.values(providerStatuses).some(s => s?.status === 'searching') ? ` • ${Object.values(providerStatuses).filter(s => s?.status === 'searching').length} checking` : ''}
                      {Object.values(providerStatuses).some(s => s?.status === 'unavailable') ? ` • ${Object.values(providerStatuses).filter(s => s?.status === 'unavailable').length} no match` : ''}
                      {Object.values(providerStatuses).some(s => s?.status === 'error') ? ` • ${Object.values(providerStatuses).filter(s => s?.status === 'error').length} failed` : ''}
                    </Text>
                  )}
                  {filteredSources.map((source, idx) => (
                    <SourceCardItem
                      key={`series-source-${source.providerValue}-${idx}`}
                      source={source}
                      index={idx}
                      theme={theme}
                      onTap={handleSourceTap}
                      isLoading={loadingSourceIds.has(source.providerValue)}
                      hasError={failedSourceIds.has(source.providerValue)}
                    />
                  ))}

                  {displayStreams.length === 0 && !loadingStreams && (
                    <View style={{ alignItems: 'center', paddingVertical: 14, marginVertical: 4 }}>
                      <Ionicons name="flash-outline" size={22} color={theme.colors.primary} style={{ opacity: 0.7, marginBottom: 4 }} />
                      <Text style={{ color: theme.colors.textSecondary, fontSize: 12.5, fontWeight: '600', textAlign: 'center' }}>
                        Tap any provider or addon above to load streams
                      </Text>
                    </View>
                  )}

                  {displayStreams.length > 0 && (
                    <View style={{ marginTop: 14, marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary, letterSpacing: 0.3 }}>
                        Playable Streams ({displayStreams.length})
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          }
          ListFooterComponent={
            loadingStreams ? (
              <View style={[styles.loadingWrapper, { marginVertical: (displayStreams.length + filteredSources.length) > 0 ? 15 : 20 }]}>
                {(displayStreams.length + filteredSources.length) === 0 && (
                  <View style={{ width: '100%', marginBottom: 15 }}>
                    {[1, 2, 3].map(k => (
                      <Animated.View key={k} style={{ height: 68, borderRadius: 14, backgroundColor: theme.colors.cardBackground, marginBottom: 10, padding: 12, opacity: skeletonPulse, borderColor: theme.colors.border, borderWidth: 1 }}>
                        <View style={{ width: '60%', height: 14, borderRadius: 4, backgroundColor: theme.colors.skeletonBase, marginBottom: 8 }} />
                        <View style={{ width: '40%', height: 10, borderRadius: 3, backgroundColor: theme.colors.skeletonBase }} />
                      </Animated.View>
                    ))}
                  </View>
                )}
                <ActivityIndicator size="small" color={theme.colors.primary} />
                <Text style={[styles.loadingStatusText, { color: theme.colors.textSecondary, marginTop: 10, fontSize: 13, textAlign: 'center', fontWeight: '600' }]}>
                  {hasTargetChoice
                    ? `Loading streams from ${targetProviderName || targetAddonName || 'selected source'}...`
                    : (filteredSources.length > 0
                        ? `Searching providers... Found ${filteredSources.length} provider(s)`
                        : 'Searching addons & providers...')}
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loadingStreams && displayStreams.length === 0 && filteredSources.length === 0 ? (
              <View style={styles.noStreamsWrap}>
                <Ionicons name="cloud-offline-outline" size={48} color={theme.colors.textSecondary} style={{ opacity: 0.5 }} />
                <Text style={[styles.noStreams, { color: theme.colors.textSecondary }]}>
                  No sources found.
                </Text>
                <Text style={[styles.noStreams, { color: theme.colors.textSecondary, fontSize: 13, marginTop: 8 }]}>
                  Addons may return{' '}
                  <Text style={{ color: '#8EAEC6', fontWeight: '700' }}>Torrent</Text> streams (handled by the built-in gateway){' '}
                  or{' '}
                  <Text style={{ color: '#D4A865', fontWeight: '700' }}>Gateway</Text> streams (local server, LAN only).{"\n\n"}
                  Install additional addons from the{' '}
                  <Text style={{ color: theme.colors.primary, fontWeight: '700' }}>Addons</Text> tab.
                </Text>
              </View>
            ) : null
          }
          keyboardShouldPersistTaps="handled"
          />
        </Animated.View>
      </View>
      {renderDetailsModal()}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerInfo: { paddingHorizontal: 20, paddingVertical: 20, borderBottomWidth: 1 },
  headerTitle: { fontFamily: 'Inter-Bold', fontSize: 22, fontWeight: '700', marginBottom: 4 },
  headerSubtitle: { fontSize: 15, fontWeight: '600' },
  streamsSection: { flex: 1, paddingTop: 16 },
  addonTabs: { flexDirection: 'row', marginBottom: 16, maxHeight: 36, minHeight: 36 },
  addonTab: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1, marginRight: 8, justifyContent: 'center' },
  addonTabText: { fontWeight: '600', fontSize: 13 },
  streamsList: { flex: 1 },
  streamCard: { padding: 16, borderRadius: 18, borderCurve: 'continuous', marginBottom: 12, borderWidth: 1, elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 8 },
  streamHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 },
  playIconContainer: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  streamName: { fontSize: 16, fontWeight: '700', flex: 1, letterSpacing: -0.2 },
  qualityBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1 },
  qualityText: { fontSize: 11, fontWeight: '600' },
  torrentPill: { backgroundColor: 'rgba(142,174,198,0.15)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderCurve: 'continuous' },
  torrentPillText: { color: '#8EAEC6', fontSize: 10, fontWeight: '600' },
  streamPill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderCurve: 'continuous' },
  streamPillText: { fontSize: 10, fontWeight: '600' },
  streamTitle: { fontSize: 14, marginBottom: 10, lineHeight: 20 },
  streamFooter: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  metaPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderCurve: 'continuous', paddingHorizontal: 9, paddingVertical: 3.5, marginRight: 8, gap: 4 },
  metaPillText: { fontSize: 11, fontWeight: '600' },
  noStreamsWrap: { alignItems: 'center', marginTop: 40, paddingHorizontal: 32 },
  noStreams: { fontSize: 15, fontStyle: 'italic', marginTop: 16, lineHeight: 22, textAlign: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderCurve: 'continuous', padding: 20, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalBody: { marginBottom: 20 },
  modalLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4, marginTop: 12 },
  modalValue: { fontSize: 15, fontWeight: '500', lineHeight: 22 },
  modalActions: { flexDirection: 'row', gap: 12, paddingBottom: 10 },
  modalButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 999, borderCurve: 'continuous', gap: 6 },
  modalButtonText: { fontSize: 16, fontWeight: '700' },
  loadingWrapper: { alignItems: 'center', justifyContent: 'center', padding: 20 },
  loadingStatusText: { fontSize: 13, textAlign: 'center' },
});

export default StreamListScreen;
