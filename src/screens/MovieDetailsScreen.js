import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { isGatewayReady, startGatewayHealthPolling } from '../utils/GatewayReady';
import {
  Alert,
  Animated,
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Modal,
  ActivityIndicator,
  Linking,
  InteractionManager,
} from 'react-native';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { fetchMetaDetail } from '../utils/cinemeta';
import InlineStreamList from '../components/InlineStreamList';
import AnimatedCard from '../components/AnimatedCard';
import { searchAllAddons, getInbuiltAddons } from '../utils/addons';
import { extensionManager } from '../utils/ExtensionManager';
import * as Network from 'expo-network';
import { useDownloads } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { darkTheme, lightTheme } from '../styles/theme';
import { getTrailerId, extractYoutubeId } from '../utils/trailer';
import { WebView } from 'react-native-webview';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = 340;
const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const LOOPBACK_HOST_PATTERN = /^(127\.0\.0\.1|localhost|::1)$/i;
const EMBEDDED_GATEWAY_TARGET = '127.0.0.1:3045';
const GATEWAY_HEALTH_TIMEOUT_MS = 2500;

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

const normalizeGatewayHost = (value) => {
  if (!value || typeof value !== 'string') return '';
  return value.trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
};

const rewriteLoopbackUrl = (rawUrl, replacementHost) => {
  if (!rawUrl || !replacementHost) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (!LOOPBACK_HOST_PATTERN.test(parsed.hostname)) return rawUrl;
    parsed.hostname = replacementHost;
    return parsed.toString();
  } catch (_) { return rawUrl; }
};

const parseGatewayTarget = (value) => {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return null;
    const port = Number(parsed.port);
    return { host: parsed.hostname, port: Number.isInteger(port) && port > 0 ? port : 3045 };
  } catch (_) {
    const cleaned = trimmed.replace(/^https?:\/\//i, '').split('/')[0];
    const [host, rawPort] = cleaned.split(':');
    const port = Number(rawPort);
    if (!host) return null;
    return { host, port: Number.isInteger(port) && port > 0 ? port : 3045 };
  }
};

const buildGatewayTorrentUrl = (target, infoHash, fileIdx, trackers = []) => {
  if (!target || !target.host || !infoHash) return '';
  const queryParts = [`infoHash=${encodeURIComponent(infoHash)}`];
  if (fileIdx !== undefined && fileIdx !== null && `${fileIdx}` !== '') {
    queryParts.push(`fileIdx=${encodeURIComponent(String(fileIdx))}`);
  }
  if (Array.isArray(trackers)) {
    trackers.forEach((t) => {
      if (typeof t === 'string' && t.trim()) queryParts.push(`tr=${encodeURIComponent(t.trim())}`);
    });
  }
  return `http://${target.host}:${target.port}/api/stream?${queryParts.join('&')}`;
};

const QUALITY_COLORS = {
  '4K': '#A78BFA',   // champagne gold for 4K
  '2160p': '#A78BFA',
  '1080p': '#8EAEC6',   // icy slate blue for 1080p
  '720p': '#A3C4A8',   // muted sage green for 720p
  '480p': '#D4A865',   // warm muted amber for 480p
};

const getQualityColor = (quality) => {
  if (!quality) return null;
  for (const [key, color] of Object.entries(QUALITY_COLORS)) {
    if (quality.toUpperCase().includes(key.toUpperCase())) return color;
  }
  return null;
};

const formatRuntime = (runtime) => {
  if (!runtime) return '';
  const str = String(runtime).trim();
  if (/\bmin(s)?\b/i.test(str)) return str;
  if (/\d+m$/i.test(str)) return str.replace(/m$/i, ' min');
  if (/^\d+$/.test(str)) return `${str} min`;
  return str;
};

