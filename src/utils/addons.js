/**
 * Stremio Addon Manager
 * Handles fetching manifests and querying multiple addons for stream results.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { fetchMetaDetail } from './cinemeta';
import { isExactTitleAndYearMatch } from './ExtensionManager';
import { validateStreamUrl, sanitizeUrlForLogging, validateAddonManifestUrl, addAllowedDomain } from './urlValidator';
import { detectLanguagesFromFields } from './languages';

const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const LOOPBACK_HOST_PATTERN = /^(127\.0\.0\.1|localhost|::1)$/i;

const legacyAbortMap = new WeakMap();

const addAbortListener = (signal, callback) => {
    if (!signal) return;
    if (typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', callback);
    } else {
        const prev = signal.onabort;
        legacyAbortMap.set(callback, prev);
        signal.onabort = (e) => {
            if (typeof prev === 'function') prev(e);
            callback(e);
        };
    }
};

const removeAbortListener = (signal, callback) => {
    if (!signal) return;
    if (typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', callback);
    } else if (legacyAbortMap.has(callback)) {
        signal.onabort = legacyAbortMap.get(callback) || null;
        legacyAbortMap.delete(callback);
    }
};

// Stream response cache â€” 10-minute TTL
const STREAM_CACHE_TTL_MS = 10 * 60 * 1000;
// Manifest cache â€” 30-minute TTL (manifests rarely change)
const MANIFEST_CACHE_TTL_MS = 30 * 60 * 1000;
const responseCache = new Map();
// Separate manifest cache keyed by URL
const manifestCache = new Map();
// In-flight deduplication â€” prevents redundant parallel fetches for the same content.
// Key = cache key (stream) or manifest URL, value = Promise<result>
const inflightRequests = new Map();

/**
 * Get cached response if still valid.
 * @param {string} key
 * @param {number} [ttlMs] â€” override TTL (defaults to STREAM_CACHE_TTL_MS)
 */
const getCachedResponse = (key, ttlMs = STREAM_CACHE_TTL_MS) => {
    const cached = responseCache.get(key);
    if (!cached) return null;

    const age = Date.now() - cached.timestamp;
    if (age > ttlMs) {
        responseCache.delete(key);
        return null;
    }
    // Bump hit counter so LRU eviction keeps popular entries
    cached.hits = (cached.hits || 0) + 1;
    return cached.data;
};

/**
 * Store a response in the LRU cache.
 * Evicts the 20 least-hit entries once the cache grows past 150 entries.
 */
const setCachedResponse = (key, data) => {
    responseCache.set(key, { data, timestamp: Date.now(), hits: 0 });

    if (responseCache.size > 150) {
        // LRU eviction: remove the 20 entries with the fewest cache hits
        const sorted = [...responseCache.entries()]
            .sort((a, b) => (a[1].hits || 0) - (b[1].hits || 0));
        sorted.slice(0, 20).forEach(([k]) => responseCache.delete(k));
    }
};

// NO manifest addons are auto-installed anymore. Stream sources out of the
// box come from the in-app "Streamer" aggregator + the preset scraper
// providers; everything else is added manually from the Addons screen.
export const DEFAULT_ADDONS = [];

// Presets from earlier app versions. Used by the one-time migration in
// DownloadContext to remove previously-preset addons so upgraded installs
// converge on fully-manual addons too.
export const LEGACY_DEFAULT_ADDONS = [
    'https://torrentio.strem.fun/manifest.json',
    'https://mediafusion.elfhosted.com/manifest.json',
    'https://comet.elfhosted.com/manifest.json',
    'https://peerflix.mov/manifest.json',
    'https://stremio.torbox.app/manifest.json',
    'https://torrent-catalogs.strem.fun/manifest.json',
    'https://mycine.alwaysdata.net/manifest.json',
    'https://stremio-torrentfreak.krazykayaker.com/manifest.json',
    'https://b89262c192b0-stremio-easynews-addon.baby-beamup.club/manifest.json',
    'https://94c8cb9f702d-tmdb-addon.baby-beamup.club/manifest.json',
    'https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json',
];

// Curated one-tap installs shown in the Addons screen. Nothing installs
// without the user tapping Install.
export const RECOMMENDED_ADDONS = [
    {
        name: 'MediaFusion',
        description: 'Huge multi-source catalog: torrents, debrid caches & web streams.',
        url: 'https://mediafusion.elfhosted.com/manifest.json',
    },
    {
        name: 'Comet',
        description: 'Fast debrid-powered torrent streams with quality filtering.',
        url: 'https://comet.elfhosted.com/manifest.json',
    },
    {
        name: 'Peerflix',
        description: 'Free P2P torrent streams — no debrid or account required.',
        url: 'https://peerflix.mov/manifest.json',
    },
    {
        name: 'EasyNews',
        description: 'Direct HTTP streams from the EasyNews usenet service.',
        url: 'https://b89262c192b0-stremio-easynews-addon.baby-beamup.club/manifest.json',
    },
];

/**
 * Stremio manifests declare capabilities as either legacy strings
 * (['catalog','stream']) or objects ({name:'stream', types:[...]}).
 * Returns true when the addon explicitly does NOT provide streams.
 */
export const isStreamCapableAddon = (resources) => {
    if (!Array.isArray(resources) || resources.length === 0) return true; // unknown → attempt
    return resources.some(r => (typeof r === 'string' ? r : r?.name) === 'stream');
};

