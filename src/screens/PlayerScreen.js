/**
 * PlayerScreen - VLC-only Video Player (Robust Edition)
 *
 * Full-featured video player built exclusively on react-native-vlc-media-player:
 * - Playback controls (play/pause, seek +/-10s, speed, quality)
 * - Gesture controls (swipe for brightness/volume, double-tap seek, tap to toggle controls)
 * - Audio track selection (embedded + URL-based)
 * - External player support (VLC, MX Player)
 * - Screen orientation and brightness management
 * - Settings modal (speed, content fit, resolution label, audio, captions)
 * - Screen lock to prevent accidental taps
 * - Continue-watching position persistence
 * - Gateway session management for torrent streams
 *
 * Bug fixes applied:
 *  [1] errorDebounceRef now cleared on unmount â€” prevents setState on dead component
 *  [2] onVlcError uses longer debounce (20s) when stream was already playing â€” stops
 *      false error cards during normal mid-play rebuffers / HLS segment re-fetches
 *  [3] onVlcBuffer cancels the error debounce â€” buffering proves VLC is still alive
 *  [4] retryPlayback fully resets seek/position refs â€” prevents seek desync after retry
 *  [5] AppState backgrounding clears the error debounce â€” no phantom error on resume
 *  [6] seekTimeoutRef cleared on unmount â€” plugged last remaining timer leak
 *  [7] onVlcLoad also cancels any pending error debounce â€” handles fast errorâ†’load sequences
 *  [8] Stale-error guard: once errorMsg is set, a late progress event now auto-clears it
 *      so a self-recovering stream dismisses the error card without a manual retry
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    AppState,
    Dimensions,
    Easing,
    InteractionManager,
    Linking,
    Modal,
    BackHandler,
    Platform,
    PanResponder,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TVEventHandler,
    Vibration,
    View,
    StatusBar,
    findNodeHandle,
    NativeModules,
    useWindowDimensions,
} from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import { Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import * as Brightness from 'expo-brightness';
import * as IntentLauncher from 'expo-intent-launcher';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { getSystemVolume, setSystemVolume, addVolumeListener } from '../utils/systemVolume';
import { LinearGradient } from 'expo-linear-gradient';
import ContinueWatching from '../utils/continueWatching';
import { fetchMetaDetail } from '../utils/cinemeta';
import { extensionManager } from '../utils/ExtensionManager';
import { searchAllAddons, getInbuiltAddons, fetchStreamsFromAddon } from '../utils/addons';
import { languageLabels } from '../utils/languages';
import { useDownloadApp } from '../context/DownloadContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import VideoTrimModal from '../components/VideoTrimModal';
import { getTmdbApiKey, hydrateTmdbApiKey, isTmdbKeyHydrated } from '../config/tmdb';
import { useTheme } from '../context/ThemeContext';
import {
    standardHeight,
    getPlaybackQuality,
    getQualityIconName,
    cleanServerTitle,
    pickPreferredStream,
    rankEpisodeCandidates,
} from '../utils/playbackQuality';
import styles from './player/playerStyles';
import { LiveClockHud, BottomMenuRow, ChipButton, PlayerEpisodeItem } from './player/PlayerSubComponents';
import {
    extractQualityFromText,
    GATEWAY_URL_PATTERN,
    resolvePlayableUrl,
    SEEK_STEP_S,
    parseDurationSeconds,
    QUALITY_OPTIONS,
    clamp,
    extractBaseMediaId,
    INDICATOR_HIDE_MS,
    ERROR_DEBOUNCE_MIDPLAY_MS,
    ERROR_DEBOUNCE_INITIAL_MS,
    getGatewaySessionFromUrl,
    cleanTitle,
    isLocalGatewayStreamUrl,
    isLoopbackStreamUrl,
    pauseGatewaySession,
    destroyGatewaySessionAsync,
    destroyGatewaySession,
    isSameGatewayTorrentSession,
    resumeGatewaySession,
    prepareGatewayTorrentStream,
    setFileIdxInUrl,
    CONTROL_HIDE_MS,
    SPEED_OPTIONS,
    MIN_OVERLAY_DISPLAY_MS,
    MIDPLAY_SPINNER_GRACE_MS,
    TV_PROGRESS_THROTTLE_MS,
    MOBILE_PROGRESS_THROTTLE_MS,
    BUFFERING_DEBOUNCE_MS,
    SEEK_COALESCE_DEBOUNCE_MS,
    SEEK_BUFFER_GRACE_MS,
    SEEK_SETTLE_TIMEOUT_MS,
    MINOR_BUFFER_DIP_THRESHOLD,
    GATEWAY_HOST_KEY,
    parseGatewayTarget,
    EMBEDDED_GATEWAY_HOST,
    buildGatewayTorrentUrl,
    TV_INTERACTION_DEBOUNCE_MS,
    CONTENT_FIT_LABELS,
    DOUBLE_TAP_WINDOW_MS,
    DOUBLE_TAP_DELAY_MS,
    EXTERNAL_PLAYER_PACKAGES,
    formatBytes,
    findTorrentFileForEpisode,
    buildVlcInitOptions,
    formatTime,
    evaluateSeekArrival,
    shouldShowMidPlayBuffering,
    shouldSuppressStallRecovery,
    NO_VLC_RETRY_STATE,
    markVlcStreamLoaded,
    decideVlcPlaybackRecovery,
    canSeekPlaybackStream,
    computeVlcSeekRatio,
    INITIAL_PROXY_FALLBACK_MS,
    getInitialConnectTimeoutMs,
    shouldTriggerInitialConnectTimeout,
    evaluateStallRecoveryAction,
} from './player/playerHelpers';
import { SUBTITLE_LANGUAGES } from '../utils/subtitleSearch';
import { useSleepTimer } from './player/useSleepTimer';
import { usePlayerTracks } from './player/usePlayerTracks';
import { useVideoSettings } from './player/useVideoSettings';
import { useGatewayDeepScan } from './player/useGatewayDeepScan';
import {
    SLEEP_EXTEND_MINUTES,
    formatSleepPill,
} from './player/sleepTimer';
import {
    AUTO_NEXT_COUNTDOWN_SECONDS,
    findCurrentEpisodeIndex,
    getNextEpisodeItem,
    isSeekAwayFromEnd,
    normalizeAndSortEpisodes,
    normalizeEpisodeTransitionInput,
    shouldShowManualNextButton,
    shouldPrefetchNextEpisode,
} from './player/nextEpisodeHelpers';
import { registerProxiedStream, unregisterProxiedStream, isLocalProxyUrl } from '../utils/localStreamProxy';
import AnimatedSheetModal from '../components/AnimatedSheetModal';

// --- VLC Player ----------------------------------------------------------------
let VlcPlayer = null;
try {
    const vlcMod = require('react-native-vlc-media-player');
    VlcPlayer = vlcMod.default || vlcMod.VLCPlayer || vlcMod;
} catch (_) {
    VlcPlayer = null;
}

// --- Constants, helpers, sub-components & styles live in ./player/ ------------

// --- Main PlayerScreen --------------------------------------------------------
/** Resolve active startTime override without reading a previously consumed initial route param. */
function resolveExplicitStartTime(explicitOverride, isConsumed, routeStartTime, propStartTime) {
    if (explicitOverride !== null && explicitOverride !== undefined) {
        return Number(explicitOverride);
    }
    if (isConsumed) return undefined;
    if (routeStartTime !== undefined && routeStartTime !== null) {
        return Number(routeStartTime);
    }
    return propStartTime !== undefined && propStartTime !== null ? Number(propStartTime) : undefined;
}

export default function PlayerScreen() {
    const navigation = useNavigation();
    const route = useRoute();
    const insets = useSafeAreaInsets();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const isPortrait = windowWidth < windowHeight;
    const availableControlsWidth = isPortrait ? windowWidth : Math.max(windowWidth, windowHeight);
    const isFitOnBar = availableControlsWidth >= 460;
    const isSpeedOnBar = availableControlsWidth >= 560;
    const isPipOnBar = availableControlsWidth >= 670;
    const isSnapshotOnBar = availableControlsWidth >= 780;
    const isFilesOnBar = availableControlsWidth >= 880;
    const { setIsPlayerActive, settings, addClipDownload, addons } = useDownloadApp();
    // Hoisted core refs to avoid temporal-dead-zone reads if early effects/callbacks invoke them.
    const isMountedRef = useRef(true);
    const vlcPlayerRef = useRef(null);
    const autoNextIntervalRef = useRef(null);
    const autoNextCancelRef = useRef(null);
    const [isResolvingNextEp, setIsResolvingNextEp] = useState(false);
    const isResolvingNextEpRef = useRef(false);
    const initialStartTimeParam = route.params?.startTime;
    const explicitStartTimeRef = useRef(
        initialStartTimeParam !== undefined && initialStartTimeParam !== null && Number.isFinite(Number(initialStartTimeParam))
            ? Number(initialStartTimeParam)
            : null
    );
    const explicitStartConsumedRef = useRef(false);
    const prevRouteStartTimeParamRef = useRef(initialStartTimeParam);
    if (prevRouteStartTimeParamRef.current !== route.params?.startTime) {
        prevRouteStartTimeParamRef.current = route.params?.startTime;
        const nextStartParam = route.params?.startTime;
        explicitStartTimeRef.current =
            nextStartParam !== undefined && nextStartParam !== null && Number.isFinite(Number(nextStartParam))
                ? Number(nextStartParam)
                : null;
        explicitStartConsumedRef.current = false;
    }
    // Accent-aware player skin: the loading intro, spinners and highlights
    // follow the accent chosen in Settings instead of a hardcoded violet.
    const { theme: playerTheme } = useTheme();
    const accentColor = playerTheme?.colors?.primary || '#3B82F6';
    const rawUrl = route.params?.url || '';
    const url = rawUrl && typeof rawUrl === 'string' && rawUrl.includes(':8888') ? rawUrl.replace(':8888', ':3045') : rawUrl;
    const {
        title,
        poster,
        background,
        startTime,
        id,
        languages,
        languageUrls,
        mediaTitle,
        season,
        episode,
        mediaType,
        meta,
        availableStreams = [],
    } = route.params || {};

    const initialQuality = useMemo(() => {
        return route.params?.quality
            || route.params?.stream?.quality
            || route.params?.selectedStream?.quality
            || extractQualityFromText(title || route.params?.title)
            || extractQualityFromText(mediaTitle || route.params?.mediaTitle)
            || 'Auto';
    }, [route.params, title, mediaTitle]);

    const [selectedQuality, setSelectedQuality] = useState(initialQuality);
    const [streamsList, setStreamsList] = useState(availableStreams || []);
    const streamsListRef = useRef(streamsList);
    streamsListRef.current = streamsList;
    const [activeStreamUrl, setActiveStreamUrl] = useState(url || '');
    const [activeHeaders, setActiveHeaders] = useState(route.params?.headers || null);
    const prevRouteUrlRef = useRef(url || '');

    useEffect(() => {
        const nextRouteUrl = url || '';
        if (nextRouteUrl !== prevRouteUrlRef.current) {
            prevRouteUrlRef.current = nextRouteUrl;
            if (!isResolvingNextEpRef.current && nextRouteUrl) {
                setActiveStreamUrl(nextRouteUrl);
            }
        }
        let cancelled = false;
        if (url && GATEWAY_URL_PATTERN.test(url) && !isResolvingNextEpRef.current) {
            void resolvePlayableUrl(url).then((resolved) => {
                if (cancelled || isResolvingNextEpRef.current || prevRouteUrlRef.current !== url) return;
                if (resolved && resolved !== url) {
                    const livePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
                    if (livePos > 2) {
                        savedPositionRef.current = livePos;
                        explicitStartTimeRef.current = livePos;
                        explicitStartConsumedRef.current = false;
                        initialSeekDoneRef.current = false;
                    }
                    prevRouteUrlRef.current = resolved;
                    setActiveStreamUrl(resolved);
                }
            });
        }
        return () => {
            cancelled = true;
        };
    }, [url]);

    // Background hydration moved below isLocalFile / safeUrlRef declaration so
    // local/offline files never trigger remote provider/addon queries and the
    // dependency array reads initialized values without TDZ.

    // Streams modal redirect: servers are unified into qualityMenuOpen tabbed sheet
    const setStreamsModalOpen = useCallback((v) => {
        if (v) {
            setSourceMenuTab('servers');
            setQualityMenuOpen(true);
        }
    }, []);
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const [episodesModalOpen, setEpisodesModalOpen] = useState(false);
    const [trimModalOpen, setTrimModalOpen] = useState(false);
    // TRIM FIX: plain state is stale inside the AppState listener closure
    // (it captures the value from when playback started, not "now"), so a
    // ref mirrors the flag for imperative checks.
    const trimModalOpenRef = useRef(false);
    const handleTrimModalVisibleChange = useCallback((open) => {
        setTrimModalOpen(open);
        trimModalOpenRef.current = Boolean(open);
    }, []);
    const [trimActive, setTrimActive] = useState(false);
    const trimActiveRef = useRef(false);
    const handleTrimStateChange = useCallback((active) => {
        trimActiveRef.current = Boolean(active);
        setTrimActive(Boolean(active));
    }, []);

    const [selectedStreamIndex, setSelectedStreamIndex] = useState(() => {
        if (!Array.isArray(availableStreams) || availableStreams.length === 0) return 0;
        const activeUrlNow = url || '';
        if (activeUrlNow) {
            const urlIdx = availableStreams.findIndex((s) => s && (s.url === activeUrlNow || s.link === activeUrlNow));
            if (urlIdx >= 0) return urlIdx;
        }
        const pref = route.params?.selectedStream || route.params?.stream || {
            quality: route.params?.quality,
            server: route.params?.server,
            addonId: route.params?.targetAddonId,
            addonName: route.params?.targetProviderName || route.params?.targetAddonName,
        };
        const picked = pickPreferredStream(availableStreams, pref);
        const pickedIdx = picked ? availableStreams.indexOf(picked) : 0;
        return pickedIdx >= 0 ? pickedIdx : 0;
    });
    const exitNavTimerRef = useRef(null);
    const readyToPlayTimerRef = useRef(null);
    const canAutoRefreshMissingUrl = Boolean(
        route.params?.targetProvider ||
        route.params?.targetAddonId ||
        (addons && addons.length > 0) ||
        getInbuiltAddons().length > 0
    );
    const [isRefreshingStream, setIsRefreshingStream] = useState(() => !url && canAutoRefreshMissingUrl);
    const isRefreshingStreamRef = useRef(false);
    const streamRefreshRequestRef = useRef(0);
    const activeRefreshRequestIdRef = useRef(0);
    const enrichedSeasonsRef = useRef(new Set());
    // Detect if media is anime or animated (which typically have 85-90s intro songs)
    // vs regular TV/web series (which typically have 75-85s intro sequences).
    const isAnime = useMemo(() => {
        if (!meta) return false;
        const genres = Array.isArray(meta.genres)
            ? meta.genres.map(g => String(g).toLowerCase())
            : (typeof meta.genre === 'string' ? meta.genre.toLowerCase().split(/[\s,]+/) : []);
        const isAnimation = genres.some(g => g.includes('animation') || g.includes('anime'));
        const typeAnime = meta.type === 'anime' || Boolean(meta.isAnime);
        const titleOrDesc = `${meta.name || meta.title || ''} ${meta.description || ''}`.toLowerCase();
        const hasAnimeKeywords = titleOrDesc.includes('anime') || titleOrDesc.includes('myanimelist') || titleOrDesc.includes('anidb');
        return isAnimation || typeAnime || hasAnimeKeywords;
    }, [meta]);

    // Standard intro duration: 90s for anime (standard OP duration), 85s for TV/web series
    const introEndTime = useMemo(() => (isAnime ? 90 : 85), [isAnime]);
    const hasResumedPastIntro = Boolean(startTime && Number(startTime) >= introEndTime);
    const [introSkipped, setIntroSkipped] = useState(hasResumedPastIntro);
    const [canSkipMoreIntro, setCanSkipMoreIntro] = useState(false);
    const skipMoreTimerRef = useRef(null);

    // Dynamic cumulative double-tap seek seconds tracking
    const [doubleTapAmount, setDoubleTapAmount] = useState(SEEK_STEP_S);
    const doubleTapAmountRef = useRef(SEEK_STEP_S);

    useEffect(() => {
        return () => {
            if (skipMoreTimerRef.current) {
                clearTimeout(skipMoreTimerRef.current);
            }
        };
    }, []);
    const [currentSeason, setCurrentSeason] = useState(season !== undefined ? Number(season) : 1);
    const [currentEpisode, setCurrentEpisode] = useState(episode !== undefined ? Number(episode) : 1);
    // Keep internal season/episode in sync when the route params change (e.g.
    // the Player screen is reused for another episode). Only reacts to prop
    // changes so it never fights the internal next-episode switch state.
    const prevRouteSeasonEpisodeRef = useRef({ season, episode });
    useEffect(() => {
        const prev = prevRouteSeasonEpisodeRef.current;
        if (prev.season === season && prev.episode === episode) return;
        prevRouteSeasonEpisodeRef.current = { season, episode };
        const propSeason = season !== undefined && season !== null ? Number(season) : null;
        const propEpisode = episode !== undefined && episode !== null ? Number(episode) : null;
        if (Number.isFinite(propSeason)) setCurrentSeason(propSeason);
        if (Number.isFinite(propEpisode)) setCurrentEpisode(propEpisode);
    }, [season, episode]);
    const initialEpisodes = useMemo(() => {
        if (Array.isArray(meta?.videos) && meta.videos.length > 0) return meta.videos;
        if (Array.isArray(route.params?.episodeList) && route.params.episodeList.length > 0) return route.params.episodeList;
        if (Array.isArray(meta?.episodes) && meta.episodes.length > 0) return meta.episodes;
        return [];
    }, [meta?.videos, meta?.episodes, route.params?.episodeList]);

    const [episodesList, setEpisodesList] = useState(initialEpisodes);

    // Sync when meta or route.params updates with videos
    useEffect(() => {
        if (Array.isArray(meta?.videos) && meta.videos.length > 0) {
            setEpisodesList(meta.videos);
        } else if (Array.isArray(route.params?.episodeList) && route.params.episodeList.length > 0) {
            setEpisodesList(route.params.episodeList);
        }
    }, [meta?.videos, route.params?.episodeList]);

    const isSeries = mediaType === 'series' || (season !== undefined && episode !== undefined) || meta?.type === 'series';
    const [episodesLoading, setEpisodesLoading] = useState(false);
    const [episodesLoadError, setEpisodesLoadError] = useState(false);

    // Fetch full series episode list if not passed in navigation params or only 1 episode seeded
    const episodesFetchAttemptedRef = useRef(new Set());
    const loadSeriesEpisodes = useCallback(async () => {
        const rawSeriesId = meta?.imdb_id || meta?.imdbId || (id && String(id).startsWith('tt') ? id : null) || id || meta?.id;
        if (!rawSeriesId) return;
        const seriesId = extractBaseMediaId(rawSeriesId);
        episodesFetchAttemptedRef.current.add(seriesId);
        setEpisodesLoading(true);
        setEpisodesLoadError(false);
        try {
            const res = await fetchMetaDetail('series', seriesId);
            if (!isMountedRef.current) return;
            if (res?.videos && Array.isArray(res.videos) && res.videos.length > 0) {
                setEpisodesList((prev) => (Array.isArray(prev) && prev.length >= res.videos.length ? prev : res.videos));
            } else {
                setEpisodesLoadError(true);
            }
        } catch (_) {
            if (isMountedRef.current) setEpisodesLoadError(true);
        } finally {
            if (isMountedRef.current) setEpisodesLoading(false);
        }
    }, [id, meta?.id, meta?.imdb_id, meta?.imdbId]);

    useEffect(() => {
        const rawSeriesId = meta?.imdb_id || meta?.imdbId || (id && String(id).startsWith('tt') ? id : null) || id || meta?.id;
        const seriesKey = rawSeriesId ? extractBaseMediaId(rawSeriesId) : '';
        const hasValidEpisodes = Array.isArray(episodesList) && episodesList.length > 1;
        if (isSeries && !hasValidEpisodes && seriesKey && !episodesFetchAttemptedRef.current.has(seriesKey)) {
            episodesFetchAttemptedRef.current.add(seriesKey);
            void loadSeriesEpisodes();
        }
    }, [isSeries, id, meta?.id, meta?.imdb_id, meta?.imdbId, episodesList, loadSeriesEpisodes]);

    // Robust Episode Thumbnail Enricher:
    // If episodes are loaded but some lack still/thumbnail (e.g. Cinemeta missing stills),
    // silently query TMDB for the season episodes to populate still_path for each episode!
    useEffect(() => {
        if (!isSeries || !Array.isArray(episodesList) || episodesList.length === 0) return;
        const seasonToFetch = currentSeason || 1;
        const rawSeriesId = id || meta?.id || '';
        const enrichKey = `${rawSeriesId}:${seasonToFetch}`;
        if (enrichedSeasonsRef.current.has(enrichKey)) return;

        const missingThumbs = episodesList.some(
            ep => (ep.season ?? 1) === seasonToFetch && !ep.thumbnail && !ep.still_path && !ep.image
        );
        if (!missingThumbs) {
            enrichedSeasonsRef.current.add(enrichKey);
            return;
        }

        const tmdbNum = meta?.tmdbId || meta?.tmdb_id || (String(rawSeriesId).startsWith('tmdb:') ? String(rawSeriesId).replace('tmdb:', '') : (/^\d+$/.test(String(rawSeriesId)) ? String(rawSeriesId) : null));
        const imdbId = extractBaseMediaId(meta?.imdb_id || meta?.imdbId || (String(rawSeriesId).startsWith('tt') ? String(rawSeriesId) : ''));

        let isCancelled = false;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const enrichStills = async () => {
            try {
                if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
                const tmdbKey = getTmdbApiKey();
                if (!tmdbKey || isCancelled) return;
                let resolvedTmdbId = tmdbNum;
                if (!resolvedTmdbId && imdbId) {
                    const findRes = await fetch(
                        `https://api.tmdb.org/3/find/${imdbId}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id`,
                        controller ? { signal: controller.signal } : undefined
                    );
                    if (findRes.ok) {
                        const findData = await findRes.json();
                        resolvedTmdbId = findData?.tv_results?.[0]?.id;
                    }
                }
                if (!resolvedTmdbId || isCancelled) return;

                const sRes = await fetch(
                    `https://api.tmdb.org/3/tv/${resolvedTmdbId}/season/${seasonToFetch}?api_key=${encodeURIComponent(tmdbKey)}`,
                    controller ? { signal: controller.signal } : undefined
                );
                if (!sRes.ok || isCancelled) return;
                const sData = await sRes.json();
                if (isCancelled) return;
                enrichedSeasonsRef.current.add(enrichKey);
                if (Array.isArray(sData?.episodes) && sData.episodes.length > 0) {
                    const stillMap = new Map();
                    sData.episodes.forEach(e => {
                        if (e.episode_number && e.still_path) {
                            const clean = String(e.still_path).replace(/^\/+/, '');
                            stillMap.set(e.episode_number, `https://image.tmdb.org/t/p/w300/${clean}`);
                        }
                    });
                    if (stillMap.size > 0 && !isCancelled) {
                        setEpisodesList(prev => {
                            if (!Array.isArray(prev)) return prev;
                            let changed = false;
                            const next = prev.map(ep => {
                                const epNum = ep.episodeNumber ?? ep.episode;
                                const epS = ep.season ?? 1;
                                if (epS === seasonToFetch && stillMap.has(epNum)) {
                                    const newStill = stillMap.get(epNum);
                                    const nextThumb = ep.thumbnail || newStill;
                                    const nextStill = ep.still_path || newStill;
                                    if (nextThumb !== ep.thumbnail || nextStill !== ep.still_path) {
                                        changed = true;
                                        return {
                                            ...ep,
                                            thumbnail: nextThumb,
                                            still_path: nextStill,
                                        };
                                    }
                                }
                                return ep;
                            });
                            return changed ? next : prev;
                        });
                    }
                }
            } catch (_) {}
        };
        enrichStills();
        return () => {
            isCancelled = true;
            controller?.abort();
        };
    }, [isSeries, episodesList.length, currentSeason, id, meta?.id, meta?.tmdbId, meta?.tmdb_id, meta?.imdb_id, meta?.imdbId]);

    const sortedEpisodes = useMemo(
        () => normalizeAndSortEpisodes(episodesList, meta?.name || mediaTitle || title || ''),
        [episodesList, meta?.name, mediaTitle, title]
    );

    const availableSeasons = useMemo(() => {
        if (!Array.isArray(sortedEpisodes) || sortedEpisodes.length === 0) return [];
        const seasons = [...new Set(sortedEpisodes.map(ep => Number(ep.season ?? 1)))]
            .filter(s => !isNaN(s) && s >= 0)
            .sort((a, b) => a - b);
        return seasons;
    }, [sortedEpisodes]);

    const [selectedDrawerSeason, setSelectedDrawerSeason] = useState(() => {
        // Prefer currently-playing season, fall back to route param season, then first available, then 1
        if (currentSeason !== undefined && currentSeason !== null) return Number(currentSeason);
        if (season !== undefined && season !== null) return Number(season);
        return availableSeasons.length > 0 ? availableSeasons[0] : 1;
    });
    const seasonScrollRef = useRef(null);
    const episodeScrollRef = useRef(null);

    // Keep drawer season in sync with currently playing season or first available season
    useEffect(() => {
        if (episodesModalOpen) {
            const s = currentSeason !== undefined ? Number(currentSeason) : 1;
            if (availableSeasons.includes(s)) {
                setSelectedDrawerSeason(s);
            } else if (availableSeasons.length > 0) {
                setSelectedDrawerSeason(availableSeasons[0]);
            }
        }
    }, [episodesModalOpen, currentSeason, availableSeasons]);

    // Auto-scroll the season pill into view when drawer opens
    useEffect(() => {
        if (episodesModalOpen && availableSeasons.length > 3 && seasonScrollRef.current) {
            const seasonIdx = availableSeasons.findIndex(s => Number(s) === Number(selectedDrawerSeason));
            if (seasonIdx > 0) {
                const approxX = Math.max(0, (seasonIdx - 1) * 95);
                setTimeout(() => {
                    try {
                        seasonScrollRef.current?.scrollTo({ x: approxX, animated: true });
                    } catch (_) {}
                }, 100);
            }
        }
    }, [episodesModalOpen, selectedDrawerSeason, availableSeasons]);

    const handleSelectDrawerSeason = useCallback((s) => {
        setSelectedDrawerSeason(s);
        if (episodeScrollRef.current) {
            try {
                episodeScrollRef.current.scrollTo({ y: 0, animated: false });
            } catch (_) {}
        }
    }, []);

    const drawerEpisodes = useMemo(() => {
        if (!sortedEpisodes.length) return [];
        // Single-season non-series: show all
        if (availableSeasons.length <= 1 && !isSeries) return sortedEpisodes;
        // Multi-season OR series: always filter by selected season, never fall back to all
        const targetSeason = Number(selectedDrawerSeason ?? availableSeasons[0] ?? 1);
        const filtered = sortedEpisodes.filter(ep => Number(ep.season ?? 1) === targetSeason);
        // If filter is empty it means selectedDrawerSeason is stale — show first available season
        if (filtered.length === 0 && availableSeasons.length > 0) {
            const fallbackSeason = availableSeasons[0];
            return sortedEpisodes.filter(ep => Number(ep.season ?? 1) === Number(fallbackSeason));
        }
        return filtered;
    }, [sortedEpisodes, availableSeasons, isSeries, selectedDrawerSeason]);

    const hasEpisodes = isSeries || sortedEpisodes.length > 1;
    // Read synchronously inside the PanResponder callbacks below; kept in a ref
    // because those callbacks close over the value from the render they were
    // created in.
    const hasEpisodesRef = useRef(hasEpisodes);
    useEffect(() => {
        hasEpisodesRef.current = hasEpisodes;
    }, [hasEpisodes]);

    const currentEpIndex = useMemo(
        () => findCurrentEpisodeIndex(sortedEpisodes, currentSeason, currentEpisode, route.params?.activeEpisode || null),
        [sortedEpisodes, currentSeason, currentEpisode, route.params?.activeEpisode]
    );

    const nextEpisodeObj = useMemo(
        () => getNextEpisodeItem(sortedEpisodes, currentSeason, currentEpisode, route.params?.activeEpisode || null),
        [sortedEpisodes, currentSeason, currentEpisode, route.params?.activeEpisode]
    );

    const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
    const landscapeWidth = Math.max(screenWidth, screenHeight);
    const containerWidth = landscapeWidth * 0.85;

    const safeUrl = activeStreamUrl || '';
    const safeUrlRef = useRef(safeUrl);
    safeUrlRef.current = safeUrl;
    // FIX[9]: Local playback fast-path flag — reads explicit route param (passed by
    // CompletedScreen, LibraryScreen, HomeScreen) with a defensive URI/fileUri
    // fallback so local file:// / content:// / filesystem playback never pays
    // network-oriented buffering debounces or long initial overlay fallbacks.
    const isLocalFile = Boolean(
        (safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://'))) ||
        ((route.params?.isLocalFile || route.params?.fileUri) && !/^https?:\/\//i.test(safeUrl || ''))
    );
    const isLocalFileRef = useRef(isLocalFile);
    isLocalFileRef.current = isLocalFile;
    const localInitialBufferSkippedRef = useRef(false);
    const routeParamsRef = useRef(route.params);
    routeParamsRef.current = route.params;

    // Background hydration: if streamsList arrived empty or with only 1 stream
    // for a remote stream, proactively query provider / addons in background to
    // populate available resolutions and servers. Skipped when URL is missing
    // (missing-URL mount refresh handles it) or for local/offline files.
    const hydrateTargetProvider = route.params?.targetProvider;
    const hydrateTargetPostLink = route.params?.targetPostLink;
    const hydrateTargetPostTitle = route.params?.targetPostTitle;
    const hasSafeUrlForHydration = Boolean(safeUrl);
    useEffect(() => {
        if (!hasSafeUrlForHydration || isLocalFile || streamsList.length > 1) return undefined;
        let active = true;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const hydrateStreams = async () => {
            try {
                const paramsSnapshot = routeParamsRef.current || {};
                const targetMeta = meta || paramsSnapshot?.meta || {};
                const rawMediaId = targetMeta?.id || targetMeta?.imdbId || targetMeta?.imdb_id || id;
                const mediaId = rawMediaId ? extractBaseMediaId(rawMediaId) : id;
                const isSeriesMedia = mediaType === 'series' || (season !== undefined && episode !== undefined);
                const streamType = isSeriesMedia ? 'series' : 'movie';
                const targetS = isSeriesMedia ? (season ?? 1) : null;
                const targetE = isSeriesMedia ? (episode ?? 1) : null;
                const provider = hydrateTargetProvider;
                const postLink = hydrateTargetPostLink || null;
                const postTitle = hydrateTargetPostTitle || null;

                let fetched = [];
                if (provider && Array.isArray(extensionManager.installedProviders) && extensionManager.installedProviders.some(p => (p.value || '').toLowerCase() === String(provider).toLowerCase())) {
                    try {
                        const pStreams = await extensionManager.getStreamForProvider(
                            provider,
                            postLink,
                            {
                                ...targetMeta,
                                id: mediaId,
                                targetProvider: provider,
                                targetPostLink: postLink,
                                targetPostTitle: postTitle,
                                preferredQuality: paramsSnapshot?.quality || paramsSnapshot?.selectedStream?.quality || undefined,
                                preferredServer: paramsSnapshot?.server || paramsSnapshot?.selectedStream?.server || undefined,
                            },
                            streamType,
                            targetS,
                            targetE,
                            ctrl?.signal
                        );
                        if (Array.isArray(pStreams) && pStreams.length > 0) {
                            fetched = pStreams;
                        }
                    } catch (_) {}
                }
                if (fetched.length === 0 && active) {
                    try {
                        const storedAddonsStr = await AsyncStorage.getItem('@adm_addons_v1');
                        const storedAddons = storedAddonsStr ? JSON.parse(storedAddonsStr) : [];
                        const effective = [...(Array.isArray(addons) && addons.length > 0 ? addons : storedAddons), ...getInbuiltAddons()];
                        if (effective.length > 0 && active) {
                            const t = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
                            const aStreams = await searchAllAddons(effective, streamType, mediaId, targetS, targetE, null, ctrl?.signal);
                            if (t) clearTimeout(t);
                            if (Array.isArray(aStreams) && aStreams.length > 0) {
                                fetched = aStreams;
                            }
                        }
                    } catch (_) {}
                }
                if (active && Array.isArray(fetched) && fetched.length > 0) {
                    if (streamsListRef.current.length > 1) return;
                    const activeUrlNow = safeUrlRef.current || '';
                    const activeSession = activeUrlNow ? getGatewaySessionFromUrl(activeUrlNow) : null;
                    const latestParams = routeParamsRef.current || {};
                    const pref = latestParams?.selectedStream || latestParams?.stream || {
                        quality: latestParams?.quality,
                        server: latestParams?.server,
                        addonId: latestParams?.targetAddonId,
                        addonName: latestParams?.targetProviderName || latestParams?.targetAddonName,
                    };
                    let matchedIdx = activeUrlNow
                        ? fetched.findIndex((s) => {
                            if (!s) return false;
                            if (s.url === activeUrlNow || s.link === activeUrlNow) return true;
                            if (activeSession?.infoHash && s.infoHash && String(s.infoHash).toLowerCase() === activeSession.infoHash.toLowerCase()) {
                                if (activeSession.fileIdx !== null && activeSession.fileIdx !== undefined && s.fileIdx !== undefined && s.fileIdx !== null) {
                                    return Number(s.fileIdx) === Number(activeSession.fileIdx);
                                }
                                return true;
                            }
                            return false;
                        })
                        : -1;
                    if (matchedIdx >= 0) setSelectedStreamIndex(matchedIdx);
                    if (matchedIdx >= 0) {
                        setStreamsList(prev => (prev.length <= 1 ? fetched : prev));
                    } else if (activeUrlNow) {
                        const existingSingle = streamsListRef.current.length === 1 ? streamsListRef.current[0] : null;
                        if (existingSingle) {
                            setSelectedStreamIndex(0);
                            setStreamsList(prev => (prev.length <= 1 ? [existingSingle, ...fetched] : prev));
                        } else {
                            setSelectedStreamIndex(-1);
                            setStreamsList(prev => (prev.length <= 1 ? fetched : prev));
                        }
                    } else {
                        const picked = pickPreferredStream(fetched, pref);
                        const pickedIdx = picked ? fetched.indexOf(picked) : 0;
                        setSelectedStreamIndex(pickedIdx >= 0 ? pickedIdx : 0);
                        setStreamsList(prev => (prev.length <= 1 ? fetched : prev));
                    }
                }
            } catch (_) {}
        };
        void hydrateStreams();
        return () => {
            active = false;
            ctrl?.abort();
        };
    }, [hasSafeUrlForHydration, isLocalFile, streamsList.length, id, mediaType, season, episode, meta, addons, hydrateTargetProvider, hydrateTargetPostLink, hydrateTargetPostTitle]);
    // Stable content key for episodes without an external id — the media
    // title (movie/series name) instead of a generic 'series' constant that
    // collided across every series without an id.
    const contentSlug = String(mediaTitle || title || '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const baseMediaId = id ? extractBaseMediaId(id) : (contentSlug || 'series');
    const episodeKey = isSeries && currentSeason !== undefined && currentEpisode !== undefined
        ? `${baseMediaId}:s${currentSeason}:e${currentEpisode}`
        : `${baseMediaId}:${contentSlug || title || 'item'}`;
    const routeId = isSeries && currentSeason !== undefined && currentEpisode !== undefined
        ? `${baseMediaId}:${currentSeason}:${currentEpisode}`
        : (id ? extractBaseMediaId(id) : (safeUrl + '::' + (title || '')));
    const routeIdRef = useRef(routeId);
    routeIdRef.current = routeId;
    const isSeriesRef = useRef(isSeries);
    isSeriesRef.current = isSeries;
    const currentSeasonRef = useRef(currentSeason);
    currentSeasonRef.current = currentSeason;
    const currentEpisodeRef = useRef(currentEpisode);
    currentEpisodeRef.current = currentEpisode;
    const exitProgressPersistedRef = useRef(false);

    const imdbId = useMemo(() => {
        if (!id) return null;
        return extractBaseMediaId(id);
    }, [id]);

    const finalBackground = useMemo(() => {
        if (background && background.trim() !== '') {
            return background;
        }
        if (imdbId && /^tt\d+/.test(imdbId)) {
            return `https://images.metahub.space/background/medium/${imdbId}/img`;
        }
        return poster || '';
    }, [background, poster, imdbId]);

    const currentFileIdx = useMemo(() => {
        const match = safeUrl.match(/[?&]fileIdx=(\d+)/i);
        return match ? parseInt(match[1], 10) : 0;
    }, [safeUrl]);

    // Playback state
    const [isPlaying, setIsPlaying] = useState(true);
    const isPlayingRef = useRef(isPlaying);
    isPlayingRef.current = isPlaying;
    const [isBuffering, setIsBuffering] = useState(true);
    const bufferingTimerRef = useRef(null);
    const lastBufferRateRef = useRef(100);
    const lastBufferEventMsRef = useRef(0);
    const stallBufferHighWaterRef = useRef(0);
    const playbackRetryRef = useRef(NO_VLC_RETRY_STATE);
    // SEEK FIX: mirrors of buffering state readable synchronously inside VLC
    // callbacks, used by the liveness-driven spinner dismissal in onVlcProgress.
    const isBufferingRef = useRef(true);
    const liveProgressStreakRef = useRef(0);
    useEffect(() => {
        isBufferingRef.current = isBuffering;
    }, [isBuffering]);

    // Keep-awake while actively playing (deactivated on pause and unmount)
    useEffect(() => {
        if (isPlaying) {
            activateKeepAwakeAsync('streamer-player').catch(() => {});
        } else {
            deactivateKeepAwake('streamer-player').catch(() => {});
        }
    }, [isPlaying]);

    useEffect(() => () => {
        deactivateKeepAwake('streamer-player').catch(() => {});
    }, []);

    const [titleLayoutWidth, setTitleLayoutWidth] = useState(0);
    const [loadProgress, setLoadProgress] = useState(0);
    const [torrentStats, setTorrentStats] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');
    const errorMsgRef = useRef('');
    const [duration, setDuration] = useState(0);
    const durationRef = useRef(duration);
    durationRef.current = duration;
    const [currentTime, setCurrentTime] = useState(0);
    const currentTimeRef = useRef(currentTime);
    currentTimeRef.current = currentTime;
    const [savedPosition, setSavedPosition] = useState(0);
    const [, setSavedDuration] = useState(0);
    const savedPositionRef = useRef(startTime && Number(startTime) > 0 ? Number(startTime) : 0);
    const savedDurationRef = useRef(0);
    const vlcDurationRef = useRef(0);
    const vlcNativeDurationRef = useRef(0);
    const isVlcSeekableRef = useRef(true);
    const lastSeekBlockedToastMsRef = useRef(0);
    const progressTicksRef = useRef(0);

    const resolveMetaDurationSeconds = useCallback(() => {
        const currentEp = currentEpIndex >= 0 && sortedEpisodes[currentEpIndex] ? sortedEpisodes[currentEpIndex] : null;
        const rawEpDur = currentEp?.runtime || currentEp?.duration;
        const rawMetaVal = rawEpDur ||
            route.params?.meta?.runtime ||
            route.params?.meta?.duration ||
            route.params?.duration ||
            route.params?.stream?.duration;
        const durationIsMinutes = Boolean(
            currentEp?.runtime ||
            (!rawEpDur && route.params?.meta?.runtime)
        );
        return parseDurationSeconds(rawMetaVal, { durationIsMinutes });
    }, [route.params, currentEpIndex, sortedEpisodes]);

    // Resolves accurate duration across VLC native reports, React state, continue watching,
    // and route metadata (vital for progressive / download-only streams whose VLC duration
    // header may be delayed or omitted by servers).
    const getEffectiveDuration = useCallback(() => {
        const metaDur = resolveMetaDurationSeconds();

        // If VLC duration is known and is valid (>= 300s, or metaDur is unavailable), trust VLC's exact stream length
        if (vlcDurationRef.current >= 300 || (metaDur <= 0 && vlcDurationRef.current > 0)) {
            return vlcDurationRef.current;
        }
        // Trust real native VLC duration once loaded even for < 5m videos so metadata runtime never locks short clips
        if (vlcNativeDurationRef.current > 0) {
            return vlcNativeDurationRef.current;
        }
        // If metadata runtime is available (e.g. 45 min episode), prioritize it over an incomplete/partial VLC duration (< 300s)
        if (metaDur > 0) {
            return metaDur;
        }
        if (vlcDurationRef.current > 0) return vlcDurationRef.current;
        if (duration > 0) return duration;
        if (savedDurationRef.current > 0) return savedDurationRef.current;
        return 0;
    }, [duration, resolveMetaDurationSeconds]);

    const getEffectiveDurationRef = useRef(getEffectiveDuration);
    useEffect(() => {
        getEffectiveDurationRef.current = getEffectiveDuration;
    }, [getEffectiveDuration]);

    // Seed display duration from metadata / runtime for download-only or progressive streams
    // without polluting vlcDurationRef (which represents real VLC-reported duration).
    useEffect(() => {
        const fallbackDur = resolveMetaDurationSeconds();
        if (fallbackDur > 0 && vlcNativeDurationRef.current <= 0 && durationRef.current <= 0) {
            setDuration(fallbackDur);
        }
    }, [resolveMetaDurationSeconds]);

    const initialSeekDoneRef = useRef(false);
    const pendingResumeTargetRef = useRef(0);
    const resumeSeekAttemptsRef = useRef(0);
    const lastResumeSeekMsRef = useRef(0);
    const backgroundGraceTimerRef = useRef(null);
    const wasPlayingBeforeBackgroundRef = useRef(true);
    const [activeVideoHeight, setActiveVideoHeight] = useState(0);
    const [activeVideoSize, setActiveVideoSize] = useState({ width: 0, height: 0 });
    const [muted] = useState(false);
    const [volume, setVolumeState] = useState(1);

    // UI state
    const [isControlsVisible, setIsControlsVisible] = useState(true);
    const [isLocked, setIsLocked] = useState(false);
    const isLockedRef = useRef(false);
    isLockedRef.current = isLocked;
    const isControlsVisibleRef = useRef(true);
    useEffect(() => {
        isControlsVisibleRef.current = isControlsVisible;
        if (isControlsVisible) {
            if (seekPositionRef.current > 0) {
                setCurrentTime(seekPositionRef.current);
            }
        }
    }, [isControlsVisible]);

    // Next-episode teaser near the end of an episode. Declared AFTER the
    // duration/currentTime/isLocked state hooks above — reading them any
    // earlier is a temporal-dead-zone ReferenceError that crashes the screen
    // for every series.
    // Auto-next countdown state + duration live here too: `shouldShowNextEpCard`
    // below reads them during render, so declaring them later would be a TDZ crash.
    const AUTO_NEXT_SECONDS = AUTO_NEXT_COUNTDOWN_SECONDS;
    const [autoNextCountdown, setAutoNextCountdown] = useState(null);
    const effectiveDuration = getEffectiveDuration();
    const showNextEpOverlay = Boolean(
        nextEpisodeObj &&
        effectiveDuration >= 300 &&
        currentTime >= 240 &&
        (((effectiveDuration - currentTime) <= 75 && (currentTime / effectiveDuration >= 0.88)) || (currentTime / effectiveDuration >= 0.95)) &&
        !isLocked
    );
    const showManualNextOnBar = shouldShowManualNextButton({
        hasNextEpisode: Boolean(nextEpisodeObj),
        hasProgress: progressTicksRef.current > 0 || currentTime > 0,
        position: currentTime,
        duration: effectiveDuration,
    });
    const [dismissedNextEpKey, setDismissedNextEpKey] = useState(null);
    const dismissedNextEpKeyRef = useRef(null);
    const nextEpKey = useMemo(() => {
        if (!nextEpisodeObj) return null;
        const s = nextEpisodeObj.season ?? currentSeason ?? 1;
        const e = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        return `S${s}:E${e}`;
    }, [nextEpisodeObj, currentSeason, currentEpisode]);
    const isNextEpDismissed = Boolean(nextEpKey && dismissedNextEpKey === nextEpKey);
    const handleDismissNextEp = useCallback(() => {
        if (nextEpKey) {
            dismissedNextEpKeyRef.current = nextEpKey;
            setDismissedNextEpKey(nextEpKey);
        }
        if (autoNextCancelRef.current) autoNextCancelRef.current();
    }, [nextEpKey]);

    const shouldShowNextEpCard = Boolean(
        nextEpisodeObj &&
        (showNextEpOverlay || autoNextCountdown !== null) &&
        !isLocked &&
        !isNextEpDismissed &&
        !isResolvingNextEp
    );
    const nextSeasonNum = nextEpisodeObj?.season ?? currentSeason ?? 1;
    const nextEpisodeNum = nextEpisodeObj?.episodeNumber ?? nextEpisodeObj?.episode ?? (currentEpisode + 1);
    const nextEpTitle = nextEpisodeObj?.title || nextEpisodeObj?.name || (`Episode ${nextEpisodeNum}`);
    const nextEpThumb = nextEpisodeObj?.thumbnail || nextEpisodeObj?.poster || nextEpisodeObj?.image || (nextEpisodeObj?.still_path ? `https://image.tmdb.org/t/p/w300${nextEpisodeObj.still_path}` : null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [audioMenuOpen, setAudioMenuOpen] = useState(false);
    const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
    const [sourceMenuTab, setSourceMenuTab] = useState('quality');
    const [qualityIndex, setQualityIndex] = useState(() => (QUALITY_OPTIONS.indexOf(initialQuality) !== -1 ? QUALITY_OPTIONS.indexOf(initialQuality) : 0));
    // Tap-to-toggle: 'elapsed' shows currentTime; 'remaining' shows duration - currentTime.
    const [timeMode, setTimeMode] = useState('elapsed');
    const showQuickToastRef = useRef(null);
    const showQuickToastProxy = useCallback((msg, icon) => showQuickToastRef.current?.(msg, icon), []);
    const resetZoomRef = useRef(null);
    const onBeforeContentFitChangeProxy = useCallback(() => resetZoomRef.current?.(), []);
    const {
        contentFit,
        contentFitRestorePosRef,
        cycleContentFit: cycleContentFitInternal,
        speedIndex,
        setSpeedIndex,
        speedIndexRef,
        isRepeat,
        toggleRepeat,
    } = useVideoSettings({
        initialContentFit: 'cover',
        initialSpeedIndex: 2,
        showQuickToast: showQuickToastProxy,
        onBeforeContentFitChange: onBeforeContentFitChangeProxy,
    });
    const {
        externalSubtitleUri,
        externalSubtitleName,
        selectedTextTrack,
        subtitleMenuOpen,
        setSubtitleMenuOpen,
        availableTextTracks,
        pickExternalSubtitle,
        clearExternalSubtitle,
        disableSubtitles,
        selectEmbeddedSubtitleTrack,
        resetSubtitles,
        onlineSubOpen,
        setOnlineSubOpen,
        onlineSubQuery,
        setOnlineSubQuery,
        onlineSubLang,
        setOnlineSubLang,
        onlineSubResults,
        onlineSubLoading,
        onlineSubError,
        downloadingSubId,
        runOnlineSubtitleSearch,
        applyOnlineSubtitle,
        openOnlineSubtitleSearch,
        preferredAudioLangRef,
        selectedVlcAudioTrack,
        setSelectedVlcAudioTrack,
        vlcAudioTrackProp,
        availableAudioTracks,
        selectedAudioIndex,
        setSelectedAudioIndex,
        audioLanguages,
        audioUrl,
        rememberAudioTrack,
        selectDefaultAudioTrack,
        syncLoadedTracks,
        resetTracksForStreamSwitch,
    } = usePlayerTracks({
        imdbId,
        defaultQuery: mediaTitle || cleanTitle(title) || '',
        isSeries,
        season: currentSeason,
        episode: currentEpisode,
        audioLanguageSetting: settings?.audioLanguage,
        languages,
        languageUrls,
        safeUrl,
        showQuickToast: showQuickToastProxy,
    });
    // Long-press the centre play/pause button to temporarily play at 2x.
    const [isBoosting, setIsBoosting] = useState(false);
    const isBoostingRef = useRef(false);
    const boostActivatedRef = useRef(false);
    const boostTimerRef = useRef(null);
    const boostResetTimerRef = useRef(null);
    const boostRestoreIndexRef = useRef(2);
    const boostToastAnim = useRef(new Animated.Value(0)).current;
    // While locked, the screen is otherwise inert. Tapping it shows a floating
    // unlock button for 10s, then it fades. unlockHintAnim drives that fade.
    const [showUnlockHint, setShowUnlockHint] = useState(false);
    // Keeps the hint mounted while its fade-out animation plays (unmounting
    // on state alone would cut the fade after 0 frames).
    const [unlockHintMounted, setUnlockHintMounted] = useState(false);
    const unlockHintAnim = useRef(new Animated.Value(0)).current;
    const unlockHideTimerRef = useRef(null);
    // Animated opacity for the "Loading next episode" banner
    const resolvingBannerAnim = useRef(new Animated.Value(0)).current;
    const nextEpCardAnim = useRef(new Animated.Value(0)).current;
    const episodesDrawerAnim = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        if (!episodesModalOpen) return;
        episodesDrawerAnim.setValue(0);
        Animated.spring(episodesDrawerAnim, {
            toValue: 1,
            friction: 9,
            tension: 75,
            useNativeDriver: true,
        }).start();
    }, [episodesModalOpen, episodesDrawerAnim]);
    const [progressWidth, setProgressWidth] = useState(0);
    const [isExternalLoading, setIsExternalLoading] = useState(false);
    // True when the error was a gateway connection failure (not a codec/stream error).
    // Used to show a 'Go to Settings' button and a more specific error message.
    const [isGatewayError, setIsGatewayError] = useState(false);
    const [isProgressBarFocused, setIsProgressBarFocused] = useState(false);
    const [lastInteraction, setLastInteraction] = useState(0);

    // Torrent Files list (Deep Scan)
    const { torrentFiles, filesModalOpen, setFilesModalOpen } = useGatewayDeepScan(safeUrl);

    // Compute active audio track index for clipping / trimming (0-based stream index)
    const activeAudioTrackIndex = useMemo(() => {
        if (Array.isArray(availableAudioTracks) && availableAudioTracks.length > 0) {
            if (selectedVlcAudioTrack !== -1) {
                const idx = availableAudioTracks.findIndex(t => t.id === selectedVlcAudioTrack);
                if (idx >= 0) return idx;
            }
            const preferredLang = settings?.audioLanguage || preferredAudioLangRef.current;
            if (preferredLang && preferredLang !== 'None') {
                const target = preferredLang.toLowerCase();
                const idx = availableAudioTracks.findIndex(t => {
                    const n = (t.name || '').toLowerCase();
                    if (n.includes(target)) return true;
                    if (target === 'hindi' && (n.includes('hin') || n.includes('hi'))) return true;
                    if (target === 'english' && (n.includes('eng') || n.includes('en'))) return true;
                    if (target === 'japanese' && (n.includes('jpn') || n.includes('ja'))) return true;
                    return false;
                });
                if (idx >= 0) return idx;
            }
        }
        return 0;
    }, [selectedVlcAudioTrack, availableAudioTracks, settings?.audioLanguage]);

    const headersSignature = useMemo(() => {
        if (!activeHeaders || typeof activeHeaders !== 'object') return '';
        try {
            return Object.keys(activeHeaders)
                .sort()
                .map((k) => `${k}:${activeHeaders[k] ?? ''}`)
                .join('|');
        } catch (_) {
            return '';
        }
    }, [activeHeaders]);

    const activeHeadersRef = useRef(activeHeaders);
    activeHeadersRef.current = activeHeaders;
    const activeProxyUrlRef = useRef('');
    const needsLocalProxy = Boolean(
        Platform.OS === 'android' &&
        NativeModules?.LocalStreamProxyModule?.registerStream &&
        audioUrl &&
        /^https?:\/\//i.test(audioUrl) &&
        !/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(audioUrl) &&
        !/\.mpd(?:$|\?)/i.test(audioUrl)
    );
    const [proxiedStreamState, setProxiedStreamState] = useState({ rawKey: '', proxyUrl: '' });
    const proxyKey = `${audioUrl || ''}::${headersSignature}`;
    useEffect(() => {
        if (!needsLocalProxy || !audioUrl) {
            if (activeProxyUrlRef.current) {
                unregisterProxiedStream(activeProxyUrlRef.current);
                activeProxyUrlRef.current = '';
            }
            return undefined;
        }
        let cancelled = false;
        let settled = false;
        let registeredProxy = '';
        const hasCriticalHeaders = Boolean(
            activeHeadersRef.current &&
            Object.keys(activeHeadersRef.current).some((k) => /^(authorization|cookie|referer|origin)$/i.test(k))
        );
        const proxyTimeoutMs = hasCriticalHeaders ? 6500 : INITIAL_PROXY_FALLBACK_MS;
        const proxyFallbackTimer = setTimeout(() => {
            if (!cancelled && !settled) {
                settled = true;
                setProxiedStreamState((prev) => (prev.rawKey === proxyKey ? prev : { rawKey: proxyKey, proxyUrl: audioUrl }));
            }
        }, proxyTimeoutMs);
        registerProxiedStream(audioUrl, activeHeadersRef.current).then((resolved) => {
            if (cancelled || settled) {
                if (resolved && isLocalProxyUrl(resolved)) unregisterProxiedStream(resolved);
                return;
            }
            settled = true;
            clearTimeout(proxyFallbackTimer);
            registeredProxy = resolved && isLocalProxyUrl(resolved) ? resolved : '';
            activeProxyUrlRef.current = registeredProxy;
            setProxiedStreamState({ rawKey: proxyKey, proxyUrl: resolved || audioUrl });
        }).catch(() => {
            if (!cancelled && !settled) {
                settled = true;
                clearTimeout(proxyFallbackTimer);
                setProxiedStreamState((prev) => (prev.rawKey === proxyKey ? prev : { rawKey: proxyKey, proxyUrl: audioUrl }));
            }
        });
        return () => {
            cancelled = true;
            clearTimeout(proxyFallbackTimer);
            if (registeredProxy) {
                unregisterProxiedStream(registeredProxy);
                if (activeProxyUrlRef.current === registeredProxy) {
                    activeProxyUrlRef.current = '';
                }
            }
        };
    }, [needsLocalProxy, audioUrl, proxyKey]);
    const effectiveVlcUrl = needsLocalProxy
        ? (proxiedStreamState.rawKey === proxyKey ? proxiedStreamState.proxyUrl : '')
        : audioUrl;

    // Compute active audio track name/label for matching in trimming engines
    const activeAudioTrackName = useMemo(() => {
        if (Array.isArray(availableAudioTracks) && availableAudioTracks.length > 0) {
            if (selectedVlcAudioTrack !== -1) {
                const track = availableAudioTracks.find(t => t.id === selectedVlcAudioTrack);
                if (track?.name) return track.name;
            }
            if (activeAudioTrackIndex >= 0 && activeAudioTrackIndex < availableAudioTracks.length) {
                const n = availableAudioTracks[activeAudioTrackIndex]?.name;
                if (n) return n;
            }
        }
        const preferredLang = settings?.audioLanguage || preferredAudioLangRef.current;
        if (preferredLang && preferredLang !== 'None') {
            return preferredLang;
        }
        if (Array.isArray(audioLanguages) && audioLanguages.length > 0 && selectedAudioIndex >= 0 && selectedAudioIndex < audioLanguages.length) {
            return audioLanguages[selectedAudioIndex] || '';
        }
        return '';
    }, [selectedVlcAudioTrack, availableAudioTracks, activeAudioTrackIndex, settings?.audioLanguage, audioLanguages, selectedAudioIndex]);

    // Gesture / indicator state
    const [indicator, setIndicator] = useState(null);
    const indicatorFadeAnim = useRef(new Animated.Value(0)).current;
    const indicatorScaleAnim = useRef(new Animated.Value(0.92)).current;
    const indicatorProgressAnim = useRef(new Animated.Value(0)).current;
    const isIndicatorVisibleRef = useRef(false);
    const isDraggingRef = useRef(false);
    const lastNativeSyncTimeRef = useRef(0);
    const lastVolumeGestureReleaseTimeRef = useRef(0);
    const volumeSyncTimerRef = useRef(null);
    const lastBoundaryHitRef = useRef(null);
    const lastTouchYRef = useRef(0);
    const lastReportedPercentRef = useRef(-1);
    const lastReportedTypeRef = useRef(null);
    const indicatorTimerRef = useRef(null);

    // Indicator helper functions with smooth animation
    const showIndicator = useCallback((newIndicator, isImmediate = false) => {
        if (indicatorTimerRef.current) {
            clearTimeout(indicatorTimerRef.current);
            indicatorTimerRef.current = null;
        }

        const isNumVal = typeof newIndicator?.value === 'number';
        const clampedVal = isNumVal ? clamp(newIndicator.value, 0, 1) : 0;
        const currentPercent = isNumVal ? Math.round(clampedVal * 100) : -1;

        if (isNumVal) {
            if (isImmediate || isDraggingRef.current) {
                indicatorProgressAnim.setValue(clampedVal);
            } else if (!isIndicatorVisibleRef.current) {
                indicatorProgressAnim.setValue(clampedVal);
            } else {
                Animated.timing(indicatorProgressAnim, {
                    toValue: clampedVal,
                    duration: 65,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: false,
                }).start();
            }
        }

        // Only trigger React re-render when type changes OR integer percentage changes
        if (
            newIndicator?.type !== lastReportedTypeRef.current ||
            (isNumVal && currentPercent !== lastReportedPercentRef.current) ||
            newIndicator?.type === 'seek' ||
            newIndicator?.type === 'brightness-denied'
        ) {
            lastReportedTypeRef.current = newIndicator?.type;
            lastReportedPercentRef.current = currentPercent;
            setIndicator(newIndicator);
        }

        // Only start entrance fade & spring scale if HUD is NOT already visible
        if (!isIndicatorVisibleRef.current) {
            isIndicatorVisibleRef.current = true;
            indicatorFadeAnim.setValue(0);
            indicatorScaleAnim.setValue(0.92);
            Animated.parallel([
                Animated.timing(indicatorFadeAnim, {
                    toValue: 1,
                    duration: 120,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(indicatorScaleAnim, {
                    toValue: 1,
                    friction: 8,
                    tension: 80,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [indicatorFadeAnim, indicatorProgressAnim, indicatorScaleAnim]);

    const clearIndicatorLater = useCallback((delay = INDICATOR_HIDE_MS) => {
        if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
        indicatorTimerRef.current = setTimeout(() => {
            isIndicatorVisibleRef.current = false;
            lastReportedTypeRef.current = null;
            lastReportedPercentRef.current = -1;
            Animated.parallel([
                Animated.timing(indicatorFadeAnim, {
                    toValue: 0,
                    duration: 220,
                    easing: Easing.in(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.timing(indicatorScaleAnim, {
                    toValue: 0.94,
                    duration: 220,
                    easing: Easing.in(Easing.quad),
                    useNativeDriver: true,
                }),
            ]).start(({ finished }) => {
                if (finished) {
                    setIndicator(null);
                }
            });
        }, delay);
    }, [indicatorFadeAnim, indicatorScaleAnim]);

    // 10s seek button animations (spring physics + micro-rotation)
    const rewindBtnScale = useRef(new Animated.Value(1)).current;
    const rewindBtnRotate = useRef(new Animated.Value(0)).current;
    const forwardBtnScale = useRef(new Animated.Value(1)).current;
    const forwardBtnRotate = useRef(new Animated.Value(0)).current;
    // Hero Play/Pause tactile spring scale (Apple TV / Infuse physical button feel)
    const playBtnScale = useRef(new Animated.Value(1)).current;

    // 10s seek button press burst state (dynamic +10s / -10s badge)
    const [seekBurst, setSeekBurst] = useState(null);
    const seekBurstAnim = useRef(new Animated.Value(0)).current;
    const seekBurstTimerRef = useRef(null);
    const seekBurstCountRef = useRef({ direction: null, seconds: 0 });

    // Double-tap seek acoustic wave animations (Vega-parity classic ripple)
    const doubleTapLeftAnim = useRef(new Animated.Value(0)).current;
    const doubleTapRightAnim = useRef(new Animated.Value(0)).current;
    const doubleTapDeltaScale = useRef(new Animated.Value(1)).current;
    const lastTapRef = useRef({ side: null, time: 0, isDoubleTap: false });
    const singleTapTimerRef = useRef(null);
    const doubleTapFadeTimerRef = useRef(null);

    // Refs
    const appStateRef = useRef(AppState.currentState);
    const lastSavedRef = useRef(0);

    // Tracks live playback position synchronously so seekBy() always compounds
    // correctly even when React state hasn't re-rendered yet (stale closure fix).
    const seekPositionRef = useRef(0);
    // Incremented on every seek so VLC always sees a changed prop value
    // (VLC ignores seek if the ratio value is exactly the same as before).
    const seekSeqRef = useRef(0);
    const currentVolumeRef = useRef(1);
    const currentBrightnessRef = useRef(0.5);
    const dragStartValueRef = useRef(0);
    const scrubStartPosRef = useRef(0);
    const scrubDeltaRef = useRef(0);
    const activeControlRef = useRef(null);
    const inactivityTimerRef = useRef(null);
    const resumeStallWatchdogRef = useRef(null);
    const resumeWatchdogStartTimeRef = useRef(0);
    const lastProgressRealTimeMsRef = useRef(Date.now());
    const lastProgressPositionRef = useRef(0);
    const isStallBufferingRef = useRef(false);
    const controlHideTimerRef = useRef(null);
    // When true, onVlcProgress ignores stale VLC positions until VLC catches up
    // to seekTargetRef â€” prevents the "seek then snap back" visual glitch.
    const isSeekingRef = useRef(false);
    const seekTargetRef = useRef(0);
    const seekStartPosRef = useRef(0);
    const seekTimeoutRef = useRef(null);
    const pendingSeekTimerRef = useRef(null);
    const pendingSeekTargetRef = useRef(null);
    const lastSeekIssuedMsRef = useRef(0);
    const seekGenerationRef = useRef(0);
    const manualSeekPerformedRef = useRef(false);
    const prevStreamSnapshotRef = useRef(null);
    const isStreamSwitchPendingRef = useRef(false);
    const revertToPreviousStreamRef = useRef(null);
    const [canRevertPreviousStream, setCanRevertPreviousStream] = useState(false);
    // Arms the seeking guard for imperative/initial seeks so pre-seek progress
    // ticks do not overwrite seekPositionRef or snap the timeline back.
    const armSeekGuard = useCallback((targetSec, startSec = 0) => {
        const nowMs = Date.now();
        seekGenerationRef.current += 1;
        const guardGen = seekGenerationRef.current;
        seekStartPosRef.current = startSec;
        seekPositionRef.current = targetSec;
        seekTargetRef.current = targetSec;
        isSeekingRef.current = true;
        lastSeekIssuedMsRef.current = nowMs;
        lastProgressRealTimeMsRef.current = nowMs;
        lastBufferEventMsRef.current = nowMs;
        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = setTimeout(() => {
            if (seekGenerationRef.current === guardGen) {
                isSeekingRef.current = false;
            }
        }, SEEK_SETTLE_TIMEOUT_MS);
    }, []);
    const vlcSourceCacheRef = useRef(null);
    const prematureEndTimerRef = useRef(null);
    const prematureEndCountRef = useRef(0);
    const lastPrematureEndCtRef = useRef(0);
    const MAX_PREMATURE_END_RETRIES = 3;
    // Stores the measured pixel width of the progress bar so the timeline
    // PanResponder callbacks always read a fresh value (avoids stale closure).
    const progressWidthRef = useRef(0);
    // Stores the locationX where the timeline scrub started so that
    // gestureState.dx can be added to get current bar-relative position.
    const dragStartBarXRef = useRef(0);
    // Ref to the progressHitArea View â€” kept for potential future use.
    const progressBarRef = useRef(null);
    // Stores the pageX (absolute screen X) at the moment the timeline touch
    // started â€” used to compute delta in onResponderMove so that we never rely
    // on gestureState.dx or locationX, both of which can be wrong on Android.
    const touchStartPageXRef = useRef(0);
    // Bar-relative X where the touch started (clamped to bar width).
    const touchStartBarXRef = useRef(0);
    // Seek position when drag/scrub started (for floating delta bubble)
    const touchStartSeekPosRef = useRef(0);
    // FIX[2]: track whether stream already started for adaptive error debounce
    const hasReceivedProgressRef = useRef(false);
    // Track first decoded frame rendered to eliminate double-wait blank screen glitch
    const isFirstFrameRenderedRef = useRef(false);
    // Once the initial overlay has been dismissed, prevent onVlcBuffer from
    // ever restoring isBuffering=true (which re-shows the overlay when audio
    // is already playing). Set permanently on first overlay dismiss.
    const overlayDismissedRef = useRef(false);
    // Timestamp of the actual overlay dismissal. Used to grant a short grace
    // window before the mid-play spinner is allowed to appear, so a slow video
    // decoder does not flash a round spinner right after the intro fades out.
    const overlayDismissedAtRef = useRef(0);
    // Wall-clock fallback: if VLC keeps reporting ct=0 for more than 2.5s but
    // progress callbacks ARE firing (audio is playing), force-dismiss the overlay.
    const overlayFallbackTimerRef = useRef(null);
    // Intro showcase window: timestamp of when the overlay became visible and
    // the timer used to defer dismissal until MIN_OVERLAY_DISPLAY_MS elapsed.
    const overlayShownAtRef = useRef(Date.now());
    const overlayDismissTimerRef = useRef(null);
    const [showInitialLoad, setShowInitialLoad] = useState(true);
    const setInitialLoadComplete = useCallback((complete) => { setShowInitialLoad(!complete); }, []);
    // Remember the provider the user actually watched from (playback started),
    // so provider search lists it first next time.
    useEffect(() => {
        if (!showInitialLoad && route.params?.targetProvider) {
            extensionManager.setPreferredProvider?.(route.params.targetProvider).catch?.(() => {});
        }
    }, [showInitialLoad, route.params?.targetProvider]);
    const overlayOpacity = useRef(new Animated.Value(1)).current;
    // Declared before resetInitialLoadState below, whose dependency array reads
    // it during render (a later declaration would be a TDZ crash).
    const progressAnim = useRef(new Animated.Value(0)).current;
    const [isExiting, setIsExiting] = useState(false);
    const exitOpacity = useRef(new Animated.Value(0)).current;
    // Scrubber drag state â€” when true, onVlcProgress must NOT overwrite currentTime
    // (it would snap the dot back to the real position mid-drag). The ref is read
    // synchronously inside callbacks; the state drives the drag tooltip rendering.
    const isDraggingTimelineRef = useRef(false);
    const dragPreviewPositionRef = useRef(0);
    const wasPlayingBeforeDragRef = useRef(false);
    const pausedSeekBufferTimeoutRef = useRef(null);
    const [isDraggingTimeline, setIsDraggingTimeline] = useState(false);
    const [dragPreviewTime, setDragPreviewTime] = useState(0);
    const lastCommittedLoadProgressRef = useRef(-1);
    const lastLoadProgressEmitMsRef = useRef(0);
    const skipNextSafeUrlResetRef = useRef(false);
    const skipNextProgressLoadRef = useRef(false);
    const prefetchedAddonStreamsRef = useRef(new Map());
    const timelineSeekRafRef = useRef(null);


    const resetInitialLoadState = useCallback(() => {
        hasReceivedProgressRef.current = false;
        progressTicksRef.current = 0;
        isFirstFrameRenderedRef.current = false;
        overlayDismissedRef.current = false;
        overlayDismissedAtRef.current = 0;
        vlcNativeDurationRef.current = 0;
        isVlcSeekableRef.current = true;
        pendingResumeTargetRef.current = 0;
        resumeSeekAttemptsRef.current = 0;
        lastResumeSeekMsRef.current = 0;
        // NEXT-EP FIX: cancel any running auto-next countdown when the episode
        // changes so the interval doesn't fire for a previous episode's target.
    // Auto-next countdown ref & progress bar anim declared here so onVlcProgress/BackHandler stay consistent.
        // interval clear here as the canonical cancellation path.
        if (autoNextIntervalRef.current) {
            clearInterval(autoNextIntervalRef.current);
            autoNextIntervalRef.current = null;
        }
        setAutoNextCountdown(null);
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;
        lastSeekIssuedMsRef.current = 0;
        if (prematureEndTimerRef.current) {
            clearTimeout(prematureEndTimerRef.current);
            prematureEndTimerRef.current = null;
        }
        if (midPlayErrorRecoveryTimerRef.current) {
            clearTimeout(midPlayErrorRecoveryTimerRef.current);
            midPlayErrorRecoveryTimerRef.current = null;
        }
        if (overlayFallbackTimerRef.current) {
            clearTimeout(overlayFallbackTimerRef.current);
            overlayFallbackTimerRef.current = null;
        }
        if (overlayDismissTimerRef.current) {
            clearTimeout(overlayDismissTimerRef.current);
            overlayDismissTimerRef.current = null;
        }
        overlayShownAtRef.current = Date.now();
        setShowInitialLoad(true);
        setActiveVideoSize({ width: 0, height: 0 });
        setActiveVideoHeight(0);
        overlayOpacity.stopAnimation();
        overlayOpacity.setValue(1);
        progressAnim.stopAnimation();
        progressAnim.setValue(0);
        lastCommittedLoadProgressRef.current = 0;
        lastLoadProgressEmitMsRef.current = 0;
        setLoadProgress(0);
        setTorrentStats(null);
        lastBufferRateRef.current = 100;
        lastBufferEventMsRef.current = 0;
        stallBufferHighWaterRef.current = 0;
        localInitialBufferSkippedRef.current = false;
        liveProgressStreakRef.current = 0;
        if (bufferingTimerRef.current) {
            clearTimeout(bufferingTimerRef.current);
            bufferingTimerRef.current = null;
        }
    }, [overlayOpacity, progressAnim]);

    // Preserve playback position across external subtitle changes (on iOS,
    // externalSubtitleUri is part of VlcPlayer's key so clearing/swapping external
    // subs cleans native slaves; on Android native setSubtitleUri handles it live).
    const prevExternalSubRef = useRef(externalSubtitleUri);
    useEffect(() => {
        if (prevExternalSubRef.current === externalSubtitleUri) return;
        prevExternalSubRef.current = externalSubtitleUri;
        if (Platform.OS === 'android') {
            return;
        }
        const resumePos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || 0);
        if (resumePos > 2) {
            savedPositionRef.current = resumePos;
            initialSeekDoneRef.current = false;
            explicitStartTimeRef.current = resumePos;
            explicitStartConsumedRef.current = false;
            if (route.params?.startTime !== undefined) {
                navigation.setParams({ startTime: resumePos });
            }
        }
        resetInitialLoadState();
        lastProgressTimeRef.current = 0;
        isSeekingRef.current = false;
    }, [externalSubtitleUri, resetInitialLoadState, route.params?.startTime, navigation]);

    const lastProgressTimeRef = useRef(0);
    // TV: throttle React state updates from VLC progress events to at most once per
    // TV_PROGRESS_THROTTLE_MS so the slower TV JS thread is never flooded.
    const lastProgressUpdateMsRef = useRef(0);
    // TV: debounce setLastInteraction to prevent cascade control-hide timer re-fires
    // from rapid D-pad key repeats.
    const lastInteractionUpdateMsRef = useRef(0);
    // Debounce VLC error events â€” cleared whenever VLC proves it's still alive
    const errorDebounceRef = useRef(null);
    // Dedicated timer for initial-load auto-retries so onVlcBuffer updates never cancel it
    const autoRetryTimerRef = useRef(null);
    // Dedicated timer for fast mid-play VLC error recovery without blocking initial auto-retry ordering
    const midPlayErrorRecoveryTimerRef = useRef(null);
    // Counts how many times onVlcError has auto-retried the connection for the
    // current gateway stream (reset when URL changes or user manually retries).
    const autoRetryCountRef = useRef(0);
    // Caps automatic provider/addon stream refreshes across same-URL and new-URL
    // failures; only resets when playback genuinely starts or user manually retries/switches.
    const MAX_AUTO_REFRESHES = 2;
    const autoRefreshCountRef = useRef(0);
    const externalPlayLaunchedRef = useRef(false);
    // Holds the latest handleClose so the BackHandler effect can use a stable
    // ref (avoids removing/re-adding the listener on every currentTime tick).
    const handleCloseRef = useRef(null);
    // Prevents duplicate goBack calls when users tap back repeatedly.
    const isClosingRef = useRef(false);
    // Late-bound ref for handleResumeStall (declared below onVlcError) to avoid TDZ.
    const handleResumeStallRef = useRef(null);

    // Loading intro animations (pulse + controls — see effects below)
    const stremioPulseAnim = useRef(new Animated.Value(0)).current;
    const controlsOpacity = useRef(new Animated.Value(1)).current;

    // Incremented on retry to force VLC remount
    const [retryKey, setRetryKey] = useState(0);
    const [isReadyToPlay, setIsReadyToPlay] = useState(true);
    // Animated value driving the countdown progress bar so it animates
    // smoothly between integer-second steps instead of jumping discretely.
    const autoNextProgressAnim = useRef(new Animated.Value(0)).current;

    const progressRatio = duration > 0 ? clamp(currentTime / duration, 0, 1) : 0;

    // Helper: cancel the error debounce timer safely
    const cancelErrorDebounce = useCallback(() => {
        if (errorDebounceRef.current) {
            clearTimeout(errorDebounceRef.current);
            errorDebounceRef.current = null;
        }
    }, []);

    // Helper: cancel pending auto-retry remount timer
    const cancelAutoRetry = useCallback(() => {
        if (autoRetryTimerRef.current) {
            clearTimeout(autoRetryTimerRef.current);
            autoRetryTimerRef.current = null;
        }
        if (midPlayErrorRecoveryTimerRef.current) {
            clearTimeout(midPlayErrorRecoveryTimerRef.current);
            midPlayErrorRecoveryTimerRef.current = null;
        }
    }, []);

    // Clear boost timers on unmount so a held button doesn't leak through the
    // back-stack and re-fire on a different screen.
    useEffect(() => () => {
        if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
        if (boostResetTimerRef.current) clearTimeout(boostResetTimerRef.current);
        if (unlockHideTimerRef.current) clearTimeout(unlockHideTimerRef.current);
        if (timelineSeekRafRef.current !== null) {
            cancelAnimationFrame(timelineSeekRafRef.current);
            timelineSeekRafRef.current = null;
        }
        boostTimerRef.current = null;
        boostResetTimerRef.current = null;
        unlockHideTimerRef.current = null;
    }, []);

    // Surface a transient unlock button whenever the user taps the locked screen.
    const flashUnlockHint = useCallback(() => {
        setUnlockHintMounted(true);
        setShowUnlockHint(true);
        if (unlockHideTimerRef.current) clearTimeout(unlockHideTimerRef.current);
        unlockHideTimerRef.current = setTimeout(() => {
            setShowUnlockHint(false);
        }, 10_000);
    }, []);

    // Drive the unlock-hint fade animation from state, and unmount the hint
    // only after the fade-out completes.
    useEffect(() => {
        Animated.timing(unlockHintAnim, {
            toValue: showUnlockHint ? 1 : 0,
            duration: showUnlockHint ? 160 : 240,
            useNativeDriver: true,
        }).start();
        if (showUnlockHint) {
            setUnlockHintMounted(true);
            return undefined;
        }
        const unmountTimer = setTimeout(() => setUnlockHintMounted(false), 260);
        return () => clearTimeout(unmountTimer);
    }, [showUnlockHint, unlockHintAnim]);

    // Animation fix: the "Up Next" card now fades + slides in on appear and
    // fades + slides out on dismiss/hide, matching the rest of the player UI.
    // The slide-out is kept short (160ms) so it doesn't feel sluggish when the
    // episode transition begins immediately after the user taps "Play Now".
    const nextEpCardAnimValueRef = useRef(0);
    useEffect(() => {
        if (shouldShowNextEpCard) {
            nextEpCardAnim.stopAnimation();
            nextEpCardAnim.setValue(0);
            nextEpCardAnimValueRef.current = 0;
            Animated.timing(nextEpCardAnim, {
                toValue: 1,
                duration: 260,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) nextEpCardAnimValueRef.current = 1;
            });
        } else {
            // Animate out rather than snapping to invisible — prevents the card
            // from blinking off the moment isResolvingNextEp becomes true (which
            // is simultaneous with the full-screen loading overlay appearing).
            nextEpCardAnim.stopAnimation();
            if (nextEpCardAnimValueRef.current > 0) {
                Animated.timing(nextEpCardAnim, {
                    toValue: 0,
                    duration: 160,
                    easing: Easing.in(Easing.quad),
                    useNativeDriver: true,
                }).start(({ finished }) => {
                    if (finished) nextEpCardAnimValueRef.current = 0;
                });
            } else {
                nextEpCardAnim.setValue(0);
                nextEpCardAnimValueRef.current = 0;
            }
        }
    }, [shouldShowNextEpCard, nextEpCardAnim]);

    // Drive resolvingBannerAnim from isResolvingNextEp so the full-screen loading
    // overlay cross-fades in smoothly when an episode transition begins. The
    // bottom "Loading next episode…" banner itself was removed by request, but
    // the animation value is still read by the overlay opacity interpolation below.
    useEffect(() => {
        Animated.timing(resolvingBannerAnim, {
            toValue: isResolvingNextEp ? 1 : 0,
            duration: isResolvingNextEp ? 180 : 160,
            useNativeDriver: true,
        }).start();
    }, [isResolvingNextEp, resolvingBannerAnim]);

    const unlockPlayer = useCallback(() => {
        isLockedRef.current = false;
        setIsLocked(false);
        setShowUnlockHint(false);
        if (unlockHideTimerRef.current) {
            clearTimeout(unlockHideTimerRef.current);
            unlockHideTimerRef.current = null;
        }
        setIsControlsVisible(true);
    }, []);

    // Watchdog timer started during seeks or buffering. If playback doesn't start
    // or finish buffering within 20s, it escalates to an error card.
    const startErrorDebounce = useCallback((customMs = null) => {
        const isGatewayUrl = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
        const hasPlaybackStarted = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;
        const debounceMs = customMs !== null
            ? customMs
            : hasPlaybackStarted
                ? ERROR_DEBOUNCE_MIDPLAY_MS
                : isGatewayUrl ? 5000 : ERROR_DEBOUNCE_INITIAL_MS;

        cancelErrorDebounce();
        errorDebounceRef.current = setTimeout(async () => {
            errorDebounceRef.current = null;
            if (!isMountedRef.current) return;

            let actualGatewayOffline = isGatewayUrl;
            if (isGatewayUrl) {
                const session = getGatewaySessionFromUrl(safeUrl);
                if (session && session.origin) {
                    try {
                        const ctrl = new AbortController();
                        const tmo = setTimeout(() => ctrl.abort(), 2000);
                        const resp = await fetch(session.origin + '/api/health', { signal: ctrl.signal });
                        clearTimeout(tmo);
                        if (resp.ok) {
                            actualGatewayOffline = false;
                        }
                    } catch (_) {
                        actualGatewayOffline = true;
                    }
                }
            }

            const isLocalTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
            const errMessage = actualGatewayOffline
                ? 'The local torrent gateway is not running.\n\nTorrent streams are played through the built-in gateway. If it is not starting, try force-quitting and reopening the app.'
                : isGatewayUrl
                    ? 'VLC could not play this torrent stream. The torrent may have no seeders or the connection timed out. Try retrying or opening in an external player.'
                    : isLocalTarget
                        ? 'Could not play downloaded file. The file may be incomplete, moved, or missing.'
                        : 'VLC could not play this stream. Try opening in an external player.';

            if (!isMountedRef.current) return;
            console.warn('[PlayerScreen] Playback error:', errMessage);
            setIsGatewayError(actualGatewayOffline);
            errorMsgRef.current = errMessage;
            setErrorMsg(errMessage);
            setIsBuffering(false);
        }, debounceMs);
    }, [safeUrl, cancelErrorDebounce]);

    // Lock to landscape asynchronously; player pipeline warms up immediately on mount
    useEffect(() => {
        let active = true;
        setIsPlayerActive(true);
        
        const lockLandscape = async () => {
            try {
                if (!Platform.isTV) {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
                }
            } catch (_) {}
            
            InteractionManager.runAfterInteractions(() => {
                if (active && isMountedRef.current) {
                    setIsReadyToPlay(true);
                }
            });
        };

        const timer = setTimeout(lockLandscape, 40);

        return () => {
            active = false;
            setIsPlayerActive(false);
            clearTimeout(timer);
        };
    }, [setIsPlayerActive]);

    // Mark unmounted + global cleanup & Immersive Fullscreen config
    useEffect(() => {
        isMountedRef.current = true;

        if (Platform.OS === 'android') {
            NavigationBar.setVisibilityAsync('hidden').catch(() => {});
            NavigationBar.setBehaviorAsync('overlay-swipe').catch(() => {});
            StatusBar.setHidden(true, 'slide');
        }

        return () => {
            isMountedRef.current = false;
            if (exitNavTimerRef.current) {
                clearTimeout(exitNavTimerRef.current);
                exitNavTimerRef.current = null;
            }
            if (readyToPlayTimerRef.current) {
                clearTimeout(readyToPlayTimerRef.current);
                readyToPlayTimerRef.current = null;
            }
            if (!Platform.isTV) {
                ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
            }
            if (Platform.OS === 'android') {
                NavigationBar.setVisibilityAsync('visible').catch(() => {});
                StatusBar.setHidden(false, 'slide');
            }
        };
    }, []);

    // NEXT-EP FIX: key ("season:episode") of an episode the user just switched to
    // via Next / auto-next / the episode drawer. Such an episode must ALWAYS start
    // from 0:00, so saved continue-watching progress for it is ignored.
    const forceStartFromZeroKeyRef = useRef(null);
    const savedProgressLoadedRef = useRef(route.params?.startTime !== undefined);

    // Load watch progress on mount or routeId change
    useEffect(() => {
        let isCancelled = false;
        const loadSavedProgress = async () => {
            try {
                if (skipNextProgressLoadRef.current) {
                    skipNextProgressLoadRef.current = false;
                    return;
                }
                const epKey = `${Number(currentSeason)}:${Number(currentEpisode)}`;
                if (forceStartFromZeroKeyRef.current && forceStartFromZeroKeyRef.current === epKey) {
                    forceStartFromZeroKeyRef.current = null;
                    savedPositionRef.current = 0;
                    savedDurationRef.current = 0;
                    setSavedPosition(0);
                    setSavedDuration(0);
                    initialSeekDoneRef.current = true;
                    savedProgressLoadedRef.current = true;
                    console.log(`[PlayerScreen] loadProgress: new episode ${epKey} starts from the beginning`);
                    return;
                }
                const explicitStartVal = resolveExplicitStartTime(
                    explicitStartTimeRef.current,
                    explicitStartConsumedRef.current,
                    route.params?.startTime,
                    startTime
                );
                if (Number.isFinite(explicitStartVal) && explicitStartVal > 0) {
                    savedPositionRef.current = explicitStartVal;
                    setSavedPosition(explicitStartVal);
                    initialSeekDoneRef.current = false;
                    savedProgressLoadedRef.current = true;
                    return;
                }
                if (explicitStartVal === 0) {
                    savedPositionRef.current = 0;
                    setSavedPosition(0);
                    initialSeekDoneRef.current = true;
                    savedProgressLoadedRef.current = true;
                    return;
                }
                savedProgressLoadedRef.current = explicitStartConsumedRef.current || route.params?.startTime !== undefined;
                const matched = await ContinueWatching.getSavedProgress({
                    id: routeId,
                    season: currentSeason,
                    episode: currentEpisode,
                    url: safeUrl,
                    title: mediaTitle || title,
                });
                if (isCancelled) return;
                if (matched) {
                    const pos = Number(matched.position) || 0;
                    const dur = Number(matched.duration) || 0;
                    // Seek only if progress is > 10s and not completed (< dur - 15)
                    if (pos > 10 && (dur <= 0 || pos < dur - 15)) {
                        savedPositionRef.current = pos;
                        savedDurationRef.current = dur;
                        setSavedPosition(pos);
                        setSavedDuration(dur);
                        initialSeekDoneRef.current = false;
                        console.log(`[PlayerScreen] Loaded saved progress for ${routeId}: ${pos}s / ${dur}s`);

                        // Only seek IMMEDIATELY when native VLC has ALREADY reported a
                        // real media length (vlcNativeDurationRef > 0). Do NOT trust
                        // metadata-seeded vlcDurationRef before onVlcLoad, because calling
                        // vlc.seek() before libVLC loads is dropped with len=0 while
                        // initialSeekDoneRef=true blocks onVlcLoad/onVlcProgress from seeking!
                        // If the user already manually seeked while Continue Watching was loading,
                        // never override their manual position with a stale saved-progress seek.
                        if (manualSeekPerformedRef.current || pendingSeekTargetRef.current !== null || isSeekingRef.current) {
                            return;
                        }
                        if (vlcDurationRef.current > 0) {
                            if (vlcNativeDurationRef.current > 0 && isVlcSeekableRef.current !== false) {
                                initialSeekDoneRef.current = true;
                                pendingResumeTargetRef.current = pos;
                                resumeSeekAttemptsRef.current = 1;
                                lastResumeSeekMsRef.current = Date.now();
                                armSeekGuard(pos, 0);
                                const effectiveDur = vlcNativeDurationRef.current;
                                seekSeqRef.current += 1;
                                const ratio = computeVlcSeekRatio({
                                    targetSec: pos,
                                    nativeDuration: effectiveDur,
                                    effectiveDuration: effectiveDur,
                                    seq: seekSeqRef.current,
                                });
                                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                                    try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                                }
                                setCurrentTime(pos);
                                console.log(`[PlayerScreen] loadProgress: Immediate seek to saved progress ${pos}s (${Math.round(ratio * 100)}%)`);
                            } else {
                                // Metadata runtime seeded vlcDurationRef before VLC opened; keep timeline at
                                // saved spot and defer native seek until onVlcLoad reports actual duration.
                                pendingResumeTargetRef.current = pos;
                                setCurrentTime(pos);
                            }
                        } else {
                            // Keep timeline visually at saved spot while waiting for VLC load
                            pendingResumeTargetRef.current = pos;
                            setCurrentTime(pos);
                        }
                    } else {
                        const effectiveStartTime = resolveExplicitStartTime(
                            explicitStartTimeRef.current,
                            explicitStartConsumedRef.current,
                            route.params?.startTime,
                            startTime
                        );
                        if (!Number.isFinite(effectiveStartTime) || effectiveStartTime <= 0) {
                            savedPositionRef.current = 0;
                            savedDurationRef.current = 0;
                            setSavedPosition(0);
                            setSavedDuration(0);
                            initialSeekDoneRef.current = true;
                        }
                    }
                } else {
                    const effectiveStartTime = resolveExplicitStartTime(
                        explicitStartTimeRef.current,
                        explicitStartConsumedRef.current,
                        route.params?.startTime,
                        startTime
                    );
                    if (!Number.isFinite(effectiveStartTime) || effectiveStartTime <= 0) {
                        savedPositionRef.current = 0;
                        savedDurationRef.current = 0;
                        setSavedPosition(0);
                        setSavedDuration(0);
                        initialSeekDoneRef.current = true;
                    }
                }
            } catch (e) {
                console.error('[PlayerScreen] Failed to load saved watch progress:', e);
            } finally {
                if (!isCancelled) {
                    savedProgressLoadedRef.current = true;
                }
            }
        };
        void loadSavedProgress();
        return () => {
            isCancelled = true;
        };
        // NOTE: getEffectiveDuration must NOT be a dependency here. Its identity
        // changes on every `duration` / route.params update, which re-ran this
        // effect mid-playback, re-read Continue Watching progress and issued a
        // second seek — causing episodes to jump back to a stale position right
        // after starting (especially next-episode / resume flows).
    }, [routeId, currentSeason, currentEpisode, safeUrl, title, mediaTitle]);

    const saveCurrentProgress = useCallback((pos, dur, silent = false) => {
        if (!routeId || !safeUrl) return Promise.resolve();
        // Lower threshold from 5s to 2s so quick saves / pauses are never lost on exit
        if (pos <= 2 || (dur > 0 && pos >= dur * 0.95)) return Promise.resolve();

        const activeStreamItem = (Array.isArray(streamsList) && selectedStreamIndex >= 0 && selectedStreamIndex < streamsList.length)
            ? streamsList[selectedStreamIndex]
            : (route.params?.selectedStream || route.params?.stream || null);

        // Remember the resolution that is ACTUALLY playing (the active stream),
        // then the user's manual quality choice, then route/initial fallbacks.
        const isConcreteQuality = (q) => Boolean(q) && !/^(auto|hd|multi)$/i.test(String(q).trim());
        const savedQuality = isConcreteQuality(activeStreamItem?.quality)
            ? activeStreamItem.quality
            : isConcreteQuality(selectedQuality)
                ? selectedQuality
                : isConcreteQuality(QUALITY_OPTIONS[qualityIndex])
                    ? QUALITY_OPTIONS[qualityIndex]
                    : isConcreteQuality(route.params?.quality)
                        ? route.params.quality
                        : (initialQuality && initialQuality !== 'Auto')
                            ? initialQuality
                            : (activeVideoHeight > 0 ? `${activeVideoHeight}p` : undefined);

        const savedServer = activeStreamItem?.server
            || route.params?.server
            || activeStreamItem?.name
            || undefined;

        return ContinueWatching.saveContinuePosition({
            id: routeId,
            url: safeUrl,
            title: mediaTitle || cleanTitle(title) || title || 'Video',
            mediaTitle: mediaTitle || title || '',
            poster: poster || '',
            background: finalBackground || '',
            position: Math.floor(pos),
            duration: Math.floor(dur),
            season: isSeries ? currentSeason : undefined,
            episode: isSeries ? currentEpisode : undefined,
            mediaType: isSeries ? 'series' : 'movie',
            seriesId: isSeries ? (id ? extractBaseMediaId(id) : undefined) : undefined,
            quality: savedQuality || undefined,
            server: savedServer || undefined,
            targetProvider: route.params?.targetProvider || null,
            targetProviderName: route.params?.targetProviderName || null,
            targetAddonId: route.params?.targetAddonId || null,
            targetAddonName: route.params?.targetAddonName || null,
            targetPostLink: route.params?.targetPostLink || null,
            targetPostTitle: route.params?.targetPostTitle || null,
            headers: activeHeaders || route.params?.headers || null,
            meta: meta || route.params?.meta || null,
            silent,
        });
    }, [
        routeId,
        safeUrl,
        mediaTitle,
        title,
        poster,
        finalBackground,
        isSeries,
        currentSeason,
        currentEpisode,
        id,
        route.params,
        activeHeaders,
        meta,
        selectedQuality,
        qualityIndex,
        initialQuality,
        streamsList,
        selectedStreamIndex,
        activeVideoHeight,
    ]);

    const saveCurrentProgressRef = useRef(saveCurrentProgress);
    saveCurrentProgressRef.current = saveCurrentProgress;

    // Audio mode + volume & brightness sync + AppState lifecycle + unmount-only cleanup
    useEffect(() => {
        let isCancelled = false;
        let removeVolumeSub = null;

        (async () => {
            try {
                await Audio.setAudioModeAsync({
                    allowsRecordingIOS: false,
                    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
                    playsInSilentModeIOS: true,
                    staysActiveInBackground: false,
                    interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
                    shouldDuckAndroid: true,
                    playThroughEarpieceAndroid: false,
                });
            } catch (_) { }

            if (isCancelled) return;

            // Sync with actual phone system volume on mount
            try {
                const sysVol = await getSystemVolume();
                if (!isCancelled && typeof sysVol === 'number' && !isNaN(sysVol)) {
                    currentVolumeRef.current = sysVol;
                    setVolumeState(sysVol);
                }
            } catch (_) { }

            if (isCancelled) return;

            // Sync hardware volume (+ / -); allow immediate unmute from 0 after gesture
            const sub = addVolumeListener((sysVol) => {
                if (isCancelled || !isMountedRef.current) return;
                const isUnmuting = !isDraggingRef.current && sysVol > 0.001 && currentVolumeRef.current <= 0.001;
                if (!isUnmuting && (isDraggingRef.current || (Date.now() - lastVolumeGestureReleaseTimeRef.current < 450))) {
                    return;
                }
                currentVolumeRef.current = sysVol;
                setVolumeState(sysVol);
                showIndicator({ type: 'volume', value: sysVol });
                clearIndicatorLater();
            });
            if (isCancelled) {
                if (typeof sub === 'function') sub();
                return;
            }
            removeVolumeSub = sub;

            // Sync with actual phone screen brightness on mount (skip on TV)
            if (!Platform.isTV) {
                try {
                    const sysBright = await Brightness.getBrightnessAsync();
                    if (!isCancelled && typeof sysBright === 'number' && sysBright >= 0) {
                        currentBrightnessRef.current = sysBright;
                    }
                } catch (_) {
                    if (!isCancelled) currentBrightnessRef.current = 0.5;
                }
            } else {
                currentBrightnessRef.current = 0.5;
            }
        })();

        const appSub = AppState.addEventListener('change', (nextState) => {
            const isGoingToBackground = nextState === 'background' || (Platform.OS === 'ios' && nextState === 'inactive');
            const activeUrl = safeUrlRef.current;
            const activeRouteId = routeIdRef.current;
            if (appStateRef.current === 'active' && isGoingToBackground) {
                wasPlayingBeforeBackgroundRef.current = isPlayingRef.current;
                setIsPlaying(false);

                // Save exact position immediately when app backgrounds / screen locks
                const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTimeRef.current > 0 ? currentTimeRef.current : savedPositionRef.current);
                const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : durationRef.current;
                if (activeRouteId && activeUrl && pos > 2 && (dur <= 0 || pos < dur * 0.95)) {
                    void saveCurrentProgressRef.current?.(pos, dur);
                }

                // Pause torrent piece downloads to guarantee ZERO background internet data & ZERO disk storage usage
                if (isLocalGatewayStreamUrl(activeUrl) && !trimModalOpenRef.current && !trimActiveRef.current) {
                    gatewaySessionPausedRef.current = true;
                    pauseGatewaySession(activeUrl);
                }

                // Start 10-minute background grace timer instead of immediate termination
                if (backgroundGraceTimerRef.current) clearTimeout(backgroundGraceTimerRef.current);
                backgroundGraceTimerRef.current = setTimeout(() => {
                    if (!trimModalOpenRef.current && !trimActiveRef.current) {
                        console.log('[PlayerScreen] Background grace period expired (10m), evicting gateway session');
                        gatewaySessionPausedRef.current = false;
                        destroyGatewaySession(safeUrlRef.current);
                    }
                }, 10 * 60 * 1000);

                // Restore phone's system brightness when app backgrounds
                if (!Platform.isTV) {
                    try { Brightness.restoreSystemBrightnessAsync().catch(() => {}); } catch (_) {}
                }

                cancelErrorDebounce();
                cancelAutoRetry();
            } else if (appStateRef.current !== 'active' && nextState === 'active') {
                // Re-apply player brightness when returning to active
                if (!Platform.isTV && typeof currentBrightnessRef.current === 'number') {
                    try { Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {}); } catch (_) {}
                }

                // User returned to app: cancel background grace eviction timer
                if (backgroundGraceTimerRef.current) {
                    clearTimeout(backgroundGraceTimerRef.current);
                    backgroundGraceTimerRef.current = null;
                }

                // Resume gateway stream if local torrent
                if (isLocalGatewayStreamUrl(activeUrl)) {
                    gatewaySessionPausedRef.current = false;
                    resumeGatewaySession(activeUrl).catch(() => {});
                }

                // Refresh keep-awake
                activateKeepAwakeAsync('streamer-player').catch(() => {});
                if (wasPlayingBeforeBackgroundRef.current) {
                    if (lastBufferRateRef.current < 100 && !isLocalFileRef.current) {
                        setIsBuffering(true);
                    }
                    setIsPlaying(true);
                }
            }
            appStateRef.current = nextState;
        });

        return () => {
            isCancelled = true;
            streamRefreshRequestRef.current += 1;
            isRefreshingStreamRef.current = false;
            activeRefreshRequestIdRef.current = 0;
            setIsPlaying(false);
            if (typeof removeVolumeSub === 'function') {
                removeVolumeSub();
                removeVolumeSub = null;
            }
            if (volumeSyncTimerRef.current) {
                clearTimeout(volumeSyncTimerRef.current);
                volumeSyncTimerRef.current = null;
            }
            if (!Platform.isTV) {
                try { Brightness.restoreSystemBrightnessAsync().catch(() => {}); } catch (_) {}
            }
            appSub?.remove?.();
            if (backgroundGraceTimerRef.current) {
                clearTimeout(backgroundGraceTimerRef.current);
                backgroundGraceTimerRef.current = null;
            }
            if (bufferingTimerRef.current) {
                clearTimeout(bufferingTimerRef.current);
                bufferingTimerRef.current = null;
            }
            // TRIM FIX: unmount during an active trim (e.g. hardware back) must
            // not rip the torrent session out from under the native trimmer.
            const unmountUrl = safeUrlRef.current;
            const unmountRouteId = routeIdRef.current;
            if (!trimActiveRef.current && !externalPlayLaunchedRef.current) {
                gatewaySessionPausedRef.current = false;
                destroyGatewaySession(unmountUrl);
            }
            // FIX[1]: clear ALL timers on unmount — including errorDebounceRef
            // which was previously the only one not cleaned up.
            cancelErrorDebounce();
            cancelAutoRetry();
            if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
            if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
            if (controlHideTimerRef.current) clearTimeout(controlHideTimerRef.current);
            // FIX[6]: seekTimeoutRef was also never cleaned up
            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            if (pendingSeekTimerRef.current) {
                clearTimeout(pendingSeekTimerRef.current);
                pendingSeekTimerRef.current = null;
            }
            pendingSeekTargetRef.current = null;
            lastSeekIssuedMsRef.current = 0;
            if (prematureEndTimerRef.current) {
                clearTimeout(prematureEndTimerRef.current);
                prematureEndTimerRef.current = null;
            }
            // Clean up the overlay fallback dismiss timer
            if (overlayFallbackTimerRef.current) { clearTimeout(overlayFallbackTimerRef.current); overlayFallbackTimerRef.current = null; }
            // Clean up the intro dismissal timers (grace + fade safety net)
            if (overlayDismissTimerRef.current) { clearTimeout(overlayDismissTimerRef.current); overlayDismissTimerRef.current = null; }
            // Clean up single-tap timer from handleVideoTap
            if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
            if (doubleTapFadeTimerRef.current) clearTimeout(doubleTapFadeTimerRef.current);
            if (seekBurstTimerRef.current) clearTimeout(seekBurstTimerRef.current);
            // Clean up paused seek buffer timeout
            if (pausedSeekBufferTimeoutRef.current) { clearTimeout(pausedSeekBufferTimeoutRef.current); pausedSeekBufferTimeoutRef.current = null; }
            // NEXT-EP FIX: auto-next countdown interval must be cleared on unmount
            // so the callback never fires on a dead component (e.g. if the user
            // hits back during the countdown).
            if (autoNextIntervalRef.current) { clearInterval(autoNextIntervalRef.current); autoNextIntervalRef.current = null; }
            autoNextProgressAnim.stopAnimation();
            // Safety-net save on unmount: catches hardware-back / swipe-dismiss
            // cases where handleClose was never called. Uses refs so there is
            // no stale-closure issue with currentTime / duration.
            if (!isClosingRef.current && !exitProgressPersistedRef.current) {
                const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTimeRef.current > 0 ? currentTimeRef.current : savedPositionRef.current);
                const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : durationRef.current;
                if (unmountRouteId && pos > 2) {
                    exitProgressPersistedRef.current = true;
                    if (dur > 0 && pos >= dur * 0.90) {
                        const s = isSeriesRef.current ? currentSeasonRef.current : undefined;
                        const e = isSeriesRef.current ? currentEpisodeRef.current : undefined;
                        void ContinueWatching.removeContinueItem(unmountRouteId, s, e);
                        void ContinueWatching.markWatched(unmountRouteId, s, e);
                    } else if (unmountUrl) {
                        void saveCurrentProgressRef.current?.(pos, dur);
                    }
                }
            }
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Intercept screen removal (back navigation, gesture swipe dismiss) to flush continue-watching progress.
    // Reads exclusively from refs so the listener never re-subscribes on currentTime ticks.
    useEffect(() => {
        if (!navigation) return undefined;
        const unsubscribe = navigation.addListener('beforeRemove', () => {
            if (isClosingRef.current || exitProgressPersistedRef.current) return;
            const activeRouteId = routeIdRef.current;
            const activeUrl = safeUrlRef.current;
            const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTimeRef.current > 0 ? currentTimeRef.current : savedPositionRef.current);
            const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : durationRef.current;
            if (activeRouteId && pos > 2) {
                exitProgressPersistedRef.current = true;
                if (dur > 0 && pos >= dur * 0.90) {
                    const s = isSeriesRef.current ? currentSeasonRef.current : undefined;
                    const e = isSeriesRef.current ? currentEpisodeRef.current : undefined;
                    void ContinueWatching.removeContinueItem(activeRouteId, s, e);
                    void ContinueWatching.markWatched(activeRouteId, s, e);
                } else if (activeUrl) {
                    void saveCurrentProgressRef.current?.(pos, dur);
                }
            }
        });
        return unsubscribe;
    }, [navigation]);

    // Inactivity gateway cleanup (60s pause grace before deselecting torrent pieces, 10m destroy)
    const prevIsPlayingForGatewayRef = useRef(isPlaying);
    const pauseGraceTimerRef = useRef(null);
    const gatewaySessionPausedRef = useRef(false);
    useEffect(() => {
        const wasPlaying = prevIsPlayingForGatewayRef.current;
        prevIsPlayingForGatewayRef.current = isPlaying;
        if (!isLocalGatewayStreamUrl(safeUrl)) return undefined;
        // TRIM FIX: while a trim is running, the native trimmer is actively
        // reading from the gateway URL.
        if (trimActiveRef.current || trimModalOpenRef.current) return undefined;
        if (!isPlaying && !isBuffering) {
            if (pauseGraceTimerRef.current) clearTimeout(pauseGraceTimerRef.current);
            pauseGraceTimerRef.current = setTimeout(() => {
                pauseGraceTimerRef.current = null;
                if (!isPlayingRef.current && isMountedRef.current) {
                    gatewaySessionPausedRef.current = true;
                    pauseGatewaySession(safeUrl);
                }
            }, 60_000);
            if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
            inactivityTimerRef.current = setTimeout(() => {
                gatewaySessionPausedRef.current = false;
                destroyGatewaySession(safeUrl);
            }, 10 * 60 * 1000);
        } else if (isPlaying) {
            if (pauseGraceTimerRef.current) {
                clearTimeout(pauseGraceTimerRef.current);
                pauseGraceTimerRef.current = null;
            }
            if (inactivityTimerRef.current) {
                clearTimeout(inactivityTimerRef.current);
                inactivityTimerRef.current = null;
            }
            if (!wasPlaying && gatewaySessionPausedRef.current) {
                gatewaySessionPausedRef.current = false;
                resumeGatewaySession(safeUrl).catch(() => {});
            }
        }
        return () => {
            if (pauseGraceTimerRef.current) { clearTimeout(pauseGraceTimerRef.current); pauseGraceTimerRef.current = null; }
            if (inactivityTimerRef.current) { clearTimeout(inactivityTimerRef.current); inactivityTimerRef.current = null; }
        };
    }, [isPlaying, isBuffering, trimModalOpen, trimActive, safeUrl]);

    const selectFile = useCallback((index) => {
        streamRefreshRequestRef.current += 1;
        isRefreshingStreamRef.current = false;
        activeRefreshRequestIdRef.current = 0;
        setIsRefreshingStream(false);
        const newUrl = setFileIdxInUrl(safeUrl, index);
        setFilesModalOpen(false);
        prevRouteUrlRef.current = newUrl;
        setActiveStreamUrl(newUrl);
        
        navigation.setParams({ url: newUrl, startTime: 0 });
        
        // Reset playback state
        resetInitialLoadState();
        explicitStartTimeRef.current = 0;
        explicitStartConsumedRef.current = false;
        savedPositionRef.current = 0;
        savedDurationRef.current = 0;
        setSavedPosition(0);
        setSavedDuration(0);
        setCurrentTime(0);
        initialSeekDoneRef.current = true;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = 0;
        seekTargetRef.current = 0;
        isSeekingRef.current = false;
        if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
        setIsGatewayError(false);
        errorMsgRef.current = '';
        setErrorMsg('');
        setIsBuffering(true);
        isPlayingRef.current = true;
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, navigation]);


    // Hardware back button â€” save progress before navigating away.
    // Uses handleCloseRef so this effect registers exactly once (stable []
    // deps) and never has a stale closure, regardless of how often handleClose
    // itself changes (it captures currentTime which ticks every ~250 ms).
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (autoNextIntervalRef.current && autoNextCancelRef.current) {
                autoNextCancelRef.current();
                return true;
            }
            handleCloseRef.current?.();
            return true;
        });
        return () => sub.remove();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-hide controls effect moved below useSleepTimer so sleepModalOpen is initialized.

    // Reset subtitles and audio when stream URL actually changes
    useEffect(() => {
        resetTracksForStreamSwitch();
    }, [audioUrl, resetTracksForStreamSwitch]);

    // Android TV remote control event handler lives further down in this file,
    // AFTER the seekBy / togglePlayPause callbacks it references — its deps
    // array is evaluated during render, so reading them here was a
    // temporal-dead-zone ReferenceError that crashed the screen on mount.

    // Automatically focus the timeline progress bar when player controls are shown on TV
    useEffect(() => {
        if (Platform.isTV && isControlsVisible && progressBarRef.current) {
            const handle = findNodeHandle(progressBarRef.current);
            if (handle && typeof progressBarRef.current.setNativeProps === 'function') {
                progressBarRef.current.setNativeProps({
                    nextFocusLeft: handle,
                    nextFocusRight: handle,
                });
            }
            const timer = setTimeout(() => {
                progressBarRef.current?.focus();
            }, 150);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [isControlsVisible]);

    const displayTitle = mediaTitle || cleanTitle(title) || 'Streaming Video';

    // Modern Player HUD: Clock display mode ('full' = Time • Ends, 'clock' = Time only, 'ends' = Ends only)
    const [clockMode, setClockMode] = useState('full');
    const cycleClockMode = useCallback(() => {
        setClockMode((m) => (m === 'full' ? 'clock' : m === 'clock' ? 'ends' : 'full'));
    }, []);

    // Estimated completion time ("Ends 2:45 PM") based on remaining duration & current speed.
    // Skips computation when controls are hidden and quantizes to 30s buckets to avoid 4x/sec work.
    const endsAtBucket = isControlsVisible ? Math.floor((currentTime || 0) / 30) : -1;
    const endsAtText = useMemo(() => {
        if (!isControlsVisible || !duration || duration <= 0 || endsAtBucket < 0) return '';
        const liveTime = currentTimeRef.current || 0;
        if (liveTime >= duration) return '';
        const currentSpeed = SPEED_OPTIONS[speedIndex] || 1;
        const remainingSeconds = Math.max(0, (duration - liveTime) / currentSpeed);
        if (remainingSeconds <= 0) return '';
        const targetDate = new Date(Date.now() + remainingSeconds * 1000);
        const timeStr = targetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        return `Ends ${timeStr}`;
    }, [isControlsVisible, duration, endsAtBucket, speedIndex]);

    // Floating Quick Toast (Aspect ratio, snapshot, sleep timer, repeat mode)
    const [quickToastMsg, setQuickToastMsg] = useState('');
    const [quickToastIcon, setQuickToastIcon] = useState('information-circle-outline');
    const quickToastAnim = useRef(new Animated.Value(0)).current;
    const quickToastTimerRef = useRef(null);

    const isQuickToastVisibleRef = useRef(false);
    const showQuickToast = useCallback((msg, icon = 'information-circle-outline', options = {}) => {
        const { live = false, hideAfterMs = 1800 } = options || {};
        if (quickToastTimerRef.current) {
            clearTimeout(quickToastTimerRef.current);
            quickToastTimerRef.current = null;
        }
        setQuickToastMsg(msg);
        setQuickToastIcon(icon);
        // LIVE update (zoom %): if the pill is already on screen just change its
        // text - never restart the entrance animation, so it doesn't re-pop on
        // every value change.
        if (!(live && isQuickToastVisibleRef.current)) {
            isQuickToastVisibleRef.current = true;
            quickToastAnim.stopAnimation();
            quickToastAnim.setValue(0);
            Animated.spring(quickToastAnim, {
                toValue: 1,
                friction: 8,
                tension: 80,
                useNativeDriver: true,
            }).start();
        } else {
            quickToastAnim.stopAnimation();
            quickToastAnim.setValue(1);
        }

        quickToastTimerRef.current = setTimeout(() => {
            quickToastTimerRef.current = null;
            Animated.timing(quickToastAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.quad),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) {
                    isQuickToastVisibleRef.current = false;
                    setQuickToastMsg('');
                }
            });
        }, hideAfterMs);
    }, [quickToastAnim]);
    showQuickToastRef.current = showQuickToast;

    // Snapshot camera flash animation & trigger
    const snapshotFlashAnim = useRef(new Animated.Value(0)).current;
    const handleTakeSnapshot = useCallback(async () => {
        if (!vlcPlayerRef.current) {
            showQuickToast('Player not ready for snapshot', 'camera-outline');
            return;
        }
        try {
            const fileName = `streamer_snapshot_${Date.now()}.png`;
            const dir = FileSystem.cacheDirectory || '';
            const targetUri = `${dir}${fileName}`;
            const snapshotPath = targetUri.replace(/^file:\/\//i, '');

            // Trigger camera flash animation
            snapshotFlashAnim.setValue(1);
            Animated.timing(snapshotFlashAnim, {
                toValue: 0,
                duration: 450,
                useNativeDriver: true,
            }).start();

            if (typeof vlcPlayerRef.current.snapshot !== 'function') {
                throw new Error('Snapshot is not supported by this player build');
            }
            vlcPlayerRef.current.snapshot(snapshotPath);
            await new Promise(resolve => setTimeout(resolve, 350));
            const info = await FileSystem.getInfoAsync(targetUri);
            if (!info.exists || info.size === 0) {
                throw new Error('The player did not create a snapshot file');
            }
            let permission = await MediaLibrary.getPermissionsAsync();
            if (!permission.granted) {
                permission = await MediaLibrary.requestPermissionsAsync();
            }
            if (!permission.granted) {
                throw new Error('Photo permission was not granted');
            }
            await MediaLibrary.createAssetAsync(targetUri);
            showQuickToast('Snapshot saved to gallery', 'camera');
        } catch (err) {
            console.warn('[PlayerScreen] snapshot failed:', err);
            showQuickToast('Snapshot failed', 'warning-outline');
        }
    }, [showQuickToast, snapshotFlashAnim]);



    // Sleep Timer (Off, 15m, 30m, 45m, 60m, 90m, 'end').
    const sleepExpireRef = useRef(null);

    // Pause exactly like a manual pause (incl. saving the resume position) so a
    // viewer who fell asleep finds Continue Watching at the right spot, and
    // cancel any pending auto-next countdown.
    sleepExpireRef.current = () => {
        autoNextCancelRef.current?.();
        const pos = seekPositionRef.current;
        const dur = vlcDurationRef.current;
        setIsPlaying(false);
        setIsControlsVisible(true);
        if (routeId && pos > 5) {
            void saveCurrentProgress(pos, dur);
        }
        showQuickToast('Sleep timer: Playback paused', 'bed-outline');
    };

    const {
        sleepTimerMinutes,
        setSleepTimerMinutes,
        sleepRemainingSec,
        setSleepRemainingSec,
        sleepModalOpen,
        setSleepModalOpen,
        handleSetSleepTimer,
        handleExtendSleepTimer,
    } = useSleepTimer({ onExpireRef: sleepExpireRef, showQuickToast });

    useEffect(() => {
        return () => {
            if (quickToastTimerRef.current) {
                clearTimeout(quickToastTimerRef.current);
                quickToastTimerRef.current = null;
            }
        };
    }, []);

    // Auto-hide controls (kept after useSleepTimer so sleepModalOpen is initialized)
    useEffect(() => {
        if (controlHideTimerRef.current) {
            clearTimeout(controlHideTimerRef.current);
            controlHideTimerRef.current = null;
        }
        // Do NOT auto-hide while buffering — the loading spinner lives inside
        // the controls overlay; hiding controls would hide the spinner too.
        if (
            !isControlsVisible ||
            !isPlaying ||
            settingsOpen ||
            moreMenuOpen ||
            audioMenuOpen ||
            qualityMenuOpen ||
            subtitleMenuOpen ||
            filesModalOpen ||
            episodesModalOpen ||
            sleepModalOpen ||
            onlineSubOpen ||
            trimModalOpen ||
            isBuffering ||
            isBoosting
        ) {
            return undefined;
        }
        controlHideTimerRef.current = setTimeout(() => {
            controlHideTimerRef.current = null;
            setIsControlsVisible(false);
        }, CONTROL_HIDE_MS);
        return () => {
            if (controlHideTimerRef.current) {
                clearTimeout(controlHideTimerRef.current);
                controlHideTimerRef.current = null;
            }
        };
    }, [
        isControlsVisible,
        isPlaying,
        settingsOpen,
        moreMenuOpen,
        audioMenuOpen,
        qualityMenuOpen,
        subtitleMenuOpen,
        filesModalOpen,
        episodesModalOpen,
        sleepModalOpen,
        onlineSubOpen,
        trimModalOpen,
        isBuffering,
        isBoosting,
        lastInteraction,
    ]);

    // Derived loading flags — declared BEFORE the animation effects below that
    // read `isLoadingActive` (reading it earlier was a temporal-dead-zone
    // ReferenceError). They are now driven purely by state, not by refs read
    // during render: the overlay stays mounted for the whole fade-out because
    // showInitialLoad only flips false once the dismiss animation finishes.
    const isInitialLoading = showInitialLoad;
    // Buffering spinner only shows when VLC actually signals buffer starvation, NOT on seeks
    const isMidPlayBuffering = isBuffering && !showInitialLoad;
    const isLoadingActive = (isInitialLoading || isMidPlayBuffering) && !errorMsg;

    // True once VLC's live playback position has reached the resume target (when
    // one exists). Until this is true the initial overlay must keep covering the
    // screen — dismissing earlier exposes the raw black surface, then the visible
    // timeline snap to the resume point, and only then the first decoded frame.
    // Uses refs (not state) so it can be read synchronously inside VLC callbacks.
    // Declared BEFORE the loading-progress effect below, which lists it in its
    // dependency array (a later declaration would be a TDZ crash).
    const hasLandedAtResumeTarget = useCallback(() => {
        const explicitStartVal = resolveExplicitStartTime(
            explicitStartTimeRef.current,
            explicitStartConsumedRef.current,
            route.params?.startTime,
            startTime
        );
        const isExplicitZeroStart = route.params?.startTime === 0 || startTime === 0;
        const hasActiveExplicitOverride = explicitStartTimeRef.current !== null && explicitStartTimeRef.current !== undefined;
        const isEffectiveZeroStart =
            explicitStartTimeRef.current === 0 ||
            (!explicitStartConsumedRef.current && !hasActiveExplicitOverride && isExplicitZeroStart);
        const effectiveStartTime = isEffectiveZeroStart ? 0 : explicitStartVal;
        const targetPos = isEffectiveZeroStart
            ? 0
            : (Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || savedPosition || 0));
        if (!savedProgressLoadedRef.current && !hasActiveExplicitOverride && !explicitStartConsumedRef.current && route.params?.startTime === undefined && !isEffectiveZeroStart && (Date.now() - overlayShownAtRef.current) < 1200) {
            return false;
        }
        // Dismissal allowed as soon as first decoded frame is rendered or progress advances
        if (targetPos <= 10) return isFirstFrameRenderedRef.current || progressTicksRef.current >= 1;
        // Resume seek: allow instant dismissal if seek sent and frames rendered or live position is advancing
        if (!initialSeekDoneRef.current) {
            // If VLC has been actively delivering live progress ticks without reporting a duration yet,
            // do not keep the full-screen loading overlay over the playing movie.
            return progressTicksRef.current >= 6 && lastProgressTimeRef.current > 0;
        }
        const livePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (livePos >= targetPos - 5 || progressTicksRef.current >= 2 || isFirstFrameRenderedRef.current) return true;
        return false;
    }, [startTime, savedPosition, route.params]);

    // Smoothly animate the title progress fill to match actual download progress
    useEffect(() => {
        // The dismiss sequence owns progressAnim from here on (wipe completion
        // + fade) — never let a late loadProgress update fight it.
        if (overlayDismissedRef.current) {
            return;
        }
        if (!isLoadingActive) {
            progressAnim.setValue(0);
            return;
        }

        let targetProgress = 0;
        if (torrentStats) {
            // Torrent stream:
            if (loadProgress > 0) {
                // Phase 2: VLC has started buffering. Map 0-100% of bufferRate to 15-100% of progress
                targetProgress = 0.15 + (loadProgress / 100) * 0.85;
            } else {
                // Phase 1: Torrent is warming up (connecting to peers, fetching metadata).
                // Use peer count to show some early activity progress up to 15%
                const peers = torrentStats.numPeers || 0;
                if (peers > 0) {
                    targetProgress = clamp(0.05 + (peers * 0.02), 0.05, 0.15);
                } else {
                    targetProgress = 0.02;
                }
            }
            Animated.timing(progressAnim, {
                toValue: targetProgress,
                duration: 350,
                useNativeDriver: true,
            }).start();
        } else {
            // Standard HTTP/HLS stream:
            if (loadProgress > 0 && hasLandedAtResumeTarget()) {
                // Only jump the bar to the real bufferRate% once we've
                // already landed on the resume seek target.  On a prewarmed
                // stream that fires bufferRate=100 immediately, skipping
                // this keeps the smooth 3200ms wipe running instead of
                // flashing the bar to 100% in 350ms while the seek is pending.
                targetProgress = clamp(loadProgress / 100, 0, 1);
                Animated.timing(progressAnim, {
                    toValue: targetProgress,
                    duration: 350,
                    useNativeDriver: true,
                }).start();
            } else if (showInitialLoad) {
                // Smoothly wipe the title/logo from 0 to ~0.9. Duration is kept
                // just under MIN_OVERLAY_DISPLAY_MS (1400ms) so the wipe finishes
                // naturally before dismissal instead of jumping/snapping when the
                // overlay fades out.
                Animated.timing(progressAnim, {
                    toValue: 0.9,
                    duration: 1100,
                    easing: Easing.out(Easing.ease),
                    useNativeDriver: true,
                }).start();
            }
        }
    }, [loadProgress, torrentStats, isLoadingActive, progressAnim, showInitialLoad, hasLandedAtResumeTarget]);

    // Smoothly throb the loading text scale and opacity continuously
    useEffect(() => {
        if (!isBuffering && !showInitialLoad) {
            stremioPulseAnim.setValue(0);
            return undefined;
        }
        const pulse = Animated.loop(
            Animated.sequence([
                Animated.timing(stremioPulseAnim, {
                    toValue: 1,
                    duration: 1200,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(stremioPulseAnim, {
                    toValue: 0,
                    duration: 1200,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ])
        );
        pulse.start();
        return () => pulse.stop();
    }, [isBuffering, showInitialLoad, stremioPulseAnim]);

    // Animate controls overlay opacity natively (smooth 300ms transition)
    useEffect(() => {
        Animated.timing(controlsOpacity, {
            toValue: isControlsVisible && !isLocked ? 1 : 0,
            duration: 300,
            useNativeDriver: true,
        }).start();
    }, [isControlsVisible, isLocked, controlsOpacity]);

    // Active status/progress polling for local torrent gateway stream
    useEffect(() => {
        const session = getGatewaySessionFromUrl(safeUrl);
        if (!session || (!showInitialLoad && !isBuffering)) {
            setTorrentStats(null);
            return undefined;
        }

        let active = true;
        let timer = null;

        const pollStatus = async () => {
            try {
                const res = await fetch(`${session.origin}/api/status?infoHash=${encodeURIComponent(session.infoHash)}`);
                if (!active) return;
                const data = await res.json();
                if (data && (data.ok === true || data.status === 'ok')) {
                    setTorrentStats({
                        progress: data.progress || 0,
                        downloadSpeed: data.downloadSpeed || 0,
                        numPeers: data.numPeers || 0,
                    });
                    const rawProgress = Number(data.progress || 0);
                    const pct = (rawProgress > 0 && rawProgress < 1) ? rawProgress * 100 : rawProgress;
                    setLoadProgress(clamp(Math.round(pct), 0, 100));
                }
            } catch (_) {}
            
            if (active) {
                timer = setTimeout(pollStatus, 1500);
            }
        };

        pollStatus();

        return () => {
            active = false;
            if (timer) clearTimeout(timer);
        };
    }, [safeUrl, showInitialLoad, isBuffering]);

    // Shared helper: trigger the initial overlay dismiss sequence.
    // Called from onVlcPlaying, onVlcProgress, onVlcBuffer (rate=100), onVlcLoad, or the
    // wall-clock fallback timer. Idempotent — safe to call multiple times.
    const dismissInitialOverlay = useCallback(() => {
        if (overlayDismissedRef.current) return; // already dismissed — no-op

        // Guarantee the intro logo/title wipe a minimum showcase window (1400ms).
        // If VLC is ready sooner, defer the dismiss until the window elapses
        // instead of cutting the animation off before it was visible.
        const elapsed = Date.now() - overlayShownAtRef.current;
        const remaining = MIN_OVERLAY_DISPLAY_MS - elapsed;
        if (remaining > 0) {
            if (overlayDismissTimerRef.current) return; // dismissal already scheduled
            overlayDismissTimerRef.current = setTimeout(() => {
                overlayDismissTimerRef.current = null;
                dismissInitialOverlay();
            }, remaining + 20);
            return;
        }

        overlayDismissedRef.current = true;
        overlayDismissedAtRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();

        if (overlayDismissTimerRef.current) {
            clearTimeout(overlayDismissTimerRef.current);
            overlayDismissTimerRef.current = null;
        }
        if (overlayFallbackTimerRef.current) {
            clearTimeout(overlayFallbackTimerRef.current);
            overlayFallbackTimerRef.current = null;
        }

        // Guarantee playback is not left paused once the initial loader finishes
        if (appStateRef.current === 'active' && !isClosingRef.current && !isResolvingNextEpRef.current && !isPlayingRef.current) {
            isPlayingRef.current = true;
            setIsPlaying(true);
        }

        // Complete the title/logo wipe smoothly, then fade the overlay out natively
        progressAnim.stopAnimation();
        if (hasReceivedProgressRef.current || lastBufferRateRef.current >= 100) {
            setIsBuffering(false);
        } else {
            // Dismissed via fallback before frame 1 arrived — keep spinner active until first progress tick
            setIsBuffering(true);
        }

        Animated.parallel([
            Animated.timing(progressAnim, {
                toValue: 1,
                duration: 280,
                easing: Easing.out(Easing.ease),
                useNativeDriver: true,
            }),
            Animated.timing(overlayOpacity, {
                toValue: 0,
                duration: 350,
                delay: 80,
                easing: Easing.inOut(Easing.ease),
                useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (!isMountedRef.current) return;
            if (finished && overlayDismissedRef.current) {
                setShowInitialLoad(false);
            }
        });

        // Hard safety net: ensure overlay is unmounted even if animation callback drops
        overlayDismissTimerRef.current = setTimeout(() => {
            overlayDismissTimerRef.current = null;
            if (!isMountedRef.current || !overlayDismissedRef.current) return;
            if (hasReceivedProgressRef.current || lastBufferRateRef.current >= 100) {
                setIsBuffering(false);
            }
            if (appStateRef.current === 'active' && !isClosingRef.current && !isResolvingNextEpRef.current && !isPlayingRef.current) {
                isPlayingRef.current = true;
                setIsPlaying(true);
            }
            setShowInitialLoad(false);
        }, 500);
    }, [progressAnim, overlayOpacity]);

    const clearBufferingUi = useCallback(() => {
        if (bufferingTimerRef.current) {
            clearTimeout(bufferingTimerRef.current);
            bufferingTimerRef.current = null;
        }
        isStallBufferingRef.current = false;
        // Native VLC frequently emits bufferRate < 100 (e.g. 85-95) without a
        // trailing 100 event when playback flows cleanly; clear stale low-water
        // state whenever buffering finishes or live progress confirms playback.
        lastBufferRateRef.current = 100;
        stallBufferHighWaterRef.current = 0;
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        if (pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }
        setIsBuffering(false);
    }, []);

    const onVlcPlaying = useCallback(() => {
        // Do NOT mark the first frame here. VLC fires onPlaying when the playback
        // clock starts (audio), which can be 0.5–2s before the first video frame
        // is decoded. Marking it here dismissed the cinematic overlay early and
        // exposed a blank surface plus the mid-play spinner. First-frame marking
        // lives in onVlcProgress where the position genuinely advances.
        cancelErrorDebounce();
        cancelAutoRetry();
        const nowPlayingMs = Date.now();
        lastProgressRealTimeMsRef.current = nowPlayingMs;
        lastBufferEventMsRef.current = nowPlayingMs;
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, nowPlayingMs);
        clearBufferingUi();
        // If VLC dropped the initial onLoad seek (or waited for playback clock start),
        // issue/re-issue the resume seek right as playback starts, respecting network cache delay.
        const resumeRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (
            !manualSeekPerformedRef.current &&
            pendingSeekTimerRef.current === null &&
            pendingResumeTargetRef.current > 10 &&
            vlcNativeDurationRef.current > 0 &&
            isVlcSeekableRef.current !== false &&
            lastProgressTimeRef.current < pendingResumeTargetRef.current - 15 &&
            resumeSeekAttemptsRef.current < 5 &&
            (Date.now() - lastResumeSeekMsRef.current) >= resumeRetryCooldownMs
        ) {
            const targetPos = pendingResumeTargetRef.current;
            seekSeqRef.current += 1;
            const ratio = computeVlcSeekRatio({
                targetSec: targetPos,
                nativeDuration: vlcNativeDurationRef.current,
                effectiveDuration: vlcNativeDurationRef.current,
                seq: seekSeqRef.current,
            });
            resumeSeekAttemptsRef.current += 1;
            lastResumeSeekMsRef.current = Date.now();
            initialSeekDoneRef.current = true;
            armSeekGuard(targetPos, lastProgressTimeRef.current || 0);
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
            }
            setCurrentTime(targetPos);
        }
        // Safety net: some VLC builds report "playing" but never emit progress.
        // Keep a fallback so the cinematic overlay can never get stuck on screen.
        if (!overlayDismissedRef.current && !overlayFallbackTimerRef.current) {
            const playingFallbackMs = isLocalFileRef.current ? 1500 : (Platform.isTV ? 12000 : 9000);
            overlayFallbackTimerRef.current = setTimeout(() => {
                overlayFallbackTimerRef.current = null;
                dismissInitialOverlay();
            }, playingFallbackMs);
        }
        if (hasLandedAtResumeTarget()) {
            dismissInitialOverlay();
        }
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, hasLandedAtResumeTarget, dismissInitialOverlay]);

    const onVlcLoad = useCallback((meta) => {
        // FIX[7]: a fast errorâ†’load sequence (e.g. VLC re-probing) must cancel
        // any pending error debounce so the error card never flashes briefly.
        cancelErrorDebounce();
        cancelAutoRetry();
        playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
        if (typeof meta?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = meta.isSeekable;
        }
        const durMs = meta?.duration || 0;
        const dur = durMs / 1000; // VLC always reports duration in milliseconds
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
            setDuration(dur);
        } else if (metaDur > 0 && durationRef.current <= 0) {
            setDuration(metaDur);
        }
        const h = meta?.videoHeight || meta?.videoSize?.height || 0;
        const w = meta?.videoWidth || meta?.videoSize?.width || 0;
        if (h > 0 || w > 0) {
            setActiveVideoSize({ width: w, height: h });
            const stdH = standardHeight({ width: w, height: h });
            const finalHeight = stdH > 0 ? stdH : h;
            setActiveVideoHeight(finalHeight);
            console.log(`[PlayerScreen] onVlcLoad: Resolution ${w}x${h} classified as standard ${finalHeight}p`);
        }
        // Only keep initial loading visible if the overlay hasn't already been
        // dismissed. Without this guard, a late onLoad (fired after the first
        // progress tick) would re-enable the spinner while audio is already playing.
        if (!overlayDismissedRef.current) {
            setIsBuffering(true);
            // Start a wall-clock fallback from the moment metadata loads.
            // This is only a last-resort guard against a permanently stuck
            // overlay (e.g. a VLC build that never fires onBuffering or a
            // usable onProgress). Dismissing just 2s after metadata used to
            // reveal a blank player while VLC was still buffering/seeking to
            // the resume point — the overlay must stay until frames actually
            // render, which is handled by the gated dismiss paths above.
            if (!overlayFallbackTimerRef.current) {
                // TV hardware decoders and slower networks need more time;
                // local files open near-instantly so they use a short safety fallback.
                const loadFallbackMs = isLocalFileRef.current
                    ? 1500
                    : (Platform.isTV ? 12000 : 9000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, loadFallbackMs);
            }
        }
        const fitRestore = contentFitRestorePosRef.current;
        if (fitRestore && fitRestore.pos > 2 && Date.now() <= fitRestore.expiresAt) {
            contentFitRestorePosRef.current = { pos: 0, expiresAt: 0 };
            if (explicitStartTimeRef.current === null || explicitStartTimeRef.current === undefined) {
                explicitStartTimeRef.current = fitRestore.pos;
                explicitStartConsumedRef.current = false;
                savedPositionRef.current = fitRestore.pos;
                initialSeekDoneRef.current = false;
            }
        }
        const effectiveStartTime = resolveExplicitStartTime(
            explicitStartTimeRef.current,
            explicitStartConsumedRef.current,
            route.params?.startTime,
            startTime
        );
        const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
            ? effectiveStartTime
            : (savedPositionRef.current || 0);

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current) {
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcLoad: Seeked to saved progress ${targetPos}s`);
                } else {
                    // Defer actual native seek until libVLC reports a non-zero length
                    armSeekGuard(targetPos, 0);
                    resumeSeekAttemptsRef.current = 0;
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
            }
        }
        syncLoadedTracks(meta);
    }, [startTime, effectiveVlcUrl, safeUrl, cancelErrorDebounce, cancelAutoRetry, dismissInitialOverlay, settings, resolveMetaDurationSeconds, syncLoadedTracks]);


    const onVlcProgress = useCallback((data) => {
        // Stream is delivering data — cancel any pending error debounce.
        cancelErrorDebounce();
        cancelAutoRetry();
        progressTicksRef.current += 1;

        // If playback is clearly running mid-video again (user seeked back
        // after the episode ended), abort any pending auto-next countdown.
        const liveDurSec = ((data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000)) / 1000;
        if (pendingSeekTimerRef.current === null && autoNextCancelRef.current && isSeekAwayFromEnd((data?.currentTime || 0) / 1000, liveDurSec)) {
            autoNextCancelRef.current();
        }

        const rawCtMs = Number(data?.currentTime);
        const ctMs = Number.isFinite(rawCtMs) && rawCtMs > 0 ? rawCtMs : 0;
        const durMs = (data?.duration && data.duration > 0) ? data.duration : (vlcDurationRef.current * 1000);
        // VLC native layer always emits currentTime and duration in milliseconds.
        const ct = ctMs / 1000;
        const dur = durMs / 1000;
        // Guard against bogus ct <= 0 reset ticks from libVLC mid-playback or during a seek rebuffer.
        const priorLivePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (
            ct <= 0 &&
            hasReceivedProgressRef.current &&
            priorLivePos > 2 &&
            (!isSeekingRef.current || (seekTargetRef.current || 0) > 2)
        ) {
            if (dur > 0) {
                vlcNativeDurationRef.current = dur;
                vlcDurationRef.current = dur;
                setDuration(dur);
            }
            return;
        }
        const prevProgressPos = lastProgressPositionRef.current;
        const prevProgressTime = lastProgressTimeRef.current;

        const progressStepSec = ct - prevProgressPos;
        const lastAdvanceMs = lastProgressRealTimeMsRef.current;
        if (Math.abs(ct - prevProgressPos) > 0.05) {
            lastProgressPositionRef.current = ct;
            lastProgressRealTimeMsRef.current = Date.now();
            stallBufferHighWaterRef.current = 0;
            if (
                (isStallBufferingRef.current ||
                    (overlayDismissedRef.current &&
                        ct > prevProgressPos + 0.05 &&
                        (isBufferingRef.current || bufferingTimerRef.current))) &&
                !isSeekingRef.current &&
                pendingSeekTimerRef.current === null
            ) {
                clearBufferingUi();
            }
        }

        // SEEK FIX (sticky spinner): liveness-driven dismissal that runs BEFORE the
        // pending-seek / isSeeking early returns below. Previously those branches
        // returned early, so after a forward/rewind the spinner stayed on screen
        // for seconds while audio + video were clearly playing. Two consecutive
        // ticks advancing by a normal playback step (not a seek jump) prove
        // genuine playback -> hide spinner immediately without gating on
        // buffer-rate recency (native VLC can emit bufferRate < 100 every few
        // hundred ms on progressive/torrent streams during smooth playback).
        if (progressStepSec > 0.05 && progressStepSec < 2.5) {
            liveProgressStreakRef.current += 1;
            if (liveProgressStreakRef.current >= 2 && lastBufferRateRef.current < 100) {
                lastBufferRateRef.current = 100;
            }
        } else if (Math.abs(progressStepSec) > 0.05 || (Date.now() - lastAdvanceMs) > 700) {
            // Seek landing / time jump, or position frozen for real -> not live.
            liveProgressStreakRef.current = 0;
        }
        if (
            overlayDismissedRef.current &&
            liveProgressStreakRef.current >= 2 &&
            (isBufferingRef.current || isStallBufferingRef.current || bufferingTimerRef.current)
        ) {
            clearBufferingUi();
        }

        // Immediate liveness mark: As soon as VLC emits progress (ct > 0 or ticks >= 2),
        // mark hasReceivedProgressRef = true immediately so error handlers know playback is active!
        if (ct > 0 || progressTicksRef.current >= 2) {
            hasReceivedProgressRef.current = true;
            isFirstFrameRenderedRef.current = true;
            isStreamSwitchPendingRef.current = false;
            playbackRetryRef.current = markVlcStreamLoaded(playbackRetryRef.current, effectiveVlcUrl || safeUrl, Date.now());
            if (ct > 2 || progressTicksRef.current >= 4) {
                autoRefreshCountRef.current = 0;
            }
            if (progressTicksRef.current >= 4 && prevStreamSnapshotRef.current) {
                prevStreamSnapshotRef.current = null;
                setCanRevertPreviousStream((prev) => (prev ? false : prev));
            }
        }
        if (typeof data?.isSeekable === 'boolean') {
            isVlcSeekableRef.current = data.isSeekable;
        }
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
        }

        const effectiveDur = dur > 0 ? dur : getEffectiveDurationRef.current();
        if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current) {
            const effectiveStartTime = resolveExplicitStartTime(
                explicitStartTimeRef.current,
                explicitStartConsumedRef.current,
                route.params?.startTime,
                startTime
            );
            const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || 0);
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                pendingResumeTargetRef.current = targetPos;
                if (dur > 0 && isVlcSeekableRef.current !== false) {
                    initialSeekDoneRef.current = true;
                    armSeekGuard(targetPos, 0);
                    seekSeqRef.current += 1;
                    const ratio = computeVlcSeekRatio({
                        targetSec: targetPos,
                        nativeDuration: dur,
                        effectiveDuration: dur,
                        seq: seekSeqRef.current,
                    });
                    if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                        try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                    }
                    resumeSeekAttemptsRef.current = 1;
                    lastResumeSeekMsRef.current = Date.now();
                    console.log(`[PlayerScreen] onVlcProgress: Seeked to saved progress ${targetPos}s`);
                } else {
                    armSeekGuard(targetPos, 0);
                }
                setCurrentTime(targetPos);
            } else if (targetPos <= 2 && (savedProgressLoadedRef.current || explicitStartConsumedRef.current || route.params?.startTime !== undefined || explicitStartTimeRef.current !== null)) {
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            }
        }

        // Verify resume landing: if libVLC silently dropped an early seek and started
        // playing near 0:00, re-issue the seek now that native duration and decoder are active.
        const resumeProgressRetryCooldownMs = isLocalFileRef.current ? 700 : 2200;
        if (!manualSeekPerformedRef.current && pendingSeekTimerRef.current === null && pendingResumeTargetRef.current > 10 && ct > 0) {
            const resumeTarget = pendingResumeTargetRef.current;
            if (ct >= resumeTarget - 15) {
                pendingResumeTargetRef.current = 0;
                initialSeekDoneRef.current = true;
                explicitStartTimeRef.current = null;
                explicitStartConsumedRef.current = true;
            } else if (
                dur > 0 &&
                isVlcSeekableRef.current !== false &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - lastResumeSeekMsRef.current) >= resumeProgressRetryCooldownMs
            ) {
                seekSeqRef.current += 1;
                const retryRatio = computeVlcSeekRatio({
                    targetSec: resumeTarget,
                    nativeDuration: dur,
                    effectiveDuration: dur,
                    seq: seekSeqRef.current,
                });
                resumeSeekAttemptsRef.current += 1;
                lastResumeSeekMsRef.current = Date.now();
                armSeekGuard(resumeTarget, ct);
                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                    try { vlcPlayerRef.current.seek(retryRatio); } catch (_) {}
                }
                setCurrentTime(resumeTarget);
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        } else if (pendingResumeTargetRef.current > 0 && pendingResumeTargetRef.current <= 10 && initialSeekDoneRef.current && ct > 0) {
            pendingResumeTargetRef.current = 0;
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }
        if (initialSeekDoneRef.current && pendingResumeTargetRef.current <= 0 && explicitStartTimeRef.current !== null && ct > 0) {
            explicitStartTimeRef.current = null;
            explicitStartConsumedRef.current = true;
        }

        if (pendingSeekTimerRef.current !== null) {
            // Seek debounce in progress — VLC hasn't received the seek command yet.
            // Discard progress ticks so UI stays locked at optimistic target.
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isDraggingTimelineRef.current) {
            // User is actively scrubbing the timeline: keep VLC's live progress ref
            // updated for accurate pre-seek startPos without overwriting drag preview.
            lastProgressTimeRef.current = ct;
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isSeekingRef.current) {
            // VLC is catching up to seekTargetRef — release promptly once it
            // lands on target or its preceding GOP keyframe so progress doesn't
            // freeze and snap back later, and buffering can dismiss when frames play.
            const elapsedSinceSeekMs = lastSeekIssuedMsRef.current > 0 ? (Date.now() - lastSeekIssuedMsRef.current) : 0;
            const arrival = evaluateSeekArrival({
                currentTime: ct,
                targetTime: seekTargetRef.current,
                startTime: seekStartPosRef.current || 0,
                elapsedSinceSeekMs,
                playbackRate: SPEED_OPTIONS[speedIndexRef.current] || 1,
            });

            if (arrival.arrived) {
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                lastProgressRealTimeMsRef.current = Date.now();
                clearBufferingUi();
                if (!isDraggingTimelineRef.current) {
                    setCurrentTime(ct);
                    lastProgressUpdateMsRef.current = Date.now();
                }
            } else {
                // Stale pre-seek position — discard to keep UI at optimistic value
                if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
                return;
            }
        }

        if (!overlayDismissedRef.current) {
            // VLC is delivering playback data — dismiss the initial loading overlay
            // immediately so video frames reveal without delaying while audio plays.
            if (progressTicksRef.current === 1 && !overlayFallbackTimerRef.current) {
                // FIX[9]: Local files don't suffer network/torrent startup stalls,
                // so cap the initial overlay fallback at 1200ms instead of 5s/8s.
                const progressFallbackMs = isLocalFileRef.current
                    ? 1200
                    : (Platform.isTV ? 8000 : 5000);
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, progressFallbackMs);
            }
            const isAwaitingResumeLanding = pendingResumeTargetRef.current > 10 &&
                ct < pendingResumeTargetRef.current - 15 &&
                resumeSeekAttemptsRef.current < 5 &&
                (Date.now() - overlayShownAtRef.current) < 8000;
            if (
                !isAwaitingResumeLanding &&
                (
                    (ct > 0 && !isSeekingRef.current && hasLandedAtResumeTarget()) ||
                    (progressTicksRef.current >= 8 && ct > 0)
                )
            ) {
                dismissInitialOverlay();
            }
        } else {
            // Playback step forward in either direction (including after a rewind or
            // keyframe seek) proves audio & video frames are actively decoding, so clear
            // any sticky buffering spinner and cancel pending buffering timers.
            const isForwardStepAfterSeek = ct > prevProgressPos + 0.05 && (ct - prevProgressPos) < 3.0;
            if (ct > prevProgressTime + 0.05 || isForwardStepAfterSeek || (ct > prevProgressPos + 0.05 && data?.isPlaying !== false)) {
                clearBufferingUi();
            }
        }

        // Always keep the position ref in sync (used for seeking, saving, etc.)
        // This must happen every tick regardless of the throttle below.
        lastProgressTimeRef.current = ct;
        seekPositionRef.current = ct;
        if (prematureEndCountRef.current > 0 && progressTicksRef.current >= 15 && ct > lastPrematureEndCtRef.current + 15) {
            prematureEndCountRef.current = 0;
        }
        const metaDur = resolveMetaDurationSeconds();
        if (dur > 0) {
            vlcNativeDurationRef.current = dur;
            vlcDurationRef.current = dur;
        }

        // FIX[8]: if a previous error card was shown but the stream self-recovered
        // (e.g. HLS reconnected), automatically clear the error so playback
        // continues without requiring a manual Retry tap.
        if (errorMsgRef.current) {
            errorMsgRef.current = '';
            setErrorMsg('');
        }

        // Throttle React state updates: 500ms on TV, 250ms on Mobile when controls are visible.
        // VLC emits progress events 4-8x per second. Throttling prevents massive
        // JS thread re-render storms while keeping scrubber animation smooth.
        //
        // DRAG FIX: if the user is actively dragging the timeline, do NOT overwrite
        // currentTime with VLC's reported position — this causes the scrubber dot to
        // snap back to the real playback position mid-drag.
        const nowMs = Date.now();
        if (!isDraggingTimelineRef.current) {
            const isControlsOpen = isControlsVisibleRef.current;
            const baseThrottle = Platform.isTV ? TV_PROGRESS_THROTTLE_MS : MOBILE_PROGRESS_THROTTLE_MS;
            // Adaptive throttling:
            // When controls are visible, keep fast 250ms updates for buttery-smooth timeline scrubbing.
            // When controls are hidden (the vast majority of playback time), relax updates to 1000ms.
            // This slashes React tree re-renders by 75% (from 14,400 to ~3,600 renders/hour),
            // dramatically lowering CPU usage, preventing phone heating, and saving battery.
            const throttleMs = isControlsOpen ? baseThrottle : 1000;
            const shouldUpdate = nowMs - lastProgressUpdateMsRef.current >= throttleMs;
            if (shouldUpdate) {
                lastProgressUpdateMsRef.current = nowMs;
                setCurrentTime(ct);
                if (dur > 0) {
                    setDuration(dur);
                } else if (metaDur > 0 && durationRef.current <= 0) {
                    setDuration(metaDur);
                }
            }
        }

        // Trigger background next-episode prefetch from progress without adding
        // `currentTime` to a React useEffect dependency array.
        maybePrefetchNextEpisodeRef.current?.(ct);

        // Persist continue-watching position. Use setTimeout(0) to yield the JS
        // event loop so AsyncStorage I/O never blocks the progress callback, which
        // is critical on TV where memory pressure can make storage writes slow.
        if (routeId && !isResolvingNextEpRef.current && ct > 5 && (dur <= 0 || ct < dur - 8) && nowMs - lastSavedRef.current > 15000) {
            lastSavedRef.current = nowMs;
            setTimeout(() => {
                saveCurrentProgressRef.current?.(ct, dur, true);
            }, 0);
        }
    }, [routeId, safeUrl, effectiveVlcUrl, title, mediaTitle, poster, finalBackground, currentSeason, currentEpisode, isSeries, startTime, cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget, resolveMetaDurationSeconds]);

    const onVlcBuffer = useCallback((data) => {
        // VLC sends { bufferRate: float(0-100) } — NOT an isBuffering bool.
        const prevBufferRate = lastBufferRateRef.current;
        const bufferRate = data?.bufferRate !== undefined ? Number(data.bufferRate) : 0;
        const normalizedBufferRate = Number.isFinite(bufferRate)
            ? clamp(bufferRate, 0, 100)
            : prevBufferRate;
        const buffering = normalizedBufferRate < 100;
        lastBufferRateRef.current = normalizedBufferRate;

        // Only cancel error watchdog / auto-retry when buffer is actually full;
        // cancelling while bufferRate < 100 on initial load kills retries on dead streams.
        if (!buffering) {
            cancelErrorDebounce();
            cancelAutoRetry();
        }

        const nowBufMs = Date.now();
        if (normalizedBufferRate >= 100) {
            stallBufferHighWaterRef.current = 100;
            lastBufferEventMsRef.current = nowBufMs;
        } else if (normalizedBufferRate >= stallBufferHighWaterRef.current + 3) {
            stallBufferHighWaterRef.current = normalizedBufferRate;
            lastBufferEventMsRef.current = nowBufMs;
        }

        const roundedBufferRate = Math.round(normalizedBufferRate);
        const shouldCommitLoadProgress =
            roundedBufferRate !== lastCommittedLoadProgressRef.current &&
            (!overlayDismissedRef.current || isControlsVisibleRef.current) &&
            (roundedBufferRate === 0 || roundedBufferRate === 100 || (nowBufMs - lastLoadProgressEmitMsRef.current) >= 150);
        if (shouldCommitLoadProgress) {
            lastCommittedLoadProgressRef.current = roundedBufferRate;
            lastLoadProgressEmitMsRef.current = nowBufMs;
            setLoadProgress(roundedBufferRate);
        }

        if (!buffering && pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }

        // Once the overlay is dismissed, only show mid-play spinner if progress has
        // genuinely stalled (not while audio & video are advancing cleanly post-seek,
        // and not when bufferRate briefly flutters between 90-100 during playback).
        if (overlayDismissedRef.current) {
            if (!resumeStallWatchdogRef.current) {
                if (buffering) {
                    // FIX[9]: On local files, skip the first transient buffering event
                    // after mount/open (e.g. initial resume seek settle) and use a short
                    // debounce (180ms) on later events so genuine slow-storage stalls still
                    // surface without paying the full network BUFFERING_DEBOUNCE_MS.
                    if (isLocalFileRef.current && !localInitialBufferSkippedRef.current) {
                        localInitialBufferSkippedRef.current = true;
                        return;
                    }
                    // Ignore minor high-water dips (90-99%) while playback progress is advancing
                    // so isBuffering never toggles rapidly on normal cache jitter.
                    if (
                        normalizedBufferRate >= MINOR_BUFFER_DIP_THRESHOLD &&
                        (nowBufMs - lastProgressRealTimeMsRef.current) < 2500
                    ) {
                        return;
                    }
                    if (!bufferingTimerRef.current && pendingSeekTimerRef.current === null && !isSeekingRef.current) {
                        const sinceLastSeekMs = lastSeekIssuedMsRef.current > 0
                            ? Math.max(0, nowBufMs - lastSeekIssuedMsRef.current)
                            : Infinity;
                        if (sinceLastSeekMs < SEEK_BUFFER_GRACE_MS) {
                            return;
                        }
                        const bufferingDebounceMs = isLocalFileRef.current ? 180 : BUFFERING_DEBOUNCE_MS;
                        bufferingTimerRef.current = setTimeout(() => {
                            bufferingTimerRef.current = null;
                            if (shouldShowMidPlayBuffering({
                                overlayDismissed: overlayDismissedRef.current,
                                isBufferingSignal: lastBufferRateRef.current < 100,
                                lastBufferRate: lastBufferRateRef.current,
                                hasResumeWatchdog: Boolean(resumeStallWatchdogRef.current),
                                isSeeking: isSeekingRef.current,
                                pendingSeekActive: pendingSeekTimerRef.current !== null,
                                nowMs: Date.now(),
                                lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
                                isPlaying: isPlayingRef.current,
                                overlayDismissedAtMs: overlayDismissedAtRef.current,
                                postDismissGraceMs: MIDPLAY_SPINNER_GRACE_MS,
                            })) {
                                setIsBuffering(true);
                            }
                        }, bufferingDebounceMs);
                    }
                } else if (
                    isBufferingRef.current ||
                    isStallBufferingRef.current ||
                    bufferingTimerRef.current ||
                    pausedSeekBufferTimeoutRef.current
                ) {
                    clearBufferingUi();
                }
            } else if (!buffering && !isStallBufferingRef.current) {
                // SEEK FIX: buffer refilled while a resume watchdog is armed.
                // Drop the buffer-driven spinner now (the watchdog stays armed)
                // instead of leaving it on screen while playback is already
                // running. Stall-driven spinners are cleared by progress liveness.
                if (bufferingTimerRef.current) {
                    clearTimeout(bufferingTimerRef.current);
                    bufferingTimerRef.current = null;
                }
                setIsBuffering(false);
            }
            return;
        }

        // Buffer full (rate >= 100): VLC's decoder is ready or starting output.
        // Synchronize dismissal strictly with first rendered frame & resume target landing
        if (!buffering) {
            if (isFirstFrameRenderedRef.current && hasLandedAtResumeTarget()) {
                dismissInitialOverlay();
            }
            return;
        }

        // Still in initial load phase with buffer not full — keep spinner.
        setIsBuffering(true);
    }, [cancelErrorDebounce, cancelAutoRetry, clearBufferingUi, dismissInitialOverlay, hasLandedAtResumeTarget]);

    const handleNavigateToStreamList = useCallback(async (overrideParams = null) => {
        if (isClosingRef.current) return;
        isClosingRef.current = true;
        setIsPlaying(false);
        const targetOpts = overrideParams && typeof overrideParams === 'object' && !overrideParams.nativeEvent ? overrideParams : {};
        streamRefreshRequestRef.current += 1;
        isRefreshingStreamRef.current = false;
        activeRefreshRequestIdRef.current = 0;
        setIsRefreshingStream(false);
        setQualityMenuOpen(false);
        setAudioMenuOpen(false);
        setSubtitleMenuOpen(false);
        setMoreMenuOpen(false);
        setEpisodesModalOpen(false);
        setSettingsOpen(false);
        setFilesModalOpen(false);
        setOnlineSubOpen(false);
        cancelErrorDebounce();
        cancelAutoRetry();
        if (overlayFallbackTimerRef.current) { clearTimeout(overlayFallbackTimerRef.current); overlayFallbackTimerRef.current = null; }
        if (overlayDismissTimerRef.current) { clearTimeout(overlayDismissTimerRef.current); overlayDismissTimerRef.current = null; }
        if (readyToPlayTimerRef.current) { clearTimeout(readyToPlayTimerRef.current); readyToPlayTimerRef.current = null; }
        gatewaySessionPausedRef.current = false;
        destroyGatewaySession(safeUrl);
        setIsExiting(true);
        Animated.timing(exitOpacity, {
            toValue: 1,
            duration: 250,
            useNativeDriver: true,
        }).start(async () => {
            try {
                if (!Platform.isTV) {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                }
                if (Platform.OS === 'android') {
                    NavigationBar.setVisibilityAsync('visible').catch(() => {});
                    StatusBar.setHidden(false, 'slide');
                }
            } catch (_) {}

            exitNavTimerRef.current = setTimeout(() => {
                exitNavTimerRef.current = null;
                if (!isMountedRef.current) return;
                const resolvedSeason = targetOpts.season !== undefined
                    ? targetOpts.season
                    : (isSeries ? currentSeason : undefined);
                const resolvedEpisode = targetOpts.episode !== undefined
                    ? targetOpts.episode
                    : (isSeries ? currentEpisode : undefined);
                const resolvedResumePos = targetOpts.resumePosition !== undefined
                    ? targetOpts.resumePosition
                    : Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || startTime || 0);
                navigation.navigate('MainTabs', {
                    screen: 'Discover',
                    params: {
                        screen: 'StreamList',
                        params: {
                            meta: meta || route.params?.meta,
                            streamType: targetOpts.streamType || (isSeries ? 'series' : 'movie'),
                            id: meta?.id || id,
                            season: resolvedSeason,
                            episode: resolvedEpisode,
                            resumePosition: resolvedResumePos,
                            targetProvider: targetOpts.targetProvider !== undefined ? targetOpts.targetProvider : (route.params?.targetProvider || null),
                            targetProviderName: route.params?.targetProviderName || null,
                            targetAddonId: targetOpts.targetAddonId !== undefined ? targetOpts.targetAddonId : (route.params?.targetAddonId || null),
                            targetAddonName: targetOpts.targetAddonName !== undefined ? targetOpts.targetAddonName : (route.params?.targetAddonName || null),
                            targetPostLink: route.params?.targetPostLink || null,
                            targetPostTitle: route.params?.targetPostTitle || null,
                        }
                    }
                });
            }, 80);
        });
    }, [cancelErrorDebounce, cancelAutoRetry, safeUrl, exitOpacity, navigation, meta, route.params, isSeries, currentSeason, currentEpisode, id, startTime]);

    const refreshCurrentStream = useCallback(async (force = false) => {
        if (isRefreshingStreamRef.current) return false;
        if (!force && autoRefreshCountRef.current >= MAX_AUTO_REFRESHES) {
            console.log(`[PlayerScreen] refreshCurrentStream: Auto-refresh limit (${MAX_AUTO_REFRESHES}) reached, surfacing error`);
            return false;
        }
        const requestId = streamRefreshRequestRef.current + 1;
        streamRefreshRequestRef.current = requestId;
        // GUARD: If playback has already started and is active, DO NOT refresh and interrupt the user!
        const hasPlaybackStarted = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;
        if (!force && hasPlaybackStarted && isPlayingRef.current) {
            console.log('[PlayerScreen] refreshCurrentStream: Playback is already active, ignoring refresh request');
            return false;
        }
        if (!force) {
            autoRefreshCountRef.current += 1;
        }
        const carryPos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || 0);
        const provider = route.params?.targetProvider;
        const postLink = route.params?.targetPostLink || null;
        const postTitle = route.params?.targetPostTitle || null;
        const addonId = route.params?.targetAddonId;
        const addonName = route.params?.targetAddonName;
        const targetMeta = meta || route.params?.meta || {};
        const rawMediaId = targetMeta?.id || targetMeta?.imdbId || targetMeta?.imdb_id || id;
        const mediaId = rawMediaId ? extractBaseMediaId(rawMediaId) : id;
        const streamType = isSeries ? 'series' : 'movie';
        const targetS = isSeries ? currentSeason : null;
        const targetE = isSeries ? currentEpisode : null;

        isRefreshingStreamRef.current = true;
        activeRefreshRequestIdRef.current = requestId;
        setIsRefreshingStream(true);

        try {
            let effectiveAddons = (Array.isArray(addons) && addons.length > 0) ? [...addons] : [];
            if (effectiveAddons.length === 0) {
                try {
                    const storedAddons = await AsyncStorage.getItem('@adm_addons_v1');
                    if (storedAddons) {
                        const parsed = JSON.parse(storedAddons);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            effectiveAddons = parsed;
                        }
                    }
                } catch (_) {}
            }
            const inbuilt = getInbuiltAddons();
            inbuilt.forEach(ib => {
                if (!effectiveAddons.some(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url))) {
                    effectiveAddons.push(ib);
                }
            });
            effectiveAddons = effectiveAddons.filter(a => a?.enabled !== false);

            if (!provider && !addonId && !addonName && (!effectiveAddons || effectiveAddons.length === 0)) {
                return false;
            }

            setIsBuffering(true);
            errorMsgRef.current = '';
            setErrorMsg('');
            setIsGatewayError(false);
            console.log('[PlayerScreen] Auto-refreshing stream from provider/addon:', { provider, addonId, streamType, targetS, targetE });

            let freshStreams = [];

            // Remembered choice (server + resolution) from the stream that was
            // playing, or from the Continue Watching entry that launched us.
            const preferredStream = (Array.isArray(streamsList) && streamsList[selectedStreamIndex])
                || route.params?.selectedStream
                || route.params?.stream
                || {
                    quality: route.params?.quality || (initialQuality !== 'Auto' ? initialQuality : undefined),
                    server: route.params?.server,
                    addonId: route.params?.targetAddonId || undefined,
                    addonName: route.params?.targetProviderName || route.params?.targetAddonName || undefined,
                };

            // 1. Try Provider (only if it is a registered scraper provider)
            try { await extensionManager.initialize(); } catch (_) {}
            const isExtensionProvider = provider && Array.isArray(extensionManager.installedProviders) && extensionManager.installedProviders.some(p => (p.value || '').toLowerCase() === String(provider).toLowerCase());
            if (isExtensionProvider) {
                try {
                    const fetched = await extensionManager.getStreamForProvider(
                        provider,
                        postLink,
                        {
                            ...targetMeta,
                            id: mediaId,
                            targetProvider: provider,
                            targetPostLink: postLink,
                            targetPostTitle: postTitle,
                            preferredQuality: preferredStream?.quality || undefined,
                            preferredServer: preferredStream?.server || preferredStream?.name || undefined,
                            fastPreferred: true,
                        },
                        streamType,
                        targetS,
                        targetE
                    );
                    if (Array.isArray(fetched) && fetched.length > 0) {
                        freshStreams = fetched;
                    }
                } catch (err) {
                    console.warn('[PlayerScreen] Provider refresh error:', err);
                }
            }

            // 2. Try Addon if provider gave no streams or provider was actually an addon
            const targetAddonIdentifier = addonId || (!isExtensionProvider ? provider : null);
            if (freshStreams.length === 0 && (targetAddonIdentifier || addonName)) {
                try {
                    const foundAddon = effectiveAddons.find(a => (targetAddonIdentifier && (a.id === targetAddonIdentifier || a.id?.replace(/^provider\./, '') === targetAddonIdentifier)) || (addonName && a.name === addonName));
                    if (foundAddon) {
                        const fetched = await fetchStreamsFromAddon(
                            foundAddon,
                            streamType,
                            mediaId,
                            targetS,
                            targetE
                        );
                        if (Array.isArray(fetched) && fetched.length > 0) {
                            freshStreams = fetched;
                        }
                    }
                } catch (err) {
                    console.warn('[PlayerScreen] Addon refresh error:', err);
                }
            }

            // 3. Try all addons
            if (freshStreams.length === 0 && Array.isArray(effectiveAddons) && effectiveAddons.length > 0) {
                try {
                    const allStreams = await searchAllAddons(
                        effectiveAddons,
                        streamType,
                        mediaId,
                        targetS,
                        targetE
                    );
                    if (Array.isArray(allStreams) && allStreams.length > 0) {
                        freshStreams = allStreams;
                    }
                } catch (_) {}
            }

            if (requestId !== streamRefreshRequestRef.current) return false;

            if (Array.isArray(freshStreams) && freshStreams.length > 0) {
                const topStream = pickPreferredStream(freshStreams, preferredStream) || freshStreams[0];
                const topIndex = Math.max(0, freshStreams.indexOf(topStream));
                let newPlayableUrl = null;
                if (topStream.isTorrent && topStream.infoHash) {
                    const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
                    const target = parseGatewayTarget(storedHost || EMBEDDED_GATEWAY_HOST);
                    newPlayableUrl = buildGatewayTorrentUrl(target, topStream.infoHash, topStream.fileIdx, topStream.trackers);
                } else if (topStream.url || topStream.link) {
                    newPlayableUrl = await resolvePlayableUrl(topStream.url || topStream.link);
                }

                if (newPlayableUrl) {
                    console.log('[PlayerScreen] Successfully refreshed stream URL:', newPlayableUrl);
                    if (safeUrl !== newPlayableUrl) {
                        gatewaySessionPausedRef.current = false;
                        destroyGatewaySession(safeUrl);
                    }
                    prematureEndCountRef.current = 0;
                    lastPrematureEndCtRef.current = 0;
                    if (Number.isFinite(carryPos) && carryPos > 2) {
                        explicitStartTimeRef.current = carryPos;
                        explicitStartConsumedRef.current = false;
                        savedPositionRef.current = carryPos;
                        initialSeekDoneRef.current = false;
                    }
                    setStreamsList(freshStreams);
                    prevRouteUrlRef.current = newPlayableUrl;
                    setActiveStreamUrl(newPlayableUrl);
                    setActiveHeaders(topStream.headers || null);
                    setSelectedStreamIndex(topIndex);
                    navigation.setParams({
                        url: newPlayableUrl,
                        ...(Number.isFinite(carryPos) && carryPos > 2 ? { startTime: carryPos } : {}),
                        headers: topStream.headers || null,
                        selectedStream: topStream,
                        quality: topStream.quality || route.params?.quality || null,
                        server: topStream.server || route.params?.server || null,
                    });
                    resetInitialLoadState();
                    isPlayingRef.current = true;
                    setIsPlaying(true);
                    setRetryKey((k) => k + 1);
                    return true;
                }
            }
        } catch (e) {
            console.warn('[PlayerScreen] Failed to refresh stream:', e);
        } finally {
            if (activeRefreshRequestIdRef.current === requestId) {
                isRefreshingStreamRef.current = false;
                activeRefreshRequestIdRef.current = 0;
                if (isMountedRef.current) {
                    setIsRefreshingStream(false);
                }
            }
        }
        if (hasReceivedProgressRef.current || progressTicksRef.current >= 2) {
            setIsBuffering(false);
        }
        return false;
    }, [
        route.params,
        meta,
        id,
        isSeries,
        currentSeason,
        currentEpisode,
        addons,
        safeUrl,
        resetInitialLoadState,
        navigation,
        streamsList,
        selectedStreamIndex,
        initialQuality,
    ]);

    // Proactively refresh stream from provider/addon if safeUrl is missing on mount
    const missingUrlRefreshAttemptedRef = useRef(false);
    useEffect(() => {
        if (safeUrl) {
            missingUrlRefreshAttemptedRef.current = false;
            return;
        }
        if (isResolvingNextEpRef.current || isResolvingNextEp) {
            return;
        }
        if (!missingUrlRefreshAttemptedRef.current && canAutoRefreshMissingUrl) {
            missingUrlRefreshAttemptedRef.current = true;
            console.log('[PlayerScreen] Mount: Initial stream URL missing, auto-fetching stream from provider/addons');
            void refreshCurrentStream(true);
        }
    }, [safeUrl, canAutoRefreshMissingUrl, isResolvingNextEp, refreshCurrentStream]);

    const onVlcError = useCallback((errEvent) => {
        if (isClosingRef.current || isResolvingNextEpRef.current) {
            console.log('[PlayerScreen][EpisodeSwitch] Ignoring VLC error during teardown/transition', {
                episodeKey,
                isClosing: isClosingRef.current,
                isResolvingNextEp: isResolvingNextEpRef.current,
            });
            return;
        }
        const errSession = getGatewaySessionFromUrl(safeUrl);
        console.warn('[PlayerScreen][EpisodeSwitch] VLC playback error', {
            episodeKey,
            infoHash: errSession?.infoHash || null,
            fileIdx: errSession?.fileIdx ?? null,
            url: safeUrl,
            error: errEvent?.nativeEvent || errEvent || null,
        });
        // Stream has already delivered playback data — this is a mid-play warning/error, NOT an initial link failure!
        const hasStartedPlayback = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;

        if (hasStartedPlayback) {
            console.log('[PlayerScreen] onVlcError: Mid-play error detected, scheduling watchdog debounce');
            if ((Date.now() - lastProgressRealTimeMsRef.current) >= 1500) {
                setIsBuffering(true);
            }
            startErrorDebounce();
            const isLocalErrTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
            if (!isLocalErrTarget && !midPlayErrorRecoveryTimerRef.current) {
                const errorAtMs = Date.now();
                midPlayErrorRecoveryTimerRef.current = setTimeout(() => {
                    midPlayErrorRecoveryTimerRef.current = null;
                    if (!isMountedRef.current || isClosingRef.current || isResolvingNextEpRef.current) return;
                    if (lastProgressRealTimeMsRef.current < errorAtMs) {
                        const isBufferRefilling = lastBufferEventMsRef.current >= errorAtMs;
                        handleResumeStallRef.current?.(!isBufferRefilling);
                    }
                }, 3500);
            }
            return;
        }

        const isLocalTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
        // Detect if this is a local gateway URL (127.0.0.1 / localhost / [::1]).
        const isGatewayUrl = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);

        // Silently retry transient connection failures before refreshing/surfacing an error card:
        // up to 5 attempts (5s apart) for local torrent gateway warm-up, and 2 attempts (2s apart)
        // for direct HTTP/HLS streams.
        const MAX_AUTO_RETRIES = isGatewayUrl ? 5 : 2;
        if (safeUrl && !isLocalTarget && !hasStartedPlayback && autoRetryCountRef.current < MAX_AUTO_RETRIES) {
            if (autoRetryTimerRef.current) return;
            autoRetryCountRef.current += 1;
            const attemptNum = autoRetryCountRef.current;

            if (isGatewayUrl) {
                // Proactively verify/restart gateway if it went down
                try {
                    const { verifyAndRestartPolling } = require('../utils/GatewayReady');
                    verifyAndRestartPolling().catch(() => {});
                } catch (_) {}
            }

            const retryDelayMs = isGatewayUrl ? 5000 : 2000;
            autoRetryTimerRef.current = setTimeout(() => {
                autoRetryTimerRef.current = null;
                if (!isMountedRef.current) return;
                console.log(`[PlayerScreen] Auto-retrying VLC stream connection (attempt ${attemptNum}/${MAX_AUTO_RETRIES})`);
                const carryPos = Math.max(
                    0,
                    seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || savedPositionRef.current || 0
                );
                // Full VLC remount — identical to what retryPlayback() does, preserving position if already progressed.
                resetInitialLoadState();
                if (Number.isFinite(carryPos) && carryPos > 2) {
                    savedPositionRef.current = carryPos;
                    explicitStartTimeRef.current = carryPos;
                    explicitStartConsumedRef.current = false;
                    initialSeekDoneRef.current = false;
                    pendingResumeTargetRef.current = carryPos;
                    seekPositionRef.current = carryPos;
                } else {
                    seekPositionRef.current = 0;
                }
                lastProgressTimeRef.current = 0;
                seekTargetRef.current = carryPos > 2 ? carryPos : 0;
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                setIsGatewayError(false);
                setErrorMsg('');
                setIsBuffering(true);
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
            }, retryDelayMs);
            return;
        }

        // If a server/quality switch never started playing after auto-retries,
        // automatically revert to the previous working stream at the preserved timestamp.
        if (isStreamSwitchPendingRef.current && !hasStartedPlayback && prevStreamSnapshotRef.current) {
            if (revertToPreviousStreamRef.current?.()) {
                return;
            }
        }

        // If the stream never started playing (e.g. expired direct link from Continue Watching),
        // automatically attempt to refresh the stream link from provider/addons (capped at MAX_AUTO_REFRESHES)!
        if (!isLocalTarget && !hasStartedPlayback && autoRefreshCountRef.current < MAX_AUTO_REFRESHES && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            cancelErrorDebounce();
            console.log(`[PlayerScreen] Initial stream failed/expired, attempting automatic stream refresh (${autoRefreshCountRef.current + 1}/${MAX_AUTO_REFRESHES})`);
            refreshCurrentStream().then((refreshed) => {
                if (!refreshed) {
                    startErrorDebounce();
                }
            }).catch(() => {
                startErrorDebounce();
            });
            return;
        }

        // Mid-play/initial errors get scheduled through the watchdog helper
        startErrorDebounce();
    }, [safeUrl, episodeKey, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons, resetInitialLoadState]);

    const onVlcStopped = useCallback(() => {
        if (
            isClosingRef.current ||
            isResolvingNextEpRef.current ||
            !isPlayingRef.current ||
            Boolean(autoNextCancelRef.current)
        ) {
            return;
        }
        const dur = getEffectiveDurationRef.current();
        const ct = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (dur > 0 && ct >= Math.max(0, dur - 3)) {
            return;
        }
        console.warn('[PlayerScreen] VLC emitted Stopped unexpectedly while playing; recovering playback');
        if (!hasReceivedProgressRef.current) {
            onVlcError({ reason: 'vlc-stopped-before-start' });
            return;
        }
        handleResumeStallRef.current?.(true);
    }, [onVlcError]);

    // FIX[4]: retryPlayback now fully resets all seek/position refs so that
    // seekBy() always compounds from 0 after a retry, not from the old position.
    const retryPlayback = useCallback(() => {
        cancelErrorDebounce();
        cancelAutoRetry();
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        if (prematureEndTimerRef.current) {
            clearTimeout(prematureEndTimerRef.current);
            prematureEndTimerRef.current = null;
        }
        if (midPlayErrorRecoveryTimerRef.current) {
            clearTimeout(midPlayErrorRecoveryTimerRef.current);
            midPlayErrorRecoveryTimerRef.current = null;
        }
        autoRetryCountRef.current = 0; // manual retry resets auto-retry budget
        autoRefreshCountRef.current = 0; // manual retry resets auto-refresh budget
        playbackRetryRef.current = NO_VLC_RETRY_STATE;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;

        // Proactively verify/restart gateway if it's down
        try {
            const { verifyAndRestartPolling } = require('../utils/GatewayReady');
            verifyAndRestartPolling().catch(() => {});
        } catch (_) {}

        const carryPos = Math.max(
            0,
            seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || savedPositionRef.current || 0
        );
        const triggerFallbackRemount = () => {
            resetInitialLoadState();
            if (Number.isFinite(carryPos) && carryPos > 2) {
                savedPositionRef.current = carryPos;
                explicitStartTimeRef.current = carryPos;
                explicitStartConsumedRef.current = false;
                initialSeekDoneRef.current = false;
            } else {
                initialSeekDoneRef.current = explicitStartTimeRef.current === 0 || (
                    !explicitStartConsumedRef.current && explicitStartTimeRef.current === null && route.params?.startTime === 0
                );
            }
            lastProgressTimeRef.current = 0;
            seekPositionRef.current = 0;
            seekTargetRef.current = 0;
            isSeekingRef.current = false;
            if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
            setIsGatewayError(false);
            errorMsgRef.current = '';
            setErrorMsg('');
            setIsBuffering(true);
            isPlayingRef.current = true;
            setIsPlaying(true);
            setRetryKey((k) => k + 1);
        };

        // If provider/addon is available, attempt to refresh stream link fresh on retry
        const isLocalTargetRetry = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
        if (!isLocalTargetRetry && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            refreshCurrentStream(true).then((refreshed) => {
                if (refreshed) return;
                triggerFallbackRemount();
            }).catch(() => {
                triggerFallbackRemount();
            });
            return;
        }

        triggerFallbackRemount();
    }, [cancelErrorDebounce, cancelAutoRetry, route.params, addons, refreshCurrentStream, safeUrl, resetInitialLoadState]);

    useEffect(() => {
        if (!safeUrl && isResolvingNextEpRef.current) {
            return;
        }
        if (skipNextSafeUrlResetRef.current) {
            skipNextSafeUrlResetRef.current = false;
            return;
        }
        // Reset initial-frame loading gate when source URL changes.
        resetInitialLoadState();
        const preservedStartPos = (
            explicitStartTimeRef.current !== null &&
            !explicitStartConsumedRef.current &&
            explicitStartTimeRef.current > 2
        ) ? explicitStartTimeRef.current : 0;
        initialSeekDoneRef.current = preservedStartPos <= 2 && (
            explicitStartTimeRef.current === 0 ||
            (!explicitStartConsumedRef.current && explicitStartTimeRef.current === null && route.params?.startTime === 0)
        );
        pendingResumeTargetRef.current = preservedStartPos;
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = preservedStartPos > 0 ? preservedStartPos : 0;
        seekTargetRef.current = preservedStartPos > 0 ? preservedStartPos : 0;
        isSeekingRef.current = false;
        manualSeekPerformedRef.current = false;
        gatewaySessionPausedRef.current = false;
        autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
        playbackRetryRef.current = NO_VLC_RETRY_STATE;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        exitProgressPersistedRef.current = false;
        errorMsgRef.current = '';
        setErrorMsg('');
        setIsGatewayError(false);
        setIsBuffering(Boolean(safeUrl));
        if (safeUrl && !isClosingRef.current && !isResolvingNextEpRef.current && appStateRef.current === 'active') {
            isPlayingRef.current = true;
            setIsPlaying(true);
        }
        cancelErrorDebounce();
        cancelAutoRetry();
    }, [safeUrl, cancelErrorDebounce, cancelAutoRetry]);

    // Initial-connect watchdog: if VLC hangs silently without firing onLoad,
    // onProgress, or onError, escalate to onVlcError so retry/refresh recovery
    // runs instead of keeping the player stuck on the initial loader forever.
    useEffect(() => {
        if (!shouldTriggerInitialConnectTimeout({
            showInitialLoad,
            overlayDismissed: overlayDismissedRef.current,
            isReadyToPlay,
            hasUrl: Boolean(effectiveVlcUrl),
            isPlaying,
            hasError: Boolean(errorMsg),
            isResolvingNextEp,
            isExiting,
            hasReceivedProgress: hasReceivedProgressRef.current,
            progressTicks: progressTicksRef.current,
        })) {
            return undefined;
        }
        const isGatewayUrl = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
        const timeoutMs = getInitialConnectTimeoutMs({
            isLocalFile: isLocalFileRef.current,
            isGatewayUrl,
            isTV: Platform.isTV,
        });
        const watchdogTimer = setTimeout(() => {
            if (!isMountedRef.current) return;
            if (!shouldTriggerInitialConnectTimeout({
                showInitialLoad: !overlayDismissedRef.current,
                overlayDismissed: overlayDismissedRef.current,
                isReadyToPlay,
                hasUrl: Boolean(effectiveVlcUrl),
                isPlaying: isPlayingRef.current,
                hasError: Boolean(errorMsgRef.current),
                isResolvingNextEp: isResolvingNextEpRef.current,
                isExiting,
                hasReceivedProgress: hasReceivedProgressRef.current,
                progressTicks: progressTicksRef.current,
            })) {
                return;
            }
            console.warn(`[PlayerScreen] Initial connect timed out after ${timeoutMs}ms; escalating to stream recovery`);
            onVlcError();
        }, timeoutMs);
        return () => clearTimeout(watchdogTimer);
    }, [showInitialLoad, isReadyToPlay, effectiveVlcUrl, isPlaying, errorMsg, isResolvingNextEp, isExiting, safeUrl, retryKey, onVlcError]);

    // When switching languageUrls causes audioUrl to change without changing safeUrl,
    // preserve the current playback position instead of resetting to 0.
    const prevAudioUrlRef = useRef(audioUrl);
    const prevSafeUrlForAudioRef = useRef(safeUrl);
    useEffect(() => {
        const safeUrlChanged = prevSafeUrlForAudioRef.current !== safeUrl;
        prevSafeUrlForAudioRef.current = safeUrl;
        if (prevAudioUrlRef.current === audioUrl) return;
        prevAudioUrlRef.current = audioUrl;
        if (safeUrlChanged) return;

        const resumePos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || 0);
        if (resumePos > 2) {
            savedPositionRef.current = resumePos;
            initialSeekDoneRef.current = false;
            manualSeekPerformedRef.current = false;
            explicitStartTimeRef.current = resumePos;
            explicitStartConsumedRef.current = false;
            if (route.params?.startTime !== undefined) {
                navigation.setParams({ startTime: resumePos });
            }
        }
        resetInitialLoadState();
        lastProgressTimeRef.current = 0;
        isSeekingRef.current = false;
        autoRetryCountRef.current = 0;
        setErrorMsg('');
        setIsBuffering(true);
        cancelErrorDebounce();
        cancelAutoRetry();
    }, [audioUrl, safeUrl, resetInitialLoadState, route.params?.startTime, navigation, cancelErrorDebounce, cancelAutoRetry]);

    // --- Playback controls -----------------------------------------------------

    const handleResumeStall = useCallback((forceFullRemount = false) => {
        console.log(`[PlayerScreen] Resume stall detected (forceRemount=${forceFullRemount}), recovering playback...`);
        setIsBuffering(true);

        const isGatewayStream = isLocalGatewayStreamUrl(safeUrl);
        if (isGatewayStream) {
            resumeGatewaySession(safeUrl).catch(() => {});
        }

        const baselinePos = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : seekPositionRef.current;
        const stallDecision = evaluateStallRecoveryAction({
            forceFullRemount,
            isLocalFile: isLocalFileRef.current,
            isTV: Platform.isTV,
            nowMs: Date.now(),
            lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
            lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
            lastBufferEventMs: lastBufferEventMsRef.current || 0,
            lastBufferRate: lastBufferRateRef.current,
        });

        if (stallDecision.action === 'wait') {
            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = setTimeout(() => {
                resumeStallWatchdogRef.current = null;
                if (!isMountedRef.current || !isPlayingRef.current) return;
                const checkNowMs = Date.now();
                const checkSinceProgressMs = checkNowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
                const hasAdvanced = Math.abs(lastProgressTimeRef.current - baselinePos) > 0.25 &&
                    checkSinceProgressMs < 2500;
                if (hasAdvanced || checkSinceProgressMs < 2500) {
                    clearBufferingUi();
                    return;
                }
                const nextDecision = evaluateStallRecoveryAction({
                    forceFullRemount: false,
                    isLocalFile: isLocalFileRef.current,
                    isTV: Platform.isTV,
                    nowMs: checkNowMs,
                    lastProgressRealTimeMs: lastProgressRealTimeMsRef.current,
                    lastSeekIssuedMs: lastSeekIssuedMsRef.current || 0,
                    lastBufferEventMs: lastBufferEventMsRef.current || 0,
                    lastBufferRate: lastBufferRateRef.current,
                });
                if (nextDecision.action === 'wait') {
                    // Buffer is making monotonic refill progress below ceiling — stay alive without remounting.
                    handleResumeStall(false);
                    return;
                }
                handleResumeStall(true);
            }, stallDecision.waitMs);
            return;
        }

        // Socket is genuinely dead (or hit the hard wall-clock stall ceiling):
        // perform at most one controlled remount at the exact preserved timestamp per 60s
        // of stable playback, then try a forced URL refresh before surfacing an error.
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        const remountResumePos = Math.max(
            0,
            seekPositionRef.current || baselinePos || savedPositionRef.current || 0
        );
        const streamIdentity = effectiveVlcUrl || safeUrl;
        const recovery = decideVlcPlaybackRecovery(playbackRetryRef.current, streamIdentity, Date.now());
        if (recovery.action !== 'retry') {
            const isGatewayTarget = isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl);
            const hasRefreshSource = Boolean(
                route.params?.targetProvider ||
                route.params?.targetAddonId ||
                (addons && addons.length > 0) ||
                getInbuiltAddons().length > 0
            );
            if (!isLocalFileRef.current && !isGatewayTarget && hasRefreshSource && autoRefreshCountRef.current < MAX_AUTO_REFRESHES) {
                autoRefreshCountRef.current += 1;
                if (remountResumePos > 2) {
                    savedPositionRef.current = remountResumePos;
                    explicitStartTimeRef.current = remountResumePos;
                    explicitStartConsumedRef.current = false;
                    seekPositionRef.current = remountResumePos;
                }
                console.log('[PlayerScreen] Dead-stream remount budget exhausted; forcing stream URL refresh');
                refreshCurrentStream(true).then((refreshed) => {
                    if (!refreshed && isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                }).catch(() => {
                    if (isMountedRef.current) {
                        startErrorDebounce(500);
                    }
                });
                return;
            }
            console.warn('[PlayerScreen] Dead-stream recovery budget exhausted; escalating to playback error');
            startErrorDebounce(500);
            return;
        }
        playbackRetryRef.current = recovery.state;

        savedPositionRef.current = remountResumePos;
        if (remountResumePos > 2) {
            explicitStartTimeRef.current = remountResumePos;
            explicitStartConsumedRef.current = false;
            pendingResumeTargetRef.current = remountResumePos;
            seekPositionRef.current = remountResumePos;
            seekTargetRef.current = remountResumePos;
        } else if (explicitStartConsumedRef.current || explicitStartTimeRef.current === null) {
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
        }
        initialSeekDoneRef.current = remountResumePos <= 2;
        manualSeekPerformedRef.current = false;
        hasReceivedProgressRef.current = false;
        progressTicksRef.current = 0;
        vlcNativeDurationRef.current = 0;
        isFirstFrameRenderedRef.current = false;
        isSeekingRef.current = false;
        liveProgressStreakRef.current = 0;
        lastBufferRateRef.current = 100;
        stallBufferHighWaterRef.current = 0;
        lastSeekIssuedMsRef.current = Date.now();
        lastProgressRealTimeMsRef.current = Date.now();
        lastBufferEventMsRef.current = Date.now();
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, effectiveVlcUrl, clearBufferingUi, startErrorDebounce, refreshCurrentStream, route.params, addons]);
    handleResumeStallRef.current = handleResumeStall;

    const startResumeStallWatchdog = useCallback(() => {
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
        }
        resumeWatchdogStartTimeRef.current = Date.now();
        const recordedProgressTime = lastProgressTimeRef.current;

        resumeStallWatchdogRef.current = setTimeout(() => {
            resumeStallWatchdogRef.current = null;
            if (!isMountedRef.current || !isPlayingRef.current) return;
            // If currentTime has not advanced since resuming, hand off to stall handler
            // (which will wait patiently if VLC is actively refilling its buffer).
            if (lastProgressTimeRef.current <= recordedProgressTime + 0.05) {
                handleResumeStall(false);
            }
        }, 6000);
    }, [handleResumeStall]);

    // Active playback stall watchdog: monitors playback liveness during active playback.
    // Surfaces the buffering spinner after 2.5s of freeze, but treats the stream as alive
    // while bufferRate events are advancing — only triggers recovery when BOTH playback
    // progress and buffer refill are completely frozen for 16s (mobile) / 20s (TV).
    useEffect(() => {
        if (!isPlaying || isExiting) return;

        const startedAtMs = Date.now();
        lastProgressRealTimeMsRef.current = startedAtMs;
        lastBufferEventMsRef.current = startedAtMs;

        const stallInterval = setInterval(() => {
            const nowMs = Date.now();
            const stallGuardArgs = {
                isMounted: isMountedRef.current,
                overlayDismissed: overlayDismissedRef.current,
                isSeeking: isSeekingRef.current,
                pendingSeekActive: pendingSeekTimerRef.current !== null,
                isDraggingTimeline: isDraggingTimelineRef.current,
                isResolvingNextEp: isResolvingNextEpRef.current,
                trimActive: trimActiveRef.current,
                isPlaying,
                nowMs,
            };
            // Hard suppression (seeking, dragging, not playing...) - ignore entirely.
            if (shouldSuppressStallRecovery({ ...stallGuardArgs, lastSeekIssuedMs: 0 })) {
                lastProgressRealTimeMsRef.current = nowMs;
                lastBufferEventMsRef.current = nowMs;
                return;
            }
            const inPostSeekCooldown = shouldSuppressStallRecovery({
                ...stallGuardArgs,
                lastSeekIssuedMs: lastSeekIssuedMsRef.current,
            });

            const stalledDurationMs = nowMs - Math.max(lastProgressRealTimeMsRef.current, lastSeekIssuedMsRef.current || 0);
            const bufferFrozenMs = nowMs - Math.max(
                lastBufferEventMsRef.current || 0,
                lastProgressRealTimeMsRef.current,
                lastSeekIssuedMsRef.current || 0
            );
            const recoveryThresholdMs = isLocalFileRef.current ? 6000 : (Platform.isTV ? 20000 : 16000);

            if (stalledDurationMs >= 2500 && (lastBufferRateRef.current < 100 || stalledDurationMs >= 4500)) {
                if (!isStallBufferingRef.current) {
                    isStallBufferingRef.current = true;
                    setIsBuffering(true);
                }

                if (
                    !inPostSeekCooldown &&
                    !resumeStallWatchdogRef.current &&
                    stalledDurationMs >= recoveryThresholdMs &&
                    bufferFrozenMs >= recoveryThresholdMs
                ) {
                    resumeWatchdogStartTimeRef.current = nowMs;
                    handleResumeStall(false);
                }
            }
        }, 1000);

        return () => {
            clearInterval(stallInterval);
        };
    }, [isPlaying, isExiting, handleResumeStall]);

    const togglePlayPause = useCallback(() => {
        autoNextCancelRef.current?.();
        if (Platform.OS === 'android') {
            try { Vibration.vibrate(15); } catch (_) {}
        }
        playBtnScale.setValue(0.84);
        Animated.spring(playBtnScale, {
            toValue: 1,
            friction: 4,
            tension: 160,
            useNativeDriver: true,
        }).start();
        const next = !isPlayingRef.current;
        isPlayingRef.current = next;
        setIsPlaying(next);
        if (!next) {
            if (bufferingTimerRef.current) {
                clearTimeout(bufferingTimerRef.current);
                bufferingTimerRef.current = null;
            }
            if (resumeStallWatchdogRef.current) {
                clearTimeout(resumeStallWatchdogRef.current);
                resumeStallWatchdogRef.current = null;
            }
            setIsBuffering(false);
            const pos = seekPositionRef.current;
            const dur = vlcDurationRef.current;
            if (routeId && pos > 5) {
                if (dur > 0 && pos >= dur * 0.90) {
                    void ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                    void ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                } else {
                    saveCurrentProgressRef.current?.(pos, dur);
                }
            }
        } else {
            if (bufferingTimerRef.current) clearTimeout(bufferingTimerRef.current);
            bufferingTimerRef.current = setTimeout(() => {
                bufferingTimerRef.current = null;
                if (isPlayingRef.current && isMountedRef.current && lastBufferRateRef.current < 100 && !isSeekingRef.current) {
                    setIsBuffering(true);
                }
            }, 350);
            startResumeStallWatchdog();
        }
        setIsControlsVisible(true);
    }, [routeId, safeUrl, title, poster, finalBackground, mediaTitle, currentSeason, currentEpisode, isSeries, startResumeStallWatchdog, playBtnScale]);

    const startBoost = useCallback(() => {
        if (boostResetTimerRef.current) {
            clearTimeout(boostResetTimerRef.current);
            boostResetTimerRef.current = null;
        }
        boostActivatedRef.current = false;
        if (boostTimerRef.current) return;
        boostTimerRef.current = setTimeout(() => {
            boostTimerRef.current = null;
            boostActivatedRef.current = true;
            isBoostingRef.current = true;
            boostRestoreIndexRef.current = speedIndexRef.current;
            // 2.0x lives at a fixed index of SPEED_OPTIONS — never mutate the
            // module-level array (a previous push() grew it on every boost).
            const TWO_X_INDEX = SPEED_OPTIONS.indexOf(2);
            setSpeedIndex(TWO_X_INDEX);
            setIsBoosting(true);
            Animated.timing(boostToastAnim, { toValue: 1, duration: 160, useNativeDriver: true }).start();
        }, 450);
    }, [boostToastAnim, speedIndexRef, setSpeedIndex]);

    const handlePlayBtnLongPress = useCallback(() => {
        boostActivatedRef.current = true;
    }, []);

    const endBoost = useCallback(() => {
        if (boostTimerRef.current) {
            clearTimeout(boostTimerRef.current);
            boostTimerRef.current = null;
        }
        if (boostActivatedRef.current) {
            if (boostResetTimerRef.current) clearTimeout(boostResetTimerRef.current);
            boostResetTimerRef.current = setTimeout(() => {
                boostResetTimerRef.current = null;
                boostActivatedRef.current = false;
            }, 50);
        }
        if (!isBoostingRef.current && !isBoosting) return;
        isBoostingRef.current = false;
        setSpeedIndex(boostRestoreIndexRef.current);
        setIsBoosting(false);
        Animated.timing(boostToastAnim, { toValue: 0, duration: 200, useNativeDriver: true }).start();
    }, [isBoosting, boostToastAnim, setSpeedIndex]);

    const handlePlayPausePress = useCallback(() => {
        if (boostActivatedRef.current) {
            boostActivatedRef.current = false;
            return;
        }
        togglePlayPause();
    }, [togglePlayPause]);

    const seekBy = useCallback((deltaSec, showControls = false, debounceMs = 70) => {
        const base = pendingSeekTargetRef.current !== null
            ? pendingSeekTargetRef.current
            : (seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : 0));
        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        // Critical guard for download-only / progressive streams:
        // react-native-vlc-media-player requires a relative position ratio (0.0 - 1.0)
        // and native length/seekable capability. If duration is unknown or the stream is
        // unseekable, calling vlc.seek(...) would reset playback to 0:00.
        const seekCheck = canSeekPlaybackStream({
            effectiveDuration: dur,
            nativeDuration: vlcNativeDurationRef.current,
            isSeekable: isVlcSeekableRef.current,
            isNetwork: Boolean(safeUrlRef.current && !isLocalFileRef.current),
            progressTicks: progressTicksRef.current,
            isLocalFile: isLocalFileRef.current,
        });
        if (!seekCheck.canSeek) {
            if (seekCheck.reason === 'unknown-duration') {
                console.warn('[PlayerScreen] seekBy ignored: stream duration is unknown, preventing reset to 0');
            } else {
                const nowToast = Date.now();
                if (nowToast - lastSeekBlockedToastMsRef.current >= 2500) {
                    lastSeekBlockedToastMsRef.current = nowToast;
                    showQuickToastRef.current?.('Seeking unavailable on this download host', 'alert-circle-outline');
                }
                console.warn(`[PlayerScreen] seekBy ignored (${seekCheck.reason}), preventing reset to 0`);
            }
            return false;
        }

        const maxSeekTarget = dur > 1 ? Math.max(0, dur - 1) : Math.max(0, dur - 0.25);
        const target = clamp(base + deltaSec, 0, maxSeekTarget);
        const isBurstContinuation = pendingSeekTimerRef.current !== null || pendingSeekTargetRef.current !== null || isSeekingRef.current;
        manualSeekPerformedRef.current = true;
        initialSeekDoneRef.current = true;
        pendingResumeTargetRef.current = 0;
        explicitStartTimeRef.current = null;
        explicitStartConsumedRef.current = true;
        if (autoNextCancelRef.current && isSeekAwayFromEnd(target, dur)) {
            autoNextCancelRef.current();
        }
        seekGenerationRef.current += 1;
        const tapGen = seekGenerationRef.current;
        pendingSeekTargetRef.current = target;
        seekPositionRef.current = target;
        seekTargetRef.current = target;
        if (!isBurstContinuation) {
            seekStartPosRef.current = lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : base;
        }
        isSeekingRef.current = true;
        lastSeekIssuedMsRef.current = Date.now();

        setCurrentTime(target);
        if (showControls) {
            setIsControlsVisible(true);
        }

        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }

        const executeSeekAction = (targetSec) => {
            if (seekGenerationRef.current !== tapGen) return;
            const currentDur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
            if (currentDur <= 0) return;
            const currentMaxTarget = currentDur > 1 ? Math.max(0, currentDur - 1) : Math.max(0, currentDur - 0.25);
            const finalPos = clamp(targetSec, 0, currentMaxTarget);
            const nowMs = Date.now();
            seekPositionRef.current = finalPos;
            isSeekingRef.current = true;
            seekTargetRef.current = finalPos;
            lastSeekIssuedMsRef.current = nowMs;
            lastProgressRealTimeMsRef.current = nowMs;

            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            seekTimeoutRef.current = setTimeout(() => {
                if (seekGenerationRef.current === tapGen) {
                    isSeekingRef.current = false;
                }
            }, SEEK_SETTLE_TIMEOUT_MS);

            seekSeqRef.current += 1;
            const ratio = computeVlcSeekRatio({
                targetSec: finalPos,
                nativeDuration: vlcNativeDurationRef.current,
                effectiveDuration: currentDur,
                seq: seekSeqRef.current,
            });
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try {
                    vlcPlayerRef.current.seek(ratio);
                } catch (_) {}
            }
        };

        const effectiveDebounceMs = debounceMs === 70 ? SEEK_COALESCE_DEBOUNCE_MS : debounceMs;
        if (effectiveDebounceMs > 0) {
            pendingSeekTimerRef.current = setTimeout(() => {
                pendingSeekTimerRef.current = null;
                const finalTarget = pendingSeekTargetRef.current !== null ? pendingSeekTargetRef.current : target;
                pendingSeekTargetRef.current = null;
                executeSeekAction(finalTarget);
            }, effectiveDebounceMs);
        } else {
            pendingSeekTargetRef.current = null;
            executeSeekAction(target);
        }
        return true;
    }, []);

    // Enhanced 10s seek button press triggers with tactile spring physics, dynamic burst accumulator, and haptics
    const triggerRewindBtnPress = useCallback(() => {
        if (!seekBy(-SEEK_STEP_S)) return;
        if (Platform.OS === 'android') {
            try { Vibration.vibrate(15); } catch (_) {}
        }
        rewindBtnScale.stopAnimation();
        rewindBtnRotate.stopAnimation();
        Animated.parallel([
            Animated.sequence([
                Animated.timing(rewindBtnScale, {
                    toValue: 0.84,
                    duration: 80,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(rewindBtnScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 160,
                    useNativeDriver: true,
                }),
            ]),
            Animated.sequence([
                Animated.timing(rewindBtnRotate, {
                    toValue: -1,
                    duration: 90,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(rewindBtnRotate, {
                    toValue: 0,
                    friction: 4.5,
                    tension: 130,
                    useNativeDriver: true,
                }),
            ]),
        ]).start();

        // Accumulate burst seconds for dynamic visual feedback badge
        if (seekBurstTimerRef.current) clearTimeout(seekBurstTimerRef.current);
        const prevDirection = seekBurstCountRef.current.direction;
        const newSeconds = prevDirection === 'rewind' ? seekBurstCountRef.current.seconds + SEEK_STEP_S : SEEK_STEP_S;
        seekBurstCountRef.current = { direction: 'rewind', seconds: newSeconds };
        setSeekBurst({ direction: 'rewind', seconds: newSeconds });

        seekBurstAnim.stopAnimation();
        Animated.sequence([
            Animated.timing(seekBurstAnim, {
                toValue: 1.18,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
            Animated.spring(seekBurstAnim, {
                toValue: 1,
                friction: 4,
                tension: 160,
                useNativeDriver: true,
            }),
        ]).start();

        seekBurstTimerRef.current = setTimeout(() => {
            Animated.timing(seekBurstAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.ease),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) {
                    setSeekBurst(null);
                    seekBurstCountRef.current = { direction: null, seconds: 0 };
                    seekBurstTimerRef.current = null;
                }
            });
        }, 950);

        setLastInteraction(Date.now());
    }, [rewindBtnScale, rewindBtnRotate, seekBurstAnim, seekBy, setLastInteraction]);

    const triggerForwardBtnPress = useCallback(() => {
        if (!seekBy(SEEK_STEP_S)) return;
        if (Platform.OS === 'android') {
            try { Vibration.vibrate(15); } catch (_) {}
        }
        forwardBtnScale.stopAnimation();
        forwardBtnRotate.stopAnimation();
        Animated.parallel([
            Animated.sequence([
                Animated.timing(forwardBtnScale, {
                    toValue: 0.84,
                    duration: 80,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(forwardBtnScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 160,
                    useNativeDriver: true,
                }),
            ]),
            Animated.sequence([
                Animated.timing(forwardBtnRotate, {
                    toValue: 1,
                    duration: 90,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(forwardBtnRotate, {
                    toValue: 0,
                    friction: 4.5,
                    tension: 130,
                    useNativeDriver: true,
                }),
            ]),
        ]).start();

        // Accumulate burst seconds for dynamic visual feedback badge
        if (seekBurstTimerRef.current) clearTimeout(seekBurstTimerRef.current);
        const prevDirection = seekBurstCountRef.current.direction;
        const newSeconds = prevDirection === 'forward' ? seekBurstCountRef.current.seconds + SEEK_STEP_S : SEEK_STEP_S;
        seekBurstCountRef.current = { direction: 'forward', seconds: newSeconds };
        setSeekBurst({ direction: 'forward', seconds: newSeconds });

        seekBurstAnim.stopAnimation();
        Animated.sequence([
            Animated.timing(seekBurstAnim, {
                toValue: 1.18,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
            Animated.spring(seekBurstAnim, {
                toValue: 1,
                friction: 4,
                tension: 160,
                useNativeDriver: true,
            }),
        ]).start();

        seekBurstTimerRef.current = setTimeout(() => {
            Animated.timing(seekBurstAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.ease),
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) {
                    setSeekBurst(null);
                    seekBurstCountRef.current = { direction: null, seconds: 0 };
                    seekBurstTimerRef.current = null;
                }
            });
        }, 950);

        setLastInteraction(Date.now());
    }, [forwardBtnScale, forwardBtnRotate, seekBurstAnim, seekBy, setLastInteraction]);

    // Android TV remote control event handler. Declared here (after seekBy and
    // togglePlayPause) because its dependency array is evaluated during render.
    useEffect(() => {
        if (!Platform.isTV) return undefined;

        const tvHandler = new TVEventHandler();
        tvHandler.enable(null, (cmp, evt) => {
            if (!evt) return;
            const { eventType, eventKeyAction } = evt;
            if (eventKeyAction === 1) return; // ignore key up events, act on key down

            if (isLockedRef.current) {
                flashUnlockHint();
                return;
            }

            // Debounce setLastInteraction to prevent cascade control-hide timer
            // re-fires from rapid D-pad key repeats on TV. Only update if the
            // last update was more than TV_INTERACTION_DEBOUNCE_MS ago.
            const nowMs = Date.now();
            if (nowMs - lastInteractionUpdateMsRef.current >= TV_INTERACTION_DEBOUNCE_MS) {
                lastInteractionUpdateMsRef.current = nowMs;
                setLastInteraction(nowMs);
            }

            if (!isControlsVisible) {
                // If controls are hidden, any button except back will show them
                if (eventType !== 'back') {
                    setIsControlsVisible(true);
                } else {
                    // Back button when controls are hidden exits the player
                    handleCloseRef.current?.();
                }
                return;
            }

            // If controls are visible:
            switch (eventType) {
                case 'left':
                    if (isProgressBarFocused) {
                        seekBy(-SEEK_STEP_S);
                        // Trigger ripple animation
                        doubleTapLeftAnim.setValue(0);
                        Animated.sequence([
                            Animated.timing(doubleTapLeftAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
                            Animated.timing(doubleTapLeftAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
                        ]).start();
                    }
                    break;
                case 'right':
                    if (isProgressBarFocused) {
                        seekBy(SEEK_STEP_S);
                        // Trigger ripple animation
                        doubleTapRightAnim.setValue(0);
                        Animated.sequence([
                            Animated.timing(doubleTapRightAnim, { toValue: 1, duration: 180, useNativeDriver: true }),
                            Animated.timing(doubleTapRightAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
                        ]).start();
                    }
                    break;
                case 'playPause':
                    togglePlayPause();
                    break;
                case 'play':
                    setIsPlaying(true);
                    break;
                case 'pause':
                    setIsPlaying(false);
                    break;
                case 'fastForward':
                    seekBy(SEEK_STEP_S, true);
                    break;
                case 'rewind':
                    seekBy(-SEEK_STEP_S, true);
                    break;
                case 'back':
                    // Back button when controls are visible hides them
                    setIsControlsVisible(false);
                    break;
                default:
                    break;
            }
        });

        return () => {
            tvHandler.disable();
        };
    }, [isControlsVisible, isProgressBarFocused, seekBy, togglePlayPause, doubleTapLeftAnim, doubleTapRightAnim, flashUnlockHint]);

    const seekTo = useCallback((seconds, preSeekPos = null) => {
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;

        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        const seekCheck = canSeekPlaybackStream({
            effectiveDuration: dur,
            nativeDuration: vlcNativeDurationRef.current,
            isSeekable: isVlcSeekableRef.current,
            isNetwork: Boolean(safeUrlRef.current && !isLocalFileRef.current),
            progressTicks: progressTicksRef.current,
            isLocalFile: isLocalFileRef.current,
        });
        if (!seekCheck.canSeek) {
            if (seekCheck.reason !== 'unknown-duration') {
                const nowToast = Date.now();
                if (nowToast - lastSeekBlockedToastMsRef.current >= 2500) {
                    lastSeekBlockedToastMsRef.current = nowToast;
                    showQuickToastRef.current?.('Seeking unavailable on this download host', 'alert-circle-outline');
                }
            }
            return;
        }
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;
        const maxSeekTarget = dur > 1 ? Math.max(0, dur - 1) : Math.max(0, dur - 0.25);
        const target = clamp(seconds, 0, maxSeekTarget);
        manualSeekPerformedRef.current = true;
        initialSeekDoneRef.current = true;
        pendingResumeTargetRef.current = 0;
        explicitStartTimeRef.current = null;
        explicitStartConsumedRef.current = true;
        const startPos = (preSeekPos !== undefined && preSeekPos !== null && Number.isFinite(Number(preSeekPos)))
            ? Number(preSeekPos)
            : (lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : (seekPositionRef.current || 0));
        const nowMs = Date.now();
        seekGenerationRef.current += 1;
        const seekGen = seekGenerationRef.current;
        seekStartPosRef.current = startPos;
        seekPositionRef.current = target;
        isSeekingRef.current = true;
        seekTargetRef.current = target;
        lastSeekIssuedMsRef.current = nowMs;
        lastProgressRealTimeMsRef.current = nowMs;

        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = setTimeout(() => {
            if (seekGenerationRef.current === seekGen) {
                isSeekingRef.current = false;
            }
        }, SEEK_SETTLE_TIMEOUT_MS);

        seekSeqRef.current += 1;
        const ratio = computeVlcSeekRatio({
            targetSec: target,
            nativeDuration: vlcNativeDurationRef.current,
            effectiveDuration: dur,
            seq: seekSeqRef.current,
        });
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try {
                vlcPlayerRef.current.seek(ratio);
            } catch (_) {}
        }
        setCurrentTime(target);
    }, []);

    // ZOOM: manual pinch zoom (1x-3x) so content that doesn't fit the screen can be
    // zoomed in/out by hand. Declared before cycleContentFit so its dependency array
    // never hits a temporal dead zone during render.
    const zoomScaleAnim = useRef(new Animated.Value(1)).current;
    const zoomScaleRef = useRef(1);
    const pinchStartDistRef = useRef(0);
    const pinchStartScaleRef = useRef(1);
    const lastZoomToastMsRef = useRef(0);
    const getTouchDistance = (evt) => {
        const t = evt?.nativeEvent?.touches;
        if (!t || t.length < 2) return 0;
        const dx = t[0].pageX - t[1].pageX;
        const dy = t[0].pageY - t[1].pageY;
        return Math.sqrt(dx * dx + dy * dy);
    };
    const resetZoom = useCallback(() => {
        zoomScaleRef.current = 1;
        Animated.spring(zoomScaleAnim, { toValue: 1, friction: 7, useNativeDriver: true }).start();
    }, [zoomScaleAnim]);
    resetZoomRef.current = resetZoom;

    const cycleContentFit = useCallback(() => {
        const livePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0, currentTimeRef.current || 0);
        cycleContentFitInternal(livePos);
    }, [cycleContentFitInternal]);

    const handleToggleOrientation = useCallback(async () => {
        try {
            const current = await ScreenOrientation.getOrientationAsync();
            const isLandscape = current === ScreenOrientation.Orientation.LANDSCAPE_LEFT || current === ScreenOrientation.Orientation.LANDSCAPE_RIGHT;
            if (isLandscape) {
                await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                showQuickToast('Portrait', 'phone-portrait-outline');
            } else {
                await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
                showQuickToast('Landscape', 'phone-landscape-outline');
            }
        } catch (_) {}
    }, [showQuickToast]);

    // Double-tap seek
    // When the user double presses, seek/forward/rewind 10s WITHOUT showing player buttons/controls.
    // Player controls/options toggle ONLY on confirmed single tap.
    const handleVideoTap = useCallback((side) => {
        const now = Date.now();
        const last = lastTapRef.current;
        const isChainedDoubleTap = last.side === side && (last.isDoubleTap || doubleTapFadeTimerRef.current !== null) && (now - last.time) < DOUBLE_TAP_WINDOW_MS;
        const isInitialDoubleTap = last.side === side && !last.isDoubleTap && (now - last.time) < DOUBLE_TAP_DELAY_MS;

        if (isInitialDoubleTap || isChainedDoubleTap) {
            // Cancel pending single-tap toggle — this is a double-tap / chained seek tap.
            if (singleTapTimerRef.current) {
                clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = null;
            }

            // Immediately ensure controls remain hidden during double-tap seek
            setIsControlsVisible(false);

            const delta = side === 'left' ? -SEEK_STEP_S : SEEK_STEP_S;
            if (!seekBy(delta, false)) return;

            if (isInitialDoubleTap) {
                doubleTapAmountRef.current = SEEK_STEP_S;
                setDoubleTapAmount(SEEK_STEP_S);
            } else {
                doubleTapAmountRef.current += SEEK_STEP_S;
                setDoubleTapAmount(doubleTapAmountRef.current);
            }

            // Tactile haptic pulse
            if (Platform.OS === 'android') {
                try { Vibration.vibrate(16); } catch (_) {}
            }

            // Spring scale punch on accumulated delta seconds badge (Vega-parity punch)
            doubleTapDeltaScale.stopAnimation();
            Animated.sequence([
                Animated.timing(doubleTapDeltaScale, {
                    toValue: 1.25,
                    duration: 75,
                    easing: Easing.out(Easing.quad),
                    useNativeDriver: true,
                }),
                Animated.spring(doubleTapDeltaScale, {
                    toValue: 1,
                    friction: 4,
                    tension: 180,
                    useNativeDriver: true,
                }),
            ]).start();

            const anim = side === 'left' ? doubleTapLeftAnim : doubleTapRightAnim;
            const otherAnim = side === 'left' ? doubleTapRightAnim : doubleTapLeftAnim;
            otherAnim.setValue(0);

            anim.stopAnimation();
            Animated.timing(anim, {
                toValue: 1,
                duration: 90,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }).start();

            if (doubleTapFadeTimerRef.current) {
                clearTimeout(doubleTapFadeTimerRef.current);
                doubleTapFadeTimerRef.current = null;
            }
            doubleTapFadeTimerRef.current = setTimeout(() => {
                Animated.timing(anim, {
                    toValue: 0,
                    duration: 250,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }).start(({ finished }) => {
                    if (finished) {
                        doubleTapAmountRef.current = SEEK_STEP_S;
                        setDoubleTapAmount(SEEK_STEP_S);
                        lastTapRef.current = { side: null, time: 0, isDoubleTap: false };
                        doubleTapFadeTimerRef.current = null;
                    }
                });
            }, 750);

            // Retain double-tap state so subsequent taps (triple/quadruple tap) continue seeking without toggling controls
            lastTapRef.current = { side, time: now, isDoubleTap: true };
        } else {
            // If user taps the opposite side while seek animation was active, clear previous side immediately
            if (last.side && last.side !== side) {
                doubleTapLeftAnim.setValue(0);
                doubleTapRightAnim.setValue(0);
                if (doubleTapFadeTimerRef.current) {
                    clearTimeout(doubleTapFadeTimerRef.current);
                    doubleTapFadeTimerRef.current = null;
                }
                doubleTapAmountRef.current = SEEK_STEP_S;
                setDoubleTapAmount(SEEK_STEP_S);
            }

            lastTapRef.current = { side, time: now, isDoubleTap: false };

            // Cancel any previously pending single-tap timer before starting a new one.
            if (singleTapTimerRef.current) {
                clearTimeout(singleTapTimerRef.current);
            }

            singleTapTimerRef.current = setTimeout(() => {
                singleTapTimerRef.current = null;
                lastTapRef.current = { side: null, time: 0, isDoubleTap: false };

                if (isLocked) {
                    flashUnlockHint();
                } else {
                    // Player options toggle ONLY on confirmed single tap!
                    setIsControlsVisible((v) => !v);
                }
            }, DOUBLE_TAP_DELAY_MS + 40);
        }
    }, [
        seekBy,
        doubleTapLeftAnim,
        doubleTapRightAnim,
        doubleTapDeltaScale,
        isLocked,
        flashUnlockHint,
    ]);

    // Close / back
    const handleClose = useCallback(() => {
        if (isClosingRef.current) return;
        // TRIM FIX: closing the player mid-trim would destroy the torrent
        // session the native trimmer is reading from. Block exit while a
        // trim is running so the clip finishes writing correctly.
        if (trimActiveRef.current) {
            setIsControlsVisible(false);
            return;
        }
        isClosingRef.current = true;
        streamRefreshRequestRef.current += 1;
        isRefreshingStreamRef.current = false;
        activeRefreshRequestIdRef.current = 0;
        setIsRefreshingStream(false);
        if (volumeSyncTimerRef.current) {
            clearTimeout(volumeSyncTimerRef.current);
            volumeSyncTimerRef.current = null;
        }

        const exitPosition = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || currentTimeRef.current || 0);
        const exitDuration = vlcDurationRef.current > 0 ? vlcDurationRef.current : durationRef.current;

        setIsPlaying(false);
        setQualityMenuOpen(false);
        setAudioMenuOpen(false);
        setSubtitleMenuOpen(false);
        setMoreMenuOpen(false);
        setEpisodesModalOpen(false);
        setSettingsOpen(false);
        setFilesModalOpen(false);
        setOnlineSubOpen(false);
        cancelErrorDebounce();
        cancelAutoRetry();
        if (overlayFallbackTimerRef.current) { clearTimeout(overlayFallbackTimerRef.current); overlayFallbackTimerRef.current = null; }
        if (overlayDismissTimerRef.current) { clearTimeout(overlayDismissTimerRef.current); overlayDismissTimerRef.current = null; }
        if (readyToPlayTimerRef.current) { clearTimeout(readyToPlayTimerRef.current); readyToPlayTimerRef.current = null; }
        if (bufferingTimerRef.current) { clearTimeout(bufferingTimerRef.current); bufferingTimerRef.current = null; }
        if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        gatewaySessionPausedRef.current = false;
        destroyGatewaySession(safeUrl);

        // Animate exit to black, lock back to portrait + restore bars before navigating back
        setIsExiting(true);
        Animated.timing(exitOpacity, {
            toValue: 1,
            duration: 250,
            useNativeDriver: true,
        }).start(async () => {
            try {
                if (!Platform.isTV) {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                }
                if (Platform.OS === 'android') {
                    NavigationBar.setVisibilityAsync('visible').catch(() => {});
                    StatusBar.setHidden(false, 'slide');
                }
            } catch (_) {}

            exitNavTimerRef.current = setTimeout(() => {
                exitNavTimerRef.current = null;
                if (!isMountedRef.current) return;
                if (navigation.canGoBack()) {
                    navigation.goBack();
                } else {
                    navigation.navigate('MainTabs', { screen: 'Discover' });
                }
            }, 80);
        });

        // Persist continue-watching state in background so back transition never waits on storage I/O.
        exitProgressPersistedRef.current = true;
        void (async () => {
            try {
                if (exitDuration > 0 && exitPosition >= exitDuration * 0.90) {
                    await ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                    await ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                } else if (exitPosition > 2) {
                    saveCurrentProgressRef.current?.(exitPosition, exitDuration);
                }
            } catch (_) { }
        })();
    }, [safeUrl, routeId, title, poster, cancelErrorDebounce, cancelAutoRetry, navigation, exitOpacity, finalBackground, mediaTitle, currentSeason, currentEpisode, isSeries]);
    // Keep ref current so BackHandler always calls the latest version.
    handleCloseRef.current = handleClose;


    // External player
    const handleExternalPlay = useCallback(async () => {
        if (!safeUrl) return;
        if (trimActiveRef.current) return; // TRIM FIX: don't kill session mid-trim
        const wasPlaying = isPlayingRef.current;
        setIsExternalLoading(true);
        try {
            // Gateway binds loopback (127.0.0.1) only, so external players on the
            // same device must keep the loopback URL rather than rewriting to Wi-Fi IP.
            const playUrl = await resolvePlayableUrl(safeUrl);
            let launched = false;

            if (Platform.OS === 'android') {
                try {
                    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                        data: playUrl, type: 'video/*', flags: 0x10000001,
                    });
                    launched = true;
                } catch (_) { }
                if (!launched) {
                    for (const pkg of EXTERNAL_PLAYER_PACKAGES) {
                        try {
                            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                                data: playUrl, type: 'video/*', flags: 0x10000001, packageName: pkg,
                            });
                            launched = true;
                            break;
                        } catch (_) { }
                    }
                }
                if (!launched) {
                    try { await Linking.openURL(playUrl); launched = true; } catch (_) { }
                }
                if (!launched) {
                    Alert.alert('No Video Player Found', 'Install VLC or MX Player to play this stream.');
                    if (wasPlaying && !isPlayingRef.current) {
                        isPlayingRef.current = true;
                        setIsPlaying(true);
                    }
                    return;
                }
            } else {
                const vlcUrl = playUrl.replace(/^https?:/, 'vlc:');
                try {
                    const canOpen = await Linking.canOpenURL(vlcUrl);
                    await Linking.openURL(canOpen ? vlcUrl : playUrl);
                    launched = true;
                } catch (_) {
                    await Linking.openURL(playUrl);
                    launched = true;
                }
            }

            if (launched) {
                isPlayingRef.current = false;
                setIsPlaying(false);
                cancelErrorDebounce();
                cancelAutoRetry();
                setIsReadyToPlay(false);
                const isGatewayPlayUrl = isLocalGatewayStreamUrl(playUrl) || GATEWAY_URL_PATTERN.test(playUrl);
                if (isGatewayPlayUrl) {
                    // Keep the local gateway session alive for the external player rather than racing /api/destroy against /api/stream
                    externalPlayLaunchedRef.current = true;
                } else if (isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl)) {
                    gatewaySessionPausedRef.current = false;
                    destroyGatewaySession(safeUrl);
                }
            }
            try {
                if (!Platform.isTV) {
                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                }
            } catch (_) {}
            navigation.goBack();
        } catch (err) {
            Alert.alert('External Player Error', err?.message || 'Could not open in external player.');
            if (wasPlaying && !isPlayingRef.current) {
                isPlayingRef.current = true;
                setIsPlaying(true);
            }
        } finally {
            setIsExternalLoading(false);
        }
    }, [safeUrl, cancelErrorDebounce, cancelAutoRetry, navigation]);

    // Audio track selection
    const selectAudioLang = useCallback((idx) => {
        setSelectedAudioIndex(idx);
    }, []);

    // Used by the PanResponder below (right-edge swipe) and as a prop later.
    // Must be declared before panResponder's useMemo dependency array runs.
    const onEpisodesOpenCb = useCallback(() => { setIsControlsVisible(false); setEpisodesModalOpen(true); }, []);

    // Gesture PanResponder (Vertical Brightness/Volume + Horizontal Precision Scrubbing + Right-Edge Episode Swipe)
    const panResponder = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: (evt) => (evt?.nativeEvent?.touches?.length || 0) >= 2 && !isLockedRef.current,
        onMoveShouldSetPanResponder: (evt, g) => {
            if ((evt?.nativeEvent?.touches?.length || 0) >= 2 && !isLockedRef.current) return true;
            const pageY = evt?.nativeEvent?.pageY || 0;
            const windowHeight = Dimensions.get('window').height;
            // Safe boundary exclusion: prevent gestures when touching top bar or bottom dock
            if (isControlsVisibleRef.current && (pageY < 65 || pageY > windowHeight - 90)) {
                return false;
            }
            return (Math.abs(g.dy) > 10 && Math.abs(g.dx) < 25) || (Math.abs(g.dx) > 22 && Math.abs(g.dy) < 20);
        },
        onPanResponderGrant: (evt) => {
            isDraggingRef.current = false;
            const screenWidth = Dimensions.get('window').width;
            const threshold = screenWidth / 2;
            const pageX = evt.nativeEvent.pageX;
            const pageY = evt.nativeEvent.pageY;
            lastTouchYRef.current = typeof pageY === 'number' ? pageY : 0;

            // Check if user initiated swipe from the right edge to open episodes
            if (pageX > screenWidth - 55 && hasEpisodesRef.current) {
                activeControlRef.current = 'edge-swipe';
                return;
            }

            scrubStartPosRef.current = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || 0);
            scrubDeltaRef.current = 0;

            // Skip brightness controls on Android TV and fall back to volume adjusting on the left side too
            if (pageX < threshold && !Platform.isTV) {
                activeControlRef.current = 'brightness';
                dragStartValueRef.current = currentBrightnessRef.current;
            } else {
                activeControlRef.current = 'volume';
                dragStartValueRef.current = currentVolumeRef.current;
                if (volumeSyncTimerRef.current) {
                    clearTimeout(volumeSyncTimerRef.current);
                    volumeSyncTimerRef.current = null;
                }
            }
        },
        onPanResponderMove: (evt, g) => {
            const pinchDist = getTouchDistance(evt);
            if (pinchDist > 0) {
                if (activeControlRef.current !== 'zoom') {
                    activeControlRef.current = 'zoom';
                    pinchStartDistRef.current = pinchDist;
                    pinchStartScaleRef.current = zoomScaleRef.current;
                    isDraggingRef.current = true;
                    return;
                }
                const next = clamp(pinchStartScaleRef.current * (pinchDist / Math.max(1, pinchStartDistRef.current)), 1, 3);
                zoomScaleRef.current = next;
                zoomScaleAnim.setValue(next);
                // Re-render the pill only when the shown value changes (5% steps).
                const shownPct = Math.round((next * 100) / 5) * 5;
                if (shownPct !== lastZoomToastMsRef.current) {
                    lastZoomToastMsRef.current = shownPct;
                    showQuickToastRef.current?.(`Zoom ${shownPct}%`, 'expand', { live: true, hideAfterMs: 1200 });
                }
                return;
            }
            if (activeControlRef.current === 'zoom') return;
            if (activeControlRef.current === 'edge-swipe') {
                if (g.dx < -40) {
                    activeControlRef.current = null;
                    onEpisodesOpenCb();
                }
                return;
            }

            // Decide if gesture is horizontal scrubbing or vertical volume/brightness
            if (!isDraggingRef.current) {
                if (Math.abs(g.dx) > 22 && Math.abs(g.dx) > Math.abs(g.dy) * 1.3) {
                    activeControlRef.current = 'seek';
                }
            }

            if (activeControlRef.current === 'seek') {
                isDraggingRef.current = true;
                const dur = getEffectiveDurationRef.current?.() || 0;
                const scale = dur > 3600 ? 0.35 : 0.25;
                const deltaSec = g.dx * scale;
                scrubDeltaRef.current = deltaSec;
                const targetSec = clamp(scrubStartPosRef.current + deltaSec, 0, dur > 0 ? dur : 999999);
                showIndicator({
                    type: 'seek',
                    delta: deltaSec,
                    targetTime: targetSec,
                });
                return;
            }

            // Vertical gestures for brightness and volume
            const currentY = evt.nativeEvent.pageY;
            if (typeof currentY !== 'number') return;
            const deltaY = lastTouchYRef.current - currentY; // positive = dragged UP, negative = dragged DOWN
            lastTouchYRef.current = currentY;

            if (Math.abs(deltaY) < 0.2) return;
            isDraggingRef.current = true;

            const screenHeight = Dimensions.get('window').height;
            const dragSpan = Math.max(240, screenHeight * 0.70);
            const deltaVal = deltaY / dragSpan;
            const now = Date.now();

            if (activeControlRef.current === 'brightness') {
                const rawValue = currentBrightnessRef.current + deltaVal;
                const newValue = clamp(rawValue, 0, 1);

                // Boundary tactile pulse at 0% and 100% (Vega-parity tactile limits)
                if (newValue <= 0 && lastBoundaryHitRef.current !== 'min') {
                    lastBoundaryHitRef.current = 'min';
                    try { Vibration.vibrate(10); } catch (_) {}
                } else if (newValue >= 1 && lastBoundaryHitRef.current !== 'max') {
                    lastBoundaryHitRef.current = 'max';
                    try { Vibration.vibrate(10); } catch (_) {}
                } else if (newValue > 0.02 && newValue < 0.98) {
                    lastBoundaryHitRef.current = null;
                }

                currentBrightnessRef.current = newValue;
                showIndicator({ type: 'brightness', value: newValue }, true);
                if (now - lastNativeSyncTimeRef.current >= 48) {
                    lastNativeSyncTimeRef.current = now;
                    Brightness.setBrightnessAsync(newValue).catch(() => {});
                }
            } else if (activeControlRef.current === 'volume') {
                const rawValue = currentVolumeRef.current + deltaVal;
                const newValue = clamp(rawValue, 0, 1);

                // Boundary tactile pulse at 0% and 100% (Vega-parity tactile limits)
                if (newValue <= 0 && lastBoundaryHitRef.current !== 'min') {
                    lastBoundaryHitRef.current = 'min';
                    try { Vibration.vibrate(10); } catch (_) {}
                } else if (newValue >= 1 && lastBoundaryHitRef.current !== 'max') {
                    lastBoundaryHitRef.current = 'max';
                    try { Vibration.vibrate(10); } catch (_) {}
                } else if (newValue > 0.02 && newValue < 0.98) {
                    lastBoundaryHitRef.current = null;
                }

                currentVolumeRef.current = newValue;
                showIndicator({ type: 'volume', value: newValue }, true);
                if (now - lastNativeSyncTimeRef.current >= 48) {
                    lastNativeSyncTimeRef.current = now;
                    setSystemVolume(newValue, false).catch(() => {});
                }
            }
        },
        onPanResponderRelease: () => {
            lastBoundaryHitRef.current = null;
            if (activeControlRef.current === 'zoom') {
                if (zoomScaleRef.current < 1.04) resetZoom();
                lastZoomToastMsRef.current = 0;
                isDraggingRef.current = false;
                activeControlRef.current = null;
                return;
            }
            if (isDraggingRef.current) {
                if (activeControlRef.current === 'seek' && Math.abs(scrubDeltaRef.current) > 1) {
                    seekBy(scrubDeltaRef.current);
                } else if (activeControlRef.current === 'brightness') {
                    Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {});
                } else if (activeControlRef.current === 'volume') {
                    lastVolumeGestureReleaseTimeRef.current = Date.now();
                    setVolumeState(currentVolumeRef.current);
                    setSystemVolume(currentVolumeRef.current, false).catch(() => {});
                    if (volumeSyncTimerRef.current) clearTimeout(volumeSyncTimerRef.current);
                    volumeSyncTimerRef.current = setTimeout(() => {
                        volumeSyncTimerRef.current = null;
                        if (!isMountedRef.current || isDraggingRef.current) return;
                        getSystemVolume().then((sysVol) => {
                            if (!isMountedRef.current || isDraggingRef.current || typeof sysVol !== 'number' || Number.isNaN(sysVol)) return;
                            if (Math.abs(sysVol - currentVolumeRef.current) > 0.01 || (sysVol > 0.001) !== (currentVolumeRef.current > 0.001)) {
                                currentVolumeRef.current = sysVol;
                                setVolumeState(sysVol);
                            }
                        }).catch(() => {});
                    }, 480);
                }
                clearIndicatorLater(650);
            }
            isDraggingRef.current = false;
            activeControlRef.current = null;
        },
        onPanResponderTerminate: () => {
            lastBoundaryHitRef.current = null;
            if (isDraggingRef.current) {
                if (activeControlRef.current === 'brightness') {
                    Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {});
                } else if (activeControlRef.current === 'volume') {
                    lastVolumeGestureReleaseTimeRef.current = Date.now();
                    setVolumeState(currentVolumeRef.current);
                    setSystemVolume(currentVolumeRef.current, false).catch(() => {});
                    if (volumeSyncTimerRef.current) clearTimeout(volumeSyncTimerRef.current);
                    volumeSyncTimerRef.current = setTimeout(() => {
                        volumeSyncTimerRef.current = null;
                        if (!isMountedRef.current || isDraggingRef.current) return;
                        getSystemVolume().then((sysVol) => {
                            if (!isMountedRef.current || isDraggingRef.current || typeof sysVol !== 'number' || Number.isNaN(sysVol)) return;
                            if (Math.abs(sysVol - currentVolumeRef.current) > 0.01 || (sysVol > 0.001) !== (currentVolumeRef.current > 0.001)) {
                                currentVolumeRef.current = sysVol;
                                setVolumeState(sysVol);
                            }
                        }).catch(() => {});
                    }, 480);
                }
                clearIndicatorLater(650);
            }
            isDraggingRef.current = false;
            activeControlRef.current = null;
        },
    }), [clearIndicatorLater, showIndicator, onEpisodesOpenCb, seekBy, zoomScaleAnim, resetZoom]);

    // --- Timeline touch handlers (raw responder, no PanResponder) ---------------
    // Using the raw responder system (not PanResponder) avoids the nested-
    // PanResponder conflict on Android where the parent brightness/volume
    // PanResponder can steal the gesture from a child PanResponder even when
    // onPanResponderTerminationRequest returns false.
    //
    // All position maths use pageX delta (absolute screen X) rather than
    // locationX or gestureState.dx â€” both of which report 0 or stale values
    // on certain Android builds when a parent also has a PanResponder.

    const didPauseForDragRef = useRef(false);
    const onTimelineResponderGrant = useCallback((evt) => {
        if (timelineSeekRafRef.current !== null) {
            cancelAnimationFrame(timelineSeekRafRef.current);
            timelineSeekRafRef.current = null;
        }
        setIsControlsVisible(true);
        const pageX = evt.nativeEvent.pageX;
        const locX = evt.nativeEvent.locationX;
        // locationX is reliable in grant (touch-down moment, no movement yet).
        const startX = clamp(locX, 0, progressWidthRef.current);
        touchStartPageXRef.current = pageX;
        touchStartBarXRef.current = startX;
        touchStartSeekPosRef.current = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || currentTimeRef.current || 0);
        dragStartBarXRef.current = startX; // legacy compat

        // Defer pausing until actual scrub movement (> 4px) so simple taps
        // on the progress bar never stutter or trigger a buffer refill.
        wasPlayingBeforeDragRef.current = isPlayingRef.current;
        didPauseForDragRef.current = false;
        // Scrubbing after the credits rolled means the user wants to rewatch —
        // never auto-advance while they're dragging the timeline.
        autoNextCancelRef.current?.();

        const dur = getEffectiveDuration();
        if (dur > 0 && progressWidthRef.current > 0) {
            const ratio = startX / progressWidthRef.current;
            const targetSec = dur * ratio;

            // Immediately enter drag mode: blocks onVlcProgress from overwriting
            // currentTime and shows the drag preview tooltip.
            isDraggingTimelineRef.current = true;
            dragPreviewPositionRef.current = targetSec;
            setIsDraggingTimeline(true);
            setDragPreviewTime(targetSec);

            // Set isSeekingRef so that even the seek-recovery branch in onVlcProgress
            // does not restore the old position while the user is dragging.
            seekStartPosRef.current = touchStartSeekPosRef.current || 0;
            isSeekingRef.current = true;
            seekTargetRef.current = targetSec;
            seekPositionRef.current = targetSec;
            setCurrentTime(targetSec);
        }
    }, [getEffectiveDuration]);

    const lastTimelineMoveMsRef = useRef(0);
    const onTimelineResponderMove = useCallback((evt) => {
        // Compute current bar position from pageX delta
        const dx = evt.nativeEvent.pageX - touchStartPageXRef.current;
        if (Math.abs(dx) > 4 && wasPlayingBeforeDragRef.current && !didPauseForDragRef.current) {
            didPauseForDragRef.current = true;
            setIsPlaying(false);
        }
        const x = clamp(touchStartBarXRef.current + dx, 0, progressWidthRef.current);
        const dur = getEffectiveDuration();
        if (dur > 0 && progressWidthRef.current > 0) {
            const ratio = x / progressWidthRef.current;
            const targetSec = dur * ratio;
            seekPositionRef.current = targetSec;
            dragPreviewPositionRef.current = targetSec;

            // Throttle React state updates to ~40ms (approx 25fps) during active touch-move.
            // This prevents 60-120 full-tree re-renders per second while keeping the
            // scrubber display completely fluid and lag-free.
            const now = Date.now();
            if (now - lastTimelineMoveMsRef.current >= 40) {
                lastTimelineMoveMsRef.current = now;
                setCurrentTime(targetSec);
                setDragPreviewTime(targetSec);
            }
        }
    }, [getEffectiveDuration]);

    const finishTimelineGesture = useCallback((evt, isTerminate = false) => {
        const rawPageX = evt?.nativeEvent?.pageX;
        const hasValidCoord = Number.isFinite(rawPageX);
        const dx = hasValidCoord ? (rawPageX - touchStartPageXRef.current) : 0;
        const x = clamp(touchStartBarXRef.current + dx, 0, progressWidthRef.current);
        const w = progressWidthRef.current;
        const dur = getEffectiveDuration();

        // Exit drag mode FIRST so the next onVlcProgress tick cannot snap
        // the scrubber back before seekTo's optimistic setCurrentTime takes effect.
        isDraggingTimelineRef.current = false;
        setIsDraggingTimeline(false);

        const shouldRestorePlay = wasPlayingBeforeDragRef.current && (didPauseForDragRef.current || !isPlayingRef.current);
        didPauseForDragRef.current = false;
        wasPlayingBeforeDragRef.current = false;

        if (timelineSeekRafRef.current !== null) {
            cancelAnimationFrame(timelineSeekRafRef.current);
            timelineSeekRafRef.current = null;
        }

        if ((!isTerminate || hasValidCoord) && dur > 0 && w > 0) {
            const targetSec = dur * (x / w);
            const startPos = seekStartPosRef.current > 0
                ? seekStartPosRef.current
                : (touchStartSeekPosRef.current > 0 ? touchStartSeekPosRef.current : (lastProgressTimeRef.current || 0));
            if (Math.abs(targetSec - startPos) > 0.5) {
                seekStartPosRef.current = startPos;
                seekPositionRef.current = targetSec;
                dragPreviewPositionRef.current = targetSec;
                seekTargetRef.current = targetSec;
                isSeekingRef.current = true;
                lastSeekIssuedMsRef.current = Date.now();
                setCurrentTime(targetSec);
                setDragPreviewTime(targetSec);
                if (shouldRestorePlay) {
                    // Resume playback BEFORE applying seek so libVLC Android does not
                    // seek while paused and drift audio/video clocks.
                    isPlayingRef.current = true;
                    setIsPlaying(true);
                    timelineSeekRafRef.current = requestAnimationFrame(() => {
                        timelineSeekRafRef.current = null;
                        if (isMountedRef.current && !isClosingRef.current) {
                            seekTo(targetSec, startPos);
                        }
                    });
                } else {
                    seekTo(targetSec, startPos);
                }
            } else {
                seekPositionRef.current = startPos;
                dragPreviewPositionRef.current = startPos;
                setCurrentTime(startPos);
                isSeekingRef.current = false;
                if (shouldRestorePlay) {
                    isPlayingRef.current = true;
                    setIsPlaying(true);
                }
            }
        } else {
            // Duration not yet known or gesture terminated without coordinates:
            // clear seeking guard and restore pre-drag position so playback/UI resume cleanly.
            const startPos = touchStartSeekPosRef.current || seekStartPosRef.current || 0;
            seekPositionRef.current = startPos;
            dragPreviewPositionRef.current = startPos;
            setCurrentTime(startPos);
            isSeekingRef.current = false;
            if (shouldRestorePlay) {
                isPlayingRef.current = true;
                setIsPlaying(true);
            }
        }

        setIsControlsVisible(true);
    }, [seekTo, getEffectiveDuration]);

    const onTimelineResponderRelease = useCallback((evt) => {
        finishTimelineGesture(evt, false);
    }, [finishTimelineGesture]);

    const onTimelineResponderTerminate = useCallback((evt) => {
        finishTimelineGesture(evt, true);
    }, [finishTimelineGesture]);


    const currentAudioLabel = availableAudioTracks.length > 0
        ? (selectedVlcAudioTrack === -1
            ? 'Default / Original'
            : (availableAudioTracks.find(t => t.id === selectedVlcAudioTrack)?.name || `Track ${selectedVlcAudioTrack}`))
        : (audioLanguages[selectedAudioIndex] || 'Default');

    const formatAudioShortcode = (label) => {
        if (!label) return 'AUD';
        const lower = label.toLowerCase();
        if (lower.includes('hindi') || lower === 'hi' || lower === 'hin') return 'HI';
        if (lower.includes('english') || lower === 'en' || lower === 'eng') return 'ENG';
        if (lower.includes('spanish') || lower === 'es' || lower === 'esp' || lower === 'spa') return 'ESP';
        if (lower.includes('french') || lower === 'fr' || lower === 'fra' || lower === 'fre') return 'FRA';
        if (lower.includes('german') || lower === 'de' || lower === 'deu' || lower === 'ger') return 'GER';
        if (lower.includes('tamil') || lower === 'ta' || lower === 'tam') return 'TAM';
        if (lower.includes('telugu') || lower === 'te' || lower === 'tel') return 'TEL';
        if (lower.includes('korean') || lower === 'ko' || lower === 'kor') return 'KOR';
        if (lower.includes('japanese') || lower === 'ja' || lower === 'jpn') return 'JPN';
        if (lower.includes('russian') || lower === 'ru' || lower === 'rus') return 'RUS';
        const cleaned = label.replace(/[^a-zA-Z]/g, '');
        if (cleaned.length > 0) return cleaned.slice(0, 3).toUpperCase();
        return 'AUD';
    };

    const audioLabel = useMemo(() => {
        return `Audio: ${formatAudioShortcode(currentAudioLabel)}`;
    }, [currentAudioLabel]);

    const activeQualityLabel = useMemo(() => {
        if (selectedQuality && selectedQuality !== 'Auto') return selectedQuality;
        const selected = QUALITY_OPTIONS[qualityIndex];
        if (selected && selected !== 'Auto') return selected;
        const playbackQ = getPlaybackQuality(activeVideoSize, selectedQuality || initialQuality);
        if (playbackQ.label && playbackQ.label !== 'Auto') {
            return playbackQ.label;
        }
        if (initialQuality && initialQuality !== 'Auto') return initialQuality;
        return 'Auto';
    }, [activeVideoSize, selectedQuality, initialQuality, qualityIndex]);

    const currentStream = useMemo(() => {
        if (Array.isArray(streamsList) && streamsList.length > 0) {
            if (selectedStreamIndex >= 0 && selectedStreamIndex < streamsList.length) {
                return streamsList[selectedStreamIndex];
            }
            const found = streamsList.find(s => s && s.url && s.url === safeUrl);
            if (found) return found;
        }
        return route.params?.stream || route.params?.selectedStream || null;
    }, [streamsList, selectedStreamIndex, safeUrl, route.params]);

    const currentProviderName = useMemo(() => {
        return currentStream?.addonName
            || currentStream?.providerName
            || route.params?.targetProviderName
            || route.params?.targetProvider
            || route.params?.targetAddonName
            || (currentStream?.isTorrent ? 'Torrent' : 'Stream');
    }, [currentStream, route.params]);

    // Available quality options for provider:
    const availableQualityOptions = useMemo(() => {
        if (!Array.isArray(streamsList) || streamsList.length === 0) {
            return QUALITY_OPTIONS.map((q) => ({
                quality: q,
                label: q,
                subLabel: q === 'Auto' ? 'Adaptive' : 'Standard',
                isStreamSwitch: false,
                stream: null,
                streamIndex: -1,
                isActive: (selectedQuality ? selectedQuality === q : q === 'Auto'),
                key: `fallback-${q}`,
            }));
        }

        const providerLower = String(currentProviderName || '').toLowerCase();
        const sameProviderStreams = streamsList
            .map((st, idx) => ({ st, idx }))
            .filter(({ st }) => {
                const p = String(st.addonName || st.providerName || st.provider || '').toLowerCase();
                return p && providerLower && (p === providerLower || providerLower.includes(p) || p.includes(providerLower));
            });

        const pool = sameProviderStreams.length > 0 ? sameProviderStreams : streamsList.map((st, idx) => ({ st, idx }));

        // Identify the EXACT ONE active stream
        let activePoolIndex = pool.findIndex(({ st }) => st && st.url && safeUrl && st.url === safeUrl);
        if (activePoolIndex === -1 && selectedStreamIndex >= 0) {
            activePoolIndex = pool.findIndex(({ idx }) => idx === selectedStreamIndex);
        }
        if (activePoolIndex === -1) {
            activePoolIndex = pool.findIndex(({ st }) => {
                const rawQ = st.quality || extractQualityFromText(st.title || st.name || '') || 'HD';
                return rawQ.toLowerCase() === activeQualityLabel.toLowerCase();
            });
        }
        if (activePoolIndex === -1 && pool.length > 0) {
            activePoolIndex = 0;
        }

        const options = [];
        pool.forEach(({ st, idx }, poolIdx) => {
            const rawQ = st.quality || extractQualityFromText(st.title || st.name || '') || 'HD';
            const serverName = st.name || st.server || st.providerName || st.addonName || `Server ${idx + 1}`;
            const rawSizeStr = st.size ? formatBytes(st.size) : (st.formattedSize || '');
            const sizeStr = (rawSizeStr && rawSizeStr !== '0 B' && rawSizeStr !== '?' && !/^nan/i.test(rawSizeStr))
                ? rawSizeStr
                : '';
            const key = `${rawQ}-${serverName}-${idx}`;

            options.push({
                quality: rawQ,
                label: rawQ.toUpperCase(),
                subLabel: [serverName, sizeStr].filter(Boolean).join(' • '),
                isStreamSwitch: true,
                stream: st,
                streamIndex: idx,
                isActive: poolIdx === activePoolIndex,
                key,
            });
        });

        return options;
    }, [streamsList, currentProviderName, safeUrl, selectedStreamIndex, selectedQuality, activeQualityLabel]);

    // Icon that summarises the actual playback resolution (Vega Parity)
    const qualityIconName = useMemo(() => {
        return getQualityIconName(activeVideoHeight, activeQualityLabel || selectedQuality);
    }, [activeVideoHeight, activeQualityLabel, selectedQuality]);

    // (displayTitle / loading flags are declared earlier, above the animation
    // effects that consume them.)

    // Stable callbacks for BottomMenuRow props so React.memo can actually bail out
    // on re-renders triggered by currentTime / duration progress ticks.
    const onFilesOpenCb    = useCallback(() => { setIsControlsVisible(false); setFilesModalOpen(true); }, []);
    const onSubtitleOpenCb = useCallback(() => { setIsControlsVisible(false); setSubtitleMenuOpen(true); }, []);
    const onAudioOpenCb    = useCallback(() => { setIsControlsVisible(false); setAudioMenuOpen(true); }, []);
    const onQualityOpenCb  = useCallback(() => { setIsControlsVisible(false); setSourceMenuTab('quality'); setQualityMenuOpen(true); }, []);
    const onSpeedOpenCb    = useCallback(() => { setIsControlsVisible(false); setSettingsOpen(true); }, []);
    const onStreamsOpenCb  = useCallback(() => { setIsControlsVisible(false); setSourceMenuTab('servers'); setQualityMenuOpen(true); }, []);
    const onMoreOpenCb     = useCallback(() => { setIsControlsVisible(false); setMoreMenuOpen(true); }, []);
    const handlePip        = useCallback(() => {
        try {
            if (Platform.OS !== 'android') {
                showQuickToast('Picture-in-picture is only available on Android', 'information-circle-outline');
            } else {
                const pip = NativeModules?.PictureInPictureModule;
                if (!pip?.enter) {
                    showQuickToast('Picture-in-picture is unavailable in this build', 'warning-outline');
                    return;
                }
                setIsControlsVisible(false);
                pip.enter(activeVideoSize.width || 16, activeVideoSize.height || 9)
                    .then((entered) => {
                        if (!entered) showQuickToast('Picture-in-picture could not start', 'warning-outline');
                    })
                    .catch((error) => {
                        console.warn('[PlayerScreen] PIP failed:', error?.message || error);
                        showQuickToast('Picture-in-picture could not start', 'warning-outline');
                    });
            }
        } catch (_) {}
    }, [activeVideoSize, showQuickToast]);
    const onTrimOpenCb     = useCallback(() => {
        // Quick HLS guard - HLS cannot be trimmed via MediaExtractor, would be blank.
        const lowerUrl = (safeUrl || '').toLowerCase();
        if (lowerUrl.includes('.m3u8') || lowerUrl.includes('mpegurl') || lowerUrl.includes('.mpd')) {
            Alert.alert('Cannot Trim This Stream', 'This stream is an HLS playlist (.m3u8) and cannot be trimmed. Please switch to a progressive MP4/MKV server from the Streams list (look for MP4 or MKV badge).');
            return;
        }
        setIsPlaying(false);
        setIsControlsVisible(false);
        handleTrimModalVisibleChange(true);
    }, [handleTrimModalVisibleChange, safeUrl]);

    const handleSkipIntro = useCallback(() => {
        const introTarget = isAnime ? 90 : 85;
        const currentPos = seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || 0;

        if (canSkipMoreIntro) {
            seekBy(30);
        } else if (currentPos < introTarget - 5) {
            // Seek directly to the end of the intro so the episode starts accurately
            const delta = introTarget - currentPos;
            seekBy(delta);
        } else {
            seekBy(30);
        }

        setIntroSkipped(true);
        setCanSkipMoreIntro(true);

        if (skipMoreTimerRef.current) {
            clearTimeout(skipMoreTimerRef.current);
        }
        skipMoreTimerRef.current = setTimeout(() => {
            setCanSkipMoreIntro(false);
        }, 6000);
    }, [seekBy, canSkipMoreIntro, isAnime]);

    const handlePlayFromBeginning = useCallback(() => {
        pendingResumeTargetRef.current = 0;
        resumeSeekAttemptsRef.current = 0;
        explicitStartTimeRef.current = 0;
        explicitStartConsumedRef.current = false;
        savedPositionRef.current = 0;
        setSavedPosition(0);
        armSeekGuard(0, seekPositionRef.current || lastProgressTimeRef.current || 0);
        lastProgressTimeRef.current = 0;
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try { vlcPlayerRef.current.seek(1e-8); } catch (_) {}
        }
        setCurrentTime(0);
        navigation.setParams({ startTime: 0 });
        showQuickToast('Playing from beginning', 'play-back');
    }, [armSeekGuard, showQuickToast, navigation]);

    const canTryNextSource = useMemo(() => {
        return Array.isArray(streamsList) && streamsList.length > 1 && selectedStreamIndex >= 0 && selectedStreamIndex < streamsList.length - 1;
    }, [streamsList, selectedStreamIndex]);

    const handleSwitchStream = useCallback(async (newStream, idx) => {
        streamRefreshRequestRef.current += 1;
        isRefreshingStreamRef.current = false;
        activeRefreshRequestIdRef.current = 0;
        setIsRefreshingStream(false);
        let streamUrl = newStream.url || newStream.link || null;
        // Torrent entries carry no direct URL (only an infoHash) — build the
        // embedded gateway URL for them exactly like the stream list screen
        // does on play. Without this they were silent no-ops in the modal.
        if (!streamUrl && newStream.isTorrent && newStream.infoHash) {
            try {
                const storedTarget = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
                const target = parseGatewayTarget(storedTarget || EMBEDDED_GATEWAY_HOST);
                streamUrl = buildGatewayTorrentUrl(target, newStream.infoHash, newStream.fileIdx, newStream.trackers || []);
            } catch (_) {
                streamUrl = null;
            }
        }
        if (!streamUrl) return;
        // Snapshot the current working stream before tearing down so if the new
        // server/quality fails during handoff, we can revert seamlessly at carryPos.
        if (safeUrl && safeUrl !== streamUrl) {
            prevStreamSnapshotRef.current = {
                url: safeUrl,
                headers: activeHeaders || null,
                streamIndex: selectedStreamIndex,
                quality: selectedQuality || route.params?.quality || null,
                server: route.params?.server || null,
                selectedStream: streamsList[selectedStreamIndex] || route.params?.selectedStream || null,
            };
            isStreamSwitchPendingRef.current = true;
            setCanRevertPreviousStream(true);
            if (!isSameGatewayTorrentSession(safeUrl, streamUrl)) {
                gatewaySessionPausedRef.current = false;
                destroyGatewaySession(safeUrl);
            }
        }
        if (activeProxyUrlRef.current) {
            unregisterProxiedStream(activeProxyUrlRef.current);
            activeProxyUrlRef.current = '';
        }
        setProxiedStreamState({ rawKey: '', proxyUrl: '' });
        // Continue at the exact current playback position on the new source.
        // Store carryPos in explicitStartTimeRef (without mutating route.params)
        // and forward it via navigation.setParams so loadSavedProgress skips
        // stale Continue Watching reads and onVlcLoad seeks straight to carryPos.
        const carryPos = Math.max(0, seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || 0);
        const exactCarryPos = Math.max(carryPos, lastProgressTimeRef.current || 0, currentTimeRef.current || 0);
        if (Number.isFinite(carryPos) && carryPos > 0) {
            explicitStartTimeRef.current = carryPos;
            explicitStartConsumedRef.current = false;
        }
        if (Number.isFinite(exactCarryPos) && exactCarryPos > 0) {
            explicitStartTimeRef.current = exactCarryPos;
            explicitStartConsumedRef.current = false;
            savedPositionRef.current = exactCarryPos;
        }
        lastProgressTimeRef.current = 0;
        if (newStream.quality) {
            setSelectedQuality(newStream.quality);
        }

        autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
        autoRefreshCountRef.current = 0;
        playbackRetryRef.current = NO_VLC_RETRY_STATE;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        resetTracksForStreamSwitch();
        setSelectedStreamIndex(idx);
        prevRouteUrlRef.current = streamUrl;
        setActiveStreamUrl(streamUrl);
        setActiveHeaders(newStream.headers || null);
        setQualityMenuOpen(false);
        setStreamsModalOpen(false);
        const switchedAddonId = newStream.addonId ? String(newStream.addonId) : '';
        const switchedIsProvider = switchedAddonId.startsWith('provider.');
        navigation.setParams({
            url: streamUrl,
            ...(Number.isFinite(exactCarryPos) && exactCarryPos > 0 ? { startTime: exactCarryPos } : {}),
            headers: newStream.headers || null,
            selectedStream: newStream,
            quality: newStream.quality || route.params?.quality || null,
            server: newStream.server || newStream.name || route.params?.server || null,
            ...(switchedAddonId
                ? (switchedIsProvider
                    ? { targetProvider: switchedAddonId.replace(/^provider\./, ''), targetAddonId: null, targetAddonName: null }
                    : { targetProvider: null, targetAddonId: switchedAddonId, targetAddonName: newStream.addonName || null })
                : {}),
        });
        resetInitialLoadState();
        if (Number.isFinite(exactCarryPos) && exactCarryPos > 2) {
            pendingResumeTargetRef.current = exactCarryPos;
            seekPositionRef.current = exactCarryPos;
            seekTargetRef.current = exactCarryPos;
            initialSeekDoneRef.current = false;
            setCurrentTime(exactCarryPos);
        }
        vlcNativeDurationRef.current = 0;
        manualSeekPerformedRef.current = false;
        setErrorMsg('');
        setIsGatewayError(false);
        setIsPlaying(true);
        setIsBuffering(true);
        setRetryKey(k => k + 1);
    }, [resetInitialLoadState, resetTracksForStreamSwitch, safeUrl, activeHeaders, selectedStreamIndex, selectedQuality, streamsList, navigation, route.params?.quality, route.params?.server, route.params?.selectedStream]);

    const revertToPreviousStream = useCallback(() => {
        const snap = prevStreamSnapshotRef.current;
        if (!snap?.url) return false;
        prevStreamSnapshotRef.current = null;
        isStreamSwitchPendingRef.current = false;
        setCanRevertPreviousStream(false);
        cancelErrorDebounce();
        cancelAutoRetry();
        if (activeProxyUrlRef.current) {
            unregisterProxiedStream(activeProxyUrlRef.current);
            activeProxyUrlRef.current = '';
        }
        setProxiedStreamState({ rawKey: '', proxyUrl: '' });
        if (safeUrl && safeUrl !== snap.url && !isSameGatewayTorrentSession(safeUrl, snap.url)) {
            gatewaySessionPausedRef.current = false;
            destroyGatewaySession(safeUrl);
        }
        const carryPos = Math.max(
            0,
            seekPositionRef.current || lastProgressTimeRef.current || currentTimeRef.current || savedPositionRef.current || 0
        );
        resetTracksForStreamSwitch();
        resetInitialLoadState();
        if (Number.isFinite(carryPos) && carryPos > 2) {
            savedPositionRef.current = carryPos;
            explicitStartTimeRef.current = carryPos;
            explicitStartConsumedRef.current = false;
            pendingResumeTargetRef.current = carryPos;
            seekPositionRef.current = carryPos;
            seekTargetRef.current = carryPos;
            initialSeekDoneRef.current = false;
            setCurrentTime(carryPos);
        }
        vlcNativeDurationRef.current = 0;
        manualSeekPerformedRef.current = false;
        autoRetryCountRef.current = 0;
        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        if (typeof snap.streamIndex === 'number' && snap.streamIndex >= 0) {
            setSelectedStreamIndex(snap.streamIndex);
        }
        if (snap.quality) {
            setSelectedQuality(snap.quality);
        }
        prevRouteUrlRef.current = snap.url;
        setActiveStreamUrl(snap.url);
        setActiveHeaders(snap.headers || null);
        setErrorMsg('');
        setIsGatewayError(false);
        setIsBuffering(true);
        setIsPlaying(true);
        navigation.setParams({
            url: snap.url,
            ...(Number.isFinite(carryPos) && carryPos > 0 ? { startTime: carryPos } : {}),
            headers: snap.headers || null,
            selectedStream: snap.selectedStream || null,
            quality: snap.quality || null,
            server: snap.server || null,
        });
        setRetryKey((k) => k + 1);
        showQuickToast('Reverted to previous server', 'arrow-undo-outline');
        return true;
    }, [safeUrl, cancelErrorDebounce, cancelAutoRetry, resetTracksForStreamSwitch, resetInitialLoadState, navigation, showQuickToast]);
    revertToPreviousStreamRef.current = revertToPreviousStream;

    const handleTryNextSource = useCallback(() => {
        if (!canTryNextSource) return;
        const nextIdx = selectedStreamIndex + 1;
        const nextStream = streamsList[nextIdx];
        if (nextStream) {
            setErrorMsg('');
            handleSwitchStream(nextStream, nextIdx);
        }
    }, [canTryNextSource, selectedStreamIndex, streamsList, handleSwitchStream]);

    const handleSelectQualityOption = useCallback(async (option) => {
        if (option.isStreamSwitch && option.stream) {
            setSelectedQuality(option.quality);
            const qIdx = QUALITY_OPTIONS.findIndex(q => q.toLowerCase() === option.quality.toLowerCase());
            if (qIdx !== -1) setQualityIndex(qIdx);
            setQualityMenuOpen(false);
            await handleSwitchStream(option.stream, option.streamIndex);
        } else {
            const qIdx = QUALITY_OPTIONS.findIndex(q => q === option.quality);
            if (qIdx !== -1) setQualityIndex(qIdx);
            setSelectedQuality(option.quality);
            setQualityMenuOpen(false);
        }
    }, [handleSwitchStream]);

    const episodeSwitchGenRef = useRef(0);
    const episodeSwitchAbortRef = useRef(null);
    const resolvingEpisodeKeyRef = useRef('');
    const preSwitchStreamSnapshotRef = useRef(null);
    const abortInflightEpisodeSwitch = () => {
        if (!episodeSwitchAbortRef.current) return;
        try { episodeSwitchAbortRef.current.abort(); } catch (_) {}
    };

    const playTargetEpisode = useCallback(async (targetSeason, targetEpisode, targetTitle, isAutoNext = false, episodeContext = null) => {
        if (isClosingRef.current) return;
        const baseSnap = preSwitchStreamSnapshotRef.current;
        const prevUrl = safeUrl || baseSnap?.url || '';
        const prevHeaders = activeHeaders || baseSnap?.headers || null;
        const activeTorrentFiles = torrentFiles;
        const activeStreamObj = streamsList[selectedStreamIndex] || route.params?.stream || route.params?.selectedStream;
        const normalizedInput = normalizeEpisodeTransitionInput({
            targetSeason,
            targetEpisode,
            targetTitle,
            isAutoNext,
            episodeObj: episodeContext,
            routeParams: route.params,
            activeStream: activeStreamObj,
            meta,
            seriesId: id,
            selectedQuality,
            activeUrl: prevUrl,
        });
        const targetS = normalizedInput.season;
        const targetE = normalizedInput.episode;
        const targetEpKey = normalizedInput.episodeKey;

        // Avoid restarting an identical in-flight episode request, but allow a newer episode click to supersede.
        if (isResolvingNextEpRef.current && resolvingEpisodeKeyRef.current === targetEpKey) return;
        abortInflightEpisodeSwitch();
        episodeSwitchGenRef.current += 1;
        const requestGen = episodeSwitchGenRef.current;
        resolvingEpisodeKeyRef.current = targetEpKey;
        const isStaleEpisodeSwitch = () => isClosingRef.current || episodeSwitchGenRef.current !== requestGen;

        // NEXT-EP FIX: the episode being switched to always starts from the beginning.
        forceStartFromZeroKeyRef.current = `${targetS}:${targetE}`;

        const prevSeason = baseSnap?.season !== undefined ? baseSnap.season : currentSeason;
        const prevEpisode = baseSnap?.episode !== undefined ? baseSnap.episode : currentEpisode;
        const targetEpObj = (episodeContext && typeof episodeContext === 'object' ? episodeContext : null) ||
            sortedEpisodes.find(
                v => Number(v.season ?? 1) === targetS && Number(v.episodeNumber ?? v.episode ?? 1) === targetE
            ) || { season: targetS, episode: targetE, title: normalizedInput.title };

        // NEXT-EP FIX: guard against network calls that never resolve (silent hangs).
        // Hoisted above try{} so both early returns and finally{} can always clean it up.
        const nextEpAbortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        episodeSwitchAbortRef.current = nextEpAbortCtrl;
        let nextEpResolveTimeoutId = null;
        let nextEpResolveTimeout = null;
        const clearNextEpTimeout = () => {
            if (nextEpResolveTimeoutId) {
                clearTimeout(nextEpResolveTimeoutId);
                nextEpResolveTimeoutId = null;
            }
        };

        const prevSnapshot = {
            url: baseSnap ? baseSnap.url : prevUrl,
            headers: baseSnap ? baseSnap.headers : prevHeaders,
            season: baseSnap ? baseSnap.season : currentSeason,
            episode: baseSnap ? baseSnap.episode : currentEpisode,
            duration: baseSnap ? baseSnap.duration : (vlcDurationRef.current || durationRef.current || 0),
            vlcDuration: baseSnap ? baseSnap.vlcDuration : (vlcDurationRef.current || 0),
            currentTime: baseSnap ? baseSnap.currentTime : (seekPositionRef.current > 0 ? seekPositionRef.current : (currentTimeRef.current || 0)),
            savedPosition: baseSnap ? baseSnap.savedPosition : (savedPositionRef.current || savedPosition || 0),
            savedDuration: baseSnap ? baseSnap.savedDuration : (savedDurationRef.current || 0),
            lastProgressTime: baseSnap ? baseSnap.lastProgressTime : (lastProgressTimeRef.current || 0),
            seekPosition: baseSnap ? baseSnap.seekPosition : (seekPositionRef.current || 0),
            initialSeekDone: baseSnap ? baseSnap.initialSeekDone : initialSeekDoneRef.current,
            wasPlaying: baseSnap ? baseSnap.wasPlaying : isPlayingRef.current,
            activeEpisode: baseSnap ? baseSnap.activeEpisode : route.params?.activeEpisode,
            isLocalFile: baseSnap ? baseSnap.isLocalFile : route.params?.isLocalFile,
            explicitStartTime: baseSnap ? baseSnap.explicitStartTime : explicitStartTimeRef.current,
            explicitStartConsumed: baseSnap ? baseSnap.explicitStartConsumed : explicitStartConsumedRef.current,
        };
        if (!preSwitchStreamSnapshotRef.current && prevUrl) {
            preSwitchStreamSnapshotRef.current = prevSnapshot;
        }

        // Check season-pack fileIdx BEFORE pausing gateway so same-hash switches never
        // race /api/pause against /api/prewarm.
        const isPrevGatewayUrl = Boolean(prevUrl && (isLocalGatewayStreamUrl(prevUrl) || GATEWAY_URL_PATTERN.test(prevUrl)));
        const matchedSeasonPackIdx = (isPrevGatewayUrl && activeTorrentFiles && activeTorrentFiles.length > 1)
            ? findTorrentFileForEpisode(activeTorrentFiles, targetS, targetE)
            : -1;

        // Phase 1 & 2 (Vega Pattern): Unified teardown + loading state for both Next Episode and Episode List.
        // Immediately unmount <VlcPlayer>, clear stale stream URL/tracks/subtitles/errors, and enter buffering.
        const prevSession = getGatewaySessionFromUrl(prevUrl);
        console.log('[PlayerScreen][EpisodeSwitch] Teardown start', {
            fromEpisode: `s${prevSeason}e${prevEpisode}`,
            toEpisode: targetEpKey,
            isAutoNext: Boolean(isAutoNext),
            prevInfoHash: prevSession?.infoHash || null,
            prevFileIdx: prevSession?.fileIdx ?? null,
        });

        try { autoNextCancelRef.current?.(); } catch (_) {}
        if (readyToPlayTimerRef.current) {
            clearTimeout(readyToPlayTimerRef.current);
            readyToPlayTimerRef.current = null;
        }
        cancelErrorDebounce();
        cancelAutoRetry();
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        if (prematureEndTimerRef.current) {
            clearTimeout(prematureEndTimerRef.current);
            prematureEndTimerRef.current = null;
        }
        if (midPlayErrorRecoveryTimerRef.current) {
            clearTimeout(midPlayErrorRecoveryTimerRef.current);
            midPlayErrorRecoveryTimerRef.current = null;
        }
        if (seekTimeoutRef.current) {
            clearTimeout(seekTimeoutRef.current);
            seekTimeoutRef.current = null;
        }

        if (activeProxyUrlRef.current) {
            unregisterProxiedStream(activeProxyUrlRef.current);
            activeProxyUrlRef.current = '';
        }
        setProxiedStreamState({ rawKey: '', proxyUrl: '' });

        setIsReadyToPlay(false);
        isPlayingRef.current = false;
        setIsPlaying(false);
        isResolvingNextEpRef.current = true;
        setIsResolvingNextEp(true);
        prevRouteUrlRef.current = '';
        setActiveStreamUrl(null);
        setActiveHeaders(null);
        resetSubtitles();
        resetTracksForStreamSwitch();
        setSelectedAudioIndex(0);
        errorMsgRef.current = '';
        setErrorMsg('');
        setIsGatewayError(false);
        resetInitialLoadState();
        setIsBuffering(true);

        if (isPrevGatewayUrl && matchedSeasonPackIdx === -1) {
            pauseGatewaySession(prevUrl);
        }

        const applyNewEpisodeReset = () => {
            resetSubtitles();
            resetTracksForStreamSwitch();
            setSelectedAudioIndex(0);
            resetInitialLoadState();
            autoRetryCountRef.current = 0;
            autoRefreshCountRef.current = 0;
            dismissedNextEpKeyRef.current = null;
            setDismissedNextEpKey(null);
            prematureEndCountRef.current = 0;
            lastPrematureEndCtRef.current = 0;
            cancelErrorDebounce();
            cancelAutoRetry();
            if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
            errorMsgRef.current = '';
            setErrorMsg('');
            setIsGatewayError(false);
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
            savedPositionRef.current = 0;
            savedDurationRef.current = 0;
            vlcDurationRef.current = 0;
            lastProgressTimeRef.current = 0;
            seekPositionRef.current = 0;
            seekTargetRef.current = 0;
            isSeekingRef.current = false;
            manualSeekPerformedRef.current = false;
            setSavedPosition(0);
            setSavedDuration(0);
            setCurrentTime(0);
            setDuration(0);
            initialSeekDoneRef.current = true;
            setIntroSkipped(false);
            setCanSkipMoreIntro(false);
            setIsBuffering(true);
        };

        const persistPreviousEpisodeState = async () => {
            const exitPosition = prevSnapshot.seekPosition > 0 ? prevSnapshot.seekPosition : prevSnapshot.currentTime;
            const exitDuration = prevSnapshot.vlcDuration > 0 ? prevSnapshot.vlcDuration : prevSnapshot.duration;
            try {
                if (exitDuration > 0 && exitPosition >= exitDuration * 0.85) {
                    await ContinueWatching.advanceContinueEpisode({
                        id: routeId,
                        finishedSeason: prevSeason,
                        finishedEpisode: prevEpisode,
                        nextEpisode: targetEpObj,
                        title: mediaTitle || title,
                        poster,
                        background: finalBackground,
                        mediaType: 'series',
                        meta,
                    });
                } else if (exitPosition > 2) {
                    await (saveCurrentProgressRef.current
                        ? saveCurrentProgressRef.current(exitPosition, exitDuration)
                        : saveCurrentProgress(exitPosition, exitDuration));
                }
            } catch (_) {}
        };

        let prevTorrentDestroyed = false;
        try {
            // 1. Check if current torrent contains this episode (multi-file season-pack torrent)
            if (matchedSeasonPackIdx !== -1) {
                const matchedIdx = matchedSeasonPackIdx;
                await persistPreviousEpisodeState();
                    if (isStaleEpisodeSwitch()) return;
                    let newUrl = setFileIdxInUrl(prevUrl, matchedIdx);
                    const prep = await prepareGatewayTorrentStream(newUrl, {
                        prewarmUrl: newUrl.replace('/api/stream?', '/api/prewarm?'),
                        season: targetS,
                        episode: targetE,
                        signal: nextEpAbortCtrl?.signal,
                        timeoutMs: 20000,
                    });
                    if (isStaleEpisodeSwitch()) return;
                    if (prep.ready) {
                        newUrl = prep.url || newUrl;
                        const epLabel = normalizedInput.title || `S${targetS} E${targetE}`;
                        const nextSession = getGatewaySessionFromUrl(newUrl);
                        console.log('[PlayerScreen][EpisodeSwitch] Resolved season-pack fileIdx', {
                            targetEpisodeKey: targetEpKey,
                            infoHash: nextSession?.infoHash || null,
                            fileIdx: nextSession?.fileIdx ?? matchedIdx,
                            url: newUrl,
                        });

                        // Unmount and remount native VLC player cleanly (same season-pack torrent preserved)
                        if (readyToPlayTimerRef.current) {
                            clearTimeout(readyToPlayTimerRef.current);
                        }
                        setIsReadyToPlay(false);
                        readyToPlayTimerRef.current = setTimeout(() => setIsReadyToPlay(true), 60);

                        applyNewEpisodeReset();
                        preSwitchStreamSnapshotRef.current = null;
                        prevRouteUrlRef.current = newUrl;
                        setActiveStreamUrl(newUrl);
                        setActiveHeaders(prevHeaders || null);
                        navigation.setParams({
                            url: newUrl,
                            season: targetS,
                            episode: targetE,
                            title: epLabel,
                            startTime: 0,
                            activeEpisode: targetEpObj,
                            languageUrls: null,
                            languages: null,
                            isLocalFile: false,
                        });
                        setCurrentSeason(targetS);
                        setCurrentEpisode(targetE);
                        isPlayingRef.current = true;
                        setIsPlaying(true);
                        setRetryKey((k) => k + 1);
                        clearNextEpTimeout();
                        if (episodeSwitchGenRef.current === requestGen) {
                            isResolvingNextEpRef.current = false;
                            setIsResolvingNextEp(false);
                        }
                        return;
                    }
            }

            // 3. Resolve streams from Provider or Addons with per-provider independent timeouts
            setIsBuffering(true);
            let foundStreams = [];
            nextEpResolveTimeout = new Promise((_resolve, reject) => {
                nextEpResolveTimeoutId = setTimeout(() => {
                    try { nextEpAbortCtrl?.abort(); } catch (_) {}
                    reject(new Error('next-ep-timeout'));
                }, 45000);
            });
            // Prevent unhandled rejection warning if resolved synchronously or cancelled early
            nextEpResolveTimeout.catch(() => {});
            const rawTargetProvider = normalizedInput.provider || route.params?.targetProvider;
            const currentTargetAddonId = normalizedInput.addonId;
            const currentTargetAddonName = normalizedInput.addonName || route.params?.targetAddonName || route.params?.addonName;
            const isCrossSeason = Number.isFinite(Number(prevSeason)) && Number(targetS) !== Number(prevSeason);
            const rawFallbackPostLink = normalizedInput.postLink || route.params?.targetPostLink || null;
            const currentTargetPostLink = episodeContext?.postLink || (isCrossSeason ? null : rawFallbackPostLink);
            const currentTargetPostTitle = normalizedInput.postTitle || route.params?.targetPostTitle;

            // Assemble effective addons with active in-app resolvers
            const inbuilts = getInbuiltAddons();
            let userAddons = Array.isArray(addons) && addons.length > 0 ? [...addons] : [];
            if (userAddons.length === 0) {
                try {
                    const storedAddonsStr = await AsyncStorage.getItem('@adm_addons_v1');
                    const parsedAddons = storedAddonsStr ? JSON.parse(storedAddonsStr) : [];
                    if (Array.isArray(parsedAddons) && parsedAddons.length > 0) {
                        userAddons = parsedAddons;
                    }
                } catch (_) {}
            }
            const effectiveAddons = [...userAddons];
            inbuilts.forEach(ib => {
                const existingIdx = effectiveAddons.findIndex(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url));
                if (existingIdx !== -1) {
                    effectiveAddons[existingIdx] = { ...effectiveAddons[existingIdx], ...ib, resolver: ib.resolver };
                } else {
                    effectiveAddons.push(ib);
                }
            });

            // Make sure the provider list is loaded, otherwise a real provider is
            // misread as an addon and the slow all-addons search runs instead.
            try { await extensionManager.initialize(); } catch (_) {}
            if (isStaleEpisodeSwitch()) return;
            // Clean provider lookup: only treat as provider if installed in ExtensionManager and not an addon ID
            const normalizedRawProvider = String(rawTargetProvider || '').toLowerCase();
            const isRealProvider = Boolean(
                rawTargetProvider &&
                !rawTargetProvider.startsWith('addon.') &&
                extensionManager.installedProviders?.some(
                    p => (p?.value || '').toLowerCase() === normalizedRawProvider || (p?.name || '').toLowerCase() === normalizedRawProvider
                )
            );
            const currentTargetProvider = isRealProvider ? rawTargetProvider : null;

            // Remembered choice (provider/server + resolution). Falls back to the
            // normalized episode/route metadata so it also works right after a Continue Watching resume.
            const preferredStream = activeStreamObj || {
                quality: normalizedInput.quality || undefined,
                server: normalizedInput.server || undefined,
                targetProvider: currentTargetProvider || undefined,
                addonId: currentTargetAddonId || undefined,
                addonName: route.params?.targetProviderName || currentTargetAddonName || undefined,
            };
            const preferredQualityLabel = preferredStream?.quality || normalizedInput.quality || undefined;
            const preferredServerLabel = preferredStream?.server || normalizedInput.server || undefined;
            const activeStreamIsNonProviderAddon = Boolean(
                activeStreamObj?.addonId && !String(activeStreamObj.addonId).startsWith('provider.')
            );
            const isAddonStream = Boolean(
                activeStreamIsNonProviderAddon ||
                !isRealProvider
            );

            // Determine effective IMDb/series ID for series queries.
            // SPEED: only addon paths need it, so the TMDB lookup runs lazily
            // instead of blocking the provider path on every next-episode tap.
            let effectiveStreamId = normalizedInput.imdbId || meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : '');
            let streamIdResolved = false;
            const ensureStreamId = async () => {
                if (streamIdResolved) return effectiveStreamId;
                streamIdResolved = true;
                if (!effectiveStreamId) {
                    const rawId = String(id || meta?.tmdbId || meta?.tmdb_id || '');
                    const numId = meta?.tmdbId || meta?.tmdb_id || (rawId.startsWith('tmdb:') ? rawId.replace('tmdb:', '') : (/^\d+$/.test(rawId) ? rawId : null));
                    if (numId && !nextEpAbortCtrl?.signal?.aborted) {
                        try {
                            if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
                            const tmdbKey = getTmdbApiKey();
                            if (tmdbKey && !nextEpAbortCtrl?.signal?.aborted) {
                                const extRes = await Promise.race([
                                    fetch(`https://api.tmdb.org/3/tv/${numId}/external_ids?api_key=${encodeURIComponent(tmdbKey)}`, nextEpAbortCtrl ? { signal: nextEpAbortCtrl.signal } : undefined),
                                    nextEpResolveTimeout,
                                ]);
                                if (extRes?.ok) {
                                    const extData = await extRes.json();
                                    if (extData?.imdb_id && typeof extData.imdb_id === 'string' && extData.imdb_id.startsWith('tt')) {
                                        effectiveStreamId = extData.imdb_id;
                                    }
                                }
                            }
                        } catch (_) {}
                    }
                }
                if (!effectiveStreamId) effectiveStreamId = id;
                if (effectiveStreamId) {
                    effectiveStreamId = extractBaseMediaId(effectiveStreamId);
                }
                return effectiveStreamId;
            };

            const raceProviderStep = (promise, ms = 10000) => {
                let stepTimer = null;
                const stepTimeout = new Promise((resolve) => {
                    stepTimer = setTimeout(() => resolve([]), ms);
                });
                return Promise.race([
                    promise.finally(() => {
                        if (stepTimer) clearTimeout(stepTimer);
                    }),
                    stepTimeout,
                    nextEpResolveTimeout,
                ]);
            };

            const ensurePreviousTorrentReleasedBefore = async (nextUrl) => {
                if (prevTorrentDestroyed || !prevUrl) return;
                if (nextUrl === prevUrl || isSameGatewayTorrentSession(prevUrl, nextUrl)) return;
                prevTorrentDestroyed = true;
                const nextSession = getGatewaySessionFromUrl(nextUrl);
                console.log('[PlayerScreen][EpisodeSwitch] Destroying previous torrent before initializing next', {
                    targetEpisodeKey: targetEpKey,
                    prevInfoHash: prevSession?.infoHash || null,
                    prevFileIdx: prevSession?.fileIdx ?? null,
                    nextInfoHash: nextSession?.infoHash || null,
                    nextFileIdx: nextSession?.fileIdx ?? null,
                });
                await destroyGatewaySessionAsync(prevUrl, 1500);
            };

            const resolveCandidateStreams = async (foundStreams) => {
                if (!Array.isArray(foundStreams) || foundStreams.length === 0) return null;
                const topStream = pickPreferredStream(foundStreams, preferredStream) || foundStreams[0];
                const candidateStreams = rankEpisodeCandidates(foundStreams, preferredStream, topStream);
                let storedGatewayHost = null;

                let candIdx = -1;
                for (const candidate of candidateStreams) {
                    candIdx += 1;
                    const hasMoreCandidates = candIdx < candidateStreams.length - 1;
                    const candidateTimeoutMs = candIdx === 0 ? (hasMoreCandidates ? 10000 : 15000) : 8000;
                    const candidateZeroPeerMs = hasMoreCandidates ? 5000 : 0;
                    if (isStaleEpisodeSwitch()) return null;
                    let playableNextUrl = null;
                    try {
                        if (candidate.isTorrent && candidate.infoHash) {
                            if (storedGatewayHost === null) {
                                storedGatewayHost = (await AsyncStorage.getItem(GATEWAY_HOST_KEY)) || EMBEDDED_GATEWAY_HOST;
                            }
                            const target = parseGatewayTarget(storedGatewayHost || EMBEDDED_GATEWAY_HOST);
                            playableNextUrl = buildGatewayTorrentUrl(target, candidate.infoHash, candidate.fileIdx, candidate.trackers);
                            if (playableNextUrl) {
                                await ensurePreviousTorrentReleasedBefore(playableNextUrl);
                                if (isStaleEpisodeSwitch()) return null;
                                const prewarmUrl = playableNextUrl.replace('/api/stream?', '/api/prewarm?');
                                const prep = await prepareGatewayTorrentStream(playableNextUrl, {
                                    prewarmUrl,
                                    season: targetS,
                                    episode: targetE,
                                    signal: nextEpAbortCtrl?.signal,
                                    timeoutMs: candidateTimeoutMs,
                                    zeroPeerTimeoutMs: candidateZeroPeerMs,
                                });
                                if (isStaleEpisodeSwitch()) return null;
                                if (!prep.ready) {
                                    const candSession = getGatewaySessionFromUrl(playableNextUrl);
                                    console.warn('[PlayerScreen][EpisodeSwitch] Candidate torrent not ready, trying fallback', {
                                        targetEpisodeKey: targetEpKey,
                                        infoHash: candSession?.infoHash || candidate.infoHash,
                                        fileIdx: candSession?.fileIdx ?? candidate.fileIdx ?? null,
                                        reason: prep.reason || 'not-ready',
                                    });
                                    if (!isSameGatewayTorrentSession(prevUrl, playableNextUrl)) {
                                        void destroyGatewaySessionAsync(playableNextUrl, 500);
                                    }
                                    playableNextUrl = null;
                                    continue;
                                }
                                playableNextUrl = prep.url || playableNextUrl;
                            }
                        } else if (candidate.url || candidate.link) {
                            playableNextUrl = await resolvePlayableUrl(candidate.url || candidate.link);
                            if (playableNextUrl) {
                                await ensurePreviousTorrentReleasedBefore(playableNextUrl);
                                if (isStaleEpisodeSwitch()) return null;
                                if (GATEWAY_URL_PATTERN.test(playableNextUrl)) {
                                    const prep = await prepareGatewayTorrentStream(playableNextUrl, {
                                        prewarmUrl: playableNextUrl.replace('/api/stream?', '/api/prewarm?'),
                                        season: targetS,
                                        episode: targetE,
                                        signal: nextEpAbortCtrl?.signal,
                                        timeoutMs: candidateTimeoutMs,
                                        zeroPeerTimeoutMs: candidateZeroPeerMs,
                                    });
                                    if (isStaleEpisodeSwitch()) return null;
                                    if (!prep.ready) {
                                        if (!isSameGatewayTorrentSession(prevUrl, playableNextUrl)) {
                                            void destroyGatewaySessionAsync(playableNextUrl, 500);
                                        }
                                        playableNextUrl = null;
                                        continue;
                                    }
                                    playableNextUrl = prep.url || playableNextUrl;
                                }
                            }
                        }
                        if (playableNextUrl) {
                            const chosenSession = getGatewaySessionFromUrl(playableNextUrl);
                            console.log('[PlayerScreen][EpisodeSwitch] Stream resolved & ready', {
                                targetEpisodeKey: targetEpKey,
                                infoHash: chosenSession?.infoHash || candidate.infoHash || null,
                                fileIdx: chosenSession?.fileIdx ?? candidate.fileIdx ?? null,
                                url: playableNextUrl,
                            });
                            return {
                                playableNextUrl,
                                chosenStream: candidate,
                                chosenIndex: Math.max(0, foundStreams.indexOf(candidate)),
                                resolvedStreams: foundStreams,
                            };
                        }
                    } catch (_) {
                        playableNextUrl = null;
                    }
                }
                return null;
            };

            let resolvedMatch = null;

            // Step 1/2 (Fast Path): Active Addon first (same addon + matching/closest quality)
            if (isAddonStream && foundStreams.length === 0 && (!currentTargetProvider || currentTargetAddonId) && !nextEpAbortCtrl?.signal?.aborted) {
                try {
                    await ensureStreamId();
                    if (isStaleEpisodeSwitch()) return;
                    let matchAddon = effectiveAddons.find(a =>
                        (currentTargetAddonId && a.id === currentTargetAddonId) ||
                        (currentTargetAddonName && a.name === currentTargetAddonName)
                    );
                    if (!matchAddon) {
                        const isTorrentioOrVidSrc =
                            (currentTargetAddonId && (currentTargetAddonId === 'addon.torrentio' || currentTargetAddonId === 'addon.vidsrc' || currentTargetAddonId.startsWith('inapp.streamer'))) ||
                            (currentTargetAddonName && (currentTargetAddonName === 'Torrentio' || currentTargetAddonName === 'VidSrc' || currentTargetAddonName === 'Streamer'));
                        if (isTorrentioOrVidSrc || !currentTargetProvider) {
                            matchAddon = effectiveAddons.find(a => a.id === 'inapp.streamer') || inbuilts[0];
                        }
                    }

                    if (matchAddon && !nextEpAbortCtrl?.signal?.aborted) {
                        const addonCacheKey = `${effectiveStreamId}:${targetS}:${targetE}`;
                        const cachedAddonEntry = prefetchedAddonStreamsRef.current.get(addonCacheKey);
                        const hasFreshAddonCache = Boolean(
                            cachedAddonEntry &&
                            Array.isArray(cachedAddonEntry.streams) &&
                            cachedAddonEntry.streams.length > 0 &&
                            (Date.now() - cachedAddonEntry.ts) < 5 * 60 * 1000
                        );
                        const aStreams = hasFreshAddonCache
                            ? cachedAddonEntry.streams
                            : await raceProviderStep(
                                fetchStreamsFromAddon(matchAddon, 'series', effectiveStreamId, targetS, targetE, nextEpAbortCtrl?.signal),
                                18000
                            );
                        if (Array.isArray(aStreams) && aStreams.length > 0) {
                            foundStreams = aStreams;
                            resolvedMatch = await resolveCandidateStreams(foundStreams);
                        }
                    }
                } catch (_) {}
            }

            // Step 1/2 (Fast Path): Active Extension Provider (in-memory cache, then direct lookup + fallback retry)
            if (!resolvedMatch && currentTargetProvider && !isStaleEpisodeSwitch()) {
                const cached = extensionManager.getCachedStreams(currentTargetProvider, currentTargetPostLink, targetS, targetE);
                if (Array.isArray(cached) && cached.length > 0) {
                    foundStreams = cached;
                    resolvedMatch = await resolveCandidateStreams(foundStreams);
                }
            }

            if (!resolvedMatch && currentTargetProvider && !nextEpAbortCtrl?.signal?.aborted) {
                try {
                    const pStreams = await raceProviderStep(
                        extensionManager.getStreamForProvider(
                            currentTargetProvider,
                            currentTargetPostLink || null,
                            {
                                ...(meta || {}),
                                id: meta?.id || id,
                                type: 'series',
                                season: targetS,
                                episode: targetE,
                                targetPostLink: currentTargetPostLink,
                                targetPostTitle: currentTargetPostTitle,
                                episodeLink: normalizedInput.episodeLink || targetEpObj?.link || targetEpObj?.sourceLink,
                                // Pass current quality & server so ExtensionManager sorts matching targets first
                                preferredQuality: preferredQualityLabel,
                                preferredServer: preferredServerLabel,
                                fastPreferred: true,
                            },
                            'series',
                            targetS,
                            targetE,
                            nextEpAbortCtrl?.signal
                        ),
                        20000
                    );
                    if (Array.isArray(pStreams) && pStreams.length > 0) {
                        foundStreams = pStreams;
                        resolvedMatch = await resolveCandidateStreams(foundStreams);
                    }
                } catch (_) {}
            }

            // Retry same provider without postLink if initial provider lookup returned empty or unplayable
            if (!resolvedMatch && currentTargetProvider && currentTargetPostLink && !nextEpAbortCtrl?.signal?.aborted) {
                try {
                    const pStreams = await raceProviderStep(
                        extensionManager.getStreamForProvider(
                            currentTargetProvider,
                            null,
                            {
                                ...(meta || {}),
                                id: meta?.id || id,
                                type: 'series',
                                season: targetS,
                                episode: targetE,
                                targetPostTitle: currentTargetPostTitle,
                                episodeLink: normalizedInput.episodeLink || targetEpObj?.link || targetEpObj?.sourceLink,
                                preferredQuality: preferredQualityLabel,
                                preferredServer: preferredServerLabel,
                                fastPreferred: false,
                            },
                            'series',
                            targetS,
                            targetE,
                            nextEpAbortCtrl?.signal
                        ),
                        18000
                    );
                    if (Array.isArray(pStreams) && pStreams.length > 0) {
                        foundStreams = pStreams;
                        resolvedMatch = await resolveCandidateStreams(foundStreams);
                    }
                } catch (_) {}
            }

            // Step 3 (Cross-Provider Fallback): Only if active provider/addon yielded no playable stream
            if (!resolvedMatch && effectiveAddons.length > 0 && !nextEpAbortCtrl?.signal?.aborted) {
                try {
                    await ensureStreamId();
                    if (!nextEpAbortCtrl?.signal?.aborted && !isStaleEpisodeSwitch()) {
                        const fallbackAbortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
                        const onParentAbort = () => {
                            try { fallbackAbortCtrl?.abort(); } catch (_) {}
                        };
                        if (nextEpAbortCtrl?.signal && fallbackAbortCtrl) {
                            nextEpAbortCtrl.signal.addEventListener?.('abort', onParentAbort, { once: true });
                        }
                        try {
                            const collectedFallback = [];
                            const allAddonStreams = await raceProviderStep(
                                searchAllAddons(
                                    effectiveAddons,
                                    'series',
                                    effectiveStreamId,
                                    targetS,
                                    targetE,
                                    (chunk) => {
                                        if (Array.isArray(chunk) && chunk.length > 0) {
                                            collectedFallback.push(...chunk);
                                        }
                                    },
                                    fallbackAbortCtrl?.signal || nextEpAbortCtrl?.signal
                                ),
                                22000
                            );
                            const candidateFallback = (Array.isArray(allAddonStreams) && allAddonStreams.length > 0)
                                ? allAddonStreams
                                : collectedFallback;
                            if (candidateFallback.length > 0) {
                                foundStreams = candidateFallback;
                                resolvedMatch = await resolveCandidateStreams(foundStreams);
                            }
                        } finally {
                            try { fallbackAbortCtrl?.abort(); } catch (_) {}
                            nextEpAbortCtrl?.signal?.removeEventListener?.('abort', onParentAbort);
                        }
                    }
                } catch (_) {}
            }

            if (isStaleEpisodeSwitch()) return;

            if (resolvedMatch && resolvedMatch.playableNextUrl) {
                const { playableNextUrl, chosenStream, chosenIndex, resolvedStreams } = resolvedMatch;
                await persistPreviousEpisodeState();
                if (isStaleEpisodeSwitch()) return;

                // Smart torrent cleanup: destroy old torrent immediately ONLY when infoHash changed
                // (or switching away from gateway); preserve same season-pack infoHash for fast fileIdx switch.
                if (prevUrl && prevUrl !== playableNextUrl && !isSameGatewayTorrentSession(prevUrl, playableNextUrl)) {
                    await destroyGatewaySessionAsync(prevUrl, 1500);
                    if (isStaleEpisodeSwitch()) return;
                }
                const epLabel = normalizedInput.title || chosenStream.title || `S${targetS} E${targetE}`;

                // Remount native VLC cleanly
                if (readyToPlayTimerRef.current) {
                    clearTimeout(readyToPlayTimerRef.current);
                }
                setIsReadyToPlay(false);
                readyToPlayTimerRef.current = setTimeout(() => setIsReadyToPlay(true), 60);

                applyNewEpisodeReset();
                preSwitchStreamSnapshotRef.current = null;
                setStreamsList(resolvedStreams);
                prevRouteUrlRef.current = playableNextUrl;
                setActiveStreamUrl(playableNextUrl);
                setActiveHeaders(chosenStream.headers || null);
                setSelectedAudioIndex(0);
                setSelectedStreamIndex(chosenIndex);
                const chosenAddonId = chosenStream.addonId ? String(chosenStream.addonId) : '';
                const chosenIsNonProviderAddon = Boolean(chosenAddonId && !chosenAddonId.startsWith('provider.'));
                navigation.setParams({
                    url: playableNextUrl,
                    season: targetS,
                    episode: targetE,
                    title: epLabel,
                    startTime: 0,
                    activeEpisode: targetEpObj,
                    languageUrls: chosenStream.languageUrls || null,
                    languages: chosenStream.languages || null,
                    headers: chosenStream.headers || null,
                    selectedStream: chosenStream,
                    quality: chosenStream.quality || chosenStream.name || null,
                    server: chosenStream.server || chosenStream.name || null,
                    targetProvider: chosenIsNonProviderAddon ? null : (currentTargetProvider || null),
                    targetAddonId: chosenIsNonProviderAddon ? chosenStream.addonId : null,
                    targetAddonName: chosenIsNonProviderAddon ? (chosenStream.addonName || null) : null,
                    targetPostLink: currentTargetPostLink || null,
                    targetPostTitle: currentTargetPostTitle || null,
                    isLocalFile: false,
                });
                setCurrentSeason(targetS);
                setCurrentEpisode(targetE);
                isPlayingRef.current = true;
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
                clearNextEpTimeout();
                if (episodeSwitchGenRef.current === requestGen) {
                    isResolvingNextEpRef.current = false;
                    setIsResolvingNextEp(false);
                }
                return;
            }

            if (isStaleEpisodeSwitch()) return;

            // 4. Fallback: dismiss loading overlay gracefully and restore previous episode state
            clearNextEpTimeout();
            // Clear the pending start-from-zero marker so it can't suppress a
            // future resume for this episode after a failed switch.
            forceStartFromZeroKeyRef.current = null;
            preSwitchStreamSnapshotRef.current = null;
            if (prevSnapshot.url) {
                skipNextSafeUrlResetRef.current = true;
                skipNextProgressLoadRef.current = true;
            }
            prevRouteUrlRef.current = prevSnapshot.url || '';
            setActiveStreamUrl(prevSnapshot.url || '');
            setActiveHeaders(prevSnapshot.headers || null);
            setCurrentSeason(prevSeason);
            setCurrentEpisode(prevEpisode);
            savedDurationRef.current = prevSnapshot.savedDuration;
            vlcDurationRef.current = prevSnapshot.vlcDuration;
            lastProgressTimeRef.current = prevSnapshot.lastProgressTime;
            seekPositionRef.current = prevSnapshot.seekPosition;
            setSavedDuration(prevSnapshot.savedDuration);
            setDuration(prevSnapshot.duration);
            setCurrentTime(prevSnapshot.currentTime);
            if (prevSnapshot.url && prevSnapshot.currentTime > 2) {
                savedPositionRef.current = prevSnapshot.currentTime;
                explicitStartTimeRef.current = prevSnapshot.currentTime;
                explicitStartConsumedRef.current = false;
                pendingResumeTargetRef.current = prevSnapshot.currentTime;
                initialSeekDoneRef.current = false;
                setSavedPosition(prevSnapshot.currentTime);
            } else {
                savedPositionRef.current = prevSnapshot.savedPosition;
                explicitStartTimeRef.current = prevSnapshot.explicitStartTime;
                explicitStartConsumedRef.current = Boolean(prevSnapshot.explicitStartConsumed);
                initialSeekDoneRef.current = prevSnapshot.initialSeekDone;
                setSavedPosition(prevSnapshot.savedPosition);
            }
            overlayDismissedRef.current = true;
            isResolvingNextEpRef.current = false;
            setIsResolvingNextEp(false);
            setIsBuffering(false);
            setShowInitialLoad(false);
            setInitialLoadComplete(true);
            if (prevSnapshot.url && (isLocalGatewayStreamUrl(prevSnapshot.url) || GATEWAY_URL_PATTERN.test(prevSnapshot.url))) {
                if (prevTorrentDestroyed) {
                    void prepareGatewayTorrentStream(prevSnapshot.url, { timeoutMs: 8000 })
                        .then(() => resumeGatewaySession(prevSnapshot.url))
                        .catch(() => {});
                } else if (matchedSeasonPackIdx === -1) {
                    void resumeGatewaySession(prevSnapshot.url).catch(() => {});
                }
            }
            if (prevSnapshot.url) {
                if (readyToPlayTimerRef.current) clearTimeout(readyToPlayTimerRef.current);
                readyToPlayTimerRef.current = setTimeout(() => setIsReadyToPlay(true), 60);
            }

            Alert.alert(
                'Episode Not Found',
                `Could not find playable streams for Season ${targetS}, Episode ${targetE}.`,
                [
                    {
                        text: 'Stay in Player',
                        style: 'cancel',
                        onPress: () => {
                            isPlayingRef.current = true;
                            setIsPlaying(true);
                        },
                    },
                    {
                        text: 'Choose Stream',
                        onPress: () => {
                            void handleNavigateToStreamList({
                                streamType: 'series',
                                season: targetS,
                                episode: targetE,
                                resumePosition: 0,
                                targetProvider: currentTargetProvider || null,
                                targetAddonId: currentTargetAddonId || null,
                                targetAddonName: currentTargetAddonName || null,
                            });
                        },
                    },
                ],
                {
                    cancelable: true,
                    onDismiss: () => {
                        if (prevSnapshot.wasPlaying && isMountedRef.current && !isClosingRef.current) {
                            isPlayingRef.current = true;
                            setIsPlaying(true);
                        }
                    },
                }
            );
        } finally {
            clearNextEpTimeout();
            if (episodeSwitchGenRef.current === requestGen) {
                isResolvingNextEpRef.current = false;
                setIsResolvingNextEp(false);
                resolvingEpisodeKeyRef.current = '';
                if (episodeSwitchAbortRef.current === nextEpAbortCtrl) {
                    episodeSwitchAbortRef.current = null;
                }
            }
        }
    }, [
        isClosingRef,
        savedPosition,
        routeId,
        isSeries,
        currentSeason,
        currentEpisode,
        safeUrl,
        mediaTitle,
        title,
        poster,
        finalBackground,
        torrentFiles,
        navigation,
        resetInitialLoadState,
        resetSubtitles,
        resetTracksForStreamSwitch,
        setSelectedAudioIndex,
        activeHeaders,
        route.params,
        meta,
        id,
        addons,
        sortedEpisodes,
        streamsList,
        selectedStreamIndex,
        selectedQuality,
        saveCurrentProgress,
        cancelErrorDebounce,
        cancelAutoRetry,
        exitOpacity,
        handleNavigateToStreamList,
    ]);

    const handleSelectEpisode = useCallback((ep) => {
        if (!ep) return;
        setEpisodesModalOpen(false);
        const epSeason = ep.season ?? 1;
        const epNum = ep.episodeNumber ?? ep.episode ?? 1;
        const epTitle = ep.title || ep.name || `Episode ${epNum}`;
        // isAutoNext=false → no "Loading next episode…" banner; full-screen overlay handles feedback
        playTargetEpisode(epSeason, epNum, epTitle, false, ep);
    }, [playTargetEpisode]);

    const handlePlayNextEpisode = useCallback(() => {
        if (!nextEpisodeObj) return;
        const nextS = nextEpisodeObj.season ?? currentSeason ?? 1;
        const nextE = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        const nextKey = `${Number(nextS)}:${Number(nextE)}`;
        if (isResolvingNextEpRef.current && resolvingEpisodeKeyRef.current === nextKey) return;
        if (nextEpKey) setDismissedNextEpKey(nextEpKey);
        const nextTitle = nextEpisodeObj.title || `Episode ${nextE}`;
        // isAutoNext=true → show "Loading next episode…" banner (video keeps running)
        playTargetEpisode(nextS, nextE, nextTitle, true, nextEpisodeObj);
    }, [nextEpisodeObj, nextEpKey, currentSeason, currentEpisode, playTargetEpisode]);

    // ── Next Episode Background Prefetch Engine (Vega Parity: useNextEpisodePrefetch) ──
    // Silently pre-resolves the next episode's streams in background when nearing the end
    // (duration - currentTime <= 180s or currentTime / duration >= 0.85).
    // Results are stored in ExtensionManager's in-memory streamCache so when Next or AutoNext
    // triggers, playback begins instantly with 0ms wait!
    const hasPrefetchedNextEpRef = useRef(false);
    const maybePrefetchNextEpisodeRef = useRef(null);
    useEffect(() => {
        hasPrefetchedNextEpRef.current = false;
    }, [currentSeason, currentEpisode]);

    const maybePrefetchNextEpisode = useCallback((currentTime) => {
        if (hasPrefetchedNextEpRef.current || isResolvingNextEpRef.current) return;
        const dur = getEffectiveDuration();
        if (dur < 300 || currentTime <= 0) return;
        if (!shouldPrefetchNextEpisode({
            currentTime,
            duration: dur,
            nextEpisode: nextEpisodeObj,
            isSeries,
            isLocalFile,
        })) return;

        hasPrefetchedNextEpRef.current = true;
        const targetS = nextEpisodeObj.season ?? currentSeason ?? 1;
        const targetE = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        const currentTargetProvider = route.params?.targetProvider;
        const isCrossSeasonPrefetch = Number(targetS) !== Number(currentSeason);
        const currentTargetPostLink = nextEpisodeObj?.postLink || (isCrossSeasonPrefetch ? null : route.params?.targetPostLink);

        if (currentTargetProvider) {
            extensionManager.prefetchEpisodeStreams({
                providerValue: currentTargetProvider,
                postLink: currentTargetPostLink,
                meta: {
                    ...(meta || {}),
                    id: meta?.id || id,
                    type: 'series',
                    season: targetS,
                    episode: targetE,
                    targetPostLink: currentTargetPostLink,
                    targetPostTitle: route.params?.targetPostTitle,
                    fastPreferred: false,
                },
                streamType: 'series',
                season: targetS,
                episode: targetE,
            }).catch(() => {});
        } else if (route.params?.targetAddonId || route.params?.addonId || route.params?.targetAddonName) {
            const inbuilts = getInbuiltAddons();
            const effective = [...(Array.isArray(addons) ? addons : []), ...inbuilts];
            const targetAid = route.params?.targetAddonId || route.params?.addonId;
            const targetAname = route.params?.targetAddonName;
            let matchAddon = effective.find(a =>
                (targetAid && a.id === targetAid) ||
                (targetAname && a.name === targetAname)
            );
            if (!matchAddon) {
                matchAddon = effective.find(a => a.id === 'inapp.streamer') || inbuilts[0];
            }
            if (matchAddon) {
                const targetImdbId = meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : '');
                const prefetchStreamId = extractBaseMediaId(targetImdbId || id);
                const addonCacheKey = `${prefetchStreamId}:${targetS}:${targetE}`;
                fetchStreamsFromAddon(
                    matchAddon,
                    'series',
                    prefetchStreamId,
                    targetS,
                    targetE
                ).then((streams) => {
                    if (Array.isArray(streams) && streams.length > 0) {
                        prefetchedAddonStreamsRef.current.set(addonCacheKey, {
                            streams,
                            addonId: matchAddon.id || null,
                            ts: Date.now(),
                        });
                    }
                }).catch(() => {});
            }
        }
    }, [isSeries, isLocalFile, nextEpisodeObj, currentSeason, currentEpisode, route.params, meta, id, addons, getEffectiveDuration]);
    maybePrefetchNextEpisodeRef.current = maybePrefetchNextEpisode;

    // ── Auto-next on episode end (Vega AutoNextOverlay parity) ─────────────
    // When an episode finishes, show a short countdown; the next episode
    // starts automatically unless the user cancels.
    // Countdown state and AUTO_NEXT_SECONDS are declared near the top because
    // the render-time `shouldShowNextEpCard` computation reads them.

    const cancelAutoNext = useCallback(() => {
        if (autoNextIntervalRef.current) {
            clearInterval(autoNextIntervalRef.current);
            autoNextIntervalRef.current = null;
        }
        // Stop the smooth progress bar animation to avoid it continuing after cancel
        autoNextProgressAnim.stopAnimation();
        autoNextProgressAnim.setValue(0);
        setAutoNextCountdown(null);
    }, [autoNextProgressAnim]);
    autoNextCancelRef.current = cancelAutoNext;

    useEffect(() => () => {
        if (autoNextIntervalRef.current) clearInterval(autoNextIntervalRef.current);
    }, []);

    const beginAutoNext = useCallback(() => {
        if (!nextEpisodeObj || isResolvingNextEpRef.current || autoNextIntervalRef.current) return;
        // Animate the countdown progress bar from 0 to 1 over AUTO_NEXT_SECONDS.
        // The bar fills smoothly instead of jumping at integer-second boundaries.
        autoNextProgressAnim.stopAnimation();
        autoNextProgressAnim.setValue(0);
        Animated.timing(autoNextProgressAnim, {
            toValue: 1,
            duration: AUTO_NEXT_SECONDS * 1000,
            easing: Easing.linear,
            useNativeDriver: false, // width interpolation requires JS driver
        }).start();
        setAutoNextCountdown(AUTO_NEXT_SECONDS);
        autoNextIntervalRef.current = setInterval(() => {
            setAutoNextCountdown((prev) => {
                const next = (prev ?? 1) - 1;
                if (next <= 0) {
                    if (autoNextIntervalRef.current) {
                        clearInterval(autoNextIntervalRef.current);
                        autoNextIntervalRef.current = null;
                    }
                    setTimeout(() => {
                        if (isMountedRef.current && !isClosingRef.current) {
                            handlePlayNextEpisode();
                        }
                    }, 0);
                    return null;
                }
                return next;
            });
        }, 1000);
    }, [nextEpisodeObj, handlePlayNextEpisode, autoNextProgressAnim]);

    // Natural end of playback: handle repeat mode, sleep timer at end,
    // drop finished episode from Continue Watching, and auto-advance.
    const onVlcEnd = useCallback(() => {
        if (isClosingRef.current || isResolvingNextEpRef.current) return;
        // "End of Video" sleep timer wins over repeat mode (otherwise it loops all night).
        if (isRepeat && sleepTimerMinutes !== 'end') {
            // Replay from beginning: reset progress/seek/initial-seek state and remount VlcPlayer
            // because libVLC stops accepting seek(0) after EndReached and native setRepeatModifier is a no-op.
            cancelErrorDebounce();
            cancelAutoRetry();
            if (seekTimeoutRef.current) {
                clearTimeout(seekTimeoutRef.current);
                seekTimeoutRef.current = null;
            }
            if (pendingSeekTimerRef.current) {
                clearTimeout(pendingSeekTimerRef.current);
                pendingSeekTimerRef.current = null;
            }
            pendingSeekTargetRef.current = null;
            resetInitialLoadState();
            explicitStartTimeRef.current = 0;
            explicitStartConsumedRef.current = false;
            savedPositionRef.current = 0;
            initialSeekDoneRef.current = true;
            prematureEndCountRef.current = 0;
            lastPrematureEndCtRef.current = 0;
            lastProgressTimeRef.current = 0;
            lastProgressPositionRef.current = 0;
            lastProgressRealTimeMsRef.current = Date.now();
            seekPositionRef.current = 0;
            seekTargetRef.current = 0;
            isSeekingRef.current = false;
            setCurrentTime(0);
            setIsBuffering(true);
            isPlayingRef.current = true;
            setIsPlaying(true);
            setRetryKey((k) => k + 1);
            showQuickToast('Replaying video (Repeat mode)', 'repeat');
            return;
        }
        const dur = getEffectiveDurationRef.current();
        const ct = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0, currentTimeRef.current || 0);
        const isActiveNonEndSeek = (isSeekingRef.current || pendingSeekTimerRef.current !== null) &&
            (dur <= 0 || (seekTargetRef.current || 0) < Math.max(0, dur - 5));
        // A video is truly finished only if playback is near the end. When the
        // duration is unknown (dur <= 0 — common for progressive/partial streams
        // that never report a length), an onEnd after real playback is the real
        // end; treating it as premature caused a remount loop that never advanced
        // to the next episode.
        let isLegitimateEnd;
        if (isActiveNonEndSeek) {
            isLegitimateEnd = false;
        } else if (dur > 60) {
            isLegitimateEnd = ct >= dur - 30 || ct / dur >= 0.90;
        } else if (dur > 0) {
            isLegitimateEnd = ct >= Math.max(0, dur - 3) || ct / dur >= 0.90;
        } else {
            isLegitimateEnd = ct > 30;
        }

        if (!isLegitimateEnd) {
            prematureEndCountRef.current += 1;
            lastPrematureEndCtRef.current = ct;
            if (prematureEndCountRef.current > MAX_PREMATURE_END_RETRIES) {
                console.warn(`[PlayerScreen] onVlcEnd exceeded ${MAX_PREMATURE_END_RETRIES} premature end retries at ${ct}s of ${dur}s; escalating to playback error`);
                if (prematureEndTimerRef.current) {
                    clearTimeout(prematureEndTimerRef.current);
                    prematureEndTimerRef.current = null;
                }
                startErrorDebounce(500);
                return;
            }
            console.warn(`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`);
            if (routeId && ct > 2) {
                saveCurrentProgressRef.current?.(ct, dur);
            }
            // Immediately show buffering spinner so screen never freezes blankly
            setIsBuffering(true);
            const resumePos = ct > 2 ? ct : (savedPositionRef.current || 0);
            savedPositionRef.current = resumePos;
            if (resumePos > 2) {
                seekPositionRef.current = resumePos;
                explicitStartTimeRef.current = resumePos;
                explicitStartConsumedRef.current = false;
            } else if (explicitStartConsumedRef.current) {
                explicitStartTimeRef.current = 0;
                explicitStartConsumedRef.current = false;
            }
            initialSeekDoneRef.current = resumePos <= 2;
            if (isLocalGatewayStreamUrl(safeUrl)) {
                resumeGatewaySession(safeUrl).catch(() => {});
            }
            if (prematureEndTimerRef.current) {
                clearTimeout(prematureEndTimerRef.current);
            }
            prematureEndTimerRef.current = setTimeout(() => {
                prematureEndTimerRef.current = null;
                if (!isMountedRef.current) return;
                hasReceivedProgressRef.current = false;
                progressTicksRef.current = 0;
                vlcNativeDurationRef.current = 0;
                isFirstFrameRenderedRef.current = false;
                isSeekingRef.current = false;
                manualSeekPerformedRef.current = false;
                pendingResumeTargetRef.current = savedPositionRef.current > 2 ? savedPositionRef.current : 0;
                liveProgressStreakRef.current = 0;
                lastBufferRateRef.current = 100;
                setRetryKey((k) => k + 1);
            }, 1200);
            return;
        }

        prematureEndCountRef.current = 0;
        lastPrematureEndCtRef.current = 0;
        setIsPlaying(false);
        setIsControlsVisible(true);
        try {
            if (routeId) {
                if (isSeries) {
                    void ContinueWatching.advanceContinueEpisode({
                        id: routeId,
                        finishedSeason: currentSeason,
                        finishedEpisode: currentEpisode,
                        nextEpisode: nextEpisodeObj,
                        title: mediaTitle || title,
                        poster,
                        background: finalBackground,
                        mediaType: 'series',
                        meta,
                    });
                } else {
                    void ContinueWatching.removeContinueItem(routeId);
                    void ContinueWatching.markWatched(routeId);
                }
            }
        } catch (_) {}
        // "End of Video" sleep timer: checked only after the premature-end guard
        // above, so a mid-episode stream hiccup is recovered instead of pausing,
        // and it stops before auto-advancing to the next episode.
        if (sleepTimerMinutes === 'end') {
            setSleepTimerMinutes(null);
            setSleepRemainingSec(null);
            showQuickToast('Sleep timer: End of video reached', 'bed-outline');
            return;
        }
        const isDismissed = isNextEpDismissed || Boolean(nextEpKey && dismissedNextEpKeyRef.current === nextEpKey);
        if (isSeries && nextEpisodeObj && !isDismissed) {
            beginAutoNext();
        }
    }, [isRepeat, sleepTimerMinutes, setSleepTimerMinutes, setSleepRemainingSec, routeId, isSeries, currentSeason, currentEpisode, nextEpisodeObj, isNextEpDismissed, nextEpKey, beginAutoNext, showQuickToast, startErrorDebounce, safeUrl, mediaTitle, title, poster, finalBackground, meta, resetInitialLoadState, cancelErrorDebounce, cancelAutoRetry]);

    const isVlcMounted = Boolean(VlcPlayer) && Boolean(safeUrl) && isReadyToPlay && Boolean(effectiveVlcUrl) && !isResolvingNextEp;

    // Memoize libVLC init options and source object across UI/progress renders
    // so controls toggles, progress ticks, and quality label updates never churn <VlcPlayer>.
    const isNetworkStream = Boolean(audioUrl && !audioUrl.startsWith('file://') && !audioUrl.startsWith('/') && !audioUrl.startsWith('content://'));
    const isLocalUri = Boolean(audioUrl && (audioUrl.startsWith('file://') || audioUrl.startsWith('content://')));
    const isLocalProxy = isLocalProxyUrl(effectiveVlcUrl);
    const isLocalGateway = isLocalGatewayStreamUrl(effectiveVlcUrl);
    const isLoopbackStream = isLocalGateway || isLocalProxy || isLoopbackStreamUrl(effectiveVlcUrl);

    // Keep low-latency Wi-Fi lock active for ALL network playback (proxy, HLS, direct,
    // and torrent gateway) while actively playing, preventing Wi-Fi power-save stalls.
    useEffect(() => {
        if (Platform.OS !== 'android') return undefined;
        const mod = NativeModules?.LocalStreamProxyModule;
        if (typeof mod?.setStreamingWifiLock !== 'function') return undefined;
        const active = Boolean((isPlaying || isDraggingTimeline) && isNetworkStream && !isClosingRef.current);
        try { mod.setStreamingWifiLock(active); } catch (_) {}
        return () => {
            try { mod.setStreamingWifiLock(false); } catch (_) {}
        };
    }, [isPlaying, isDraggingTimeline, isNetworkStream]);
    const vlcSource = useMemo(() => {
        const vlcInitOptions = isLoopbackStream
            ? buildVlcInitOptions(activeHeaders, isNetworkStream, { isLocalhost: true, isLocalProxy })
            : buildVlcInitOptions(activeHeaders, isNetworkStream);
        const vlcSourceKey = `${effectiveVlcUrl || ''}|${isNetworkStream || isLocalUri ? 1 : 0}|${vlcInitOptions.join('\u0001')}`;
        if (!vlcSourceCacheRef.current || vlcSourceCacheRef.current.key !== vlcSourceKey) {
            vlcSourceCacheRef.current = {
                key: vlcSourceKey,
                value: {
                    uri: effectiveVlcUrl,
                    isNetwork: isNetworkStream || isLocalUri,
                    initType: 2,
                    initOptions: vlcInitOptions,
                },
            };
        }
        return vlcSourceCacheRef.current.value;
        // headersSignature deterministically tracks activeHeaders content without object-ref churn.
    }, [effectiveVlcUrl, isNetworkStream, isLocalUri, isLoopbackStream, isLocalProxy, headersSignature]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!isVlcMounted) return undefined;
        const mountSession = getGatewaySessionFromUrl(effectiveVlcUrl);
        console.log('[PlayerScreen][EpisodeSwitch] Mounting VLCPlayer', {
            episodeKey,
            infoHash: mountSession?.infoHash || null,
            fileIdx: mountSession?.fileIdx ?? null,
            url: effectiveVlcUrl,
            retryKey,
        });
        return () => {
            console.log('[PlayerScreen][EpisodeSwitch] Unmounting VLCPlayer', {
                episodeKey,
                infoHash: mountSession?.infoHash || null,
                fileIdx: mountSession?.fileIdx ?? null,
                url: effectiveVlcUrl,
            });
        };
    }, [isVlcMounted, episodeKey, effectiveVlcUrl, retryKey]);

    // No URL guard
    if (!safeUrl && !isRefreshingStream && !isResolvingNextEp) {
        return (
            <View style={styles.container}>
                <View style={styles.loadingOverlay}>
                    <View style={styles.errorCard}>
                        <Ionicons name="warning-outline" size={42} color="#ff6b6b" />
                        <Text style={styles.errorTitle}>No stream URL</Text>
                        <Text style={styles.errorText}>The stream source did not provide a valid URL.</Text>
                        <TouchableOpacity style={styles.retryButton} onPress={handleClose}>
                            <Ionicons name="arrow-back" size={16} color="#001019" />
                            <Text style={styles.retryLabel}>Go Back</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        );
    }

    // VLC not installed guard
    if (!VlcPlayer) {
        return (
            <View style={styles.container}>
                <View style={styles.loadingOverlay}>
                    <View style={styles.errorCard}>
                        <Ionicons name="warning-outline" size={42} color="#ff6b6b" />
                        <Text style={styles.errorTitle}>Player unavailable</Text>
                        <Text style={styles.errorText}>react-native-vlc-media-player is not installed.</Text>
                        <TouchableOpacity style={styles.retryButton} onPress={handleClose}>
                            <Ionicons name="arrow-back" size={16} color="#001019" />
                            <Text style={styles.retryLabel}>Go Back</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {/* Video surface — relies on native resizeMode; cinema uses a centered 2.35:1 viewport */}
            <View style={styles.videoWrap} pointerEvents="none">
                {/* Poster backdrop behind surface to eliminate any momentary black-screen flashes */}
                {Boolean(finalBackground || poster) && (
                    <Image
                        source={{ uri: finalBackground || poster }}
                        style={StyleSheet.absoluteFillObject}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                    />
                )}
                {isVlcMounted && (
                    <View style={contentFit === 'cinema' ? styles.videoWrapCinema : styles.videoWrapFull}>
                        <Animated.View style={[styles.videoWrapFull, { transform: [{ scale: zoomScaleAnim }] }]}>
                        <VlcPlayer
                            ref={vlcPlayerRef}
                            key={`${episodeKey}::${effectiveVlcUrl || audioUrl || ''}::${headersSignature}::${Platform.OS === 'ios' ? (externalSubtitleUri || '') : ''}::${retryKey}`}
                            source={vlcSource}
                            style={styles.video}
                            paused={!isPlaying}
                            volume={100}
                            muted={muted || volume <= 0.001}
                            rate={SPEED_OPTIONS[speedIndex]}
                            textTrack={selectedTextTrack}
                            audioTrack={vlcAudioTrackProp}
                            subtitleUri={externalSubtitleUri || ''}
                            autoplay
                            resizeMode={contentFit === 'fill' ? 'fill' : contentFit === 'cinema' ? 'cover' : contentFit}
                            onPlaying={onVlcPlaying}
                            onLoad={onVlcLoad}
                            onProgress={onVlcProgress}
                            onBuffering={onVlcBuffer}
                            onStopped={onVlcStopped}
                            onEnd={onVlcEnd}
                            onError={onVlcError}
                        />
                        </Animated.View>
                    </View>
                )}
            </View>

            {/* Full-screen interactive overlay */}
            <View
                style={[StyleSheet.absoluteFill, styles.controlsOverlay]}
                collapsable={false}
                {...panResponder.panHandlers}
            >
                {/* Tap zones â€” ALWAYS active (pointerEvents='auto') so single-tap
                    can both show AND hide controls.  Rendered FIRST = lowest z-order
                    so control buttons (play, timeline, top bar) render on top and
                    naturally intercept their own taps. Taps on empty/scrim area
                    fall through to these zones. */}
                <View
                    style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}
                    pointerEvents={isLocked ? 'none' : 'auto'}
                >
                    <Pressable style={{ flex: 1 }} onPress={() => handleVideoTap('left')} />
                    <Pressable style={{ flex: 1 }} onPress={() => handleVideoTap('right')} />
                </View>

                {/* Double-tap ripple left (Classic Vega-parity acoustic disc) */}
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.classicRippleContainer,
                        {
                            opacity: doubleTapLeftAnim,
                        },
                    ]}
                >
                    <Animated.View
                        style={[
                            styles.classicRippleArc,
                            styles.classicRippleArcLeft,
                            {
                                transform: [{
                                    scale: doubleTapLeftAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [0.90, 1.0],
                                    }),
                                }],
                            },
                        ]}
                    />
                    <Animated.View
                        style={[
                            styles.classicRippleContent,
                            styles.classicRippleContentLeft,
                            {
                                transform: [{ scale: doubleTapDeltaScale }],
                            },
                        ]}
                    >
                        <MaterialIcons name="fast-rewind" size={26} color="#FFFFFF" />
                        <Text style={styles.classicRippleText}>{`-${doubleTapAmount}s`}</Text>
                    </Animated.View>
                </Animated.View>

                {/* Double-tap ripple right (Classic Vega-parity acoustic disc) */}
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.classicRippleContainer,
                        {
                            opacity: doubleTapRightAnim,
                        },
                    ]}
                >
                    <Animated.View
                        style={[
                            styles.classicRippleArc,
                            styles.classicRippleArcRight,
                            {
                                transform: [{
                                    scale: doubleTapRightAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [0.90, 1.0],
                                    }),
                                }],
                            },
                        ]}
                    />
                    <Animated.View
                        style={[
                            styles.classicRippleContent,
                            styles.classicRippleContentRight,
                            {
                                transform: [{ scale: doubleTapDeltaScale }],
                            },
                        ]}
                    >
                        <Text style={styles.classicRippleText}>{`+${doubleTapAmount}s`}</Text>
                        <MaterialIcons name="fast-forward" size={26} color="#FFFFFF" />
                    </Animated.View>
                </Animated.View>

                {/* Brightness / volume dual-edge vertical HUD & seek HUD */}
                {indicator && (
                    <>
                        {indicator.type === 'seek' ? (
                            <Animated.View
                                style={[
                                    styles.seekCenterContainer,
                                    {
                                        opacity: indicatorFadeAnim,
                                        transform: [{ scale: indicatorScaleAnim }],
                                    },
                                ]}
                                pointerEvents="none"
                            >
                                <View style={styles.seekHudInner}>
                                    <Ionicons
                                        name={indicator.delta >= 0 ? "play-forward" : "play-back"}
                                        size={22}
                                        color={accentColor}
                                    />
                                    <View style={styles.seekHudTextWrap}>
                                        <Text style={styles.seekHudTime}>{formatTime(indicator.targetTime)}</Text>
                                        <Text style={styles.seekHudDelta}>
                                            {indicator.delta >= 0 ? `+${Math.round(indicator.delta)}s` : `${Math.round(indicator.delta)}s`}
                                        </Text>
                                    </View>
                                </View>
                            </Animated.View>
                        ) : indicator.type === 'brightness-denied' ? (
                            <Animated.View
                                style={[
                                    styles.indicatorContainer,
                                    {
                                        opacity: indicatorFadeAnim,
                                        transform: [{ scale: indicatorScaleAnim }],
                                    },
                                ]}
                                pointerEvents="none"
                            >
                                <View style={styles.indicatorHudInner}>
                                    <View style={[styles.indicatorIconWrap, { backgroundColor: 'rgba(239, 68, 68, 0.18)' }]}>
                                        <Ionicons name="lock-closed" size={18} color="#EF4444" />
                                    </View>
                                    <Text style={styles.indicatorText}>Brightness permission required</Text>
                                </View>
                            </Animated.View>
                        ) : (() => {
                            const isBrightness = indicator.type === 'brightness';
                            const isMuted = !isBrightness && (indicator.value <= 0.01 || muted);
                            const currentVal = clamp(indicator.value || 0, 0, 1);
                            const currentPct = Math.round(currentVal * 100);
                            const labelText = isMuted ? 'MUTE' : `${currentPct}%`;

                            return (
                                <Animated.View
                                    style={[
                                        isBrightness
                                            ? [styles.classicControlOverlayRight, { right: Math.max(26, (insets?.right || 0) + 16) }]
                                            : [styles.classicControlOverlayLeft, { left: Math.max(26, (insets?.left || 0) + 16) }],
                                        {
                                            opacity: indicatorFadeAnim,
                                            transform: [{ scale: indicatorScaleAnim }],
                                        },
                                    ]}
                                    pointerEvents="none"
                                >
                                    {/* Top: Percentage Text */}
                                    <Text style={[styles.classicHudPercent, isMuted && { color: '#EF4444' }]}>
                                        {labelText}
                                    </Text>

                                    {/* Middle: Slim Vertical Slider Track */}
                                    <View style={styles.classicHudTrack}>
                                        <Animated.View
                                            style={[
                                                styles.classicHudFill,
                                                {
                                                    height: indicatorProgressAnim.interpolate({
                                                        inputRange: [0, 1],
                                                        outputRange: ['0%', '100%'],
                                                    }),
                                                    backgroundColor: isMuted ? '#EF4444' : '#FFFFFF',
                                                },
                                            ]}
                                        />
                                    </View>

                                    {/* Bottom: Classic Icon */}
                                    <View style={styles.classicHudIconWrap}>
                                        {isBrightness ? (
                                            <MaterialIcons
                                                name={
                                                    currentVal <= 0.05
                                                        ? 'brightness-3'
                                                        : currentVal < 0.50
                                                            ? 'brightness-5'
                                                            : 'brightness-7'
                                                }
                                                size={22}
                                                color="#FFFFFF"
                                            />
                                        ) : (
                                            <MaterialIcons
                                                name={
                                                    isMuted || currentVal === 0
                                                        ? 'volume-mute'
                                                        : currentVal < 0.35
                                                            ? 'volume-down'
                                                            : 'volume-up'
                                                }
                                                size={22}
                                                color={isMuted ? '#EF4444' : '#FFFFFF'}
                                            />
                                        )}
                                    </View>
                                </Animated.View>
                            );
                        })()}
                    </>
                )}

                {/* 2x boost toast (long-press centre button) */}
                {isBoosting && (
                    <Animated.View
                        pointerEvents="none"
                        style={[styles.boostToast, { opacity: boostToastAnim, transform: [{ scale: boostToastAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}
                    >
                        <Ionicons name="play-forward" size={18} color={accentColor} />
                        <Text style={styles.boostToastText}>2× speed</Text>
                    </Animated.View>
                )}

                

                {/* Controls */}
                <Animated.View
                    pointerEvents={(!isInitialLoading && isControlsVisible && !isLocked) ? 'box-none' : 'none'}
                    style={[
                        StyleSheet.absoluteFillObject,
                        {
                            opacity: isInitialLoading ? 0 : controlsOpacity,
                            zIndex: 10
                        }
                    ]}
                >
                        {/* Top bar (Immersive full-bleed gradient) */}
                        <LinearGradient
                            colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.50)', 'rgba(0,0,0,0.15)', 'transparent']}
                            pointerEvents="box-none"
                            style={[styles.topBar, {
                                paddingTop: Math.max(16, insets.top),
                                paddingLeft: Math.max(24, insets.left),
                                paddingRight: Math.max(24, insets.right),
                            }]}
                        >
                            <View style={styles.topLeft}>
                                <TouchableOpacity
                                    style={styles.headerCircleBtn}
                                    onPress={handleClose}
                                    hitSlop={{ top: 12, left: 12, right: 12, bottom: 12 }}
                                    activeOpacity={0.7}
                                    accessibilityLabel="Go back"
                                >
                                    <Ionicons name="chevron-back" size={24} color="#fff" />
                                </TouchableOpacity>
                                <View style={styles.titleWrap}>
                                    <Text style={styles.title} numberOfLines={1}>{displayTitle}</Text>
                                    <View style={styles.metaChipRow} pointerEvents="none">
                                        {isSeries && (
                                            <View style={styles.metaChip}>
                                                <Ionicons name="film-outline" size={11} color="rgba(255, 255, 255, 0.7)" />
                                                <Text style={styles.metaChipText}>{`S${currentSeason || 1} • E${currentEpisode || 1}`}</Text>
                                            </View>
                                        )}
                                        {activeQualityLabel && activeQualityLabel !== 'Auto' && (
                                            <View style={[styles.metaChip, { borderColor: `${accentColor}55`, backgroundColor: `${accentColor}25` }]}>
                                                <Ionicons name="film-outline" size={10} color={accentColor} />
                                                <Text style={[styles.metaChipText, { color: accentColor, fontWeight: '700' }]}>{activeQualityLabel}</Text>
                                            </View>
                                        )}
                                        {(selectedTextTrack !== -1 || Boolean(externalSubtitleUri)) && (
                                            <View style={[styles.metaChip, { borderColor: 'rgba(255, 255, 255, 0.22)' }]}>
                                                <Ionicons name="chatbubble-ellipses" size={10} color="#fff" />
                                                <Text style={styles.metaChipText}>CC</Text>
                                            </View>
                                        )}
                                        {contentFit !== 'contain' && (
                                            <View style={[styles.metaChip, { borderColor: 'rgba(255, 255, 255, 0.22)' }]}>
                                                <Ionicons name="expand" size={10} color="#fff" />
                                                <Text style={styles.metaChipText}>{CONTENT_FIT_LABELS[contentFit]}</Text>
                                            </View>
                                        )}
                                    </View>
                                </View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                {/* Sleep Timer Badge if active */}
                                {sleepRemainingSec !== null && (
                                    <TouchableOpacity
                                        style={[styles.clockPill, { borderColor: `${accentColor}66`, backgroundColor: `${accentColor}25` }]}
                                        onPress={() => setSleepModalOpen(true)}
                                        activeOpacity={0.75}
                                        accessibilityLabel="Sleep timer active"
                                    >
                                        <Ionicons name="moon" size={11} color={accentColor} />
                                        <Text style={[styles.clockPillText, { color: accentColor }]}>
                                            {formatSleepPill(sleepRemainingSec)}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                                {/* Live Clock & Ends-At Pill */}
                                <LiveClockHud
                                    clockMode={clockMode}
                                    endsAtText={endsAtText}
                                    onCycleClockMode={cycleClockMode}
                                />
                                {!isInitialLoading && hasEpisodes && (
                                    <TouchableOpacity
                                        style={styles.headerCircleBtn}
                                        onPress={onEpisodesOpenCb}
                                        hitSlop={{ top: 10, left: 10, right: 10, bottom: 10 }}
                                        activeOpacity={0.7}
                                        accessibilityLabel="Episodes List"
                                    >
                                        <Ionicons name="albums-outline" size={18} color="#fff" />
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity
                                    style={styles.headerCircleBtn}
                                    onPress={() => { isLockedRef.current = true; setIsLocked(true); setIsControlsVisible(false); }}
                                    hitSlop={{ top: 10, left: 10, right: 10, bottom: 10 }}
                                    activeOpacity={0.7}
                                    accessibilityLabel="Lock screen"
                                >
                                    <Ionicons name="lock-open-outline" size={18} color="#fff" />
                                </TouchableOpacity>
                                {!Platform.isTV && (
                                    <TouchableOpacity
                                        style={styles.headerCircleBtn}
                                        onPress={handleToggleOrientation}
                                        hitSlop={{ top: 10, left: 10, right: 10, bottom: 10 }}
                                        activeOpacity={0.7}
                                        accessibilityLabel="Orientation"
                                    >
                                        <Ionicons name="sync-outline" size={18} color="#fff" />
                                    </TouchableOpacity>
                                )}
                            </View>
                        </LinearGradient>

                        {/* Center play/pause & 10s seek controls (Pure clear floating icons) */}
                        {!isBuffering && (
                            <View style={styles.centerControls} pointerEvents="box-none">
                                {/* Rewind 10s */}
                                <Animated.View
                                    style={{
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        transform: [
                                            { scale: rewindBtnScale },
                                            {
                                                rotate: rewindBtnRotate.interpolate({
                                                    inputRange: [-1, 0, 1],
                                                    outputRange: ['-32deg', '0deg', '32deg'],
                                                }),
                                            },
                                        ],
                                    }}
                                >
                                    {seekBurst?.direction === 'rewind' && (
                                        <Animated.View
                                            style={[
                                                styles.classicSeekBurstBadge,
                                                {
                                                    opacity: seekBurstAnim.interpolate({
                                                        inputRange: [0, 1],
                                                        outputRange: [0, 1],
                                                        extrapolate: 'clamp',
                                                    }),
                                                    transform: [{
                                                        scale: seekBurstAnim.interpolate({
                                                            inputRange: [0, 1, 1.18],
                                                            outputRange: [0.75, 1, 1.18],
                                                            extrapolate: 'clamp',
                                                        }),
                                                    }],
                                                }
                                            ]}
                                            pointerEvents="none"
                                        >
                                            <Text style={styles.classicSeekBurstText}>{`-${seekBurst.seconds}s`}</Text>
                                        </Animated.View>
                                    )}
                                    <TouchableOpacity
                                        style={styles.centerBtnSecondary}
                                        onPress={triggerRewindBtnPress}
                                        hitSlop={{ top: 20, left: 20, right: 20, bottom: 20 }}
                                        activeOpacity={0.65}
                                        accessibilityLabel="Rewind 10 seconds"
                                    >
                                        <MaterialIcons name="replay-10" size={40} color="#ffffff" />
                                    </TouchableOpacity>
                                </Animated.View>

                                {/* Hero Play / Pause */}
                                <Animated.View style={{ transform: [{ scale: playBtnScale }] }}>
                                    <TouchableOpacity
                                        style={styles.centerBtnPrimary}
                                        onPress={handlePlayPausePress}
                                        onLongPress={handlePlayBtnLongPress}
                                        onPressIn={startBoost}
                                        onPressOut={endBoost}
                                        delayLongPress={450}
                                        hitSlop={{ top: 20, left: 20, right: 20, bottom: 20 }}
                                        activeOpacity={0.7}
                                        accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                                    >
                                        <Ionicons
                                            name={isPlaying ? 'pause' : 'play'}
                                            size={48}
                                            color="#ffffff"
                                            style={isPlaying ? undefined : { marginLeft: 4 }}
                                        />
                                    </TouchableOpacity>
                                </Animated.View>

                                {/* Forward 10s */}
                                <Animated.View
                                    style={{
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        transform: [
                                            { scale: forwardBtnScale },
                                            {
                                                rotate: forwardBtnRotate.interpolate({
                                                    inputRange: [-1, 0, 1],
                                                    outputRange: ['-32deg', '0deg', '32deg'],
                                                }),
                                            },
                                        ],
                                    }}
                                >
                                    {seekBurst?.direction === 'forward' && (
                                        <Animated.View
                                            style={[
                                                styles.classicSeekBurstBadge,
                                                {
                                                    opacity: seekBurstAnim.interpolate({
                                                        inputRange: [0, 1],
                                                        outputRange: [0, 1],
                                                        extrapolate: 'clamp',
                                                    }),
                                                    transform: [{
                                                        scale: seekBurstAnim.interpolate({
                                                            inputRange: [0, 1, 1.18],
                                                            outputRange: [0.75, 1, 1.18],
                                                            extrapolate: 'clamp',
                                                        }),
                                                    }],
                                                }
                                            ]}
                                            pointerEvents="none"
                                        >
                                            <Text style={styles.classicSeekBurstText}>{`+${seekBurst.seconds}s`}</Text>
                                        </Animated.View>
                                    )}
                                    <TouchableOpacity
                                        style={styles.centerBtnSecondary}
                                        onPress={triggerForwardBtnPress}
                                        hitSlop={{ top: 20, left: 20, right: 20, bottom: 20 }}
                                        activeOpacity={0.65}
                                        accessibilityLabel="Fast forward 10 seconds"
                                    >
                                        <MaterialIcons name="forward-10" size={40} color="#ffffff" />
                                    </TouchableOpacity>
                                </Animated.View>
                            </View>
                        )}

                        {/* Bottom dock (Cinematic full-bleed gradient) */}
                        <LinearGradient
                            colors={['transparent', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.7)', 'rgba(0,0,0,0.92)']}
                            pointerEvents="box-none"
                            style={[styles.bottomDock, {
                                paddingBottom: Math.max(16, insets.bottom),
                                paddingLeft: Math.max(24, insets.left),
                                paddingRight: Math.max(24, insets.right),
                            }]}
                        >
                            <View style={styles.trackRow}>
                                {/* Left time display — shows drag preview time while scrubbing;
                                    tap to toggle between elapsed and remaining time. */}
                                <TouchableOpacity
                                    onPress={() => setTimeMode(m => m === 'elapsed' ? 'remaining' : 'elapsed')}
                                    hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
                                    activeOpacity={0.6}
                                    disabled={isDraggingTimeline}
                                >
                                    <Text style={[styles.timeText, isDraggingTimeline && styles.timeTextDragging]}>
                                        {formatTime(
                                            isDraggingTimeline
                                                ? dragPreviewTime
                                                : (timeMode === 'remaining' && duration > 0
                                                    ? Math.max(0, duration - currentTime)
                                                    : currentTime)
                                        )}
                                    </Text>
                                </TouchableOpacity>
                                <View style={styles.trackCenter}>
                                    {/* Large touch area — handles both tap-to-seek and drag-to-scrub */}
                                    <View
                                        focusable={Platform.isTV}
                                        ref={progressBarRef}
                                        hasTVPreferredFocus={Platform.isTV && isControlsVisible}
                                        onFocus={() => setIsProgressBarFocused(true)}
                                        onBlur={() => setIsProgressBarFocused(false)}
                                        style={[styles.progressHitArea, isDraggingTimeline && styles.progressHitAreaDragging]}
                                        onLayout={(e) => {
                                            progressWidthRef.current = e.nativeEvent.layout.width;
                                            setProgressWidth(e.nativeEvent.layout.width);
                                        }}
                                        onStartShouldSetResponder={() => true}
                                        onStartShouldSetResponderCapture={() => true}
                                        onMoveShouldSetResponder={() => true}
                                        onMoveShouldSetResponderCapture={() => true}
                                        onResponderTerminationRequest={() => false}
                                        onResponderGrant={onTimelineResponderGrant}
                                        onResponderMove={onTimelineResponderMove}
                                        onResponderRelease={onTimelineResponderRelease}
                                        onResponderTerminate={onTimelineResponderTerminate}
                                    >
                                        {/* Apple TV-Style Floating Scrub Time Capsule */}
                                        {isDraggingTimeline && progressWidth > 0 && (
                                            <View
                                                pointerEvents="none"
                                                style={[
                                                    styles.floatingScrubBubble,
                                                    {
                                                        left: clamp(
                                                            progressWidth * progressRatio - 52,
                                                            0,
                                                            Math.max(0, progressWidth - 104)
                                                        ),
                                                    }
                                                ]}
                                            >
                                                <LinearGradient
                                                    colors={['rgba(24, 28, 46, 0.95)', 'rgba(12, 14, 24, 0.98)']}
                                                    style={styles.floatingScrubInner}
                                                >
                                                    <Text style={styles.floatingScrubTime}>
                                                        {formatTime(dragPreviewTime)}
                                                    </Text>
                                                    {Math.abs(dragPreviewTime - (touchStartSeekPosRef.current || 0)) >= 1 && (
                                                        <Text
                                                            style={[
                                                                styles.floatingScrubDelta,
                                                                {
                                                                    color: (dragPreviewTime - (touchStartSeekPosRef.current || 0)) >= 0
                                                                        ? '#34D399'
                                                                        : '#F87171'
                                                                }
                                                            ]}
                                                        >
                                                            {(dragPreviewTime - (touchStartSeekPosRef.current || 0)) >= 0 ? '+' : ''}
                                                            {Math.round(dragPreviewTime - (touchStartSeekPosRef.current || 0))}s
                                                        </Text>
                                                    )}
                                                </LinearGradient>
                                                <View style={styles.floatingScrubCaret} />
                                            </View>
                                        )}

                                        <View
                                            style={[
                                                styles.progressTrack,
                                                isProgressBarFocused && styles.progressTrackFocused,
                                                isDraggingTimeline && styles.progressTrackDragging,
                                            ]}
                                            pointerEvents="none"
                                        >
                                            {/* Buffer progress bar */}
                                            {loadProgress > 0 && (
                                                <View style={[styles.progressBuffer, { width: `${Math.min(100, Math.max(0, loadProgress))}%` }]} />
                                            )}
                                            {/* Played progress fill */}
                                            <View style={[styles.progressFill, { width: (progressRatio * 100) + '%', backgroundColor: accentColor }]} />
                                        </View>
                                        {/* Dot rendered as sibling of the track */}
                                        <View
                                            style={[
                                                styles.progressDot,
                                                isProgressBarFocused && styles.progressDotFocused,
                                                isDraggingTimeline && [styles.progressDotDragging, { borderColor: accentColor }],
                                                {
                                                    left: progressWidth > 0
                                                        ? clamp(
                                                            progressWidth * progressRatio - (isDraggingTimeline ? 9 : isProgressBarFocused ? 8 : 7),
                                                            0,
                                                            progressWidth - (isDraggingTimeline ? 18 : isProgressBarFocused ? 16 : 14)
                                                        )
                                                        : 0,
                                                }
                                            ]}
                                            pointerEvents="none"
                                        />
                                    </View>
                                </View>
                                <TouchableOpacity
                                    onPress={() => setTimeMode(m => m === 'elapsed' ? 'remaining' : 'elapsed')}
                                    hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
                                    activeOpacity={0.6}
                                >
                                    <Text style={styles.timeText}>
                                        {timeMode === 'remaining' && duration > 0 ? `-${formatTime(Math.max(0, duration - currentTime))}` : formatTime(duration)}
                                    </Text>
                                </TouchableOpacity>
                            </View>

                            <BottomMenuRow
                                torrentFilesCount={torrentFiles?.length || 0}
                                selectedTextTrack={selectedTextTrack}
                                availableTextTracks={availableTextTracks}
                                externalSubtitleUri={externalSubtitleUri}
                                externalSubtitleName={externalSubtitleName}
                                qualityIndex={qualityIndex}
                                speedIndex={speedIndex}
                                contentFit={contentFit}
                                onFilesOpen={onFilesOpenCb}
                                onSubtitleOpen={onSubtitleOpenCb}
                                onAudioOpen={onAudioOpenCb}
                                onQualityOpen={onQualityOpenCb}
                                onSpeedOpen={onSpeedOpenCb}
                                onCycleContentFit={cycleContentFit}
                                onPip={handlePip}
                                audioLabel={audioLabel}
                                activeQualityLabel={activeQualityLabel}
                                qualityIconName={qualityIconName}
                                activeVideoHeight={activeVideoHeight}
                                accentColor={accentColor}
                                sleepTimerMinutes={sleepTimerMinutes}
                                onTakeSnapshot={handleTakeSnapshot}
                                availableAudioTracksCount={availableAudioTracks?.length || 0}
                                selectedAudioTrack={selectedVlcAudioTrack}
                                onMoreOpen={onMoreOpenCb}
                                showFit={isFitOnBar}
                                showSpeed={isSpeedOnBar}
                                showPip={isPipOnBar}
                                showSnapshot={isSnapshotOnBar}
                                showFiles={isFilesOnBar && torrentFiles.length > 1}
                            />
                        </LinearGradient>
                </Animated.View>

                {/* Initial Warm-Up Full-Screen Loader */}
                {isInitialLoading && !errorMsg && (
                    <Animated.View 
                        style={[
                            styles.stremioLoaderContainer, 
                            { backgroundColor: '#0c0c12', opacity: overlayOpacity }
                        ]} 
                        pointerEvents={overlayDismissedRef.current ? "none" : "auto"}
                    >
                        {/* Full-screen Background Banner with layered cinematic scrim */}
                        {!finalBackground ? (
                            <LinearGradient
                                style={StyleSheet.absoluteFillObject}
                                colors={['#0A0A14', '#151329', '#080710']}
                            />
                        ) : (
                            <>
                                <Image
                                    source={{ uri: finalBackground }}
                                    style={StyleSheet.absoluteFillObject}
                                    contentFit="cover"
                                    cachePolicy="memory-disk"
                                />
                                <View style={[
                                    StyleSheet.absoluteFillObject,
                                    { backgroundColor: 'rgba(5, 6, 10, 0.60)' }
                                ]} />
                                <LinearGradient
                                    style={StyleSheet.absoluteFillObject}
                                    colors={[
                                        'rgba(5, 6, 10, 0.92)',
                                        'rgba(5, 6, 10, 0.10)',
                                        'rgba(5, 6, 10, 0.12)',
                                        'rgba(5, 6, 10, 0.96)',
                                    ]}
                                    locations={[0, 0.32, 0.55, 1]}
                                />
                            </>
                        )}

                        {/* Dedicated Top-Left Back Button for Loading Screen */}
                        <TouchableOpacity
                            style={[
                                styles.loadingBackButton,
                                {
                                    top: Math.max(16, insets.top),
                                    left: Math.max(24, insets.left),
                                }
                            ]}
                            onPress={handleClose}
                            activeOpacity={0.7}
                            hitSlop={{ top: 15, left: 15, right: 15, bottom: 15 }}
                        >
                            <Ionicons name="chevron-back" size={28} color="#fff" />
                        </TouchableOpacity>

                        {/* Top-Right Episodes List Button during loading/episode switch */}
                        {isInitialLoading && hasEpisodes && (
                            <TouchableOpacity
                                style={[
                                    styles.headerCircleBtn,
                                    {
                                        position: 'absolute',
                                        top: Math.max(16, insets.top),
                                        right: Math.max(24, insets.right),
                                        zIndex: 20,
                                    }
                                ]}
                                onPress={onEpisodesOpenCb}
                                activeOpacity={0.7}
                                hitSlop={{ top: 15, left: 15, right: 15, bottom: 15 }}
                                accessibilityLabel="Episodes List"
                            >
                                <Ionicons name="albums-outline" size={20} color="#fff" />
                            </TouchableOpacity>
                        )}

                        <Animated.View style={[
                            { alignItems: 'center', justifyContent: 'center' },
                            {
                                transform: [{
                                    scale: stremioPulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1.02] })
                                }],
                                opacity: stremioPulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.0] })
                            }
                        ]}>
                            {/* Single Title Fill Animation: smoothly reveals as stream buffers & connects */}
                            <View
                                style={styles.stremioTextProgressContainer}
                                onLayout={(e) => {
                                    const w = Math.ceil(e.nativeEvent.layout.width);
                                    if (w > 0 && Math.abs(w - titleLayoutWidth) > 1) {
                                        setTitleLayoutWidth(w);
                                    }
                                }}
                            >
                                {/* Muted background base text */}
                                <Text style={styles.stremioLoadTitleBase} numberOfLines={1}>
                                    {displayTitle}
                                </Text>

                                {/* Filled illuminated foreground text */}
                                {(() => {
                                    const activeW = titleLayoutWidth > 0 ? titleLayoutWidth : Math.min(380, containerWidth * 0.75);
                                    return (
                                        <Animated.View
                                            style={[
                                                styles.stremioLoadTitleFillContainer,
                                                {
                                                    width: activeW,
                                                    transform: [{
                                                        translateX: progressAnim.interpolate({
                                                            inputRange: [0, 1],
                                                            outputRange: [-activeW, 0],
                                                        })
                                                    }]
                                                }
                                            ]}
                                        >
                                            <Animated.View
                                                style={{
                                                    width: activeW,
                                                    transform: [{
                                                        translateX: progressAnim.interpolate({
                                                            inputRange: [0, 1],
                                                            outputRange: [activeW, 0],
                                                        })
                                                    }]
                                                }}
                                            >
                                                <Text style={styles.stremioLoadTitleFill} numberOfLines={1}>
                                                    {displayTitle}
                                                </Text>
                                            </Animated.View>
                                        </Animated.View>
                                    );
                                })()}
                            </View>
                        </Animated.View>
                    </Animated.View>
                )}

                {/* Non-Intrusive Mid-Play Buffering Spinner (When playback has already started) */}
                {isMidPlayBuffering && !errorMsg && (
                    <View style={styles.midPlayBufferContainer} pointerEvents="none">
                        <ActivityIndicator size="large" color={accentColor} />
                    </View>
                )}

                {/* Skip Intro Floating Button (hides after skipping, passing 150s, or if resumed past intro) */}
                {(!introSkipped || canSkipMoreIntro) && !hasResumedPastIntro && currentTime >= 4 && currentTime < 150 && duration > 240 && !isLocked && (
                    <Animated.View
                        pointerEvents="box-none"
                        style={{
                            position: 'absolute',
                            bottom: 36,
                            left: Math.max(24, insets.left),
                            transform: [{
                                translateY: controlsOpacity.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [0, -109],
                                }),
                            }],
                        }}
                    >
                        <TouchableOpacity
                            style={[styles.skipIntroBtn, { position: 'relative', bottom: 0, left: 0 }]}
                            activeOpacity={0.8}
                            onPress={handleSkipIntro}
                        >
                            <Ionicons name="play-forward-circle" size={18} color={accentColor} />
                            <Text style={styles.skipIntroText}>
                                {canSkipMoreIntro ? 'Skip More (+30s)' : 'Skip Intro'}
                            </Text>
                        </TouchableOpacity>
                    </Animated.View>
                )}


                {/* Quick Manual Next Episode Floating Chip (>80% progress, Vega Parity) */}
                {nextEpisodeObj && showManualNextOnBar && !shouldShowNextEpCard && !isLocked && (
                    <Animated.View
                        pointerEvents="box-none"
                        style={{
                            position: 'absolute',
                            bottom: 36,
                            right: Math.max(24, insets.right),
                            transform: [{
                                translateY: controlsOpacity.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [0, -109],
                                }),
                            }],
                        }}
                    >
                        <TouchableOpacity
                            style={[styles.skipIntroBtn, { position: 'relative', bottom: 0, left: 0, right: 0 }]}
                            activeOpacity={0.8}
                            onPress={handlePlayNextEpisode}
                        >
                            <Ionicons name="play-skip-forward" size={16} color={accentColor} />
                            <Text style={styles.skipIntroText}>
                                {`Next • S${nextSeasonNum}E${nextEpisodeNum}`}
                            </Text>
                        </TouchableOpacity>
                    </Animated.View>
                )}

                {/* Modernized Floating "Next Episode" Glass Card */}
                {shouldShowNextEpCard && !isInitialLoading && (
                    <Animated.View
                        style={[
                            styles.nextEpisodeCard,
                            {
                                bottom: 28,
                                borderColor: `${accentColor}44`,
                                opacity: nextEpCardAnim,
                                transform: [{
                                    translateY: Animated.add(
                                        nextEpCardAnim.interpolate({
                                            inputRange: [0, 1],
                                            outputRange: [18, 0],
                                        }),
                                        controlsOpacity.interpolate({
                                            inputRange: [0, 1],
                                            outputRange: [0, -66],
                                        })
                                    ),
                                }],
                            }
                        ]}
                    >
                        {/* Header: Up Next Badge + Dismiss Button */}
                        <View style={styles.nextEpisodeCardHeader}>
                            <View style={styles.nextEpisodeTagRow}>
                                <Ionicons name="play-skip-forward" size={13} color={accentColor} />
                                <Text style={[styles.nextEpisodeTagText, { color: accentColor }]}>
                                    UP NEXT • S{nextSeasonNum} E{nextEpisodeNum}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={handleDismissNextEp}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                style={styles.nextEpisodeCloseBtn}
                                accessibilityLabel="Dismiss next episode preview"
                            >
                                <Ionicons name="close" size={16} color="rgba(255, 255, 255, 0.65)" />
                            </TouchableOpacity>
                        </View>

                        {/* Middle: Thumbnail + Title + Status */}
                        <View style={styles.nextEpisodeBodyRow}>
                            {nextEpThumb ? (
                                <Image
                                    source={{ uri: nextEpThumb }}
                                    style={styles.nextEpisodeThumbnail}
                                    contentFit="cover"
                                    cachePolicy="memory-disk"
                                />
                            ) : (
                                <View style={styles.nextEpisodeThumbPlaceholder}>
                                    <Ionicons name="film-outline" size={20} color="rgba(255, 255, 255, 0.45)" />
                                </View>
                            )}
                            <View style={styles.nextEpisodeInfoCol}>
                                <Text style={styles.nextEpisodeTitleText} numberOfLines={1}>
                                    {nextEpTitle}
                                </Text>
                                <Text style={styles.nextEpisodeStatusText} numberOfLines={1}>
                                    {autoNextCountdown !== null
                                        ? `Playing automatically in ${autoNextCountdown}s`
                                        : `Episode ${nextEpisodeNum}`}
                                </Text>
                            </View>
                        </View>

                        {/* Action: Play Now */}
                        <TouchableOpacity
                            style={[
                                styles.nextEpisodePlayBtn,
                                { backgroundColor: accentColor, shadowColor: accentColor }
                            ]}
                            onPress={handlePlayNextEpisode}
                            disabled={isResolvingNextEp}
                            activeOpacity={0.82}
                            accessibilityLabel="Play Next Episode Now"
                        >
                            {isResolvingNextEp ? (
                                <>
                                    <ActivityIndicator size="small" color="#fff" />
                                    <Text style={styles.nextEpisodePlayBtnText}>Loading Episode...</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="play" size={14} color="#fff" />
                                    <Text style={styles.nextEpisodePlayBtnText}>
                                        {autoNextCountdown !== null ? `Play Now (${autoNextCountdown}s)` : 'Play Now'}
                                    </Text>
                                </>
                            )}
                        </TouchableOpacity>

                        {/* Countdown progress indicator — animated smoothly via autoNextProgressAnim
                            so the fill doesn't jump at each 1-second boundary. */}
                        {autoNextCountdown !== null && (
                            <View style={styles.nextEpisodeProgressTrack}>
                                <Animated.View
                                    style={[
                                        styles.nextEpisodeProgressFill,
                                        {
                                            width: autoNextProgressAnim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: ['0%', '100%'],
                                            }),
                                            backgroundColor: accentColor,
                                        }
                                    ]}
                                />
                            </View>
                        )}
                    </Animated.View>
                )}

                {/* "Loading next episode" banner removed by request: the Next Episode
                    button shows its own spinner while the next episode resolves. */}

                {/* Error card */}
                {!!errorMsg && (
                    <View style={[styles.loadingOverlay, { elevation: 20 }]} pointerEvents="box-none">
                        <View style={styles.errorCard}>
                            <Ionicons name={isGatewayError ? 'server-outline' : 'warning-outline'} size={42} color="#ff6b6b" />
                            <Text style={styles.errorTitle}>{isGatewayError ? 'Gateway Unavailable' : 'Playback Error'}</Text>
                            <Text style={styles.errorText}>{errorMsg}</Text>
                            {canRevertPreviousStream && (
                                <TouchableOpacity
                                    style={[styles.retryButton, { backgroundColor: '#3B82F6', marginTop: 12 }]}
                                    onPress={revertToPreviousStream}
                                >
                                    <Ionicons name="arrow-undo" size={16} color="#FFFFFF" />
                                    <Text style={[styles.retryLabel, { color: '#FFFFFF' }]}>Previous Server</Text>
                                </TouchableOpacity>
                            )}
                            {canTryNextSource && (
                                <TouchableOpacity
                                    style={[styles.retryButton, { backgroundColor: '#10B981', marginTop: 12 }]}
                                    onPress={handleTryNextSource}
                                >
                                    <Ionicons name="play-skip-forward" size={16} color="#001019" />
                                    <Text style={styles.retryLabel}>
                                        {`Try Next Source (${streamsList[selectedStreamIndex + 1]?.quality || 'Next'})`}
                                    </Text>
                                </TouchableOpacity>
                            )}
                            {isGatewayError ? (
                                // Gateway error - retry is the primary action, external player is useless here
                                <TouchableOpacity
                                    style={[styles.retryButton, { backgroundColor: accentColor, marginTop: 12 }]}
                                    onPress={retryPlayback}
                                >
                                    <Ionicons name="refresh-outline" size={16} color="#001019" />
                                    <Text style={styles.retryLabel}>Try Again</Text>
                                </TouchableOpacity>
                            ) : (
                                <TouchableOpacity
                                    style={[styles.retryButton, { backgroundColor: accentColor, marginTop: 12 }]}
                                    onPress={handleExternalPlay}
                                    disabled={isExternalLoading}
                                >
                                    {isExternalLoading
                                        ? <><ActivityIndicator size="small" color="#001019" /><Text style={styles.retryLabel}>Opening...</Text></>
                                        : <><Ionicons name="open-outline" size={16} color="#001019" /><Text style={styles.retryLabel}>Open in External Player</Text></>
                                    }
                                </TouchableOpacity>
                            )}
                            {!isGatewayError && (
                                <TouchableOpacity
                                    style={[styles.retryButton, { backgroundColor: accentColor, marginTop: 10 }]}
                                    onPress={handleNavigateToStreamList}
                                >
                                    <Ionicons name="list" size={16} color="#FFFFFF" />
                                    <Text style={styles.retryLabel}>Choose Another Stream</Text>
                                </TouchableOpacity>
                            )}
                            {!isGatewayError && (
                                <TouchableOpacity style={[styles.retryButton, { marginTop: 10 }]} onPress={retryPlayback}>
                                    <Ionicons name="refresh" size={16} color="#001019" />
                                    <Text style={styles.retryLabel}>Retry</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity style={[styles.retryButton, { marginTop: 10 }]} onPress={handleClose}>
                                <Ionicons name="arrow-back" size={16} color="#001019" />
                                <Text style={styles.retryLabel}>Go Back</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}
            </View>

            {/* Locked-screen tap layer — lives outside the auto-hiding controls
                overlay so it stays interactive even when the controls fade out.
                The first tap reveals an unlock button; the button itself stays
                for 10s then auto-hides, with a small persistent badge in the
                corner so the lock state is always discoverable. */}
            {isLocked && (
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={flashUnlockHint}
                >
                    <Animated.View
                        pointerEvents="none"
                        style={[styles.lockedScrim, { opacity: unlockHintAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.18] }) }]}
                    />
                    <TouchableOpacity
                        style={[styles.lockBadgePill, { backgroundColor: accentColor }]}
                        onPress={unlockPlayer}
                        activeOpacity={0.7}
                        hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                        accessibilityLabel="Unlock player"
                    >
                        <Ionicons name="lock-closed" size={12} color="#fff" />
                    </TouchableOpacity>
                    {unlockHintMounted && (
                        <Animated.View
                            pointerEvents="box-none"
                            style={[styles.unlockHint, { opacity: unlockHintAnim }]}
                        >
                            <TouchableOpacity
                                style={styles.unlockBtn}
                                onPress={unlockPlayer}
                                activeOpacity={0.7}
                            >
                                <Ionicons name="lock-closed" size={20} color={accentColor} />
                                <Text style={styles.unlockBtnText}>Tap to unlock</Text>
                            </TouchableOpacity>
                        </Animated.View>
                    )}
                </Pressable>
            )}

            {/* Playback & More Options Sheet */}
            <AnimatedSheetModal visible={moreMenuOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setMoreMenuOpen(false)}>
                    <Pressable style={styles.moreOptionsCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <View style={styles.moreOptionsHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <Ionicons name="options-outline" size={20} color={accentColor} />
                                <Text style={styles.modalTitle}>Quick Settings & Options</Text>
                            </View>
                            <TouchableOpacity onPress={() => setMoreMenuOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                <Ionicons name="close" size={22} color="#fff" />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
                            <View style={styles.moreOptionsGrid}>
                                {/* Playback & Framing - only show actions that are NOT currently displayed on the player bar */}
                                {(!isSpeedOnBar || !isFitOnBar || !isPipOnBar) && (
                                    <>
                                        <Text style={styles.moreSectionTitle}>Playback & Framing</Text>

                                        {/* Playback Speed (only shown in More if not on bottom bar) */}
                                        {!isSpeedOnBar && (
                                            <TouchableOpacity
                                                style={styles.moreOptionItem}
                                                onPress={() => { setMoreMenuOpen(false); setSettingsOpen(true); }}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(167, 139, 250, 0.15)' }]}>
                                                    <Ionicons name="speedometer-outline" size={20} color={accentColor} />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.moreOptionLabel}>Speed</Text>
                                                    <Text style={styles.moreOptionValue}>{`${SPEED_OPTIONS[speedIndex]}x`}</Text>
                                                </View>
                                                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                            </TouchableOpacity>
                                        )}

                                        {/* Aspect / Content Fit (only shown in More if not on bottom bar) */}
                                        {!isFitOnBar && (
                                            <TouchableOpacity
                                                style={styles.moreOptionItem}
                                                onPress={cycleContentFit}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(255, 255, 255, 0.1)' }]}>
                                                    <Ionicons name="expand-outline" size={20} color="#fff" />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.moreOptionLabel}>Aspect Ratio</Text>
                                                    <Text style={styles.moreOptionValue}>{CONTENT_FIT_LABELS[contentFit]}</Text>
                                                </View>
                                                <Ionicons name="sync-outline" size={16} color="rgba(255,255,255,0.4)" />
                                            </TouchableOpacity>
                                        )}

                                        {/* Picture in Picture (only shown in More if not on bottom bar) */}
                                        {!isPipOnBar && (
                                            <TouchableOpacity
                                                style={styles.moreOptionItem}
                                                onPress={() => { setMoreMenuOpen(false); handlePip(); }}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
                                                    <MaterialCommunityIcons name="picture-in-picture-bottom-right-outline" size={20} color={accentColor} />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.moreOptionLabel}>Picture in Picture</Text>
                                                    <Text style={styles.moreOptionValue}>Floating mini player</Text>
                                                </View>
                                                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                            </TouchableOpacity>
                                        )}
                                    </>
                                )}

                                {/* Tools & Playback - deduplicated actions */}
                                <Text style={styles.moreSectionTitle}>Tools & Playback</Text>

                                {/* Frame Snapshot (only shown in More if not on bottom bar) */}
                                {!isSnapshotOnBar && (
                                    <TouchableOpacity
                                        style={styles.moreOptionItem}
                                        onPress={() => { setMoreMenuOpen(false); handleTakeSnapshot(); }}
                                        activeOpacity={0.7}
                                    >
                                        <View style={[styles.moreOptionIconWrap, { backgroundColor: `${accentColor}25` }]}>
                                            <Ionicons name="camera-outline" size={20} color={accentColor} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.moreOptionLabel}>Frame Snapshot</Text>
                                            <Text style={styles.moreOptionValue}>Save current frame to photos</Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                    </TouchableOpacity>
                                )}

                                {/* Trim Clip */}
                                <TouchableOpacity
                                    style={styles.moreOptionItem}
                                    onPress={() => { setMoreMenuOpen(false); onTrimOpenCb(); }}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(244, 63, 94, 0.15)' }]}>
                                        <Ionicons name="cut-outline" size={20} color="#f43f5e" />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.moreOptionLabel}>Trim Clip</Text>
                                        <Text style={styles.moreOptionValue}>Cut & save video scene</Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                </TouchableOpacity>

                                {/* Play from Beginning (Phase 3 parity) */}
                                {currentTime > 15 && (
                                    <TouchableOpacity
                                        style={styles.moreOptionItem}
                                        onPress={() => { setMoreMenuOpen(false); handlePlayFromBeginning(); }}
                                        activeOpacity={0.7}
                                    >
                                        <View style={[styles.moreOptionIconWrap, { backgroundColor: `${accentColor}25` }]}>
                                            <Ionicons name="refresh" size={20} color={accentColor} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.moreOptionLabel}>Play from Beginning</Text>
                                            <Text style={styles.moreOptionValue}>Restart playback from 0:00</Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                    </TouchableOpacity>
                                )}

                                {/* Repeat Video Toggle */}
                                <TouchableOpacity
                                    style={styles.moreOptionItem}
                                    onPress={() => { setMoreMenuOpen(false); toggleRepeat(); }}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.moreOptionIconWrap, { backgroundColor: isRepeat ? `${accentColor}30` : 'rgba(255, 255, 255, 0.08)' }]}>
                                        <Ionicons name={isRepeat ? 'repeat' : 'repeat-outline'} size={20} color={isRepeat ? accentColor : '#fff'} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.moreOptionLabel}>Repeat Video</Text>
                                        <Text style={[styles.moreOptionValue, isRepeat && { color: accentColor }]}>
                                            {isRepeat ? 'On: Loop this video' : 'Off'}
                                        </Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                </TouchableOpacity>

                                {/* Series & Episodes */}
                                {isSeries && (
                                    <>
                                        <Text style={styles.moreSectionTitle}>Series & Episodes</Text>
                                        {hasEpisodes && (
                                            <TouchableOpacity
                                                style={styles.moreOptionItem}
                                                onPress={() => { setMoreMenuOpen(false); onEpisodesOpenCb(); }}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.moreOptionIconWrap, { backgroundColor: `${accentColor}25` }]}>
                                                    <Ionicons name="layers-outline" size={20} color={accentColor} />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.moreOptionLabel}>Episodes</Text>
                                                    <Text style={styles.moreOptionValue}>{`S${currentSeason || 1} • E${currentEpisode || 1}`}</Text>
                                                </View>
                                                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                            </TouchableOpacity>
                                        )}
                                        {nextEpisodeObj && (
                                            <TouchableOpacity
                                                style={styles.moreOptionItem}
                                                onPress={() => { setMoreMenuOpen(false); handlePlayNextEpisode(); }}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.moreOptionIconWrap, { backgroundColor: `${accentColor}25` }]}>
                                                    <Ionicons name="play-skip-forward-outline" size={20} color={accentColor} />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.moreOptionLabel}>Next Episode</Text>
                                                    <Text style={styles.moreOptionValue}>{`Play S${nextSeasonNum} • E${nextEpisodeNum}`}</Text>
                                                </View>
                                                <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                            </TouchableOpacity>
                                        )}
                                    </>
                                )}

                                {/* System & Sources */}
                                <Text style={styles.moreSectionTitle}>System & Sources</Text>

                                {/* External Player */}
                                <TouchableOpacity
                                    style={styles.moreOptionItem}
                                    onPress={() => { setMoreMenuOpen(false); handleExternalPlay(); }}
                                    disabled={isExternalLoading}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(169, 223, 255, 0.15)' }]}>
                                        {isExternalLoading ? (
                                            <ActivityIndicator size="small" color="#A9DFFF" />
                                        ) : (
                                            <Ionicons name="open-outline" size={20} color="#A9DFFF" />
                                        )}
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.moreOptionLabel}>External Player</Text>
                                        <Text style={styles.moreOptionValue}>Open in VLC / MX Player</Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                </TouchableOpacity>

                                {/* Torrent Files (only shown in More if not on bottom bar) */}
                                {torrentFiles.length > 1 && !isFilesOnBar && (
                                    <TouchableOpacity
                                        style={styles.moreOptionItem}
                                        onPress={() => { setMoreMenuOpen(false); setFilesModalOpen(true); }}
                                        activeOpacity={0.7}
                                    >
                                        <View style={[styles.moreOptionIconWrap, { backgroundColor: `${accentColor}26` }]}>
                                            <Ionicons name="list-outline" size={20} color={accentColor} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.moreOptionLabel}>Torrent Files</Text>
                                            <Text style={styles.moreOptionValue}>{`${torrentFiles.length} files available`}</Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                    </TouchableOpacity>
                                )}

                                {/* Streams Switcher (if > 1) */}
                                {streamsList.length > 1 && (
                                    <TouchableOpacity
                                        style={styles.moreOptionItem}
                                        onPress={() => {
                                            setMoreMenuOpen(false);
                                            onStreamsOpenCb();
                                        }}
                                        activeOpacity={0.7}
                                    >
                                        <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(167, 139, 250, 0.15)' }]}>
                                            <Ionicons name="server-outline" size={20} color={accentColor} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.moreOptionLabel}>Stream Sources</Text>
                                            <Text style={styles.moreOptionValue}>{`${streamsList.length} streams available`}</Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                    </TouchableOpacity>
                                )}

                                {/* Sleep Timer */}
                                <TouchableOpacity
                                    style={styles.moreOptionItem}
                                    onPress={() => { setMoreMenuOpen(false); setSleepModalOpen(true); }}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.moreOptionIconWrap, { backgroundColor: sleepRemainingSec !== null ? `${accentColor}40` : 'rgba(255, 255, 255, 0.08)' }]}>
                                        <Ionicons name="moon-outline" size={20} color={sleepRemainingSec !== null ? accentColor : '#fff'} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.moreOptionLabel}>Sleep Timer</Text>
                                        <Text style={[styles.moreOptionValue, sleepRemainingSec !== null && { color: accentColor }]}>
                                            {sleepRemainingSec !== null
                                                ? (sleepTimerMinutes === 'end' ? 'Active: End of video' : `Active: ${Math.ceil(sleepRemainingSec / 60)}m left`)
                                                : 'Off'}
                                        </Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.4)" />
                                </TouchableOpacity>
                            </View>
                        </ScrollView>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Unified Vega-Parity Quality & Sources Modal */}
            <AnimatedSheetModal visible={qualityMenuOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setQualityMenuOpen(false)}>
                    <Pressable style={[styles.modalCard, { maxHeight: '88%' }]} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>
                            {sourceMenuTab === 'quality' ? 'Select Resolution' : `Available Streams & Servers (${streamsList.length})`}
                        </Text>
                        <View style={styles.modalHeaderBar} />

                        {/* Segmented Tab Switcher (Vega Parity) */}
                        <View style={styles.sourceMenuTabBar}>
                            <TouchableOpacity
                                style={[styles.sourceMenuTab, sourceMenuTab === 'quality' && styles.sourceMenuTabActive]}
                                onPress={() => setSourceMenuTab('quality')}
                                activeOpacity={0.8}
                            >
                                <Ionicons name="sparkles" size={13} color={sourceMenuTab === 'quality' ? '#fff' : 'rgba(255,255,255,0.6)'} />
                                <Text style={[styles.sourceMenuTabText, sourceMenuTab === 'quality' && styles.sourceMenuTabTextActive]}>
                                    Resolutions
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.sourceMenuTab, sourceMenuTab === 'servers' && styles.sourceMenuTabActive]}
                                onPress={() => setSourceMenuTab('servers')}
                                activeOpacity={0.8}
                            >
                                <Ionicons name="server" size={13} color={sourceMenuTab === 'servers' ? '#fff' : 'rgba(255,255,255,0.6)'} />
                                <Text style={[styles.sourceMenuTabText, sourceMenuTab === 'servers' && styles.sourceMenuTabTextActive]}>
                                    {`Servers (${streamsList.length})`}
                                </Text>
                            </TouchableOpacity>
                        </View>

                        <Text style={styles.modalDescription}>
                            {sourceMenuTab === 'quality'
                                ? (currentProviderName
                                    ? `Available resolutions from ${currentProviderName}. Tap to switch and resume seamlessly.`
                                    : 'Select a video streaming quality. Tap to switch and resume seamlessly.')
                                : 'Switch between streaming sources, qualities (4K/1080p/720p), or provider servers.'}
                        </Text>

                        {sourceMenuTab === 'quality' ? (
                            <ScrollView style={{ flexShrink: 1, maxHeight: 260, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                                {availableQualityOptions.map((opt) => {
                                    const isActive = Boolean(opt.isActive);
                                    return (
                                        <TouchableOpacity
                                            key={opt.key || opt.quality}
                                            style={[styles.trackButton, isActive && styles.trackButtonActive]}
                                            onPress={() => handleSelectQualityOption(opt)}
                                        >
                                            <Ionicons
                                                name={isActive ? 'checkmark-circle' : 'stats-chart-outline'}
                                                size={20}
                                                color={isActive ? accentColor : '#fff'}
                                            />
                                            <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                    <Text style={[styles.trackButtonText, { marginLeft: 0 }, isActive && styles.trackButtonTextActive]}>
                                                        {opt.label}
                                                    </Text>
                                                    <View style={{ backgroundColor: isActive ? `${accentColor}25` : 'rgba(255,255,255,0.1)', paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 999, borderCurve: 'continuous' }}>
                                                        <Text style={{ color: isActive ? accentColor : '#fff', fontSize: 10, fontWeight: '600' }}>
                                                            {opt.quality}
                                                        </Text>
                                                    </View>
                                                </View>
                                                {Boolean(opt.subLabel) && (
                                                    <Text style={[styles.fileSizeText, isActive && styles.fileSizeTextActive]} numberOfLines={1}>
                                                        {opt.subLabel}
                                                    </Text>
                                                )}
                                            </View>
                                            {isActive && (
                                                <Ionicons name="checkmark-circle" size={20} color={accentColor} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        ) : (
                            <ScrollView style={{ flexShrink: 1, maxHeight: 260, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                                {streamsList.map((st, idx) => {
                                    const isActive = idx === selectedStreamIndex || (st.url && st.url === safeUrl);
                                    const q = st.quality || 'HD';
                                    const prov = st.addonName || st.providerName || (st.isTorrent ? 'Torrent' : 'Direct');
                                    const serverTitle = cleanServerTitle(st, prov);
                                    return (
                                        <TouchableOpacity
                                            key={`stream-opt-${idx}`}
                                            style={[styles.trackButton, isActive && styles.trackButtonActive]}
                                            onPress={() => {
                                                setQualityMenuOpen(false);
                                                handleSwitchStream(st, idx);
                                            }}
                                        >
                                            <Ionicons
                                                name={isActive ? 'play-circle' : 'server-outline'}
                                                size={20}
                                                color={isActive ? accentColor : '#fff'}
                                            />
                                            <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                    <Text style={[styles.trackButtonText, { marginLeft: 0 }, isActive && styles.trackButtonTextActive]} numberOfLines={1}>
                                                        {`${prov} • ${serverTitle}`}
                                                    </Text>
                                                    {q && (
                                                        <View style={{ backgroundColor: `${accentColor}25`, paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 999, borderCurve: 'continuous' }}>
                                                            <Text style={{ color: accentColor, fontSize: 10, fontWeight: '600' }}>{q}</Text>
                                                        </View>
                                                    )}
                                                    {Array.isArray(st.languages) && st.languages.length > 0 && (
                                                        <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '700' }} numberOfLines={1}>
                                                            {languageLabels(st.languages.slice(0, 2)).join(' • ')}
                                                        </Text>
                                                    )}
                                                </View>
                                                <Text style={[styles.fileSizeText, isActive && styles.fileSizeTextActive]} numberOfLines={1}>
                                                    {st.title || st.name || ''}
                                                </Text>
                                            </View>
                                            {isActive && (
                                                <Ionicons name="checkmark-circle" size={20} color={accentColor} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        )}
                        <TouchableOpacity style={styles.closeSettingsBtn} onPress={() => setQualityMenuOpen(false)}>
                            <Text style={styles.closeSettingsText}>Done</Text>
                        </TouchableOpacity>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Playback Speed Modal */}
            <AnimatedSheetModal visible={settingsOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setSettingsOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Playback Speed</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            Adjust the playback speed of the video.
                        </Text>
                        <View style={styles.chipGrid}>
                            {SPEED_OPTIONS.map((speed, idx) => (
                                <ChipButton
                                    key={String(speed)}
                                    icon="speedometer-outline"
                                    label={`${speed}x`}
                                    accent={idx === speedIndex}
                                    onPress={() => { setSpeedIndex(idx); setSettingsOpen(false); }}
                                />
                            ))}
                        </View>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Audio Tracks Modal */}
            <AnimatedSheetModal visible={audioMenuOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setAudioMenuOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Audio Tracks</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            {availableAudioTracks.length > 0
                                ? 'Select an embedded audio track from the video stream.'
                                : 'Select a different audio language or dubbed track.'}
                        </Text>
                        <ScrollView style={{ flexShrink: 1, maxHeight: 220, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                            {availableAudioTracks.length > 0 ? (
                                <>
                                    <TouchableOpacity
                                        key="vlc-audio-track-default"
                                        style={[styles.trackButton, selectedVlcAudioTrack === -1 && styles.trackButtonActive]}
                                        onPress={() => { selectDefaultAudioTrack(); setAudioMenuOpen(false); }}
                                    >
                                        <Ionicons
                                            name={selectedVlcAudioTrack === -1 ? 'musical-notes' : 'volume-medium-outline'}
                                            size={20}
                                            color={selectedVlcAudioTrack === -1 ? accentColor : '#fff'}
                                        />
                                        <Text style={[styles.trackButtonText, selectedVlcAudioTrack === -1 && styles.trackButtonTextActive]}>
                                            Default / Original Audio
                                        </Text>
                                        {selectedVlcAudioTrack === -1 && (
                                            <Ionicons name="checkmark-circle" size={20} color={accentColor} style={{ flex: 1, textAlign: 'right' }} />
                                        )}
                                    </TouchableOpacity>
                                    {availableAudioTracks.map((track) => {
                                        const isActive = track.id === selectedVlcAudioTrack;
                                        return (
                                            <TouchableOpacity
                                                key={'vlc-audio-track-' + track.id}
                                                style={[styles.trackButton, isActive && styles.trackButtonActive]}
                                                onPress={() => {
                                                    setSelectedVlcAudioTrack(track.id);
                                                    rememberAudioTrack(track);
                                                    setAudioMenuOpen(false);
                                                }}
                                            >
                                                <Ionicons
                                                    name={isActive ? 'musical-notes' : 'volume-medium-outline'}
                                                    size={20}
                                                    color={isActive ? accentColor : '#fff'}
                                                />
                                                <Text style={[styles.trackButtonText, isActive && styles.trackButtonTextActive]}>
                                                    {track.name || `Audio Track ${track.id}`}
                                                </Text>
                                                {isActive && (
                                                    <Ionicons name="checkmark-circle" size={20} color={accentColor} style={{ flex: 1, textAlign: 'right' }} />
                                                )}
                                            </TouchableOpacity>
                                        );
                                    })}
                                </>
                            ) : (
                                audioLanguages.map((lang, idx) => (
                                    <TouchableOpacity
                                        key={'lang-' + lang + '-' + idx}
                                        style={[styles.trackButton, idx === selectedAudioIndex && styles.trackButtonActive]}
                                        onPress={() => { selectAudioLang(idx); setAudioMenuOpen(false); }}
                                    >
                                        <Ionicons
                                            name={idx === selectedAudioIndex ? 'musical-notes' : 'volume-medium-outline'}
                                            size={20}
                                            color={idx === selectedAudioIndex ? accentColor : '#fff'}
                                        />
                                        <Text style={[styles.trackButtonText, idx === selectedAudioIndex && styles.trackButtonTextActive]}>
                                            {lang}
                                        </Text>
                                        {idx === selectedAudioIndex && (
                                            <Ionicons name="checkmark-circle" size={20} color={accentColor} style={{ flex: 1, textAlign: 'right' }} />
                                        )}
                                    </TouchableOpacity>
                                ))
                            )}
                        </ScrollView>
                        <TouchableOpacity style={styles.closeSettingsBtn} onPress={() => setAudioMenuOpen(false)}>
                            <Text style={styles.closeSettingsText}>Done</Text>
                        </TouchableOpacity>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Files Modal */}
            <AnimatedSheetModal visible={filesModalOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setFilesModalOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Torrent Files ({torrentFiles.length})</Text>
                        <View style={styles.modalHeaderBar} />
                        <ScrollView style={{ maxHeight: 220, marginTop: 10 }} keyboardShouldPersistTaps="handled">
                            {torrentFiles.map((file, idx) => {
                                const isActive = idx === currentFileIdx;
                                return (
                                    <TouchableOpacity
                                        key={'file-' + idx}
                                        style={[styles.trackButton, isActive && styles.trackButtonActive]}
                                        onPress={() => selectFile(idx)}
                                    >
                                        <Ionicons
                                            name={isActive ? 'play-circle' : 'document-outline'}
                                            size={20}
                                            color={isActive ? accentColor : '#fff'}
                                        />
                                        <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
                                            <Text style={[styles.trackButtonText, isActive && styles.trackButtonTextActive]} numberOfLines={2}>
                                                {file.name}
                                            </Text>
                                            <Text style={[styles.fileSizeText, isActive && styles.fileSizeTextActive]}>
                                                {formatBytes(file.length)}
                                            </Text>
                                        </View>
                                        {isActive && (
                                            <Ionicons name="checkmark-circle" size={20} color={accentColor} />
                                        )}
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                        <TouchableOpacity style={styles.closeSettingsBtn} onPress={() => setFilesModalOpen(false)}>
                            <Text style={styles.closeSettingsText}>Close</Text>
                        </TouchableOpacity>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Subtitles Modal */}
            <AnimatedSheetModal visible={subtitleMenuOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setSubtitleMenuOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <Text style={styles.modalTitle}>Subtitles</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            Pick an external SRT/VTT file or pick an embedded track.
                        </Text>
                        <View style={styles.externalSubRow}>
                            <TouchableOpacity
                                style={styles.externalSubBtn}
                                onPress={pickExternalSubtitle}
                            >
                                <Ionicons name="document-attach-outline" size={18} color={accentColor} />
                                <Text style={styles.externalSubBtnText}>
                                    {externalSubtitleUri ? 'Replace file' : 'Load .srt / .vtt'}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.externalSubBtn}
                                onPress={openOnlineSubtitleSearch}
                            >
                                <Ionicons name="cloud-download-outline" size={18} color={accentColor} />
                                <Text style={styles.externalSubBtnText}>Search Online</Text>
                            </TouchableOpacity>
                            {externalSubtitleUri ? (
                                <TouchableOpacity
                                    style={[styles.externalSubBtn, { backgroundColor: 'rgba(255, 107, 107, 0.12)' }]}
                                    onPress={clearExternalSubtitle}
                                >
                                    <Ionicons name="trash-outline" size={18} color="#ff6b6b" />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                        {externalSubtitleUri ? (
                            <Text style={styles.externalSubName} numberOfLines={1}>{externalSubtitleName}</Text>
                        ) : null}
                        <Text style={styles.modalSectionHeader}>Embedded</Text>
                        <ScrollView style={{ flexShrink: 1, maxHeight: 200, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                            <TouchableOpacity
                                style={[styles.trackButton, selectedTextTrack === -1 && !externalSubtitleUri && styles.trackButtonActive]}
                                onPress={() => { disableSubtitles(); setSubtitleMenuOpen(false); }}
                            >
                                <Ionicons
                                    name={selectedTextTrack === -1 && !externalSubtitleUri ? 'chatbubble' : 'chatbubble-outline'}
                                    size={20}
                                    color={selectedTextTrack === -1 && !externalSubtitleUri ? accentColor : '#fff'}
                                />
                                <Text style={[styles.trackButtonText, selectedTextTrack === -1 && !externalSubtitleUri && styles.trackButtonTextActive]}>
                                    Disable Subtitles
                                </Text>
                                {selectedTextTrack === -1 && !externalSubtitleUri && (
                                    <Ionicons name="checkmark-circle" size={20} color={accentColor} style={{ flex: 1, textAlign: 'right' }} />
                                )}
                            </TouchableOpacity>

                            {availableTextTracks.length === 0 ? (
                                <Text style={styles.noTracksText}>No embedded subtitles detected.</Text>
                            ) : (
                                availableTextTracks.map((track) => {
                                    if (track.id === -1) return null;
                                    const trackId = typeof track.id === 'number' ? track.id : 1;
                                    return (
                                        <TouchableOpacity
                                            key={'sub-track-' + trackId}
                                            style={[styles.trackButton, selectedTextTrack === trackId && styles.trackButtonActive]}
                                            onPress={() => { selectEmbeddedSubtitleTrack(trackId, track.name || ''); setSubtitleMenuOpen(false); }}
                                        >
                                            <Ionicons
                                                name={selectedTextTrack === trackId ? 'chatbox' : 'chatbox-outline'}
                                                size={20}
                                                color={selectedTextTrack === trackId ? accentColor : '#fff'}
                                            />
                                            <Text style={[styles.trackButtonText, selectedTextTrack === trackId && styles.trackButtonTextActive]}>
                                                {track.name || `Subtitle Track ${trackId}`}
                                            </Text>
                                            {selectedTextTrack === trackId && (
                                                <Ionicons name="checkmark-circle" size={20} color={accentColor} style={{ flex: 1, textAlign: 'right' }} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </ScrollView>
                        <TouchableOpacity style={styles.closeSettingsBtn} onPress={() => setSubtitleMenuOpen(false)}>
                            <Text style={styles.closeSettingsText}>Done</Text>
                        </TouchableOpacity>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Online Subtitles Search Modal (OpenSubtitles) */}
            {onlineSubOpen && (
                <AnimatedSheetModal visible={onlineSubOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setOnlineSubOpen(false)}>
                        <Pressable style={styles.modalCard} onPress={() => { }}>
                            <Text style={styles.modalTitle}>Search Subtitles Online</Text>
                            <View style={styles.modalHeaderBar} />
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                                <TextInput
                                    value={onlineSubQuery}
                                    onChangeText={setOnlineSubQuery}
                                    placeholder="Movie or series title..."
                                    placeholderTextColor="rgba(255,255,255,0.4)"
                                    onSubmitEditing={() => runOnlineSubtitleSearch()}
                                    style={{
                                        flex: 1,
                                        backgroundColor: 'rgba(255,255,255,0.08)',
                                        color: '#fff',
                                        borderRadius: 10,
                                        paddingHorizontal: 12,
                                        paddingVertical: 8,
                                        fontSize: 13,
                                    }}
                                />
                                <TouchableOpacity
                                    style={[styles.externalSubBtn, { flex: 0, paddingHorizontal: 14 }]}
                                    onPress={() => runOnlineSubtitleSearch()}
                                >
                                    <Ionicons name="search" size={18} color={accentColor} />
                                </TouchableOpacity>
                            </View>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 36, marginBottom: 10 }}>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                    {SUBTITLE_LANGUAGES.map((l) => {
                                        const active = onlineSubLang === l.id;
                                        return (
                                            <TouchableOpacity
                                                key={l.id}
                                                onPress={() => { setOnlineSubLang(l.id); void runOnlineSubtitleSearch(l.id); }}
                                                style={{
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 5,
                                                    borderRadius: 14,
                                                    backgroundColor: active ? accentColor : 'rgba(255,255,255,0.08)',
                                                }}
                                            >
                                                <Text style={{ color: '#fff', fontSize: 12, fontWeight: active ? '700' : '500' }}>
                                                    {l.label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </ScrollView>
                            {onlineSubError ? (
                                <Text style={{ color: '#ff8a8a', fontSize: 12, marginBottom: 8 }}>{onlineSubError}</Text>
                            ) : null}
                            <ScrollView style={{ maxHeight: 220 }} keyboardShouldPersistTaps="handled">
                                {onlineSubLoading ? (
                                    <ActivityIndicator size="small" color={accentColor} style={{ marginVertical: 20 }} />
                                ) : onlineSubResults.length === 0 ? (
                                    <Text style={styles.noTracksText}>Tap search to fetch OpenSubtitles results.</Text>
                                ) : (
                                    onlineSubResults.map((subItem) => {
                                        const isDownloading = downloadingSubId === subItem.id;
                                        return (
                                            <TouchableOpacity
                                                key={subItem.id}
                                                style={styles.trackButton}
                                                onPress={() => applyOnlineSubtitle(subItem)}
                                                disabled={Boolean(downloadingSubId)}
                                            >
                                                <Ionicons name="document-text-outline" size={18} color={accentColor} />
                                                <View style={{ flex: 1 }}>
                                                    <Text style={styles.trackButtonText} numberOfLines={1}>
                                                        {subItem.title}
                                                    </Text>
                                                    <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11 }} numberOfLines={1}>
                                                        {subItem.language.toUpperCase()} • {subItem.detail}
                                                    </Text>
                                                </View>
                                                {isDownloading && <ActivityIndicator size="small" color={accentColor} />}
                                            </TouchableOpacity>
                                        );
                                    })
                                )}
                            </ScrollView>
                            <TouchableOpacity style={styles.closeSettingsBtn} onPress={() => setOnlineSubOpen(false)}>
                                <Text style={styles.closeSettingsText}>Close</Text>
                            </TouchableOpacity>
                        </Pressable>
                </AnimatedSheetModal>
            )}

            {/* Series Episodes Drawer (Vega Parity Slide-In from Right) */}
            {episodesModalOpen && (
                <Modal visible={episodesModalOpen} transparent animationType="fade" onRequestClose={() => setEpisodesModalOpen(false)}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setEpisodesModalOpen(false)}>
                        <Animated.View
                            style={{
                                position: 'absolute',
                                top: 0,
                                right: 0,
                                bottom: 0,
                                width: 360,
                                maxWidth: '85%',
                                transform: [{
                                    translateX: episodesDrawerAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [360, 0],
                                    }),
                                }],
                            }}
                        >
                        <Pressable
                            style={{
                                flex: 1,
                                backgroundColor: 'rgba(14, 14, 18, 0.97)',
                                borderLeftWidth: 1,
                                borderLeftColor: 'rgba(255, 255, 255, 0.12)',
                                paddingTop: 16,
                                paddingBottom: 24,
                                paddingHorizontal: 16,
                                elevation: 24,
                                shadowColor: '#000',
                                shadowOpacity: 0.6,
                                shadowRadius: 20,
                            }}
                            onPress={() => { }}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255, 255, 255, 0.08)' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <Ionicons name="list" size={20} color={accentColor} />
                                    <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>Episodes</Text>
                                    <View style={{ backgroundColor: `${accentColor}25`, paddingHorizontal: 10, paddingVertical: 2.5, borderRadius: 999, borderCurve: 'continuous' }}>
                                        <Text style={{ color: accentColor, fontSize: 11, fontWeight: '600' }}>
                                            {sortedEpisodes.length}
                                        </Text>
                                    </View>
                                </View>
                                <TouchableOpacity onPress={() => setEpisodesModalOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                    <Ionicons name="close" size={22} color="#fff" />
                                </TouchableOpacity>
                            </View>

                            {/* Season Switcher Pills */}
                            {(availableSeasons.length > 1 || (isSeries && availableSeasons.length > 0)) && (
                                <View style={{ marginBottom: 12 }}>
                                    <ScrollView
                                        ref={seasonScrollRef}
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={{
                                            gap: 8,
                                            paddingHorizontal: 2,
                                            paddingVertical: 2,
                                        }}
                                    >
                                        {availableSeasons.map((s) => {
                                            const isSeasonActive = Number(s) === Number(selectedDrawerSeason);
                                            const seasonEpCount = sortedEpisodes.filter(e => Number(e.season ?? 1) === Number(s)).length;
                                            return (
                                                <TouchableOpacity
                                                    key={`drawer-season-tab-${s}`}
                                                    onPress={() => handleSelectDrawerSeason(s)}
                                                    activeOpacity={0.75}
                                                    style={{
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        paddingHorizontal: 14,
                                                        paddingVertical: 7,
                                                        borderRadius: 20,
                                                        borderCurve: 'continuous',
                                                        backgroundColor: isSeasonActive ? accentColor : 'rgba(255, 255, 255, 0.08)',
                                                        borderWidth: 1,
                                                        borderColor: isSeasonActive ? accentColor : 'rgba(255, 255, 255, 0.12)',
                                                    }}
                                                >
                                                    <Text
                                                        style={{
                                                            color: isSeasonActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.85)',
                                                            fontSize: 13,
                                                            fontWeight: isSeasonActive ? '700' : '600',
                                                        }}
                                                    >
                                                        {s === 0 ? 'Specials' : `Season ${s}`}
                                                    </Text>
                                                    <View
                                                        style={{
                                                            marginLeft: 6,
                                                            paddingHorizontal: 6,
                                                            paddingVertical: 1,
                                                            borderRadius: 10,
                                                            backgroundColor: isSeasonActive ? 'rgba(0, 0, 0, 0.25)' : 'rgba(255, 255, 255, 0.12)',
                                                        }}
                                                    >
                                                        <Text
                                                            style={{
                                                                color: isSeasonActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.6)',
                                                                fontSize: 10.5,
                                                                fontWeight: '700',
                                                            }}
                                                        >
                                                            {seasonEpCount}
                                                        </Text>
                                                    </View>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}

                            <ScrollView
                                ref={episodeScrollRef}
                                style={{ flex: 1 }}
                                keyboardShouldPersistTaps="handled"
                                showsVerticalScrollIndicator={false}
                            >
                                {drawerEpisodes.length === 0 ? (
                                    <View style={{ padding: 32, alignItems: 'center', justifyContent: 'center' }}>
                                        {episodesLoading ? (
                                            <>
                                                <ActivityIndicator size="small" color={accentColor} />
                                                <Text style={{ color: 'rgba(255, 255, 255, 0.6)', fontSize: 13, marginTop: 10 }}>
                                                    Loading episodes...
                                                </Text>
                                            </>
                                        ) : (
                                            <>
                                                <Ionicons name="albums-outline" size={28} color="rgba(255, 255, 255, 0.45)" />
                                                <Text style={{ color: 'rgba(255, 255, 255, 0.7)', fontSize: 13, marginTop: 10, textAlign: 'center' }}>
                                                    {episodesLoadError ? 'Could not load episodes list.' : 'No episodes available for this title.'}
                                                </Text>
                                                <TouchableOpacity
                                                    style={{ marginTop: 12, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: `${accentColor}30`, borderWidth: 1, borderColor: accentColor }}
                                                    onPress={loadSeriesEpisodes}
                                                    activeOpacity={0.75}
                                                >
                                                    <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600' }}>Retry</Text>
                                                </TouchableOpacity>
                                            </>
                                        )}
                                    </View>
                                ) : (
                                    drawerEpisodes.map((ep, idx) => {
                                        const epSeason = ep.season !== undefined && ep.season !== null ? Number(ep.season) : 1;
                                        const epNumber = ep.episodeNumber !== undefined && ep.episodeNumber !== null
                                            ? Number(ep.episodeNumber)
                                            : (ep.episode !== undefined && ep.episode !== null ? Number(ep.episode) : (idx + 1));
                                        const isActive = epSeason === Number(currentSeason) && epNumber === Number(currentEpisode);
                                        return (
                                            <PlayerEpisodeItem
                                                key={`ep-sidebar-${ep.id || `${epSeason}-${epNumber}-${idx}`}`}
                                                ep={ep}
                                                idx={idx}
                                                isActive={isActive}
                                                imdbId={imdbId}
                                                fallbackUri={finalBackground || poster || meta?.background || meta?.poster || route.params?.background || route.params?.poster}
                                                onSelect={handleSelectEpisode}
                                                accentColor={accentColor}
                                            />
                                        );
                                    })
                                )}
                            </ScrollView>
                        </Pressable>
                        </Animated.View>
                    </Pressable>
                </Modal>
            )}

            {/* Video Trimmer & Clip Downloader Modal */}
            <VideoTrimModal
                visible={trimModalOpen}
                onClose={() => handleTrimModalVisibleChange(false)}
                onDownloadingChange={handleTrimStateChange}
                streamUrl={safeUrl || activeStreamUrl || url}
                videoTitle={displayTitle}
                currentPosition={currentTime}
                totalDuration={duration}
                headers={activeHeaders}
                audioTrackIndex={activeAudioTrackIndex}
                audioTrackName={activeAudioTrackName}
                onClipSaved={(result) => {
                    try {
                        if (typeof addClipDownload === 'function') {
                            addClipDownload(result);
                        }
                    } catch (e) {
                        console.warn('[PlayerScreen] Failed to save clip download record:', e);
                    }
                }}
            />

            {/* Sleep Timer Modal */}
            <AnimatedSheetModal visible={sleepModalOpen} variant="dialog" backdropColor="rgba(0,0,0,0.6)" overlayStyle={{ padding: 12 }} onRequestClose={() => setSleepModalOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Sleep Timer</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            Automatically pause video playback and let the screen sleep.
                            {typeof sleepRemainingSec === 'number' ? ` Pausing in ${formatSleepPill(sleepRemainingSec)}.` : ''}
                        </Text>
                        <View style={styles.chipGrid}>
                            <ChipButton
                                icon="close-circle-outline"
                                label="Off"
                                accent={sleepTimerMinutes === null}
                                onPress={() => handleSetSleepTimer(null)}
                            />
                            {[15, 30, 45, 60, 90].map((min) => (
                                <ChipButton
                                    key={`sleep-${min}`}
                                    icon="moon-outline"
                                    label={`${min} min`}
                                    accent={sleepTimerMinutes === min}
                                    onPress={() => handleSetSleepTimer(min)}
                                />
                            ))}
                            <ChipButton
                                icon="stop-circle-outline"
                                label="End of Video"
                                accent={sleepTimerMinutes === 'end'}
                                onPress={() => handleSetSleepTimer('end')}
                            />
                            {typeof sleepTimerMinutes === 'number' && (
                                <ChipButton
                                    icon="add-circle-outline"
                                    label={`+${SLEEP_EXTEND_MINUTES} min`}
                                    onPress={handleExtendSleepTimer}
                                />
                            )}
                        </View>
                    </Pressable>
            </AnimatedSheetModal>

            {/* Camera Snapshot Flash Effect */}
            <Animated.View
                pointerEvents="none"
                style={[
                    StyleSheet.absoluteFillObject,
                    {
                        backgroundColor: '#FFFFFF',
                        opacity: snapshotFlashAnim,
                        zIndex: 99998,
                    },
                ]}
            />

            {/* Modern Floating Quick Toast */}
            {Boolean(quickToastMsg) && (
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.quickToastPill,
                        {
                            opacity: quickToastAnim,
                            transform: [
                                {
                                    translateY: quickToastAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [-18, 0],
                                    }),
                                },
                                {
                                    scale: quickToastAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [0.92, 1],
                                    }),
                                },
                            ],
                        },
                    ]}
                >
                    <Ionicons name={quickToastIcon} size={15} color={accentColor} />
                    <Text style={styles.quickToastText}>{quickToastMsg}</Text>
                </Animated.View>
            )}

            {isExiting && (
                <Animated.View
                    style={[
                        StyleSheet.absoluteFillObject,
                        { backgroundColor: '#0c0c12', opacity: exitOpacity, zIndex: 99999 }
                    ]}
                    pointerEvents="auto"
                />
            )}
        </View>
    );
}

