/**
 * Global error capture for ADM.
 *
 * Routes every error the app can surface into the persistent logger
 * (Settings → Developer Tools → View Error Logs):
 *  - Fatal JS errors via the ErrorUtils global handler
 *  - console.error / console.warn output (unhandled promise rejections
 *    surface here in React Native)
 *  - React render errors remain covered by ErrorBoundary
 *  - Native (Java/Kotlin) crashes are captured by MainApplication's
 *    uncaught-exception handler and merged into the same viewer by
 *    logger.getAllLogs()
 */

import { logError, logWarning, logInfo } from './logger';

const DEDUPE_WINDOW_MS = 1500;
const LOGGER_CONSOLE_PREFIX = /^\[(ERROR|WARNING|INFO)\]/;
const GLOBAL_HANDLER_FLUSH_TIMEOUT_MS = 2000;

// Known-benign framework notices — capturing them only buries real issues in
// the log viewer. They still go to the platform console untouched.
const IGNORED_CONSOLE_PATTERNS = [
  /^\[expo-av\]/,                          // expo-av deprecation notice (SDK 54)
  /Legacy Architecture is deprecated/,      // RN legacy-architecture notice
  /setBehaviorAsync` is not supported/,     // edge-to-edge NavBar notice
  /^Failed to (save|retrieve|add|clear|export) log/i, // logger internals
];

let installed = false;
let capturing = false;
let lastSignature = '';
let lastSignatureAt = 0;
let originalConsoleError = null;
let originalConsoleWarn = null;
let fallbackErrorUtils = null;

/**
 * Polyfill ErrorUtils when the runtime does not provide it (plain Node/Jest).
 */
const ensureErrorUtils = () => {
  let errorUtils = null;
  if (typeof global !== 'undefined' && global.ErrorUtils) {
    errorUtils = global.ErrorUtils;
  } else if (typeof ErrorUtils !== 'undefined' && ErrorUtils) {
    errorUtils = ErrorUtils;
  } else {
    if (!fallbackErrorUtils) {
      let storedHandler = null;
      fallbackErrorUtils = {
        getGlobalHandler: () => storedHandler,
        setGlobalHandler: (handler) => { storedHandler = handler; },
      };
    }
    errorUtils = fallbackErrorUtils;
  }
  // Normalize access so tests and callers can always use global.ErrorUtils.
  if (typeof global !== 'undefined' && !global.ErrorUtils) {
    global.ErrorUtils = errorUtils;
  }
  return errorUtils;
};

const describeArg = (arg) => {
  if (arg == null) return '';
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return `${arg.name || 'Error'}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch (_) {
    return String(arg);
  }
};

const firstErrorArg = (args) => args.find((arg) => arg instanceof Error) || null;

const buildMessage = (args) =>
  args.map(describeArg).filter(Boolean).join(' ').slice(0, 800);

const shouldSkip = (level, args) => {
  // The logger itself mirrors entries to console — never re-capture those
  // or every log write would recurse.
  if (typeof args[0] === 'string' && LOGGER_CONSOLE_PREFIX.test(args[0])) {
    return true;
  }
  if (typeof args[0] === 'string' && IGNORED_CONSOLE_PATTERNS.some((pattern) => pattern.test(args[0]))) {
    return true;
  }
  const now = Date.now();
  const signature = `${level}:${args.slice(0, 2).map(describeArg).join(' | ').slice(0, 300)}`;
  if (signature === lastSignature && now - lastSignatureAt < DEDUPE_WINDOW_MS) {
    return true;
  }
  lastSignature = signature;
  lastSignatureAt = now;
  return false;
};

const patchConsoleMethod = (original, logFn) => function patchedConsole(...args) {
  // Preserve the platform console behaviour exactly.
  original.apply(this, args);
  if (capturing) return;
  if (shouldSkip(logFn === logError ? 'error' : 'warn', args)) return;
  const errorArg = firstErrorArg(args);
  let pending;
  capturing = true;
  try {
    pending = Promise.resolve(
      logFn(buildMessage(args), {
        source: 'console',
        stack: errorArg?.stack || undefined,
      }),
    );
  } finally {
    // Release synchronous re-entrancy guard immediately so concurrent console
    // logs during async storage writes are never dropped.
    capturing = false;
  }
  pending.catch(() => {});
};

const patchConsole = () => {
  if (originalConsoleError || originalConsoleWarn) return;
  originalConsoleError = console.error;
  originalConsoleWarn = console.warn;
  console.error = patchConsoleMethod(originalConsoleError, logError);
  console.warn = patchConsoleMethod(originalConsoleWarn, logWarning);
};

/**
 * Fatal JS errors: log first, then chain to the original handler so the
 * default crash behaviour is preserved. The log write is raced against a
 * short timeout so a hung storage write can never block the crash path.
 */
const installGlobalHandler = () => {
  const errorUtils = ensureErrorUtils();
  if (!errorUtils) return;
  const originalHandler = errorUtils.getGlobalHandler?.();
  errorUtils.setGlobalHandler((error, isFatal) => {
    const forward = () => {
      try {
        if (typeof originalHandler === 'function') {
          originalHandler(error, isFatal);
        }
      } catch (_) { /* the runtime is dying anyway */ }
    };
    try {
      const err = error instanceof Error ? error : new Error(String(error ?? 'Unknown JS error'));
      const write = logError(err.message, {
        source: 'global',
        fatal: Boolean(isFatal),
        stack: err.stack || '',
      });
      Promise.race([
        Promise.resolve(write).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, GLOBAL_HANDLER_FLUSH_TIMEOUT_MS)),
      ]).then(forward, forward);
    } catch (_) {
      forward();
    }
  });
};

/**
 * Install all capture hooks. Safe to call multiple times — only the first
 * call takes effect.
 */
export const installGlobalErrorCapture = () => {
  if (installed) return;
  installed = true;
  installGlobalHandler();
  patchConsole();
  // Session marker: lets the log viewer show restarts between crashes.
  Promise.resolve(logInfo('App started', {
    source: 'lifecycle',
    dev: typeof __DEV__ !== 'undefined' ? Boolean(__DEV__) : false,
  })).catch(() => {});
};

export const isGlobalErrorCaptureInstalled = () => installed;

/**
 * Test-only: restore console methods and allow a fresh install.
 */
export const _resetErrorCaptureForTests = () => {
  if (originalConsoleError) console.error = originalConsoleError;
  if (originalConsoleWarn) console.warn = originalConsoleWarn;
  originalConsoleError = null;
  originalConsoleWarn = null;
  installed = false;
  capturing = false;
  lastSignature = '';
  lastSignatureAt = 0;
};