const normalizeGatewayHost = (value) => {
    if (!value || typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';

    try {
        const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
        const parsed = new URL(withScheme);
        return parsed.hostname || '';
    } catch (_) {
        return trimmed
            .replace(/^https?:\/\//i, '')
            .split('/')[0]
            .split(':')[0];
    }
};

const rewriteLoopbackStreamUrl = (value, gatewayHost) => {
    if (!value || !gatewayHost) return value;
    try {
        const parsed = new URL(value);
        if (!LOOPBACK_HOST_PATTERN.test(parsed.hostname)) return value;
        parsed.hostname = gatewayHost;
        return parsed.toString();
    } catch (_) {
        return value;
    }
};

const extractTrackersFromSources = (sources) => {
    if (!Array.isArray(sources)) return [];
    const trackers = [];

    sources.forEach((source) => {
        if (typeof source !== 'string') return;
        if (!source.startsWith('tracker:')) return;
        const trackerUrl = source.slice('tracker:'.length).trim();
        if (!trackerUrl) return;
        trackers.push(trackerUrl);
    });

    return [...new Set(trackers)];
};

// Lightweight timing helper for diagnosing slow providers
const timeIt = async (label, fn) => {
    const start = Date.now();
    try {
        const res = await fn();
        if (__DEV__) {
            const dur = Date.now() - start;
            console.log(`[Timing] ${label} took ${dur}ms`);
        }
        return res;
    } catch (err) {
        const dur = Date.now() - start;
        console.warn(`[Timing] ${label} failed after ${dur}ms:`, err?.message || err);
        throw err;
    }
};

/**
 * Fetch a Stremio Addon manifest to get its name and capabilities.
 * @param {string} manifestUrl The full URL to the addon's manifest.json
 */
export const fetchAddonManifest = async (manifestUrl, timeoutMs = 20000) => {
    try {
        // Defensive: a bare `array.map(fetchAddonManifest)` passes the element
        // INDEX as timeoutMs (0, 1, 2...), aborting every fetch within
        // milliseconds. Guard so a non-positive timeout falls back to default.
        const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 20000;
        // Validate manifest URL
        const validation = validateAddonManifestUrl(manifestUrl);
        if (!validation.valid) {
            console.warn(`[fetchAddonManifest] Invalid manifest URL for: ${sanitizeUrlForLogging(manifestUrl)}`);
            return null;
        }
        // Register the domain in the URL whitelist so stream URLs from this addon also pass validation
        if (validation.domain) {
            addAllowedDomain(validation.domain);
        }

        // â”€â”€ Manifest cache check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        const mCached = manifestCache.get(manifestUrl);
        if (mCached && (Date.now() - mCached.timestamp) < MANIFEST_CACHE_TTL_MS) {
            return mCached.data;
        }

        // â”€â”€ In-flight deduplication â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        if (inflightRequests.has(manifestUrl)) {
            try { return await inflightRequests.get(manifestUrl); } catch (_) { return null; }
        }

        const manifestPromise = (async () => {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);
                let response;
                try {
                    response = await fetch(manifestUrl, {
                        signal: controller.signal,
                        headers: {
                            'Accept': 'application/json',
                            'Accept-Encoding': 'gzip, deflate',
                        },
                    });
                } finally {
                    clearTimeout(timeoutId);
                    inflightRequests.delete(manifestUrl);
                }
                if (!response.ok) {
                    console.warn(`[fetchAddonManifest] HTTP ${response.status} for ${sanitizeUrlForLogging(manifestUrl)}`);
                    return null;
                }
                const data = await response.json();
                // Resolve logo to an absolute URL when possible (manifests often provide
                // relative paths). Use the manifest URL as the base for resolution.
                let logo = data.logo || null;
                if (typeof logo === 'string' && logo.trim()) {
                    try {
                        // The URL constructor with a base will resolve relative paths.
                        logo = new URL(logo, manifestUrl).toString();
                        if (/^http:\/\//i.test(logo)) {
                            logo = logo.replace(/^http:\/\//i, 'https://');
                        }
                    } catch (_) {
                        // Leave logo as provided if resolution fails
                    }
                } else {
                    logo = null;
                }

                const baseUrl = manifestUrl.replace(/\/manifest\.json$/i, '');

                // Detect optional configuration/install endpoints in the manifest.
                // Many Stremio community addons expose a web-based configuration UI
                // at either a `config`/`configure` property or at /configure on the
                // addon base URL. We expose both `configure` (explicit) and
                // `configureUrl` (heuristic) on the manifest for the UI to use.
                let configure = null;
                if (data && typeof data === 'object') {
                    const maybe = (val) => (typeof val === 'string' && val.trim()) ? val.trim() : null;
                    configure = maybe(data.configure) || maybe(data.config) || maybe(data.configure_url) || maybe(data.manifestUrl) || null;
                    if (configure) {
                        try { configure = new URL(configure, manifestUrl).toString(); } catch (_) { }
                    }
                }

                let configureUrl = null;
                try {
                    if (baseUrl) configureUrl = new URL('/configure', baseUrl).toString();
                } catch (_) { configureUrl = null; }

                const manifest = {
                    url: manifestUrl,
                    baseUrl,
                    name: data.name || 'Unknown Addon',
                    id: data.id || manifestUrl,
                    version: data.version || '1.0.0',
                    description: data.description || '',
                    logo,
                    // Capability list used to skip catalog-only addons during
                    // stream queries (their /stream/... endpoints just 404).
                    resources: Array.isArray(data.resources) ? data.resources : null,
                    configure,
                    configureUrl,
                };
                manifestCache.set(manifestUrl, { data: manifest, timestamp: Date.now() });
                return manifest;
            } catch (err) {
                console.warn(`[fetchAddonManifest] Promise rejected for ${sanitizeUrlForLogging(manifestUrl)}:`, err.message);
                return null;
            }
        })();

        inflightRequests.set(manifestUrl, manifestPromise);
        return manifestPromise;
    } catch (error) {
        console.warn(`[fetchAddonManifest] Error fetching manifest from ${sanitizeUrlForLogging(manifestUrl)}:`, error.message);
        return null;
    }
};

/**
 * Query a specific addon for streams.
 * 
 * @param {Object} addon The parsed addon object (containing baseUrl and name)
 * @param {string} type 'movie' or 'series'
 * @param {string} id IMDb ID (e.g., tt1234567)
 * @param {number} season (Optional) Season number
 * @param {number} episode (Optional) Episode number
 * @param {AbortSignal} signal (Optional) Abort signal
 * @returns {Array} Array of stream objects tagged with the addon provider
 */
