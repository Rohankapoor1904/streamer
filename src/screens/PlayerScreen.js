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
import * as Network from 'expo-network';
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
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import VideoTrimModal from '../components/VideoTrimModal';
import { TMDB_API_KEY } from '../config/tmdb';
import { useTheme } from '../context/ThemeContext';
import {
    standardHeight,
    getPlaybackQuality,
    getQualityIconName,
    cleanServerTitle,
    findSameServer,
} from '../utils/playbackQuality';

// --- VLC Player ----------------------------------------------------------------
let VlcPlayer = null;
try {
    const vlcMod = require('react-native-vlc-media-player');
    VlcPlayer = vlcMod.default || vlcMod.VLCPlayer || vlcMod;
} catch (_) {
    VlcPlayer = null;
}

// --- Constants -----------------------------------------------------------------
const CONTROL_HIDE_MS = 3500;
const SEEK_STEP_S = 10;
const DOUBLE_TAP_DELAY_MS = 300;
const DOUBLE_TAP_WINDOW_MS = 1000;
const INDICATOR_HIDE_MS = 1100;
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
// Progress event throttling: on TV the JS thread is slower so we throttle React state
// updates from VLC to 500ms; on Mobile we throttle to 250ms (4x/sec) instead of every raw tick,
// which prevents flooding the JS thread and starving VLC bridge event handling.
const TV_PROGRESS_THROTTLE_MS = 500;
const MOBILE_PROGRESS_THROTTLE_MS = 250;
const BUFFERING_DEBOUNCE_MS = 250;
// Minimum gap between setLastInteraction calls on TV (prevents cascade re-renders from
// rapid D-pad key repeats triggering the CONTROL_HIDE_MS effect chain repeatedly).
const TV_INTERACTION_DEBOUNCE_MS = 300;
const QUALITY_OPTIONS = ['Auto', '4K', '1080p', '720p', '480p'];
const CONTENT_FIT_MODES = ['contain', 'cover', 'fill', 'cinema'];
const CONTENT_FIT_LABELS = { contain: 'Fit', cover: 'Fill', fill: 'Stretch', cinema: '2.35:1' };
const EXTERNAL_PLAYER_PACKAGES = [
    'org.videolan.vlc',
    'com.mxtech.videoplayer.pro',
    'com.mxtech.videoplayer.ad',
];

// How long to wait before surfacing an error to the user.
// Initial load gets 10 s (gateway / torrent metadata time).
// Mid-play errors (stream was already running) get 20 s to self-recover.
const ERROR_DEBOUNCE_INITIAL_MS = 10000;
const ERROR_DEBOUNCE_MIDPLAY_MS = 20000;

// The cinematic intro (title/logo wipe over the backdrop) is the first thing
// the user sees when opening a video. Guarantee it a minimum showcase window (1400ms)
// before the overlay fades out to reveal playback, while also gating dismissal on
// first decoded frames and resume target arrival.
const MIN_OVERLAY_DISPLAY_MS = 1400;

// Default UA used when a stream does not carry its own User-Agent header.
const DEFAULT_VLC_USER_AGENT =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

// TV: skip the NDK mediacodec path - it is often blocklisted on Android TV
// devices and causes VLC to stall silently in decoder init, never firing
// onProgress. Use the JNI path + avcodec SW fallback which is universally
// available on TV SoCs. Caching is set to 3000ms for responsive streaming without
// exhausting TV RAM. Default clock-jitter (5000ms) is preserved.
const TV_VLC_OPTIONS = [
    '--codec=mediacodec_jni,avcodec,all',
    '--network-caching=3000',
    '--live-caching=3000',
    '--file-caching=2000',
    '--drop-late-frames',
    '--skip-frames',
];

// Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
// 3000ms network caching ensures responsive playback without causing buffer underruns,
// while drop-late-frames and skip-frames maintain audio/video sync on high-bitrate scene spikes.
const MOBILE_VLC_OPTIONS = [
    '--codec=mediacodec_jni,mediacodec_ndk,all',
    '--network-caching=3000',
    '--live-caching=3000',
    '--file-caching=2000',
    '--drop-late-frames',
    '--skip-frames',
];

// react-native-vlc-media-player has no `headers` passthrough, so per-stream HTTP
// headers must be injected as libVLC init options. Scraper providers commonly
// gate their CDNs on Referer/User-Agent and return 403 without them.
const buildVlcInitOptions = (headers, isNetwork = true) => {
    const h = headers && typeof headers === 'object' ? headers : {};
    const pick = (...names) => {
        for (const name of names) {
            const key = Object.keys(h).find(k => k.toLowerCase() === name);
            if (key && h[key]) return String(h[key]);
        }
        return '';
    };

    const referer = pick('referer', 'referrer');
    const userAgent = pick('user-agent', 'useragent') || DEFAULT_VLC_USER_AGENT;
    const cookie = pick('cookie');

    const options = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
    if (isNetwork) {
        if (referer) {
            options.push('--http-referrer=' + referer);
        }
        options.push('--http-user-agent=' + userAgent);
        if (cookie) {
            options.push('--http-cookies=' + cookie);
            options.push('--http-forward-cookies');
        }
    }

    // The VLC library has an off-by-one bug (it loops size-1 times) so the real
    // last option is always dropped. This sacrificial entry keeps every option
    // above effective without patching the library source.
    options.push('--verbose=-1');
    return options;
};

// --- Duration & String Helpers --------------------------------------------------
const parseDurationSeconds = (val) => {
    if (!val) return 0;
    if (typeof val === 'number') {
        if (val > 100000) return Math.round(val / 1000); // ms -> s
        if (val >= 10 && val <= 360) return Math.round(val * 60); // minutes -> s
        return Math.round(val);
    }
    const str = String(val).trim();
    // Match "1h 45m", "1 hr 45 min", "2h", "1h30m", "45m"
    const matchH = str.match(/(\d+)\s*(?:h|hr|hrs|hours?)/i);
    const matchM = str.match(/(\d+)\s*(?:m|min|mins|minutes?)/i);
    if (matchH || matchM) {
        const hours = matchH ? Number(matchH[1]) : 0;
        const mins = matchM ? Number(matchM[1]) : 0;
        const total = (hours * 3600) + (mins * 60);
        if (total > 0) return total;
    }
    // Match "HH:MM:SS" or "MM:SS"
    if (str.includes(':')) {
        const parts = str.split(':').map(Number);
        if (parts.every(p => !isNaN(p))) {
            if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
            if (parts.length === 2) return (parts[0] * 60) + parts[1];
        }
    }
    const matchMin = str.match(/^(\d+)\s*(?:min|mins|m)?$/i);
    if (matchMin) {
        const num = Number(matchMin[1]);
        if (num >= 10 && num <= 360) return num * 60;
        return num;
    }
    const num = Number(str);
    if (!isNaN(num) && num > 0) {
        if (num > 100000) return Math.round(num / 1000);
        if (num >= 10 && num <= 360) return Math.round(num * 60);
        return Math.round(num);
    }
    return 0;
};

// --- Helpers -------------------------------------------------------------------
const clamp = (val, min, max) => Math.min(max, Math.max(min, val));

const cleanTitle = (rawTitle) => {
    if (!rawTitle) return '';
    let t = rawTitle;
    
    // Strip file extensions first
    t = t.replace(/\.[a-z0-9]{2,4}$/i, '');
    
    // Find year (19xx or 20xx) or resolution or S01E01 pattern, and cut everything after it
    const cutPatterns = [
        /\b(19\d{2}|20\d{2})\b/i,
        /\b(480p|720p|1080p|2160p|4k|8k)\b/i,
        /\b(s\d{2}e\d{2}|s\d{1,2}\s*e\d{1,2})\b/i,
        /\b(h264|x264|h265|x265|hevc)\b/i,
        /\b(bluray|web-dl|webdl|webrip|hdtv|dvdrip|brrip)\b/i
    ];
    
    for (const pattern of cutPatterns) {
        const match = t.match(pattern);
        if (match && match.index > 0) {
            t = t.substring(0, match.index);
            break;
        }
    }
    
    // Replace dots, underscores, hyphens with spaces
    t = t.replace(/[\._\-]/g, ' ');
    
    // Remove extra spaces and trim
    t = t.replace(/\s+/g, ' ').trim();
    
    // Capitalize words
    t = t.replace(/\b\w/g, c => c.toUpperCase());
    
    return t || rawTitle;
};

const extractQualityFromText = (text) => {
    if (!text || typeof text !== 'string') return null;
    const match = text.match(/\b(4K|2160p?|1080p?|720p?|480p?|360p?|UHD|FHD|HD|SD)\b/i);
    if (!match) return null;
    const raw = match[1].toUpperCase();
    if (/\b(4K|2160P?|UHD)\b/i.test(raw)) return '4K';
    if (/\b(1080P?|FHD)\b/i.test(raw)) return '1080p';
    if (/\b(720P?)\b/i.test(raw)) return '720p';
    if (/\b(480P?|SD)\b/i.test(raw)) return '480p';
    if (/\b(360P?)\b/i.test(raw)) return '360p';
    return raw.toLowerCase();
};


const formatTime = (seconds) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
    const s = Math.floor(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) {
        return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    }
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
};

// Extract a 3-letter ISO-639-2 language code from a VLC track name. Tracks are
// usually labelled "English (AC3 5.1)", "Hindi - HD", "spa", etc. Returns '' if
// nothing matches.
const extractLangCode = (name) => {
    if (!name) return '';
    const lower = String(name).toLowerCase();
    // Explicit ISO codes: "eng", "hin", "spa", ...
    const isoMatch = lower.match(/\b(eng|hin|spa|fre|fra|ger|deu|ita|por|rus|jpn|kor|chi|zho|tam|tel|mal|kan|ara|tha|vie|ind|msa|tur|pol|nld|dut|swe|fin|nor|dan|hun|cze|ces|rum|ron|gre|ell|heb|ukr|bul|hrv|slk|slv|est|lav|lit)\b/);
    if (isoMatch) return isoMatch[1];
    // Full names -> codes
    const dict = {
        english: 'eng', hindi: 'hin', spanish: 'spa', french: 'fre', german: 'ger',
        italian: 'ita', portuguese: 'por', russian: 'rus', japanese: 'jpn',
        korean: 'kor', chinese: 'chi', tamil: 'tam', telugu: 'tel',
        malayalam: 'mal', kannada: 'kan', arabic: 'ara', thai: 'tha',
        vietnamese: 'vie', indonesian: 'ind', malay: 'msa', turkish: 'tur',
    };
    for (const [word, code] of Object.entries(dict)) {
        if (lower.includes(word)) return code;
    }
    return '';
};

const formatBytes = (bytes) => {
    if (bytes == null || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const setFileIdxInUrl = (rawUrl, idx) => {
    if (!rawUrl) return '';
    try {
        const separator = rawUrl.includes('?') ? '&' : '?';
        if (/fileIdx=\d+/i.test(rawUrl)) {
            return rawUrl.replace(/fileIdx=\d+/i, `fileIdx=${idx}`);
        } else {
            return `${rawUrl}${separator}fileIdx=${idx}`;
        }
    } catch (_) {
        return rawUrl;
    }
};

const LOCAL_GATEWAY_HOST_PATTERN = /^(127\.0\.0\.1|localhost|::1)$/i;
// Pattern to quickly detect if a URL points to the local torrent gateway.
const GATEWAY_URL_PATTERN = /^https?:\/\/(127\.0\.0\.1|localhost|::1)[:/]/i;
// Safe URL parser: some JS engines (Hermes older versions) may not expose
// the global `URL` constructor in release builds. Use a guarded approach
// and fall back to a lightweight regex-based extractor for essential fields.
const safeParseUrl = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    try {
        if (typeof URL === 'function' || (typeof globalThis !== 'undefined' && typeof globalThis.URL === 'function')) {
            const p = new URL(raw);
            return {
                href: p.href,
                origin: p.origin,
                hostname: p.hostname,
                protocol: p.protocol,
                port: p.port,
                searchParams: p.searchParams,
            };
        }
    } catch (_) {
        // fall through to regex fallback
    }

    // Fallback: parse origin and query string using regex (best-effort).
    try {
        const m = raw.match(/^(https?:)\/\/([^/\s?#]+)(?:[/?#]|$)/i);
        const origin = m ? (m[1] + '//' + m[2]) : '';
        const queryMatch = raw.split('?')[1] || '';
        const params = new Map();
        if (queryMatch) {
            const qs = queryMatch.split('#')[0];
            qs.split('&').forEach((pair) => {
                const [k, v] = pair.split('=');
                if (k) params.set(decodeURIComponent(k), decodeURIComponent(v || ''));
            });
        }
        return { href: raw, origin, hostname: (m && m[2]) || '', protocol: (m && m[1]) || '', port: '', searchParams: params };
    } catch (_) {
        return null;
    }
};

const getGatewaySessionFromUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    try {
        const parsed = safeParseUrl(rawUrl);
        if (!parsed) return null;
        // searchParams may be a URLSearchParams instance or our Map fallback
        let infoHash = null;
        let fileIdx = null;
        if (parsed.searchParams) {
            if (typeof parsed.searchParams.get === 'function') {
                infoHash = parsed.searchParams.get('infoHash');
                fileIdx = parsed.searchParams.get('fileIdx');
            } else if (parsed.searchParams instanceof Map) {
                infoHash = parsed.searchParams.get('infoHash');
                fileIdx = parsed.searchParams.get('fileIdx');
            }
        }
        if (!infoHash) return null;
        const isGateway = LOCAL_GATEWAY_HOST_PATTERN.test(parsed.hostname) || rawUrl.includes('/api/stream');
        if (!isGateway) return null;
        const origin = parsed.origin && parsed.origin !== 'null'
            ? parsed.origin
            : (parsed.protocol + '//' + parsed.hostname + (parsed.port ? (':' + parsed.port) : ''));
        return { infoHash, fileIdx, origin: String(origin).replace(/\/$/, '') };
    } catch (_) {
        return null;
    }
};

const pauseGatewaySession = (rawUrl) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) return;
    fetch(session.origin + '/api/pause?infoHash=' + encodeURIComponent(session.infoHash)).catch(() => { });
};

const resumeGatewaySession = async (rawUrl) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) return null;
    try {
        const fileParam = session.fileIdx !== null && session.fileIdx !== undefined
            ? `&fileIdx=${encodeURIComponent(session.fileIdx)}`
            : '';
        const res = await fetch(`${session.origin}/api/resume?infoHash=${encodeURIComponent(session.infoHash)}${fileParam}`);
        const data = await res.json();
        return data;
    } catch (_) {
        return null;
    }
};

const destroyGatewaySession = (rawUrl) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) return;
    fetch(session.origin + '/api/destroy?infoHash=' + encodeURIComponent(session.infoHash)).catch(() => { });
};

const isLocalGatewayStreamUrl = (rawUrl) => Boolean(getGatewaySessionFromUrl(rawUrl));

const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const EMBEDDED_GATEWAY_HOST = '127.0.0.1:3045';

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
            if (t) queryParts.push(`tr=${encodeURIComponent(t)}`);
        });
    }
    return `http://${target.host}:${target.port}/api/stream?${queryParts.join('&')}`;
};

const findTorrentFileForEpisode = (files, seasonNum, episodeNum) => {
    if (!Array.isArray(files) || files.length === 0) return -1;
    const sNum = Number(seasonNum);
    const eNum = Number(episodeNum);

    const validVideoFiles = files.map((file, originalIdx) => ({ file, originalIdx }))
        .filter(({ file }) => {
            const name = (file?.name || '').toLowerCase();
            if (name.includes('sample') || name.includes('.nfo') || name.includes('.txt') || name.includes('.srt')) {
                return false;
            }
            if (/\.(mkv|mp4|avi|webm|mov|m4v|ts)$/i.test(name)) return true;
            return (file?.length || 0) > 50 * 1024 * 1024;
        });

    if (validVideoFiles.length === 0) return -1;

    // 1. Precise match: S01E02, S1E2, 1x02, or S01 - E02
    const seRegex = new RegExp(`(?:s0?${sNum}[._\\s-]*e0?${eNum}|${sNum}x0?${eNum})\\b`, 'i');
    let match = validVideoFiles.find(({ file }) => seRegex.test(file.name));
    if (match) return match.originalIdx;

    // 2. Explicit episode marker: E02, EP02, Episode 02, Ep. 02
    const epRegex = new RegExp(`(?:\\bep?\\.?|episode|part)[._\\s-]*0?${eNum}\\b`, 'i');
    match = validVideoFiles.find(({ file }) => epRegex.test(file.name));
    if (match) return match.originalIdx;

    // 3. Isolated episode number, e.g. " - 02 ", "[02]", ".02."
    const isolatedRegex = new RegExp(`(?:[._\\s-\\[(])0?${eNum}(?:[._\\s-\\])])`, 'i');
    match = validVideoFiles.find(({ file }) => isolatedRegex.test(file.name));
    if (match) return match.originalIdx;

    return -1;
};

