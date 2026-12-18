/**
 * Pure helpers & constants for PlayerScreen (extracted verbatim, no behavior change).
 * Kept free of React so they can be unit-tested directly.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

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
const BUFFERING_DEBOUNCE_MS = 1500;
const SEEK_COALESCE_DEBOUNCE_MS = 180;
const SEEK_BUFFER_GRACE_MS = 1200;
const SEEK_SETTLE_TIMEOUT_MS = 5000;
const POST_SEEK_STALL_COOLDOWN_MS = 12000;
const PROGRESS_LIVENESS_WINDOW_MS = 1400;
const MINOR_BUFFER_DIP_THRESHOLD = 90;
const PLAYBACK_RETRY_RESET_MS = 60000;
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

// After the cinematic overlay fades out, VLC often still reports bufferRate < 100
// for another 1–3s while the video decoder warms up. Suppress the mid-play spinner
// during this window so users never see "title loading → round spinner → video".
const MIDPLAY_SPINNER_GRACE_MS = 2500;

// Default UA used when a stream does not carry its own User-Agent header.
const DEFAULT_VLC_USER_AGENT =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

// TV: skip the NDK mediacodec path - it is often blocklisted on Android TV
// devices and causes VLC to stall silently in decoder init, never firing
// onProgress. Use the JNI path + avcodec SW fallback which is universally
// available on TV SoCs. Remote streams use 5000ms network caching so minor CDN
// jitter never empties the read-ahead buffer while keeping start & seek recovery
// responsive. Aggressive frame-skipping / clock-jitter flags are omitted so
// variable-bitrate streams and seeks never drop keyframes.
const TV_VLC_OPTIONS = [
    '--codec=mediacodec_jni,avcodec,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// Mobile: High-efficiency hardware decoding via mediacodec_jni with ndk and avcodec fallback.
// Remote streams use 5000ms network caching; loopback proxy streams use lighter caching
// (2500-3500ms) since LocalStreamProxyModule already maintains a native read-ahead queue,
// and local gateway streams tune caching to 3000-3500ms for responsive HTTP Range seeks.
const MOBILE_VLC_OPTIONS = [
    '--codec=mediacodec_jni,mediacodec_ndk,all',
    '--network-caching=5000',
    '--live-caching=5000',
    '--file-caching=3000',
    '--prefetch-buffer-size=16384',
    '--prefetch-read-size=1048576',
    '--input-fast-seek',
];

// react-native-vlc-media-player has no `headers` passthrough, so per-stream HTTP
// headers must be injected as libVLC init options. Scraper providers commonly
// gate their CDNs on Referer/User-Agent and return 403 without them.
const buildVlcInitOptions = (headers, isNetwork = true, extra = null) => {
    const h = headers && typeof headers === 'object' ? headers : {};
    const pick = (...names) => {
        for (const name of names) {
            const key = Object.keys(h).find(k => k.toLowerCase() === name);
            if (key && h[key]) return String(h[key]);
        }
        return '';
    };

    const isLocalProxy = Boolean(
        extra && typeof extra === 'object' && extra.isLocalProxy
    );
    const isLocalhost = Boolean(
        extra && typeof extra === 'object' ? (extra.isLocalhost || isLocalProxy) : extra
    );
    const referer = pick('referer', 'referrer');
    const userAgent = pick('user-agent', 'useragent') || DEFAULT_VLC_USER_AGENT;
    const cookie = pick('cookie');

    const base = [...(Platform.isTV ? TV_VLC_OPTIONS : MOBILE_VLC_OPTIONS)];
    const loopbackNetworkCaching = Platform.isTV ? '4500' : '4000';
    const loopbackFileCaching = Platform.isTV ? '2500' : '2000';
    const loopbackPrefetchBuffer = '16384';
    const loopbackPrefetchRead = '1048576';

    const options = isLocalhost
        ? base.map((opt) => {
            if (opt.startsWith('--network-caching=')) {
                return `--network-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--live-caching=')) {
                return `--live-caching=${loopbackNetworkCaching}`;
            }
            if (opt.startsWith('--file-caching=')) {
                return `--file-caching=${loopbackFileCaching}`;
            }
            if (opt.startsWith('--prefetch-buffer-size=')) {
                return `--prefetch-buffer-size=${loopbackPrefetchBuffer}`;
            }
            if (opt.startsWith('--prefetch-read-size=')) {
                return `--prefetch-read-size=${loopbackPrefetchRead}`;
            }
            return opt;
        })
        : base;

    if (isNetwork) {
        options.push('--http-reconnect');
        options.push('--adaptive-logic=nearoptimal');
        // Native LocalStreamProxyModule injects upstream headers directly; avoid
        // sending external Referer/Cookie/User-Agent flags to loopback.
        if (!isLocalProxy) {
            if (referer) {
                options.push('--http-referrer=' + referer);
            }
            options.push('--http-user-agent=' + userAgent);
            if (cookie) {
                options.push('--http-cookies=' + cookie);
                options.push('--http-forward-cookies');
            }
        }
    }

    return options;
};

// --- Duration & String Helpers --------------------------------------------------
const parseDurationSeconds = (val, options = false) => {
    if (!val) return 0;
    const durationIsMinutes = typeof options === 'boolean' ? options : Boolean(options?.durationIsMinutes);
    if (typeof val === 'number') {
        if (!Number.isFinite(val) || val <= 0) return 0;
        if (val > 100000) return Math.round(val / 1000); // ms -> s
        if (durationIsMinutes) return Math.round(val * 60); // minutes -> s
        return Math.round(val);
    }
    const str = String(val).trim();
    if (!str) return 0;
    // Handle explicit millisecond strings first so "5000 ms" never matches "m" (minutes)
    const matchMs = str.match(/^(\d+\.\d+|\d+)\s*(?:ms|msecs?|milliseconds?)\b/i);
    if (matchMs) {
        const msVal = Number(matchMs[1]);
        return Number.isFinite(msVal) && msVal > 0 ? Math.round(msVal / 1000) : 0;
    }
    // Match "1h 45m", "1.5h", "45.5m", "1 hr 45 min", "2h", "1h30m", "1m 30s"
    const matchH = str.match(/(?:^|[^\d.])(\d+\.\d+|\d+)\s*(?:h|hr|hrs|hours?)\b/i);
    const matchM = str.match(/(?:^|[^\d.])(\d+\.\d+|\d+)\s*(?:m|min|mins|minutes?)\b/i);
    const matchS = str.match(/(?:^|[^\d.])(\d+\.\d+|\d+)\s*(?:s|sec|secs|seconds?)\b/i);
    if (matchH || matchM || matchS) {
        const hours = matchH ? Number(matchH[1]) : 0;
        const mins = matchM ? Number(matchM[1]) : 0;
        const secs = matchS ? Number(matchS[1]) : 0;
        const total = Math.round((hours * 3600) + (mins * 60) + secs);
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
    const matchMin = str.match(/\s*(?:min|mins|minutes?|m)$/i);
    if (matchMin) {
        const numPart = Number(str.slice(0, matchMin.index).trim());
        if (Number.isFinite(numPart) && numPart > 0) {
            return Math.round(numPart * 60);
        }
    }
    const matchSec = str.match(/\s*(?:s|sec|secs|seconds?)$/i);
    if (matchSec) {
        const numPart = Number(str.slice(0, matchSec.index).trim());
        if (Number.isFinite(numPart) && numPart > 0) {
            return Math.round(numPart);
        }
    }
    const num = Number(str);
    if (!isNaN(num) && num > 0) {
        if (num > 100000) return Math.round(num / 1000);
        if (durationIsMinutes) return Math.round(num * 60);
        return Math.round(num);
    }
    return 0;
};

// --- Helpers -------------------------------------------------------------------
const clamp = (val, min, max) => Math.min(max, Math.max(min, val));

const extractBaseMediaId = (id) => {
    if (id === undefined || id === null) return id;
    const str = String(id).trim();
    if (!str) return str;
    const imdbEpisodeMatch = str.match(/^(tt\d+):\d+:\d+$/i);
    if (imdbEpisodeMatch) return imdbEpisodeMatch[1];
    const prefixedEpisodeMatch = str.match(/^([a-z][a-z0-9_-]*:[^:]+):\d+:\d+$/i);
    if (prefixedEpisodeMatch) return prefixedEpisodeMatch[1];
    if (/^(tt\d+):/i.test(str)) {
        return str.split(':')[0];
    }
    return str;
};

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
    if (bytes == null) return '0 B';
    if (typeof bytes === 'string') {
        const trimmed = bytes.trim();
        if (!trimmed || trimmed === '?' || /^nan/i.test(trimmed)) return '0 B';
        if (/[a-z]/i.test(trimmed)) return trimmed;
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed <= 0) return '0 B';
        bytes = parsed;
    }
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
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

const LOCAL_GATEWAY_HOST_PATTERN = /^(127\.0\.0\.1|localhost|\[?::1\]?)$/i;
// Pattern to quickly detect if a URL points to the local torrent gateway.
const GATEWAY_URL_PATTERN = /^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i;
const splitAuthorityHostPort = (authority) => {
    if (!authority || typeof authority !== 'string') return { hostname: '', port: '' };
    if (authority.startsWith('[')) {
        const closeBracket = authority.indexOf(']');
        if (closeBracket > 0) {
            const hostname = authority.slice(0, closeBracket + 1);
            const rest = authority.slice(closeBracket + 1);
            const port = rest.startsWith(':') && /^\d+$/.test(rest.slice(1)) ? rest.slice(1) : '';
            return { hostname, port };
        }
    }
    const colonIdx = authority.lastIndexOf(':');
    if (colonIdx > -1) {
        const maybePort = authority.slice(colonIdx + 1);
        if (/^\d+$/.test(maybePort)) {
            return { hostname: authority.slice(0, colonIdx), port: maybePort };
        }
    }
    return { hostname: authority, port: '' };
};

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
        const authority = (m && m[2]) || '';
        const origin = m ? (m[1] + '//' + authority) : '';
        const { hostname, port } = splitAuthorityHostPort(authority);
        const queryMatch = raw.split('?')[1] || '';
        const params = new Map();
        if (queryMatch) {
            const qs = queryMatch.split('#')[0];
            qs.split('&').forEach((pair) => {
                const [k, v] = pair.split('=');
                if (k) params.set(decodeURIComponent(k), decodeURIComponent(v || ''));
            });
        }
        return { href: raw, origin, hostname, protocol: (m && m[1]) || '', port, searchParams: params };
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

const destroyGatewaySessionAsync = async (rawUrl, timeoutMs = 800) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) return false;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => {
        try { controller.abort(); } catch (_) { }
    }, timeoutMs) : null;
    try {
        const res = await fetch(
            session.origin + '/api/destroy?infoHash=' + encodeURIComponent(session.infoHash),
            controller ? { signal: controller.signal } : undefined
        );
        return Boolean(res && res.ok);
    } catch (_) {
        return false;
    } finally {
        if (timer) clearTimeout(timer);
    }
};

const destroyGatewaySession = (rawUrl) => {
    destroyGatewaySessionAsync(rawUrl).catch(() => { });
};

const isSameGatewayTorrentSession = (urlA, urlB) => {
    const a = getGatewaySessionFromUrl(urlA);
    const b = getGatewaySessionFromUrl(urlB);
    return Boolean(a && b && a.infoHash && a.infoHash === b.infoHash);
};

const isLocalGatewayStreamUrl = (rawUrl) => Boolean(getGatewaySessionFromUrl(rawUrl));

const isLoopbackStreamUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    if (GATEWAY_URL_PATTERN.test(rawUrl)) return true;
    const parsed = safeParseUrl(rawUrl);
    return Boolean(parsed && LOCAL_GATEWAY_HOST_PATTERN.test(parsed.hostname));
};

/**
 * Ensures the local torrent gateway is reachable, pre-warms the target torrent
 * session, waits until torrent metadata is ready (when `/api/status` exposes a
 * boolean `ready` flag), and resolves the target episode's `fileIdx` for
 * multi-file season packs when missing or pointing to a non-video entry.
 */
