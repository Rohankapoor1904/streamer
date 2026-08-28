import AsyncStorage from '@react-native-async-storage/async-storage';

const LOGS_KEY = '@adm_error_logs_v1';
const MAX_LOG_ENTRIES = 100;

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
const createLogEntry = (level, message, metadata = {}) => {
  return {
    timestamp: new Date().toISOString(),
    level,
    message,
    metadata,
  };
};

/**
 * Get existing logs from AsyncStorage
 * @returns {Promise<Array>} Array of log entries
 */
const getLogs = async () => {
  try {
    const logsJson = await AsyncStorage.getItem(LOGS_KEY);
    if (!logsJson) return [];
    const logs = JSON.parse(logsJson);
    return Array.isArray(logs) ? logs : [];
  } catch (error) {
    console.error('Failed to retrieve logs', error);
    return [];
  }
};

/**
 * Save logs to AsyncStorage with rotation
 * @param {Array} logs - Array of log entries
 */
const saveLogs = async (logs) => {
  try {
    // Implement log rotation: keep only the last MAX_LOG_ENTRIES
    const rotatedLogs = logs.slice(-MAX_LOG_ENTRIES);
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(rotatedLogs));
  } catch (error) {
    console.error('Failed to save logs', error);
  }
};

/**
 * Add a log entry
 * @param {string} level - Log level
 * @param {string} message - Log message
 * @param {Object} metadata - Additional metadata
 */
const addLog = async (level, message, metadata = {}) => {
  try {
    const logs = await getLogs();
    const entry = createLogEntry(level, message, metadata);
    logs.push(entry);
    await saveLogs(logs);
    
    // Also log to console for development
    const consoleMessage = `[${level}] ${message}`;
    if (level === LogLevel.ERROR) {
      console.error(consoleMessage, metadata);
    } else if (level === LogLevel.WARNING) {
      console.warn(consoleMessage, metadata);
    } else {
      console.log(consoleMessage, metadata);
    }
  } catch (error) {
    console.error('Failed to add log entry', error);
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
 * Get all logs
 * @returns {Promise<Array>} Array of log entries
 */
export const getAllLogs = async () => {
  return await getLogs();
};

/**
 * Clear all logs
 */
export const clearLogs = async () => {
  try {
    await AsyncStorage.removeItem(LOGS_KEY);
  } catch (error) {
    console.error('Failed to clear logs', error);
  }
};

/**
 * Export logs as formatted text
 * @returns {Promise<string>} Formatted log text
 */
export const exportLogsAsText = async () => {
  try {
    const logs = await getLogs();
    if (logs.length === 0) {
      return 'No logs available.';
    }
    
    return logs
      .map((log) => {
        const metadataStr = Object.keys(log.metadata).length > 0
          ? `\n  Metadata: ${JSON.stringify(log.metadata, null, 2)}`
          : '';
        return `[${log.timestamp}] ${log.level}: ${log.message}${metadataStr}`;
      })
      .join('\n\n');
  } catch (error) {
    console.error('Failed to export logs', error);
    return 'Failed to export logs.';
  }
};

/**
 * Crash reporting hook - can be integrated with Sentry, Crashlytics, etc.
 * This is a placeholder for future crash reporting integration.
 * 
 * To integrate:
 * 1. Install crash reporting SDK (e.g., @sentry/react-native)
 * 2. Initialize in App.js with DSN
 * 3. Uncomment and implement the reporting logic below
 * 4. Configure for production builds only
 * 
 * @param {Error} error - Error object to report
 * @param {Object} context - Additional context for the error
 */
export const reportCrash = async (error, context = {}) => {
  // Log to persistent storage
  await logError(error.message, {
    stack: error.stack,
    ...context,
  });
  
  // TODO: Integrate with crash reporting service
  // Example for Sentry:
  // if (__DEV__) return; // Only report in production
  // Sentry.captureException(error, { extra: context });
  
  // Example for Crashlytics:
  // if (__DEV__) return; // Only report in production
  // crashlytics().recordError(error);
  // crashlytics().log(JSON.stringify(context));
};
