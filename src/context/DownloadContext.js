import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import * as Network from 'expo-network';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Linking as RNLinking, AppState, NativeModules } from 'react-native';
import { getFilenameFromUrl } from '../utils/formatters';
import { LEGACY_DEFAULT_ADDONS, fetchAddonManifest, getInbuiltAddons } from '../utils/addons';
import { validateStreamUrl } from '../utils/urlValidator';
import { logError, logWarning } from '../utils/logger';
import { isWithinDownloadWindow, formatScheduleWindow } from '../utils/downloadScheduler';

const getExtensionManager = () => require('../utils/ExtensionManager').extensionManager;
const getUpdateProvidersService = () => require('../utils/UpdateProviders').updateProvidersService;
const getCleanupStaleStorageKeys = () => require('../utils/storageMaintenance').cleanupStaleStorageKeys;

// Split contexts so bootstrap readiness, live download ticks, and app state/actions
// each notify only their own consumers without triggering root-tree re-renders.
const DownloadBootstrapContext = createContext({ isContextReady: false, initialOnboardingCompleted: null });
const DownloadDataContext = createContext({ downloads: [] });
const DownloadLikesContext = createContext({ likedItems: [] });
const DownloadAppContext = createContext(null);

export const useDownloadReady = () => useContext(DownloadBootstrapContext);
export const useDownloadData = () => useContext(DownloadDataContext);
export const useDownloadLikes = () => useContext(DownloadLikesContext);
export const useDownloadApp = () => useContext(DownloadAppContext);

// Merged hook kept for components/tests that need both halves. Prefer the two
// scoped hooks above in new code — this one re-renders on every progress tick.
export const useDownloads = () => {
  const { downloads } = useContext(DownloadDataContext);
  const app = useContext(DownloadAppContext);
  return useMemo(() => ({ ...(app || {}), downloads }), [app, downloads]);
};

// Persistence failures (full storage, quota, corrupt DB) used to be swallowed by
// `.catch(() => {})`, silently losing downloads/settings/addons. They now reach
// console.warn, which errorCapture routes into the in-app Error Logs.
const warnPersistFailure = (error) => {
  console.warn('[DownloadContext] Failed to persist state:', error?.message || error);
};

const STORAGE_KEY = '@adm_downloads_v1';
const SETTINGS_KEY = '@adm_settings_v1';
const DISCOVERED_STREMIO_HOST_KEY = '@adm_stremio_host_v1';
const ADDONS_KEY = '@adm_addons_v1';
const LIKES_KEY = '@adm_likes_v1';
const ONBOARDING_COMPLETED_KEY = '@adm_onboarding_completed';
// One-time migration: every previously-preset Stremio addon (the old 11 and
// the short-lived v1.2.42 curated four) is stripped so addons become fully
// manual — users re-add what they want from the Addons screen.
const ADDON_PRESETS_MIGRATION_KEY = '@adm_addon_presets_v3_manual_addons';
let cachedInferredHost = undefined;
const HTTP_URL_PATTERN = /^https?:\/\//i;
const MAGNET_URL_PATTERN = /^magnet:\?/i;
const INFO_HASH_PATTERN = /^[a-zA-Z0-9]{32,40}$/;
const SCAN_PROBE_TIMEOUT_MS = 2500;
const MAX_SUBNET_SCAN_HOSTS = 20;
const MAX_SUBNET_PROBE_BUDGET_MS = 8000;
const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const DEFAULT_GATEWAY_PORT = '3045';
const TORRENT_START_TIMEOUT_MS = 12000;
const TORRENT_START_MAX_RETRIES = 3;
const TORRENT_STATUS_TIMEOUT_MS = 9000;
const TORRENT_MAX_CONSECUTIVE_ERRORS = 8;
const TORRENT_MAX_STALLED_POLLS = 40;
const EXPLICIT_DOWNLOAD_DEEP_LINK_ROUTES = new Set(['download', 'add', 'add-download']);
const STALE_RECOVERY_STATUSES = new Set(['Downloading', 'Connecting', 'Finalizing']);
let downloadIdCounter = 0;

const createDownloadId = () => {
  downloadIdCounter = (downloadIdCounter + 1) % 1000000;
  return `${Date.now()}_${downloadIdCounter}_${Math.random().toString(36).slice(2, 6)}`;
};
// expo-file-system reports progress per written chunk (tens per second on a
// fast link). Each report re-renders every visible download card, so UI state
// updates are capped; completion/pause paths still write the final values.
const PROGRESS_UI_THROTTLE_MS = 250;

/**
 * Check if a URL has a scheme (protocol)
 * @param {string} value - URL to check
 * @returns {boolean} True if URL has a scheme (e.g., http://, https://)
 */
const hasScheme = (value) => /^[a-z][a-z0-9+.-]*:\/\//i.test(value || '');

/**
 * Check if hostname is a loopback address (localhost, 127.0.0.1, ::1)
 * @param {string} value - Hostname to check
 * @returns {boolean} True if hostname is loopback
 */
const isLoopbackHost = (value) => /^(127\.0\.0\.1|localhost|::1)$/i.test(value || '');

/**
 * Check if hostname is a private IPv4 address
 * Checks for: 10.x.x.x, 192.168.x.x, 172.16-31.x.x, 169.254.x.x
 * @param {string} value - Hostname to check
 * @returns {boolean} True if hostname is private IPv4
 */
const isPrivateIpv4Host = (value) => (
  /^10\./.test(value || '')
  || /^192\.168\./.test(value || '')
  || /^172\.(1[6-9]|2\d|3[0-1])\./.test(value || '')
  || /^169\.254\./.test(value || '')
);

/**
 * Check if value is an IPv4 address
 * @param {string} value - Value to check
 * @returns {boolean} True if value is IPv4 address format
 */
const isIpv4Address = (value) => /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value || '');

/**
 * Normalize server input by trimming whitespace
 * @param {string} value - Server input to normalize
 * @returns {string} Normalized server input
 */
const normalizeServerInput = (value) => {
  if (!value || typeof value !== 'string') return '';
  return value.trim();
};

/**
 * Parse server target from user input
 * Adds http:// scheme if missing and extracts hostname
 * @param {string} value - Server target (e.g., "192.168.1.1:3045" or "http://example.com")
 * @returns {Object|null} Parsed server with hostname, or null if invalid
 */
const parseServerTarget = (value) => {
  const normalized = normalizeServerInput(value);
  if (!normalized) return null;

  try {
    const withScheme = hasScheme(normalized) ? normalized : `http://${normalized}`;
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return null;
    return {
      hostname: parsed.hostname.toLowerCase(),
    };
  } catch (_) {
    return null;
  }
};

/**
 * Parse HTTP/HTTPS URL
 * @param {string} value - URL to parse
 * @returns {URL|null} Parsed URL object or null if invalid/non-HTTP
 */