const EpisodeImage = React.memo(({ uri, fallbackUri, title, style, theme }) => {
  const [imgError, setImgError] = useState(false);
  const secureUri = uri && /^http:\/\//i.test(uri) ? uri.replace(/^http:\/\//i, 'https://') : uri;
  const secureFallback = fallbackUri && /^http:\/\//i.test(fallbackUri) ? fallbackUri.replace(/^http:\/\//i, 'https://') : fallbackUri;

  const finalUri = imgError ? secureFallback : (secureUri || secureFallback);

  if (!finalUri) {
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.skeletonBase }]}>
        <Ionicons name="image-outline" size={20} color={theme.colors.textSecondary} />
      </View>
    );
  }

  return (
    <Image
      source={{ uri: finalUri }}
      style={style}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={200}
      onError={() => {
        if (!imgError && secureFallback && finalUri !== secureFallback) {
          setImgError(true);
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
  const [meta, setMeta] = useState(item);
  const [isTransitionFinished, setIsTransitionFinished] = useState(false);
  const [streams, setStreams] = useState([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [playTrailerOnBanner, setPlayTrailerOnBanner] = useState(false);
  const [activeAddonTab, setActiveAddonTab] = useState('All');
  const [selectedStreamDetails, setSelectedStreamDetails] = useState(null);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [selectedEpisode, setSelectedEpisode] = useState(null);
  const [watchedEpisodes, setWatchedEpisodes] = useState({});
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
  const [heroImgError, setHeroImgError] = useState(false);
  const [logoImgError, setLogoImgError] = useState(false);
  const pendingStreamBatchRef = useRef([]);
  const streamFlushTimerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const isMovieWatched = watchedEpisodes['movie'] === true;

  // Abort on going back
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', () => {
      console.log('[MovieDetailsScreen] beforeRemove triggered, aborting in-flight loaders');
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (streamFlushTimerRef.current) {
        clearTimeout(streamFlushTimerRef.current);
        streamFlushTimerRef.current = null;
      }
      pendingStreamBatchRef.current = [];
    });
    return unsubscribe;
  }, [navigation]);

  const { settings, addDownload, addons, likedItems, toggleLikeItem } = useDownloads();
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme);
  const mediaType = meta?.type || item?.type || type || 'movie';
  const itemId = meta?.id || meta?.imdb_id || item?.id || item?.imdb_id;
  const isLiked = likedItems && itemId ? likedItems.some(x => x.id === itemId) : false;

  useEffect(() => {
    const name = meta?.name || item?.name || 'Details';
    navigation.setOptions({ title: name });
  }, [meta?.name, item?.name, navigation]);

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      setIsTransitionFinished(true);
    });
    return () => task.cancel();
  }, []);

  const trailerId = getTrailerId(meta);

  useEffect(() => {
    setHeroImgError(false);
    setLogoImgError(false);
    const task = InteractionManager.runAfterInteractions(() => {
      void loadFullMeta(mediaType);
    });
    return () => task.cancel();
  }, [type, item?.id, mediaType]);

  const loadFullMeta = async (t) => {
    const fetchType = t || mediaType || 'movie';
    if (!item?.id) {
      console.warn('loadFullMeta called without item ID');
      return;
    }
    try {
      const fullMeta = await fetchMetaDetail(fetchType, item.id);
      if (fullMeta) setMeta(fullMeta);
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
    console.log('[MovieDetails] toggleWatched called for videoId:', videoId);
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
    // Abort movie inline stream loading immediately so it doesn't run in the background
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    console.log('[MovieDetails] openStreams called for season:', season, 'episode:', episode);
    navigation.navigate('StreamList', {
      meta: meta,
      streamType: mediaType,
      id: meta?.id || item.id,
      season: season,
      episode: episode
    });
  };

  const flushQueuedStreams = (signal) => {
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
      const seen = new Set(prev.map(s => getStreamDedupKey(s)));
      const uniqueNew = queued.filter(s => {
        const key = getStreamDedupKey(s);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
    });
  };
const queueStreams = (newStreams, signal) => {
    if (signal?.aborted || !Array.isArray(newStreams) || newStreams.length === 0) return;
    pendingStreamBatchRef.current.push(...newStreams);
    if (streamFlushTimerRef.current) return;
    streamFlushTimerRef.current = setTimeout(() => flushQueuedStreams(signal), 16);
  };

  // Load streams inline for movies so details page shows sources below metadata
  useEffect(() => {
    if (mediaType !== 'series' && itemId) {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const task = InteractionManager.runAfterInteractions(() => {
        void loadMovieStreams(controller.signal);
      });
      return () => {
        task.cancel();
        controller.abort();
        if (streamFlushTimerRef.current) {
          clearTimeout(streamFlushTimerRef.current);
          streamFlushTimerRef.current = null;
        }
        pendingStreamBatchRef.current = [];
      };
    }
  }, [itemId]);

  const resolvePlayableUrl = async (rawUrl) => {
    if (!rawUrl) return rawUrl;
    try {
      const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
      const normalizedHost = normalizeGatewayHost(storedHost || '');
      if (normalizedHost) return rewriteLoopbackUrl(rawUrl, normalizedHost);

      const parsed = (() => { try { return new URL(rawUrl); } catch (_) { return null; } })();
      if (parsed && LOOPBACK_HOST_PATTERN.test(parsed.hostname)) {
        try {
          const directRes = await fetch(rawUrl, { method: 'HEAD' });
          if (directRes.ok) return rawUrl;
        } catch (_) {}

        try {
          const discoveryHost = await discoverGatewayHost();
          if (discoveryHost) return rewriteLoopbackUrl(rawUrl, discoveryHost);
        } catch (_) {}
      }
      return rawUrl;
    } catch (_) {
      return rawUrl;
    }
  };

  const handlePlay = async (stream) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    if (itemId) {
      const watchedKey = `@adm_watched_${itemId}`;
      try {
        const watchedStr = await AsyncStorage.getItem(watchedKey);
        const watchedMap = watchedStr ? JSON.parse(watchedStr) : {};
        watchedMap['movie'] = true;
        await AsyncStorage.setItem(watchedKey, JSON.stringify(watchedMap));
        setWatchedEpisodes(watchedMap);
        DeviceEventEmitter.emit(CONTINUE_WATCHING_CHANGED_EVENT);
      } catch (e) {
        console.error('Failed to update movie watched state:', e);
      }
    }
    try {
      const isTorrentStream = Boolean(
        stream.isTorrent ||
        stream.infoHash ||
        (stream.url && stream.url.startsWith('magnet:'))
      );
      if (isTorrentStream) {
        const infoHash = stream.infoHash || extractInfoHashFromMagnet(stream.url);
        if (!infoHash) {
          Alert.alert('Error', 'Invalid magnet or torrent link: missing infoHash');
          return;
        }

        const gatewayTarget = parseGatewayTarget(settings?.gatewayHost || '');

        let streamUrl = '';
        if (stream.url && stream.url.startsWith('http')) {
          streamUrl = stream.url;
        } else if (gatewayTarget) {
          streamUrl = buildGatewayTorrentUrl(gatewayTarget, infoHash, stream.fileIdx, stream.trackers || []);
        }

        if (!streamUrl) {
          Alert.alert('Gateway Required', 'Configure Gateway IP in Settings or connect to local gateway to play torrent streams.');
          return;
        }

        if (!isGatewayReady()) {
          startGatewayHealthPolling(target.host, target.port);
        }

        navigation.navigate('Player', {
          url: streamUrl,
          title: stream.title || stream.name || meta.name || 'Torrent Stream',
          mediaTitle: meta?.name || item?.name || 'Torrent Stream',
          poster: meta?.poster || item?.poster || '',
          background: meta?.background || item?.background || '',
          id: meta?.id || item.id
        });
      } else if (stream.url) {
        const playableUrl = await resolvePlayableUrl(stream.url);
        if (!playableUrl) { Alert.alert('Error', 'Could not resolve a playable URL for this stream.'); return; }
        navigation.navigate('Player', {
          url: playableUrl,
          title: stream.title || stream.name || 'Streaming Video',
          mediaTitle: meta?.name || item?.name || 'Streaming Video',
          poster: meta?.poster || item?.poster || '',
          background: meta?.background || item?.background || '',
          id: meta?.id || item.id,
          headers: stream.headers || null
        });
      } else {
        Alert.alert('Stream Not Playable', 'The addon cannot provide a playable link for this stream.');
      }
    } catch (error) {
      console.error('handlePlay error:', error);
      Alert.alert('Playback Error', error?.message || 'An unexpected error occurred while trying to play this stream.');
    }
  };

  const handleLongPress = (stream) => setSelectedStreamDetails(stream);

  const loadMovieStreams = async (signal) => {
    try {
      setLoadingStreams(true);
      setStreams([]);
      const provider = settings?.debridProvider || '';
      const apiKey = settings?.debridApiKey || '';
      const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
      const effectiveAddons = Array.isArray(addons) ? [...addons] : [];
      (Array.isArray(inbuilt) ? inbuilt : []).forEach((ib) => {
        if (!effectiveAddons.some(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url))) {
          effectiveAddons.push(ib);
        }
      });

      if (signal?.aborted) return;

      const addStream = (newStreams) => {
        queueStreams(newStreams, signal);
      };

      let queryMeta = (meta && (meta.name || meta.title))
        ? meta
        : (item && (item.name || item.title) ? item : null);

      if (!queryMeta?.name && itemId) {
        try {
          const resolved = await fetchMetaDetail(mediaType || 'movie', itemId);
          if (resolved?.name || resolved?.title) {
            queryMeta = resolved;
            setMeta(resolved);
          }
        } catch (_) {}
      }

      if (!queryMeta) {
        queryMeta = { name: item?.name || item?.title || route.params?.title || 'Movie', id: itemId, type: 'movie' };
      }

      // Standard Stremio-compatible addon search (Torrentio, etc.)
      const searchPromise = searchAllAddons(
        effectiveAddons, 'movie', itemId,
        null, null, provider, apiKey, addStream, signal
      );

      // Site scraper providers
      let scrapersPromise = Promise.resolve([]);
      if (!signal?.aborted) {
        scrapersPromise = extensionManager.getStreamLinks(queryMeta, 'movie', null, null, signal, addStream)
          .catch(err => {
            console.warn('[MovieDetailsScreen] Provider search error:', err?.message || err);
            return [];
          });
      }

      await Promise.allSettled([searchPromise, scrapersPromise]);
    } catch (e) {
      console.warn('loadMovieStreams error', e?.message || e);
    } finally {
      if (!signal?.aborted) {
        setLoadingStreams(false);
      }
    }
  };

  const genres = (meta.genres || meta.genre || []).slice(0, 4);

  const htmlSource = trailerId ? `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <style>
        body, html { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background-color: #000; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
        .video-container { position: relative; width: 100%; height: 100%; overflow: hidden; }
        
        /* Crop the native iframe slightly at the top and bottom to hide YouTube header/title/logo overlays */
        .player-wrapper {
          position: absolute;
          top: -70px;
          left: 0;
          width: 100%;
          height: calc(100% + 140px);
          pointer-events: none; /* Disables clicking directly on native YouTube elements */
        }
        #yt-player { width: 100%; height: 100%; border: none; }

        /* Custom overlay controls */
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
        
        /* Top bar */
        .top-bar {
          width: 100%;
          height: 50px;
        }
        
        /* Centered Play/Pause Button */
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
          background: rgba(0, 0, 0, 0.6);
          border: 1.5px solid rgba(255, 255, 255, 0.7);
          backdrop-filter: blur(4px);
          -webkit-backdrop-filter: blur(4px);
          display: flex;
          justify-content: center;
          align-items: center;
          cursor: pointer;
          box-shadow: 0 4px 12px rgba(0,0,0,0.5);
          transition: transform 0.1s ease, background-color 0.2s;
        }
        .play-pause-btn:active {
          transform: scale(0.9);
          background: rgba(0, 0, 0, 0.85);
        }
        .play-icon {
          width: 0; 
          height: 0; 
          border-top: 12px solid transparent;
          border-bottom: 12px solid transparent;
          border-left: 20px solid #fff;
          margin-left: 6px;
        }
        .pause-icon {
          display: flex;
          gap: 6px;
        }
        .pause-bar {
          width: 6px;
          height: 20px;
          background-color: #fff;
          border-radius: 2px;
        }

        /* Bottom bar */
        .bottom-bar {
          width: 100%;
          display: flex;
          justify-content: flex-end;
          align-items: center;
          padding: 16px 20px;
          box-sizing: border-box;
          background: linear-gradient(to top, rgba(0,0,0,0.7), transparent);
        }
        
        /* Redirect button styled beautifully */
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
          transition: transform 0.1s ease, background-color 0.2s;
        }
        .youtube-redirect-btn:active {
          transform: scale(0.95);
          background: #CC0000;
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

        function onPlayerReady(event) {
          event.target.playVideo();
        }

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
            if (isPlaying) {
              player.pauseVideo();
            } else {
              player.playVideo();
            }
          }
        });

        var redirectBtn = document.getElementById('redirect-btn');
        redirectBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          window.location.href = 'https://www.youtube.com/watch?v=${trailerId}';
        });

        var overlay = document.getElementById('controls-overlay');
        overlay.addEventListener('click', function() {
          toggleControlsVisibility();
        });

        function toggleControlsVisibility() {
          if (overlay.style.opacity === '0') {
            showControls();
          } else {
            hideControls();
          }
        }

        function showControls() {
          overlay.style.opacity = '1';
          if (isPlaying) {
            resetControlsTimeout();
          }
        }

        function hideControls() {
          overlay.style.opacity = '0';
        }

        function resetControlsTimeout() {
          clearTimeout(controlsTimeout);
          controlsTimeout = setTimeout(function() {
            if (isPlaying) {
              hideControls();
            }
          }, 3000);
        }
      </script>
    </body>
    </html>
  ` : '';

  return (
    <View style={{ flex: 1 }}>

      <ScrollView style={[styles.container, { backgroundColor: theme.colors.background }]}>
        {/* Immersive Hero */}
        <View style={styles.heroWrap}>
          {playTrailerOnBanner && trailerId ? (
            <View style={StyleSheet.absoluteFill}>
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
                onShouldStartLoadWithRequest={(request) => {
                  const url = request.url;
                  // Allow loading of initial document and embed resources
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
                  // Intercept links to open in external YouTube app/browser
                  if (url.includes('youtube.com') || url.includes('youtu.be') || url.includes('youtube-nocookie.com')) {
                    void openYouTubeLink(url, trailerId);
                    return false;
                  }
                  return true;
                }}
              />
              <TouchableOpacity
                style={styles.bannerCloseBtn}
                onPress={() => setPlayTrailerOnBanner(false)}
              >
                <Ionicons name="close" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {(() => {
                const imdbId = meta?.id || meta?.imdb_id || item?.id || item?.imdb_id;
                const cleanImdbId = imdbId ? imdbId.split(':')[0] : null;
                const rawBg = meta.background || (cleanImdbId && /^tt\d+/.test(cleanImdbId) ? `https://images.metahub.space/background/medium/${cleanImdbId}/img` : meta.poster);
                const secureBg = rawBg && /^http:\/\//i.test(rawBg) ? rawBg.replace(/^http:\/\//i, 'https://') : rawBg;
                if (!isTransitionFinished || !secureBg || heroImgError) {
                  return (
                    <View style={[styles.heroImage, { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.cardBackgroundAlt || '#1A2232' }]}>
                      <Ionicons name="film-outline" size={48} color="#4A4A5A" style={{ opacity: 0.8 }} />
                      <Text style={{ color: theme.colors.textSecondary, marginTop: 8, fontWeight: '600', fontSize: 14 }}>{meta.name}</Text>
                    </View>
                  );
                }
                return (
                  <Image
                    source={{ uri: secureBg }}
                    style={[styles.heroImage, { backgroundColor: theme.colors.cardBackgroundAlt }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={300}
                    onError={() => setHeroImgError(true)}
                  />
                );
              })()}
              <LinearGradient colors={theme.colors.heroGradient} style={styles.heroGradient} />

              {/* Centered Play Button Overlay */}
              {trailerId ? (
                <TouchableOpacity
                  style={styles.bannerPlayBtn}
                  activeOpacity={0.8}
                  onPress={() => setPlayTrailerOnBanner(true)}
                >
                  <View style={styles.bannerPlayIconCircle}>
                    <Ionicons name="play" size={28} color="#fff" style={{ marginLeft: 4 }} />
                  </View>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>

        <View style={styles.content}>
          {/* Title + Meta Row */}
          {(() => {
            const imdbId = meta?.id || meta?.imdb_id || item?.id || item?.imdb_id;
            const cleanImdbId = imdbId ? imdbId.split(':')[0] : null;
            const logoUrl = meta.logo || (cleanImdbId && /^tt\d+/.test(cleanImdbId) ? `https://images.metahub.space/logo/medium/${cleanImdbId}/img` : null);
            const secureLogo = logoUrl && /^http:\/\//i.test(logoUrl) ? logoUrl.replace(/^http:\/\//i, 'https://') : logoUrl;

            if (secureLogo && !logoImgError) {
              return (
                <Image
                  source={{ uri: secureLogo }}
                  style={styles.titleLogo}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  transition={200}
                  onError={() => setLogoImgError(true)}
                />
              );
            }
            return <Text style={[styles.title, { color: theme.colors.text }]}>{meta.name}</Text>;
          })()}
          {!isTransitionFinished ? (
            <View style={{ paddingVertical: 80, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
            </View>
          ) : (
            <>
              <View style={styles.metaRow}>
                <View style={styles.metaLeft}>
                  {meta.runtime ? <Text style={[styles.metaItemText, { color: theme.colors.textSecondary }]}>{formatRuntime(meta.runtime)}</Text> : null}
                  {meta.runtime && meta.year ? <Text style={[styles.metaDot, { color: theme.colors.textSecondary }]}>•</Text> : null}
                  {meta.year ? <Text style={[styles.metaItemText, { color: theme.colors.textSecondary }]}>{meta.year}</Text> : null}
                  {meta.year && meta.imdbRating ? <Text style={[styles.metaDot, { color: theme.colors.textSecondary }]}>•</Text> : null}
                  {meta.imdbRating ? (
                    <View style={styles.imdbInline}>
                      <Text style={[styles.metaItemText, { color: theme.colors.textSecondary, marginRight: 6 }]}>{meta.imdbRating}</Text>
                      <View style={styles.imdbBadge}>
                        <Text style={styles.imdbText}>IMDb</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>

              {/* Quick Actions Bar */}
              <View style={styles.quickActionsRow}>
                {trailerId ? (
                  <TouchableOpacity
                    style={[styles.actionIcon, { borderColor: theme.colors.glassBorder, backgroundColor: theme.colors.glassBackground }]}
                    onPress={() => setPlayTrailerOnBanner(true)}
                  >
                    <Ionicons name="logo-youtube" size={18} color="#FF0000" />
                  </TouchableOpacity>
                ) : null}
                {mediaType === 'movie' && (
                  <TouchableOpacity
                    style={[styles.actionIcon, { borderColor: isMovieWatched ? theme.colors.gold : theme.colors.glassBorder, backgroundColor: isMovieWatched ? 'rgba(251, 191, 36, 0.15)' : theme.colors.glassBackground }]}
                    onPress={() => toggleWatched('movie')}
                  >
                    <Ionicons name={isMovieWatched ? "eye" : "eye-outline"} size={18} color={isMovieWatched ? theme.colors.gold : theme.colors.text} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.actionIcon, { borderColor: isLiked ? theme.colors.primary : theme.colors.glassBorder, backgroundColor: isLiked ? theme.colors.primaryLight : theme.colors.glassBackground }]}
                  onPress={() => toggleLikeItem(meta)}
                >
                  <Ionicons name={isLiked ? "heart" : "heart-outline"} size={18} color={isLiked ? "#ff4757" : theme.colors.text} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionIcon, { borderColor: theme.colors.glassBorder, backgroundColor: theme.colors.glassBackground }]}
                  onPress={async () => {
                    try {
                      const shareUrl = meta.imdb_id || (meta.id && String(meta.id).startsWith('tt') ? `https://www.imdb.com/title/${meta.id}` : null);
                      const shareText = `Watch "${meta.name || 'Movie'}" on Streamer!${shareUrl ? `\n${shareUrl}` : ''}`;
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

              {/* Description */}
              <Text style={[styles.plot, { color: theme.colors.textSecondary }]}>
                {meta.description || 'No description available.'}
              </Text>

              {/* Genre Pills */}
              {genres.length > 0 && (
                <View style={styles.genreRow}>
                  {genres.map((g, i) => (
                    <View key={i} style={[styles.genrePill, { backgroundColor: theme.colors.pillBackground || '#1A2232' }]}>
                      <Text style={[styles.genrePillText, { color: '#E0E0E0' }]}>{g}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Cast */}
              {meta.cast && meta.cast.length > 0 && (
                <View style={styles.crewSection}>
                  <Text style={[styles.crewTitle, { color: theme.colors.textSecondary }]}>CAST</Text>
                  <View style={styles.crewRow}>
                    {meta.cast.slice(0, 5).map((person, i) => (
                      <View key={i} style={[styles.crewPill, { backgroundColor: theme.colors.cardBackgroundAlt || '#1A2232' }]}>
                        <Text style={[styles.crewPillText, { color: '#E0E0E0' }]}>{person}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* Writer */}
              {((meta.writer && meta.writer.length > 0) || (meta.director && meta.director.length > 0)) && (
                <View style={styles.crewSection}>
                  <Text style={[styles.crewTitle, { color: theme.colors.textSecondary }]}>{meta.writer ? 'WRITER' : 'DIRECTOR'}</Text>
                  <View style={styles.crewRow}>
                    {(meta.writer || meta.director).slice(0, 3).map((person, i) => (
                      <View key={i} style={[styles.crewPill, { backgroundColor: theme.colors.cardBackgroundAlt || '#1A2232' }]}>
                        <Text style={[styles.crewPillText, { color: '#E0E0E0' }]}>{person}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* Separator */}
              <View style={[styles.separator, { backgroundColor: theme.colors.border, marginTop: 8 }]} />

              {/* Series Controls */}
              {mediaType === 'series' && (
                <View style={styles.seriesControls}>

                  {/* Horizontal Season Selector */}
                  {meta.videos && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.seasonScroll} contentContainerStyle={{ gap: 24, paddingHorizontal: 4 }}>
                      {[...new Set(meta.videos.map(v => v.season))]
                        .filter(s => s >= 0)
                        .sort((a, b) => a - b)
                        .map(s => (
                          <TouchableOpacity
                            key={`season-${s}`}
                            style={[
                              styles.seasonTab,
                              { backgroundColor: selectedSeason === s ? theme.colors.primary : theme.colors.inputBackground },
                              selectedSeason === s && {
                                shadowColor: theme.colors.primary,
                                shadowOffset: { width: 0, height: 4 },
                                shadowOpacity: 0.35,
                                shadowRadius: 8,
                                elevation: 5,
                              }
                            ]}
                            onPress={() => {
                              setSelectedSeason(s);
                              setSelectedEpisode(null);
                            }}
                          >
                            <Text style={[styles.seasonTabText, { color: selectedSeason === s ? '#fff' : theme.colors.textSecondary, fontWeight: selectedSeason === s ? '800' : '600' }]}>
                              Season {s}
                            </Text>
                          </TouchableOpacity>
                        ))}
                    </ScrollView>
                  )}

                  {/* Vertical Episode List for Selected Season */}
                  {meta.videos && (
                    <View style={styles.episodesList}>
                      {meta.videos.filter(v => v.season === selectedSeason).sort((a, b) => a.episode - b.episode).map((ep, index) => {
                        const videoId = `${ep.season}:${ep.episode}`;
                        const isWatched = watchedEpisodes[videoId];
                        const isActive = selectedEpisode === ep.episode;

                        const isUpcoming = (() => {
                          if (!ep.released) return false;
                          const relDate = new Date(ep.released);
                          return !isNaN(relDate.getTime()) && relDate.getTime() > Date.now();
                        })();

                        return (
                          <AnimatedCard
                            key={`ep-container-${ep.episode}`}
                            animation="slideUp"
                            delay={Math.min(index * 45, 450)}
                            style={[
                              styles.episodeCard,
                              {
                                backgroundColor: theme.colors.cardBackground,
                                borderColor: theme.colors.border,
                                borderWidth: 1,
                                padding: 0,
                                opacity: isUpcoming ? 0.65 : 1,
                                marginBottom: 12,
                              }
                            ]}
                            onPress={isUpcoming ? undefined : () => {
                              if (isUpcoming) return;
                              openStreams(ep.season, ep.episode);
                            }}
                            disabled={isUpcoming}
                            activeOpacity={isUpcoming ? 1 : 0.7}
                          >
                            <View style={{ flex: 1, flexDirection: 'row', padding: 10 }}>
                              <View style={[styles.epImageContainer, { backgroundColor: theme.colors.skeletonBase }]}>
                                <EpisodeImage
                                  uri={ep.thumbnail}
                                  fallbackUri={meta.poster}
                                  title={ep.name || ep.title}
                                  style={styles.epImage}
                                  theme={theme}
                                />
                              </View>
                              <View style={styles.epInfo}>
                                <View style={styles.epHeader}>
                                  <Text style={[styles.epTitle, { color: theme.colors.text }]} numberOfLines={2}>
                                    {ep.episode}. {ep.name || ep.title}
                                  </Text>
                                  {isUpcoming && (
                                    <View style={[styles.comingSoonBadge, { backgroundColor: theme.colors.gold + '25', borderColor: theme.colors.gold, borderWidth: 1 }]}>
                                      <Text style={[styles.comingSoonText, { color: theme.colors.gold }]}>Coming Soon</Text>
                                    </View>
                                  )}
                                </View>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginVertical: 4 }}>
                                  {ep.released && (
                                    <Text style={[styles.epDate, { color: theme.colors.textSecondary }]}>
                                      {isUpcoming ? 'Scheduled: ' : ''}
                                      {new Date(ep.released).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                    </Text>
                                  )}
                                  {(!isUpcoming && ep.released && (ep.runtime || meta.runtime)) && (
                                    <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>•</Text>
                                  )}
                                  {(!isUpcoming && (ep.runtime || meta.runtime)) && (
                                    <Text style={[styles.epRuntime, { color: theme.colors.textSecondary, fontSize: 12, fontWeight: '500' }]}>
                                      {ep.runtime || meta.runtime}
                                    </Text>
                                  )}
                                </View>
                                <Text style={[styles.epDesc, { color: theme.colors.textSecondary }]} numberOfLines={4}>
                                  {ep.overview || ep.description || (isUpcoming && ep.released ? `This episode is scheduled to release on ${new Date(ep.released).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.` : 'No description available')}
                                </Text>
                              </View>
                            </View>

                            {!isUpcoming && (
                              <TouchableOpacity
                                style={styles.epWatchedToggle}
                                onPress={() => toggleWatched(videoId)}
                              >
                                <Ionicons name={isWatched ? "eye" : "eye-off"} size={16} color={isWatched ? theme.colors.gold : "#fff"} />
                              </TouchableOpacity>
                            )}
                          </AnimatedCard>
                        );
                      })}
                    </View>
                  )}

                </View>
              )}

              {/* Big Play Button for Movies removed: inline sources are shown below */}

              {mediaType !== 'series' && (
                <InlineStreamList
                  meta={meta}
                  streams={streams}
                  loadingStreams={loadingStreams}
                  navigation={navigation}
                  addDownload={addDownload}
                  settings={settings}
                />
              )}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  heroWrap: { width: '100%', height: HERO_HEIGHT, position: 'relative' },
  heroImage: { width: '100%', height: '100%' },
  heroGradient: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '70%' },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 100 },
  titleLogo: { width: 220, height: 80, resizeMode: 'contain', alignSelf: 'flex-start', marginBottom: 12 },
  title: { fontSize: 30, fontWeight: '800', marginBottom: 12, letterSpacing: -0.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' },
  metaLeft: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  metaItemText: { fontSize: 14, fontWeight: '600' },
  metaDot: { fontSize: 16, marginHorizontal: 8, fontWeight: '800' },
  imdbInline: { flexDirection: 'row', alignItems: 'center' },
  imdbBadge: { backgroundColor: '#FFD700', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  imdbText: { color: '#000', fontSize: 11, fontWeight: '800' },
  quickActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  plot: { fontSize: 15, lineHeight: 24, marginBottom: 16 },
  genreRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  genrePill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  genrePillText: { fontSize: 13, fontWeight: '600' },
  crewSection: { marginBottom: 16 },
  crewTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  crewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  crewPill: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  crewPillText: { fontSize: 13, fontWeight: '500' },
  separator: { height: 1, marginBottom: 24 },

  seriesControls: { marginBottom: 20 },
  seasonScroll: { marginBottom: 20, borderBottomWidth: 1, borderBottomColor: 'rgba(148,163,184,0.1)', paddingBottom: 16 },
  seasonTab: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 999 },
  seasonTabActive: { backgroundColor: '#2563EB' },
  seasonTabText: { fontSize: 15, fontWeight: '600' },

  episodesList: { gap: 20 },
  episodeCard: { flexDirection: 'row', borderRadius: 16, padding: 10, overflow: 'hidden' },
  epImageContainer: { width: 130, height: 78, borderRadius: 12, overflow: 'hidden', position: 'relative' },
  epImage: { width: '100%', height: '100%' },
  watchedToggle: { position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6, padding: 6 },
  epWatchedToggle: { position: 'absolute', top: 14, left: 108, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6, padding: 6 },
  epInfo: { flex: 1, marginLeft: 14, justifyContent: 'center' },
  epHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 },
  epTitle: { fontSize: 15, fontWeight: '700', flex: 1, marginRight: 8 },
  epDate: { fontSize: 12, fontWeight: '500' },
  epDesc: { fontSize: 12, lineHeight: 18 },
  moviePlayBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 12, marginTop: 16, gap: 10 },
  moviePlayBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  addonTab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, marginRight: 10, justifyContent: 'center' },
  addonTabText: { fontWeight: '700', fontSize: 12 },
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
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 6,
  },
  bannerCloseBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  comingSoonBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 8,
  },
  comingSoonText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  epRuntime: {
    fontSize: 12,
  },
});

export default MovieDetailsScreen;