export const extractBaseMediaId = (id) => {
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

const mergeAddonStreamHeaders = (stream) => {
    const proxyHeaders = stream?.behaviorHints?.proxyHeaders?.request;
    const directHeaders = stream?.headers;
    const hasProxyHeaders = Boolean(proxyHeaders && typeof proxyHeaders === 'object' && !Array.isArray(proxyHeaders));
    const hasDirectHeaders = Boolean(directHeaders && typeof directHeaders === 'object' && !Array.isArray(directHeaders));
    if (!hasProxyHeaders && !hasDirectHeaders) return undefined;
    const merged = {
        ...(hasProxyHeaders ? proxyHeaders : {}),
        ...(hasDirectHeaders ? directHeaders : {}),
    };
    return Object.keys(merged).length > 0 ? merged : undefined;
};

export const fetchStreamsFromAddon = async (addon, type, id, season, episode, signal) => {
    // Hoist queryId and cacheKey before the try block so the outer catch can
    // safely call inflightRequests.delete(cacheKey) without a ReferenceError.
    const baseId = extractBaseMediaId(id);
    const hasEpisodeCoords =
        season !== undefined && season !== null && String(season).trim() !== '' &&
        episode !== undefined && episode !== null && String(episode).trim() !== '';
    const queryId = type === 'series' && hasEpisodeCoords
        ? `${baseId}:${season}:${episode}`
        : id;
    const cacheKey = `${addon?.id || 'addon'}:${type}:${queryId}`;
    try {
        if (signal?.aborted) return [];

        // Check if this addon has a direct resolver function or matches our in-app registry.
        // If baseUrl is NOT present, it is an in-app addon/aggregator and MUST run its resolver.
        let activeResolver = typeof addon?.resolver === 'function' ? addon.resolver : null;
        if (!activeResolver && !addon?.baseUrl) {
            if (addon?.id && INBUILT_ADDON_REGISTRY[addon.id]?.resolver) {
                activeResolver = INBUILT_ADDON_REGISTRY[addon.id].resolver;
            } else if (addon?.name && INBUILT_ADDON_REGISTRY[addon.name]?.resolver) {
                activeResolver = INBUILT_ADDON_REGISTRY[addon.name].resolver;
            }
        }
        if (typeof activeResolver === 'function') {
            const cachedInApp = getCachedResponse(cacheKey);
            if (cachedInApp) {
                return cachedInApp;
            }
            const streams = await activeResolver({
                type,
                id: baseId,
                season,
                episode,
                gatewayIp: addon?.gatewayIp,
                signal,
            });
            const normalized = Array.isArray(streams)
                ? streams.map((stream) => {
                    const normalizedHeaders = mergeAddonStreamHeaders(stream);
                    return normalizedHeaders ? { ...stream, headers: normalizedHeaders } : stream;
                })
                : [];
            if (normalized.length > 0 && !signal?.aborted) {
                setCachedResponse(cacheKey, normalized);
            }
            return normalized;
        }

        // Offline stubs (saved when a manifest fetch failed) have no baseUrl —
        // querying them just builds "undefined/stream/..." and fails every time.
        if (addon?._offlineStub) {
            console.warn(`[Addon: ${addon.name}] Skipping offline stub (no manifest)`);
            return [];
        }
        // Catalog-only addons (TMDB, TorrentFreaks Top-10, Torrent Catalogs,
        // Streaming Catalogs, ...) never declare a 'stream' resource — their
        // /stream/... endpoints 404 and flooded the logs on every search.
        if (!isStreamCapableAddon(addon.resources) || !addon?.baseUrl) {
            return [];
        }
        const baseUrl = addon.baseUrl;
        const gatewayHost = normalizeGatewayHost(addon.gatewayIp);
        const streamUrl = `${baseUrl}/stream/${type}/${queryId}.json`;

        // â”€â”€ Cache check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        const cachedStreams = getCachedResponse(cacheKey);
        if (cachedStreams) {
            if (__DEV__) console.log(`[Addon: ${addon.name}] Cache hit`);
            return cachedStreams;
        }

        // â”€â”€ In-flight deduplication â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // Multiple screens/calls searching the same content at once share one request.
        if (inflightRequests.has(cacheKey)) {
            try { return await inflightRequests.get(cacheKey); } catch (_) { return []; }
        }

        // Validate stream URL before fetching
        const validation = validateStreamUrl(streamUrl, { allowPrivateIPs: true });
        if (!validation.valid) {
            console.warn(`[Addon: ${addon.name}] Invalid stream URL: ${validation.error}`);
            return [];
        }

        // â”€â”€ Fetch with in-flight tracking + retry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        const streamFetchPromise = (async () => {
            const TIMEOUT_MS = 15000;
            const fetchOnce = async () => {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
                
                const onAbort = () => {
                    controller.abort();
                };
                if (signal) {
                    if (signal.aborted) controller.abort();
                    addAbortListener(signal, onAbort);
                }

                try {
                    const res = await fetch(streamUrl, {
                        signal: controller.signal,
                        headers: {
                            'Accept': 'application/json',
                            'Accept-Encoding': 'gzip, deflate',
                        },
                    });
                    clearTimeout(timeoutId);
                    if (signal) {
                        removeAbortListener(signal, onAbort);
                    }
                    return res;
                } catch (err) {
                    clearTimeout(timeoutId);
                    if (signal) {
                        removeAbortListener(signal, onAbort);
                    }
                    throw err;
                }
            };

            let response;
            try {
                response = await fetchOnce();
            } catch (firstErr) {
                if (signal?.aborted) {
                    return [];
                }
                if (firstErr.name === 'AbortError') {
                    console.warn(`[Addon: ${addon.name}] Timeout — retrying once`);
                } else {
                    console.warn(`[Addon: ${addon.name}] Fetch error (retry):`, firstErr.message);
                }
                // Single retry after 1 second (abort-aware)
                await new Promise(r => setTimeout(r, 1000));
                if (signal?.aborted) {
                    return [];
                }
                try {
                    response = await fetchOnce();
                } catch (retryErr) {
                    if (!signal?.aborted) {
                        console.warn(`[Addon: ${addon.name}] Retry failed:`, retryErr.message);
                    }
                    return [];
                }
            }

            if (!response.ok) {
                // Retry once for rate limits (429 on shared Wi-Fi IPs) and transient 5xx errors.
                if (response.status === 429 || response.status >= 500) {
                    if (signal?.aborted) return [];
                    const retryAfterSec = Number(response.headers?.get?.('retry-after'));
                    const delayMs = response.status === 429 && Number.isFinite(retryAfterSec) && retryAfterSec > 0
                        ? Math.min(3000, retryAfterSec * 1000)
                        : 1500;
                    await new Promise(r => setTimeout(r, delayMs));
                    if (signal?.aborted) return [];
                    try {
                        response = await fetchOnce();
                    } catch (_) { return []; }
                    if (!response.ok) {
                        console.warn(`[Addon: ${addon.name}] HTTP ${response.status} after retry`);
                        return [];
                    }
                } else {
                    console.warn(`[Addon: ${addon.name}] HTTP ${response.status}`);
                    return [];
                }
            }

            let data;
            try {
                data = await response.json();
            } catch (parseErr) {
                console.warn(`[Addon: ${addon.name}] JSON parse error:`, parseErr.message);
                return [];
            }

            if (!data || !data.streams) return [];

            const parsedStreams = [];
            data.streams.forEach(stream => {
                let url = stream.url;
                const trackers = extractTrackersFromSources(stream.sources);
                const isMagnet = typeof url === 'string' && url.toLowerCase().startsWith('magnet:');
                const infoHash = stream.infoHash || (isMagnet ? (() => {
                    const match = url.match(/btih:([a-zA-Z0-9]{32,40})/i);
                    return match ? match[1] : null;
                })() : null);

                if (infoHash) {
                    parsedStreams.push({
                        ...stream,
                        url: isMagnet ? null : url,
                        isTorrent: true,
                        infoHash,
                        fileIdx: stream.fileIdx,
                        trackers,
                    });
                } else if (url) {
                    url = rewriteLoopbackStreamUrl(url, gatewayHost);
                    parsedStreams.push({ ...stream, url, isTorrent: false });
                }
            });

            // Tag every playable stream with the addon name so the UI can tab/filter them.
            const mappedStreams = parsedStreams.map((stream, idx) => {
                const normalizedHeaders = mergeAddonStreamHeaders(stream);

                return {
                    ...stream,
                    ...(normalizedHeaders ? { headers: normalizedHeaders } : {}),
                    addonName: addon.name,
                    addonId: addon.id,
                // Preserve the original order this stream appears in the addon's response.
                addonOrder: idx,
                title: stream.title || stream.description || 'Unknown Stream',
                name: stream.name || addon.name,
                size: (() => {
                    const bytes = stream.behaviorHints?.videoSize || stream.size || stream.filesize;
                    if (typeof bytes === 'number' && bytes > 0) {
                        if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                        if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
                        return `${(bytes / 1024).toFixed(0)} KB`;
                    }
                    if (typeof bytes === 'string' && /^\d+$/.test(bytes)) {
                        const bytesNum = parseInt(bytes, 10);
                        if (bytesNum >= 1024 * 1024 * 1024) return `${(bytesNum / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                        if (bytesNum >= 1024 * 1024) return `${(bytesNum / (1024 * 1024)).toFixed(1)} MB`;
                        return `${(bytesNum / 1024).toFixed(0)} KB`;
                    }
                    return extractSizeFromTitle(stream.title || stream.description || '');
                })(),
                quality: extractQuality(stream.name || stream.title || 'Unknown'),
                languages: detectLanguagesFromFields(stream.title, stream.description, stream.name),
                isCached: !!(stream.behaviorHints?.cached),
                seeders: extractSeeders(stream.title || stream.description || ''),
                debridTag: extractDebridProvider(stream.name || ''),
                };
            });

            if (mappedStreams.length > 0) {
                setCachedResponse(cacheKey, mappedStreams);
            }
            inflightRequests.delete(cacheKey);
            return mappedStreams;
        })(); // â”€â”€ close streamFetchPromise IIFE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

        // Ensure the key is ALWAYS cleaned up. The IIFE has several early
        // `return []` exits (retry failed, HTTP error, JSON parse error, no
        // streams) that resolve WITHOUT throwing — a .catch-only cleanup never
        // fires for those, leaking the entry so every later call for this
        // addon+title awaits the same resolved-empty promise for the whole
        // session. .finally() covers both success and failure paths.
        const trackedPromise = streamFetchPromise.finally(() => {
            inflightRequests.delete(cacheKey);
        });
        inflightRequests.set(cacheKey, trackedPromise);
        return trackedPromise;
    } catch (error) {
        inflightRequests.delete(cacheKey);
        console.warn(`[Addon: ${addon.name}] Error fetching streams:`, error.message);
        return [];
    }
};

/**
 * Perform a parallel search across multiple Stremio addons with bounded timeout.
 * Results stream back as they arrive via onStreamFound callback.
 * Global 30-second timeout prevents hanging while still giving slow addons time to respond.
 */
export const searchAllAddons = async (addonList, type, id, season, episode, onStreamFound, signal) => {
    // Look up the global Gateway IP from settings before fetching streams
    let gatewayIp = '127.0.0.1';
    try {
        const stored = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        const normalized = normalizeGatewayHost(stored || '');
        if (normalized) gatewayIp = normalized;
    } catch (e) {
        console.warn('[searchAllAddons] Failed to load gateway host from storage:', e.message);
    }

    // Allow addons enough time to respond — many Stremio addon servers need
    // 10-20s, and the inbuilt resolver's YTS/TPB/RARBG/Nyaa fallbacks routinely
    // take 30s+. Streams still arrive progressively via onStreamFound, so the
    // extra window only delays the final "done" state, not the first results.
    const GLOBAL_TIMEOUT_MS = 55000;
    // Generous cap — we want as many quality streams as possible
    const MAX_STREAMS = 500;

    let totalStreamsFound = 0;
    let searchComplete = false;
    const allStreams = [];

    if (signal?.aborted) return [];

    const activeAddonList = (addonList || []).filter(a => a?.enabled !== false);
    const promises = activeAddonList.map(async (addon, index) => {
        // Per-addon timeout — must cover the worst-case fetch ladder inside
        // fetchStreamsFromAddon (15s attempt + 1s backoff + 15s retry ≈ 32s),
        // otherwise a healthy addon is discarded while its request is still
        // in flight and its results are orphaned.
        const ADDON_TIMEOUT_MS = 35000;

        // Yield slightly so we don't dump all parallel requests onto the event loop at once
        await new Promise(resolve => {
            if (signal?.aborted) {
                resolve();
                return;
            }
            let t;
            const onAbort = () => {
                clearTimeout(t);
                removeAbortListener(signal, onAbort);
                resolve();
            };
            t = setTimeout(() => {
                removeAbortListener(signal, onAbort);
                resolve();
            }, index * 80);
            if (signal) {
                addAbortListener(signal, onAbort);
            }
        });

        if (signal?.aborted) return [];
        if (searchComplete || totalStreamsFound >= MAX_STREAMS) {
            return [];
        }

        let timeoutTimer = null;
        let timeoutOnAbort = null;
        const timeoutPromise = new Promise((_, reject) => {
            timeoutOnAbort = () => {
                clearTimeout(timeoutTimer);
                removeAbortListener(signal, timeoutOnAbort);
                reject(new Error('Addon aborted'));
            };
            timeoutTimer = setTimeout(() => {
                removeAbortListener(signal, timeoutOnAbort);
                reject(new Error('Addon timeout'));
            }, ADDON_TIMEOUT_MS);
            if (signal) {
                addAbortListener(signal, timeoutOnAbort);
            }
        });
        const clearAddonTimer = () => {
            if (timeoutTimer) {
                clearTimeout(timeoutTimer);
                timeoutTimer = null;
            }
            if (timeoutOnAbort) {
                removeAbortListener(signal, timeoutOnAbort);
                timeoutOnAbort = null;
            }
        };

        let streamedChunkCount = 0;
        const recordStreams = (chunk) => {
            if (!Array.isArray(chunk) || chunk.length === 0) return;
            allStreams.push(...chunk);
            streamedChunkCount += chunk.length;
            totalStreamsFound += chunk.length;
            if (totalStreamsFound >= MAX_STREAMS) {
                searchComplete = true;
            }
            if (onStreamFound && !signal?.aborted) {
                onStreamFound(chunk);
            }
        };

        const addonPromise = (async () => {
            try {
                if (signal?.aborted) return [];
                // Check if we've already found enough streams
                if (searchComplete || totalStreamsFound >= MAX_STREAMS) {
                    return [];
                }

                // If the resolver function is missing (e.g., loaded from AsyncStorage),
                // look it up in our registry of in-app addons.
                let activeResolver = typeof addon?.resolver === 'function' ? addon.resolver : null;
                if (!activeResolver && addon?.id && INBUILT_ADDON_REGISTRY[addon.id]) {
                    activeResolver = INBUILT_ADDON_REGISTRY[addon.id].resolver;
                }
                if (!activeResolver && addon?.name && INBUILT_ADDON_REGISTRY[addon.name]) {
                    activeResolver = INBUILT_ADDON_REGISTRY[addon.name].resolver;
                }

                if (typeof activeResolver === 'function') {
                    const resolverOnStreamFound = (chunk) => {
                        recordStreams(chunk);
                    };
                    const streams = await activeResolver({
                        type,
                        id,
                        season,
                        episode,
                        gatewayIp,
                        onStreamFound: resolverOnStreamFound,
                        signal
                    });
                    if (signal?.aborted) return [];
                    if (streamedChunkCount === 0 && Array.isArray(streams) && streams.length > 0) {
                        recordStreams(streams);
                    }
                    return streams || [];
                }

                const streams = await fetchStreamsFromAddon({ ...addon, gatewayIp }, type, id, season, episode, signal);
                if (signal?.aborted) return [];
                if (Array.isArray(streams) && streams.length > 0) {
                    allStreams.push(...streams);
                    totalStreamsFound += streams.length;
                    if (totalStreamsFound >= MAX_STREAMS) {
                        searchComplete = true;
                    }
                    if (onStreamFound) {
                        await new Promise(resolve => setTimeout(resolve, 16));
                        if (!signal?.aborted) {
                            onStreamFound(streams);
                        }
                    }
                }
                return streams || [];
            } catch (err) {
                console.warn(`[searchAllAddons] Addon ${addon?.name || addon?.id} error:`, err.message);
                return [];
            }
        })();

        try {
            return await Promise.race([addonPromise, timeoutPromise]);
        } catch (e) {
            return [];
        } finally {
            clearAddonTimer();
        }
    });

    // Global timeout wrapper for all searches
    let globalTimer = null;
    let globalOnAbort = null;
    const globalTimeoutPromise = new Promise((resolve) => {
        if (signal?.aborted) {
            searchComplete = true;
            resolve([]);
            return;
        }
        globalOnAbort = () => {
            clearTimeout(globalTimer);
            removeAbortListener(signal, globalOnAbort);
            searchComplete = true;
            resolve([]);
        };
        globalTimer = setTimeout(() => {
            removeAbortListener(signal, globalOnAbort);
            searchComplete = true;
            resolve([]);
        }, GLOBAL_TIMEOUT_MS);
        if (signal) {
            addAbortListener(signal, globalOnAbort);
        }
    });

    try {
        await Promise.race([
            Promise.allSettled(promises),
            globalTimeoutPromise,
        ]);
    } catch (error) {
        console.error('[searchAllAddons] Fatal error:', error.message);
    } finally {
        if (globalTimer) {
            clearTimeout(globalTimer);
            globalTimer = null;
        }
        if (globalOnAbort) {
            removeAbortListener(signal, globalOnAbort);
            globalOnAbort = null;
        }
    }

    return allStreams;
};

// Utilities for standardizing Stremio stream titles into clean UI data block
const extractSizeFromTitle = (title) => {
    if (!title || typeof title !== 'string') return '';
    const sizeMatch = title.match(/\b([\d.]+)\s*(GB|MB|GiB|MiB|gib|mib|gb|mb)\b/i);
    if (sizeMatch) {
        const val = parseFloat(sizeMatch[1]);
        const unit = sizeMatch[2].toUpperCase().replace('I', ''); // GIB -> GB, MIB -> MB
        if (!isNaN(val)) {
            return `${val} ${unit}`;
        }
    }
    return '';
};

const extractQuality = (text) => {
    if (/4k|2160p/i.test(text)) return '4K';
    if (/1080p/i.test(text)) return '1080p';
    if (/720p/i.test(text)) return '720p';
    if (/480p|sd/i.test(text)) return 'SD';
    return 'Unknown';
};

/**
 * Parse the seeder count out of a Torrentio-style stream title.
 * Torrentio puts seeders in the title as:  👥 14,213  or  👤 14,213
 */
const extractSeeders = (title) => {
    if (!title) return null;
    // Match emoji followed by a number (possibly with commas/dots)
    const match = title.match(/[👥👤]\s*([\d,.]+)/u);
    if (!match) return null;
    const num = parseInt(match[1].replace(/[,.]/g, ''), 10);
    return Number.isFinite(num) ? num : null;
};

/**
 * Detect the debrid provider tag from a stream's name field.
 * Torrentio uses names like "Torrentio RD+" / "Torrentio AD+" / "Torrentio PM" etc.
 * Returns a short label or null.
 */
const extractDebridProvider = (name) => {
    if (!name || typeof name !== 'string') return null;
    // Real-Debrid
    if (/\bRD[+]?\b/i.test(name)) return 'RD';
    // AllDebrid
    if (/\bAD[+]?\b/i.test(name)) return 'AD';
    // Premiumize
    if (/\bPM\b/i.test(name)) return 'PM';
    // TorBox
    if (/\bTB\b/i.test(name) || /torbox/i.test(name)) return 'TB';
    // DebridLink
    if (/\bDL\b/i.test(name) || /debridlink/i.test(name)) return 'DL';
    // EasyDebrid
    if (/\bED\b/i.test(name) || /easydebrid/i.test(name)) return 'ED';
    return null;
};


// ------------------------- In-app (default) addon -------------------------
// Central registry for all in-app addons that have local resolver functions.
// AsyncStorage can't store functions, so we look up resolvers from this registry.
export const INBUILT_ADDON_REGISTRY = {};

export const registerInbuiltAddon = (addon) => {
    if (!addon) return;
    if (addon.id && typeof addon.resolver === 'function') {
        INBUILT_ADDON_REGISTRY[addon.id] = addon;
    }
    if (addon.name && typeof addon.resolver === 'function') {
        INBUILT_ADDON_REGISTRY[addon.name] = addon;
    }
};

// Fetches streams from sources NOT already covered by the default addon list.
// Gives users extra choices beyond what the standard installed addons provide.
export const INBUILT_DEFAULT_ADDON = {
    name: 'Streamer',
    id: 'inapp.streamer',
    description: 'Multi-source stream aggregator built into the app.',
    version: '2.0.0',
    resolver: async ({ type, id, season, episode, gatewayIp, onStreamFound, signal }) => {
        // Sources ADDITIONAL to those already in DEFAULT_ADDONS.
        // Each returns direct HTTP streams or infoHash/torrent streams (playable via
        // the built-in NodeJS gateway at 127.0.0.1:3045).
        const EXTRA_STREAM_SOURCES = [
            { baseUrl: 'https://stremio.vidsrc.to', name: 'VidSrc', id: 'inapp.streamer.vidsrc' },
            // Torrentio sorted by seeders returns top-seeded infoHash streams.
            { baseUrl: 'https://torrentio.strem.fun/sort=seeders', name: 'Torrentio (Top Seeds)', id: 'inapp.streamer.torrentio_seeds' },
        ];

        if (signal?.aborted) return [];

        // Fetch all sources in parallel for maximum speed
        const fetchPromises = EXTRA_STREAM_SOURCES.map(source => {
            const descriptor = {
                baseUrl: source.baseUrl,
                name: source.name,
                id: source.id,
                gatewayIp,
            };
            return fetchStreamsFromAddon(
                descriptor,
                type, id, season, episode,
                signal
            )
                .then(results => ({ source, results: Array.isArray(results) ? results : [] }))
                .catch((err) => {
                    console.warn(`[Streamer] Failed to fetch from ${source.name}:`, err.message);
                    return { source, results: [] };
                });
        });

        const settled = await Promise.all(fetchPromises);
        if (signal?.aborted) return [];

        const initialStreams = [];
        settled.forEach(({ source, results }) => {
            const providerName = source.name ? (source.name.includes('Torrentio') ? 'Torrentio' : source.name) : 'Streamer';
            results.forEach(s => {
                initialStreams.push({
                    ...s,
                    addonName: providerName,
                    addonId: `addon.${providerName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
                    sourceLabel: source.name,
                    // Prefix the source name so users can see where each stream comes from
                    name: s.name ? `[${source.name}] ${s.name}` : source.name,
                    title: s.title || s.description || source.name,
                });
            });
        });

        // Deliver initial fast streams immediately
        if (initialStreams.length > 0 && onStreamFound && !signal?.aborted) {
            onStreamFound(initialStreams);
        }

        // Helper to run each movie fallback asynchronously and progressive-stream results
        const runFallback = async (name, fetchFn) => {
            if (signal?.aborted) return [];
            try {
                const results = [];
                await timeIt(name, async () => {
                    await fetchFn(results);
                });
                if (results.length > 0 && onStreamFound && !signal?.aborted) {
                    // Yield to UI before calling onStreamFound
                    await new Promise(resolve => setTimeout(resolve, 16));
                    if (!signal?.aborted) {
                        onStreamFound(results);
                    }
                }
                return results;
            } catch (err) {
                console.warn(`[Streamer] ${name} failed:`, err?.message || err);
                return [];
            }
        };

        const fallbackPromises = [];
        if (type === 'movie') {
            let query = null;
            if (id && /^tt\d+/i.test(id)) {
                query = id; // IMDb id
            } else {
                try {
                    const meta = await fetchMetaDetail('movie', id);
                    if (meta) query = meta.imdb_id || meta.name || null;
                } catch (_) { /* ignore */ }
            }

            if (query && !signal?.aborted) {
                const q = encodeURIComponent(String(query));

                // 1. YTS Fallback
                fallbackPromises.push(runFallback('YTS fallback', async (out) => {
                    const ytsUrl = `https://yts.mx/api/v2/list_movies.json?query_term=${q}&limit=20`;
                    const ytsRes = await fetch(ytsUrl, { headers: { 'Accept': 'application/json' }, signal });
                    if (ytsRes && ytsRes.ok) {
                        const ytsJson = await ytsRes.json();
                        if (ytsJson && ytsJson.data && Array.isArray(ytsJson.data.movies)) {
                            ytsJson.data.movies.forEach(movie => {
                                (movie.torrents || []).forEach(t => {
                                    out.push({
                                        addonName: 'YTS',
                                        addonId: 'inapp.yts',
                                        sourceLabel: 'YTS',
                                        name: `[YTS] ${t.quality}`,
                                        title: `${movie.title_long || movie.title} ${t.quality}`,
                                        isTorrent: true,
                                        infoHash: t.hash,
                                        fileIdx: null,
                                        trackers: [],
                                        size: t.size || t.filesize || '',
                                        quality: t.quality || '',
                                    });
                                });
                            });
                        }
                    }
                }));

                // 2. ThePirateBay (APIBay) Fallback
                fallbackPromises.push(runFallback('APIBay fallback', async (out) => {
                    const apibayUrl = `https://apibay.org/q.php?q=${q}&cat=200`;
                    const apibayRes = await fetch(apibayUrl, { headers: { 'Accept': 'application/json' }, signal });
                    if (apibayRes && apibayRes.ok) {
                        const apibayJson = await apibayRes.json();
                        if (Array.isArray(apibayJson) && apibayJson.length > 0 && apibayJson[0].name !== 'No results returned') {
                            // apibay's q.php is a fuzzy search: "The Fix 2026" returns
                            // "Masters of the Universe FIX" etc. Pin results to the exact
                            // title so the player cannot start a different movie than the
                            // one the user clicked. An IMDb-id query uses apibay's own
                            // imdb field; a title query uses the title matcher.
                            const queryImdb = /^tt\d+/i.test(String(query)) ? String(query).trim().toLowerCase() : '';
                            apibayJson
                                .filter(item => item && item.name && item.name !== 'No results returned')
                                .filter(item => queryImdb
                                    ? String(item.imdb || '').trim().toLowerCase() === queryImdb
                                    : isExactTitleAndYearMatch({ name: query, year: '' }, item.name, 'movie').match)
                                .slice(0, 30)
                                .forEach(item => {
                                    out.push({
                                        addonName: 'ThePirateBay',
                                        addonId: 'inapp.piratebay',
                                        sourceLabel: 'PirateBay',
                                        name: `[TPB] ${item.name}`,
                                        title: item.name,
                                        isTorrent: true,
                                        infoHash: item.info_hash,
                                        fileIdx: null,
                                        trackers: [],
                                        size: item.size ? `${(Number(item.size) / (1024 * 1024 * 1024)).toFixed(2)} GB` : '',
                                        seeders: Number(item.seeders) || 0,
                                    });
                                });
                        }
                    }
                }));

                // 3. RARBG API Fallback
                fallbackPromises.push(runFallback('RARBG fallback', async (out) => {
                    const tokenRes = await fetch('https://torrentapi.org/pubapi_v2.php?get_token=get_token&app_id=adm', { headers: { 'Accept': 'application/json' }, signal });
                    if (tokenRes && tokenRes.ok) {
                        const tokenJson = await tokenRes.json();
                        if (tokenJson && tokenJson.token) {
                            const searchUrl = `https://torrentapi.org/pubapi_v2.php?mode=search&search_imdb=${q}&token=${tokenJson.token}&format=json_extended&app_id=adm`;
                            const searchRes = await fetch(searchUrl, { headers: { 'Accept': 'application/json' }, signal });
                            if (searchRes && searchRes.ok) {
                                const searchJson = await searchRes.json();
                                if (searchJson && Array.isArray(searchJson.torrent_results)) {
                                    searchJson.torrent_results.slice(0, 30).forEach(item => {
                                        const hash = item.download ? item.download.match(/btih:([a-f0-9]+)/i)?.[1] : null;
                                        if (hash) {
                                            out.push({
                                                addonName: 'RARBG',
                                                addonId: 'inapp.rarbg',
                                                sourceLabel: 'RARBG',
                                                name: `[RARBG] ${item.title}`,
                                                title: item.title,
                                                isTorrent: true,
                                                infoHash: hash,
                                                fileIdx: null,
                                                trackers: [],
                                                size: item.size ? `${(Number(item.size) / (1024 * 1024 * 1024)).toFixed(2)} GB` : '',
                                                seeders: Number(item.seeders) || 0,
                                            });
                                        }
                                    });
                                }
                            }
                        }
                    }
                }));

                // 4. 1337x Fallback
                fallbackPromises.push(runFallback('1337x fallback', async (out) => {
                    const searchPage = `https://1337x.to/search/${q}/1/`;
                    const spRes = await fetch(searchPage, { headers: { 'Accept': 'text/html' }, signal });
                    if (spRes && spRes.ok) {
                        const html = await spRes.text();
                        const linkMatch = html.match(/href="\/torrent\/(\d+)\/([^"]+)\/"/);
                        if (linkMatch) {
                            const pageUrl = `https://1337x.to/torrent/${linkMatch[1]}/${linkMatch[2]}/`;
                            const pRes = await fetch(pageUrl, { headers: { 'Accept': 'text/html' }, signal });
                            if (pRes && pRes.ok) {
                                const phtml = await pRes.text();
                                const magnet = phtml.match(/href="(magnet:\?[^"]+)"/)?.[1];
                                const hash = magnet ? magnet.match(/btih:([a-f0-9]+)/i)?.[1] : null;
                                if (hash) {
                                    out.push({
                                        addonName: '1337x',
                                        addonId: 'inapp.1337x',
                                        sourceLabel: '1337x',
                                        name: `[1337x] ${linkMatch[2].replace(/-/g, ' ')}`,
                                        title: linkMatch[2].replace(/-/g, ' '),
                                        isTorrent: true,
                                        infoHash: hash,
                                        fileIdx: null,
                                        trackers: [],
                                        size: '',
                                    });
                                }
                            }
                        }
                    }
                }));

                // 5. Nyaa Anime Fallback
                fallbackPromises.push(runFallback('Nyaa fallback', async (out) => {
                    const nUrl = `https://nyaa.si/?f=0&c=0_0&q=${q}&s=seeders&o=desc`;
                    const nRes = await fetch(nUrl, { headers: { 'Accept': 'text/html' }, signal });
                    if (nRes && nRes.ok) {
                        const nHtml = await nRes.text();
                        const rowMatches = [...nHtml.matchAll(/<a href="(\/view\/\d+)"[^>]*>([\s\S]*?)<\/a>/g)];
                        const ids = new Set();
                        for (let i = 0; i < Math.min(rowMatches.length, 6); i++) {
                            if (signal?.aborted) break;
                            const rel = rowMatches[i][1];
                            if (ids.has(rel)) continue;
                            ids.add(rel);
                            try {
                                const pageUrl = `https://nyaa.si${rel}`;
                                const pRes = await fetch(pageUrl, { headers: { 'Accept': 'text/html' }, signal });
                                if (!pRes.ok) continue;
                                const pHtml = await pRes.text();
                                const magMatch = pHtml.match(/magnet:\?xt=urn:btih:([A-Fa-f0-9]{40,})/);
                                const titleMatch = pHtml.match(/<h3[^>]*>([^<]+)<\/h3>/i) || pHtml.match(/<title>([^<]+)<\/title>/i);
                                const seedMatch = pHtml.match(/Seeders:\s*<span[^>]*>(\d+)<\/span>/i) || pHtml.match(/Seeders.*?(\d+)/i);
                                const sizeMatch = pHtml.match(/Size:\s*<span[^>]*>([^<]+)<\/span>/i) || pHtml.match(/Size.*?([\d\.]+\s*(GB|MB))/i);
                                if (magMatch) {
                                    out.push({
                                        addonName: 'Nyaa', addonId: 'inapp.nyaa', sourceLabel: 'Nyaa',
                                        name: titleMatch ? titleMatch[1].trim() : rel,
                                        title: titleMatch ? titleMatch[1].trim() : rel,
                                        isTorrent: true,
                                        infoHash: magMatch[1],
                                        fileIdx: null,
                                        trackers: [],
                                        size: sizeMatch ? sizeMatch[1] : '',
                                        seeders: seedMatch ? Number(seedMatch[1]) : null,
                                    });
                                }
                            } catch (_) { /* ignore */ }
                            await new Promise(r => setTimeout(r, Platform.isTV ? 400 : 300));
                        }
                    }
                }));
            }
        }

        const fallbackResults = await Promise.all(fallbackPromises);
        if (signal?.aborted) return [];

        const allFallbackStreams = [];
        fallbackResults.forEach(r => {
            if (Array.isArray(r)) allFallbackStreams.push(...r);
        });

        const combined = [...initialStreams, ...allFallbackStreams];

        // Sort: direct HTTP links first (most likely playable), then infoHash/torrent streams.
        // Within each group, prefer higher quality.
        const QUALITY_ORDER = { '4K': 0, '2160p': 0, '1080p': 1, '720p': 2, 'SD': 3, '480p': 3, 'Unknown': 4 };
        combined.sort((a, b) => {
            const aHttp = (a.url && a.url.startsWith('http')) ? 0 : 1;
            const bHttp = (b.url && b.url.startsWith('http')) ? 0 : 1;
            if (aHttp !== bHttp) return aHttp - bHttp;
            const aQ = QUALITY_ORDER[a.quality] ?? 4;
            const bQ = QUALITY_ORDER[b.quality] ?? 4;
            return aQ - bQ;
        });

        return combined;
    },
};

