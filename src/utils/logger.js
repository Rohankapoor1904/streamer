import AsyncStorage from '@react-native-async-storage/async-storage';

const LOGS_KEY = '@adm_error_logs_v1';
const MAX_LOG_ENTRIES = 100;
const NATIVE_CRASH_FILE = 'native_crash_log.txt';

// expo-file-system is lazy-required so the logger stays usable in any
// environment (unit tests) where the native module is unavailable.
let FileSystemModule = null;
try {
  FileSystemModule = require('expo-file-system/legacy');
} catch (_) {
  try {
    FileSystemModule = require('expo-file-system');
  } catch (_) {
    FileSystemModule = null;
  }
}

// AsyncStorage writes are read-modify-write cycles; concurrent addLog calls
// would otherwise drop entries. All writes funnel through this queue.
let writeQueue = Promise.resolve();
const enqueueWrite = (task) => {
  writeQueue = writeQueue.then(task).catch(() => {});
  return writeQueue;
};

// Snapshot the UNPATCHED console. errorCapture patches console.error/warn to
// mirror into this logger — if logger internals used the patched console, a
// storage failure would log → capture → log again, looping forever.
const platformConsole = {
  error: console.error.bind(console),
  warn: console.warn.bind(console),
  log: console.log.bind(console),
};

// Single source of truth for this session. Loaded from AsyncStorage once, then
// updated in memory — when SQLite is full/broken (SQLITE_FULL) new entries
// still accumulate here and reach the in-app viewer and the external mirror.
let cachedLogs = null;
let storageDiagnosed = false;

// External mirror the device shell (adb) can read even without root:
// /sdcard/Android/data/<pkg>/files/logs/error-logs.jsonl
const EXTERNAL_MIRROR_DIR = 'file:///storage/emulated/0/Android/data/com.rohan.admclone/files/logs';
const EXTERNAL_MIRROR_FILE = `${EXTERNAL_MIRROR_DIR}/error-logs.jsonl`;
let mirrorDirEnsured = false;

/**
 * Log levels
 */
export const LogLevel = {
  ERROR: 'ERROR',
  WARNING: 'WARNING',
  INFO: 'INFO',
};

/**
 * Create a log entry with timestamp
 * @param {string} level - Log level (ERROR, WARNING, INFO)
 * @param {string} message - Log message
 * @param {Object} metadata - Additional metadata
 * @returns {Object} Log entry
 */