const normalizeGatewayHost = (value) => {
    if (!value || typeof value !== 'string') return '';
    return value.trim().replace(/^https?:\/\//i, '').split('/')[0];
};

const resolvePlayableUrl = async (rawUrl) => {
    if (!rawUrl) return rawUrl;
    try {
        const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        const normalizedHost = normalizeGatewayHost(storedHost || '');
        if (normalizedHost) {
            return rawUrl.replace(/^(https?:\/\/)(127\.0\.0\.1|localhost|::1)([:/])/i, `$1${normalizedHost}$3`);
        }
        const parsed = (() => { try { return new URL(rawUrl); } catch (_) { return null; } })();
        if (parsed && LOCAL_GATEWAY_HOST_PATTERN.test(parsed.hostname)) {
            try {
                const ipInfo = await Network.getIpAddressAsync();
                if (ipInfo && ipInfo !== '0.0.0.0' && ipInfo !== '127.0.0.1') {
                    parsed.hostname = ipInfo;
                    return parsed.toString();
                }
            } catch (_) {}
        }
        return rawUrl;
    } catch (_) { return rawUrl; }
};

// --- Sub-components -----------------------------------------------------------
const ChipButton = React.memo(({ icon, label, onPress, accent = false, family = 'ionicons' }) => (
    <TouchableOpacity
        style={[styles.chipButton, accent && styles.chipButtonAccent]}
        onPress={onPress}
        activeOpacity={0.82}
        hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
        accessibilityRole="button"
    >
        {family === 'material'
            ? <MaterialIcons name={icon} size={16} color={accent ? '#001019' : '#fff'} />
            : <Ionicons name={icon} size={16} color={accent ? '#001019' : '#fff'} />}
        <Text style={[styles.chipLabel, accent && styles.chipLabelAccent]}>{label}</Text>
    </TouchableOpacity>
));


// LiveClockHud is extracted as an isolated React.memo component with its own 10s timer
// so that the clock update never triggers a root re-render of PlayerScreen.
const LiveClockHud = React.memo(({ clockMode, endsAtText, onCycleClockMode }) => {
    const [clockTime, setClockTime] = useState(() => {
        const d = new Date();
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });
    useEffect(() => {
        const timer = setInterval(() => {
            const d = new Date();
            setClockTime(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        }, 10000);
        return () => clearInterval(timer);
    }, []);

    return (
        <TouchableOpacity
            style={styles.clockPill}
            onPress={onCycleClockMode}
            activeOpacity={0.75}
            accessibilityLabel="Toggle clock display"
        >
            <Ionicons name="time-outline" size={12} color="rgba(255, 255, 255, 0.7)" />
            <Text style={styles.clockPillText}>
                {clockMode === 'clock'
                    ? clockTime
                    : clockMode === 'ends' && endsAtText
                        ? endsAtText
                        : `${clockTime}${endsAtText ? ` • ${endsAtText}` : ''}`}
            </Text>
        </TouchableOpacity>
    );
});

// BottomMenuRow is extracted as a React.memo component so it never re-renders
// on every VLC progress tick (currentTime changes). On Android TV the JS thread
// is slower; without memoization the ScrollView inside re-measured and re-laid
// out every ~250ms which was one of the main causes of player unresponsiveness.
const BottomMenuRow = React.memo(({
    torrentFilesCount = 0, selectedTextTrack, availableTextTracks = [], qualityIndex = 0, speedIndex = 2,
    contentFit = 'contain', _muted = false, _isExternalLoading = false,
    _isSeries = false, _hasEpisodes = false, _onEpisodesOpen,
    _nextEpisodeObj = null, _onNextEpisode,
    onFilesOpen, onSubtitleOpen, onAudioOpen, onQualityOpen, onSpeedOpen,
    onCycleContentFit, _onExternalPlay, _onTrimOpen,
    audioLabel, activeQualityLabel, activeVideoHeight = 0,
    accentColor = '#3B82F6',
    sleepTimerMinutes = null,
    _sleepRemainingSec = null,
    _onSleepOpen,
    _isRepeat = false,
    _onToggleRepeat,
    onTakeSnapshot,
    availableAudioTracksCount = 0,
    selectedAudioTrack = -1,
    _streamsCount = 0,
    _onStreamsOpen,
    onMoreOpen,
    onPip,
    showFit: propShowFit,
    showSpeed: propShowSpeed,
    showPip: propShowPip,
    showSnapshot: propShowSnapshot,
    showFiles: propShowFiles,
}) => {
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const isPortrait = windowWidth < windowHeight;
    const availableWidth = isPortrait ? windowWidth : Math.max(windowWidth, windowHeight);

    // Responsive single-line overflow control:
    // Core controls (Audio, Subtitles, Quality, More) always stay on the main bar in one line.
    // Additional buttons are progressively displayed when screen width allows.
    // Overflow/leftover buttons are cleanly accessible in the "More" options modal.
    const showFit = typeof propShowFit === 'boolean' ? propShowFit : (availableWidth >= 460); // showFit = availableWidth >= 460
    const showSpeed = typeof propShowSpeed === 'boolean' ? propShowSpeed : (availableWidth >= 560); // showSpeed = availableWidth >= 560
    const showPip = typeof propShowPip === 'boolean' ? propShowPip : (availableWidth >= 670); // showPip = availableWidth >= 670
    const showSnapshot = typeof propShowSnapshot === 'boolean' ? propShowSnapshot : (availableWidth >= 780); // showSnapshot = availableWidth >= 780
    const showFiles = typeof propShowFiles === 'boolean' ? propShowFiles : (availableWidth >= 880 && torrentFilesCount > 1);

    const subtitleLabel = selectedTextTrack === -1
        ? 'None'
        : (() => {
            const found = availableTextTracks.find(t => t.id === selectedTextTrack);
            const name = found?.name;
            if (!name) return `Track ${selectedTextTrack}`;
            const lower = name.toLowerCase();
            if (lower.includes('hindi') || lower === 'hi' || lower === 'hin') return 'Hindi';
            if (lower.includes('english') || lower === 'en' || lower === 'eng') return 'English';
            if (lower.includes('spanish') || lower === 'es' || lower === 'esp' || lower === 'spa') return 'Spanish';
            if (lower.includes('french') || lower === 'fr' || lower === 'fra') return 'French';
            if (lower.includes('german') || lower === 'de' || lower === 'ger') return 'German';
            if (lower.includes('tamil') || lower === 'ta' || lower === 'tam') return 'Tamil';
            if (lower.includes('telugu') || lower === 'te' || lower === 'tel') return 'Telugu';
            if (lower.includes('korean') || lower === 'ko' || lower === 'kor') return 'Korean';
            if (lower.includes('japanese') || lower === 'ja' || lower === 'jpn') return 'Japanese';
            return name.length > 10 ? name.slice(0, 10) : name;
        })();

    const isQualityCustom = QUALITY_OPTIONS[qualityIndex] !== 'Auto' || activeVideoHeight > 0;
    const isSpeedCustom = SPEED_OPTIONS[speedIndex] !== 1;
    const isAspectCustom = contentFit !== 'contain';
    const isAudioActive = selectedAudioTrack !== -1 || availableAudioTracksCount > 1 || (Boolean(audioLabel) && !audioLabel.includes('Default') && !audioLabel.includes('AUD'));
    const isMoreActive = Boolean(sleepTimerMinutes);
    const displayAudioLabel = audioLabel ? audioLabel.replace(/^Audio:\s*/i, '').trim() || 'Audio' : 'Audio';

    return (
        <View style={styles.bottomMenuScroll}>
            <View style={styles.bottomMenuRow}>
                {/* 1. Audio Track */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onAudioOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Audio Track"
                >
                    <MaterialCommunityIcons
                        name="waveform"
                        size={18}
                        color={isAudioActive ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isAudioActive && { color: accentColor }]} numberOfLines={1}>
                        {displayAudioLabel}
                    </Text>
                </TouchableOpacity>

                {/* 2. Subtitles Track */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onSubtitleOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Subtitles"
                >
                    <MaterialCommunityIcons
                        name="subtitles-outline"
                        size={18}
                        color={selectedTextTrack !== -1 ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, selectedTextTrack !== -1 && { color: accentColor }]} numberOfLines={1}>
                        {subtitleLabel}
                    </Text>
                </TouchableOpacity>

                {/* 3. Playback Speed (conditionally visible on bar, always in More) */}
                {showSpeed && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onSpeedOpen}
                        activeOpacity={0.7}
                        accessibilityLabel="Playback Speed"
                    >
                        <Ionicons
                            name="speedometer-outline"
                            size={16}
                            color={isSpeedCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                        />
                        <Text style={[styles.menuButtonText, isSpeedCustom && { color: accentColor }]} numberOfLines={1}>
                            {`${SPEED_OPTIONS[speedIndex]}x`}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 4. Picture in Picture (conditionally visible on bar, always in More) */}
                {showPip && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onPip}
                        activeOpacity={0.7}
                        accessibilityLabel="Picture in Picture"
                    >
                        <MaterialCommunityIcons
                            name="picture-in-picture-bottom-right-outline"
                            size={18}
                            color="rgba(255, 255, 255, 0.85)"
                        />
                        <Text style={styles.menuButtonText} numberOfLines={1}>PIP</Text>
                    </TouchableOpacity>
                )}

                {/* 5. Quality / Resolution (always on bar) */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onQualityOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Quality"
                >
                    <MaterialCommunityIcons
                        name="high-definition"
                        size={19}
                        color={isQualityCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isQualityCustom && { color: accentColor }]} numberOfLines={1}>
                        {activeQualityLabel}
                    </Text>
                </TouchableOpacity>

                {/* 6. Aspect Ratio / Content Fit (conditionally visible on bar, always in More) */}
                {showFit && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onCycleContentFit}
                        activeOpacity={0.7}
                        accessibilityLabel="Aspect Ratio"
                    >
                        <MaterialCommunityIcons
                            name="fit-to-screen-outline"
                            size={18}
                            color={isAspectCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                        />
                        <Text style={[styles.menuButtonText, isAspectCustom && { color: accentColor }]} numberOfLines={1}>
                            {CONTENT_FIT_LABELS[contentFit]}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 7. Quick snapshot action (conditionally visible on bar, always in More) */}
                {showSnapshot && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onTakeSnapshot}
                        activeOpacity={0.7}
                        accessibilityLabel="Take Snapshot"
                    >
                        <Ionicons name="camera-outline" size={17} color="rgba(255, 255, 255, 0.85)" />
                        <Text style={styles.menuButtonText} numberOfLines={1}>Snapshot</Text>
                    </TouchableOpacity>
                )}

                {/* 8. Torrent Files (if multi-file torrent and wide screen; always in More) */}
                {showFiles && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onFilesOpen}
                        activeOpacity={0.7}
                        accessibilityLabel={`Files (${torrentFilesCount})`}
                    >
                        <Ionicons name="list-outline" size={16} color={accentColor} />
                        <Text style={[styles.menuButtonText, { color: accentColor }]} numberOfLines={1}>
                            {`Files (${torrentFilesCount})`}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 9. More Options / Quick Settings (Always present at the end of the line) */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onMoreOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="More Options"
                >
                    <Ionicons
                        name="ellipsis-horizontal-circle-outline"
                        size={16}
                        color={isMoreActive ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isMoreActive && { color: accentColor }]} numberOfLines={1}>
                        More
                    </Text>
                    {isMoreActive && (
                        <View style={[styles.activeDotIndicator, { backgroundColor: accentColor }]} />
                    )}
                </TouchableOpacity>
            </View>
        </View>
    );
});