// Eagerly register all in-built addons and known aliases at module load time
registerInbuiltAddon(INBUILT_DEFAULT_ADDON);
INBUILT_ADDON_REGISTRY['addon.torrentio'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['Torrentio'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['addon.vidsrc'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['VidSrc'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['addon.streamer'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['inapp.streamer.torrentio_seeds'] = INBUILT_DEFAULT_ADDON;
INBUILT_ADDON_REGISTRY['inapp.streamer.vidsrc'] = INBUILT_DEFAULT_ADDON;

export const getInbuiltAddons = () => {
    // Dynamically register all in-built addons so their resolvers can be found
    // after being loaded from AsyncStorage (which strips functions).
    registerInbuiltAddon(INBUILT_DEFAULT_ADDON);
    INBUILT_ADDON_REGISTRY['addon.torrentio'] = INBUILT_DEFAULT_ADDON;
    INBUILT_ADDON_REGISTRY['Torrentio'] = INBUILT_DEFAULT_ADDON;
    INBUILT_ADDON_REGISTRY['addon.vidsrc'] = INBUILT_DEFAULT_ADDON;
    INBUILT_ADDON_REGISTRY['VidSrc'] = INBUILT_DEFAULT_ADDON;
    return [INBUILT_DEFAULT_ADDON];
};


