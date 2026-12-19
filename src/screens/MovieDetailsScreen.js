import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Alert,
  Animated,
  DeviceEventEmitter,
  Easing,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
  Linking,
} from 'react-native';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchMetaDetail } from '../utils/cinemeta';
import InlineStreamList from '../components/InlineStreamList';
import AnimatedCard from '../components/AnimatedCard';
import TopActorsSection from '../components/TopActorsSection';
import { getInbuiltAddons, isStreamCapableAddon } from '../utils/addons';
import { extensionManager } from '../utils/ExtensionManager';
import { useDownloadApp } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { darkTheme, lightTheme } from '../styles/theme';
import { getTrailerId, extractYoutubeId } from '../utils/trailer';
import { buildHeroImageCandidates, useImageRetry } from '../utils/useImageRetry';
import { WebView } from 'react-native-webview';
import { detectLanguagesFromFields } from '../utils/languages';
import { getReleaseStatusInfo } from '../utils/releaseStatus';
import { WATCHED_CHANGED_EVENT } from '../utils/continueWatching';

const HERO_HEIGHT = 380;
const EPISODE_PAGE_SIZE = 12;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const formatRuntime = (runtime) => {
  if (!runtime) return '';
  const str = String(runtime).trim();
  if (/\bmin(s)?\b/i.test(str)) return str;
  if (/\d+m$/i.test(str)) return str.replace(/m$/i, ' min');
  if (/^\d+$/.test(str)) return `${str} min`;
  return str;
};

const formatEpisodeDate = (dateVal) => {
  if (!dateVal) return '';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch (_) {
    return String(dateVal);
  }
};

export const shouldShowPlotToggle = (descriptionText, measuredLines, isExpanded) => {
  const text = typeof descriptionText === 'string' ? descriptionText.trim() : '';
  if (!text) return false;
  if (isExpanded) return true;
  if (typeof measuredLines === 'number' && measuredLines > 0) {
    return measuredLines > 3;
  }
  return text.length > 110 || text.split(/\r?\n/).length > 3;
};

const EpisodeImage = React.memo(({ uri, fallbackUri, style, theme }) => {
  const [imgError, setImgError] = useState(false);
  const [hardFailed, setHardFailed] = useState(false);
  const secureUri = uri && /^http:\/\//i.test(uri) ? uri.replace(/^http:\/\//i, 'https://') : uri;
  const secureFallback = fallbackUri && /^http:\/\//i.test(fallbackUri) ? fallbackUri.replace(/^http:\/\//i, 'https://') : fallbackUri;

  const finalUri = imgError ? secureFallback : (secureUri || secureFallback);
  const { retryCount, scheduleRetry } = useImageRetry(finalUri, 2);

  useEffect(() => {
    setHardFailed(false);
  }, [finalUri]);

  if (!finalUri || hardFailed) {
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]}>
        <Ionicons name="image-outline" size={22} color={theme.colors.textSecondary} />
      </View>
    );
  }

  return (
    <Image
      key={`${finalUri}:${retryCount}`}
      source={{ uri: finalUri }}
      recyclingKey={finalUri}
      style={style}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={200}
      onError={() => {
        if (!imgError && secureFallback && finalUri !== secureFallback) {
          setImgError(true);
        } else {
          setHardFailed(true);
          scheduleRetry(() => setHardFailed(false));
        }
      }}
    />
  );
});

const openYouTubeLink = async (url, fallbackVideoId) => {
  try {
    const videoId = extractYoutubeId(url) || fallbackVideoId;
    if (!videoId) return;

    const deepLink = `vnd.youtube:${videoId}`;
    const webLink = `https://www.youtube.com/watch?v=${videoId}`;

    const supported = await Linking.canOpenURL(deepLink);
    if (supported) {
      await Linking.openURL(deepLink);
    } else {
      await Linking.openURL(webLink);
    }
  } catch (error) {
    console.warn('Failed to open YouTube Link via deep link, falling back to original URL:', error);
    try {
      await Linking.openURL(url);
    } catch (_) { }
  }
};