const SENSITIVE_KEY_PATTERN = /(authorization|proxy-authorization|token|secret|password|cookie|credential|bearer|api[-_]?key|auth[-_]?token|access[-_]?token|private[-_]?key)/i;
const SENSITIVE_URL_PATTERN = /([?&](?:api[-_]?key|apikey|token|auth|signature|sig|key|access_token)=)[^&\s]+/gi;
const BEARER_AUTH_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const MAGNET_EXACT_PATTERN = /magnet:\?[^\s"']+/gi;

export const redactSensitiveData = (val, depth = 0) => {
  if (depth > 6 || val === null || val === undefined) return val;
  if (typeof val === 'string') {
    let str = val;
    str = str.replace(SENSITIVE_URL_PATTERN, '$1[REDACTED]');
    str = str.replace(BEARER_AUTH_PATTERN, '$1 [REDACTED]');
    str = str.replace(MAGNET_EXACT_PATTERN, 'magnet:?[REDACTED]');
    return str;
  }
  if (Array.isArray(val)) {
    return val.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof val === 'object') {
    const cleaned = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEY_PATTERN.test(k) && typeof v === 'string' && v.length > 0) {
        cleaned[k] = '[REDACTED]';
      } else {
        cleaned[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return cleaned;
  }
  return val;
};

const createLogEntry = (level, message, metadata = {}) => {
  const cleanMsg = typeof message === 'string' ? redactSensitiveData(message) : message;
  const cleanMeta = redactSensitiveData(metadata);
  return {
    timestamp: new Date().toISOString(),
    level,
    message: cleanMsg,
    metadata: cleanMeta,
  };
};

/**
 * Load persisted logs exactly once per session; afterwards the in-memory
 * cache is authoritative (and works even when storage is broken).
 * @returns {Promise<Array>} Array of log entries
 */
let inflightGetLogsPromise = null;

const getLogs = async () => {
  if (cachedLogs) return cachedLogs;
  if (inflightGetLogsPromise) return inflightGetLogsPromise;
  inflightGetLogsPromise = (async () => {
    try {
      const logsJson = await AsyncStorage.getItem(LOGS_KEY);
      const logs = logsJson ? JSON.parse(logsJson) : [];
      cachedLogs = Array.isArray(logs) ? logs : [];
    } catch (error) {
      platformConsole.error('Failed to retrieve logs', error);
      cachedLogs = [];
    } finally {
      inflightGetLogsPromise = null;
    }
    return cachedLogs;
  })();
  return inflightGetLogsPromise;
};

/**
 * One-shot diagnostic: when storage writes fail, identify the heaviest
 * AsyncStorage keys so the bloat source becomes visible in the log viewer.
 */
const diagnoseStorageOnce = async () => {
  if (storageDiagnosed) return;
  storageDiagnosed = true;
  try {
    const keys = await AsyncStorage.getAllKeys();
    const sizes = [];
    for (const key of keys) {
      try {
        const value = await AsyncStorage.getItem(key);
        sizes.push([key, value ? value.length : 0]);
      } catch (_) {
        sizes.push([key, -1]);
      }
    }
    sizes.sort((a, b) => b[1] - a[1]);
    const top = sizes.slice(0, 6).map(([key, size]) => `${key}=${size}`).join(', ');
    platformConsole.warn(`[logger] Storage write failed. Largest AsyncStorage keys (chars): ${top || 'none'}`);
  } catch (_) { /* diagnostics are best-effort */ }
};

/**
 * Best-effort mirror of the log entries to the app's external files dir so
 * `adb shell` can pull logs without root — critical when SQLite is broken.
 * @param {Array} logs - Array of log entries
 */
const mirrorToExternal = async (logs) => {
  try {
    const FS = FileSystemModule;
    if (
      !FS ||
      typeof FS.writeAsStringAsync !== 'function' ||
      typeof FS.makeDirectoryAsync !== 'function'
    ) {
      return;
    }
    if (!mirrorDirEnsured) {
      try {
        await FS.makeDirectoryAsync(`${EXTERNAL_MIRROR_DIR}/`, { intermediates: true });
      } catch (_) { /* may already exist */ }
      mirrorDirEnsured = true;
    }
    const lines = logs.slice(-MAX_LOG_ENTRIES).map((log) => JSON.stringify(log)).join('\n');
    await FS.writeAsStringAsync(EXTERNAL_MIRROR_FILE, lines, { encoding: FS.EncodingType?.UTF8 });
  } catch (_) { /* mirror is best-effort; never break logging over it */ }
};

/**
 * Save logs to AsyncStorage with rotation. On failure the in-memory cache
 * remains the source of truth so logging keeps working this session.
 * @param {Array} logs - Array of log entries
 */
const saveLogs = async (logs) => {
  try {
    // Implement log rotation: keep only the last MAX_LOG_ENTRIES
    const rotatedLogs = logs.slice(-MAX_LOG_ENTRIES);
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(rotatedLogs));
  } catch (error) {
    platformConsole.error('Failed to save logs', error);
    diagnoseStorageOnce();
  }
};

let persistDebounceTimer = null;
const schedulePersistLogs = (logs, immediate = false) => {
  const persistSnapshot = () => enqueueWrite(async () => {
    const current = Array.isArray(cachedLogs) ? cachedLogs : logs;
    await saveLogs(current);
    await mirrorToExternal(current);
  });

  if (immediate) {
    if (persistDebounceTimer) {
      clearTimeout(persistDebounceTimer);
      persistDebounceTimer = null;
    }
    return persistSnapshot();
  }
  if (!persistDebounceTimer) {
    persistDebounceTimer = setTimeout(() => {
      persistDebounceTimer = null;
      persistSnapshot();
    }, 800);
  }
  return Promise.resolve();
};

/**
 * Add a log entry
 * @param {string} level - Log level
 * @param {string} message - Log message
 * @param {Object} metadata - Additional metadata
 */
const addLog = async (level, message, metadata = {}) => {
  try {
    const entry = createLogEntry(level, message, metadata);
    const logs = await getLogs();
    logs.push(entry);
    if (logs.length > MAX_LOG_ENTRIES) {
      logs.splice(0, logs.length - MAX_LOG_ENTRIES);
    }
    // Batch disk & AsyncStorage I/O to prevent freezing the UI on repeated warnings,
    // but await persistence on ERROR so fatal crash writes flush before teardown.
    const isFatal = level === LogLevel.ERROR;
    const persistPromise = schedulePersistLogs(logs, isFatal);
    if (isFatal) {
      await persistPromise;
    }

    // Also log to console for development (skip if already originated from console)
    if (metadata?.source !== 'console') {
      const consoleMessage = `[${level}] ${entry.message}`;
      const safeMeta = entry.metadata;
      if (level === LogLevel.ERROR) {
        platformConsole.error(consoleMessage, safeMeta);
      } else if (level === LogLevel.WARNING) {
        platformConsole.warn(consoleMessage, safeMeta);
      } else {
        platformConsole.log(consoleMessage, safeMeta);
      }
    }
  } catch (error) {
    platformConsole.error('Failed to add log entry', error);
  }
};

/**
 * Log an error message
 * @param {string} message - Error message
 * @param {Object} metadata - Additional metadata (e.g., error object, stack trace)
 */
export const logError = async (message, metadata = {}) => {
  await addLog(LogLevel.ERROR, message, metadata);
};

/**
 * Log a warning message
 * @param {string} message - Warning message
 * @param {Object} metadata - Additional metadata
 */
export const logWarning = async (message, metadata = {}) => {
  await addLog(LogLevel.WARNING, message, metadata);
};

/**
 * Log an info message
 * @param {string} message - Info message
 * @param {Object} metadata - Additional metadata
 */
export const logInfo = async (message, metadata = {}) => {
  await addLog(LogLevel.INFO, message, metadata);
};

/**
 * Parse JSON-lines written by the native (Kotlin) uncaught-exception handler
 * into standard log entries.
 * @param {string} contents - Raw file contents
 * @returns {Array} Log entries
 */
const parseNativeCrashLines = (contents) => {
  if (!contents || typeof contents !== 'string') return [];
  return contents.split('\n').reduce((entries, line) => {
    const trimmed = line.trim();
    if (!trimmed) return entries;
    try {
      const raw = JSON.parse(trimmed);
      entries.push({
        timestamp: String(raw.timestamp || new Date().toISOString()),
        level: LogLevel.ERROR,
        message: `${raw.exception || 'NativeCrash'}: ${raw.message || 'Unknown native crash'}`,
        metadata: {
          source: 'native',
          thread: raw.thread || '',
          stack: raw.stack || '',
          appVersion: raw.version || '',
          versionCode: raw.versionCode ?? null,
        },
      });
    } catch (_) {
      // Skip malformed/partial crash lines
    }
    return entries;
  }, []);
};

/**
 * Read native crash entries written by MainApplication's Kotlin crash
 * handler. These capture Java-side fatalities (e.g. OutOfMemoryError) that
 * can never reach the JS logger.
 * @returns {Promise<Array>} Log entries
 */
export const getNativeCrashLogs = async () => {
  try {
    const FS = FileSystemModule;
    if (!FS || !FS.documentDirectory || typeof FS.readAsStringAsync !== 'function') {
      return [];
    }
    const fileUri = `${FS.documentDirectory}${NATIVE_CRASH_FILE}`;
    if (typeof FS.getInfoAsync === 'function') {
      const info = await FS.getInfoAsync(fileUri);
      if (!info || info.exists === false) return [];
    }
    const contents = await FS.readAsStringAsync(fileUri);
    return parseNativeCrashLines(contents);
  } catch (_) {
    return [];
  }
};

/**
 * Get all logs — app entries merged with native crash entries, oldest first.
 * @returns {Promise<Array>} Array of log entries
 */
export const getAllLogs = async () => {
  const [logs, nativeCrashes] = await Promise.all([getLogs(), getNativeCrashLogs()]);
  if (nativeCrashes.length === 0) return logs;
  const merged = [...logs, ...nativeCrashes];
  merged.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  return merged;
};

/**
 * Clear all logs (including the native crash file)
 */
export const clearLogs = async () => {
  cachedLogs = [];
  if (persistDebounceTimer) {
    clearTimeout(persistDebounceTimer);
    persistDebounceTimer = null;
  }
  await enqueueWrite(async () => {
    try {
      await AsyncStorage.removeItem(LOGS_KEY);
    } catch (error) {
      platformConsole.error('Failed to clear logs', error);
    }
    try {
      const FS = FileSystemModule;
      if (FS && FS.documentDirectory && typeof FS.deleteAsync === 'function') {
        await FS.deleteAsync(`${FS.documentDirectory}${NATIVE_CRASH_FILE}`, { idempotent: true });
      }
      if (FS && typeof FS.deleteAsync === 'function') {
        await FS.deleteAsync(EXTERNAL_MIRROR_FILE, { idempotent: true });
      }
    } catch (_) { /* crash file/mirror may not exist */ }
  });
};

/**
 * Export logs as formatted text
 * @param {Object} options - { maxEntries } to cap the exported tail size
 * @returns {Promise<string>} Formatted log text
 */
export const exportLogsAsText = async (options = {}) => {
  try {
    const logs = await getAllLogs();
    if (logs.length === 0) {
      return 'No logs available.';
    }
    const selected = options.maxEntries ? logs.slice(-options.maxEntries) : logs;

    return selected
      .map((log) => {
        const metadataStr = log.metadata && Object.keys(log.metadata).length > 0
          ? `\n  Metadata: ${JSON.stringify(log.metadata, null, 2)}`
          : '';
        return `[${log.timestamp}] ${log.level}: ${log.message}${metadataStr}`;
      })
      .join('\n\n');
  } catch (error) {
    platformConsole.error('Failed to export logs', error);
    return 'Failed to export logs.';
  }
};

let customCrashReporter = null;

/**
 * Register a custom crash reporter function.
 * @param {Function|null} reporter - Function taking (error, context) or null to reset.
 */
export const setCrashReporter = (reporter) => {
  customCrashReporter = typeof reporter === 'function' ? reporter : null;
};

/**
 * Get the currently registered custom crash reporter function.
 * @returns {Function|null}
 */
export const getCrashReporter = () => customCrashReporter;

/**
 * Crash reporting hook - integrates with Sentry, Crashlytics, or a registered custom reporter.
 * Reports errors to persistent storage and crash reporting service in production.
 * 
 * @param {Error|string} error - Error object or error message to report
 * @param {Object} context - Additional context for the error
 */
export const reportCrash = async (error, context = {}) => {
  try {
    const errObj = error instanceof Error ? error : new Error(error ? String(error) : 'Unknown Error');

    // Log to persistent storage first
    await logError(errObj.message, {
      stack: errObj.stack,
      ...context,
    });

    // Only report to crash services in production mode
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      return;
    }

    // 1. Custom registered crash reporter
    if (typeof customCrashReporter === 'function') {
      await customCrashReporter(errObj, context);
      return;
    }

    // 2. Sentry integration (global.Sentry or window.Sentry)
    const sentryObj = typeof global !== 'undefined' && global.Sentry
      ? global.Sentry
      : (typeof window !== 'undefined' && window.Sentry ? window.Sentry : null);
    if (sentryObj && typeof sentryObj.captureException === 'function') {
      sentryObj.captureException(errObj, { extra: context });
      return;
    }

    // 3. Crashlytics integration (global.crashlytics or window.crashlytics)
    const crashlyticsFn = typeof global !== 'undefined' && global.crashlytics
      ? global.crashlytics
      : (typeof window !== 'undefined' && window.crashlytics ? window.crashlytics : null);
    if (typeof crashlyticsFn === 'function') {
      const instance = crashlyticsFn();
      if (instance) {
        if (typeof instance.log === 'function') {
          instance.log(JSON.stringify(context));
        }
        if (typeof instance.recordError === 'function') {
          instance.recordError(errObj);
        }
      }
    }
  } catch (reportingError) {
    console.error('Failed to report crash:', reportingError);
  }
};