const prepareGatewayTorrentStream = async (
    rawUrl,
    {
        prewarmUrl = null,
        season = null,
        episode = null,
        signal = null,
        timeoutMs = 12000,
        zeroPeerTimeoutMs = 0,
        pollIntervalMs = 250,
    } = {}
) => {
    const session = getGatewaySessionFromUrl(rawUrl);
    if (!session) {
        return { ok: true, ready: true, url: rawUrl, infoHash: null, fileIdx: null };
    }
    if (signal?.aborted) {
        return { ok: false, ready: false, url: rawUrl, reason: 'aborted', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }

    const fetchWithTimeout = async (targetUrl, reqTimeoutMs = 2500) => {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        let onParentAbort = null;
        if (signal && ctrl) {
            if (signal.aborted) ctrl.abort();
            onParentAbort = () => {
                try { ctrl.abort(); } catch (_) {}
            };
            signal.addEventListener?.('abort', onParentAbort, { once: true });
        }
        const timer = ctrl ? setTimeout(() => {
            try { ctrl.abort(); } catch (_) {}
        }, reqTimeoutMs) : null;
        try {
            return await fetch(targetUrl, ctrl ? { signal: ctrl.signal } : undefined);
        } finally {
            if (timer) clearTimeout(timer);
            if (signal && onParentAbort) {
                signal.removeEventListener?.('abort', onParentAbort);
            }
        }
    };

    // 1. Verify the local gateway HTTP server is healthy (and restart polling if needed).
    let healthOk = false;
    try {
        const hRes = await fetchWithTimeout(`${session.origin}/api/health`, 2000);
        healthOk = Boolean(hRes && hRes.ok);
    } catch (_) {
        healthOk = false;
    }

    if (!healthOk && !signal?.aborted) {
        try {
            const { verifyAndRestartPolling, waitForGatewayReady } = require('../../utils/GatewayReady');
            await verifyAndRestartPolling();
            healthOk = Boolean(await waitForGatewayReady(Math.min(10000, timeoutMs)));
        } catch (_) {
            healthOk = false;
        }
        if (!healthOk && !signal?.aborted) {
            try {
                const hRes2 = await fetchWithTimeout(`${session.origin}/api/health`, 2000);
                healthOk = Boolean(hRes2 && hRes2.ok);
            } catch (_) {
                healthOk = false;
            }
        }
    }

    if (signal?.aborted) {
        return { ok: false, ready: false, url: rawUrl, reason: 'aborted', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }
    if (!healthOk) {
        return { ok: false, ready: false, url: rawUrl, reason: 'gateway-offline', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }

    // 2. Pre-warm the torrent session AFTER previous teardown.
    const effectivePrewarmUrl = prewarmUrl || rawUrl.replace('/api/stream?', '/api/prewarm?');
    try {
        await fetchWithTimeout(effectivePrewarmUrl, 3000);
    } catch (_) {}

    if (signal?.aborted) {
        return { ok: false, ready: false, url: rawUrl, reason: 'aborted', infoHash: session.infoHash, fileIdx: session.fileIdx };
    }

    // 3. Poll /api/status until torrent metadata is ready (when gateway reports boolean `ready`).
    const pollStartedAt = Date.now();
    const deadline = pollStartedAt + timeoutMs;
    const statusUrl = `${session.origin}/api/status?infoHash=${encodeURIComponent(session.infoHash)}`;
    let notFoundCount = 0;

    while (!signal?.aborted) {
        try {
            const stRes = await fetchWithTimeout(statusUrl, 2500);
            if (stRes && stRes.ok) {
                const data = await stRes.json().catch(() => null);
                if (data && typeof data.ready === 'boolean') {
                    if (data.ready) {
                        let finalUrl = rawUrl;
                        let finalFileIdx = session.fileIdx;
                        if (Array.isArray(data.files) && data.files.length > 1) {
                            const parsedIdx = finalFileIdx !== null && finalFileIdx !== undefined && String(finalFileIdx).trim() !== ''
                                ? Number(finalFileIdx)
                                : NaN;
                            const chosenFile = Number.isInteger(parsedIdx) && parsedIdx >= 0 && parsedIdx < data.files.length
                                ? data.files[parsedIdx]
                                : null;
                            const chosenName = String(chosenFile?.name || '').toLowerCase();
                            const needsResolution = !chosenFile || !/\.(mkv|mp4|avi|webm|mov|m4v|ts)$/i.test(chosenName) || chosenName.includes('sample');
                            if (needsResolution && season !== null && episode !== null) {
                                const matchedIdx = findTorrentFileForEpisode(data.files, season, episode);
                                if (matchedIdx !== -1) {
                                    finalFileIdx = String(matchedIdx);
                                    finalUrl = setFileIdxInUrl(rawUrl, matchedIdx);
                                }
                            }
                        }
                        return {
                            ok: true,
                            ready: true,
                            url: finalUrl,
                            infoHash: session.infoHash,
                            fileIdx: finalFileIdx,
                            files: data.files || [],
                            numPeers: typeof data.numPeers === 'number' ? data.numPeers : 0,
                        };
                    }
                    if (
                        zeroPeerTimeoutMs > 0 &&
                        (Date.now() - pollStartedAt) >= zeroPeerTimeoutMs &&
                        (Number(data.numPeers) || 0) === 0
                    ) {
                        return { ok: false, ready: false, url: rawUrl, reason: 'no-peers-timeout', infoHash: session.infoHash, fileIdx: session.fileIdx };
                    }
                    if (data.status === 'not-found') {
                        notFoundCount += 1;
                        if (notFoundCount >= 4) {
                            return { ok: false, ready: false, url: rawUrl, reason: 'not-found', infoHash: session.infoHash, fileIdx: session.fileIdx };
                        }
                    }
                } else {
                    // Minimal / mock response without explicit `ready` boolean — treat gateway as ready.
                    return { ok: true, ready: true, url: rawUrl, infoHash: session.infoHash, fileIdx: session.fileIdx };
                }
            } else if (stRes && stRes.status === 404) {
                notFoundCount += 1;
                if (notFoundCount >= 6) {
                    return { ok: false, ready: false, url: rawUrl, reason: 'not-found', infoHash: session.infoHash, fileIdx: session.fileIdx };
                }
            }
        } catch (_) {
            // Transient error while polling — retry until deadline unless aborted.
        }

        if (Date.now() >= deadline) {
            return { ok: false, ready: false, url: rawUrl, reason: 'metadata-timeout', infoHash: session.infoHash, fileIdx: session.fileIdx };
        }

        await new Promise((resolve) => {
            if (signal?.aborted) {
                resolve();
                return;
            }
            let timer = null;
            const onAbort = () => {
                if (timer) clearTimeout(timer);
                resolve();
            };
            timer = setTimeout(() => {
                signal?.removeEventListener?.('abort', onAbort);
                resolve();
            }, pollIntervalMs);
            signal?.addEventListener?.('abort', onAbort, { once: true });
        });
    }

    return { ok: false, ready: false, url: rawUrl, reason: 'aborted', infoHash: session.infoHash, fileIdx: session.fileIdx };
};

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
        const { hostname: host, port: rawPort } = splitAuthorityHostPort(cleaned);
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
    const formattedHost = target.host.includes(':') && !target.host.startsWith('[')
        ? `[${target.host}]`
        : target.host;
    return `http://${formattedHost}:${target.port}/api/stream?${queryParts.join('&')}`;
};

const findTorrentFileForEpisode = (files, seasonNum, episodeNum) => {
    if (!Array.isArray(files) || files.length === 0) return -1;
    const sNum = Number(seasonNum);
    const eNum = Number(episodeNum);
    if (!Number.isFinite(eNum) || eNum < 0) return -1;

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

    // Note: JS `\b` treats `_` as a word character, so use `(?:$|[^a-z0-9])`
    // boundaries to match filenames like `Show_S01E02_1080p.mkv` or `Ep02_720p.mkv`,
    // and `0*` to handle multi-zero anime padding like `E002`.
    // 1. Precise match: S01E02, S001E002, S1E2, 1x02, or S01 - E02
    if (Number.isFinite(sNum) && sNum >= 0) {
        const seRegex = new RegExp(`(?:s0*${sNum}[._\\s-]*e0*${eNum}|(?:^|[^a-z0-9])0*${sNum}x0*${eNum})(?:$|[^a-z0-9])`, 'i');
        const seMatch = validVideoFiles.find(({ file }) => seRegex.test(file.name));
        if (seMatch) return seMatch.originalIdx;
    }

    // 2. Explicit episode marker: E02, E002, EP02, Episode 02, Ep. 02
    const epRegex = new RegExp(`(?:^|[^a-z0-9])(?:ep?\\.?|episode|part)[._\\s-]*0*${eNum}(?:$|[^a-z0-9])`, 'i');
    let match = validVideoFiles.find(({ file }) => epRegex.test(file.name));
    if (match) return match.originalIdx;

    // 3. Isolated episode number, e.g. " - 02 ", " - 002 ", "[02]", ".02.", "_02_"
    const isolatedRegex = new RegExp(`(?:^|[._\\s\\[( -])0*${eNum}(?:$|[._\\s\\]) -])`, 'i');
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
        const parsed = safeParseUrl(rawUrl);
        if (!parsed || !LOCAL_GATEWAY_HOST_PATTERN.test(parsed.hostname)) {
            return rawUrl;
        }
        const storedHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        const target = parseGatewayTarget(storedHost || '');
        if (target && target.host) {
            const formattedHost = target.host.includes(':') && !target.host.startsWith('[')
                ? `[${target.host}]`
                : target.host;
            const hasExplicitPort = /:(\d+)$/.test(normalizeGatewayHost(storedHost || ''));
            const nextAuthority = hasExplicitPort
                ? `${formattedHost}:${target.port}`
                : `${formattedHost}${parsed.port ? `:${parsed.port}` : ''}`;
            return rawUrl.replace(/^(https?:\/\/)([^/?#]+)/i, `$1${nextAuthority}`);
        }
        // Gateway binds loopback only (127.0.0.1); never rewrite loopback URLs to
        // the device's Wi-Fi LAN IP when @adm_gateway_host_v1 is unset.
        return rawUrl;
    } catch (_) { return rawUrl; }
};

/**
 * Evaluates whether a VLC progress tick proves the player has landed on (or
 * past the stale pre-seek window of) the requested seek target. Accepts
 * preceding GOP keyframes on forward seeks so `isSeekingRef` releases promptly
 * instead of stalling progress and buffering dismissal for seconds.
 */
const evaluateSeekArrival = ({
    currentTime,
    targetTime,
    startTime = 0,
    elapsedSinceSeekMs = 0,
    playbackRate = 1,
}) => {
    const ct = Number(currentTime);
    const target = Number(targetTime);
    const start = Number(startTime) || 0;
    if (!Number.isFinite(ct) || !Number.isFinite(target)) {
        return { arrived: false, reason: 'invalid-time' };
    }

    const diff = Math.abs(ct - target);
    if (diff <= 1.5) {
        return { arrived: true, reason: 'within-tolerance' };
    }

    const elapsedSec = Math.max(0, Number(elapsedSinceSeekMs) || 0) / 1000;
    const rate = Number.isFinite(Number(playbackRate)) && Number(playbackRate) > 0 ? Number(playbackRate) : 1;
    // Normal unseeked playback advances roughly at playbackRate * elapsedSec from `start`.
    // Reject settling on slow network seeks when forward movement only reflects unseeked drift.
    const exceededLinearPlayback = ct < start - 2.0 || (ct - start) > (elapsedSec * rate + 0.8);

    const delta = target - start;
    if (delta >= 0) {
        if (target > 0 && ct >= target - 0.5) {
            return { arrived: true, reason: 'reached-forward-target' };
        }
        // On forward seeks (e.g. +10s), libVLC commonly snaps to the nearest
        // preceding GOP keyframe 2-5s before `target`. Once `ct` jumps ahead
        // of `start` into the target keyframe neighborhood (faster than passive
        // linear playback), accept arrival so progress doesn't freeze or snap backward.
        const minJumpFromStart = Math.min(3.5, Math.max(1.5, delta * 0.45));
        const maxKeyframeUndershoot = Math.min(6.0, Math.max(1.5, delta * 0.55));
        if (
            delta >= 3 &&
            ct >= start + minJumpFromStart &&
            ct <= target + 2.5 &&
            (target - ct) <= maxKeyframeUndershoot &&
            (delta >= 6 || elapsedSec < 0.9 || exceededLinearPlayback)
        ) {
            return { arrived: true, reason: 'forward-keyframe-snap' };
        }
        const movedTowardForwardTarget = delta <= 30
            ? (ct > start + 2.0 && exceededLinearPlayback)
            : (ct > start + 2.0 && exceededLinearPlayback && (target - ct) <= Math.max(15, delta * 0.5));
        if (elapsedSinceSeekMs >= 700 && movedTowardForwardTarget) {
            return { arrived: true, reason: 'forward-settled' };
        }
        // Fallback safety settle: on short-jump long-GOP encodes (8-10s keyframe spacing),
        // fast-seeking +10s can land before `start` and not cross `ct > start + 2`.
        // Require real position movement (> 2s from start) that is NOT mere unseeked
        // linear playback drift, and proximity toward target on large jumps.
        const hasMovedFromStart = Math.abs(ct - start) > 2.0 && exceededLinearPlayback;
        const withinLargeSeekSettlement = delta <= 30 || (target - ct) <= Math.max(15, delta * 0.5);
        if (elapsedSinceSeekMs >= 1600 && hasMovedFromStart && withinLargeSeekSettlement) {
            return { arrived: true, reason: 'forward-settled' };
        }
        return { arrived: false, reason: 'pending-forward' };
    }

    // Backward / rewind seek: VLC lands at or just before target keyframe.
    if (ct <= target + 1.5) {
        return { arrived: true, reason: 'reached-backward-target' };
    }
    const absDelta = start - target;
    if (
        absDelta >= 4 &&
        ct <= start - Math.min(3.0, absDelta * 0.45) &&
        (ct - target) <= 4.0
    ) {
        return { arrived: true, reason: 'backward-keyframe-snap' };
    }
    // SEEK FIX (rewind late-response): settle after 700ms only when position actually
    // moved backward toward target (and near target for large rewinds).
    const movedTowardBackwardTarget = absDelta <= 30
        ? ct < start - 2.0
        : (ct < start - 2.0 && (ct - target) <= Math.max(15, absDelta * 0.5));
    if (elapsedSinceSeekMs >= 700 && movedTowardBackwardTarget) {
        return { arrived: true, reason: 'backward-settled' };
    }
    const hasRewoundFromStart = ct < start - 2.0;
    const withinLargeRewindSettlement = absDelta <= 30 || (ct - target) <= Math.max(15, absDelta * 0.5);
    if (elapsedSinceSeekMs >= 1600 && hasRewoundFromStart && withinLargeRewindSettlement) {
        return { arrived: true, reason: 'backward-settled' };
    }
    return { arrived: false, reason: 'pending-backward' };
};

/**
 * Determines whether the delayed mid-play buffering spinner should appear.
 * Suppresses spinner when progress ticks are actively advancing (audio+video
 * playing) or during the brief post-seek cache refill window.
 */
const shouldShowMidPlayBuffering = ({
    overlayDismissed,
    isBufferingSignal,
    lastBufferRate,
    hasResumeWatchdog,
    isSeeking,
    pendingSeekActive,
    nowMs,
    lastProgressRealTimeMs,
    lastSeekIssuedMs = 0,
    isPlaying = true,
    overlayDismissedAtMs = 0,
    postDismissGraceMs = 0,
}) => {
    if (!isPlaying || !overlayDismissed || !isBufferingSignal || lastBufferRate >= 100) {
        return false;
    }
    if (
        postDismissGraceMs > 0 &&
        overlayDismissedAtMs > 0 &&
        (nowMs - overlayDismissedAtMs) < postDismissGraceMs
    ) {
        return false;
    }
    if (hasResumeWatchdog || pendingSeekActive) {
        return false;
    }
    const sinceProgressMs = Math.max(0, nowMs - (lastProgressRealTimeMs || 0));
    if (sinceProgressMs < PROGRESS_LIVENESS_WINDOW_MS) {
        return false;
    }
    // Ignore minor bufferRate dips (90-99%) while playback was recently active
    // so normal cache-headroom jitter never flickers the mid-play spinner.
    if (lastBufferRate >= MINOR_BUFFER_DIP_THRESHOLD && sinceProgressMs < 2500) {
        return false;
    }
    const sinceSeekMs = lastSeekIssuedMs > 0 ? Math.max(0, nowMs - lastSeekIssuedMs) : Infinity;
    if (isSeeking || sinceSeekMs < PROGRESS_LIVENESS_WINDOW_MS) {
        return false;
    }
    return true;
};

const NO_VLC_RETRY_STATE = Object.freeze({
    streamKey: null,
    loadedAt: null,
    retried: false,
});

const markVlcStreamLoaded = (state, streamKey, nowMs) => {
    const base = state && state.streamKey === streamKey
        ? state
        : { ...NO_VLC_RETRY_STATE, streamKey };
    return {
        ...base,
        loadedAt: base.loadedAt !== null ? base.loadedAt : nowMs,
    };
};

/**
 * Vega decidePlaybackError discipline for libVLC:
 * Allows a single controlled reload/remount in place for a stream that had
 * loaded, and re-earns that retry only after PLAYBACK_RETRY_RESET_MS (60s)
 * of stable playback so dead streams never remount in an infinite loop.
 */
const decideVlcPlaybackRecovery = (state, streamKey, nowMs) => {
    const current = state && state.streamKey === streamKey
        ? state
        : { ...NO_VLC_RETRY_STATE, streamKey };
    const canRetry =
        current.loadedAt !== null &&
        (!current.retried || (nowMs - current.loadedAt) >= PLAYBACK_RETRY_RESET_MS);
    if (!canRetry) {
        return { action: 'error', state: current };
    }
    return {
        action: 'retry',
        state: {
            streamKey,
            loadedAt: null,
            retried: true,
        },
    };
};

/**
 * Prevents the active playback stall watchdog from firing duplicate seek
 * nudges or remounts while a user seek is still refilling VLC's buffer.
 */
const shouldSuppressStallRecovery = ({
    isMounted,
    overlayDismissed,
    isSeeking,
    pendingSeekActive,
    isDraggingTimeline,
    isResolvingNextEp,
    trimActive,
    isPlaying,
    nowMs,
    lastSeekIssuedMs = 0,
}) => {
    if (
        !isMounted ||
        !overlayDismissed ||
        isSeeking ||
        pendingSeekActive ||
        isDraggingTimeline ||
        isResolvingNextEp ||
        trimActive ||
        !isPlaying
    ) {
        return true;
    }
    if (lastSeekIssuedMs > 0 && (nowMs - lastSeekIssuedMs) < POST_SEEK_STALL_COOLDOWN_MS) {
        return true;
    }
    return false;
};

/**
 * Checks whether a loaded stream can be seeked safely without libVLC
 * restarting unseekable or lengthless download-only links back to 0:00.
 */
const canSeekPlaybackStream = ({
    effectiveDuration = 0,
    nativeDuration = 0,
    isSeekable = true,
    isNetwork = true,
    progressTicks = 0,
    isLocalFile = false,
}) => {
    if (!Number.isFinite(effectiveDuration) || effectiveDuration <= 0) {
        return { canSeek: false, reason: 'unknown-duration' };
    }
    if (isSeekable === false) {
        return { canSeek: false, reason: 'unseekable-stream' };
    }
    if (isNetwork && !isLocalFile && progressTicks >= 4 && (!Number.isFinite(nativeDuration) || nativeDuration <= 0)) {
        return { canSeek: false, reason: 'missing-native-duration' };
    }
    return { canSeek: true, reason: 'seekable' };
};

/**
 * Computes the normalized libVLC seek ratio [0, 1] using VLC's reported
 * container duration when available so metadata runtime mismatches don't skew seeks.
 */
const computeVlcSeekRatio = ({
    targetSec = 0,
    nativeDuration = 0,
    effectiveDuration = 0,
    seq = 0,
    stepEpsilon = 1e-7,
}) => {
    const safeTarget = Number.isFinite(Number(targetSec)) ? Math.max(0, Number(targetSec)) : 0;
    const validNative = Number.isFinite(nativeDuration) && nativeDuration > 0 ? nativeDuration : 0;
    const validEffective = Number.isFinite(effectiveDuration) && effectiveDuration > 0 ? effectiveDuration : 0;
    const useEffectiveOverPartialNative = validNative > 0 && validNative < 300 && validEffective >= 300;
    const baseDur = (validNative > 0 && !useEffectiveOverPartialNative) ? validNative : validEffective;
    if (baseDur <= 0) return 0;
    return clamp(safeTarget / baseDur + (seq % 10) * stepEpsilon, 0, 1);
};

const INITIAL_PROXY_FALLBACK_MS = 2500;

/**
 * Computes the silent initial-connect watchdog timeout before escalating
 * a stalled initial load to recovery/retry.
 */
const getInitialConnectTimeoutMs = ({ isLocalFile = false, isGatewayUrl = false, isTV = false } = {}) => {
    if (isLocalFile) return 6000;
    if (isGatewayUrl) return isTV ? 28000 : 24000;
    return isTV ? 16000 : 12000;
};

/**
 * Returns true only when VLC has been actively attempting to start initial playback
 * with no progress ticks and no active error or switch lock. Receiving container
 * metadata duration (`nativeDuration > 0`) alone does NOT prove playback started,
 * and fallback overlay dismissal (`overlayDismissed`) before frame 1 still keeps
 * the watchdog armed until real progress arrives.
 */
const shouldTriggerInitialConnectTimeout = ({
    showInitialLoad = false,
    overlayDismissed = false,
    isReadyToPlay = false,
    hasUrl = false,
    isPlaying = false,
    hasError = false,
    isResolvingNextEp = false,
    isExiting = false,
    hasReceivedProgress = false,
    progressTicks = 0,
} = {}) => {
    if (!isReadyToPlay || !hasUrl || !isPlaying) return false;
    if (hasError || isResolvingNextEp || isExiting) return false;
    if (hasReceivedProgress || progressTicks > 0) return false;
    if (!showInitialLoad && !overlayDismissed) return false;
    return true;
};

/**
 * Evaluates whether a stalled mid-play state should wait for active buffer refill
 * or escalate immediately to a full VLC remount, enforcing a hard wall-clock
 * ceiling from when progress last moved so oscillating bufferRate events cannot
 * postpone recovery indefinitely.
 */
const evaluateStallRecoveryAction = ({
    forceFullRemount = false,
    isLocalFile = false,
    isTV = false,
    nowMs = Date.now(),
    lastProgressRealTimeMs = 0,
    lastSeekIssuedMs = 0,
    lastBufferEventMs = 0,
    lastBufferRate = 100,
} = {}) => {
    const stallRecoveryThresholdMs = isLocalFile ? 6000 : (isTV ? 20000 : 16000);
    const maxTotalStallMs = isLocalFile ? 8000 : (isTV ? 28000 : 22000);
    const baselineProgressMs = Math.max(lastProgressRealTimeMs || 0, lastSeekIssuedMs || 0);
    const sinceProgressMs = Math.max(0, nowMs - baselineProgressMs);
    const effectiveBufferMs = lastBufferEventMs > 0 ? lastBufferEventMs : baselineProgressMs;
    const sinceBufferMs = Math.max(0, nowMs - effectiveBufferMs);

    if (forceFullRemount || sinceProgressMs >= maxTotalStallMs) {
        return {
            action: 'remount',
            waitMs: 0,
            sinceProgressMs,
            sinceBufferMs,
            stallRecoveryThresholdMs,
            maxTotalStallMs,
        };
    }

    const bufferActivelyRefilling = lastBufferRate < 100 && sinceBufferMs < stallRecoveryThresholdMs;
    if (bufferActivelyRefilling || sinceProgressMs < stallRecoveryThresholdMs || sinceBufferMs < stallRecoveryThresholdMs) {
        const remainingProgressMs = Math.max(0, stallRecoveryThresholdMs - sinceProgressMs);
        const remainingBufferMs = Math.max(0, stallRecoveryThresholdMs - sinceBufferMs);
        const remainingTotalMs = Math.max(500, maxTotalStallMs - sinceProgressMs);
        const waitMs = Math.min(
            remainingTotalMs,
            Math.max(2500, Math.min(stallRecoveryThresholdMs, Math.max(remainingProgressMs, remainingBufferMs)))
        );
        return {
            action: 'wait',
            waitMs,
            sinceProgressMs,
            sinceBufferMs,
            stallRecoveryThresholdMs,
            maxTotalStallMs,
        };
    }

    return {
        action: 'remount',
        waitMs: 0,
        sinceProgressMs,
        sinceBufferMs,
        stallRecoveryThresholdMs,
        maxTotalStallMs,
    };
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
    SEEK_COALESCE_DEBOUNCE_MS,
    SEEK_BUFFER_GRACE_MS,
    SEEK_SETTLE_TIMEOUT_MS,
    POST_SEEK_STALL_COOLDOWN_MS,
    PROGRESS_LIVENESS_WINDOW_MS,
    MINOR_BUFFER_DIP_THRESHOLD,
    PLAYBACK_RETRY_RESET_MS,
    TV_INTERACTION_DEBOUNCE_MS,
    QUALITY_OPTIONS,
    CONTENT_FIT_MODES,
    CONTENT_FIT_LABELS,
    EXTERNAL_PLAYER_PACKAGES,
    ERROR_DEBOUNCE_INITIAL_MS,
    ERROR_DEBOUNCE_MIDPLAY_MS,
    MIN_OVERLAY_DISPLAY_MS,
    MIDPLAY_SPINNER_GRACE_MS,
    DEFAULT_VLC_USER_AGENT,
    TV_VLC_OPTIONS,
    MOBILE_VLC_OPTIONS,
    buildVlcInitOptions,
    parseDurationSeconds,
    clamp,
    extractBaseMediaId,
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
    destroyGatewaySessionAsync,
    destroyGatewaySession,
    isSameGatewayTorrentSession,
    isLocalGatewayStreamUrl,
    isLoopbackStreamUrl,
    prepareGatewayTorrentStream,
    GATEWAY_HOST_KEY,
    EMBEDDED_GATEWAY_HOST,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
    findTorrentFileForEpisode,
    normalizeGatewayHost,
    resolvePlayableUrl,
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
};