const parseHttpUrl = (value) => {
  if (!value || typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    if (!/^https?:$/i.test(parsed.protocol)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
};

/**
 * Decode URL-encoded string, fallback to original if decoding fails
 * @param {string} value - Potentially encoded string
 * @returns {string} Decoded string or original value
 */
const decodeMaybeEncodedUrl = (value) => {
  if (!value || typeof value !== 'string') return '';
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
};

/**
 * Sanitize Stremio download URL
 * Validates and normalizes HTTP URLs for download
 * @param {string} value - URL to sanitize
 * @returns {string} Sanitized URL
 */
const sanitizeStremioDownloadUrl = (value) => {
  const parsed = parseHttpUrl(value);
  if (!parsed) return value;

  // Returning the URL as-is; we rely on native redirect handling for 307s.
  return parsed.toString();
};

/**
 * Decode Content-Disposition header part
 * Handles UTF-8 encoding and quoted strings
 * @param {string} value - Header part to decode
 * @returns {string} Decoded value
 */
const decodeDispositionPart = (value) => {
  if (!value) return '';
  try {
    return decodeURIComponent(value.replace(/^UTF-8''/i, '').replace(/^"(.*)"$/, '$1'));
  } catch (_) {
    return value.replace(/^"(.*)"$/, '$1');
  }
};

const filenameFromContentDisposition = (headerValue) => {
  if (!headerValue || typeof headerValue !== 'string') return '';
  const utf8Match = headerValue.match(/filename\*\s*=\s*([^;]+)/i);
  if (utf8Match?.[1]) {
    const decoded = decodeDispositionPart(utf8Match[1].trim());
    if (decoded) return decoded;
  }

  const plainMatch = headerValue.match(/filename\s*=\s*([^;]+)/i);
  if (plainMatch?.[1]) {
    const decoded = decodeDispositionPart(plainMatch[1].trim());
    if (decoded) return decoded;
  }

  return '';
};

const getLanIpFromStremioRocksHost = (hostname) => {
  if (!hostname || typeof hostname !== 'string') return '';
  const lower = hostname.toLowerCase();
  if (!lower.endsWith('.stremio.rocks')) return '';

  const withoutSuffix = lower.replace(/\.stremio\.rocks$/, '');
  const firstLabel = withoutSuffix.split('.')[0];
  if (!/^\d{1,3}-\d{1,3}-\d{1,3}-\d{1,3}$/.test(firstLabel)) return '';

  const octets = firstLabel.split('-').map((value) => Number(value));
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return '';
  }

  return octets.join('.');
};

const dedupeUrls = (items) => {
  const seen = new Set();
  return items.filter((value) => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const normalizeInfoHash = (rawValue) => {
  if (!rawValue || typeof rawValue !== 'string') return '';
  const clean = rawValue
    .trim()
    .replace(/^magnet:\?xt=urn:btih:/i, '')
    .replace(/^urn:btih:/i, '')
    .split(/[/?#&]/)[0]
    .trim();
  if (!INFO_HASH_PATTERN.test(clean)) return '';
  return clean.length === 40 ? clean.toLowerCase() : clean.toUpperCase();
};

const parseMagnetInput = (value) => {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();

  if (!MAGNET_URL_PATTERN.test(trimmed)) {
    const normalized = normalizeInfoHash(trimmed);
    if (!normalized) return null;
    return { infoHash: normalized, trackers: [] };
  }

  try {
    const parsed = new URL(trimmed);
    const xtValues = parsed.searchParams.getAll('xt');
    let infoHash = '';
    for (const xt of xtValues) {
      const match = String(xt || '').match(/urn:btih:([a-zA-Z0-9]{32,40})/i);
      if (match?.[1]) {
        infoHash = normalizeInfoHash(match[1]);
        if (infoHash) break;
      }
    }
    if (!infoHash) {
      const fallbackMatch = trimmed.match(/xt=urn:btih:([a-zA-Z0-9]{32,40})/i);
      if (fallbackMatch?.[1]) infoHash = normalizeInfoHash(fallbackMatch[1]);
    }
    if (!infoHash) return null;

    const trackers = dedupeUrls(parsed.searchParams.getAll('tr').map((item) => String(item || '').trim()).filter(Boolean))
      .sort((a, b) => a.localeCompare(b));
    return { infoHash, trackers };
  } catch (_) {
    return null;
  }
};

const parseGatewayBase = (value) => {
  if (!value || typeof value !== 'string') return '';
  const normalized = value.trim();
  if (!normalized) return '';

  try {
    const withScheme = hasScheme(normalized) ? normalized : `http://${normalized}`;
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return '';
    const port = parsed.port || DEFAULT_GATEWAY_PORT;
    return `http://${parsed.hostname}:${port}`;
  } catch (_) {
    const hostPort = normalized.replace(/^https?:\/\//i, '').split('/')[0];
    if (!hostPort) return '';
    const [host, explicitPort] = hostPort.split(':');
    if (!host) return '';
    return `http://${host}:${explicitPort || DEFAULT_GATEWAY_PORT}`;
  }
};

const buildGatewayTorrentStreamUrl = (gatewayBase, infoHash, trackers = [], fileIdx = null) => {
  if (!gatewayBase || !infoHash) return '';
  const queryParts = [`infoHash=${encodeURIComponent(infoHash)}`];
  if (fileIdx !== undefined && fileIdx !== null && String(fileIdx).trim() !== '') {
    queryParts.push(`fileIdx=${encodeURIComponent(String(fileIdx).trim())}`);
  }
  dedupeUrls(trackers).forEach((tracker) => {
    queryParts.push(`tr=${encodeURIComponent(tracker)}`);
  });
  return `${gatewayBase.replace(/\/+$/, '')}/api/stream?${queryParts.join('&')}`;
};

const fetchWithTimeout = async (input, init = {}, timeoutMs = 10000) => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = setTimeout(() => {
    try {
      controller?.abort();
    } catch (_) { }
  }, timeoutMs);
  try {
    const response = await fetch(input, {
      ...init,
      signal: controller?.signal || init.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
};

const buildSubnetHostScanOrder = (deviceIp, maxHosts = MAX_SUBNET_SCAN_HOSTS) => {
  if (!isIpv4Address(deviceIp)) return [];
  const octets = deviceIp.split('.').map((value) => Number(value));
  if (octets.length !== 4 || octets.some((item) => !Number.isInteger(item) || item < 0 || item > 255)) return [];

  const prefix = `${octets[0]}.${octets[1]}.${octets[2]}`;
  const current = octets[3];
  const hosts = [];
  const seen = new Set();

  const addHost = (lastOctet) => {
    if (hosts.length >= maxHosts) return;
    if (lastOctet < 1 || lastOctet > 254) return;
    if (lastOctet === current) return;
    if (seen.has(lastOctet)) return;
    seen.add(lastOctet);
    hosts.push(`${prefix}.${lastOctet}`);
  };

  for (let step = 1; step <= 254 && hosts.length < maxHosts; step += 1) {
    addHost(current - step);
    addHost(current + step);
  }

  return hosts;
};

const parseTotalSizeFromHeaders = (headers) => {
  if (!headers?.get) return 0;

  const contentRange = headers.get('content-range') || headers.get('Content-Range') || '';
  const rangeMatch = contentRange.match(/\/(\d+)\s*$/);
  if (rangeMatch?.[1]) {
    const value = Number(rangeMatch[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }

  const contentLength = Number(headers.get('content-length') || headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLength) && contentLength > 0) return contentLength;
  return 0;
};

const getHostFromCandidate = (candidate) => {
  const parsed = parseServerTarget(candidate);
  if (!parsed || isLoopbackHost(parsed.hostname)) return '';
  return parsed.hostname;
};

const inferLocalhostReplacementHost = () => {
  if (cachedInferredHost !== undefined) return cachedInferredHost;

  let resolved = '';
  try {
    const expoConstantsModule = require('expo-constants');
    const Constants = expoConstantsModule?.default || expoConstantsModule;
    const candidates = [
      Constants?.expoConfig?.hostUri,
      Constants?.expoGoConfig?.debuggerHost,
      Constants?.manifest2?.extra?.expoClient?.hostUri,
      Constants?.manifest?.debuggerHost,
      Constants?.manifest?.hostUri,
      Constants?.linkingUri,
    ];
    for (const candidate of candidates) {
      const host = getHostFromCandidate(candidate);
      if (host) {
        resolved = host;
        break;
      }
    }
  } catch (_) { }

  cachedInferredHost = resolved;
  return resolved;
};

const defaultSettings = {
  maxConcurrent: 3,
  autoRetry: true,
  darkMode: false,
  audioLanguage: 'None',
  wifiOnly: false,
  lowStorageWarning: true,
  downloadScheduleEnabled: false,
  downloadScheduleStart: 23,
  downloadScheduleEnd: 7,
  episodeAlerts: true,
};

export const DownloadProvider = ({ children }) => {
  const [downloads, setDownloads] = useState([]);
  const [settings, setSettings] = useState(defaultSettings);
  const [isContextReady, setIsContextReady] = useState(false);
  const [initialOnboardingCompleted, setInitialOnboardingCompleted] = useState(null);
  const [addons, setAddons] = useState([]);
  const [providers, setProviders] = useState([]);
  const downloadResumables = useRef({});
  const addDownloadRef = useRef(null);
  const inboundUrlHistory = useRef(new Set());
  const discoveredHostRef = useRef('');
  const providersUnsubRef = useRef(null);
  const providerInitTimerRef = useRef(null);
  const updateProvidersRef = useRef(null);

  const [isPlayerActive, setIsPlayerActive] = useState(false);
  const isPlayerActiveRef = useRef(false);
  useEffect(() => {
    isPlayerActiveRef.current = isPlayerActive;
  }, [isPlayerActive]);

  const downloadsRef = useRef([]);
  useEffect(() => {
    downloadsRef.current = downloads;
  }, [downloads]);

  const addonsRef = useRef([]);
  useEffect(() => {
    addonsRef.current = addons;
  }, [addons]);
  const inFlightAddonsRef = useRef(new Set());

  // Throttled persistence helpers. Reads the live array from a ref so a timer
  // scheduled in an older render can never write a stale snapshot.
  const lastSaveAtRef = useRef(0);
  const saveTimerRef = useRef(null);
  // Never write before the initial AsyncStorage read completes, and skip the
  // hydration commit so cold launch never serializes & writes unchanged data back to disk.
  const downloadsHydratedRef = useRef(false);
  const skipNextDownloadsPersistRef = useRef(false);
  const downloadsDirtyRef = useRef(false);
  const persistDownloadsNow = () => {
    if (!downloadsHydratedRef.current || !downloadsDirtyRef.current) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    lastSaveAtRef.current = Date.now();
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(downloadsRef.current)).catch((e) => {
      logError('Failed to save downloads', { error: e?.message }).catch(() => {});
    });
  };

  useEffect(() => {
    const handleAppStateChange = (nextState) => {
      if (nextState === 'background') {
        persistDownloadsNow();
      }
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    loadData();
    // Defer storage housekeeping + the provider manifest update check so launch
    // and the first screen render are not competing with them. Cleanup still
    // runs a couple of seconds in, long before it is needed.
    const deferredStartupTimer = setTimeout(() => {
      // Free pages held by dead pre-migration keys so AsyncStorage writes
      // cannot fail with SQLITE_FULL (logging/downloads persistence depend on it).
      getCleanupStaleStorageKeys()().catch(() => {});
      // Vega parity (App.tsx): check the provider repo for updated modules
      // periodically while the app is alive.
      const ups = getUpdateProvidersService();
      updateProvidersRef.current = ups;
      ups.startAutomaticUpdateCheck();
    }, 4500);
    return () => {
      clearTimeout(deferredStartupTimer);
      if (providerInitTimerRef.current) {
        clearTimeout(providerInitTimerRef.current);
        providerInitTimerRef.current = null;
      }
      if (typeof providersUnsubRef.current === 'function') {
        providersUnsubRef.current();
        providersUnsubRef.current = null;
      }
      updateProvidersRef.current?.stopAutomaticUpdateCheck?.();
    };
  }, []);

  useEffect(() => {
    processQueue();
  }, [downloads, settings.maxConcurrent]);

  // Throttled save: at most one write per 1.5 s while downloads update, plus a
  // guaranteed trailing write. Skips the initial AsyncStorage hydration commit.
  useEffect(() => {
    if (!downloadsHydratedRef.current) return;
    if (skipNextDownloadsPersistRef.current) {
      skipNextDownloadsPersistRef.current = false;
      return;
    }
    downloadsDirtyRef.current = true;
    const SAVE_THROTTLE_MS = 1500;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const elapsed = Date.now() - lastSaveAtRef.current;
    if (elapsed >= SAVE_THROTTLE_MS) {
      persistDownloadsNow();
    } else {
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        persistDownloadsNow();
      }, SAVE_THROTTLE_MS - elapsed);
    }
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [downloads]);

  // Best-effort flush on unmount so the last in-flight progress writes to disk.
  useEffect(() => () => {
    if (!downloadsHydratedRef.current || !downloadsDirtyRef.current) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(downloadsRef.current)).catch(warnPersistFailure);
  }, []);


  useEffect(() => {
    const enqueueInboundUrl = async (url) => {
      if (!url || typeof url !== 'string') return;
      const trimmedUrl = url.trim();
      if (!trimmedUrl) return;
      if (inboundUrlHistory.current.has(trimmedUrl)) return;
      inboundUrlHistory.current.add(trimmedUrl);

      let candidate = trimmedUrl;
      if (!HTTP_URL_PATTERN.test(candidate) && !MAGNET_URL_PATTERN.test(candidate)) {
        try {
          const parsed = new URL(candidate);
          const protocol = (parsed.protocol || '').toLowerCase();
          if (protocol !== 'admclone:') return;

          const routeKey = `${parsed.hostname || ''}${parsed.pathname || ''}`
            .toLowerCase()
            .replace(/^\/+|\/+$/g, '');
          if (!EXPLICIT_DOWNLOAD_DEEP_LINK_ROUTES.has(routeKey)) return;

          const nestedUrl = parsed.searchParams.get('url');
          const decodedNestedUrl = decodeMaybeEncodedUrl(nestedUrl).trim();
          if (!HTTP_URL_PATTERN.test(decodedNestedUrl) && !MAGNET_URL_PATTERN.test(decodedNestedUrl)) {
            return;
          }
          candidate = decodedNestedUrl;
        } catch (_) {
          return;
        }
      }

      if (MAGNET_URL_PATTERN.test(candidate)) {
        if (!parseMagnetInput(candidate)) return;
        await addDownloadRef.current?.(candidate, { silentDuplicate: true, source: 'deeplink' });
        return;
      }

      if (!HTTP_URL_PATTERN.test(candidate)) return;

      // Validate URL for security (SSRF prevention, protocol validation)
      const validation = validateStreamUrl(candidate, {
        allowPrivateIPs: false,
        requireHTTPS: false, // Allow HTTP for local development
      });

      if (!validation.valid) {
        console.warn(`[Deeplink] Rejected URL: ${validation.error}`);
        Alert.alert(
          'Invalid Link',
          `This link cannot be opened: ${validation.error}`,
          [{ text: 'OK' }]
        );
        return;
      }

      // Use sanitized URL from validation
      await addDownloadRef.current?.(validation.sanitizedUrl, { silentDuplicate: true, source: 'deeplink' });
    };

    RNLinking.getInitialURL().then((url) => {
      void enqueueInboundUrl(url);
    }).catch(() => { });

    const subscription = RNLinking.addEventListener('url', ({ url }) => {
      void enqueueInboundUrl(url);
    });

    return () => {
      subscription.remove();
    };
  }, []);

  // Cleanup on unmount: clear all timers and cancel active downloads
  useEffect(() => {
    return () => {
      // Clear all active download timers and cancel downloads
      Object.values(downloadResumables.current).forEach((entry) => {
        if (entry?.type === 'torrent') {
          entry.cancelled = true;
          if (entry.pollTimer) {
            clearTimeout(entry.pollTimer);
            entry.pollTimer = null;
          }
          if (entry.finalizeResumable) {
            try {
              entry.finalizeResumable.pauseAsync().catch(() => { });
            } catch (_) { }
          }
          // Attempt to stop gateway torrent (fire and forget)
          if (entry.gatewayBase && entry.infoHash) {
            const destroyUrl = `${entry.gatewayBase}/api/destroy?infoHash=${encodeURIComponent(entry.infoHash)}`;
            fetch(destroyUrl).catch(() => { });
          }
        } else {
          if (entry?.abortController) {
            try {
              entry.abortController.abort();
            } catch (_) { }
          }
          if (entry?.resumable) {
            // Cancel HTTP downloads
            try {
              entry.resumable.pauseAsync().catch(() => { });
            } catch (_) { }
          }
        }
      });
      // Clear the resumables map
      downloadResumables.current = {};
    };
  }, []);

  const resetStorage = async () => {
    try {
      await AsyncStorage.multiRemove([STORAGE_KEY, SETTINGS_KEY, ADDONS_KEY, DISCOVERED_STREMIO_HOST_KEY]);
      setDownloads([]);
      setSettings(defaultSettings);
      setAddons([]);
      discoveredHostRef.current = '';
      await installDefaultAddons();
      await logWarning('Storage reset by user');
      Alert.alert('Storage Reset', 'App data has been reset. The app will now restart with default settings.');
    } catch (error) {
      await logError('Failed to reset storage', { error: error?.message, stack: error?.stack });
      Alert.alert('Reset Failed', 'Could not reset app data. Please try reinstalling the app.');
    }
  };

  const loadData = async () => {
    let criticalError = false;
    let errorMessage = '';

    try {
      const [
        savedSettings,
        savedDownloads,
        savedDiscoveredHost,
        savedAddons,
        alreadyMigrated,
        savedLikes,
        savedOnboarding,
      ] = await AsyncStorage.multiGet([
        SETTINGS_KEY,
        STORAGE_KEY,
        DISCOVERED_STREMIO_HOST_KEY,
        ADDONS_KEY,
        ADDON_PRESETS_MIGRATION_KEY,
        LIKES_KEY,
        ONBOARDING_COMPLETED_KEY,
      ]).then((pairs) => pairs.map(([, value]) => value));

      setInitialOnboardingCompleted(savedOnboarding === 'true');

      if (savedLikes) {
        try {
          const parsedLikes = JSON.parse(savedLikes);
          setLikedItems(Array.isArray(parsedLikes) ? parsedLikes : []);
        } catch (_) {
          setLikedItems([]);
        }
      }

      if (savedSettings) {
        try {
          const parsedSettings = JSON.parse(savedSettings);
          const cleanSettings = parsedSettings && typeof parsedSettings === 'object' && !Array.isArray(parsedSettings) ? parsedSettings : {};
          const mergedSettings = { ...defaultSettings, ...cleanSettings };
          setSettings(mergedSettings);
        } catch (e) {
          setSettings(defaultSettings);
        }
      } else {
        setSettings(defaultSettings);
      }

      if (savedDownloads) {
        try {
          const parsed = JSON.parse(savedDownloads);
          const downloadsArray = Array.isArray(parsed) ? parsed : [];
          const sanitized = downloadsArray.map((d) => ({
            ...d,
            url: sanitizeStremioDownloadUrl(d.url || d.originalUrl || ''),
            status: STALE_RECOVERY_STATUSES.has(d.status) ? 'Paused' : d.status,
            type: 'http',
          }));
          skipNextDownloadsPersistRef.current = true;
          setDownloads(sanitized);
        } catch (e) {
          await logError('Failed to parse downloads', { error: e?.message, stack: e?.stack });
          skipNextDownloadsPersistRef.current = true;
          setDownloads([]);
        }
      } else {
        skipNextDownloadsPersistRef.current = true;
        setDownloads([]);
      }

      if (savedDiscoveredHost) {
        const normalized = savedDiscoveredHost.trim();
        if (isIpv4Address(normalized)) {
          discoveredHostRef.current = normalized;
        }
      }

      if (savedAddons) {
        try {
          let parsedAddons = JSON.parse(savedAddons);
          let userAddons = Array.isArray(parsedAddons) ? parsedAddons : [];

          // One-time cleanup: strip every previously-preset manifest addon so
          // addons become fully manual. Addons the user added themselves
          // (URLs outside the legacy preset list) are kept untouched.
          if (!alreadyMigrated) {
            const legacySet = new Set(LEGACY_DEFAULT_ADDONS);
            const trimmed = userAddons.filter(a => !a?.url || !legacySet.has(a.url));
            if (trimmed.length !== userAddons.length) {
              userAddons = trimmed;
              AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(userAddons)).catch(warnPersistFailure);
            }
            AsyncStorage.setItem(ADDON_PRESETS_MIGRATION_KEY, 'true').catch(warnPersistFailure);
          }

          // Inject inbuilt addons immediately so the UI is never blank while manifests load
          const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
          const immediateList = [...userAddons, ...inbuilt.filter(i => !userAddons.some(u => u.id === i.id))];
          setAddons(immediateList);

          // No preset addons are auto-installed anymore. The background
          // manifest fetch below only refreshes stored entries that pre-date
          // the `resources` capability field (used to skip catalog-only addons
          // during stream queries) — it never installs new addons.
          const legacyUrls = userAddons
            .filter(a => a.url && !Array.isArray(a.resources))
            .map(a => a.url);

          if (legacyUrls.length > 0) {
            // Fire-and-forget after startup settle so manifest fetches never trigger
            // Android CookieManager/WebView init during cold launch.
            setTimeout(() => {
              (async () => {
                try {
                  const settled = await Promise.allSettled(legacyUrls.map((url) => fetchAddonManifest(url)));
                  const freshManifests = settled
                    .filter(res => res.status === 'fulfilled' && res.value)
                    .map(res => res.value);

                  if (freshManifests.length > 0) {
                    let latestSaved = userAddons;
                    try {
                      const raw = await AsyncStorage.getItem(ADDONS_KEY);
                      if (raw) {
                        const parsed = JSON.parse(raw);
                        latestSaved = Array.isArray(parsed) ? parsed : userAddons;
                      }
                    } catch (_) { }

                    const freshByUrl = new Map(freshManifests.map(a => [a.url, a]));
                    const combined = latestSaved.map(a => freshByUrl.get(a.url) || a);
                    const freshInbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
                    const finalAddons = [...combined, ...freshInbuilt.filter(i => !combined.some(c => c.id === i.id))];
                    setAddons(finalAddons);
                    AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(combined)).catch(warnPersistFailure);
                  }
                } catch (_) { }
              })();
            }, 2800);
          }
        } catch (e) {
          console.warn('Failed to merge saved addons, installing defaults', e);
          await logWarning('Failed to merge saved addons', { error: e?.message });
          setAddons([]);
          await installDefaultAddons();
        }
      } else {
        await installDefaultAddons();
      }
    } catch (e) {
      await logError('Critical: Failed to load DownloadContext data', {
        error: e?.message,
        stack: e?.stack,
        name: e?.name
      });

      criticalError = true;
      errorMessage = e?.message || 'Unknown error occurred while loading app data';

      // Set fallback state to ensure app can continue
      skipNextDownloadsPersistRef.current = true;
      setDownloads([]);
      setSettings(defaultSettings);
      setAddons([]);

      // Install default addons as fallback
      try {
        await installDefaultAddons();
      } catch (addonError) {
        await logError('Failed to install default addons', {
          error: addonError?.message,
          stack: addonError?.stack
        });
      }
    } finally {
      downloadsHydratedRef.current = true;
      setIsContextReady(true);
      // Hydrate extension registry well after Discover paints & reveals so JSON/SQLite
      // init never competes with cold launch.
      if (providerInitTimerRef.current) clearTimeout(providerInitTimerRef.current);
      providerInitTimerRef.current = setTimeout(() => {
        providerInitTimerRef.current = null;
        const em = getExtensionManager();
        if (!providersUnsubRef.current && typeof em.onProvidersUpdated === 'function') {
          providersUnsubRef.current = em.onProvidersUpdated((updated) => {
            setProviders([...updated]);
          });
        }
        em.initialize()
          .then(() => {
            setProviders([...(em.installedProviders || [])]);
          })
          .catch((err) => {
            console.warn('[DownloadContext] Provider registry init failed:', err?.message);
          });
      }, 2200);
    }

    // Show user-visible error message with recovery options
    if (criticalError) {
      Alert.alert(
        'Initialization Error',
        `Failed to load app data: ${errorMessage}\n\nThe app will continue with default settings.`,
        [
          {
            text: 'Retry',
            onPress: () => {
              loadData();
            },
          },
          {
            text: 'Reset Storage',
            onPress: resetStorage,
            style: 'destructive',
          },
          {
            text: 'Continue with Defaults',
            style: 'cancel',
          },
        ],
        { cancelable: false }
      );
    }
  };

  const installDefaultAddons = async () => {
    // Addons are fully manual now — nothing is auto-installed. Only the
    // in-app "Streamer" aggregator (a non-manifest inbuilt addon) is present
    // out of the box; users add manifest addons themselves from the Addons
    // screen (Recommended list / custom manifest URL).
    const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
    setAddons(inbuilt);
    await AsyncStorage.setItem(ADDONS_KEY, JSON.stringify([]));
  };

  // Inbuilt (in-app) addons have IDs starting with 'inapp.' and no manifest URL.
  // They must NOT be persisted to AsyncStorage because JSON.stringify strips their
  // resolver functions; they are always re-injected at runtime via getInbuiltAddons().
  const isInbuiltAddon = (addon) => {
    if (!addon) return false;
    if (typeof addon.id === 'string' && addon.id.startsWith('inapp.')) return true;
    if (!addon.url) return true; // Inbuilt addons don't have a manifest URL
    return false;
  };

  const addAddon = async (manifestUrl) => {
    const normalizedUrl = (manifestUrl || '').trim().replace(/\/+$/, '');
    if (!normalizedUrl) return { success: false, reason: 'invalid_url' };

    const isSameAddonUrl = (a) => Boolean(a?.url && a.url.trim().replace(/\/+$/, '') === normalizedUrl);
    if (addonsRef.current.some(isSameAddonUrl) || inFlightAddonsRef.current.has(normalizedUrl)) {
      return { success: false, reason: 'already_exists' };
    }

    inFlightAddonsRef.current.add(normalizedUrl);
    try {
      const manifest = await fetchAddonManifest(normalizedUrl);

      if (addonsRef.current.some(isSameAddonUrl)) {
        return { success: false, reason: 'already_exists' };
      }

      let newAddon;
      let result;
      if (!manifest) {
        newAddon = {
          url: normalizedUrl,
          id: normalizedUrl,
          name: (() => {
            try { return new URL(normalizedUrl).hostname; } catch (_) { return 'Custom Addon'; }
          })(),
          version: '0.0.0',
          description: 'Offline / placeholder addon (manifest fetch failed)',
          logo: null,
          _offlineStub: true,
        };
        result = { success: true, partial: true, reason: 'fetch_failed_saved_stub' };
      } else {
        newAddon = manifest;
        result = { success: true };
      }

      const currentAddons = addonsRef.current;
      const nextPersisted = [...currentAddons.filter(a => !isInbuiltAddon(a)), newAddon];
      addonsRef.current = [...nextPersisted, ...currentAddons.filter(a => isInbuiltAddon(a))];

      setAddons((prevAddons) => {
        if (prevAddons.some(isSameAddonUrl)) {
          return prevAddons;
        }
        const toPersist = [...prevAddons.filter(a => !isInbuiltAddon(a)), newAddon];
        AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(toPersist)).catch(warnPersistFailure);
        return [...toPersist, ...prevAddons.filter(a => isInbuiltAddon(a))];
      });

      return result;
    } finally {
      inFlightAddonsRef.current.delete(normalizedUrl);
    }
  };

  const removeAddon = async (manifestUrl) => {
    setAddons((prevAddons) => {
      const newAddons = prevAddons.filter(a => a.url !== manifestUrl);
      AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(newAddons.filter(a => !isInbuiltAddon(a)))).catch(warnPersistFailure);
      return newAddons;
    });
  };

  const refreshAddons = async () => {
    const inbuilt = getInbuiltAddons ? getInbuiltAddons() : [];
    let latestSavedAddons = [];
    try {
      const raw = await AsyncStorage.getItem(ADDONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        latestSavedAddons = Array.isArray(parsed) ? parsed : [];
      }
    } catch (_) { }

    const refreshedUserPromises = latestSavedAddons.map(async (a) => {
      if (!a || !a.url) return a;
      try {
        const fetched = await fetchAddonManifest(a.url);
        return fetched || a;
      } catch (_) {
        return a;
      }
    });
    const refreshedUsers = await Promise.allSettled(refreshedUserPromises);
    const freshUserAddons = refreshedUsers
      .filter(r => r.status === 'fulfilled' && r.value)
      .map(r => r.value);

    // No preset addons anymore — refresh only the user-installed manifests.
    const combined = freshUserAddons;

    setAddons(() => {
      const finalAddons = [...combined, ...inbuilt.filter(i => !combined.some(c => c.id === i.id))];
      AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(combined)).catch(warnPersistFailure);
      return finalAddons;
    });

    return combined.length;
  };

  const updateSettings = async (newSettings) => {
    setSettings((prevSettings) => {
      const updated = { ...prevSettings, ...newSettings };
      AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(updated)).catch(warnPersistFailure);
      return updated;
    });
  };

  // Normalize and rewrite localhost URLs to LAN/remote if possible
  const normalizeUrl = (inputUrl) => {
    if (!inputUrl) return inputUrl;
    let trimmed = inputUrl.trim();

    return sanitizeStremioDownloadUrl(trimmed);
  };

  const probeDownloadEndpoint = async (candidateUrl, timeoutMs = SCAN_PROBE_TIMEOUT_MS) => {
    try {
      console.debug('[probe] probing', candidateUrl);
      // Each request owns its controller. Aborting the HEAD probe used to abort
      // the shared controller, so the GET fallback (servers that reject HEAD)
      // failed instantly with an AbortError and never produced a result.
      const request = async (method) => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = setTimeout(() => {
          try {
            controller?.abort();
          } catch (_) { }
        }, timeoutMs);

        try {
          const response = await fetch(candidateUrl, {
            method,
            signal: controller?.signal,
            headers: {
              Accept: '*/*',
              ...(method === 'GET' ? { Range: 'bytes=0-1' } : {}),
            },
          });

        const status = Number(response?.status || 0);
        console.debug('[probe] result', candidateUrl, method, status);
        let resolvedUrl = (
          response?.url && HTTP_URL_PATTERN.test(response.url)
        ) ? sanitizeStremioDownloadUrl(response.url) : candidateUrl;

        if (status >= 300 && status < 400) {
          const locationHeader = response?.headers?.get?.('location') || response?.headers?.get?.('Location');
          if (locationHeader) {
            try {
              resolvedUrl = sanitizeStremioDownloadUrl(new URL(locationHeader, candidateUrl).toString());
            } catch (_) { }
          }
        }

        const contentType = response?.headers?.get?.('content-type') || response?.headers?.get?.('Content-Type') || '';
        const totalSize = parseTotalSizeFromHeaders(response?.headers);
        const disposition = response?.headers?.get?.('content-disposition') || response?.headers?.get?.('Content-Disposition') || '';
        const filename = filenameFromContentDisposition(disposition);
        const ok = status >= 200 && status < 300;

        return { resolvedUrl, totalSize, filename, ok, contentType };
        } finally {
          clearTimeout(timer);
          try {
            if (controller) controller.abort();
          } catch (_) { }
        }
      };

      let headResult;
      try {
        headResult = await request('HEAD');
      } catch (e) {
        console.debug('[probe] HEAD failed for', candidateUrl, e?.message);
      }

      if (headResult?.ok) {
        return headResult;
      }

      let getResult;
      try {
        getResult = await request('GET');
      } catch (e) {
        console.debug('[probe] GET failed for', candidateUrl, e?.message);
        return { resolvedUrl: candidateUrl, totalSize: 0, filename: '', ok: false, error: e?.message || String(e) };
      }
      return getResult;
    } catch (e) {
      console.debug('[probe] network error for', candidateUrl, e);
      return { resolvedUrl: candidateUrl, totalSize: 0, filename: '', ok: false, error: e?.message || String(e) };
    }
  };

  const buildEndpointCandidates = async (normalizedUrl, originalUrl) => {
    const primary = parseHttpUrl(normalizedUrl);
    if (!primary) return [normalizedUrl];

    const candidates = [sanitizeStremioDownloadUrl(normalizedUrl)];

    if (isLoopbackHost(primary.hostname)) {
      const pathAndQuery = `${primary.pathname}${primary.search}`;
      const sourcePort = primary.port || '11470';

      const appendHostCandidate = (host, includeHttps = false) => {
        if (!host) return;

        const httpBase = `http://${host}:${sourcePort}${pathAndQuery}`;
        candidates.push(sanitizeStremioDownloadUrl(httpBase));

        if (sourcePort !== '11470') {
          candidates.push(sanitizeStremioDownloadUrl(`http://${host}:11470${pathAndQuery}`));
        }

        if (includeHttps) {
          candidates.push(sanitizeStremioDownloadUrl(`https://${host}:12470${pathAndQuery}`));
        }
      };

      const inferredHost = getHostFromCandidate(inferLocalhostReplacementHost());
      appendHostCandidate(discoveredHostRef.current, true);
      appendHostCandidate(inferredHost, true);

      // Common Android emulator host aliases for accessing host machine from emulator
      appendHostCandidate('10.0.2.2', false);
      appendHostCandidate('10.0.3.2', false);

      try {
        const deviceIp = await Network.getIpAddressAsync();
        const subnetHosts = buildSubnetHostScanOrder(deviceIp);
        for (const subnetHost of subnetHosts) {
          appendHostCandidate(subnetHost, false);
        }
      } catch (_) { }
    }

    const lanIp = getLanIpFromStremioRocksHost(primary.hostname);
    if (lanIp) {
      const originalParsed = parseHttpUrl(originalUrl);
      if (originalParsed) {
        const fromOriginal = new URL(primary.toString());
        fromOriginal.hostname = lanIp;
        fromOriginal.protocol = originalParsed.protocol;
        fromOriginal.port = originalParsed.port || (originalParsed.protocol === 'https:' ? '12470' : '11470');
        candidates.push(sanitizeStremioDownloadUrl(fromOriginal.toString()));
      }

      const httpsLan = new URL(primary.toString());
      httpsLan.hostname = lanIp;
      httpsLan.protocol = 'https:';
      httpsLan.port = '12470';
      candidates.push(sanitizeStremioDownloadUrl(httpsLan.toString()));

      const httpLan = new URL(primary.toString());
      httpLan.hostname = lanIp;
      httpLan.protocol = 'http:';
      httpLan.port = '11470';
      candidates.push(sanitizeStremioDownloadUrl(httpLan.toString()));
    }

    return dedupeUrls(candidates);
  };

  const findFirstReachableProbe = async (candidateUrls) => {
    const deduped = dedupeUrls(candidateUrls);
    if (!deduped.length) return null;

    const errors = {};
    const inferred = inferLocalhostReplacementHost();
    const priorityUrls = [];
    const remainingUrls = [];

    for (const url of deduped) {
      if (
        url.includes('127.0.0.1') ||
        url.includes('localhost') ||
        (inferred && url.includes(inferred)) ||
        (discoveredHostRef.current && url.includes(discoveredHostRef.current))
      ) {
        priorityUrls.push(url);
      } else {
        remainingUrls.push(url);
      }
    }

    // Try priority URLs first without batching to avoid connection queue starvation
    for (const pUrl of priorityUrls) {
      const result = await probeDownloadEndpoint(pUrl, 5000);
      if (result?.ok) return result;
      if (result?.error) errors[result.resolvedUrl] = result.error;
    }

    const BATCH_SIZE = 5;
    const cappedRemaining = remainingUrls.slice(0, MAX_SUBNET_SCAN_HOSTS);
    const probeDeadline = Date.now() + MAX_SUBNET_PROBE_BUDGET_MS;
    for (let i = 0; i < cappedRemaining.length; i += BATCH_SIZE) {
      if (Date.now() >= probeDeadline) break;
      const batch = cappedRemaining.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(batch.map((item) => probeDownloadEndpoint(item, SCAN_PROBE_TIMEOUT_MS)));

      const hit = results.find((entry) => entry?.ok);
      if (hit) return hit;

      results.forEach((r) => { if (r?.error) errors[r.resolvedUrl] = r.error; });
    }

    return { ok: false, allErrors: errors, tested: deduped };
  };

  const addDownload = async (url, options = {}) => {
    if (!url) return false;
    let normalizedUrl = normalizeUrl(url);
    const normalizedSource = options.source || 'manual';

    const magnetPayload = parseMagnetInput(normalizedUrl);
    if (magnetPayload) {
      let storedGatewayBase = '';
      try {
        const storedGatewayHost = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        storedGatewayBase = parseGatewayBase(storedGatewayHost || '');
      } catch (_) { }

      const inferredGatewayBase = parseGatewayBase(inferLocalhostReplacementHost());
      const discoveredGatewayBase = parseGatewayBase(discoveredHostRef.current ? `${discoveredHostRef.current}:${DEFAULT_GATEWAY_PORT}` : '');
      const gatewayBase = [`http://127.0.0.1:${DEFAULT_GATEWAY_PORT}`, storedGatewayBase, discoveredGatewayBase, inferredGatewayBase]
        .find((candidate) => Boolean(candidate));

      normalizedUrl = buildGatewayTorrentStreamUrl(gatewayBase, magnetPayload.infoHash, magnetPayload.trackers);
    }

    if (!HTTP_URL_PATTERN.test(normalizedUrl)) {
      if (!options.silentInvalid) {
        Alert.alert('Invalid link', 'Paste a valid HTTP/HTTPS URL or magnet link.');
      }
      return false;
    }

    // Fast-path: If this looks like a gateway/torrent API URL or any URL the user
    // explicitly asked to download (source = stremio-discover), skip the slow IP probe
    // and queue it immediately. The download will attempt and fail gracefully if unreachable.
    const isGatewayUrl = normalizedUrl.includes(':3045') || normalizedUrl.includes('/api/stream');
    const isStremioSource = normalizedSource === 'stremio-discover';

    if (isGatewayUrl || isStremioSource) {
      // Check duplicate against live ref (avoids stale closure after await)
      if (downloadsRef.current.some((d) => d.url === normalizedUrl && d.status !== 'Completed')) {
        if (!options.silentDuplicate) Alert.alert('Exists', 'This URL is already in the queue.');
        return false;
      }
      const filename = (options.filenameHint
        ? `${options.filenameHint.replace(/[^a-zA-Z0-9._\- ]/g, '_').substring(0, 80)}.mp4`
        : getFilenameFromUrl(normalizedUrl) || 'stream.mp4');
      const fileUri = (FileSystem.documentDirectory || '') + filename;
      const downloadId = createDownloadId();
      setDownloads((prev) => [{
        id: downloadId, url: normalizedUrl, originalUrl: url, type: 'http',
        filename, progress: 0, totalSize: 0, downloadedSize: 0,
        status: 'Queued', fileUri, addedAt: Date.now(), resumeData: null,
        headers: options.headers && typeof options.headers === 'object' ? options.headers : null,
        retries: 0, source: magnetPayload ? 'magnet' : normalizedSource,
      }, ...prev]);
      return true;
    }

    const candidates = await buildEndpointCandidates(normalizedUrl, url);
    let probeResult = await findFirstReachableProbe(candidates);

    if (!probeResult?.ok) {
      // Fallback: try direct fetch of the normalized URL in case probes fail (some servers reject HEAD/Range)
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timerId = setTimeout(() => { try { controller?.abort(); } catch (_) { } }, 8000);
        const resp = await fetch(normalizedUrl, { method: 'GET', signal: controller?.signal, headers: { Accept: '*/*' } });
        clearTimeout(timerId);
        if (resp && resp.status >= 200 && resp.status < 300) {
          // treat as reachable
          const totalSize = parseTotalSizeFromHeaders(resp.headers) || 0;
          const disposition = resp.headers?.get?.('content-disposition') || '';
          const filename = filenameFromContentDisposition(disposition) || getFilenameFromUrl(normalizedUrl);
          probeResult = { resolvedUrl: sanitizeStremioDownloadUrl(resp.url || normalizedUrl), totalSize, filename, ok: true };
        }
        // Only headers were needed. Without an explicit cancel, RN's NetworkingModule
        // keeps buffering the (multi-GB) response body into the Java heap until OOM.
        try { resp?.body?.cancel?.(); } catch (_) { }
        try { controller?.abort(); } catch (_) { }
      } catch (e) {
        console.warn('Direct fetch fallback failed for', normalizedUrl, e?.message || e);
      }
    }

    if (!probeResult?.ok && (normalizedUrl.includes(':11470') || normalizedUrl.includes(':3000') || options.force)) {
      // It's a Stremio torrent stream or custom API Gateway stream that might just be buffering slowly, or the user forced it.
      // We will guess the IP based on discoveredHostRef or the first candidate.
      let bestIp = discoveredHostRef.current;
      if (!bestIp) {
        try {
          const storedHost = await AsyncStorage.getItem('@adm_gateway_host_v1');
          if (storedHost && storedHost.trim()) {
            bestIp = storedHost
              .trim()
              .replace(/^https?:\/\//i, '')
              .split('/')[0]
              .split(':')[0];
          }
        } catch (_) { }
      }
      if (!bestIp) {
        bestIp = candidates[0] ? candidates[0].split('://')[1]?.split(':')[0] : '127.0.0.1';
      }
      let fallbackUrl = normalizedUrl;
      try {
        // Naive replace for RN compatibility without full URL polyfill if it's localhost (mainly for 11470 fallback)
        if (normalizedUrl.includes('127.0.0.1') || normalizedUrl.includes('localhost')) {
          fallbackUrl = normalizedUrl.replace(/127\.0\.0\.1|localhost/, bestIp);
        }
      } catch (e) { }

      probeResult = {
        resolvedUrl: fallbackUrl,
        totalSize: 0,
        filename: getFilenameFromUrl(fallbackUrl) || 'stream.mp4',
        ok: true
      };
    }

    if (!probeResult?.ok) {
      if (!options.silentInvalid) {
        Alert.alert(
          'Stream not reachable',
          `Tested ${probeResult?.tested?.length || 0} IPs. Last error: ${Object.values(probeResult?.allErrors || {})[0] || 'Unknown'}\n\nMake sure Stremio is allowed through your PC's firewall.`
        );
      }
      return false;
    }



    const resolvedUrl = probeResult?.resolvedUrl || normalizedUrl;
    const resolvedTotalSize = probeResult?.totalSize || 0;
    const resolvedFilename = probeResult?.filename || getFilenameFromUrl(resolvedUrl);

    // HLS detection: if the endpoint is an HLS manifest, try remote desktop downloader API first
    const contentType = (probeResult?.contentType || '').toLowerCase();
    const looksLikeHls = contentType.includes('m3u8') || contentType.includes('mpegurl') || resolvedUrl.toLowerCase().endsWith('.m3u8');

    if (looksLikeHls) {
      const tryServerApi = async (hostCandidate) => {
        if (!hostCandidate) return false;
        const hostParts = hostCandidate.split(':');
        const hostOnly = hostParts[0];
        const maybePorts = hostParts[1] ? [hostCandidate] : [`${hostOnly}:8189`, hostOnly];
        for (const hostWithPort of maybePorts) {
          const base = hostWithPort.startsWith('http') ? hostWithPort : `http://${hostWithPort}`;
          const apiUrl = `${base}/api?method=add-download&url=${encodeURIComponent(resolvedUrl)}&title=${encodeURIComponent(resolvedFilename)}`;
          try {
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const tid = setTimeout(() => { try { controller?.abort(); } catch (_) { } }, 8000);
            const resp = await fetch(apiUrl, { method: 'GET', signal: controller?.signal });
            clearTimeout(tid);
            // Body not needed — release the request immediately
            try { controller?.abort(); } catch (_) { }
            if (resp && resp.status === 200) return true;
          } catch (_) { }
        }
        return false;
      };

      const serverHosts = [];
      if (discoveredHostRef.current) serverHosts.push(discoveredHostRef.current);
      const inferred = inferLocalhostReplacementHost();
      if (inferred) serverHosts.push(inferred);

      for (const host of serverHosts) {
        try {
          const queued = await tryServerApi(host);
          if (queued) {
            if (!options.silentInvalid) {
              Alert.alert('Queued', 'HLS stream queued on the desktop downloader (server). Open the downloader on your PC to monitor progress.');
            }
            return true;
          }
        } catch (_) { }
      }
      // if remote queue failed, continue with local download attempt (will likely fail for HLS)
    }

    const resolvedParsed = parseHttpUrl(resolvedUrl);
    if (resolvedParsed && isPrivateIpv4Host(resolvedParsed.hostname)) {
      const nextHost = resolvedParsed.hostname;
      if (nextHost !== discoveredHostRef.current) {
        discoveredHostRef.current = nextHost;
        AsyncStorage.setItem(DISCOVERED_STREMIO_HOST_KEY, nextHost).catch(warnPersistFailure);
      }
    }

    if (downloadsRef.current.some((d) => d.url === resolvedUrl && d.status !== 'Completed')) {
      if (!options.silentDuplicate) {
        Alert.alert('Exists', 'This URL is already in the queue.');
      }
      return false;
    }

    const filename = resolvedFilename || (options.filenameHint ? `${options.filenameHint.replace(/[^a-zA-Z0-9._\- ]/g, '_').substring(0, 80)}.mp4` : 'download.mp4');
    const fileUri = (FileSystem.documentDirectory || '') + filename;
    const downloadId = createDownloadId();

    const newDownload = {
      id: downloadId,
      url: resolvedUrl,
      originalUrl: url,
      type: 'http',
      filename,
      progress: 0,
      totalSize: resolvedTotalSize,
      downloadedSize: 0,
      status: 'Queued',
      fileUri,
      addedAt: Date.now(),
      resumeData: null,
      retries: 0,
      source: magnetPayload ? 'magnet' : normalizedSource,
    };

    setDownloads((prev) => [newDownload, ...prev]);
    return true;
  };

  addDownloadRef.current = addDownload;

  const processQueue = () => {
    const activeCount = downloads.filter((d) => d.status === 'Downloading').length;
    if (activeCount >= settings.maxConcurrent) return;

    const nextInQueue = downloads.find((d) => d.status === 'Queued' && !downloadResumables.current[d.id]);
    if (nextInQueue) {
      void startDownload(nextInQueue);
    }
  };

  const stopGatewayTorrent = async (entry) => {
    if (!entry?.gatewayBase || !entry?.infoHash) return;
    const destroyUrl = `${entry.gatewayBase}/api/destroy?infoHash=${encodeURIComponent(entry.infoHash)}`;
    try {
      await fetchWithTimeout(destroyUrl, { method: 'GET' }, 5000);
    } catch (_) { }
  };

  const saveFileToDownloads = async (localUri, filename) => {
    try {
      if (Platform.OS === 'android') {
        // 1. Native AppStorage module saves directly to the public /storage/emulated/0/Download/ADM folder
        // and indexes with MediaStore.Downloads (API 29+) so it appears in device's phone storage "Downloads".
        if (NativeModules?.AppStorage?.saveToDownloads) {
          try {
            let cleanPath = (localUri || '').replace(/^file:\/\//, '');
            try {
              cleanPath = decodeURIComponent(cleanPath);
            } catch (_) { }
            const safeName = (filename || 'download.mp4').replace(/[\\/:*?"<>|]/g, '_');
            const result = await NativeModules.AppStorage.saveToDownloads(cleanPath, safeName, null);
            if (result && (result.filePath || result.fileUri)) {
              return {
                fileUri: result.fileUri || (result.filePath ? `file://${result.filePath}` : localUri),
                contentUri: result.contentUri || null,
                publicPath: result.filePath || safeName,
              };
            }
          } catch (nativeErr) {
            await logWarning('[DownloadContext] Native AppStorage.saveToDownloads failed, falling back to MediaLibrary', {
              error: nativeErr?.message,
              localUri,
              filename,
            });
          }
        }

        // 2. Fallback: Save to MediaLibrary
        let perm = await MediaLibrary.getPermissionsAsync();
        if (!perm.granted && perm.canAskAgain) {
          perm = await MediaLibrary.requestPermissionsAsync();
        }

        if (perm.granted) {
          try {
            const asset = await MediaLibrary.createAssetAsync(localUri);
            if (asset) {
              try {
                let album = await MediaLibrary.getAlbumAsync('Streamer');
                if (!album) {
                  await MediaLibrary.createAlbumAsync('Streamer', asset, false);
                } else {
                  await MediaLibrary.addAssetsToAlbumAsync([asset], album.id, false);
                }
              } catch (_) { }
              return {
                fileUri: asset.uri || asset.localUri || localUri,
                contentUri: asset.uri || null,
                publicPath: asset.filename || filename,
              };
            }
            await logWarning('MediaLibrary.createAssetAsync returned null', { localUri });
          } catch (e) {
            await logWarning('[MediaLibrary] createAssetAsync failed', { error: e?.message, localUri });
          }
        } else {
          Alert.alert(
            'Storage Permission Required',
            'Grant media/storage permission so downloaded videos are saved to your Downloads and Gallery. Go to App Settings -> Permissions -> Storage and allow access, then retry the download.'
          );
        }

        return false;
      }
      return false; // iOS / other
    } catch (e) {
      await logWarning('Failed to save to downloads (generic)', { error: e?.message });
      return false;
    }
  };

  const saveFileToMediaLibrary = async (localUri, filename) => {
    const res = await saveFileToDownloads(localUri, filename);
    if (!res) return false;
    return typeof res === 'object' ? (res.fileUri || res.contentUri || null) : res;
  };

  const downloadFileFromGateway = async (streamUrl, destPath, progressCb, downloadId) => {
    try {
      const callback = (p) => {
        try {
          const expected = p?.totalBytesExpectedToWrite || 0;
          const written = p?.totalBytesWritten || 0;
          const frac = expected > 0 ? Math.min(1, written / expected) : 0;
          if (typeof progressCb === 'function') progressCb(frac);
        } catch (_) {
          if (typeof progressCb === 'function') progressCb(0);
        }
      };
      const resumable = FileSystem.createDownloadResumable(streamUrl, destPath, {}, callback);
      const existingEntry = downloadId ? downloadResumables.current[downloadId] : null;
      if (existingEntry && existingEntry.type === 'torrent') {
        if (existingEntry.cancelled) return null;
        existingEntry.finalizeResumable = resumable;
      } else if (downloadId) {
        downloadResumables.current[downloadId] = { type: 'http', resumable };
      }
      try {
        const result = await resumable.downloadAsync();
        return result;
      } finally {
        if (downloadId) {
          const currentEntry = downloadResumables.current[downloadId];
          if (currentEntry && currentEntry.type === 'torrent') {
            if (currentEntry.finalizeResumable === resumable) {
              delete currentEntry.finalizeResumable;
            }
          } else {
            delete downloadResumables.current[downloadId];
          }
        }
      }
    } catch (e) {
      throw e;
    }
  };

  // --- Torrent/Gateway download via /api/download polling ---
  const startTorrentGatewayDownload = async (downloadItem) => {
    if (downloadResumables.current[downloadItem.id]) return;
    const state = {
      type: 'torrent',
      cancelled: false,
      pollTimer: null,
      consecutiveErrors: 0,
      stalledPolls: 0,
      lastDownloaded: 0,
      lastProgress: 0,
      restarted: false,
    };
    downloadResumables.current[downloadItem.id] = state;

    setDownloads((prev) => prev.map((d) =>
      d.id === downloadItem.id ? { ...d, status: 'Downloading' } : d
    ));

    // Extract gateway base URL and infoHash from the stream URL
    // e.g. http://127.0.0.1:3045/api/stream?infoHash=abc&fileIdx=0
    let gatewayBase = `http://127.0.0.1:${DEFAULT_GATEWAY_PORT}`;
    let infoHash = '';
    let fileIdx = null;
    let trackers = [];
    try {
      const parsed = new URL(downloadItem.url);
      gatewayBase = `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : `:${DEFAULT_GATEWAY_PORT}`}`;
      infoHash = normalizeInfoHash(parsed.searchParams.get('infoHash') || parsed.searchParams.get('hash') || '');
      fileIdx = parsed.searchParams.get('fileIdx');
      trackers = dedupeUrls(parsed.searchParams.getAll('tr').map((item) => String(item || '').trim()).filter(Boolean))
        .sort((a, b) => a.localeCompare(b));
    } catch (_) { }

    if (!infoHash) {
      const magnetPayload = parseMagnetInput(downloadItem.url);
      if (magnetPayload?.infoHash) {
        infoHash = magnetPayload.infoHash;
        trackers = magnetPayload.trackers || [];
      }
    }

    const failTorrentDownload = (message, title = 'Download Error') => {
      const activeState = downloadResumables.current[downloadItem.id];
      if (activeState) {
        if (activeState.cancelled) {
          if (activeState.pollTimer) clearTimeout(activeState.pollTimer);
          delete downloadResumables.current[downloadItem.id];
          return;
        }
        activeState.cancelled = true;
        if (activeState.pollTimer) clearTimeout(activeState.pollTimer);
        delete downloadResumables.current[downloadItem.id];
      } else if (state.cancelled) {
        return;
      }
      setDownloads((prev) => prev.map((d) =>
        d.id === downloadItem.id && (d.status === 'Downloading' || d.status === 'Finalizing' || d.status === 'Queued')
          ? { ...d, status: 'Error', speed: 0, failureReason: message }
          : d
      ));
      Alert.alert(title, message);
    };

    if (!infoHash) {
      failTorrentDownload('Could not extract torrent info hash from URL.');
      return;
    }

    state.gatewayBase = gatewayBase;
    state.infoHash = infoHash;

    const startQueryParts = [`infoHash=${encodeURIComponent(infoHash)}`];
    const statusQueryParts = [`infoHash=${encodeURIComponent(infoHash)}`];

    if (fileIdx !== null && fileIdx !== undefined && String(fileIdx).trim() !== '') {
      const idxParam = `fileIdx=${encodeURIComponent(String(fileIdx).trim())}`;
      startQueryParts.push(idxParam);
      statusQueryParts.push(idxParam);
    }

    trackers.forEach((tracker) => {
      startQueryParts.push(`tr=${encodeURIComponent(tracker)}`);
    });

    const startUrl = `${gatewayBase}/api/download?${startQueryParts.join('&')}`;
    const statusUrl = `${gatewayBase}/api/download/status?${statusQueryParts.join('&')}`;
    const pollInterval = 3000;

    const ensureDownloadStarted = async (contextLabel = 'start') => {
      let lastError = null;
      for (let attempt = 1; attempt <= TORRENT_START_MAX_RETRIES; attempt += 1) {
        try {
          const resp = await fetchWithTimeout(startUrl, { method: 'GET' }, TORRENT_START_TIMEOUT_MS);
          if (resp.ok || resp.status === 202 || resp.status === 409) {
            return true;
          }
          const errorText = await resp.text().catch(() => '');
          lastError = new Error(`Gateway returned ${resp.status}${errorText ? ` (${errorText.substring(0, 80)})` : ''}`);
        } catch (error) {
          lastError = error;
        }
        if (attempt < TORRENT_START_MAX_RETRIES) {
          // Exponential backoff: 1s, 2s, 4s...
          // Helps when gateway is under temporary load or recovering from errors.
          // eslint-disable-next-line no-await-in-loop
          await sleep(1000 * Math.pow(2, attempt - 1));
        }
      }
      throw new Error(`Failed to ${contextLabel} torrent download: ${lastError?.message || 'Unknown gateway error'}`);
    };

    try {
      await ensureDownloadStarted();
    } catch (error) {
      failTorrentDownload(error?.message || 'Failed to start torrent download.');
      return;
    }

    const poll = async () => {
      if (state.cancelled || downloadResumables.current[downloadItem.id] !== state) return;
      try {
        const resp = await fetchWithTimeout(statusUrl, { method: 'GET' }, TORRENT_STATUS_TIMEOUT_MS);
        if (state.cancelled || downloadResumables.current[downloadItem.id] !== state) return;
        if (resp.ok) {
          const data = await resp.json().catch(() => ({}));
          if (state.cancelled || downloadResumables.current[downloadItem.id] !== state) return;
          const rawProgress = Number(data.progress);
          // Backend gateway ALWAYS returns progress as a 0-100 integer.
          const progressValue = Number.isFinite(rawProgress) ? rawProgress / 100 : 0;
          const progress = Math.max(0, Math.min(1, progressValue));
          const downloaded = Number(data.downloaded || 0);
          const totalSize = Number(data.length || data.totalSize || 0);
          const numPeers = Number(data.numPeers || 0);
          const speed = Number(data.downloadSpeed || data.speed || 0);
          const done = Boolean(data.done) || progress >= 0.999;

          const madeProgress = downloaded > state.lastDownloaded || progress > state.lastProgress;
          state.lastDownloaded = Math.max(state.lastDownloaded, downloaded);
          state.lastProgress = Math.max(state.lastProgress, progress);
          state.stalledPolls = madeProgress ? 0 : state.stalledPolls + 1;
          state.consecutiveErrors = 0;

          const currentItem = downloadsRef.current.find((d) => d.id === downloadItem.id);
          if (!currentItem || (currentItem.status !== 'Downloading' && currentItem.status !== 'Queued')) {
            return;
          }
          const shouldFinalize = done;

          setDownloads((prev) => prev.map((d) => {
            if (d.id !== downloadItem.id) return d;
            if (d.status !== 'Downloading' && d.status !== 'Queued') return d; // paused/cancelled
            if (done) {
              return {
                ...d,
                status: 'Finalizing',
                progress: 1,
                downloadedSize: downloaded,
                totalSize: totalSize > 0 ? totalSize : d.totalSize,
                speed: 0,
                numPeers,
              };
            }
            return {
              ...d,
              progress,
              downloadedSize: downloaded,
              totalSize: totalSize > 0 ? totalSize : d.totalSize,
              speed,
              numPeers,
            };
          }));

          if (shouldFinalize) {
            // Gateway reports torrent finished. Download the file into app storage,
            // then move it to the public downloads folder.
            const streamUrl = `${gatewayBase}/api/stream?infoHash=${encodeURIComponent(infoHash)}${fileIdx !== null && fileIdx !== undefined && String(fileIdx).trim() !== '' ? `&fileIdx=${fileIdx}` : ''}`;
            // Declare tmpPath OUTSIDE try so the catch block can clean it up on failure.
            const tmpName = `tmp_${downloadItem.id}_${downloadItem.filename}`;
            const tmpPath = (FileSystem.documentDirectory || '') + tmpName;

            try {
              const localResult = await downloadFileFromGateway(streamUrl, tmpPath, null, downloadItem.id);
              const stillActive = !state.cancelled && downloadsRef.current.some((d) => d.id === downloadItem.id);
              if (!stillActive) {
                const cleanupUri = localResult?.uri || tmpPath;
                if (cleanupUri) {
                  try { await FileSystem.deleteAsync(cleanupUri, { idempotent: true }); } catch (_) { }
                }
                return;
              }

              if (localResult && localResult.uri) {
                const saveResult = await saveFileToDownloads(localResult.uri, downloadItem.filename);
                if (state.cancelled || !downloadsRef.current.some((d) => d.id === downloadItem.id)) {
                  try { await FileSystem.deleteAsync(localResult.uri, { idempotent: true }); } catch (_) { }
                  return;
                }
                if (saveResult && saveResult.fileUri) {
                  try { await FileSystem.deleteAsync(localResult.uri, { idempotent: true }); } catch (_) { }
                  completeDownload(downloadItem.id, saveResult);
                } else {
                  // If saving to public storage failed, keep the file in app storage by moving it to the 'fileUri'
                  try {
                    await FileSystem.moveAsync({ from: localResult.uri, to: downloadItem.fileUri });
                    completeDownload(downloadItem.id);
                  } catch (_) {
                    // If move also fails, preserve the temp file path so playback/retry has a real file
                    completeDownload(downloadItem.id, localResult.uri);
                  }
                }
              } else {
                try { await FileSystem.deleteAsync(tmpPath, { idempotent: true }); } catch (_) { }
                failTorrentDownload('Torrent completed but saving to device failed.');
              }
            } catch (err) {
              await logError('Failed to fetch finished gateway torrent', { error: err?.message, downloadId: downloadItem.id });
              // Clean up the partial temp file so it doesn't occupy internal storage
              try { await FileSystem.deleteAsync(tmpPath, { idempotent: true }); } catch (_) { }
              failTorrentDownload('Torrent completed but saving to device failed.');
            } finally {
              try { stopGatewayTorrent(state).catch(() => { }); } catch (_) { }
              if (downloadResumables.current[downloadItem.id] === state) {
                delete downloadResumables.current[downloadItem.id];
              }
            }
            return;
          }

          if (state.stalledPolls >= TORRENT_MAX_STALLED_POLLS) {
            if (!state.restarted) {
              state.restarted = true;
              state.stalledPolls = 0;
              await ensureDownloadStarted('restart stalled');
            } else {
              failTorrentDownload('Torrent download stalled with no progress. Try a different stream or source.');
              return;
            }
          }
        } else {
          state.consecutiveErrors += 1;
          if (resp.status === 404 && state.consecutiveErrors <= 2) {
            await ensureDownloadStarted('restart missing torrent');
          }
          if (state.consecutiveErrors > TORRENT_MAX_CONSECUTIVE_ERRORS) {
            failTorrentDownload(`Torrent status failed repeatedly (${resp.status}).`);
            return;
          }
        }
      } catch (error) {
        state.consecutiveErrors += 1;
        if (state.consecutiveErrors > TORRENT_MAX_CONSECUTIVE_ERRORS) {
          failTorrentDownload(`Failed to poll torrent progress: ${error?.message || 'Network error'}.`);
          return;
        }
      }

      if (!state.cancelled && downloadResumables.current[downloadItem.id]) {
        const nextDelay = pollInterval * Math.min(3, 1 + state.consecutiveErrors);
        state.pollTimer = setTimeout(poll, nextDelay);
      }
    };
    state.pollTimer = setTimeout(poll, pollInterval);
  };

  const startDownload = async (downloadItem) => {
    let controlEntry = null;
    let isAborted = () => false;
    let cleanupAbortedDownload = async () => {};

    try {
      if (!isWithinDownloadWindow(settings)) {
        const windowLabel = formatScheduleWindow(settings);
        Alert.alert('Download Scheduled', `"${downloadItem.filename}" paused: scheduled for ${windowLabel}.`);
        setDownloads((prev) => prev.map((d) => (
          d.id === downloadItem.id
            ? { ...d, status: 'Paused', failureReason: `Scheduled (${windowLabel})` }
            : d
        )));
        return;
      }

      // Route torrent gateway downloads differently — can't use FileSystem on a live stream
      const isGatewayStream = downloadItem.url &&
        (downloadItem.url.includes(':3045') || downloadItem.url.includes('/api/stream'));
      if (isGatewayStream) {
        return await startTorrentGatewayDownload(downloadItem);
      }

      if (downloadResumables.current[downloadItem.id]) return;

      controlEntry = {
        type: 'http',
        starting: true,
        cancelled: false,
        paused: false,
        abortController: null,
        resumable: null,
      };
      downloadResumables.current[downloadItem.id] = controlEntry;

      isAborted = () => {
        if (controlEntry.cancelled || controlEntry.paused) return true;
        if (downloadResumables.current[downloadItem.id] !== controlEntry) return true;
        const current = downloadsRef.current.find((d) => d.id === downloadItem.id);
        return !current || current.status === 'Paused' || current.status === 'Error' || current.status === 'Completed';
      };

      cleanupAbortedDownload = async () => {
        if (downloadResumables.current[downloadItem.id] === controlEntry) {
          delete downloadResumables.current[downloadItem.id];
        }
        const stillExists = downloadsRef.current.some((d) => d.id === downloadItem.id);
        const wasCancelled = !stillExists || (controlEntry.cancelled && !controlEntry.paused);
        const shouldDeletePartial = wasCancelled || (!controlEntry.resumable && !downloadItem.resumeData);
        if (shouldDeletePartial && downloadItem?.fileUri) {
          try { await FileSystem.deleteAsync(downloadItem.fileUri, { idempotent: true }); } catch (_) { }
        }
      };

      setDownloads((prev) => prev.map((d) => (
        d.id === downloadItem.id ? { ...d, status: 'Downloading' } : d
      )));

      let startupTimer = null;
      const clearStartupTimer = () => {
        if (startupTimer) {
          clearTimeout(startupTimer);
          startupTimer = null;
        }
      };

      let lastProgressEmitAt = 0;
      const callback = (downloadProgress) => {
        const expected = downloadProgress?.totalBytesExpectedToWrite || 0;
        const written = downloadProgress?.totalBytesWritten || 0;
        const progress = expected > 0 ? Math.min(1, written / expected) : 0;

        if (written > 0) {
          clearStartupTimer();
        }

        const now = Date.now();
        if (now - lastProgressEmitAt < PROGRESS_UI_THROTTLE_MS) return;
        lastProgressEmitAt = now;

        setDownloads((prev) => prev.map((item) => {
          if (item.id !== downloadItem.id) return item;
          return {
            ...item,
            progress,
            downloadedSize: written,
            totalSize: expected > 0 ? expected : item.totalSize,
          };
        }));
      };

      // Wi-Fi Only constraint check (Phase 4)
      if (settings?.wifiOnly) {
        try {
          const net = await Network.getNetworkStateAsync();
          if (isAborted()) {
            await cleanupAbortedDownload();
            return;
          }
          if (net?.isConnected && net?.type !== Network.NetworkStateType.WIFI) {
            delete downloadResumables.current[downloadItem.id];
            Alert.alert('Wi-Fi Only Enabled', `"${downloadItem.filename}" paused: Wi-Fi Only is active.`);
            setDownloads((prev) => prev.map((d) => d.id === downloadItem.id ? { ...d, status: 'Paused', failureReason: 'Paused (Wi-Fi Only enabled)' } : d));
            return;
          }
        } catch (_) {}
      }

      if (isAborted()) {
        await cleanupAbortedDownload();
        return;
      }

      // Low storage warning check (Phase 4)
      if (settings?.lowStorageWarning && FileSystem.getFreeDiskStorageAsync) {
        try {
          const freeBytes = await FileSystem.getFreeDiskStorageAsync();
          if (isAborted()) {
            await cleanupAbortedDownload();
            return;
          }
          if (freeBytes > 0 && freeBytes < 250 * 1024 * 1024) {
            Alert.alert('Low Storage Warning', `Device has less than 250MB free space. Download may fail if space runs out.`);
          }
        } catch (_) {}
      }

      if (isAborted()) {
        await cleanupAbortedDownload();
        return;
      }

      let downloadResumable;

      // Resolve the final URL by following redirects (Real-Debrid, Stremio, CDN all redirect)
      let finalUrl = downloadItem.url;

      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        controlEntry.abortController = controller;
        const timer = setTimeout(() => { try { controller?.abort(); } catch (_) { } }, 12000);
        const probeHeaders = {
          ...(downloadItem.headers && typeof downloadItem.headers === 'object' ? downloadItem.headers : {}),
          Range: 'bytes=0-0',
        };
        try {
          const headResp = await fetch(finalUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: controller?.signal,
            headers: probeHeaders,
          });
          // `url` on the response is the final URL after all redirects
          if (headResp.url && headResp.url !== finalUrl) {
            finalUrl = headResp.url;
          }
          // Only the final URL is needed — servers that ignore the Range header would
          // otherwise stream the whole file into the Java heap until OOM.
          try { headResp?.body?.cancel?.(); } catch (_) { }
          try { controller?.abort(); } catch (_) { }
        } finally {
          clearTimeout(timer);
          if (controlEntry.abortController === controller) {
            controlEntry.abortController = null;
          }
        }
      } catch (_) {
        // Couldn't follow redirects — try with the original URL anyway
      }

      if (isAborted()) {
        await cleanupAbortedDownload();
        return;
      }

      // Use createDownloadResumable API and pass resumeData + stream headers when available.
      const downloadOpts = downloadItem.headers && typeof downloadItem.headers === 'object'
        ? { headers: downloadItem.headers }
        : {};
      try {
        const resumeData = downloadItem.resumeData ? JSON.parse(downloadItem.resumeData) : undefined;
        downloadResumable = FileSystem.createDownloadResumable(
          finalUrl,
          downloadItem.fileUri,
          downloadOpts,
          callback,
          resumeData
        );
      } catch (err) {
        // Fallback: try without resume data if parsing fails
        downloadResumable = FileSystem.createDownloadResumable(
          finalUrl,
          downloadItem.fileUri,
          downloadOpts,
          callback
        );
      }

      if (isAborted()) {
        await cleanupAbortedDownload();
        return;
      }

      controlEntry.starting = false;
      controlEntry.resumable = downloadResumable;

      try {
        const startupGuard = new Promise((_, reject) => {
          startupTimer = setTimeout(() => {
            reject(new Error('DOWNLOAD_START_TIMEOUT'));
          }, 40000);
        });

        const result = await Promise.race([downloadResumable.downloadAsync(), startupGuard]);
        if (isAborted()) {
          await cleanupAbortedDownload();
          return;
        }
        if (result && result.uri) {
          const saveResult = await saveFileToDownloads(downloadItem.fileUri, downloadItem.filename);
          if (isAborted()) {
            await cleanupAbortedDownload();
            return;
          }
          if (saveResult && saveResult.fileUri) {
            // File was moved to the public downloads folder / media library — remove the copy in internal storage
            if (saveResult.fileUri !== downloadItem.fileUri) {
              try { await FileSystem.deleteAsync(downloadItem.fileUri, { idempotent: true }); } catch (_) { }
            }
            completeDownload(downloadItem.id, saveResult);
          } else {
            // MediaLibrary save failed (permission denied or error).
            // Keep the file in documentDirectory as a last resort and complete.
            completeDownload(downloadItem.id);
          }
        }
      } catch (innerErr) {
        if (innerErr?.message === 'DOWNLOAD_START_TIMEOUT') {
          try {
            await downloadResumable.pauseAsync();
          } catch (_) { }
        }
        throw innerErr; // Re-throw to be caught by the new global catch handle below
      } finally {
        clearStartupTimer();
      }

    } catch (e) {
      if (isAborted()) {
        await cleanupAbortedDownload();
        return;
      }

      await logError('[DownloadContext] Fatal error starting download', {
        error: e?.message,
        stack: e?.stack,
        downloadId: downloadItem?.id,
        filename: downloadItem?.filename
      });

      // Delete the partial file from internal storage so it does not accumulate
      // as orphaned data. Only skip deletion for timeout (file likely empty/not written).
      if (e?.message !== 'DOWNLOAD_START_TIMEOUT' && downloadItem?.fileUri) {
        try { await FileSystem.deleteAsync(downloadItem.fileUri, { idempotent: true }); } catch (_) { }
      }

      let alertConfig = null;
      setDownloads((prev) => prev.map((d) => {
        if (d.id !== downloadItem.id) return d;
        if (d.status !== 'Downloading' && d.status !== 'Queued') return d;

        const retries = (d.retries || 0) + 1;
        const errMsg = e?.message || String(e) || 'Unknown system error';

        let friendlyReason = 'Download failed.';
        if (e?.message === 'DOWNLOAD_START_TIMEOUT') {
          friendlyReason = 'Download timed out. Host did not respond in time.';
        } else if (errMsg.includes('Network request failed') || errMsg.includes('ENOTFOUND')) {
          friendlyReason = 'Network disconnected or host unreachable.';
        } else if (errMsg.includes('403') || errMsg.includes('Forbidden')) {
          friendlyReason = 'Access forbidden (link expired or blocked).';
        } else if (errMsg.includes('404')) {
          friendlyReason = 'Source file not found on server.';
        } else if (errMsg.includes('ENOSPC') || errMsg.includes('storage') || errMsg.includes('space')) {
          friendlyReason = 'Device storage is full.';
        } else {
          friendlyReason = errMsg.substring(0, 120);
        }

        if (e?.message === 'DOWNLOAD_START_TIMEOUT') {
          alertConfig = ['Download timed out', `"${downloadItem.filename}" did not start. The stream may need VPN or Debrid access.`];
          return { ...d, status: 'Error', retries, error: errMsg, failureReason: friendlyReason };
        }

        if (settings.autoRetry && retries <= 1) {
          return { ...d, status: 'Queued', retries, failureReason: 'Auto-retrying download...' };
        }

        alertConfig = ['Download failed', `"${downloadItem.filename}"\n${errMsg.substring(0, 120)}`];
        return { ...d, status: 'Error', retries, error: errMsg, failureReason: friendlyReason };
      }));

      if (alertConfig) {
        Alert.alert(alertConfig[0], alertConfig[1]);
      }

      if (downloadResumables.current[downloadItem.id] === controlEntry) {
        delete downloadResumables.current[downloadItem.id];
      }
      // Note: Calling setDownloads will trigger the useEffect for processQueue(), automatically freeing the slot
    }
  };

  const pauseDownload = async (id) => {
    const entry = downloadResumables.current[id];

    // Handle torrent gateway downloads (polling-based)
    if (entry?.type === 'torrent') {
      entry.cancelled = true;
      if (entry.pollTimer) clearTimeout(entry.pollTimer);
      if (entry.finalizeResumable) {
        try {
          await entry.finalizeResumable.pauseAsync();
        } catch (_) { }
      }
      await stopGatewayTorrent(entry);
      delete downloadResumables.current[id];
      setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'Paused', speed: 0 } : d)));
      return;
    }

    if (entry?.abortController) {
      try { entry.abortController.abort(); } catch (_) { }
    }

    const resumable = entry?.resumable;

    if (resumable) {
      entry.paused = true;
      entry.cancelled = true;
      try {
        const resumeData = await resumable.pauseAsync();
        setDownloads((prev) => prev.map((d) => (
          d.id === id ? { ...d, status: 'Paused', resumeData: JSON.stringify(resumeData) } : d
        )));
      } catch (e) {
        await logError('Pause failed', { error: e?.message, stack: e?.stack, downloadId: id });
      }
      delete downloadResumables.current[id];
      return;
    }

    if (entry) {
      entry.paused = true;
      entry.cancelled = true;
      delete downloadResumables.current[id];
    }

    setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'Paused' } : d)));
  };

  const resumeDownload = (id) => {
    setDownloads((prev) => prev.map((d) => (
      d.id === id ? { ...d, status: 'Queued' } : d
    )));
  };

  const cancelDownload = async (id) => {
    const entry = downloadResumables.current[id];

    // Handle torrent gateway downloads (polling-based)
    if (entry?.type === 'torrent') {
      entry.cancelled = true;
      if (entry.pollTimer) clearTimeout(entry.pollTimer);
      if (entry.finalizeResumable) {
        try {
          await entry.finalizeResumable.pauseAsync();
        } catch (_) { }
      }
      await stopGatewayTorrent(entry);
    } else if (entry) {
      entry.cancelled = true;
      if (entry.abortController) {
        try { entry.abortController.abort(); } catch (_) { }
      }
    }

    const resumable = entry?.resumable;
    if (resumable) {
      try {
        await resumable.pauseAsync();
      } catch (_) { }
    }
    delete downloadResumables.current[id];

    const item = downloadsRef.current.find((d) => d.id === id);
    if (item) {
      if (Platform.OS === 'android' && NativeModules?.AppStorage?.deleteDownload) {
        try {
          NativeModules.AppStorage.deleteDownload(item.fileUri, item.contentUri || null).catch(() => {});
        } catch (_) {}
      }
      if (item.fileUri) {
        try {
          await FileSystem.deleteAsync(item.fileUri, { idempotent: true });
        } catch (_) { }
      }
      if (item.filename) {
        const tmpPath = (FileSystem.documentDirectory || '') + `tmp_${id}_${item.filename}`;
        try {
          await FileSystem.deleteAsync(tmpPath, { idempotent: true });
        } catch (_) { }
      }
    }

    setDownloads((prev) => prev.filter((d) => d.id !== id));
  };

  const completeDownload = (id, newUriOrResult = null) => {
    setDownloads((prev) => prev.map((d) => {
      if (d.id !== id) return d;
      let newFileUri = d.fileUri;
      let newContentUri = d.contentUri || null;
      let newPublicPath = d.publicPath || null;
      if (typeof newUriOrResult === 'string') {
        newFileUri = newUriOrResult;
      } else if (newUriOrResult && typeof newUriOrResult === 'object') {
        if (newUriOrResult.fileUri) newFileUri = newUriOrResult.fileUri;
        if (newUriOrResult.contentUri) newContentUri = newUriOrResult.contentUri;
        if (newUriOrResult.publicPath) newPublicPath = newUriOrResult.publicPath;
      }
      return {
        ...d,
        status: 'Completed',
        progress: 1,
        downloadedSize: d.totalSize || d.downloadedSize,
        resumeData: null,
        retries: 0,
        fileUri: newFileUri,
        ...(newContentUri ? { contentUri: newContentUri } : {}),
        ...(newPublicPath ? { publicPath: newPublicPath } : {}),
      };
    }));
    delete downloadResumables.current[id];
  };

  const clearCompleted = () => {
    setDownloads((prev) => {
      const remaining = prev.filter((d) => d.status !== 'Completed');
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(remaining)).catch(warnPersistFailure);
      return remaining;
    });
  };

  const [likedItems, setLikedItems] = useState([]);

  const toggleLikeItem = (item) => {
    if (!item) return;
    const itemId = item.id || item.imdb_id || item.imdbId;
    if (!itemId) return;
    setLikedItems((prev) => {
      const exists = prev.some((x) => x.id === itemId);
      let updated;
      if (exists) {
        updated = prev.filter((x) => x.id !== itemId);
      } else {
        const cleanItem = {
          id: itemId,
          name: item.name || item.title || '',
          poster: item.poster || '',
          background: item.background || '',
          type: item.type || 'movie',
          year: item.year || '',
          imdbRating: item.imdbRating || '',
          genres: item.genres || item.genre || [],
        };
        updated = [cleanItem, ...prev];
      }
      AsyncStorage.setItem('@adm_likes_v1', JSON.stringify(updated)).catch(warnPersistFailure);
      return updated;
    });
  };

  const installProvider = async (provider) => {
    const em = getExtensionManager();
    await em.installProvider(provider);
    setProviders([...em.installedProviders]);
  };

  const uninstallProvider = async (providerValue) => {
    const em = getExtensionManager();
    await em.uninstallProvider(providerValue);
    setProviders([...em.installedProviders]);
  };

  const toggleProvider = async (providerValue, isEnabled) => {
    const em = getExtensionManager();
    const promise = em.toggleProvider(providerValue, isEnabled);
    setProviders([...em.installedProviders]);
    await promise;
  };

  const toggleAddon = async (addonIdentifier, isEnabled) => {
    setAddons((prevAddons) => {
      const nextAddons = prevAddons.map(a => {
        const idMatches = (a.id && a.id === addonIdentifier) || (a.url && a.url === addonIdentifier);
        if (!idMatches) return a;
        const currentEnabled = a.enabled !== false;
        const targetEnabled = isEnabled !== undefined ? Boolean(isEnabled) : !currentEnabled;
        return { ...a, enabled: targetEnabled };
      });
      AsyncStorage.setItem(ADDONS_KEY, JSON.stringify(nextAddons.filter(a => !isInbuiltAddon(a)))).catch(warnPersistFailure);
      return nextAddons;
    });
  };

  const enableAllProviders = async () => {
    const em = getExtensionManager();
    await em.enableAllProviders();
    setProviders([...em.installedProviders]);
  };

  const syncProviders = async (force = false) => {
    const em = getExtensionManager();
    await em.syncManifestProviders(force);
    setProviders([...em.installedProviders]);
  };

  const addClipDownload = async (clipData) => {
    if (!clipData || !clipData.fileUri) return;
    const newDownload = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      filename: clipData.filename,
      url: clipData.fileUri,
      fileUri: clipData.fileUri,
      publicUri: clipData.publicUri || null,
      status: 'Completed',
      progress: 100,
      totalBytes: clipData.size || 0,
      totalSize: clipData.size || 0,
      downloadedBytes: clipData.size || 0,
      isClip: true,
      clipDuration: clipData.clipDuration || '00:30',
      durationSec: clipData.durationSec || 30,
      startTimeFormatted: clipData.startTimeFormatted || '00:00',
      endTimeFormatted: clipData.endTimeFormatted || '00:30',
      startTime: clipData.startTime || 0,
      endTime: clipData.endTime || 30,
      timestamp: Date.now(),
      addedAt: Date.now(),
      completedAt: new Date().toISOString(),
    };

    setDownloads((prev) => {
      const next = [newDownload, ...prev];
      // Persist immediately with the updated array (the throttled save can lag
      // up to 1.5 s, and a clip must be durable as soon as it is created)
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(warnPersistFailure);
      return next;
    });

    return newDownload;
  };

  const reorderDownloads = (newOrder) => {
    if (!Array.isArray(newOrder)) return;
    setDownloads(newOrder);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newOrder)).catch(warnPersistFailure);
  };

  const moveQueueItem = (id, direction) => {
    setDownloads((prev) => {
      const idx = prev.findIndex((d) => d && d.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(warnPersistFailure);
      return next;
    });
  };

  // Stable action facade: the object identity never changes, but every call is
  // forwarded to the latest closure so actions always see current state.
  // Without this, each progress tick recreates these functions and busts the
  // app-context memo, re-rendering every consumer.
  const actionsRef = useRef(null);
  actionsRef.current = {
    addDownload,
    addClipDownload,
    saveFileToDownloads,
    saveFileToMediaLibrary,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCompleted,
    updateSettings,
    addAddon,
    removeAddon,
    toggleAddon,
    refreshAddons,
    toggleLikeItem,
    installProvider,
    uninstallProvider,
    toggleProvider,
    enableAllProviders,
    syncProviders,
    reorderDownloads,
    moveQueueItem,
  };

  const stableActions = useMemo(() => {
    const api = {};
    Object.keys(actionsRef.current).forEach((name) => {
      api[name] = (...args) => actionsRef.current[name](...args);
    });
    return api;
  }, []);

  const bootstrapValue = useMemo(
    () => ({ isContextReady, initialOnboardingCompleted }),
    [isContextReady, initialOnboardingCompleted]
  );

  const dataValue = useMemo(() => ({ downloads }), [downloads]);
  const likesValue = useMemo(() => ({ likedItems }), [likedItems]);

  const appValue = useMemo(() => ({
    ...stableActions,
    settings,
    addons,
    likedItems,
    isPlayerActive,
    setIsPlayerActive,
    providers,
    isContextReady,
  }), [stableActions, settings, addons, likedItems, isPlayerActive, providers, isContextReady]);

  return (
    <DownloadBootstrapContext.Provider value={bootstrapValue}>
      <DownloadDataContext.Provider value={dataValue}>
        <DownloadLikesContext.Provider value={likesValue}>
          <DownloadAppContext.Provider value={appValue}>
            {children}
          </DownloadAppContext.Provider>
        </DownloadLikesContext.Provider>
      </DownloadDataContext.Provider>
    </DownloadBootstrapContext.Provider>
  );
};