// --- Memoized Episode List Row (Vega Parity) -----------------------------------
const PlayerEpisodeItem = React.memo(({
    ep,
    idx,
    isActive,
    fallbackUri,
    imdbId,
    onSelect,
    accentColor = '#3B82F6',
}) => {
    const [imgError, setImgError] = useState(false);
    if (!ep) return null;
    const epSeason = ep.season ?? 1;
    const epNumber = ep.episodeNumber ?? ep.episode ?? (idx + 1);

    let rawThumb = ep.thumbnail || ep.still_path || ep.image || ep.poster || null;
    if (rawThumb && typeof rawThumb === 'string') {
        rawThumb = rawThumb.trim();
        if (rawThumb.startsWith('//')) {
            rawThumb = `https:${rawThumb}`;
        } else if (/^http:\/\//i.test(rawThumb)) {
            rawThumb = rawThumb.replace(/^http:\/\//i, 'https://');
        } else if (!rawThumb.startsWith('http://') && !rawThumb.startsWith('https://')) {
            rawThumb = `https://image.tmdb.org/t/p/w300/${rawThumb.replace(/^\/+/, '')}`;
        }
    } else {
        rawThumb = null;
    }

    // High-resolution CDN Episode Still via Metahub (covers all IMDb series)
    const metahubEpisodeStill = (imdbId && /^tt\d+/.test(imdbId))
        ? `https://episodes.metahub.space/${imdbId}/${epSeason}/${epNumber}/w300.jpg`
        : null;

    const secureFallback = fallbackUri && typeof fallbackUri === 'string'
        ? (fallbackUri.startsWith('//') ? `https:${fallbackUri}` : (/^http:\/\//i.test(fallbackUri) ? fallbackUri.replace(/^http:\/\//i, 'https://') : fallbackUri))
        : null;

    const primaryUri = rawThumb || metahubEpisodeStill;
    const finalUri = (!imgError && primaryUri) ? primaryUri : secureFallback;

    return (
        <TouchableOpacity
            style={[
                styles.trackButton,
                { marginVertical: 4, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8 },
                isActive && styles.trackButtonActive
            ]}
            onPress={() => onSelect({ season: epSeason, episode: epNumber, title: ep.title || ep.name })}
            activeOpacity={0.75}
        >
            <View style={styles.episodeThumbWrapper}>
                {finalUri ? (
                    <Image
                        source={{ uri: finalUri }}
                        recyclingKey={finalUri}
                        style={styles.episodeThumb}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        onError={() => {
                            if (!imgError && secureFallback && finalUri !== secureFallback) {
                                setImgError(true);
                            }
                        }}
                    />
                ) : (
                    <View style={styles.episodeThumb}>
                        <Ionicons name="film-outline" size={16} color="rgba(255,255,255,0.4)" />
                    </View>
                )}
                <View style={styles.episodeThumbPill}>
                    <Text style={styles.episodeThumbPillText}>{`E${epNumber}`}</Text>
                </View>
            </View>
            <View style={{ flex: 1 }}>
                <Text style={[styles.trackButtonText, { marginLeft: 0, fontSize: 13 }, isActive && styles.trackButtonTextActive]} numberOfLines={1}>
                    {`S${epSeason} E${epNumber} • ${ep.title || ep.name || `Episode ${epNumber}`}`}
                </Text>
                {ep.overview || ep.description ? (
                    <Text style={[styles.fileSizeText, { fontSize: 11, marginTop: 2 }, isActive && styles.fileSizeTextActive]} numberOfLines={2}>
                        {ep.overview || ep.description}
                    </Text>
                ) : null}
            </View>
            {isActive && (
                <Ionicons name="play-circle" size={22} color={accentColor || '#3B82F6'} />
            )}
        </TouchableOpacity>
    );
});

// --- Main PlayerScreen --------------------------------------------------------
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
    const [activeStreamUrl, setActiveStreamUrl] = useState(url || '');
    const [activeHeaders, setActiveHeaders] = useState(route.params?.headers || null);

    useEffect(() => {
        if (url && GATEWAY_URL_PATTERN.test(url)) {
            void resolvePlayableUrl(url).then((resolved) => {
                if (resolved && resolved !== url) {
                    setActiveStreamUrl(resolved);
                }
            });
        }
    }, [url]);

    // Background hydration: if streamsList arrived empty or with only 1 stream,
    // proactively query provider / addons in background to populate available resolutions and servers
    useEffect(() => {
        if (streamsList.length <= 1) {
            let active = true;
            const hydrateStreams = async () => {
                try {
                    const targetMeta = meta || route.params?.meta || {};
                    const rawMediaId = targetMeta?.id || targetMeta?.imdbId || targetMeta?.imdb_id || id;
                    const mediaId = rawMediaId ? String(rawMediaId).split(':')[0] : id;
                    const isSeriesMedia = mediaType === 'series' || (season !== undefined && episode !== undefined);
                    const streamType = isSeriesMedia ? 'series' : 'movie';
                    const targetS = isSeriesMedia ? (season ?? 1) : null;
                    const targetE = isSeriesMedia ? (episode ?? 1) : null;
                    const provider = route.params?.targetProvider;
                    const postLink = route.params?.targetPostLink || null;
                    const postTitle = route.params?.targetPostTitle || null;

                    let fetched = [];
                    if (provider && Array.isArray(extensionManager.installedProviders) && extensionManager.installedProviders.some(p => (p.value || '').toLowerCase() === String(provider).toLowerCase())) {
                        try {
                            const pStreams = await extensionManager.getStreamForProvider(
                                provider,
                                postLink,
                                { ...targetMeta, id: mediaId, targetProvider: provider, targetPostLink: postLink, targetPostTitle: postTitle },
                                streamType,
                                targetS,
                                targetE
                            );
                            if (Array.isArray(pStreams) && pStreams.length > 0) {
                                fetched = pStreams;
                            }
                        } catch (_) {}
                    }
                    if (fetched.length === 0) {
                        try {
                            const storedAddonsStr = await AsyncStorage.getItem('@adm_addons_v1');
                            const storedAddons = storedAddonsStr ? JSON.parse(storedAddonsStr) : [];
                            const effective = [...(Array.isArray(addons) && addons.length > 0 ? addons : storedAddons), ...getInbuiltAddons()];
                            if (effective.length > 0) {
                                const ctrl = new AbortController();
                                const t = setTimeout(() => ctrl.abort(), 9000);
                                const aStreams = await searchAllAddons(effective, streamType, mediaId, targetS, targetE, null, ctrl.signal);
                                clearTimeout(t);
                                if (Array.isArray(aStreams) && aStreams.length > 0) {
                                    fetched = aStreams;
                                }
                            }
                        } catch (_) {}
                    }
                    if (active && Array.isArray(fetched) && fetched.length > 0) {
                        setStreamsList(prev => (prev.length <= 1 ? fetched : prev));
                    }
                } catch (_) {}
            };
            void hydrateStreams();
            return () => { active = false; };
        }
    }, [streamsList.length, id, mediaType, season, episode, meta, route.params, addons]);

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

    const [selectedStreamIndex, setSelectedStreamIndex] = useState(0);
    const [isResolvingNextEp, setIsResolvingNextEp] = useState(false);
    const isResolvingNextEpRef = useRef(false);
    const [, setIsRefreshingStream] = useState(false);
    const isRefreshingStreamRef = useRef(false);
    const streamRefreshRequestRef = useRef(0);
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

    // Fetch full series episode list if not passed in navigation params or empty
    useEffect(() => {
        const hasValidEpisodes = Array.isArray(episodesList) && episodesList.length > 0;
        if (isSeries && !hasValidEpisodes && (id || meta?.id)) {
            const rawSeriesId = id || meta?.id;
            const seriesId = String(rawSeriesId).split(':')[0];
            fetchMetaDetail('series', seriesId)
                .then(res => {
                    if (res?.videos && Array.isArray(res.videos) && res.videos.length > 0) {
                        setEpisodesList(res.videos);
                    }
                })
                .catch(() => {});
        }
    }, [isSeries, id, meta?.id, episodesList]);

    // Robust Episode Thumbnail Enricher:
    // If episodes are loaded but some lack still/thumbnail (e.g. Cinemeta missing stills),
    // silently query TMDB for the season episodes to populate still_path for each episode!
    useEffect(() => {
        if (!isSeries || !Array.isArray(episodesList) || episodesList.length === 0) return;
        const missingThumbs = episodesList.some(ep => !ep.thumbnail && !ep.still_path && !ep.image);
        if (!missingThumbs) return;

        const rawSeriesId = id || meta?.id || '';
        const tmdbNum = meta?.tmdbId || meta?.tmdb_id || (String(rawSeriesId).startsWith('tmdb:') ? String(rawSeriesId).replace('tmdb:', '') : (/^\d+$/.test(String(rawSeriesId)) ? String(rawSeriesId) : null));
        const imdbId = (meta?.imdb_id || meta?.imdbId || (String(rawSeriesId).startsWith('tt') ? String(rawSeriesId) : '')).split(':')[0];

        let isCancelled = false;
        const enrichStills = async () => {
            try {
                let resolvedTmdbId = tmdbNum;
                if (!resolvedTmdbId && imdbId) {
                    const findRes = await fetch(`https://api.tmdb.org/3/find/${imdbId}?api_key=${TMDB_API_KEY}&external_source=imdb_id`);
                    if (findRes.ok) {
                        const findData = await findRes.json();
                        resolvedTmdbId = findData?.tv_results?.[0]?.id;
                    }
                }
                if (!resolvedTmdbId || isCancelled) return;

                const seasonToFetch = currentSeason || 1;
                const sRes = await fetch(`https://api.tmdb.org/3/tv/${resolvedTmdbId}/season/${seasonToFetch}?api_key=${TMDB_API_KEY}`);
                if (!sRes.ok || isCancelled) return;
                const sData = await sRes.json();
                if (Array.isArray(sData?.episodes) && sData.episodes.length > 0 && !isCancelled) {
                    const stillMap = new Map();
                    sData.episodes.forEach(e => {
                        if (e.episode_number && e.still_path) {
                            const clean = String(e.still_path).replace(/^\/+/, '');
                            stillMap.set(e.episode_number, `https://image.tmdb.org/t/p/w300/${clean}`);
                        }
                    });
                    if (stillMap.size > 0 && !isCancelled) {
                        setEpisodesList(prev => (prev || []).map(ep => {
                            const epNum = ep.episodeNumber ?? ep.episode;
                            const epS = ep.season ?? 1;
                            if (epS === seasonToFetch && stillMap.has(epNum)) {
                                const newStill = stillMap.get(epNum);
                                return {
                                    ...ep,
                                    thumbnail: ep.thumbnail || newStill,
                                    still_path: ep.still_path || newStill,
                                };
                            }
                            return ep;
                        }));
                    }
                }
            } catch (_) {}
        };
        enrichStills();
        return () => { isCancelled = true; };
    }, [isSeries, episodesList, currentSeason, id, meta?.id, meta?.tmdbId, meta?.tmdb_id, meta?.imdb_id, meta?.imdbId]);

    const sortedEpisodes = useMemo(() => {
        const list = Array.isArray(episodesList) ? [...episodesList] : [];
        if (list.length === 0) return [];
        return list
            .filter(v => v && (v.season !== undefined ? v.season >= 0 : true))
            .sort((a, b) => {
                const sa = a.season !== undefined && a.season !== null ? Number(a.season) : 1;
                const sb = b.season !== undefined && b.season !== null ? Number(b.season) : 1;
                if (sa !== sb) return sa - sb;
                const ea = a.episodeNumber ?? a.episode ?? 1, eb = b.episodeNumber ?? b.episode ?? 1;
                return Number(ea) - Number(eb);
            });
    }, [episodesList]);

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

    const currentEpIndex = useMemo(() => {
        if (!sortedEpisodes.length) return -1;
        return sortedEpisodes.findIndex(v => {
            const s = v.season ?? 1;
            const e = v.episodeNumber ?? v.episode ?? 1;
            return s === currentSeason && e === currentEpisode;
        });
    }, [sortedEpisodes, currentSeason, currentEpisode]);

    const nextEpisodeObj = useMemo(() => {
        if (currentEpIndex !== -1 && currentEpIndex < sortedEpisodes.length - 1) {
            return sortedEpisodes[currentEpIndex + 1];
        }
        if (isSeries && currentEpisode !== undefined) {
            return { season: currentSeason, episode: currentEpisode + 1, title: `Episode ${currentEpisode + 1}` };
        }
        return null;
    }, [currentEpIndex, sortedEpisodes, isSeries, currentSeason, currentEpisode]);

    const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
    const landscapeWidth = Math.max(screenWidth, screenHeight);
    const containerWidth = landscapeWidth * 0.85;

    const safeUrl = activeStreamUrl || url || '';
    // Stable content key for episodes without an external id — the media
    // title (movie/series name) instead of a generic 'series' constant that
    // collided across every series without an id.
    const contentSlug = String(mediaTitle || title || '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const baseMediaId = id ? String(id).split(':')[0] : (contentSlug || 'series');
    const routeId = isSeries && currentSeason !== undefined && currentEpisode !== undefined
        ? `${baseMediaId}:${currentSeason}:${currentEpisode}`
        : (id ? String(id).split(':')[0] : (safeUrl + '::' + (title || '')));

    const imdbId = useMemo(() => {
        if (!id) return null;
        return String(id).split(':')[0];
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
    const [isBuffering, setIsBuffering] = useState(true);
    const bufferingTimerRef = useRef(null);
    const lastBufferRateRef = useRef(100);

    // Keep-awake and 30-minute inactivity sleep timer
    const INACTIVITY_SLEEP_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
    const lastUserInteractionTimeRef = useRef(Date.now());
    const isSleepTimerExpiredRef = useRef(false);

    useEffect(() => {
        if (isPlaying) {
            activateKeepAwakeAsync('streamer-player').catch(() => {});
        } else {
            deactivateKeepAwake('streamer-player').catch(() => {});
        }
    }, [isPlaying]);

    useEffect(() => {
        lastUserInteractionTimeRef.current = Date.now();
        isSleepTimerExpiredRef.current = false;

        const sleepCheckInterval = setInterval(() => {
            // Never pause an actively playing movie! An active movie keeps device awake.
            if (isPlaying) {
                lastUserInteractionTimeRef.current = Date.now();
                return;
            }
            const idleMs = Date.now() - lastUserInteractionTimeRef.current;
            if (!isSleepTimerExpiredRef.current && idleMs >= INACTIVITY_SLEEP_TIMEOUT_MS) {
                console.log('[PlayerScreen] 30m paused inactivity sleep timer fired, allowing device screen to turn off');
                isSleepTimerExpiredRef.current = true;
                deactivateKeepAwake('streamer-player').catch(() => {});
            }
        }, 30000);

        return () => {
            clearInterval(sleepCheckInterval);
            deactivateKeepAwake('streamer-player').catch(() => {});
        };
    }, [isPlaying]);

    const [titleLayoutWidth, setTitleLayoutWidth] = useState(0);
    const [loadProgress, setLoadProgress] = useState(0);
    const [torrentStats, setTorrentStats] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');
    const errorMsgRef = useRef('');
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [, setVlcSeek] = useState(undefined);
    const [savedPosition, setSavedPosition] = useState(0);
    const [, setSavedDuration] = useState(0);
    const savedPositionRef = useRef(startTime && Number(startTime) > 0 ? Number(startTime) : 0);
    const savedDurationRef = useRef(0);
    const vlcDurationRef = useRef(0);

    // Resolves accurate duration across VLC native reports, React state, continue watching,
    // and route metadata (vital for progressive / download-only streams whose VLC duration
    // header may be delayed or omitted by servers).
    const getEffectiveDuration = useCallback(() => {
        const currentEp = currentEpIndex >= 0 && sortedEpisodes[currentEpIndex] ? sortedEpisodes[currentEpIndex] : null;
        const rawEpDur = currentEp?.runtime || currentEp?.duration;
        const metaDur = parseDurationSeconds(
            rawEpDur ||
            route.params?.meta?.runtime ||
            route.params?.meta?.duration ||
            route.params?.duration ||
            route.params?.stream?.duration
        );

        // If VLC duration is known and is valid (>= 300s, or metaDur is unavailable), trust VLC's exact stream length
        if (vlcDurationRef.current >= 300 || (metaDur <= 0 && vlcDurationRef.current > 0)) {
            return vlcDurationRef.current;
        }
        // If metadata runtime is available (e.g. 45 min episode), prioritize it over an incomplete/partial VLC duration (< 300s)
        if (metaDur > 0) {
            return metaDur;
        }
        if (vlcDurationRef.current > 0) return vlcDurationRef.current;
        if (duration > 0) return duration;
        if (savedDurationRef.current > 0) return savedDurationRef.current;
        return 0;
    }, [duration, route.params, currentEpIndex, sortedEpisodes]);

    const getEffectiveDurationRef = useRef(getEffectiveDuration);
    useEffect(() => {
        getEffectiveDurationRef.current = getEffectiveDuration;
    }, [getEffectiveDuration]);

    // Seed duration from metadata / runtime for download-only or progressive streams
    // so seeking, remaining time, and scrubber display are available immediately.
    useEffect(() => {
        const currentEp = currentEpIndex >= 0 && sortedEpisodes[currentEpIndex] ? sortedEpisodes[currentEpIndex] : null;
        const rawEpDur = currentEp?.runtime || currentEp?.duration;
        const fallbackDur = parseDurationSeconds(
            rawEpDur ||
            route.params?.meta?.runtime ||
            route.params?.meta?.duration ||
            route.params?.duration ||
            route.params?.stream?.duration
        );
        if (fallbackDur > 0 && vlcDurationRef.current <= 0) {
            vlcDurationRef.current = fallbackDur;
            setDuration(fallbackDur);
        }
    }, [route.params, currentEpIndex, sortedEpisodes]);

    const initialSeekDoneRef = useRef(false);
    const backgroundGraceTimerRef = useRef(null);
    const wasPlayingBeforeBackgroundRef = useRef(true);
    const [activeVideoHeight, setActiveVideoHeight] = useState(0);
    const [activeVideoSize, setActiveVideoSize] = useState({ width: 0, height: 0 });
    const [muted] = useState(false);
    const [volume, setVolumeState] = useState(1);

    // UI state
    const [isControlsVisible, setIsControlsVisible] = useState(true);
    const [isLocked, setIsLocked] = useState(false);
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
    const AUTO_NEXT_SECONDS = 8;
    const [autoNextCountdown, setAutoNextCountdown] = useState(null);
    const effectiveDuration = getEffectiveDuration();
    const showNextEpOverlay = Boolean(
        nextEpisodeObj &&
        effectiveDuration >= 300 &&
        currentTime >= 240 &&
        (((effectiveDuration - currentTime) <= 75 && (currentTime / effectiveDuration >= 0.88)) || (currentTime / effectiveDuration >= 0.95)) &&
        !isLocked
    );
    const [dismissedNextEpKey, setDismissedNextEpKey] = useState(null);
    const nextEpKey = useMemo(() => {
        if (!nextEpisodeObj) return null;
        const s = nextEpisodeObj.season ?? currentSeason ?? 1;
        const e = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        return `S${s}:E${e}`;
    }, [nextEpisodeObj, currentSeason, currentEpisode]);
    const isNextEpDismissed = Boolean(nextEpKey && dismissedNextEpKey === nextEpKey);
    const handleDismissNextEp = useCallback(() => {
        if (nextEpKey) setDismissedNextEpKey(nextEpKey);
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
    const [speedIndex, setSpeedIndex] = useState(2);
    const [contentFit, setContentFit] = useState('cover');
    // Tap-to-toggle: 'elapsed' shows currentTime; 'remaining' shows duration - currentTime.
    const [timeMode, setTimeMode] = useState('elapsed');
    // External subtitle file picked from device storage (SRT/VTT/TTML).
    const [externalSubtitleUri, setExternalSubtitleUri] = useState(null);
    const [externalSubtitleName, setExternalSubtitleName] = useState('');
    // Preferred audio language code from settings - "eng", "hin", "jpn" etc.
    // Used to auto-pick an embedded audio track on load.
    const preferredAudioLangRef = useRef(null);
    // Long-press the centre play/pause button to temporarily play at 2x.
    const [isBoosting, setIsBoosting] = useState(false);
    const boostTimerRef = useRef(null);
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
    const [progressWidth, setProgressWidth] = useState(0);
    const [isExternalLoading, setIsExternalLoading] = useState(false);
    // True when the error was a gateway connection failure (not a codec/stream error).
    // Used to show a 'Go to Settings' button and a more specific error message.
    const [isGatewayError, setIsGatewayError] = useState(false);
    const [isProgressBarFocused, setIsProgressBarFocused] = useState(false);
    const [lastInteraction, setLastInteraction] = useState(0);

    // Torrent Files list (Deep Scan)
    const [torrentFiles, setTorrentFiles] = useState([]);
    const [filesModalOpen, setFilesModalOpen] = useState(false);

    // Subtitles track selection
    const [selectedTextTrack, setSelectedTextTrack] = useState(-1);
    const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
    const [availableTextTracks, setAvailableTextTracks] = useState([]);

    // Embedded Audio track selection
    const [selectedVlcAudioTrack, setSelectedVlcAudioTrack] = useState(-1);
    const [availableAudioTracks, setAvailableAudioTracks] = useState([]);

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

    // Audio tracks — declared BEFORE activeAudioTrackName which reads them.
    const [selectedAudioIndex, setSelectedAudioIndex] = useState(0);
    const audioLanguages = useMemo(
        () => languages || (languageUrls ? Object.keys(languageUrls) : ['Original']),
        [languages, languageUrls],
    );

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

    // Auto-select preferred language for multi-URL / multi-language stream definitions on load
    useEffect(() => {
        if (!settings?.audioLanguage || settings.audioLanguage === 'None') {
            setSelectedAudioIndex(0);
            return;
        }
        const preferredLang = settings.audioLanguage.toLowerCase();
        const matchIdx = audioLanguages.findIndex(lang => {
            const l = String(lang).toLowerCase();
            if (l.includes(preferredLang)) return true;
            if (preferredLang === 'english' && (l.includes('eng') || l.includes('en'))) return true;
            if (preferredLang === 'spanish' && (l.includes('spa') || l.includes('es') || l.includes('esp'))) return true;
            if (preferredLang === 'french' && (l.includes('fre') || l.includes('fra') || l.includes('fr'))) return true;
            if (preferredLang === 'german' && (l.includes('ger') || l.includes('deu') || l.includes('de'))) return true;
            if (preferredLang === 'hindi' && (l.includes('hin') || l.includes('hi'))) return true;
            if (preferredLang === 'italian' && (l.includes('ita') || l.includes('it'))) return true;
            if (preferredLang === 'portuguese' && (l.includes('por') || l.includes('pt'))) return true;
            if (preferredLang === 'russian' && (l.includes('rus') || l.includes('ru'))) return true;
            if (preferredLang === 'japanese' && (l.includes('jpn') || l.includes('ja'))) return true;
            if (preferredLang === 'korean' && (l.includes('kor') || l.includes('ko'))) return true;
            if (preferredLang === 'chinese' && (l.includes('chi') || l.includes('zho') || l.includes('zh'))) return true;
            return false;
        });

        if (matchIdx !== -1) {
            setSelectedAudioIndex(matchIdx);
        } else {
            setSelectedAudioIndex(0);
        }
    }, [audioLanguages, settings?.audioLanguage]);

    // Gesture / indicator state
    const [indicator, setIndicator] = useState(null);
    const indicatorFadeAnim = useRef(new Animated.Value(0)).current;
    const indicatorScaleAnim = useRef(new Animated.Value(0.92)).current;
    const indicatorProgressAnim = useRef(new Animated.Value(0)).current;
    const isIndicatorVisibleRef = useRef(false);
    const isDraggingRef = useRef(false);
    const lastNativeSyncTimeRef = useRef(0);
    const lastGestureReleaseTimeRef = useRef(0);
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
    const isMountedRef = useRef(true);   // FIX[1]: guard setState after unmount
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
    const prematureEndTimerRef = useRef(null);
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
    const progressTicksRef = useRef(0);
    // Track first decoded frame rendered to eliminate double-wait blank screen glitch
    const isFirstFrameRenderedRef = useRef(false);
    // Once the initial overlay has been dismissed, prevent onVlcBuffer from
    // ever restoring isBuffering=true (which re-shows the overlay when audio
    // is already playing). Set permanently on first overlay dismiss.
    const overlayDismissedRef = useRef(false);
    // Wall-clock fallback: if VLC keeps reporting ct=0 for more than 2.5s but
    // progress callbacks ARE firing (audio is playing), force-dismiss the overlay.
    const overlayFallbackTimerRef = useRef(null);
    // Intro showcase window: timestamp of when the overlay became visible and
    // the timer used to defer dismissal until MIN_OVERLAY_DISPLAY_MS elapsed.
    const overlayShownAtRef = useRef(Date.now());
    const overlayDismissTimerRef = useRef(null);
    const [showInitialLoad, setShowInitialLoad] = useState(true);
    const setInitialLoadComplete = useCallback((complete) => { setShowInitialLoad(!complete); }, []);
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


    const resetInitialLoadState = useCallback(() => {
        hasReceivedProgressRef.current = false;
        progressTicksRef.current = 0;
        isFirstFrameRenderedRef.current = false;
        overlayDismissedRef.current = false;
        isResolvingNextEpRef.current = false;
        setIsResolvingNextEp(false);
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;
        if (prematureEndTimerRef.current) {
            clearTimeout(prematureEndTimerRef.current);
            prematureEndTimerRef.current = null;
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
        setLoadProgress(0);
        setTorrentStats(null);
        lastBufferRateRef.current = 100;
        if (bufferingTimerRef.current) {
            clearTimeout(bufferingTimerRef.current);
            bufferingTimerRef.current = null;
        }
    }, [overlayOpacity, progressAnim]);

    const lastProgressTimeRef = useRef(0);
    // TV: throttle React state updates from VLC progress events to at most once per
    // TV_PROGRESS_THROTTLE_MS so the slower TV JS thread is never flooded.
    const lastProgressUpdateMsRef = useRef(0);
    // TV: debounce setLastInteraction to prevent cascade control-hide timer re-fires
    // from rapid D-pad key repeats.
    const lastInteractionUpdateMsRef = useRef(0);
    // Debounce VLC error events â€” cleared whenever VLC proves it's still alive
    const errorDebounceRef = useRef(null);
    // Counts how many times onVlcError has auto-retried the connection for the
    // current gateway stream (reset when URL changes or user manually retries).
    const autoRetryCountRef = useRef(0);
    // Holds the latest handleClose so the BackHandler effect can use a stable
    // ref (avoids removing/re-adding the listener on every currentTime tick).
    const handleCloseRef = useRef(null);
    // Prevents duplicate goBack calls when users tap back repeatedly.
    const isClosingRef = useRef(false);
    const setIsClosing = useCallback((closing) => { isClosingRef.current = Boolean(closing); }, []);

    // Loading intro animations (pulse + controls — see effects below)
    const stremioPulseAnim = useRef(new Animated.Value(0)).current;
    const controlsOpacity = useRef(new Animated.Value(1)).current;

    // Incremented on retry to force VLC remount
    const [retryKey, setRetryKey] = useState(0);
    const [isReadyToPlay, setIsReadyToPlay] = useState(true);
    // Late-bound cancel handle for the end-of-episode auto-next countdown.
    // Defined as a ref so code declared earlier (togglePlayPause, onVlcProgress,
    // timeline drag) can cancel the countdown without hook-ordering hazards.
    const autoNextCancelRef = useRef(null);

    const progressRatio = duration > 0 ? clamp(currentTime / duration, 0, 1) : 0;

    // Helper: cancel the error debounce timer safely
    const cancelErrorDebounce = useCallback(() => {
        if (errorDebounceRef.current) {
            clearTimeout(errorDebounceRef.current);
            errorDebounceRef.current = null;
        }
    }, []);

    // Clear boost timers on unmount so a held button doesn't leak through the
    // back-stack and re-fire on a different screen.
    useEffect(() => () => {
        if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
        if (unlockHideTimerRef.current) clearTimeout(unlockHideTimerRef.current);
        boostTimerRef.current = null;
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

    // Fade the "Loading next episode…" banner in when resolving starts, out when done.
    useEffect(() => {
        Animated.timing(resolvingBannerAnim, {
            toValue: isResolvingNextEp ? 1 : 0,
            duration: isResolvingNextEp ? 200 : 180,
            useNativeDriver: true,
        }).start();
    }, [isResolvingNextEp, resolvingBannerAnim]);

    const unlockPlayer = useCallback(() => {
        setIsLocked(false);
        setShowUnlockHint(false);
        if (unlockHideTimerRef.current) {
            clearTimeout(unlockHideTimerRef.current);
            unlockHideTimerRef.current = null;
        }
        setIsControlsVisible(true);
    }, []);

    // Let the user attach an external SRT/VTT/TTML file as a subtitle track.
    const pickExternalSubtitle = useCallback(async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: [
                    'text/plain',
                    'text/vtt',
                    'application/x-subrip',
                    'text/srt',
                    'application/ttml+xml',
                ],
                copyToCacheDirectory: true,
                multiple: false,
            });
            if (result.canceled || !result.assets || result.assets.length === 0) return;
            const asset = result.assets[0];
            const name = asset.name || '';
            const lower = name.toLowerCase();
            if (!/\.(srt|vtt|ttml|dfxp|xml|ass|ssa|sub)$/i.test(lower)) {
                Alert.alert('Unsupported file', 'Please pick a .srt, .vtt or .ttml subtitle file.');
                return;
            }
            setExternalSubtitleUri(asset.uri);
            setExternalSubtitleName(name);
            Alert.alert('Subtitle added', name);
        } catch (e) {
            console.warn('[PlayerScreen] pickExternalSubtitle error:', e?.message || e);
        }
    }, []);

    const clearExternalSubtitle = useCallback(() => {
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
    }, []);

    // Persist the most recent embedded track id and the language code derived
    // from its name. On the next video, that language is auto-matched against
    // the new track list so the user always lands on the same dub/sub combo.
    const rememberAudioTrack = useCallback((track) => {
        if (!track) return;
        AsyncStorage.setItem('@adm_last_audio_track_id', String(track.id));
        const langCode = extractLangCode(track.name || '');
        if (langCode) {
            AsyncStorage.setItem('@adm_last_audio_lang', langCode);
            preferredAudioLangRef.current = langCode;
        }
    }, []);

    // Hydrate the saved preference on mount. Only sets the ref - the actual
    // track switch happens inside the VLC meta handler.
    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const lang = await AsyncStorage.getItem('@adm_last_audio_lang');
                if (mounted && lang) preferredAudioLangRef.current = lang;
            } catch (_) {}
        })();
        return () => { mounted = false; };
    }, []);

    // Watchdog timer started during seeks or buffering. If playback doesn't start
    // or finish buffering within 20s, it escalates to an error card.
    const startErrorDebounce = useCallback((customMs = null) => {
        const isGatewayUrl = GATEWAY_URL_PATTERN.test(safeUrl);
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
            if (!Platform.isTV) {
                ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
            }
            if (Platform.OS === 'android') {
                NavigationBar.setVisibilityAsync('visible').catch(() => {});
                StatusBar.setHidden(false, 'slide');
            }
        };
    }, []);

    // Load watch progress on mount or routeId change
    useEffect(() => {
        let isCancelled = false;
        const loadProgress = async () => {
            try {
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

                        // Only seek IMMEDIATELY when VLC has ALREADY reported a
                        // duration (media loaded). Seeking via the seek prop
                        // before the media is open is silently dropped by the
                        // native player — and initialSeekDoneRef=true then blocks
                        // the onVlcLoad/onVlcProgress re-seek, so playback always
                        // restarted from 0 (and the 5s auto-save overwrote the
                        // real saved position). When vlcDurationRef is still 0,
                        // leave the resume to onVlcLoad/onVlcProgress which fire
                        // exactly when VLC is ready.
                        if (vlcDurationRef.current > 0) {
                            initialSeekDoneRef.current = true;
                            const effectiveDur = vlcDurationRef.current;
                            const ratio = clamp(pos / effectiveDur, 0, 1);
                            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                                try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                            }
                            setVlcSeek(ratio);
                            setCurrentTime(pos);
                            seekPositionRef.current = pos;
                            console.log(`[PlayerScreen] loadProgress: Immediate seek to saved progress ${pos}s (${Math.round(ratio * 100)}%)`);
                        }
                    } else {
                        const effectiveStartTime = route.params?.startTime !== undefined ? Number(route.params.startTime) : Number(startTime);
                        if (!Number.isFinite(effectiveStartTime) || effectiveStartTime <= 0) {
                            savedPositionRef.current = 0;
                            savedDurationRef.current = 0;
                            setSavedPosition(0);
                            setSavedDuration(0);
                            initialSeekDoneRef.current = true;
                        }
                    }
                } else {
                    const effectiveStartTime = route.params?.startTime !== undefined ? Number(route.params.startTime) : Number(startTime);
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
            }
        };
        void loadProgress();
        return () => {
            isCancelled = true;
        };
    }, [routeId, currentSeason, currentEpisode, safeUrl, title, mediaTitle, getEffectiveDuration]);

    const saveCurrentProgress = useCallback((pos, dur, silent = false) => {
        if (!routeId || !safeUrl) return Promise.resolve();
        // Lower threshold from 5s to 2s so quick saves / pauses are never lost on exit
        if (pos <= 2 || (dur > 0 && pos >= dur * 0.95)) return Promise.resolve();

        const savedQuality = (selectedQuality && selectedQuality !== 'Auto')
            ? selectedQuality
            : (QUALITY_OPTIONS[qualityIndex] && QUALITY_OPTIONS[qualityIndex] !== 'Auto')
                ? QUALITY_OPTIONS[qualityIndex]
                : (initialQuality && initialQuality !== 'Auto')
                    ? initialQuality
                    : route.params?.quality || (streamsList[selectedStreamIndex]?.quality) || undefined;

        const activeStreamItem = (Array.isArray(streamsList) && selectedStreamIndex >= 0 && selectedStreamIndex < streamsList.length)
            ? streamsList[selectedStreamIndex]
            : (route.params?.stream || route.params?.selectedStream || null);

        const savedServer = route.params?.server
            || activeStreamItem?.server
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
            seriesId: isSeries ? (id ? String(id).split(':')[0] : undefined) : undefined,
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
        selectedStreamIndex
    ]);

    // Audio mode + volume & brightness sync setup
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

            // Sync with actual phone system volume on mount
            try {
                const sysVol = await getSystemVolume();
                if (!isCancelled && typeof sysVol === 'number' && !isNaN(sysVol)) {
                    currentVolumeRef.current = sysVol;
                    setVolumeState(sysVol);
                }
            } catch (_) { }

            // Listen for hardware volume button presses (+ / -) to keep in-player volume in sync
            removeVolumeSub = addVolumeListener((sysVol) => {
                if (isCancelled) return;
                // Ignore native broadcast echo if user is actively dragging on screen or within 450ms of gesture release
                if (isDraggingRef.current || (Date.now() - lastGestureReleaseTimeRef.current < 450)) {
                    return;
                }
                currentVolumeRef.current = sysVol;
                setVolumeState(sysVol);
                showIndicator({ type: 'volume', value: sysVol });
                clearIndicatorLater();
            });

            // Sync with actual phone screen brightness on mount (skip on TV)
            if (!Platform.isTV) {
                try {
                    const sysBright = await Brightness.getBrightnessAsync();
                    if (!isCancelled && typeof sysBright === 'number' && sysBright >= 0) {
                        currentBrightnessRef.current = sysBright;
                    }
                } catch (_) {
                    currentBrightnessRef.current = 0.5;
                }
            } else {
                currentBrightnessRef.current = 0.5;
            }
        })();

        const appSub = AppState.addEventListener('change', (nextState) => {
            const isGoingToBackground = nextState === 'background' || (Platform.OS === 'ios' && nextState === 'inactive');
            if (appStateRef.current === 'active' && isGoingToBackground) {
                wasPlayingBeforeBackgroundRef.current = isPlaying;
                setIsPlaying(false);

                // Save exact position immediately when app backgrounds / screen locks
                const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTime > 0 ? currentTime : savedPositionRef.current);
                const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : duration;
                if (routeId && safeUrl && pos > 2 && (dur <= 0 || pos < dur * 0.95)) {
                    void saveCurrentProgress(pos, dur);
                }

                // Pause torrent piece downloads to guarantee ZERO background internet data & ZERO disk storage usage
                if (isLocalGatewayStreamUrl(safeUrl) && !trimModalOpenRef.current && !trimActiveRef.current) {
                    pauseGatewaySession(safeUrl);
                }

                // Start 10-minute background grace timer instead of immediate termination
                if (backgroundGraceTimerRef.current) clearTimeout(backgroundGraceTimerRef.current);
                backgroundGraceTimerRef.current = setTimeout(() => {
                    if (!trimModalOpenRef.current && !trimActiveRef.current) {
                        console.log('[PlayerScreen] Background grace period expired (10m), evicting gateway session');
                        destroyGatewaySession(safeUrl);
                    }
                }, 10 * 60 * 1000);

                // Restore phone's system brightness when app backgrounds
                if (!Platform.isTV) {
                    try { Brightness.restoreSystemBrightnessAsync().catch(() => {}); } catch (_) {}
                }

                cancelErrorDebounce();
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
                if (isLocalGatewayStreamUrl(safeUrl)) {
                    resumeGatewaySession(safeUrl).catch(() => {});
                }

                // Refresh keep-awake
                activateKeepAwakeAsync('streamer-player').catch(() => {});
                if (wasPlayingBeforeBackgroundRef.current) {
                    setIsBuffering(true);
                    setIsPlaying(true);
                }
            }
            appStateRef.current = nextState;
        });

        return () => {
            isCancelled = true;
            streamRefreshRequestRef.current += 1;
            setIsPlaying(false);
            if (removeVolumeSub) removeVolumeSub();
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
            if (!trimActiveRef.current) destroyGatewaySession(safeUrl);
            // FIX[1]: clear ALL timers on unmount — including errorDebounceRef
            // which was previously the only one not cleaned up.
            cancelErrorDebounce();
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
            // Safety-net save on unmount: catches hardware-back / swipe-dismiss
            // cases where handleClose was never called. Uses refs so there is
            // no stale-closure issue with currentTime / duration.
            const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTime > 0 ? currentTime : savedPositionRef.current);
            const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : duration;
            if (routeId && safeUrl && pos > 2 && (dur <= 0 || pos < dur * 0.95)) {
                void saveCurrentProgress(pos, dur);
            }
        };
    }, [safeUrl, routeId, currentSeason, currentEpisode, isSeries, mediaTitle, title, poster, finalBackground]);

    // Intercept screen removal (back navigation, gesture swipe dismiss) to flush continue-watching progress
    useEffect(() => {
        if (!navigation) return undefined;
        const unsubscribe = navigation.addListener('beforeRemove', () => {
            const pos = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTime > 0 ? currentTime : savedPositionRef.current);
            const dur = vlcDurationRef.current > 0 ? vlcDurationRef.current : duration;
            if (routeId && safeUrl && pos > 2 && (dur <= 0 || pos < dur * 0.95)) {
                void saveCurrentProgress(pos, dur);
            }
        });
        return unsubscribe;
    }, [navigation, routeId, safeUrl, currentTime, duration, saveCurrentProgress]);

    // Inactivity gateway cleanup (10 minutes when paused)
    useEffect(() => {
        if (!isLocalGatewayStreamUrl(url)) return undefined;
        // TRIM FIX: while a trim is running, the native trimmer is actively
        // reading from the gateway URL.
        if (trimActiveRef.current || trimModalOpenRef.current) return undefined;
        if (!isPlaying && !isBuffering) {
            // Pause piece downloading immediately when user pauses playback to save data/storage
            pauseGatewaySession(safeUrl);
            if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
            inactivityTimerRef.current = setTimeout(() => destroyGatewaySession(safeUrl), 10 * 60 * 1000);
        } else if (isPlaying) {
            if (inactivityTimerRef.current) {
                clearTimeout(inactivityTimerRef.current);
                inactivityTimerRef.current = null;
            }
            resumeGatewaySession(safeUrl).catch(() => {});
        }
        return () => {
            if (inactivityTimerRef.current) { clearTimeout(inactivityTimerRef.current); inactivityTimerRef.current = null; }
        };
    }, [isPlaying, isBuffering, url, trimModalOpen, trimActive, safeUrl]);

    // Deep Scan effect to query files within torrent gateway
    useEffect(() => {
        const session = getGatewaySessionFromUrl(safeUrl);
        if (!session) {
            setTorrentFiles([]);
            return;
        }
        let active = true;
        let pollTimer = null;

        const fetchStatus = async () => {
            try {
                const res = await fetch(`${session.origin}/api/status?infoHash=${encodeURIComponent(session.infoHash)}`);
                if (!active) return;
                const data = await res.json();
                if (data && data.status === 'ok' && data.files && data.files.length > 0) {
                    setTorrentFiles(data.files);
                    if (data.ready) {
                        return; // stop polling
                    }
                }
            } catch (err) {
                console.warn('[PlayerScreen] Deep Scan fetch failed:', err);
            }
            if (active) {
                pollTimer = setTimeout(fetchStatus, 3000);
            }
        };

        fetchStatus();

        return () => {
            active = false;
            if (pollTimer) clearTimeout(pollTimer);
        };
    }, [safeUrl]);

    const selectFile = useCallback((index) => {
        streamRefreshRequestRef.current += 1;
        const newUrl = setFileIdxInUrl(safeUrl, index);
        setFilesModalOpen(false);
        setActiveStreamUrl(newUrl);
        
        navigation.setParams({ url: newUrl });
        
        // Reset playback state
        resetInitialLoadState();
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = 0;
        seekTargetRef.current = 0;
        isSeekingRef.current = false;
        setVlcSeek(undefined);
        if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [safeUrl, navigation]);


    // Hardware back button â€” save progress before navigating away.
    // Uses handleCloseRef so this effect registers exactly once (stable []
    // deps) and never has a stale closure, regardless of how often handleClose
    // itself changes (it captures currentTime which ticks every ~250 ms).
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            handleCloseRef.current?.();
            return true;
        });
        return () => sub.remove();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-hide controls
    useEffect(() => {
        if (controlHideTimerRef.current) clearTimeout(controlHideTimerRef.current);
        // Do NOT auto-hide while buffering â€” the loading spinner lives inside
        // the controls overlay; hiding controls would hide the spinner too.
        if (!isControlsVisible || !isPlaying || settingsOpen || moreMenuOpen || audioMenuOpen || qualityMenuOpen || subtitleMenuOpen || filesModalOpen || isBuffering) return undefined;
        controlHideTimerRef.current = setTimeout(() => setIsControlsVisible(false), CONTROL_HIDE_MS);
    }, [isControlsVisible, isPlaying, settingsOpen, moreMenuOpen, audioMenuOpen, qualityMenuOpen, subtitleMenuOpen, filesModalOpen, isBuffering, lastInteraction]);

    // Reset subtitles and audio when stream changes
    useEffect(() => {
        setAvailableTextTracks([]);
        setAvailableAudioTracks([]);
        setSelectedVlcAudioTrack(-1);
    }, [safeUrl, selectedAudioIndex]);

    // Android TV remote control event handler lives further down in this file,
    // AFTER the seekBy / togglePlayPause callbacks it references — its deps
    // array is evaluated during render, so reading them here was a
    // temporal-dead-zone ReferenceError that crashed the screen on mount.

    // Automatically focus the timeline progress bar when player controls are shown on TV
    useEffect(() => {
        if (Platform.isTV && isControlsVisible && progressBarRef.current) {
            const timer = setTimeout(() => {
                progressBarRef.current?.focus();
            }, 150);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [isControlsVisible]);

    const displayTitle = mediaTitle || cleanTitle(title) || 'Streaming Video';

    // VLC Player ref for native screenshot & player inspection
    const vlcPlayerRef = useRef(null);

    // Modern Player HUD: Clock display mode ('full' = Time • Ends, 'clock' = Time only, 'ends' = Ends only)
    const [clockMode, setClockMode] = useState('full');
    const cycleClockMode = useCallback(() => {
        setClockMode((m) => (m === 'full' ? 'clock' : m === 'clock' ? 'ends' : 'full'));
    }, []);

    // Estimated completion time ("Ends 2:45 PM") based on remaining duration & current speed
    const endsAtText = useMemo(() => {
        if (!duration || duration <= 0 || currentTime >= duration) return '';
        const currentSpeed = SPEED_OPTIONS[speedIndex] || 1;
        const remainingSeconds = Math.max(0, (duration - currentTime) / currentSpeed);
        if (remainingSeconds <= 0) return '';
        const targetDate = new Date(Date.now() + remainingSeconds * 1000);
        const timeStr = targetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        return `Ends ${timeStr}`;
    }, [duration, currentTime, speedIndex]);

    // Floating Quick Toast (Aspect ratio, snapshot, sleep timer, repeat mode)
    const [quickToastMsg, setQuickToastMsg] = useState('');
    const [quickToastIcon, setQuickToastIcon] = useState('information-circle-outline');
    const quickToastAnim = useRef(new Animated.Value(0)).current;
    const quickToastTimerRef = useRef(null);

    const showQuickToast = useCallback((msg, icon = 'information-circle-outline') => {
        if (quickToastTimerRef.current) {
            clearTimeout(quickToastTimerRef.current);
            quickToastTimerRef.current = null;
        }
        setQuickToastMsg(msg);
        setQuickToastIcon(icon);
        quickToastAnim.setValue(0);
        Animated.spring(quickToastAnim, {
            toValue: 1,
            friction: 8,
            tension: 80,
            useNativeDriver: true,
        }).start();

        quickToastTimerRef.current = setTimeout(() => {
            Animated.timing(quickToastAnim, {
                toValue: 0,
                duration: 250,
                easing: Easing.in(Easing.quad),
                useNativeDriver: true,
            }).start(() => {
                setQuickToastMsg('');
            });
        }, 1800);
    }, [quickToastAnim]);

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
            const targetPath = `${dir}${fileName}`;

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
            vlcPlayerRef.current.snapshot(targetPath);
            await new Promise(resolve => setTimeout(resolve, 350));
            const info = await FileSystem.getInfoAsync(targetPath);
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
            await MediaLibrary.createAssetAsync(targetPath);
            showQuickToast('Snapshot saved to gallery', 'camera');
        } catch (err) {
            console.warn('[PlayerScreen] snapshot failed:', err);
            showQuickToast('Snapshot failed', 'warning-outline');
        }
    }, [showQuickToast, snapshotFlashAnim]);

    // A-B / Single video repeat mode
    const [isRepeat, setIsRepeat] = useState(false);
    const toggleRepeat = useCallback(() => {
        setIsRepeat((prev) => {
            const next = !prev;
            showQuickToast(next ? 'Repeat Mode: ON' : 'Repeat Mode: OFF', next ? 'repeat' : 'repeat-outline');
            return next;
        });
    }, [showQuickToast]);

    // Sleep Timer (Off, 15m, 30m, 45m, 60m, 90m, 'end')
    const [sleepTimerMinutes, setSleepTimerMinutes] = useState(null);
    const [sleepRemainingSec, setSleepRemainingSec] = useState(null);
    const [sleepModalOpen, setSleepModalOpen] = useState(false);
    const sleepTimerIntervalRef = useRef(null);

    const handleSetSleepTimer = useCallback((min) => {
        setSleepModalOpen(false);
        if (sleepTimerIntervalRef.current) {
            clearInterval(sleepTimerIntervalRef.current);
            sleepTimerIntervalRef.current = null;
        }
        if (!min) {
            setSleepTimerMinutes(null);
            setSleepRemainingSec(null);
            showQuickToast('Sleep timer turned off', 'moon-outline');
            return;
        }
        if (min === 'end') {
            setSleepTimerMinutes('end');
            setSleepRemainingSec('end');
            showQuickToast('Sleep timer: End of video', 'moon');
            return;
        }
        const totalSec = min * 60;
        setSleepTimerMinutes(min);
        setSleepRemainingSec(totalSec);
        showQuickToast(`Sleep timer: ${min} min`, 'moon');

        sleepTimerIntervalRef.current = setInterval(() => {
            setSleepRemainingSec((prev) => {
                if (typeof prev !== 'number' || prev <= 1) {
                    if (sleepTimerIntervalRef.current) {
                        clearInterval(sleepTimerIntervalRef.current);
                        sleepTimerIntervalRef.current = null;
                    }
                    setIsPlaying(false);
                    setSleepTimerMinutes(null);
                    showQuickToast('Sleep timer: Playback paused', 'bed-outline');
                    return null;
                }
                return prev - 1;
            });
        }, 1000);
    }, [showQuickToast]);

    useEffect(() => {
        return () => {
            if (sleepTimerIntervalRef.current) {
                clearInterval(sleepTimerIntervalRef.current);
                sleepTimerIntervalRef.current = null;
            }
            if (quickToastTimerRef.current) {
                clearTimeout(quickToastTimerRef.current);
                quickToastTimerRef.current = null;
            }
        };
    }, []);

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
        const isExplicitZeroStart = route.params?.startTime === 0 || startTime === 0;
        const effectiveStartTime = isExplicitZeroStart
            ? 0
            : (route.params?.startTime !== undefined ? Number(route.params.startTime) : Number(startTime));
        const targetPos = isExplicitZeroStart
            ? 0
            : (Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || savedPosition || 0));
        // Dismissal allowed as soon as first decoded frame is rendered or progress advances
        if (targetPos <= 10) return isFirstFrameRenderedRef.current || progressTicksRef.current >= 1;
        // Resume seek: allow instant dismissal if seek sent and frames rendered or live position is advancing
        if (!initialSeekDoneRef.current) return false;
        const livePos = Math.max(seekPositionRef.current || 0, lastProgressTimeRef.current || 0);
        if (livePos >= targetPos - 5 || progressTicksRef.current >= 2 || isFirstFrameRenderedRef.current) return true;
        if (progressTicksRef.current >= 4) return true;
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
                // Smoothly wipe the title/logo from 0 to ~0.9 — sized so the
                // reveal is nearly complete when the MIN_OVERLAY_DISPLAY_MS
                // window ends and dismissal fades the overlay out.
                Animated.timing(progressAnim, {
                    toValue: 0.9,
                    duration: 3200,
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
                if (data && data.status === 'ok') {
                    setTorrentStats({
                        progress: data.progress || 0,
                        downloadSpeed: data.downloadSpeed || 0,
                        numPeers: data.numPeers || 0,
                    });
                    setLoadProgress(Math.round((data.progress || 0) * 100));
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

        if (overlayDismissTimerRef.current) {
            clearTimeout(overlayDismissTimerRef.current);
            overlayDismissTimerRef.current = null;
        }
        if (overlayFallbackTimerRef.current) {
            clearTimeout(overlayFallbackTimerRef.current);
            overlayFallbackTimerRef.current = null;
        }

        // Complete the title/logo wipe smoothly, then fade the overlay out natively
        progressAnim.stopAnimation();
        setIsBuffering(false);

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
        ]).start(() => {
            setShowInitialLoad(false);
        });

        // Hard safety net: ensure overlay is unmounted even if animation callback drops
        overlayDismissTimerRef.current = setTimeout(() => {
            overlayDismissTimerRef.current = null;
            setIsBuffering(false);
            setShowInitialLoad(false);
        }, 550);
    }, [progressAnim, overlayOpacity]);

    const onVlcPlaying = useCallback(() => {
        isFirstFrameRenderedRef.current = true;
        cancelErrorDebounce();
        isStallBufferingRef.current = false;
        lastProgressRealTimeMsRef.current = Date.now();
        setIsBuffering(false);
        if (hasLandedAtResumeTarget()) {
            dismissInitialOverlay();
        }
    }, [cancelErrorDebounce, hasLandedAtResumeTarget, dismissInitialOverlay]);

    const onVlcLoad = useCallback((meta) => {
        // FIX[7]: a fast errorâ†’load sequence (e.g. VLC re-probing) must cancel
        // any pending error debounce so the error card never flashes briefly.
        cancelErrorDebounce();
        if (isResolvingNextEpRef.current) {
            isResolvingNextEpRef.current = false;
            setIsResolvingNextEp(false);
        }
        const durMs = meta?.duration || 0;
        const dur = durMs / 1000; // VLC always reports duration in milliseconds
        const currentEp = currentEpIndex >= 0 && sortedEpisodes[currentEpIndex] ? sortedEpisodes[currentEpIndex] : null;
        const rawEpDur = currentEp?.runtime || currentEp?.duration;
        const metaDur = parseDurationSeconds(
            rawEpDur ||
            route.params?.meta?.runtime ||
            route.params?.meta?.duration ||
            route.params?.duration ||
            route.params?.stream?.duration
        );
        if (dur >= 300 || (metaDur <= 0 && dur > 0)) {
            setDuration(dur);
            vlcDurationRef.current = dur;
        } else if (metaDur > 0 && vlcDurationRef.current <= 0) {
            setDuration(metaDur);
            vlcDurationRef.current = metaDur;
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
                // TV hardware decoders and slower networks need more time.
                const loadFallbackMs = Platform.isTV ? 12000 : 9000;
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, loadFallbackMs);
            }
        }
        const effectiveStartTime = route.params?.startTime !== undefined ? Number(route.params.startTime) : Number(startTime);
        const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
            ? effectiveStartTime
            : (savedPositionRef.current || savedPosition || 0);

        const effectiveDur = dur > 0 ? dur : getEffectiveDuration();
        if (!initialSeekDoneRef.current && effectiveDur > 0) {
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                initialSeekDoneRef.current = true;
                const ratio = clamp(targetPos / effectiveDur, 0, 1);
                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                    try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                }
                setVlcSeek(ratio);
                setCurrentTime(targetPos);
                seekPositionRef.current = targetPos;
                console.log(`[PlayerScreen] onVlcLoad: Seeked to saved progress ${targetPos}s`);
            } else if (targetPos <= 2) {
                initialSeekDoneRef.current = true;
            }
        }
        if (meta?.textTracks && Array.isArray(meta.textTracks)) {
            // Filter out the special -1 "disabled" pseudo-track VLC includes
            const realTracks = meta.textTracks.filter(t => t && t.id !== -1 && t.id !== undefined);
            setAvailableTextTracks(realTracks);
        }
        if (meta?.audioTracks && Array.isArray(meta.audioTracks)) {
            const realTracks = meta.audioTracks.filter(t => t && t.id !== undefined);
            setAvailableAudioTracks(realTracks);
            setSelectedVlcAudioTrack((current) => {
                // Keep current if already user-selected manually (not -1)
                if (current !== -1) return current;

                // Try to auto-select matching track based on preferred settings audioLanguage
                const preferredLang = settings?.audioLanguage || preferredAudioLangRef.current;
                if (preferredLang && preferredLang !== 'None') {
                    const targetLang = preferredLang.toLowerCase();
                    const matched = realTracks.find(t => {
                        const name = (t.name || '').toLowerCase();
                        if (name.includes(targetLang)) return true;
                        if (targetLang === 'english' && (name.includes('eng') || name.includes('en'))) return true;
                        if (targetLang === 'spanish' && (name.includes('spa') || name.includes('es') || name.includes('esp'))) return true;
                        if (targetLang === 'french' && (name.includes('fre') || name.includes('fra') || name.includes('fr'))) return true;
                        if (targetLang === 'german' && (name.includes('ger') || name.includes('deu') || name.includes('de'))) return true;
                        if (targetLang === 'hindi' && (name.includes('hin') || name.includes('hi'))) return true;
                        if (targetLang === 'italian' && (name.includes('ita') || name.includes('it'))) return true;
                        if (targetLang === 'portuguese' && (name.includes('por') || name.includes('pt'))) return true;
                        if (targetLang === 'russian' && (name.includes('rus') || name.includes('ru'))) return true;
                        if (targetLang === 'japanese' && (name.includes('jpn') || name.includes('ja'))) return true;
                        if (targetLang === 'korean' && (name.includes('kor') || name.includes('ko'))) return true;
                        if (targetLang === 'chinese' && (name.includes('chi') || name.includes('zho') || name.includes('zh'))) return true;
                        return false;
                    });
                    if (matched) return matched.id;
                }

                // Default/original audio: do not force first track (which disables native auto-play)
                return -1;
            });
        }
    }, [startTime, savedPosition, cancelErrorDebounce, dismissInitialOverlay, settings, getEffectiveDuration, currentEpIndex, sortedEpisodes]);


    const onVlcProgress = useCallback((data) => {
        // Stream is delivering data — cancel any pending error debounce.
        cancelErrorDebounce();
        progressTicksRef.current += 1;

        // If playback is clearly running mid-video again (user seeked back
        // after the episode ended), abort any pending auto-next countdown.
        const liveDurSec = (data?.duration || (vlcDurationRef.current * 1000)) / 1000;
        if (autoNextCancelRef.current && liveDurSec > 0 && (data?.currentTime || 0) / 1000 < liveDurSec - 10) {
            autoNextCancelRef.current();
        }

        const ctMs = data?.currentTime || 0;
        const durMs = data?.duration || (vlcDurationRef.current * 1000);
        // VLC native layer always emits currentTime and duration in milliseconds.
        const ct = ctMs / 1000;
        const dur = durMs / 1000;

        if (Math.abs(ct - lastProgressPositionRef.current) > 0.05) {
            lastProgressPositionRef.current = ct;
            lastProgressRealTimeMsRef.current = Date.now();
            if (isStallBufferingRef.current && !isSeekingRef.current && pendingSeekTimerRef.current === null) {
                isStallBufferingRef.current = false;
                setIsBuffering(false);
            }
        }

        // Immediate liveness mark: As soon as VLC emits progress (ct > 0 or ticks >= 2),
        // mark hasReceivedProgressRef = true immediately so error handlers know playback is active!
        if (ct > 0 || progressTicksRef.current >= 2) {
            hasReceivedProgressRef.current = true;
            isFirstFrameRenderedRef.current = true;
            if (isResolvingNextEpRef.current) {
                isResolvingNextEpRef.current = false;
                setIsResolvingNextEp(false);
            }
        }

        const effectiveDur = dur > 0 ? dur : getEffectiveDuration();
        if (!initialSeekDoneRef.current && effectiveDur > 0) {
            const effectiveStartTime = route.params?.startTime !== undefined ? Number(route.params.startTime) : Number(startTime);
            const targetPos = Number.isFinite(effectiveStartTime) && effectiveStartTime > 0
                ? effectiveStartTime
                : (savedPositionRef.current || savedPosition || 0);
            if (targetPos > 2 && (effectiveDur <= 0 || targetPos < effectiveDur - 15)) {
                initialSeekDoneRef.current = true;
                const ratio = clamp(targetPos / effectiveDur, 0, 1);
                if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                    try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
                }
                setVlcSeek(ratio);
                setCurrentTime(targetPos);
                seekPositionRef.current = targetPos;
                console.log(`[PlayerScreen] onVlcProgress: Seeked to saved progress ${targetPos}s`);
            } else if (targetPos <= 2) {
                initialSeekDoneRef.current = true;
            }
        }

        if (pendingSeekTimerRef.current !== null) {
            // Seek debounce in progress — VLC hasn't received the seek command yet.
            // Discard progress ticks so UI stays locked at optimistic target.
            if (dur > 0) { setDuration(dur); vlcDurationRef.current = dur; }
            return;
        }

        if (isSeekingRef.current) {
            // VLC is still catching up to seekTargetRef — once it arrives within
            // tolerance of the target, we accept updates again. Also clear on a safety timeout.
            const target = seekTargetRef.current;
            const start = seekStartPosRef.current || 0;
            const diff = Math.abs(ct - target);
            const isForward = target >= start;
            const hasArrived = diff <= 1.5 || (isForward ? (target > 0 && ct >= target - 0.5) : ct <= target + 0.5);

            if (hasArrived) {
                isSeekingRef.current = false;
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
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
                const progressFallbackMs = Platform.isTV ? 8000 : 5000;
                overlayFallbackTimerRef.current = setTimeout(() => {
                    dismissInitialOverlay();
                }, progressFallbackMs);
            }
            if (ct > 0 && !isSeekingRef.current && hasLandedAtResumeTarget()) {
                dismissInitialOverlay();
            }
        } else if (ct > lastProgressTimeRef.current + 0.05) {
            // Some VLC builds occasionally miss onBuffer(false). If time is
            // advancing, playback is active, so clear stale buffering UI.
            isStallBufferingRef.current = false;
            setIsBuffering(false);
            if (resumeStallWatchdogRef.current) {
                clearTimeout(resumeStallWatchdogRef.current);
                resumeStallWatchdogRef.current = null;
            }
            if (pausedSeekBufferTimeoutRef.current) {
                clearTimeout(pausedSeekBufferTimeoutRef.current);
                pausedSeekBufferTimeoutRef.current = null;
            }
        }

        // Always keep the position ref in sync (used for seeking, saving, etc.)
        // This must happen every tick regardless of the throttle below.
        lastProgressTimeRef.current = ct;
        seekPositionRef.current = ct;
        const currentEp = currentEpIndex >= 0 && sortedEpisodes[currentEpIndex] ? sortedEpisodes[currentEpIndex] : null;
        const rawEpDur = currentEp?.runtime || currentEp?.duration;
        const metaDur = parseDurationSeconds(
            rawEpDur ||
            route.params?.meta?.runtime ||
            route.params?.meta?.duration ||
            route.params?.duration ||
            route.params?.stream?.duration
        );
        if (dur >= 300 || (metaDur <= 0 && dur > 0)) {
            vlcDurationRef.current = dur;
        } else if (metaDur > 0 && vlcDurationRef.current <= 0) {
            vlcDurationRef.current = metaDur;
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
                if (dur >= 300 || (metaDur <= 0 && dur > 0)) {
                    setDuration(dur);
                } else if (metaDur > 0 && duration <= 0) {
                    setDuration(metaDur);
                }
            }
        }

        // Persist continue-watching position. Use setTimeout(0) to yield the JS
        // event loop so AsyncStorage I/O never blocks the progress callback, which
        // is critical on TV where memory pressure can make storage writes slow.
        if (routeId && ct > 5 && (dur <= 0 || ct < dur - 8) && nowMs - lastSavedRef.current > 15000) {
            lastSavedRef.current = nowMs;
            setTimeout(() => {
                saveCurrentProgress(ct, dur, true);
            }, 0);
        }
    }, [routeId, safeUrl, title, mediaTitle, poster, finalBackground, currentSeason, currentEpisode, isSeries, startTime, savedPosition, cancelErrorDebounce, dismissInitialOverlay, hasLandedAtResumeTarget, getEffectiveDuration, currentEpIndex, sortedEpisodes, duration]);

    const onVlcBuffer = useCallback((data) => {
        // VLC sends { bufferRate: float(0-100) } — NOT an isBuffering bool.
        // bufferRate < 100 means still filling the buffer; 100 means ready.
        const bufferRate = data?.bufferRate !== undefined ? Number(data.bufferRate) : 0;
        const normalizedBufferRate = Number.isFinite(bufferRate)
            ? clamp(bufferRate, 0, 100)
            : lastBufferRateRef.current;
        const buffering = normalizedBufferRate < 100;
        lastBufferRateRef.current = normalizedBufferRate;
        setLoadProgress(normalizedBufferRate);

        // Cancel error watchdog if buffering is complete, OR if we are in the initial loading phase
        // (to allow slower initial streams to warm up without triggering premature errors).
        if (!buffering || !hasReceivedProgressRef.current) {
            cancelErrorDebounce();
        }

        if (!buffering && pausedSeekBufferTimeoutRef.current) {
            clearTimeout(pausedSeekBufferTimeoutRef.current);
            pausedSeekBufferTimeoutRef.current = null;
        }

        // Once the overlay is dismissed, just relay the real buffering state
        // for mid-play rebuffer spinners (semi-transparent, not full overlay).
        if (overlayDismissedRef.current) {
            if (!resumeStallWatchdogRef.current) {
                if (buffering) {
                    if (!bufferingTimerRef.current) {
                        bufferingTimerRef.current = setTimeout(() => {
                            bufferingTimerRef.current = null;
                            if (lastBufferRateRef.current < 100) {
                                setIsBuffering(true);
                            }
                        }, BUFFERING_DEBOUNCE_MS);
                    }
                } else {
                    if (bufferingTimerRef.current) {
                        clearTimeout(bufferingTimerRef.current);
                        bufferingTimerRef.current = null;
                    }
                    setIsBuffering(false);
                }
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
    }, [cancelErrorDebounce, dismissInitialOverlay, hasLandedAtResumeTarget]);

    const handleNavigateToStreamList = useCallback(async () => {
        cancelErrorDebounce();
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
            } catch (_) {}

            setTimeout(() => {
                navigation.navigate('MainTabs', {
                    screen: 'Discover',
                    params: {
                        screen: 'StreamList',
                        params: {
                            meta: meta || route.params?.meta,
                            streamType: isSeries ? 'series' : 'movie',
                            id: meta?.id || id,
                            season: isSeries ? currentSeason : undefined,
                            episode: isSeries ? currentEpisode : undefined,
                            resumePosition: Math.max(0, seekPositionRef.current || currentTime || startTime || 0),
                            targetProvider: route.params?.targetProvider || null,
                            targetProviderName: route.params?.targetProviderName || null,
                            targetAddonId: route.params?.targetAddonId || null,
                            targetAddonName: route.params?.targetAddonName || null,
                            targetPostLink: route.params?.targetPostLink || null,
                            targetPostTitle: route.params?.targetPostTitle || null,
                        }
                    }
                });
            }, 100);
        });
    }, [cancelErrorDebounce, safeUrl, exitOpacity, navigation, meta, route.params, isSeries, currentSeason, currentEpisode, id, currentTime, startTime]);

    const refreshCurrentStream = useCallback(async (force = false) => {
        if (isRefreshingStreamRef.current) return false;
        const requestId = streamRefreshRequestRef.current + 1;
        streamRefreshRequestRef.current = requestId;
        // GUARD: If playback has already started and is active, DO NOT refresh and interrupt the user!
        const hasPlaybackStarted = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;
        if (!force && hasPlaybackStarted && isPlaying) {
            console.log('[PlayerScreen] refreshCurrentStream: Playback is already active, ignoring refresh request');
            return false;
        }
        const provider = route.params?.targetProvider;
        const postLink = route.params?.targetPostLink || null;
        const postTitle = route.params?.targetPostTitle || null;
        const addonId = route.params?.targetAddonId;
        const addonName = route.params?.targetAddonName;
        const targetMeta = meta || route.params?.meta || {};
        const rawMediaId = targetMeta?.id || targetMeta?.imdbId || targetMeta?.imdb_id || id;
        const mediaId = rawMediaId ? String(rawMediaId).split(':')[0] : id;
        const streamType = isSeries ? 'series' : 'movie';
        const targetS = isSeries ? currentSeason : null;
        const targetE = isSeries ? currentEpisode : null;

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

        try {
            isRefreshingStreamRef.current = true;
            setIsRefreshingStream(true);
            setIsBuffering(true);
            setErrorMsg('');
            setIsGatewayError(false);
            console.log('[PlayerScreen] Auto-refreshing stream from provider/addon:', { provider, addonId, streamType, targetS, targetE });

            let freshStreams = [];

            // 1. Try Provider (only if it is a registered scraper provider)
            const isExtensionProvider = provider && Array.isArray(extensionManager.installedProviders) && extensionManager.installedProviders.some(p => (p.value || '').toLowerCase() === String(provider).toLowerCase());
            if (isExtensionProvider) {
                try {
                    const fetched = await extensionManager.getStreamForProvider(
                        provider,
                        postLink,
                        { ...targetMeta, id: mediaId, targetProvider: provider, targetPostLink: postLink, targetPostTitle: postTitle },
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
                const topStream = freshStreams[0];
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
                        destroyGatewaySession(safeUrl);
                    }
                    setStreamsList(freshStreams);
                    setActiveStreamUrl(newPlayableUrl);
                    setActiveHeaders(topStream.headers || null);
                    setSelectedStreamIndex(0);
                    navigation.setParams({
                        url: newPlayableUrl,
                        headers: topStream.headers || null,
                    });
                    resetInitialLoadState();
                    setRetryKey((k) => k + 1);
                    return true;
                }
            }
        } catch (e) {
            console.warn('[PlayerScreen] Failed to refresh stream:', e);
        } finally {
            if (requestId === streamRefreshRequestRef.current) {
                isRefreshingStreamRef.current = false;
                setIsRefreshingStream(false);
            }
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
        navigation
    ]);

    // Proactively refresh stream from provider/addon if safeUrl is missing on mount
    useEffect(() => {
        if (!safeUrl && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            console.log('[PlayerScreen] Mount: Initial stream URL missing, auto-fetching stream from provider/addons');
            void refreshCurrentStream(true);
        }
    }, [safeUrl, refreshCurrentStream, route.params, addons]);

    const onVlcError = useCallback(() => {
        // Stream has already delivered playback data — this is a mid-play warning/error, NOT an initial link failure!
        const hasStartedPlayback = hasReceivedProgressRef.current || lastProgressTimeRef.current > 2 || progressTicksRef.current >= 4;

        if (hasStartedPlayback) {
            console.log('[PlayerScreen] onVlcError: Mid-play error detected, scheduling watchdog debounce');
            setIsBuffering(true);
            startErrorDebounce();
            return;
        }

        // Detect if this is a local gateway URL (127.0.0.1:3045).
        const isGatewayUrl = GATEWAY_URL_PATTERN.test(safeUrl);

        // For gateway streams that haven't delivered any data yet, silently
        // retry the VLC connection up to 5 times before showing an error card.
        // This mirrors Stremio's approach: the torrent may still be warming up
        // (DHT peer discovery, metadata download) â€” a single connection error
        // immediately after navigation is almost always transient, not fatal.
        const MAX_AUTO_RETRIES = isGatewayUrl ? 5 : 2;
        if (isGatewayUrl && !hasStartedPlayback && autoRetryCountRef.current < MAX_AUTO_RETRIES) {
            cancelErrorDebounce();
            
            // Proactively verify/restart gateway if it went down
            try {
                const { verifyAndRestartPolling } = require('../utils/GatewayReady');
                verifyAndRestartPolling().catch(() => {});
            } catch (_) {}

            errorDebounceRef.current = setTimeout(() => {
                errorDebounceRef.current = null;
                if (!isMountedRef.current) return;
                autoRetryCountRef.current += 1;
                console.log(`[PlayerScreen] Auto-retrying VLC stream connection (attempt ${autoRetryCountRef.current}/${MAX_AUTO_RETRIES})`);
                // Full VLC remount â€” identical to what retryPlayback() does.
                resetInitialLoadState();
                lastProgressTimeRef.current = 0;
                seekPositionRef.current = 0;
                seekTargetRef.current = 0;
                isSeekingRef.current = false;
                setVlcSeek(undefined);
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                setIsGatewayError(false);
                setErrorMsg('');
                setIsBuffering(true);
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
            }, 5000); // 5 s gives the torrent time to warm up between retries
            return;
        }

        const isLocalTarget = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
        // If the stream never started playing (e.g. expired direct link from Continue Watching),
        // automatically attempt to refresh the stream link from provider/addons!
        if (!isLocalTarget && !hasStartedPlayback && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            cancelErrorDebounce();
            console.log('[PlayerScreen] Initial stream failed/expired, attempting automatic stream refresh');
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
    }, [safeUrl, cancelErrorDebounce, startErrorDebounce, refreshCurrentStream, route.params, addons]);

    // FIX[4]: retryPlayback now fully resets all seek/position refs so that
    // seekBy() always compounds from 0 after a retry, not from the old position.
    const retryPlayback = useCallback(() => {
        cancelErrorDebounce();
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        if (prematureEndTimerRef.current) {
            clearTimeout(prematureEndTimerRef.current);
            prematureEndTimerRef.current = null;
        }
        autoRetryCountRef.current = 0; // manual retry resets auto-retry budget

        // Proactively verify/restart gateway if it's down
        try {
            const { verifyAndRestartPolling } = require('../utils/GatewayReady');
            verifyAndRestartPolling().catch(() => {});
        } catch (_) {}

        // If provider/addon is available, attempt to refresh stream link fresh on retry
        const isLocalTargetRetry = Boolean(safeUrl && (safeUrl.startsWith('file://') || safeUrl.startsWith('/') || safeUrl.startsWith('content://')));
        if (!isLocalTargetRetry && (route.params?.targetProvider || route.params?.targetAddonId || (addons && addons.length > 0) || getInbuiltAddons().length > 0)) {
            refreshCurrentStream().then((refreshed) => {
                if (refreshed) return;
                resetInitialLoadState();
                initialSeekDoneRef.current = false;
                lastProgressTimeRef.current = 0;
                seekPositionRef.current = 0;
                seekTargetRef.current = 0;
                isSeekingRef.current = false;
                setVlcSeek(undefined);
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                setIsGatewayError(false);
                setErrorMsg('');
                setIsBuffering(true);
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
            }).catch(() => {
                resetInitialLoadState();
                initialSeekDoneRef.current = false;
                lastProgressTimeRef.current = 0;
                seekPositionRef.current = 0;
                seekTargetRef.current = 0;
                isSeekingRef.current = false;
                setVlcSeek(undefined);
                if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                setIsGatewayError(false);
                setErrorMsg('');
                setIsBuffering(true);
                setIsPlaying(true);
                setRetryKey((k) => k + 1);
            });
            return;
        }

        resetInitialLoadState();
        initialSeekDoneRef.current = false;
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = 0;
        seekTargetRef.current = 0;
        isSeekingRef.current = false;
        setVlcSeek(undefined); // reset any stale seek ratio from previous session
        if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
        setIsGatewayError(false);
        setErrorMsg('');
        setIsBuffering(true);
        setIsPlaying(true);
        setRetryKey((k) => k + 1);
    }, [cancelErrorDebounce, route.params, addons, refreshCurrentStream]);

    useEffect(() => {
        // Reset initial-frame loading gate when source/track changes.
        resetInitialLoadState();
        initialSeekDoneRef.current = route.params?.startTime === 0;
        lastProgressTimeRef.current = 0;
        seekPositionRef.current = 0;
        seekTargetRef.current = 0;
        isSeekingRef.current = false;
        autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
        setErrorMsg('');
        setIsBuffering(true);
        cancelErrorDebounce();
    }, [safeUrl, selectedAudioIndex, cancelErrorDebounce]);

    // --- Playback controls -----------------------------------------------------

    const handleResumeStall = useCallback((forceFullRemount = false) => {
        console.log(`[PlayerScreen] Resume stall detected (forceRemount=${forceFullRemount}), recovering playback...`);
        setIsBuffering(true);

        if (isLocalGatewayStreamUrl(safeUrl)) {
            resumeGatewaySession(safeUrl).catch(() => {});
        }

        const dur = vlcDurationRef.current;
        const pos = seekPositionRef.current;

        if (!forceFullRemount && dur > 0 && pos >= 0) {
            // Step 1: Soft seek nudge forces libVLC to open a fresh HTTP Range request socket without remounting surface
            seekSeqRef.current += 1;
            const ratio = clamp(pos / dur + (seekSeqRef.current * 1e-8), 0, 1);
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try { vlcPlayerRef.current.seek(ratio); } catch (_) {}
            }
            setVlcSeek(ratio);

            // Give the soft seek nudge 3 seconds; if still stalled, perform Step 2: clean remount
            if (resumeStallWatchdogRef.current) clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = setTimeout(() => {
                resumeStallWatchdogRef.current = null;
                if (Date.now() - resumeWatchdogStartTimeRef.current > 2500) {
                    handleResumeStall(true);
                }
            }, 3000);
        } else {
            // Step 2: Clean remount of VLC instance at exact current position
            if (resumeStallWatchdogRef.current) {
                clearTimeout(resumeStallWatchdogRef.current);
                resumeStallWatchdogRef.current = null;
            }
            savedPositionRef.current = pos;
            initialSeekDoneRef.current = false;
            setIsGatewayError(false);
            setErrorMsg('');
            setIsBuffering(true);
            setIsPlaying(true);
            setRetryKey((k) => k + 1);
        }
    }, [safeUrl]);

    const startResumeStallWatchdog = useCallback(() => {
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
        }
        resumeWatchdogStartTimeRef.current = Date.now();
        const recordedProgressTime = lastProgressTimeRef.current;

        resumeStallWatchdogRef.current = setTimeout(() => {
            resumeStallWatchdogRef.current = null;
            // If currentTime has not advanced since resuming, stream is stuck
            if (lastProgressTimeRef.current <= recordedProgressTime + 0.05) {
                handleResumeStall(false);
            }
        }, 2800);
    }, [handleResumeStall]);

    // Active playback stall watchdog: monitors playback liveness during active playback.
    // If VLC halts without firing onBuffering or onError, this immediately displays
    // the buffering spinner and triggers automatic playback recovery.
    useEffect(() => {
        if (!isPlaying || isExiting) return;

        lastProgressRealTimeMsRef.current = Date.now();

        const stallInterval = setInterval(() => {
            if (
                !isMountedRef.current ||
                !overlayDismissedRef.current ||
                isSeekingRef.current ||
                pendingSeekTimerRef.current !== null ||
                isDraggingTimelineRef.current ||
                isResolvingNextEpRef.current ||
                trimActiveRef.current ||
                !isPlaying
            ) {
                lastProgressRealTimeMsRef.current = Date.now();
                return;
            }

            const stalledDurationMs = Date.now() - lastProgressRealTimeMsRef.current;

            // Stall threshold: if currentTime has not advanced in >= 2500ms
            if (stalledDurationMs >= 2500) {
                // 1. Immediately show loading spinner so user knows stream is buffering
                if (!isStallBufferingRef.current) {
                    isStallBufferingRef.current = true;
                    setIsBuffering(true);
                }

                // 2. After 4.5s of stall: trigger playback recovery (soft seek nudge -> remount)
                if (stalledDurationMs >= 4500 && !resumeStallWatchdogRef.current) {
                    resumeWatchdogStartTimeRef.current = Date.now();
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
        setIsPlaying((s) => {
            const next = !s;
            if (!next) {
                if (resumeStallWatchdogRef.current) {
                    clearTimeout(resumeStallWatchdogRef.current);
                    resumeStallWatchdogRef.current = null;
                }
                const pos = seekPositionRef.current;
                const dur = vlcDurationRef.current;
                if (routeId && pos > 5) {
                    if (dur > 0 && pos >= dur * 0.90) {
                        void ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                        void ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                    } else {
                        saveCurrentProgress(pos, dur);
                    }
                }
            } else {
                setIsBuffering(true);
                startResumeStallWatchdog();
            }
            return next;
        });
        setIsControlsVisible(true);
    }, [routeId, safeUrl, title, poster, finalBackground, mediaTitle, currentSeason, currentEpisode, isSeries, startResumeStallWatchdog, playBtnScale]);

    const startBoost = useCallback(() => {
        if (boostTimerRef.current) return;
        boostTimerRef.current = setTimeout(() => {
            boostRestoreIndexRef.current = speedIndex;
            // 2.0x lives at a fixed index of SPEED_OPTIONS — never mutate the
            // module-level array (a previous push() grew it on every boost).
            const TWO_X_INDEX = SPEED_OPTIONS.indexOf(2);
            setSpeedIndex(TWO_X_INDEX);
            setIsBoosting(true);
            Animated.timing(boostToastAnim, { toValue: 1, duration: 160, useNativeDriver: true }).start();
        }, 450);
    }, [speedIndex, boostToastAnim]);

    const endBoost = useCallback(() => {
        if (boostTimerRef.current) {
            clearTimeout(boostTimerRef.current);
            boostTimerRef.current = null;
        }
        if (!isBoosting) return;
        setSpeedIndex(boostRestoreIndexRef.current);
        setIsBoosting(false);
        Animated.timing(boostToastAnim, { toValue: 0, duration: 200, useNativeDriver: true }).start();
    }, [isBoosting, boostToastAnim]);

    const seekBy = useCallback((deltaSec, showControls = false, debounceMs = 280) => {
        const base = pendingSeekTargetRef.current !== null
            ? pendingSeekTargetRef.current
            : (seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current > 0 ? lastProgressTimeRef.current : 0));
        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        // Critical guard for download-only / progressive streams:
        // react-native-vlc-media-player requires a relative position ratio (0.0 - 1.0).
        // If duration is unknown, calculating ratio yields 0, which would call vlc.seek(0)
        // and reset playback to the beginning! If dur is unknown, do NOT dispatch seek(0).
        if (dur <= 0) {
            console.warn('[PlayerScreen] seekBy ignored: stream duration is unknown, preventing reset to 0');
            return;
        }

        const target = clamp(base + deltaSec, 0, Math.max(0, dur - 0.25));
        pendingSeekTargetRef.current = target;
        seekPositionRef.current = target;
        seekTargetRef.current = target;
        seekStartPosRef.current = base;
        isSeekingRef.current = true;

        setCurrentTime(target);
        if (showControls) {
            setIsControlsVisible(true);
        }

        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }

        const executeSeekAction = (targetSec) => {
            const currentDur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
            if (currentDur <= 0) return;
            const finalPos = clamp(targetSec, 0, Math.max(0, currentDur - 0.25));
            seekPositionRef.current = finalPos;
            isSeekingRef.current = true;
            seekTargetRef.current = finalPos;

            if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
            seekTimeoutRef.current = setTimeout(() => {
                isSeekingRef.current = false;
            }, 2500);

            seekSeqRef.current += 1;
            const ratio = clamp(finalPos / currentDur + (seekSeqRef.current % 10) * 1e-7, 0, 1);
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try {
                    vlcPlayerRef.current.seek(ratio);
                } catch (_) {}
            }
            setVlcSeek(ratio);
        };

        if (debounceMs > 0) {
            pendingSeekTimerRef.current = setTimeout(() => {
                pendingSeekTimerRef.current = null;
                const finalTarget = pendingSeekTargetRef.current !== null ? pendingSeekTargetRef.current : target;
                pendingSeekTargetRef.current = null;
                executeSeekAction(finalTarget);
            }, debounceMs);
        } else {
            pendingSeekTargetRef.current = null;
            executeSeekAction(target);
        }
    }, []);

    // Enhanced 10s seek button press triggers with tactile spring physics, dynamic burst accumulator, and haptics
    const triggerRewindBtnPress = useCallback(() => {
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

        seekBy(-SEEK_STEP_S);
        setLastInteraction(Date.now());
    }, [rewindBtnScale, rewindBtnRotate, seekBurstAnim, seekBy, setLastInteraction]);

    const triggerForwardBtnPress = useCallback(() => {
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

        seekBy(SEEK_STEP_S);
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
                            Animated.timing(doubleTapRightAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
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
    }, [isControlsVisible, isProgressBarFocused, seekBy, togglePlayPause, doubleTapLeftAnim, doubleTapRightAnim]);

    const seekTo = useCallback((seconds) => {
        if (pendingSeekTimerRef.current) {
            clearTimeout(pendingSeekTimerRef.current);
            pendingSeekTimerRef.current = null;
        }
        pendingSeekTargetRef.current = null;

        const dur = typeof getEffectiveDurationRef?.current === 'function' ? getEffectiveDurationRef.current() : (vlcDurationRef.current || duration || 0);
        if (dur <= 0) return;
        const target = clamp(seconds, 0, Math.max(0, dur - 0.25));
        const startPos = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || 0);
        seekStartPosRef.current = startPos;
        seekPositionRef.current = target;
        isSeekingRef.current = true;
        seekTargetRef.current = target;

        if (seekTimeoutRef.current) clearTimeout(seekTimeoutRef.current);
        seekTimeoutRef.current = setTimeout(() => {
            isSeekingRef.current = false;
        }, 2500);

        seekSeqRef.current += 1;
        const ratio = clamp(target / dur + (seekSeqRef.current % 10) * 1e-7, 0, 1);
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try {
                vlcPlayerRef.current.seek(ratio);
            } catch (_) {}
        }
        setVlcSeek(ratio);
        setCurrentTime(target);
    }, []);

    const cycleContentFit = useCallback(() => {
        const next = (CONTENT_FIT_MODES.indexOf(contentFit) + 1) % CONTENT_FIT_MODES.length;
        const nextMode = CONTENT_FIT_MODES[next];
        setContentFit(nextMode);
        const label = CONTENT_FIT_LABELS[nextMode] || nextMode;
        showQuickToast(`Aspect: ${label}`, 'expand');
    }, [contentFit, showQuickToast]);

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

            const delta = side === 'left' ? -SEEK_STEP_S : SEEK_STEP_S;
            seekBy(delta, false);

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

        const exitPosition = seekPositionRef.current > 0 ? seekPositionRef.current : currentTime;
        const exitDuration = vlcDurationRef.current > 0 ? vlcDurationRef.current : duration;

        setIsPlaying(false);
        cancelErrorDebounce();
        if (resumeStallWatchdogRef.current) {
            clearTimeout(resumeStallWatchdogRef.current);
            resumeStallWatchdogRef.current = null;
        }
        destroyGatewaySession(safeUrl);

        // Animate exit to black, lock back to portrait, and go back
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
            } catch (_) {}
            
            setTimeout(() => {
                if (navigation.canGoBack()) {
                    navigation.goBack();
                } else {
                    navigation.navigate('MainTabs', { screen: 'Discover' });
                }
            }, 100);
        });

        // Persist continue-watching state in background so back transition never waits on storage I/O.
        void (async () => {
            try {
                if (exitDuration > 0 && exitPosition >= exitDuration * 0.90) {
                    await ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                    await ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                } else if (exitPosition > 2) {
                    saveCurrentProgress(exitPosition, exitDuration);
                }
            } catch (_) { }
        })();
    }, [safeUrl, routeId, title, poster, currentTime, duration, cancelErrorDebounce, navigation, exitOpacity, finalBackground, mediaTitle, currentSeason, currentEpisode, isSeries]);
    // Keep ref current so BackHandler always calls the latest version.
    handleCloseRef.current = handleClose;


    // External player
    const handleExternalPlay = useCallback(async () => {
        if (!safeUrl) return;
        if (trimActiveRef.current) return; // TRIM FIX: don't kill session mid-trim
        setIsExternalLoading(true);
        setIsPlaying(false);
        cancelErrorDebounce();
        destroyGatewaySession(safeUrl);
        try {
            let playUrl = safeUrl;
            try {
                const parsed = new URL(playUrl);
                if (LOCAL_GATEWAY_HOST_PATTERN.test(parsed.hostname)) {
                    const ip = await Network.getIpAddressAsync();
                    if (ip && ip !== '0.0.0.0' && ip !== '127.0.0.1') {
                        parsed.hostname = ip;
                        playUrl = parsed.toString();
                    }
                }
            } catch (_) { }

            if (Platform.OS === 'android') {
                let launched = false;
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
                    return;
                }
            } else {
                const vlcUrl = playUrl.replace(/^https?:/, 'vlc:');
                try {
                    const canOpen = await Linking.canOpenURL(vlcUrl);
                    await Linking.openURL(canOpen ? vlcUrl : playUrl);
                } catch (_) {
                    await Linking.openURL(playUrl);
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
        } finally {
            setIsExternalLoading(false);
        }
    }, [safeUrl, cancelErrorDebounce, navigation]);

    // Audio track selection
    const selectAudioLang = useCallback((idx) => {
        setSelectedAudioIndex(idx);
    }, []);

    // Used by the PanResponder below (right-edge swipe) and as a prop later.
    // Must be declared before panResponder's useMemo dependency array runs.
    const onEpisodesOpenCb = useCallback(() => { setIsControlsVisible(false); setEpisodesModalOpen(true); }, []);

    // Gesture PanResponder (Vertical Brightness/Volume + Horizontal Precision Scrubbing + Right-Edge Episode Swipe)
    const panResponder = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (evt, g) => {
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
            }
        },
        onPanResponderMove: (evt, g) => {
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
                const dur = getEffectiveDuration();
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
            if (isDraggingRef.current) {
                lastGestureReleaseTimeRef.current = Date.now();
                if (activeControlRef.current === 'seek' && Math.abs(scrubDeltaRef.current) > 1) {
                    seekBy(scrubDeltaRef.current);
                } else if (activeControlRef.current === 'brightness') {
                    Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {});
                } else if (activeControlRef.current === 'volume') {
                    setVolumeState(currentVolumeRef.current);
                    setSystemVolume(currentVolumeRef.current, false).catch(() => {});
                }
                clearIndicatorLater(650);
            }
            isDraggingRef.current = false;
            activeControlRef.current = null;
        },
        onPanResponderTerminate: () => {
            lastBoundaryHitRef.current = null;
            if (isDraggingRef.current) {
                lastGestureReleaseTimeRef.current = Date.now();
                if (activeControlRef.current === 'brightness') {
                    Brightness.setBrightnessAsync(currentBrightnessRef.current).catch(() => {});
                } else if (activeControlRef.current === 'volume') {
                    setVolumeState(currentVolumeRef.current);
                    setSystemVolume(currentVolumeRef.current, false).catch(() => {});
                }
                clearIndicatorLater(650);
            }
            isDraggingRef.current = false;
            activeControlRef.current = null;
        },
    }), [clearIndicatorLater, showIndicator, onEpisodesOpenCb, seekBy, getEffectiveDuration]);

    // --- Timeline touch handlers (raw responder, no PanResponder) ---------------
    // Using the raw responder system (not PanResponder) avoids the nested-
    // PanResponder conflict on Android where the parent brightness/volume
    // PanResponder can steal the gesture from a child PanResponder even when
    // onPanResponderTerminationRequest returns false.
    //
    // All position maths use pageX delta (absolute screen X) rather than
    // locationX or gestureState.dx â€” both of which report 0 or stale values
    // on certain Android builds when a parent also has a PanResponder.

    const onTimelineResponderGrant = useCallback((evt) => {
        setIsControlsVisible(true);
        const pageX = evt.nativeEvent.pageX;
        const locX = evt.nativeEvent.locationX;
        // locationX is reliable in grant (touch-down moment, no movement yet).
        const startX = clamp(locX, 0, progressWidthRef.current);
        touchStartPageXRef.current = pageX;
        touchStartBarXRef.current = startX;
        touchStartSeekPosRef.current = seekPositionRef.current > 0 ? seekPositionRef.current : (lastProgressTimeRef.current || currentTime || 0);
        dragStartBarXRef.current = startX; // legacy compat

        // Pause playback during drag to prevent stuttering/network strain and desync
        wasPlayingBeforeDragRef.current = isPlaying;
        if (isPlaying) {
            setIsPlaying(false);
        }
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
    }, [isPlaying, getEffectiveDuration]);

    const lastTimelineMoveMsRef = useRef(0);
    const onTimelineResponderMove = useCallback((evt) => {
        // Compute current bar position from pageX delta
        const dx = evt.nativeEvent.pageX - touchStartPageXRef.current;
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

    const onTimelineResponderRelease = useCallback((evt) => {
        const dx = evt.nativeEvent.pageX - touchStartPageXRef.current;
        const x = clamp(touchStartBarXRef.current + dx, 0, progressWidthRef.current);
        const w = progressWidthRef.current;
        const dur = getEffectiveDuration();

        // Exit drag mode FIRST so the next onVlcProgress tick cannot snap
        // the scrubber back before seekTo's optimistic setCurrentTime takes effect.
        isDraggingTimelineRef.current = false;
        setIsDraggingTimeline(false);

        if (dur > 0 && w > 0) {
            const targetSec = dur * (x / w);
            seekPositionRef.current = targetSec;
            dragPreviewPositionRef.current = targetSec;
            setCurrentTime(targetSec);
            setDragPreviewTime(targetSec);
            seekTo(targetSec);
            // Restore playback state if it was playing before drag
            if (wasPlayingBeforeDragRef.current) {
                setIsPlaying(true);
            }
        } else {
            // Duration not yet known (very early tap before VLC delivers duration).
            // Clear seeking guard gracefully so normal progress resumes.
            isSeekingRef.current = false;
        }
        setIsControlsVisible(true);
    }, [seekTo, getEffectiveDuration]);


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
            const sizeStr = st.size ? formatBytes(st.size) : (st.formattedSize || '');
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
        const currentPos = seekPositionRef.current || lastProgressTimeRef.current || currentTime || 0;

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
    }, [seekBy, canSkipMoreIntro, isAnime, currentTime]);

    const handlePlayFromBeginning = useCallback(() => {
        if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
            try { vlcPlayerRef.current.seek(1e-8); } catch (_) {}
        }
        setVlcSeek(1e-8);
        seekPositionRef.current = 0;
        setCurrentTime(0);
        navigation.setParams({ startTime: 0 });
        showQuickToast('Playing from beginning', 'play-back');
    }, [showQuickToast, navigation]);

    const canTryNextSource = useMemo(() => {
        return Array.isArray(streamsList) && streamsList.length > 1 && selectedStreamIndex >= 0 && selectedStreamIndex < streamsList.length - 1;
    }, [streamsList, selectedStreamIndex]);

    const handleTryNextSource = useCallback(() => {
        if (!canTryNextSource) return;
        const nextIdx = selectedStreamIndex + 1;
        const nextStream = streamsList[nextIdx];
        if (nextStream) {
            setErrorMsg('');
            handleSwitchStream(nextStream, nextIdx);
        }
    }, [canTryNextSource, selectedStreamIndex, streamsList, handleSwitchStream]);

    const handleSwitchStream = useCallback(async (newStream, idx) => {
        streamRefreshRequestRef.current += 1;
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
        // Tear down the old torrent gateway session so switching sources stops
        // the background WebTorrent session from pulling data until timeout.
        if (safeUrl && safeUrl !== streamUrl) {
            destroyGatewaySession(safeUrl);
        }
        // Continue at the exact current playback position on the new source.
        // Carry the current playback position so onVlcLoad can seek the new
        // stream to the same spot. Only touch route.params — do NOT write to
        // savedPositionRef / savedPosition / initialSeekDoneRef here, because
        // those are reset by resetInitialLoadState() below and then re-populated
        // by onVlcLoad. Touching them early breaks hasLandedAtResumeTarget(),
        // making the loading overlay permanently stuck on resolution switches.
        const carryPos = Math.max(0, seekPositionRef.current || currentTime || 0);
        if (route.params && Number.isFinite(carryPos) && carryPos > 0) {
            route.params.startTime = carryPos;
            navigation.setParams({ startTime: carryPos });
        }
        lastProgressTimeRef.current = 0;
        if (newStream.quality) {
            setSelectedQuality(newStream.quality);
        }

        autoRetryCountRef.current = 0; // new source = fresh auto-retry budget
        setSelectedStreamIndex(idx);
        setActiveStreamUrl(streamUrl);
        setActiveHeaders(newStream.headers || null);
        setStreamsModalOpen(false);
        resetInitialLoadState();
        setIsPlaying(true);
        setIsBuffering(true);
        setRetryKey(k => k + 1);
    }, [resetInitialLoadState, safeUrl, currentTime, navigation]);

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

    const playTargetEpisode = useCallback(async (targetSeason, targetEpisode, targetTitle, isAutoNext = false) => {
        if (isClosingRef.current || isResolvingNextEpRef.current) return;
        const targetS = Number(targetSeason ?? 1);
        const targetE = Number(targetEpisode ?? 1);

        // Immediately mount the full-screen cinematic loading overlay and pause audio/video
        resetInitialLoadState();
        isResolvingNextEpRef.current = true;
        // Only show "Loading next episode…" bottom banner for auto-next / end-of-episode advance.
        // Manual episode selection (from drawer) already shows the full-screen loading overlay
        // via resetInitialLoadState(), so the banner would be redundant and confusing.
        if (isAutoNext) {
            setIsResolvingNextEp(true);
        }
        setIsPlaying(false);
        setIsBuffering(true);
        setCurrentSeason(targetS);
        setCurrentEpisode(targetE);

        try {
            // 1. Save continue watching progress for previous episode
            const exitPosition = seekPositionRef.current > 0 ? seekPositionRef.current : currentTime;
            const exitDuration = vlcDurationRef.current > 0 ? vlcDurationRef.current : duration;
            try {
                if (exitDuration > 0 && exitPosition >= exitDuration * 0.90) {
                    await ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                    await ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                } else if (exitPosition > 2) {
                    saveCurrentProgress(exitPosition, exitDuration);
                }
            } catch (_) {}

            // Reset playback positions and route params for target episode
            if (route.params) {
                route.params.startTime = 0;
                navigation.setParams({ startTime: 0 });
                route.params.title = targetTitle || `Episode ${targetE}`;
            }
            savedPositionRef.current = 0;
            savedDurationRef.current = 0;
            vlcDurationRef.current = 0;
            lastProgressTimeRef.current = 0;
            seekPositionRef.current = 0;
            seekTargetRef.current = 0;
            isSeekingRef.current = false;
            setSavedPosition(0);
            setSavedDuration(0);
            setCurrentTime(0);
            setDuration(0);
            initialSeekDoneRef.current = true;

            // 2. Check if current torrent contains this episode (multi-file torrent)
            if (torrentFiles && torrentFiles.length > 1 && (isLocalGatewayStreamUrl(safeUrl) || GATEWAY_URL_PATTERN.test(safeUrl))) {
                const matchedIdx = findTorrentFileForEpisode(torrentFiles, targetS, targetE);
                if (matchedIdx !== -1) {
                    const newUrl = setFileIdxInUrl(safeUrl, matchedIdx);
                    const epLabel = targetTitle || `S${targetS} E${targetE}`;

                    // Unmount and remount native VLC player cleanly
                    setIsReadyToPlay(false);
                    setTimeout(() => setIsReadyToPlay(true), 60);

                    setActiveStreamUrl(newUrl);
                    navigation.setParams({
                        url: newUrl,
                        season: targetS,
                        episode: targetE,
                        title: epLabel,
                        startTime: 0,
                        languageUrls: null,
                        languages: null,
                    });
                    setCurrentSeason(targetS);
                    setCurrentEpisode(targetE);
                    setIntroSkipped(false);
                    setCanSkipMoreIntro(false);
                    resetInitialLoadState();
                    lastProgressTimeRef.current = 0;
                    seekPositionRef.current = 0;
                    seekTargetRef.current = 0;
                    isSeekingRef.current = false;
                    savedPositionRef.current = 0;
                    savedDurationRef.current = 0;
                    setSavedPosition(0);
                    setSavedDuration(0);
                    setCurrentTime(0);
                    setDuration(0);
                    vlcDurationRef.current = 0;
                    initialSeekDoneRef.current = true;
                    setVlcSeek(undefined);
                    if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                    setIsGatewayError(false);
                    setErrorMsg('');
                    setIsBuffering(true);
                    setIsPlaying(true);
                    setRetryKey((k) => k + 1);
                    isResolvingNextEpRef.current = false;
                    setIsResolvingNextEp(false);
                    return;
                }
            }

            // 3. Resolve streams from Provider or Addons
            setIsBuffering(true);
            let foundStreams = [];
            const rawTargetProvider = route.params?.targetProvider;
            const currentTargetAddonId = route.params?.targetAddonId || route.params?.addonId;
            const currentTargetAddonName = route.params?.targetAddonName || route.params?.addonName;
            const currentTargetPostLink = route.params?.targetPostLink;
            const currentTargetPostTitle = route.params?.targetPostTitle;

            // Assemble effective addons with active in-app resolvers
            const inbuilts = getInbuiltAddons();
            const userAddons = Array.isArray(addons) && addons.length > 0 ? [...addons] : [];
            const effectiveAddons = [...userAddons];
            inbuilts.forEach(ib => {
                const existingIdx = effectiveAddons.findIndex(a => (a.id && ib.id && a.id === ib.id) || (a.url && ib.url && a.url === ib.url));
                if (existingIdx !== -1) {
                    effectiveAddons[existingIdx] = { ...effectiveAddons[existingIdx], ...ib, resolver: ib.resolver };
                } else {
                    effectiveAddons.push(ib);
                }
            });

            // Clean provider lookup: only treat as provider if installed in ExtensionManager and not an addon ID
            const isRealProvider = Boolean(
                rawTargetProvider &&
                !rawTargetProvider.startsWith('addon.') &&
                extensionManager.installedProviders?.some(p => p?.value === rawTargetProvider || p?.name === rawTargetProvider)
            );
            const currentTargetProvider = isRealProvider ? rawTargetProvider : null;

            const activeStreamObj = streamsList[selectedStreamIndex] || route.params?.stream || route.params?.selectedStream;
            const isAddonStream = Boolean(
                (activeStreamObj?.addonId && !activeStreamObj.addonId.startsWith('provider.')) ||
                currentTargetAddonId ||
                !isRealProvider
            );

            // Determine effective IMDb ID for series queries
            let effectiveStreamId = meta?.imdb_id || meta?.imdbId || (String(id).startsWith('tt') ? id : '');
            if (!effectiveStreamId) {
                const rawId = String(id || meta?.tmdbId || meta?.tmdb_id || '');
                const numId = meta?.tmdbId || meta?.tmdb_id || (rawId.startsWith('tmdb:') ? rawId.replace('tmdb:', '') : (/^\d+$/.test(rawId) ? rawId : null));
                if (numId) {
                    try {
                        const extRes = await fetch(`https://api.tmdb.org/3/tv/${numId}/external_ids?api_key=${TMDB_API_KEY}`);
                        if (extRes.ok) {
                            const extData = await extRes.json();
                            if (extData?.imdb_id && typeof extData.imdb_id === 'string' && extData.imdb_id.startsWith('tt')) {
                                effectiveStreamId = extData.imdb_id;
                                if (meta) { meta.imdb_id = extData.imdb_id; meta.imdbId = extData.imdb_id; }
                            }
                        }
                    } catch (_) {}
                }
            }
            if (!effectiveStreamId) effectiveStreamId = id;
            if (effectiveStreamId && String(effectiveStreamId).includes(':')) {
                effectiveStreamId = String(effectiveStreamId).split(':')[0];
            }

            // 3.0 Fast addon path — if the user is watching via an addon or in-app streamer
            if (isAddonStream && foundStreams.length === 0) {
                try {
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

                    if (matchAddon) {
                        const aStreams = await fetchStreamsFromAddon(
                            matchAddon,
                            'series',
                            effectiveStreamId,
                            targetS,
                            targetE
                        );
                        if (Array.isArray(aStreams) && aStreams.length > 0) {
                            foundStreams = aStreams;
                        }
                    }
                } catch (_) {}
            }

            // 3.1. Instant in-memory cache hit check (Vega Parity)
            if (foundStreams.length === 0 && currentTargetProvider) {
                const cached = extensionManager.getCachedStreams(currentTargetProvider, currentTargetPostLink, targetS, targetE);
                if (Array.isArray(cached) && cached.length > 0) {
                    foundStreams = cached;
                }
            }

            // 3.2. Try Provider if not in cache (reuses targetPostLink to bypass Phase 1 re-search)
            if (foundStreams.length === 0 && currentTargetProvider) {
                try {
                    const pStreams = await extensionManager.getStreamForProvider(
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
                            // Pass current quality so ExtensionManager sorts matching targets first
                            preferredQuality: activeStreamObj?.quality || selectedQuality || undefined,
                        },
                        'series',
                        targetS,
                        targetE
                    );
                    if (Array.isArray(pStreams) && pStreams.length > 0) {
                        foundStreams = pStreams;
                    }
                } catch (_) {}
            }

            // 3.2b Retry without postLink if initial provider lookup returned empty
            if (foundStreams.length === 0 && currentTargetProvider && currentTargetPostLink) {
                try {
                    const pStreams = await extensionManager.getStreamForProvider(
                        currentTargetProvider,
                        null,
                        {
                            ...(meta || {}),
                            id: meta?.id || id,
                            type: 'series',
                            season: targetS,
                            episode: targetE,
                            targetPostTitle: currentTargetPostTitle,
                            preferredQuality: activeStreamObj?.quality || selectedQuality || undefined,
                        },
                        'series',
                        targetS,
                        targetE
                    );
                    if (Array.isArray(pStreams) && pStreams.length > 0) {
                        foundStreams = pStreams;
                    }
                } catch (_) {}
            }

            // 3.3 Try all active addons (fallback if neither targeted addon nor provider matched)
            if (foundStreams.length === 0 && effectiveAddons.length > 0) {
                try {
                    const allAddonStreams = await searchAllAddons(
                        effectiveAddons,
                        'series',
                        effectiveStreamId,
                        targetS,
                        targetE
                    );
                    if (Array.isArray(allAddonStreams) && allAddonStreams.length > 0) {
                        foundStreams = allAddonStreams;
                    }
                } catch (_) {}
            }

            // If streams found, extract playable URL and start playback
            if (foundStreams.length > 0) {
                try {
                    // Match the same server, quality, and audio tag (Vega Parity)
                    const topStream = findSameServer(foundStreams, activeStreamObj) || foundStreams[0];
                    const chosenIndex = Math.max(0, foundStreams.indexOf(topStream));
                    let playableNextUrl = null;

                    if (topStream.isTorrent && topStream.infoHash) {
                        const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
                        const target = parseGatewayTarget(storedHost || EMBEDDED_GATEWAY_HOST);
                        playableNextUrl = buildGatewayTorrentUrl(target, topStream.infoHash, topStream.fileIdx, topStream.trackers);
                        if (playableNextUrl) {
                            fetch(playableNextUrl.replace('/api/stream?', '/api/prewarm?')).catch(() => {});
                        }
                    } else if (topStream.url || topStream.link) {
                        playableNextUrl = await resolvePlayableUrl(topStream.url || topStream.link);
                    }

                    if (playableNextUrl) {
                        if (safeUrl !== playableNextUrl) {
                            destroyGatewaySession(safeUrl);
                        }
                        const epLabel = targetTitle || topStream.title || `S${targetS} E${targetE}`;

                        // Remount native VLC cleanly
                        setIsReadyToPlay(false);
                        setTimeout(() => setIsReadyToPlay(true), 60);

                        setStreamsList(foundStreams);
                        setActiveStreamUrl(playableNextUrl);
                        setActiveHeaders(topStream.headers || null);
                        setSelectedAudioIndex(0);
                        setSelectedStreamIndex(chosenIndex);
                        navigation.setParams({
                            url: playableNextUrl,
                            season: targetS,
                            episode: targetE,
                            title: epLabel,
                            startTime: 0,
                            languageUrls: topStream.languageUrls || null,
                            languages: topStream.languages || null,
                            headers: topStream.headers || null,
                            selectedStream: topStream,
                            quality: topStream.quality || topStream.name || null,
                            server: topStream.server || topStream.name || null,
                            targetProvider: currentTargetProvider || null,
                            targetAddonId: topStream.addonId || null,
                            targetAddonName: topStream.addonName || null,
                            targetPostLink: currentTargetPostLink || null,
                            targetPostTitle: currentTargetPostTitle || null,
                        });
                        setCurrentSeason(targetS);
                        setCurrentEpisode(targetE);
                        setIntroSkipped(false);
                        setCanSkipMoreIntro(false);
                        resetInitialLoadState();
                        lastProgressTimeRef.current = 0;
                        seekPositionRef.current = 0;
                        seekTargetRef.current = 0;
                        isSeekingRef.current = false;
                        savedPositionRef.current = 0;
                        savedDurationRef.current = 0;
                        setSavedPosition(0);
                        setSavedDuration(0);
                        setCurrentTime(0);
                        setDuration(0);
                        vlcDurationRef.current = 0;
                        initialSeekDoneRef.current = true;
                        setVlcSeek(undefined);
                        if (seekTimeoutRef.current) { clearTimeout(seekTimeoutRef.current); seekTimeoutRef.current = null; }
                        setIsGatewayError(false);
                        setErrorMsg('');
                        setIsBuffering(true);
                        setIsPlaying(true);
                        setRetryKey((k) => k + 1);
                        isResolvingNextEpRef.current = false;
                        setIsResolvingNextEp(false);
                        return;
                    }
                } catch (err) {
                    console.warn('[PlayerScreen] Failed to start next episode stream:', err);
                }
            }

            // 4. Fallback: dismiss loading overlay gracefully and alert user (never freeze on black screen)
            isResolvingNextEpRef.current = false;
            setIsResolvingNextEp(false);
            setIsBuffering(false);
            setInitialLoadComplete(true);

            Alert.alert(
                'Episode Not Found',
                `Could not find playable streams for Season ${targetS}, Episode ${targetE}.`,
                [
                    {
                        text: 'Stay in Player',
                        style: 'cancel',
                        onPress: () => {
                            setIsPlaying(true);
                        },
                    },
                    {
                        text: 'Choose Stream',
                        onPress: async () => {
                            setIsClosing(true);
                            isClosingRef.current = true;
                            cancelErrorDebounce();
                            destroyGatewaySession(safeUrl);
                            if (!Platform.isTV) {
                                try {
                                    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
                                } catch (_) {}
                            }
                            navigation.goBack();
                            navigation.navigate('MainTabs', {
                                screen: 'Discover',
                                params: {
                                    screen: 'StreamList',
                                    params: {
                                        meta: meta,
                                        streamType: 'series',
                                        id: meta?.id || id,
                                        season: targetS,
                                        episode: targetE,
                                        targetProvider: currentTargetProvider || null,
                                        targetAddonId: currentTargetAddonId || null,
                                        targetAddonName: currentTargetAddonName || null,
                                    }
                                }
                            });
                        },
                    },
                ]
            );
        } finally {
            isResolvingNextEpRef.current = false;
            setIsResolvingNextEp(false);
        }
    }, [
        isClosingRef,
        isResolvingNextEp,
        currentTime,
        duration,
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
        route.params,
        meta,
        id,
        addons,
        cancelErrorDebounce,
        exitOpacity
    ]);

    const handleSelectEpisode = useCallback((ep) => {
        setEpisodesModalOpen(false);
        const epSeason = ep.season ?? 1;
        const epNum = ep.episodeNumber ?? ep.episode ?? 1;
        const epTitle = ep.title || `Episode ${epNum}`;
        // isAutoNext=false → no "Loading next episode…" banner; full-screen overlay handles feedback
        playTargetEpisode(epSeason, epNum, epTitle, false);
    }, [playTargetEpisode]);

    const handlePlayNextEpisode = useCallback(() => {
        if (!nextEpisodeObj || isResolvingNextEp) return;
        if (nextEpKey) setDismissedNextEpKey(nextEpKey);
        const nextS = nextEpisodeObj.season ?? currentSeason ?? 1;
        const nextE = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        const nextTitle = nextEpisodeObj.title || `Episode ${nextE}`;
        // isAutoNext=true → show "Loading next episode…" banner (video keeps running)
        playTargetEpisode(nextS, nextE, nextTitle, true);
    }, [nextEpisodeObj, isResolvingNextEp, nextEpKey, currentSeason, currentEpisode, playTargetEpisode]);

    // ── Next Episode Background Prefetch Engine (Vega Parity: useNextEpisodePrefetch) ──
    // Silently pre-resolves the next episode's streams in background when nearing the end
    // (duration - currentTime <= 180s or currentTime / duration >= 0.85).
    // Results are stored in ExtensionManager's in-memory streamCache so when Next or AutoNext
    // triggers, playback begins instantly with 0ms wait!
    const hasPrefetchedNextEpRef = useRef(false);
    useEffect(() => {
        hasPrefetchedNextEpRef.current = false;
    }, [currentSeason, currentEpisode]);

    useEffect(() => {
        if (!isSeries || !nextEpisodeObj || hasPrefetchedNextEpRef.current || isResolvingNextEp) return;
        const dur = getEffectiveDuration();
        if (dur < 300 || currentTime <= 0) return;

        const isNearEnd = (dur - currentTime <= 180 && currentTime / dur >= 0.70) || (currentTime / dur >= 0.85);
        if (!isNearEnd) return;

        hasPrefetchedNextEpRef.current = true;
        const targetS = nextEpisodeObj.season ?? currentSeason ?? 1;
        const targetE = nextEpisodeObj.episodeNumber ?? nextEpisodeObj.episode ?? (currentEpisode + 1);
        const currentTargetProvider = route.params?.targetProvider;
        const currentTargetPostLink = route.params?.targetPostLink;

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
                fetchStreamsFromAddon(
                    matchAddon,
                    'series',
                    targetImdbId || id,
                    targetS,
                    targetE
                ).catch(() => {});
            }
        }
    }, [currentTime, duration, isSeries, nextEpisodeObj, isResolvingNextEp, currentSeason, currentEpisode, route.params, meta, id, addons, getEffectiveDuration]);

    // ── Auto-next on episode end (Vega AutoNextOverlay parity) ─────────────
    // When an episode finishes, show a short countdown; the next episode
    // starts automatically unless the user cancels.
    // Countdown state and AUTO_NEXT_SECONDS are declared near the top because
    // the render-time `shouldShowNextEpCard` computation reads them.
    const autoNextIntervalRef = useRef(null);

    const cancelAutoNext = useCallback(() => {
        if (autoNextIntervalRef.current) {
            clearInterval(autoNextIntervalRef.current);
            autoNextIntervalRef.current = null;
        }
        setAutoNextCountdown(null);
    }, []);
    autoNextCancelRef.current = cancelAutoNext;

    useEffect(() => () => {
        if (autoNextIntervalRef.current) clearInterval(autoNextIntervalRef.current);
    }, []);

    const beginAutoNext = useCallback(() => {
        if (!nextEpisodeObj || isResolvingNextEpRef.current || autoNextIntervalRef.current) return;
        setAutoNextCountdown(AUTO_NEXT_SECONDS);
        autoNextIntervalRef.current = setInterval(() => {
            setAutoNextCountdown((prev) => {
                const next = (prev ?? 1) - 1;
                if (next <= 0) {
                    if (autoNextIntervalRef.current) {
                        clearInterval(autoNextIntervalRef.current);
                        autoNextIntervalRef.current = null;
                    }
                    handlePlayNextEpisode();
                    return null;
                }
                return next;
            });
        }, 1000);
    }, [nextEpisodeObj, handlePlayNextEpisode]);

    // Natural end of playback: handle repeat mode, sleep timer at end,
    // drop finished episode from Continue Watching, and auto-advance.
    const onVlcEnd = useCallback(() => {
        if (isRepeat) {
            // Replay from beginning
            if (vlcPlayerRef.current && typeof vlcPlayerRef.current.seek === 'function') {
                try { vlcPlayerRef.current.seek(1e-8); } catch (_) {}
            }
            setVlcSeek(1e-8);
            seekPositionRef.current = 0;
            setCurrentTime(0);
            setIsPlaying(true);
            showQuickToast('Replaying video (Repeat mode)', 'repeat');
            return;
        }
        if (sleepTimerMinutes === 'end') {
            setIsPlaying(false);
            setSleepTimerMinutes(null);
            setSleepRemainingSec(null);
            showQuickToast('Sleep timer: End of video reached', 'bed-outline');
            return;
        }

        const dur = getEffectiveDuration();
        const ct = seekPositionRef.current > 0 ? seekPositionRef.current : (currentTime > 0 ? currentTime : lastProgressTimeRef.current);
        // A video is truly finished only if duration is valid and playback is near the end (within 30s or past 90%)
        let isLegitimateEnd = dur > 60 && (ct >= dur - 30 || ct / dur >= 0.90);
        if (dur > 0 && dur <= 60 && (ct >= Math.max(0, dur - 3) || ct / dur >= 0.90)) {
            isLegitimateEnd = true;
        }

        if (!isLegitimateEnd) {
            console.warn(`[PlayerScreen] onVlcEnd ignored: Stream stopped prematurely at ${ct}s of ${dur}s. Auto-recovering stream...`);
            if (routeId && ct > 2) {
                saveCurrentProgress(ct, dur);
            }
            // Immediately show buffering spinner so screen never freezes blankly
            setIsBuffering(true);
            const resumePos = ct > 2 ? ct : (savedPositionRef.current || 0);
            savedPositionRef.current = resumePos;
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
                setRetryKey((k) => k + 1);
            }, 1200);
            return;
        }

        setIsPlaying(false);
        setIsControlsVisible(true);
        try {
            if (routeId) {
                void ContinueWatching.removeContinueItem(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
                void ContinueWatching.markWatched(routeId, isSeries ? currentSeason : undefined, isSeries ? currentEpisode : undefined);
            }
        } catch (_) {}
        if (isSeries && nextEpisodeObj) {
            beginAutoNext();
        }
    }, [isRepeat, sleepTimerMinutes, routeId, isSeries, currentSeason, currentEpisode, nextEpisodeObj, beginAutoNext, showQuickToast, getEffectiveDuration, currentTime, saveCurrentProgress, startErrorDebounce]);

    // No URL guard
    if (!url) {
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

    // Resolve audio URL for selected track
    const audioUrl = (() => {
        if (!languageUrls) return safeUrl;
        if (Array.isArray(languageUrls)) return languageUrls[selectedAudioIndex] || safeUrl;
        return languageUrls[audioLanguages[selectedAudioIndex]] || safeUrl;
    })();

    // Compose libVLC options for the active stream, injecting its Referer/User-Agent.
    const isNetworkStream = Boolean(audioUrl && !audioUrl.startsWith('file://') && !audioUrl.startsWith('/') && !audioUrl.startsWith('content://'));
    const isLocalUri = Boolean(audioUrl && (audioUrl.startsWith('file://') || audioUrl.startsWith('content://')));
    const vlcInitOptions = buildVlcInitOptions(activeHeaders, isNetworkStream);

    return (
        <View style={styles.container}>
            {/* Video surface — style changes based on contentFit */}
            <View style={[
                styles.videoWrap,
                contentFit === 'cover' && styles.videoWrapCover,
                contentFit === 'fill' && styles.videoWrapFill,
                contentFit === 'cinema' && styles.videoWrapCinema,
            ]} pointerEvents="none">
                {/* Poster backdrop behind surface to eliminate any momentary black-screen flashes */}
                {Boolean(finalBackground || poster) && (
                    <Image
                        source={{ uri: finalBackground || poster }}
                        style={StyleSheet.absoluteFillObject}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                    />
                )}
                {isReadyToPlay && (
                    <VlcPlayer
                        ref={vlcPlayerRef}
                        key={audioUrl + '::' + (externalSubtitleUri || '') + '::' + retryKey}
                        source={{
                            uri: audioUrl,
                            isNetwork: isNetworkStream || isLocalUri,
                            initType: 2,
                            initOptions: vlcInitOptions,
                        }}
                        style={styles.video}
                        paused={!isPlaying}
                        volume={100}
                        muted={muted || volume <= 0.001}
                        rate={SPEED_OPTIONS[speedIndex]}
                        textTrack={selectedTextTrack}
                        audioTrack={availableAudioTracks.length > 0 && selectedVlcAudioTrack !== -1 ? selectedVlcAudioTrack : undefined}
                        subtitleUri={externalSubtitleUri || undefined}
                        autoplay
                        resizeMode={contentFit === 'fill' ? 'fill' : contentFit === 'cinema' ? 'cover' : contentFit}
                        onPlaying={onVlcPlaying}
                        onLoad={onVlcLoad}
                        onProgress={onVlcProgress}
                        onBuffering={onVlcBuffer}
                        onEnd={onVlcEnd}
                        onError={onVlcError}
                    />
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
                                        {selectedTextTrack !== -1 && (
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
                                            {sleepTimerMinutes === 'end' ? 'End of Video' : `${Math.ceil(sleepRemainingSec / 60)}m`}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                                {/* Live Clock & Ends-At Pill */}
                                <LiveClockHud
                                    clockMode={clockMode}
                                    endsAtText={endsAtText}
                                    onCycleClockMode={cycleClockMode}
                                />
                                {hasEpisodes && (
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
                                    onPress={() => { setIsLocked(true); setIsControlsVisible(false); }}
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
                                        onPress={togglePlayPause}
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
                                        ref={(r) => {
                                             progressBarRef.current = r;
                                             if (r) {
                                                 const handle = findNodeHandle(r);
                                                 if (handle) {
                                                     r.setNativeProps({
                                                         nextFocusLeft: handle,
                                                         nextFocusRight: handle,
                                                     });
                                                 }
                                             }
                                        }}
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
                                        onResponderTerminate={onTimelineResponderRelease}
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
                                        {timeMode === 'remaining' ? `-${formatTime(duration - currentTime)}` : formatTime(duration)}
                                    </Text>
                                </TouchableOpacity>
                            </View>

                            <BottomMenuRow
                                torrentFilesCount={torrentFiles?.length || 0}
                                selectedTextTrack={selectedTextTrack}
                                availableTextTracks={availableTextTracks}
                                qualityIndex={qualityIndex}
                                speedIndex={speedIndex}
                                contentFit={contentFit}
                                muted={muted}
                                isExternalLoading={isExternalLoading}
                                isSeries={isSeries}
                                hasEpisodes={Array.isArray(episodesList) && episodesList.length > 1}
                                onEpisodesOpen={onEpisodesOpenCb}
                                nextEpisodeObj={nextEpisodeObj}
                                onNextEpisode={handlePlayNextEpisode}
                                onFilesOpen={onFilesOpenCb}
                                onSubtitleOpen={onSubtitleOpenCb}
                                onAudioOpen={onAudioOpenCb}
                                onQualityOpen={onQualityOpenCb}
                                onSpeedOpen={onSpeedOpenCb}
                                onCycleContentFit={cycleContentFit}
                                onTrimOpen={onTrimOpenCb}
                                onExternalPlay={handleExternalPlay}
                                onPip={handlePip}
                                audioLabel={audioLabel}
                                activeQualityLabel={activeQualityLabel}
                                qualityIconName={qualityIconName}
                                activeVideoHeight={activeVideoHeight}
                                accentColor={accentColor}
                                isRepeat={isRepeat}
                                sleepRemainingSec={sleepRemainingSec}
                                onSleepOpen={() => setSleepModalOpen(true)}
                                onTakeSnapshot={handleTakeSnapshot}
                                onSnapshot={handleTakeSnapshot}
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
                    <TouchableOpacity
                        style={[styles.skipIntroBtn, { bottom: isControlsVisible ? 145 : 36, left: Math.max(24, insets.left) }]}
                        activeOpacity={0.8}
                        onPress={handleSkipIntro}
                    >
                        <Ionicons name="play-forward-circle" size={18} color={accentColor} />
                        <Text style={styles.skipIntroText}>
                            {canSkipMoreIntro ? 'Skip More (+30s)' : 'Skip Intro'}
                        </Text>
                    </TouchableOpacity>
                )}


                {/* Modernized Floating "Next Episode" Glass Card */}
                {shouldShowNextEpCard && (
                    <View
                        style={[
                            styles.nextEpisodeCard,
                            {
                                bottom: isControlsVisible ? 94 : 28,
                                borderColor: `${accentColor}44`,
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

                        {/* Countdown progress indicator */}
                        {autoNextCountdown !== null && (
                            <View style={styles.nextEpisodeProgressTrack}>
                                <View
                                    style={[
                                        styles.nextEpisodeProgressFill,
                                        {
                                            width: `${Math.min(100, Math.max(0, ((AUTO_NEXT_SECONDS - autoNextCountdown) / AUTO_NEXT_SECONDS) * 100))}%`,
                                            backgroundColor: accentColor,
                                        }
                                    ]}
                                />
                            </View>
                        )}
                    </View>
                )}

                {/* ── Persistent "Loading next episode" banner ────────────────
                     Always visible when isResolvingNextEp, regardless of
                     isBuffering or isControlsVisible.  Fades in/out smoothly
                     via resolvingBannerAnim so the user always has feedback. */}
                {isResolvingNextEp && (
                    <Animated.View
                        style={[styles.resolvingNextEpBanner, { opacity: resolvingBannerAnim }]}
                        pointerEvents="none"
                    >
                        <ActivityIndicator size="small" color={accentColor} style={{ marginRight: 10 }} />
                        <Text style={styles.resolvingNextEpBannerText}>
                            Loading next episode…
                        </Text>
                    </Animated.View>
                )}

                {/* Error card */}
                {!!errorMsg && (
                    <View style={[styles.loadingOverlay, { elevation: 20 }]} pointerEvents="box-none">
                        <View style={styles.errorCard}>
                            <Ionicons name={isGatewayError ? 'server-outline' : 'warning-outline'} size={42} color="#ff6b6b" />
                            <Text style={styles.errorTitle}>{isGatewayError ? 'Gateway Unavailable' : 'Playback Error'}</Text>
                            <Text style={styles.errorText}>{errorMsg}</Text>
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
                    <View style={styles.lockBadgePill} pointerEvents="none">
                        <Ionicons name="lock-closed" size={12} color="#fff" />
                    </View>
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
            <Modal visible={moreMenuOpen} transparent animationType="fade" onRequestClose={() => setMoreMenuOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setMoreMenuOpen(false)}>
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
                                        <View style={[styles.moreOptionIconWrap, { backgroundColor: 'rgba(167, 139, 250, 0.15)' }]}>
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
                                    <View style={[styles.moreOptionIconWrap, { backgroundColor: sleepRemainingSec !== null ? 'rgba(167, 139, 250, 0.25)' : 'rgba(255, 255, 255, 0.08)' }]}>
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
                </Pressable>
            </Modal>

            {/* Unified Vega-Parity Quality & Sources Modal */}
            <Modal visible={qualityMenuOpen} transparent animationType="fade" onRequestClose={() => setQualityMenuOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setQualityMenuOpen(false)}>
                    <Pressable style={[styles.modalCard, { maxHeight: '82%' }]} onPress={() => { }}>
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
                            <ScrollView style={{ maxHeight: 260, marginTop: 4 }} keyboardShouldPersistTaps="handled">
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
                            <ScrollView style={{ maxHeight: 260, marginTop: 4 }} keyboardShouldPersistTaps="handled">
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
                </Pressable>
            </Modal>

            {/* Playback Speed Modal */}
            <Modal visible={settingsOpen} transparent animationType="fade" onRequestClose={() => setSettingsOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setSettingsOpen(false)}>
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
                </Pressable>
            </Modal>

            {/* Audio Tracks Modal */}
            <Modal visible={audioMenuOpen} transparent animationType="fade" onRequestClose={() => setAudioMenuOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setAudioMenuOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Audio Tracks</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            {availableAudioTracks.length > 0
                                ? 'Select an embedded audio track from the video stream.'
                                : 'Select a different audio language or dubbed track.'}
                        </Text>
                        <ScrollView style={{ maxHeight: 220, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                            {availableAudioTracks.length > 0 ? (
                                <>
                                    <TouchableOpacity
                                        key="vlc-audio-track-default"
                                        style={[styles.trackButton, selectedVlcAudioTrack === -1 && styles.trackButtonActive]}
                                        onPress={() => { setSelectedVlcAudioTrack(-1); setAudioMenuOpen(false); }}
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
                </Pressable>
            </Modal>

            {/* Files Modal */}
            <Modal visible={filesModalOpen} transparent animationType="fade" onRequestClose={() => setFilesModalOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setFilesModalOpen(false)}>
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
                </Pressable>
            </Modal>

            {/* Subtitles Modal */}
            <Modal visible={subtitleMenuOpen} transparent animationType="fade" onRequestClose={() => setSubtitleMenuOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setSubtitleMenuOpen(false)}>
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
                                    {externalSubtitleUri ? 'Replace file' : 'Load .srt / .vtt file'}
                                </Text>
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
                        <ScrollView style={{ maxHeight: 200, marginTop: 4 }} keyboardShouldPersistTaps="handled">
                            <TouchableOpacity
                                style={[styles.trackButton, selectedTextTrack === -1 && styles.trackButtonActive]}
                                onPress={() => { setSelectedTextTrack(-1); setSubtitleMenuOpen(false); }}
                            >
                                <Ionicons
                                    name={selectedTextTrack === -1 ? 'chatbubble' : 'chatbubble-outline'}
                                    size={20}
                                    color={selectedTextTrack === -1 ? accentColor : '#fff'}
                                />
                                <Text style={[styles.trackButtonText, selectedTextTrack === -1 && styles.trackButtonTextActive]}>
                                    Disable Subtitles
                                </Text>
                                {selectedTextTrack === -1 && (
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
                                            onPress={() => { setSelectedTextTrack(trackId); setSubtitleMenuOpen(false); }}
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
                </Pressable>
            </Modal>

            {/* Series Episodes Drawer (Vega Parity Slide-In from Right) */}
            {episodesModalOpen && (
                <Modal visible={episodesModalOpen} transparent animationType="fade" onRequestClose={() => setEpisodesModalOpen(false)}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setEpisodesModalOpen(false)}>
                        <Pressable
                            style={{
                                position: 'absolute',
                                top: 0,
                                right: 0,
                                bottom: 0,
                                width: 360,
                                maxWidth: '85%',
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
                                        <ActivityIndicator size="small" color={accentColor} />
                                        <Text style={{ color: 'rgba(255, 255, 255, 0.6)', fontSize: 13, marginTop: 10 }}>
                                            Loading episodes...
                                        </Text>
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
            <Modal visible={sleepModalOpen} transparent animationType="fade" onRequestClose={() => setSleepModalOpen(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setSleepModalOpen(false)}>
                    <Pressable style={styles.modalCard} onPress={() => { }}>
                        <View style={styles.sheetDragHandle} />
                        <Text style={styles.modalTitle}>Sleep Timer</Text>
                        <View style={styles.modalHeaderBar} />
                        <Text style={styles.modalDescription}>
                            Automatically pause video playback and let the screen sleep.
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
                        </View>
                    </Pressable>
                </Pressable>
            </Modal>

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

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000000' },
    controlsOverlay: { zIndex: 10, elevation: 10 },
    videoWrap: { flex: 1 },
    videoWrapCover: { transform: [{ scale: 1.35 }] },
    videoWrapFill: { transform: [{ scaleX: 1.6 }, { scaleY: 1.15 }] },
    videoWrapCinema: { transform: [{ scaleX: 1.32 }, { scaleY: 0.88 }] },
    video: { width: '100%', height: '100%' },
    lockOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 20, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 48 },
    lockBadge: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, borderCurve: 'continuous', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
    lockBadgeText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
    classicRippleContainer: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        width: '100%',
        height: '100%',
        zIndex: 999,
        overflow: 'hidden',
    },
    classicRippleArc: {
        position: 'absolute',
        top: '-20%',
        width: '90%',
        height: '140%',
        backgroundColor: '#000000',
        borderRadius: 9999,
        opacity: 0.32,
    },
    classicRippleArcLeft: {
        left: '-48%',
    },
    classicRippleArcRight: {
        right: '-48%',
    },
    classicRippleContent: {
        position: 'absolute',
        top: '50%',
        marginTop: -32,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    classicRippleContentLeft: {
        left: '18%',
    },
    classicRippleContentRight: {
        right: '18%',
    },
    classicRippleText: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
        letterSpacing: 0.4,
    },
    classicSeekBurstBadge: {
        position: 'absolute',
        top: -30,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.18)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10,
    },
    classicSeekBurstText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    boostToast: {
        position: 'absolute',
        top: 84,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 8,
        backgroundColor: 'rgba(12, 12, 18, 0.9)',
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    boostToastText: { color: '#fff', fontSize: 13, fontWeight: '700' },
    unlockHint: {
        position: 'absolute',
        top: 0, left: 0, right: 0, bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    unlockBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 18,
        paddingVertical: 12,
        backgroundColor: 'rgba(12, 12, 18, 0.9)',
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    unlockBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
    lockedScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000' },
    lockBadgePill: {
        position: 'absolute',
        top: 16,
        right: 16,
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: 'rgba(139, 92, 246, 0.85)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        paddingHorizontal: 24,
        paddingTop: Platform.OS === 'ios' ? 44 : 24,
        paddingBottom: 24,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    topLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 },
    headerBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(10, 12, 20, 0.5)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    headerCircleBtn: {
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.16)',
    },
    clockPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingVertical: 5,
        paddingHorizontal: 12,
        borderRadius: 999,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    clockPillText: {
        color: 'rgba(255, 255, 255, 0.85)',
        fontSize: 12,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        letterSpacing: 0.3,
    },
    titleWrap: { flex: 1, minWidth: 0 },
    title: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: 0.2 },
    metaChipRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'nowrap', overflow: 'hidden' },
    metaChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 3.5,
        borderRadius: 999,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    metaChipText: { color: 'rgba(255, 255, 255, 0.85)', fontSize: 11, fontWeight: '600', letterSpacing: 0.2 },
    metaChipClean: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 3,
    },
    metaChipTextClean: {
        color: 'rgba(255, 255, 255, 0.75)',
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    metaChipDot: {
        color: 'rgba(255, 255, 255, 0.4)',
        fontSize: 12,
    },
    centerControls: { position: 'absolute', top: '44%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    centerBtnPrimary: {
        width: 72,
        height: 72,
        alignItems: 'center',
        justifyContent: 'center',
    },
    centerBtnSecondary: {
        width: 52,
        height: 52,
        alignItems: 'center',
        justifyContent: 'center',
        marginHorizontal: 32,
    },
    floatingScrubBubble: {
        position: 'absolute',
        top: -46,
        alignItems: 'center',
        width: 104,
        zIndex: 50,
    },
    floatingScrubInner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1.2,
        borderColor: 'rgba(255, 255, 255, 0.20)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.5,
        shadowRadius: 10,
        elevation: 8,
    },
    floatingScrubTime: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
        letterSpacing: 0.3,
    },
    floatingScrubDelta: {
        fontSize: 11,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
    },
    floatingScrubCaret: {
        width: 0,
        height: 0,
        backgroundColor: 'transparent',
        borderStyle: 'solid',
        borderLeftWidth: 5,
        borderRightWidth: 5,
        borderTopWidth: 5,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
        borderTopColor: 'rgba(10, 12, 22, 0.98)',
        alignSelf: 'center',
    },
    sheetDragHandle: {
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255, 255, 255, 0.28)',
        alignSelf: 'center',
        marginBottom: 12,
    },
    moreSectionTitle: {
        color: 'rgba(255, 255, 255, 0.45)',
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        marginTop: 8,
        marginBottom: 4,
        paddingHorizontal: 4,
    },
    bottomDock: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 24,
        paddingTop: 32,
        paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    },
    trackRow: { flexDirection: 'row', alignItems: 'center', width: '100%', marginBottom: 10, gap: 14 },
    trackCenter: { flex: 1, justifyContent: 'center', paddingVertical: 10 },
    timeText: { color: 'rgba(255, 255, 255, 0.88)', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: 0.3 },
    // During scrub the left time label turns cyan to signal drag mode
    timeTextDragging: { color: '#fff', fontWeight: '700', fontSize: 13.5 },
    progressHitArea: { height: 44, justifyContent: 'center', width: '100%', overflow: 'visible' },
    // Taller hit area during drag so fast finger movements still register
    progressHitAreaDragging: { height: 56 },
    progressTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.18)', overflow: 'hidden', width: '100%' },
    progressTrackFocused: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.32)' },
    // Track becomes brighter and taller during scrub for visual affordance
    progressTrackDragging: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.28)' },
    progressBuffer: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255, 255, 255, 0.38)', borderRadius: 999 },
    progressFill: { height: '100%', borderRadius: 999, backgroundColor: '#3B82F6' },
    progressDot: {
        position: 'absolute',
        top: 15,
        width: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: '#FFFFFF',
        borderWidth: 2,
        borderColor: 'rgba(255, 255, 255, 0.5)',
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.3,
        shadowRadius: 2,
    },
    progressDotFocused: {
        top: 14,
        width: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#FFFFFF',
        borderWidth: 2,
        borderColor: '#fff',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.4,
        shadowRadius: 3,
        elevation: 4,
    },
    // Dot grows cleanly during scrub
    progressDotDragging: {
        top: 13,
        width: 18,
        height: 18,
        borderRadius: 9,
        backgroundColor: '#FFFFFF',
        borderWidth: 2.5,
        borderColor: '#3B82F6',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.4,
        shadowRadius: 4,
        elevation: 4,
    },
    bottomMenuRow: {
        flexDirection: 'row',
        flexWrap: 'nowrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%',
        paddingHorizontal: 4,
        paddingBottom: 6,
    },
    bottomMenuScroll: {
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },

    menuButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        minWidth: 0,
        minHeight: 36,
        paddingVertical: 7,
        paddingHorizontal: 6,
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
        borderRadius: 0,
    },
    menuButtonActive: {
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
    },
    menuButtonMuted: {
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
    },
    menuButtonText: {
        color: 'rgba(255, 255, 255, 0.85)',
        fontSize: 12,
        fontWeight: '500',
        letterSpacing: 0.1,
    },
    activeDotIndicator: {
        width: 5.5,
        height: 5.5,
        borderRadius: 3,
        marginLeft: 3,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.8,
        shadowRadius: 3,
        elevation: 2,
    },

    moreOptionsCard: {
        width: 480,
        maxWidth: '92%',
        backgroundColor: 'rgba(14, 16, 24, 0.96)',
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
        padding: 20,
        elevation: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.5,
        shadowRadius: 16,
    },
    moreOptionsHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    },
    moreOptionsGrid: {
        gap: 10,
    },
    moreOptionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.08)',
    },
    moreOptionIconWrap: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    moreOptionLabel: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    sourceMenuTabBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderRadius: 14,
        padding: 4,
        marginTop: 10,
        marginBottom: 12,
        gap: 6,
    },
    sourceMenuTab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderCurve: 'continuous',
        gap: 6,
    },
    sourceMenuTabActive: {
        backgroundColor: '#3B82F6',
    },
    sourceMenuTabText: {
        fontSize: 13,
        fontWeight: '600',
        color: 'rgba(255, 255, 255, 0.65)',
    },
    sourceMenuTabTextActive: {
        color: '#FFFFFF',
        fontWeight: '600',
    },
    moreOptionValue: {
        color: 'rgba(255, 255, 255, 0.6)',
        fontSize: 12,
        marginTop: 1,
    },
    stremioLoaderContainer: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 5,
    },
    midPlayBufferContainer: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 4,
    },
    loadingBackButton: {
        position: 'absolute',
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(10, 12, 18, 0.55)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.16)',
        zIndex: 15,
    },
    stremioTextProgressContainer: {
        position: 'relative',
        alignSelf: 'center',
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: '85%',
        paddingVertical: 12,
    },
    stremioLoadTitleBase: {
        color: 'rgba(255, 255, 255, 0.25)', // Muted base text
        fontSize: 26,
        fontWeight: '700',
        letterSpacing: -0.3,
        textAlign: 'center',
    },
    stremioLoadTitleFillContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        bottom: 0,
        overflow: 'hidden',
        alignItems: 'flex-start',
        justifyContent: 'center',
    },
    stremioLoadTitleFill: {
        color: '#FFFFFF',
        fontSize: 26,
        fontWeight: '700',
        letterSpacing: -0.3,
        textAlign: 'center',
    },
    errorCard: { width: '88%', borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 16, paddingVertical: 18, alignItems: 'center' },
    errorTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginTop: 8 },
    errorText: { color: '#FFD6D6', textAlign: 'center', marginTop: 10, fontSize: 12, lineHeight: 18 },
    retryButton: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderCurve: 'continuous', backgroundColor: '#3B82F6', paddingHorizontal: 20, paddingVertical: 10 },
    retryLabel: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
    indicatorContainer: {
        position: 'absolute',
        top: 26,
        alignSelf: 'center',
        borderRadius: 999,
        backgroundColor: 'rgba(12, 14, 24, 0.88)',
        borderWidth: 1.2,
        borderColor: 'rgba(255, 255, 255, 0.14)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.45,
        shadowRadius: 16,
        elevation: 12,
        overflow: 'hidden',
        zIndex: 999,
    },
    indicatorHudInner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 7,
        gap: 10,
    },
    indicatorIconWrap: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    indicatorBar: {
        width: 110,
        height: 5,
        borderRadius: 2.5,
        overflow: 'hidden',
        backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    indicatorFill: {
        height: '100%',
        borderRadius: 2.5,
    },
    indicatorPercentage: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
        minWidth: 36,
        textAlign: 'right',
    },
    indicatorText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '600',
    },
    seekCenterContainer: {
        position: 'absolute',
        top: 32,
        alignSelf: 'center',
        borderRadius: 999,
        backgroundColor: 'rgba(12, 14, 24, 0.92)',
        borderWidth: 1.2,
        borderColor: 'rgba(255, 255, 255, 0.16)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.5,
        shadowRadius: 16,
        elevation: 14,
        overflow: 'hidden',
        zIndex: 999,
    },
    classicControlOverlayLeft: {
        position: 'absolute',
        left: 28,
        top: '50%',
        marginTop: -98,
        width: 52,
        paddingHorizontal: 8,
        paddingVertical: 14,
        alignItems: 'center',
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
        shadowOpacity: 0,
        elevation: 0,
        zIndex: 1000,
    },
    classicControlOverlayRight: {
        position: 'absolute',
        right: 28,
        top: '50%',
        marginTop: -98,
        width: 52,
        paddingHorizontal: 8,
        paddingVertical: 14,
        alignItems: 'center',
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderColor: 'transparent',
        shadowOpacity: 0,
        elevation: 0,
        zIndex: 1000,
    },
    classicHudPercent: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
        marginBottom: 9,
        fontVariant: ['tabular-nums'],
        textAlign: 'center',
        textShadowColor: 'rgba(0, 0, 0, 0.90)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 4,
    },
    classicHudTrack: {
        width: 6,
        height: 120,
        borderRadius: 3,
        backgroundColor: 'rgba(255, 255, 255, 0.28)',
        overflow: 'hidden',
        justifyContent: 'flex-end',
    },
    classicHudFill: {
        width: '100%',
        borderRadius: 3,
        backgroundColor: '#FFFFFF',
    },
    classicHudIconWrap: {
        marginTop: 10,
        alignItems: 'center',
        justifyContent: 'center',
        width: 26,
        height: 26,
    },
    quickToastPill: {
        position: 'absolute',
        top: 28,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: 'rgba(14, 16, 26, 0.94)',
        borderRadius: 999,
        borderWidth: 1.2,
        borderColor: 'rgba(255, 255, 255, 0.20)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.5,
        shadowRadius: 16,
        elevation: 16,
        zIndex: 99999,
    },
    quickToastText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    seekHudInner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 8,
        gap: 10,
    },
    seekHudTextWrap: {
        alignItems: 'center',
    },
    seekHudTime: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    seekHudDelta: {
        color: '#38BDF8',
        fontSize: 12,
        fontWeight: '600',
        marginTop: 1,
    },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 12 },
    modalCard: {
        width: '100%',
        maxWidth: 580,
        maxHeight: '85%',
        flexShrink: 1,
        borderRadius: 20,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(14, 15, 22, 0.96)',
        paddingHorizontal: 20,
        paddingVertical: 18,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.08)',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.6,
        shadowRadius: 24,
        elevation: 10,
    },
    modalTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 4, letterSpacing: 0.2 },
    modalHeaderBar: { width: 44, height: 3, borderRadius: 999, backgroundColor: '#3B82F6', marginBottom: 12 },
    chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 6 },
    externalSubRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
    externalSubBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 10,
        paddingHorizontal: 14,
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: 'rgba(59, 130, 246, 0.30)',
    },
    externalSubBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
    externalSubName: { color: '#9DB6CC', fontSize: 11, marginTop: 6, fontStyle: 'italic' },
    modalSectionHeader: { color: '#9DB6CC', fontSize: 11, fontWeight: '600', marginTop: 14, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
    optionRow: { marginBottom: 14, paddingBottom: 12 },
    optionHeader: { marginBottom: 8 },
    optionTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
    optionSubtitle: { color: '#9DB6CC', fontSize: 11, marginTop: 2 },
    optionActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chipButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        borderCurve: 'continuous',
        paddingHorizontal: 14,
        paddingVertical: 8,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    chipButtonAccent: { backgroundColor: '#3B82F6', borderColor: '#3B82F6' },
    chipLabel: { color: '#fff', fontSize: 12, fontWeight: '600' },
    chipLabelAccent: { color: '#FFFFFF' },
    closeSettingsBtn: { alignSelf: 'center', marginTop: 6, paddingHorizontal: 32, paddingVertical: 12, borderRadius: 999, borderCurve: 'continuous', backgroundColor: '#3B82F6' },
    closeSettingsText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
    trackButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        borderCurve: 'continuous',
        marginBottom: 8,
        backgroundColor: 'rgba(255, 255, 255, 0.04)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.04)',
    },
    trackButtonActive: {
        backgroundColor: 'rgba(139, 92, 246, 0.16)',
        borderWidth: 1,
        borderColor: '#8B5CF6',
    },
    trackButtonText: { color: '#fff', fontSize: 15, fontWeight: '600', marginLeft: 12 },
    trackButtonTextActive: { color: '#C4B5FD', fontWeight: '700' },
    fileSizeText: { color: '#9DB6CC', fontSize: 12, marginTop: 2 },
    fileSizeTextActive: { color: '#38BDF8' },
    modalDescription: { color: '#9DB6CC', fontSize: 13, lineHeight: 18, marginBottom: 12 },
    noTracksText: { color: '#9DB6CC', fontSize: 13, textAlign: 'center', marginVertical: 24, fontWeight: '500' },
    nextEpisodeCard: {
        position: 'absolute',
        right: 20,
        width: 290,
        maxWidth: '82%',
        backgroundColor: 'rgba(14, 18, 30, 0.94)',
        borderRadius: 16,
        borderWidth: 1.2,
        borderColor: 'rgba(255, 255, 255, 0.16)',
        padding: 12,
        elevation: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.55,
        shadowRadius: 14,
        zIndex: 100,
    },
    nextEpisodeCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    nextEpisodeTagRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    nextEpisodeTagText: {
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.4,
        textTransform: 'uppercase',
    },
    nextEpisodeCloseBtn: {
        padding: 2,
    },
    nextEpisodeBodyRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
    },
    nextEpisodeThumbnail: {
        width: 68,
        height: 42,
        borderRadius: 6,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
    },
    nextEpisodeThumbPlaceholder: {
        width: 68,
        height: 42,
        borderRadius: 6,
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    nextEpisodeInfoCol: {
        flex: 1,
        justifyContent: 'center',
    },
    nextEpisodeTitleText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    nextEpisodeStatusText: {
        color: 'rgba(255, 255, 255, 0.65)',
        fontSize: 11.5,
        marginTop: 2,
        fontWeight: '500',
    },
    nextEpisodePlayBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 7.5,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderCurve: 'continuous',
        elevation: 4,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.4,
        shadowRadius: 6,
    },
    nextEpisodePlayBtnText: {
        color: '#FFFFFF',
        fontSize: 12.5,
        fontWeight: '700',
        letterSpacing: 0.3,
    },
    nextEpisodeProgressTrack: {
        height: 3,
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
        borderRadius: 1.5,
        marginTop: 8,
        overflow: 'hidden',
    },
    nextEpisodeProgressFill: {
        height: '100%',
        borderRadius: 1.5,
    },
    // Persistent loading banner shown while playTargetEpisode() is running
    resolvingNextEpBanner: {
        position: 'absolute',
        bottom: 36,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(10, 10, 20, 0.88)',
        paddingHorizontal: 20,
        paddingVertical: 10,
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: 'rgba(59, 130, 246, 0.40)',
        elevation: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.5,
        shadowRadius: 8,
        zIndex: 200,
    },
    resolvingNextEpBannerText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
        letterSpacing: 0.2,
    },
    autoNextBanner: {
        position: 'absolute',
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: 'rgba(10, 10, 20, 0.88)',
        paddingHorizontal: 16,
        paddingVertical: 9,
        borderRadius: 999,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: 'rgba(59, 130, 246, 0.40)',
        elevation: 12,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.5,
        shadowRadius: 8,
        zIndex: 200,
    },
    autoNextBannerText: {
        color: '#FFFFFF',
        fontSize: 13.5,
        fontWeight: '600',
        letterSpacing: 0.2,
    },
    autoNextCancelBtn: {
        backgroundColor: 'rgba(255, 255, 255, 0.10)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.18)',
        borderRadius: 999,
        borderCurve: 'continuous',
        paddingHorizontal: 12,
        paddingVertical: 4,
    },
    autoNextCancelText: {
        color: 'rgba(255, 255, 255, 0.85)',
        fontSize: 12,
        fontWeight: '600',
    },
    loadingEpBadge: {
        backgroundColor: 'rgba(139, 92, 246, 0.18)',
        borderWidth: 1,
        borderColor: 'rgba(139, 92, 246, 0.38)',
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 999,
        borderCurve: 'continuous',
        marginBottom: 14,
    },
    loadingEpBadgeText: {
        color: '#C4B5FD',
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.5,
    },
    loadingFeedbackBox: {
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 18,
    },
    loadingProgressBarTrack: {
        width: 220,
        height: 4,
        borderRadius: 999,
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
        overflow: 'hidden',
    },
    loadingProgressBarFill: {
        height: 4,
        borderRadius: 999,
        backgroundColor: '#3B82F6',
    },
    loadingStatusText: {
        color: 'rgba(255, 255, 255, 0.75)',
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.3,
        marginTop: 10,
    },
    skipIntroBtn: {
        position: 'absolute',
        bottom: 90,
        left: 24,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(10, 12, 20, 0.75)',
        borderColor: 'rgba(255, 255, 255, 0.18)',
        borderWidth: 1,
        borderRadius: 999,
        borderCurve: 'continuous',
        paddingVertical: 9,
        paddingHorizontal: 18,
        gap: 8,
        zIndex: 55,
        elevation: 8,
    },
    skipIntroText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    episodeSidebarHandle: {
        position: 'absolute',
        right: 0,
        top: '48%',
        transform: [{ translateY: -24 }],
        backgroundColor: 'rgba(14, 14, 18, 0.88)',
        borderColor: 'rgba(255, 255, 255, 0.12)',
        borderWidth: 1,
        borderRightWidth: 0,
        borderTopLeftRadius: 14,
        borderBottomLeftRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 60,
        elevation: 10,
    },
    episodeThumbWrapper: {
        width: 66,
        height: 42,
        borderRadius: 6,
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 10,
        overflow: 'hidden',
        position: 'relative',
    },
    episodeThumb: {
        width: '100%',
        height: '100%',
        borderRadius: 10,
        borderCurve: 'continuous',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    episodeThumbPill: {
        position: 'absolute',
        bottom: 3,
        right: 3,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 999,
        borderCurve: 'continuous',
    },
    episodeThumbPillText: {
        color: '#FFFFFF',
        fontSize: 9,
        fontWeight: '700',
    },
});