const MovieDetailsScreen = ({ route, navigation }) => {
  const { item, type } = route.params || {};
  const [meta, setMeta] = useState(item || {});
  const [isTransitionFinished, setIsTransitionFinished] = useState(true);
  const [streams] = useState([]);   // auto-resolved provider streams shown inline
  const [sources, setSources] = useState([]);       // Phase 1 source cards (provider post matches)
  const [providerStatuses, setProviderStatuses] = useState({}); // Live status per provider
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [playTrailerOnBanner, setPlayTrailerOnBanner] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [, setSelectedEpisode] = useState(null);
  // A season can carry 50+ episodes; mounting every card (AnimatedCard + thumbnail)
  // at once stalls the first frame after meta loads, so render in chunks.
  const [visibleEpisodeCount, setVisibleEpisodeCount] = useState(EPISODE_PAGE_SIZE);
  const [watchedEpisodes, setWatchedEpisodes] = useState({});
  const [isPlotExpanded, setIsPlotExpanded] = useState(false);
  const [plotContainerWidth, setPlotContainerWidth] = useState(0);
  const [plotMeasurement, setPlotMeasurement] = useState({ text: '', width: 0, lines: null });
  const scrollViewRef = useRef(null);
  const scrollYRef = useRef(0);
  const contentTopYRef = useRef(HERO_HEIGHT);
  const plotLayoutYRef = useRef(0);
  const contentRevealAnim = useRef(new Animated.Value(0)).current;
  const seasonFadeAnim = useRef(new Animated.Value(1)).current;
  const isFirstSeasonMountRef = useRef(true);
  const trailerFadeAnim = useRef(new Animated.Value(0)).current;
  const likeBounceAnim = useRef(new Animated.Value(1)).current;
  const watchedBounceAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    contentRevealAnim.setValue(0);
    Animated.timing(contentRevealAnim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [item?.id, contentRevealAnim]);

  useEffect(() => {
    if (isFirstSeasonMountRef.current) {
      isFirstSeasonMountRef.current = false;
      return;
    }
    seasonFadeAnim.setValue(0);
    Animated.timing(seasonFadeAnim, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [selectedSeason, seasonFadeAnim]);

  useEffect(() => {
    if (!playTrailerOnBanner) {
      trailerFadeAnim.setValue(0);
      return;
    }
    trailerFadeAnim.setValue(0);
    Animated.timing(trailerFadeAnim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [playTrailerOnBanner, trailerFadeAnim]);

  const triggerIconBounce = useCallback((animVal) => {
    animVal.setValue(1);
    Animated.sequence([
      Animated.spring(animVal, { toValue: 1.24, tension: 320, friction: 8, useNativeDriver: true }),
      Animated.spring(animVal, { toValue: 1, tension: 200, friction: 10, useNativeDriver: true }),
    ]).start();
  }, []);
  const descriptionText = useMemo(() => {
    const raw =
      typeof meta?.description === 'string' && meta.description.trim()
        ? meta.description
        : (typeof meta?.overview === 'string' ? meta.overview : '');
    return raw.trim();
  }, [meta?.description, meta?.overview]);

  useEffect(() => {
    setIsPlotExpanded(false);
  }, [item?.id, descriptionText]);

  // Derive measured lines strictly for the active text & container width so async
  // onTextLayout results can never be wiped out by a post-commit effect reset.
  const plotMeasuredLines = useMemo(() => {
    if (!descriptionText || plotMeasurement.text !== descriptionText) return null;
    if (
      plotContainerWidth > 0 &&
      plotMeasurement.width > 0 &&
      plotMeasurement.width !== plotContainerWidth
    ) {
      return null;
    }
    return plotMeasurement.lines;
  }, [descriptionText, plotContainerWidth, plotMeasurement]);

  const showPlotToggle = useMemo(
    () => shouldShowPlotToggle(descriptionText, plotMeasuredLines, isPlotExpanded),
    [descriptionText, plotMeasuredLines, isPlotExpanded]
  );

  const handleTogglePlot = useCallback(() => {
    const collapsing = isPlotExpanded;
    setIsPlotExpanded(!collapsing);
    if (collapsing) {
      const plotTop = contentTopYRef.current + plotLayoutYRef.current;
      if (plotLayoutYRef.current > 0 && scrollYRef.current > plotTop - 24) {
        requestAnimationFrame(() => {
          scrollViewRef.current?.scrollTo?.({
            y: Math.max(0, plotTop - 24),
            animated: true,
          });
        });
      }
    }
  }, [isPlotExpanded]);

  useFocusEffect(
    useCallback(() => {
      const loadWatched = async () => {
        const targetId = item?.id || meta?.id;
        if (!targetId) return;
        try {
          const watchedStr = await AsyncStorage.getItem(`@adm_watched_${targetId}`);
          if (watchedStr) {
            const parsed = JSON.parse(watchedStr);
            setWatchedEpisodes(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
          } else {
            setWatchedEpisodes({});
          }
        } catch (e) {
          console.error('Failed to load watched state on focus:', e);
        }
      };
      void loadWatched();
    }, [item?.id, meta?.id])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(WATCHED_CHANGED_EVENT, (payload) => {
      const targetId = item?.id || meta?.id;
      if (!targetId || !payload?.baseId) return;
      const baseClean = String(targetId).split(':')[0];
      if (payload.baseId === baseClean || payload.baseId === targetId) {
        setWatchedEpisodes((prev) => {
          const next = { ...prev };
          if (payload.watched) {
            next[payload.videoId || 'movie'] = true;
          } else {
            delete next[payload.videoId || 'movie'];
          }
          return next;
        });
      }
    });
    return () => sub.remove();
  }, [item?.id, meta?.id]);

  const releaseStatus = useMemo(() => getReleaseStatusInfo(meta || item) || { isUnreleased: false, label: '' }, [meta, item]);

  const [heroImgError, setHeroImgError] = useState(false);
  const heroCandidates = useMemo(() => buildHeroImageCandidates(meta, item), [meta, item]);
  const [heroCandidateIdx, setHeroCandidateIdx] = useState(0);
  const activeHeroUri = heroCandidates[heroCandidateIdx] || null;
  const { retryCount: heroRetryCount, scheduleRetry: scheduleHeroRetry } = useImageRetry(activeHeroUri, 2);

  const availableSeasons = useMemo(() => {
    if (!Array.isArray(meta?.videos)) return [];
    return [...new Set(meta.videos.filter(v => v && typeof v === 'object' && v.season != null).map((v) => Number(v.season)))]
      .filter((s) => !isNaN(s) && s >= 0)
      .sort((a, b) => a - b);
  }, [meta?.videos]);

  useEffect(() => {
    if (availableSeasons.length > 0 && !availableSeasons.includes(selectedSeason)) {
      setSelectedSeason(availableSeasons[0]);
    }
  }, [availableSeasons, selectedSeason]);

  const currentSeasonEpisodes = useMemo(() => {
    if (!Array.isArray(meta?.videos)) return [];
    return meta.videos
      .filter((v) => v && typeof v === 'object' && Number(v.season) === Number(selectedSeason))
      .sort((a, b) => (Number(a?.episode) || 0) - (Number(b?.episode) || 0));
  }, [meta?.videos, selectedSeason]);

  const visibleEpisodes = useMemo(
    () => currentSeasonEpisodes.slice(0, visibleEpisodeCount),
    [currentSeasonEpisodes, visibleEpisodeCount]
  );

  useEffect(() => {
    setVisibleEpisodeCount(EPISODE_PAGE_SIZE);
  }, [selectedSeason]);
  const [logoImgError, setLogoImgError] = useState(false);
  const abortControllerRef = useRef(null);
  const isMovieWatched = watchedEpisodes['movie'] === true;

  // Abort on going back
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', () => {
      console.log('[MovieDetailsScreen] beforeRemove triggered, aborting in-flight loaders');
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    });
    return unsubscribe;
  }, [navigation]);

  const { settings, addDownload, addons, likedItems, toggleLikeItem } = useDownloadApp();
  const { theme: contextTheme, isDark } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme);
  const mediaType = meta?.type || item?.type || type || 'movie';
  const isSeries = mediaType === 'series' || mediaType === 'tv';
  const itemId = meta?.id || meta?.imdb_id || item?.id || item?.imdb_id;
  const isLiked = likedItems && itemId ? likedItems.some(x => x.id === itemId) : false;

  useEffect(() => {
    const name = meta?.name || item?.name || 'Details';
    navigation.setOptions({ title: name });
  }, [meta?.name, item?.name, navigation]);

  useEffect(() => {
    setIsTransitionFinished(true);
  }, []);

  const trailerId = getTrailerId(meta);

  const initialMediaType = item?.type || type || 'movie';
  useEffect(() => {
    setHeroCandidateIdx(0);
    setHeroImgError(false);
    setLogoImgError(false);
    void loadFullMeta(initialMediaType);
  }, [type, item?.id, initialMediaType]);

  const loadFullMeta = async (t) => {
    const fetchType = t || mediaType || 'movie';
    if (!item?.id) {
      console.warn('loadFullMeta called without item ID');
      return;
    }
    try {
      const fullMeta = await fetchMetaDetail(fetchType, item.id);
      if (fullMeta) {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setMeta(fullMeta);
      }
    } catch (err) {
      console.error('Failed to load full meta:', err);
    }

    // Load watched state
    try {
      const watchedStr = await AsyncStorage.getItem(`@adm_watched_${item.id}`);
      if (watchedStr) {
        const parsed = JSON.parse(watchedStr);
        setWatchedEpisodes(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      }
    } catch (e) { }
  };

  const toggleWatched = async (videoId) => {
    const next = { ...watchedEpisodes };
    if (next[videoId]) {
      delete next[videoId];
    } else {
      next[videoId] = true;
    }
    setWatchedEpisodes(next);
    try {
      await AsyncStorage.setItem(`@adm_watched_${item.id}`, JSON.stringify(next));
    } catch (e) { }
  };

  const openStreams = (season, episode) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const rawId = meta?.id || item?.id || itemId;
    const effectiveMeta = {
      ...(typeof item === 'object' ? item : {}),
      ...(typeof meta === 'object' ? meta : {}),
      name: meta?.name || meta?.title || item?.name || item?.title || route.params?.title || 'Media',
      title: meta?.name || meta?.title || item?.name || item?.title || route.params?.title || 'Media',
      year: meta?.year || item?.year || meta?.releaseInfo || item?.release_date?.slice?.(0, 4) || '',
      imdbId: meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(rawId).startsWith('tt') ? rawId : ''),
      imdb_id: meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(rawId).startsWith('tt') ? rawId : ''),
      tmdbId: meta?.tmdb_id || meta?.tmdbId || item?.tmdb_id || item?.tmdbId || (String(rawId).startsWith('tmdb:') ? String(rawId).replace('tmdb:', '') : (/^\d+$/.test(String(rawId)) ? String(rawId) : '')),
      id: rawId,
    };
    navigation.navigate('StreamList', {
      meta: effectiveMeta,
      streamType: mediaType,
      id: rawId,
      season: season,
      episode: episode
    });
  };

  // 2-PHASE STREAM LOADING (Vega architecture)
  // Key on stable initial item ID so loadFullMeta resolving tmdb:... -> tt... doesn't abort/restart active scrapes
  const stableScrapeItemKey = item?.id || item?.imdb_id || meta?.id || meta?.imdb_id;
  useEffect(() => {
    if (stableScrapeItemKey && !isSeries && mediaType !== 'series') {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      void loadProviderSources(controller.signal);
      return () => {
        controller.abort();
      };
    }
  }, [stableScrapeItemKey, isSeries, mediaType]);

  const loadProviderSources = async (signal) => {
    if (isSeries || mediaType === 'series') return;
    try {
      setLoadingStreams(true);
      setSources([]);
      setProviderStatuses({});

      const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
      const effectiveAddons = Array.isArray(addons) ? [...addons] : [];
      (Array.isArray(inbuilt) ? inbuilt : []).forEach((ib) => {
        if (!effectiveAddons.some(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url))) {
          effectiveAddons.push(ib);
        }
      });

      if (signal?.aborted) return;

      // Populate stream-capable addons as initial source cards (on-demand Phase 1)
      const addonSources = effectiveAddons
        .filter(a => isStreamCapableAddon(a.resources))
        .map(addon => ({
          providerValue: `addon_${addon.id || addon.name}`,
          providerName: addon.name || 'Addon',
          postTitle: addon.description || `Search streams via ${addon.name || 'Addon'}`,
          quality: 'Multi',
          languages: detectLanguagesFromFields(addon.name, addon.description),
          size: null,
          isTorrent: true,
          isAddon: true,
          addon: addon,
        }));
      setSources(addonSources);

      const rawId = meta?.id || item?.id || itemId;
      let queryMeta = {
        ...(typeof item === 'object' ? item : {}),
        ...(typeof meta === 'object' ? meta : {}),
        name: meta?.name || meta?.title || item?.name || item?.title || route.params?.title || 'Movie',
        title: meta?.name || meta?.title || item?.name || item?.title || route.params?.title || 'Movie',
        year: meta?.year || item?.year || meta?.releaseInfo || item?.release_date?.slice?.(0, 4) || '',
        imdbId: meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(rawId).startsWith('tt') ? rawId : ''),
        imdb_id: meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(rawId).startsWith('tt') ? rawId : ''),
        tmdbId: meta?.tmdb_id || meta?.tmdbId || item?.tmdb_id || item?.tmdbId || (String(rawId).startsWith('tmdb:') ? String(rawId).replace('tmdb:', '') : (/^\d+$/.test(String(rawId)) ? String(rawId) : '')),
        id: rawId,
        type: mediaType || (isSeries ? 'series' : 'movie'),
        season: isSeries ? (selectedSeason || 1) : undefined,
        episode: isSeries ? 1 : undefined,
      };

      if (!queryMeta?.name || (queryMeta.name === 'Movie' || queryMeta.name === 'Media') && itemId) {
        try {
          const resolved = await fetchMetaDetail(mediaType || (isSeries ? 'series' : 'movie'), itemId);
          if (resolved?.name || resolved?.title) {
            queryMeta = { ...queryMeta, ...resolved };
            setMeta(resolved);
          }
        } catch (_) {}
      }

      // PHASE 1: Site scrapers fast discovery (getSearchPosts only, on-demand without auto-extracting streams)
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

      // PHASE 1 ONLY: Fast provider discovery (getSearchPosts only).
      // Zero auto-extraction of streams across all providers on banner click to prevent thread
      // saturation and race conditions. Streams will strictly be loaded on-demand once the user chooses a provider.
      const streamType = mediaType || (isSeries ? 'series' : 'movie');
      const scraperPostsPromise = extensionManager.getProviderPosts(
        queryMeta,
        streamType,
        signal,
        addSource,
        handleProviderStatus,
        null, // No auto-extraction of streams across all providers on movie banner click
        0     // autoExtractLimit = 0: strictly Phase 1 provider matching only
      ).catch(err => console.warn('[MovieDetailsScreen] Phase1 error:', err?.message));

      await scraperPostsPromise;
    } catch (e) {
      console.warn('loadProviderSources error', e?.message || e);
    } finally {
      if (!signal?.aborted) setLoadingStreams(false);
    }
  };

  const handleSourceTap = useCallback((source) => {
    // Abort in-flight Phase 1 provider discovery immediately so that network sockets,
    // JS thread, and WebView sandbox are 100% dedicated to the chosen provider's streams.
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const streamType = mediaType || item?.type || meta?.type || route.params?.type || (isSeries ? 'series' : 'movie');
    navigation.navigate('StreamList', {
      meta: {
        ...(typeof meta === 'object' ? meta : {}),
        ...(typeof item === 'object' ? item : {}),
        name: meta?.name || meta?.title || item?.name || item?.title || route.params?.title || 'Media',
        year: meta?.year || item?.year || meta?.releaseInfo || item?.release_date?.slice?.(0, 4) || '',
        imdbId: meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(itemId).startsWith('tt') ? itemId : ''),
        tmdbId: meta?.tmdb_id || meta?.tmdbId || item?.tmdb_id || item?.tmdbId || '',
        id: itemId,
        type: streamType,
      },
      streamType,
      id: itemId,
      season: isSeries ? selectedSeason : undefined,
      episode: isSeries ? 1 : undefined,
      targetProvider: source.isAddon ? undefined : source.providerValue,
      targetProviderName: source.isAddon ? undefined : source.providerName,
      targetPostLink: source.isAddon ? undefined : source.postLink,
      targetPostTitle: source.isAddon ? undefined : source.postTitle,
      targetQuality: source.quality,
      targetSize: source.size,
      targetLanguages: source.languages,
      targetAltPostLinks: Array.isArray(source.altPostLinks) ? source.altPostLinks : [],
      targetSource: source ? { providerValue: source.providerValue, providerName: source.providerName, postLink: source.postLink, altPostLinks: Array.isArray(source.altPostLinks) ? source.altPostLinks : [], postTitle: source.postTitle, quality: source.quality, languages: Array.isArray(source.languages) ? source.languages : [], size: source.size, isTorrent: !!source.isTorrent, isAddon: !!source.isAddon, isProvider: !!source.isProvider } : null,
      initialSources: Array.isArray(sources) ? sources.map(s => ({ providerValue: s.providerValue, providerName: s.providerName, postLink: s.postLink, altPostLinks: Array.isArray(s.altPostLinks) ? s.altPostLinks : [], postTitle: s.postTitle, quality: s.quality, languages: Array.isArray(s.languages) ? s.languages : [], size: s.size, isTorrent: !!s.isTorrent, isAddon: !!s.isAddon, isProvider: !!s.isProvider })) : [],
      targetAddon: source.isAddon ? source.addon : undefined,
    });
  }, [meta, item, itemId, route.params, navigation, mediaType, isSeries, selectedSeason, sources]);

  const genres = useMemo(() => {
    const raw = meta?.genres || meta?.genre;
    if (Array.isArray(raw)) {
      return raw.map(g => typeof g === 'string' ? g : (g?.name || '')).filter(Boolean).slice(0, 4);
    }
    if (typeof raw === 'string') {
      return raw.split(/,\s*|\/\s*/).map(s => s.trim()).filter(Boolean).slice(0, 4);
    }
    return [];
  }, [meta?.genres, meta?.genre]);

  const htmlSource = trailerId ? `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <style>
        body, html { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background-color: #000; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
        .video-container { position: relative; width: 100%; height: 100%; overflow: hidden; }
        .player-wrapper {
          position: absolute;
          top: -70px;
          left: 0;
          width: 100%;
          height: calc(100% + 140px);
          pointer-events: none;
        }
        #yt-player { width: 100%; height: 100%; border: none; }
        .controls-overlay {
          position: absolute;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          z-index: 10;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          align-items: center;
          background: rgba(0, 0, 0, 0.35);
          transition: opacity 0.3s ease-in-out;
          opacity: 1;
        }
        .top-bar { width: 100%; height: 50px; }
        .center-control {
          flex: 1;
          display: flex;
          justify-content: center;
          align-items: center;
          width: 100%;
        }
        .play-pause-btn {
          width: 68px;
          height: 68px;
          border-radius: 50%;
          background: rgba(0, 0, 0, 0.65);
          border: 1.5px solid rgba(255, 255, 255, 0.75);
          backdrop-filter: blur(4px);
          -webkit-backdrop-filter: blur(4px);
          display: flex;
          justify-content: center;
          align-items: center;
          cursor: pointer;
          box-shadow: 0 4px 14px rgba(0,0,0,0.5);
          transition: transform 0.1s ease;
        }
        .play-pause-btn:active { transform: scale(0.9); }
        .play-icon {
          width: 0; 
          height: 0; 
          border-top: 12px solid transparent;
          border-bottom: 12px solid transparent;
          border-left: 20px solid #fff;
          margin-left: 5px;
        }
        .pause-icon { display: flex; gap: 6px; }
        .pause-bar { width: 6px; height: 20px; background-color: #fff; border-radius: 2px; }
        .bottom-bar {
          width: 100%;
          display: flex;
          justify-content: flex-end;
          align-items: center;
          padding: 16px 20px;
          box-sizing: border-box;
          background: linear-gradient(to top, rgba(0,0,0,0.7), transparent);
        }
        .youtube-redirect-btn {
          background: #FF0000;
          padding: 8px 16px;
          border-radius: 20px;
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
          border: none;
          color: #fff;
          font-size: 13px;
          font-weight: 700;
          box-shadow: 0 4px 10px rgba(255, 0, 0, 0.3);
        }
        .youtube-logo-icon {
          width: 16px;
          height: 12px;
          background: #fff;
          position: relative;
          border-radius: 3px;
        }
        .youtube-logo-icon::before {
          content: '';
          position: absolute;
          top: 3px;
          left: 6px;
          width: 0;
          height: 0;
          border-top: 3px solid transparent;
          border-bottom: 3px solid transparent;
          border-left: 5px solid #FF0000;
        }
      </style>
    </head>
    <body>
      <div class="video-container">
        <div class="player-wrapper">
          <div id="yt-player"></div>
        </div>
        <div class="controls-overlay" id="controls-overlay">
          <div class="top-bar"></div>
          <div class="center-control" id="center-control">
            <div class="play-pause-btn" id="play-pause-btn">
              <div class="play-icon" id="btn-icon"></div>
            </div>
          </div>
          <div class="bottom-bar">
            <button class="youtube-redirect-btn" id="redirect-btn">
              <div class="youtube-logo-icon"></div>
              Watch on YouTube
            </button>
          </div>
        </div>
      </div>
      <script>
        var tag = document.createElement('script');
        tag.src = "https://www.youtube.com/iframe_api";
        var firstScriptTag = document.getElementsByTagName('script')[0];
        firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
        var player;
        var isPlaying = false;
        var controlsTimeout;

        window.onYouTubeIframeAPIReady = function() {
          player = new YT.Player('yt-player', {
            height: '100%',
            width: '100%',
            videoId: '${trailerId}',
            playerVars: {
              'autoplay': 1,
              'controls': 0,
              'modestbranding': 1,
              'rel': 0,
              'showinfo': 0,
              'iv_load_policy': 3,
              'fs': 0,
              'playsinline': 1,
              'disablekb': 1
            },
            events: {
              'onReady': onPlayerReady,
              'onStateChange': onPlayerStateChange
            }
          });
        }
        function onPlayerReady(event) { event.target.playVideo(); }
        function onPlayerStateChange(event) {
          var icon = document.getElementById('btn-icon');
          if (event.data == YT.PlayerState.PLAYING) {
            isPlaying = true;
            icon.className = 'pause-icon';
            icon.innerHTML = '<div class="pause-bar"></div><div class="pause-bar"></div>';
            resetControlsTimeout();
          } else {
            isPlaying = false;
            icon.className = 'play-icon';
            icon.innerHTML = '';
            showControls();
          }
        }
        var playPauseBtn = document.getElementById('play-pause-btn');
        playPauseBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          if (player) {
            if (isPlaying) { player.pauseVideo(); } else { player.playVideo(); }
          }
        });
        var redirectBtn = document.getElementById('redirect-btn');
        redirectBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          window.location.href = 'https://www.youtube.com/watch?v=${trailerId}';
        });
        var overlay = document.getElementById('controls-overlay');
        overlay.addEventListener('click', function() { toggleControlsVisibility(); });
        function toggleControlsVisibility() {
          if (overlay.style.opacity === '0') { showControls(); } else { hideControls(); }
        }
        function showControls() {
          overlay.style.opacity = '1';
          if (isPlaying) { resetControlsTimeout(); }
        }
        function hideControls() { overlay.style.opacity = '0'; }
        function resetControlsTimeout() {
          clearTimeout(controlsTimeout);
          controlsTimeout = setTimeout(function() {
            if (isPlaying) { hideControls(); }
          }, 3000);
        }
      </script>
    </body>
    </html>
  ` : '';

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollViewRef}
        style={[styles.container, { backgroundColor: theme.colors.background }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollYRef.current = e?.nativeEvent?.contentOffset?.y || 0;
        }}
      >
        {/* Immersive Hero Backdrop */}
        <View style={styles.heroWrap}>
          {playTrailerOnBanner && trailerId ? (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: trailerFadeAnim,
                  transform: [{ scale: trailerFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) }],
                },
              ]}
            >
              <WebView
                source={{
                  html: htmlSource,
                  baseUrl: 'https://www.youtube-nocookie.com',
                }}
                style={StyleSheet.absoluteFill}
                javaScriptEnabled={true}
                domStorageEnabled={true}
                allowsInlineMediaPlayback={true}
                mediaPlaybackRequiresUserAction={false}
                originWhitelist={['*']}
                onError={(syntheticEvent) => {
                  console.warn('[MovieDetailsScreen] Trailer WebView error:', syntheticEvent?.nativeEvent);
                  setPlayTrailerOnBanner(false);
                }}
                onHttpError={(syntheticEvent) => {
                  console.warn('[MovieDetailsScreen] Trailer WebView HTTP error:', syntheticEvent?.nativeEvent);
                }}
                renderError={() => null}
                onShouldStartLoadWithRequest={(request) => {
                  const url = request.url;
                  if (
                    url === 'about:blank' ||
                    url.startsWith('data:') ||
                    url.includes('/embed/') ||
                    url === 'https://www.youtube.com' ||
                    url === 'https://www.youtube.com/' ||
                    url === 'https://www.youtube-nocookie.com' ||
                    url === 'https://www.youtube-nocookie.com/'
                  ) {
                    return true;
                  }
                  if (url.includes('youtube.com') || url.includes('youtu.be') || url.includes('youtube-nocookie.com')) {
                    void openYouTubeLink(url, trailerId);
                    return false;
                  }
                  return true;
                }}
              />
              <TouchableOpacity
                style={[styles.bannerCloseBtn, { backgroundColor: 'rgba(10, 13, 20, 0.75)', borderColor: theme.colors.glassBorder }]}
                onPress={() => {
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  setPlayTrailerOnBanner(false);
                }}
              >
                <Ionicons name="close" size={18} color="#fff" />
              </TouchableOpacity>
            </Animated.View>
          ) : (
            <>
              {(() => {
                if (!isTransitionFinished || !activeHeroUri || heroImgError) {
                  return (
                    <View style={[styles.heroImage, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]}>
                      <Ionicons name="film-outline" size={54} color={theme.colors.textTertiary} />
                      <Text style={{ color: theme.colors.textSecondary, marginTop: 8, fontWeight: '600', fontSize: 14 }}>{meta.name || 'Loading details...'}</Text>
                    </View>
                  );
                }
                return (
                  <Image
                    key={`${activeHeroUri}:${heroRetryCount}`}
                    source={{ uri: activeHeroUri }}
                    style={[styles.heroImage, { backgroundColor: theme.colors.skeletonBase }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={300}
                    onError={() => {
                      if (heroCandidateIdx + 1 < heroCandidates.length) {
                        setHeroCandidateIdx(heroCandidateIdx + 1);
                      } else {
                        setHeroImgError(true);
                        scheduleHeroRetry(() => {
                          setHeroCandidateIdx(0);
                          setHeroImgError(false);
                        });
                      }
                    }}
                  />
                );
              })()}

              {/* Top Soft Vignette (protects navigation buttons) */}
              <LinearGradient
                colors={isDark ? (theme.mode === 'pureBlack' ? ['rgba(0,0,0,0.85)', 'transparent'] : ['rgba(7,9,14,0.75)', 'transparent']) : ['rgba(248,250,252,0.75)', 'transparent']}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 90 }}
              />

              {/* Bottom Cinematic Gradient Fade into surface */}
              <LinearGradient
                colors={theme.colors.heroGradient || ['transparent', 'rgba(7,9,14,0.4)', 'rgba(7,9,14,0.85)', theme.colors.background]}
                locations={[0, 0.45, 0.8, 1]}
                style={styles.heroGradient}
              />

              {/* Centered Trailer Play Button */}
              {trailerId ? (
                <View style={styles.bannerPlayContainer} pointerEvents="box-none">
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setPlayTrailerOnBanner(true);
                    }}
                  >
                    <LinearGradient
                      colors={['rgba(255,255,255,0.25)', 'rgba(0,0,0,0.6)']}
                      style={styles.bannerPlayIconCircle}
                    >
                      <Ionicons name="play" size={28} color="#fff" style={{ marginLeft: 3 }} />
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          )}
        </View>

        <Animated.View
          style={[
            styles.content,
            {
              opacity: contentRevealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }),
              transform: [{ translateY: contentRevealAnim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            },
          ]}
          onLayout={(e) => {
            const y = e?.nativeEvent?.layout?.y;
            if (typeof y === 'number') {
              contentTopYRef.current = y;
            }
          }}
        >
          {/* Title or Transparent Metahub Logo */}
          {(() => {
            const imdbId = meta?.id || meta?.imdb_id || item?.id || item?.imdb_id;
            const cleanImdbId = imdbId ? String(imdbId).split(':')[0] : null;
            const logoUrl = meta?.logo || (cleanImdbId && /^tt\d+/.test(cleanImdbId) ? `https://images.metahub.space/logo/medium/${cleanImdbId}/img` : null);
            const secureLogo = logoUrl && typeof logoUrl === 'string' && /^http:\/\//i.test(logoUrl) ? logoUrl.replace(/^http:\/\//i, 'https://') : logoUrl;

            if (secureLogo && !logoImgError) {
              return (
                <View style={styles.logoContainer}>
                  <Image
                    source={{ uri: secureLogo }}
                    style={styles.titleLogo}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    transition={200}
                    onError={() => setLogoImgError(true)}
                  />
                </View>
              );
            }
            return <Text style={[styles.title, { color: theme.colors.text }]}>{meta.name}</Text>;
          })()}

          {!isTransitionFinished ? (
            <View style={{ paddingVertical: 20 }}>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                {[1, 2, 3].map(k => (
                  <View key={k} style={{ width: 65, height: 26, borderRadius: 13, backgroundColor: theme.colors.skeletonBase, opacity: 0.4 }} />
                ))}
              </View>
              <View style={{ width: '100%', height: 48, borderRadius: 14, backgroundColor: theme.colors.skeletonBase, opacity: 0.35, marginBottom: 16 }} />
              <View style={{ width: '90%', height: 14, borderRadius: 4, backgroundColor: theme.colors.skeletonBase, opacity: 0.3, marginBottom: 8 }} />
              <View style={{ width: '75%', height: 14, borderRadius: 4, backgroundColor: theme.colors.skeletonBase, opacity: 0.25 }} />
            </View>
          ) : (
            <>
              {/* Metadata Badges Row */}
              <View style={styles.metaRow}>
                {releaseStatus?.isUnreleased ? (
                  <View style={[styles.metaBadge, { backgroundColor: '#F59E0B', borderColor: 'rgba(255, 255, 255, 0.3)', paddingHorizontal: 9, paddingVertical: 3 }]}>
                    <Ionicons name="time" size={11} color="#000" style={{ marginRight: 4 }} />
                    <Text style={[styles.metaBadgeText, { color: '#000', fontWeight: '800', fontSize: 10.5 }]}>
                      {String(releaseStatus?.label || 'COMING SOON').toUpperCase()}
                    </Text>
                  </View>
                ) : null}

                {meta.year ? (
                  <View style={[styles.metaBadge, { backgroundColor: theme.colors.pillBackground || 'rgba(255,255,255,0.08)', borderColor: theme.colors.pillBorder || theme.colors.glassBorder }]}>
                    <Text style={[styles.metaBadgeText, { color: theme.colors.text }]}>{meta.year}</Text>
                  </View>
                ) : null}

                {meta.runtime ? (
                  <View style={[styles.metaBadge, { backgroundColor: theme.colors.pillBackground || 'rgba(255,255,255,0.08)', borderColor: theme.colors.pillBorder || theme.colors.glassBorder }]}>
                    <Ionicons name="time-outline" size={12} color={theme.colors.textSecondary} style={{ marginRight: 3 }} />
                    <Text style={[styles.metaBadgeText, { color: theme.colors.textSecondary }]}>{formatRuntime(meta.runtime)}</Text>
                  </View>
                ) : null}

                {meta.imdbRating ? (
                  <View style={[styles.metaBadge, { backgroundColor: theme.colors.goldBg || 'rgba(251, 191, 36, 0.14)', borderColor: theme.colors.goldBorder || 'rgba(251, 191, 36, 0.38)' }]}>
                    <Ionicons name="star" size={11} color={theme.colors.gold} style={{ marginRight: 3 }} />
                    <Text style={[styles.metaBadgeText, { color: theme.colors.gold, fontWeight: '700' }]}>{meta.imdbRating}</Text>
                    <Text style={styles.imdbLabel}>IMDb</Text>
                  </View>
                ) : null}

                {(() => {
                  let detectedQuality = null;
                  if (Array.isArray(sources) && sources.length > 0) {
                    if (sources.some(s => s.quality === '4K' || s.quality === '2160p')) detectedQuality = '4K UHD';
                    else if (sources.some(s => s.quality === '1080p')) detectedQuality = '1080p FHD';
                    else if (sources.some(s => s.quality === '720p')) detectedQuality = '720p HD';
                  }
                  if (!detectedQuality && (meta.quality || route.params?.quality)) {
                    const qStr = String(meta.quality || route.params?.quality);
                    if (/\b(4k|2160p|uhd)\b/i.test(qStr)) detectedQuality = '4K UHD';
                    else if (/\b(1080p|fhd)\b/i.test(qStr)) detectedQuality = '1080p FHD';
                    else if (/\b(720p|hd)\b/i.test(qStr)) detectedQuality = '720p HD';
                    else detectedQuality = qStr.toUpperCase();
                  }
                  const badgeText = detectedQuality || meta.rated || null;
                  if (!badgeText) return null;
                  return (
                    <View style={[styles.metaBadge, { backgroundColor: theme.colors.badgeBg || theme.colors.pillBackground, borderColor: theme.colors.badgeBorder || theme.colors.pillBorder }]}>
                      <Text style={[styles.metaBadgeText, { color: theme.colors.primary, fontSize: 10, letterSpacing: 0.5, fontWeight: '700' }]}>{badgeText}</Text>
                    </View>
                  );
                })()}
              </View>

              {/* Quick Actions Row */}
              <View style={styles.quickActionsRow}>
                {/* Watch Trailer Button (Primary Pill) */}
                {trailerId ? (
                  <TouchableOpacity
                    style={[styles.trailerActionBtn, theme.shadows?.accentGlow]}
                    activeOpacity={0.85}
                    onPress={() => setPlayTrailerOnBanner(true)}
                  >
                    <LinearGradient
                      colors={['#E50914', '#B91C1C']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.trailerActionGradient}
                    >
                      <Ionicons name="logo-youtube" size={16} color="#fff" />
                      <Text style={styles.trailerActionText}>
                        {releaseStatus?.isUnreleased ? 'Watch Trailer' : 'Trailer'}
                      </Text>
                    </LinearGradient>
                  </TouchableOpacity>
                ) : releaseStatus?.isUnreleased ? (
                  <View style={[styles.trailerActionBtn, { backgroundColor: theme.colors.goldBg || 'rgba(245, 158, 11, 0.16)', borderColor: theme.colors.goldBorder || 'rgba(245, 158, 11, 0.4)', borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                    <Ionicons name="time-outline" size={16} color={theme.colors.gold || '#F59E0B'} />
                    <Text style={{ color: theme.colors.gold || '#F59E0B', fontWeight: '700', fontSize: 12.5 }}>Coming Soon</Text>
                  </View>
                ) : null}

                {/* Watched Toggle Icon */}
                {mediaType === 'movie' && (
                  <Animated.View style={{ transform: [{ scale: watchedBounceAnim }] }}>
                    <TouchableOpacity
                      style={[
                        styles.actionIcon,
                        theme.shadows?.sm,
                        {
                          borderColor: isMovieWatched ? (theme.colors.goldBorder || theme.colors.gold) : theme.colors.glassBorder,
                          backgroundColor: isMovieWatched ? (theme.colors.goldBg || 'rgba(251, 191, 36, 0.18)') : theme.colors.glassBackground,
                        }
                      ]}
                      activeOpacity={0.8}
                      onPress={() => {
                        triggerIconBounce(watchedBounceAnim);
                        toggleWatched('movie');
                      }}
                    >
                      <Ionicons
                        name={isMovieWatched ? "eye" : "eye-outline"}
                        size={18}
                        color={isMovieWatched ? theme.colors.gold : theme.colors.text}
                      />
                    </TouchableOpacity>
                  </Animated.View>
                )}

                {/* Like / Bookmark Icon */}
                <Animated.View style={{ transform: [{ scale: likeBounceAnim }] }}>
                  <TouchableOpacity
                    style={[
                      styles.actionIcon,
                      theme.shadows?.sm,
                      {
                        borderColor: isLiked ? '#ff4757' : theme.colors.glassBorder,
                        backgroundColor: isLiked ? 'rgba(255, 71, 87, 0.18)' : theme.colors.glassBackground,
                      }
                    ]}
                    activeOpacity={0.8}
                    onPress={() => {
                      triggerIconBounce(likeBounceAnim);
                      toggleLikeItem(meta);
                    }}
                  >
                    <Ionicons
                      name={isLiked ? "heart" : "heart-outline"}
                      size={18}
                      color={isLiked ? "#ff4757" : theme.colors.text}
                    />
                  </TouchableOpacity>
                </Animated.View>

                {/* Share Details Icon */}
                <TouchableOpacity
                  style={[styles.actionIcon, theme.shadows?.sm, { borderColor: theme.colors.glassBorder, backgroundColor: theme.colors.glassBackground }]}
                  activeOpacity={0.8}
                  onPress={async () => {
                    try {
                      const shareUrl = meta.imdb_id || (meta.id && String(meta.id).startsWith('tt') ? `https://www.imdb.com/title/${meta.id}` : null);
                      const shareText = `Watch "${meta.name || 'Movie'}" on ADM Streamer!${shareUrl ? `\n${shareUrl}` : ''}`;
                      if (await Sharing.isAvailableAsync()) {
                        await Clipboard.setStringAsync(shareText);
                        Alert.alert("Link Copied", `Title copied to clipboard:\n${shareText}`);
                      } else {
                        await Clipboard.setStringAsync(shareText);
                        Alert.alert("Copied", "Copied details to clipboard.");
                      }
                    } catch (_) {
                      Alert.alert("Share", meta.name || "Movie details");
                    }
                  }}
                >
                  <Ionicons name="share-social-outline" size={18} color={theme.colors.text} />
                </TouchableOpacity>
              </View>

              {/* Plot / Synopsis with Expandable Show More */}
              <View
                collapsable={false}
                onLayout={(e) => {
                  const layout = e?.nativeEvent?.layout;
                  if (!layout) return;
                  if (typeof layout.y === 'number') {
                    plotLayoutYRef.current = layout.y;
                  }
                  const nextWidth = Math.round(layout.width || 0);
                  if (nextWidth > 0) {
                    setPlotContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
                  }
                }}
                style={[
                  styles.plotContainer,
                  {
                    backgroundColor: theme.colors.surfaceTinted || theme.colors.cardBackground,
                    borderColor: theme.colors.cardBorder || theme.colors.glassBorder,
                  },
                ]}
              >
                {Boolean(descriptionText) && (
                  <View
                    pointerEvents="none"
                    accessible={false}
                    importantForAccessibility="no-hide-descendants"
                    style={styles.plotMeasureWrap}
                  >
                    <Text
                      key={`measure:${plotContainerWidth}:${descriptionText}`}
                      testID="plot-measure-text"
                      style={[styles.plot, styles.plotMeasure]}
                      onTextLayout={(e) => {
                        const count = e?.nativeEvent?.lines?.length;
                        if (typeof count === 'number' && count > 0) {
                          setPlotMeasurement((prev) => {
                            if (
                              prev.text === descriptionText &&
                              prev.width === plotContainerWidth &&
                              prev.lines === count
                            ) {
                              return prev;
                            }
                            return { text: descriptionText, width: plotContainerWidth, lines: count };
                          });
                        }
                      }}
                    >
                      {descriptionText}
                    </Text>
                  </View>
                )}
                <Text
                  key={isPlotExpanded ? 'plot-expanded' : 'plot-collapsed'}
                  testID="plot-description-text"
                  style={[styles.plot, { color: theme.colors.textSecondary }]}
                  numberOfLines={isPlotExpanded ? undefined : 3}
                  ellipsizeMode="tail"
                  onTextLayout={(e) => {
                    if (!descriptionText) return;
                    const count = e?.nativeEvent?.lines?.length;
                    if (typeof count === 'number' && count > 0 && (isPlotExpanded || count > 3)) {
                      setPlotMeasurement((prev) => {
                        if (
                          prev.text === descriptionText &&
                          prev.width === plotContainerWidth &&
                          typeof prev.lines === 'number' &&
                          prev.lines >= count
                        ) {
                          return prev;
                        }
                        return { text: descriptionText, width: plotContainerWidth, lines: count };
                      });
                    }
                  }}
                >
                  {descriptionText || 'No description available for this title.'}
                </Text>
                {showPlotToggle && (
                  <TouchableOpacity
                    collapsable={false}
                    testID="plot-toggle-btn"
                    accessibilityRole="button"
                    accessibilityLabel={isPlotExpanded ? 'Show less description' : 'Show more description'}
                    onPress={handleTogglePlot}
                    style={styles.readMoreBtn}
                    hitSlop={{ top: 8, bottom: 12, left: 14, right: 14 }}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.readMoreText, { color: theme.colors.primary }]}>
                      {isPlotExpanded ? 'Show less' : 'Show more'}
                    </Text>
                    <Ionicons
                      name={isPlotExpanded ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={theme.colors.primary}
                    />
                  </TouchableOpacity>
                )}
              </View>

              {/* Genre Pills */}
              {genres.length > 0 && (
                <View style={styles.genreRow}>
                  {genres.map((g, i) => (
                    <View
                      key={typeof g === 'string' ? g : (g?.name || i)}
                      style={[
                        styles.genrePill,
                        {
                          backgroundColor: theme.colors.surfaceElevated || theme.colors.pillBackground,
                          borderColor: theme.colors.glassBorder,
                        }
                      ]}
                    >
                      <Text style={[styles.genrePillText, { color: theme.colors.textSecondary }]}>{g}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Director / Writer */}
              {(() => {
                const writers = Array.isArray(meta?.writer) ? meta.writer : (typeof meta?.writer === 'string' && meta.writer.trim() ? [meta.writer] : []);
                const directors = Array.isArray(meta?.director) ? meta.director : (typeof meta?.director === 'string' && meta.director.trim() ? [meta.director] : []);
                const crewArr = writers.length > 0 ? writers : directors;
                if (!crewArr.length) return null;
                const roleLabel = writers.length > 0 ? 'Writer' : 'Director';
                return (
                  <View style={styles.crewSection}>
                    <Text style={[styles.crewTitle, { color: theme.colors.textSecondary }]}>
                      {roleLabel}
                    </Text>
                    <View style={styles.crewRow}>
                      {crewArr.slice(0, 3).map((person, i) => {
                        const name = typeof person === 'string' ? person : (person?.name || '');
                        if (!name) return null;
                        return (
                          <View
                            key={`${name}-${i}`}
                            style={[
                              styles.crewPill,
                              {
                                backgroundColor: theme.colors.cardBackgroundAlt || theme.colors.surfaceElevated,
                                borderColor: theme.colors.borderLight || theme.colors.border,
                              }
                            ]}
                          >
                            <Text style={[styles.crewPillText, { color: theme.colors.text }]}>{name}</Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                );
              })()}

              {/* Top Actors (TMDB photos + character roles + filmography) */}
              <TopActorsSection
                imdbId={meta?.imdb_id || meta?.imdbId || item?.imdb_id || item?.imdbId || (String(itemId || '').startsWith('tt') ? String(itemId).split(':')[0] : '')}
                tmdbId={meta?.tmdbId || meta?.tmdb_id || item?.tmdbId || item?.tmdb_id || (String(itemId || '').startsWith('tmdb:') ? String(itemId).replace('tmdb:', '') : '')}
                mediaType={mediaType}
                title={meta?.name || meta?.title || item?.name || item?.title || ''}
                year={meta?.year || meta?.releaseInfo || item?.year || ''}
                fallbackCast={meta?.cast}
                theme={theme}
                onSelectTitle={(nextItem, nextType) => {
                  const navFn = typeof navigation?.push === 'function' ? navigation.push : navigation.navigate;
                  navFn('MovieDetails', { item: nextItem, type: nextType });
                }}
              />

              {/* Separator */}
              <View style={[styles.separator, { backgroundColor: theme.colors.borderLight || theme.colors.border }]} />

              {/* Series Controls: Season & Episodes */}
              {isSeries && (
                <View style={styles.seriesControls}>
                  {/* Season Switcher Pills */}
                  {meta.videos && (
                    <View style={styles.seasonScrollWrap}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 10, paddingHorizontal: 2 }}
                      >
                        {availableSeasons.map(s => {
                            const isSeasonActive = selectedSeason === s;
                            return (
                              <TouchableOpacity
                                key={`season-${s}`}
                                style={[
                                  styles.seasonTab,
                                  {
                                    backgroundColor: isSeasonActive ? (theme.colors.badgeBg || theme.colors.primaryLight) : theme.colors.glassBackground,
                                    borderColor: isSeasonActive ? (theme.colors.cardBorderActive || theme.colors.primary) : (theme.colors.pillBorder || theme.colors.glassBorder),
                                  }
                                ]}
                                activeOpacity={0.8}
                                onPress={() => {
                                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                                  setSelectedSeason(s);
                                  setSelectedEpisode(null);
                                }}
                              >
                                <Text
                                  style={[
                                    styles.seasonTabText,
                                    {
                                      color: isSeasonActive ? theme.colors.primary : theme.colors.textSecondary,
                                      fontWeight: isSeasonActive ? '800' : '600'
                                    }
                                  ]}
                                >
                                  Season {s}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                      </ScrollView>
                    </View>
                  )}

                  {/* Vertical Episode Cards */}
                  {Array.isArray(meta?.videos) && (
                    <Animated.View
                      style={[
                        styles.episodesList,
                        {
                          opacity: seasonFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.84, 1] }),
                          transform: [{ translateY: seasonFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
                        },
                      ]}
                    >
                      {visibleEpisodes.filter(Boolean).map((ep, epIdx) => {
                        const sNum = ep?.season ?? selectedSeason;
                        const eNum = ep?.episode ?? (epIdx + 1);
                        const videoId = `${sNum}:${eNum}`;
                        const isWatched = watchedEpisodes[videoId];

                        const isUpcoming = (() => {
                          if (!ep?.released) return false;
                          const relDate = new Date(ep.released);
                          return !isNaN(relDate.getTime()) && relDate.getTime() > Date.now();
                        })();
                        const formattedAirDate = formatEpisodeDate(ep?.released);

                        return (
                          <AnimatedCard
                            key={`ep-container-${sNum}-${eNum}-${epIdx}`}
                            style={[
                              styles.episodeCard,
                              {
                                backgroundColor: theme.colors.cardBackground,
                                borderColor: theme.colors.cardBorder || theme.colors.glassBorder,
                                opacity: isUpcoming ? 0.65 : 1,
                              }
                            ]}
                            onPress={isUpcoming ? undefined : () => {
                              if (isUpcoming) return;
                              openStreams(ep.season, ep.episode);
                            }}
                            disabled={isUpcoming}
                            activeOpacity={isUpcoming ? 1 : 0.7}
                          >
                            <View style={styles.episodeCardContent}>
                              {/* Thumbnail preview with play badge */}
                              <View style={[styles.epImageContainer, { backgroundColor: theme.colors.skeletonBase }]}>
                                <EpisodeImage
                                  uri={ep?.thumbnail}
                                  fallbackUri={meta?.poster}
                                  title={ep?.name || ep?.title}
                                  style={styles.epImage}
                                  theme={theme}
                                />
                                {!isUpcoming && (
                                  <View style={styles.epPlayOverlay}>
                                    <Ionicons name="play" size={14} color="#fff" />
                                  </View>
                                )}
                              </View>

                              {/* Episode Metadata */}
                              <View style={styles.epInfo}>
                                <View style={styles.epHeader}>
                                  <Text style={[styles.epTitle, { color: theme.colors.text }]} numberOfLines={2}>
                                    {eNum}. {ep?.name || ep?.title || `Episode ${eNum}`}
                                  </Text>
                                  {isUpcoming && (
                                    <View style={[styles.comingSoonBadge, { backgroundColor: 'rgba(245, 158, 11, 0.2)', borderColor: theme.colors.gold }]}>
                                      <Text style={[styles.comingSoonText, { color: theme.colors.gold }]}>Soon</Text>
                                    </View>
                                  )}
                                </View>

                                <View style={styles.epMetaRow}>
                                  {formattedAirDate ? (
                                    <Text style={[styles.epDate, { color: theme.colors.textSecondary }]}>
                                      {formattedAirDate}
                                    </Text>
                                  ) : null}
                                  {(!isUpcoming && (ep?.runtime || meta?.runtime)) && (
                                    <>
                                      <Text style={{ color: theme.colors.textSecondary, fontSize: 11 }}>•</Text>
                                      <Text style={[styles.epRuntime, { color: theme.colors.textSecondary }]}>
                                        {formatRuntime(ep?.runtime || meta?.runtime)}
                                      </Text>
                                    </>
                                  )}
                                </View>

                                <Text style={[styles.epDesc, { color: theme.colors.textSecondary }]} numberOfLines={3}>
                                  {ep?.overview || ep?.description || (isUpcoming && formattedAirDate ? `Scheduled to air on ${formattedAirDate}.` : 'No synopsis available.')}
                                </Text>
                              </View>
                            </View>

                            {/* Watched Toggle button */}
                            {!isUpcoming && (
                              <TouchableOpacity
                                style={[
                                  styles.epWatchedToggle,
                                  {
                                    backgroundColor: isWatched ? 'rgba(245, 158, 11, 0.25)' : 'rgba(10, 13, 20, 0.75)',
                                    borderColor: isWatched ? theme.colors.gold : theme.colors.glassBorder,
                                  }
                                ]}
                                activeOpacity={0.8}
                                onPress={() => toggleWatched(videoId)}
                              >
                                <Ionicons name={isWatched ? "eye" : "eye-outline"} size={14} color={isWatched ? theme.colors.gold : "#fff"} />
                              </TouchableOpacity>
                            )}
                          </AnimatedCard>
                        );
                      })}

                      {currentSeasonEpisodes.length > visibleEpisodes.length && (
                        <TouchableOpacity
                          style={[
                            styles.loadMoreEpisodes,
                            {
                              backgroundColor: theme.colors.surfaceElevated || theme.colors.surface,
                              borderColor: theme.colors.glassBorder,
                            },
                          ]}
                          activeOpacity={0.8}
                          onPress={() => {
                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                            setVisibleEpisodeCount((count) => count + EPISODE_PAGE_SIZE);
                          }}
                        >
                          <Ionicons name="chevron-down-circle-outline" size={16} color={theme.colors.primary} />
                          <Text style={[styles.loadMoreEpisodesText, { color: theme.colors.primary }]}>
                            Show more episodes ({currentSeasonEpisodes.length - visibleEpisodes.length} left)
                          </Text>
                        </TouchableOpacity>
                      )}
                    </Animated.View>
                  )}
                </View>
              )}

              {/* Inline Sources & Streams for Movies */}
              {!isSeries && mediaType !== 'series' && (
                <InlineStreamList
                  meta={meta}
                  streams={streams}
                  sources={sources}
                  providerStatuses={providerStatuses}
                  onSourceTap={handleSourceTap}
                  loadingStreams={loadingStreams}
                  navigation={navigation}
                  addDownload={addDownload}
                  settings={settings}
                />
              )}
            </>
          )}
        </Animated.View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroWrap: {
    width: '100%',
    height: HERO_HEIGHT,
    position: 'relative',
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '75%',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 48,
  },
  logoContainer: {
    marginBottom: 14,
    alignSelf: 'flex-start',
  },
  titleLogo: {
    maxWidth: '85%',
    width: 240,
    height: 80,
    resizeMode: 'contain',
  },
  title: {
    fontFamily: 'Inter-Bold',
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 10,
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  metaBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  imdbBadge: {
    backgroundColor: 'rgba(251, 191, 36, 0.12)',
    borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  imdbLabel: {
    marginLeft: 4,
    fontSize: 9.5,
    fontWeight: '600',
    color: '#000',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  quickActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  trailerActionBtn: {
    borderRadius: 999,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  trailerActionGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    borderCurve: 'continuous',
    gap: 6,
  },
  trailerActionText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  actionIcon: {
    width: 38,
    height: 38,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  plotContainer: {
    marginBottom: 16,
    borderWidth: 1,
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: 14,
    overflow: 'hidden',
  },
  plot: {
    fontSize: 14.5,
    lineHeight: 22,
    fontWeight: '400',
  },
  plotMeasureWrap: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    opacity: 0,
    zIndex: -1,
  },
  plotMeasure: {
    width: '100%',
  },
  readMoreBtn: {
    marginTop: 6,
    paddingTop: 8,
    paddingBottom: 2,
    minHeight: 34,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  readMoreText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  genreRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  genrePill: {
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  genrePillText: {
    fontSize: 12,
    fontWeight: '500',
  },
  crewSection: {
    marginBottom: 14,
  },
  crewTitle: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.1,
    marginBottom: 6,
  },
  crewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  crewPill: {
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  crewPillText: {
    fontSize: 12,
    fontWeight: '500',
  },
  separator: {
    height: 1,
    marginVertical: 18,
  },
  seriesControls: {
    marginBottom: 20,
  },
  seasonScrollWrap: {
    marginBottom: 16,
    paddingBottom: 6,
  },
  seasonTab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  seasonTabText: {
    fontSize: 13,
  },
  episodesList: {
    gap: 12,
  },
  loadMoreEpisodes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 2,
  },
  loadMoreEpisodesText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  episodeCard: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    marginBottom: 6,
    position: 'relative',
  },
  episodeCardContent: {
    flexDirection: 'row',
    padding: 10,
  },
  epImageContainer: {
    width: 125,
    maxWidth: '35%',
    height: 76,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    alignSelf: 'center',
  },
  epImage: {
    width: '100%',
    height: '100%',
  },
  epPlayOverlay: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  epInfo: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  epHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 3,
  },
  epTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
    marginRight: 6,
  },
  epMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  epDate: {
    fontSize: 11,
    fontWeight: '500',
  },
  epRuntime: {
    fontSize: 11,
    fontWeight: '500',
  },
  epDesc: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  epWatchedToggle: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  bannerPlayContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerPlayBtn: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerPlayIconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#fff',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  bannerCloseBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  comingSoonBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
  },
  comingSoonText: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
});

export default MovieDetailsScreen;
