/**
 * Pure helpers & constants for PlayerScreen (extracted verbatim, no behavior change).
 * Kept free of React so they can be unit-tested directly.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';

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

export {
    CONTROL_HIDE_MS,
    SEEK_STEP_S,
    DOUBLE_TAP_DELAY_MS,
    DOUBLE_TAP_WINDOW_MS,
    INDICATOR_HIDE_MS,
    SPEED_OPTIONS,
    TV_PROGRESS_THROTTLE_MS,
    MOBILE_PROGRESS_THROTTLE_MS,
    BUFFERING_DEBOUNCE_MS,
    TV_INTERACTION_DEBOUNCE_MS,
    QUALITY_OPTIONS,
    CONTENT_FIT_MODES,
    CONTENT_FIT_LABELS,
    EXTERNAL_PLAYER_PACKAGES,
    ERROR_DEBOUNCE_INITIAL_MS,
    ERROR_DEBOUNCE_MIDPLAY_MS,
    MIN_OVERLAY_DISPLAY_MS,
    DEFAULT_VLC_USER_AGENT,
    TV_VLC_OPTIONS,
    MOBILE_VLC_OPTIONS,
    buildVlcInitOptions,
    parseDurationSeconds,
    clamp,
    cleanTitle,
    extractQualityFromText,
    formatTime,
    extractLangCode,
    formatBytes,
    setFileIdxInUrl,
    LOCAL_GATEWAY_HOST_PATTERN,
    GATEWAY_URL_PATTERN,
    safeParseUrl,
    getGatewaySessionFromUrl,
    pauseGatewaySession,
    resumeGatewaySession,
    destroyGatewaySession,
    isLocalGatewayStreamUrl,
    GATEWAY_HOST_KEY,
    EMBEDDED_GATEWAY_HOST,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
    findTorrentFileForEpisode,
    normalizeGatewayHost,
    resolvePlayableUrl,
};
