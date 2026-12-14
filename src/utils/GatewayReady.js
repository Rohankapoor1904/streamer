/**
 * Gateway readiness tracker â€” dual-mode detection:
 *
 *  1. Event-driven: App.js calls markGatewayReady() when the 'gatewayReady'
 *     channel event arrives from the Node.js side.
 *
 *  2. Poll-driven: App.js calls startGatewayHealthPolling() right after
 *     node.start(). This polls /api/health every 800 ms so readiness is
 *     detected even if the channel event fires before the listener is
 *     registered, or if the Node.js process takes longer than expected.
 *
 * Both paths call markGatewayReady(), which wakes all callers of
 * waitForGatewayReady() simultaneously.
 *
 * Stale-state protection: when the app comes back from background, call
 * verifyAndRestartPolling(). It does a live /api/health check and, if the
 * gateway no longer responds, resets _ready so the next waitForGatewayReady()
 * call blocks correctly until the Node process re-boots.
 */

let _ready = false;
const _waiters = [];
let _pollTimer = null;
let _gatewayHost = '127.0.0.1';
let _gatewayPort = 3045;
let _pollAttempts = 0;
let _pollInFlight = false;
let _activePollController = null;
const MAX_POLL_ATTEMPTS = 35; // ~28 seconds (> waitForGatewayReady's 25s default)

const abortActivePoll = () => {
  if (_activePollController) {
    try { _activePollController.abort(); } catch (_) {}
    _activePollController = null;
  }
  _pollInFlight = false;
};

/** Called from both the channel event handler and the health poller. */
export const markGatewayReady = (host, port) => {
  if (host) _gatewayHost = host;
  if (port) _gatewayPort = port;
  if (_ready) return;
  _ready = true;
  _pollAttempts = 0;
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  abortActivePoll();
  const cbs = _waiters.splice(0);
  cbs.forEach((cb) => cb(true));
};

/** Synchronous check — true once either detection path has fired. */
export const isGatewayReady = () => _ready;

/**
 * Start background health polling. Call this from App.js immediately after
 * node.start() so the gateway is detected as soon as it accepts connections,
 * independently of whether the Node.js channel event fires.
 *
 * The interval auto-stops once the gateway is confirmed ready or after
 * MAX_POLL_ATTEMPTS to protect the device from thermal throttling and battery drain.
 */
export const startGatewayHealthPolling = (host = '127.0.0.1', port = 3045, intervalMs = 800) => {
  _gatewayHost = host;
  _gatewayPort = port;
  if (_ready || _pollTimer) return;
  _pollAttempts = 0;
  _pollTimer = setInterval(async () => {
    if (_ready) { clearInterval(_pollTimer); _pollTimer = null; abortActivePoll(); return; }
    if (_pollInFlight) return;
    _pollAttempts += 1;
    if (_pollAttempts > MAX_POLL_ATTEMPTS && _waiters.length === 0) {
      clearInterval(_pollTimer);
      _pollTimer = null;
      abortActivePoll();
      return;
    }
    _pollInFlight = true;
    const ctrl = new AbortController();
    _activePollController = ctrl;
    const tmo = setTimeout(() => ctrl.abort(), Math.min(intervalMs - 50, 1000) > 100 ? intervalMs - 50 : 1000);
    try {
      const resp = await fetch(`http://${host}:${port}/api/health`, { signal: ctrl.signal });
      if (resp && resp.ok) markGatewayReady(host, port);
    } catch (_) { /* gateway not up yet — keep polling */ } finally {
      clearTimeout(tmo);
      if (_activePollController === ctrl) {
        _activePollController = null;
      }
      _pollInFlight = false;
    }
  }, intervalMs);
};

export const stopGatewayHealthPolling = () => {
  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
  abortActivePoll();
};

/**
 * Force-restart health polling (e.g. after a gateway restart/error).
 * Clears any existing timer and starts a fresh one.
 */
export const restartGatewayHealthPolling = (host = '127.0.0.1', port = 3045) => {
  if (_ready) return;
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  _pollAttempts = 0;
  startGatewayHealthPolling(host, port);
};

/**
 * Called on AppState 'active' resume. Verifies the gateway is still alive.
 * If the Node process was killed by the OS while the app was backgrounded,
 * _ready would still be true from the previous session — this resets it so
 * the next waitForGatewayReady() correctly waits for re-boot.
 */
export const verifyAndRestartPolling = async () => {
  if (!_ready) {
    // Not marked ready yet — just make sure polling is running.
    startGatewayHealthPolling(_gatewayHost, _gatewayPort);
    return;
  }
  try {
    const ctrl = new AbortController();
    const tmo = setTimeout(() => ctrl.abort(), 2000);
    const resp = await fetch(`http://${_gatewayHost}:${_gatewayPort}/api/health`, { signal: ctrl.signal });
    clearTimeout(tmo);
    if (!resp.ok) throw new Error('non-ok');
    // Gateway still alive — nothing to do.
  } catch (_) {
    // Gateway is gone. Reset state so handlePlay will wait for re-boot.
    _ready = false;
    _pollAttempts = 0;
    if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
    try {
      const node = require('nodejs-mobile-react-native');
      if (node && node.channel) {
        node.channel.send(JSON.stringify({ type: 'gatewayStart' }));
      }
    } catch (err) {
      console.warn('[GatewayReady] Failed to send gatewayStart signal:', err);
    }
    startGatewayHealthPolling(_gatewayHost, _gatewayPort);
  }
};

/**
 * Returns a Promise that resolves to:
 *   true  — gateway became ready within timeoutMs
 *   false — timed out (gateway did not start in time)
 *
 * Resolves immediately when already ready.
 */
export const waitForGatewayReady = (timeoutMs = 25000) => {
  if (_ready) return Promise.resolve(true);
  if (!_pollTimer) {
    restartGatewayHealthPolling(_gatewayHost, _gatewayPort);
  }
  return new Promise((resolve) => {
    let settled = false;
    const handle = setTimeout(() => {
      if (settled) return;
      settled = true;
      const idx = _waiters.indexOf(waiter);
      if (idx !== -1) _waiters.splice(idx, 1);
      resolve(false);
    }, timeoutMs);
    const waiter = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(handle);
      resolve(result);
    };
    _waiters.push(waiter);
  });
};

export const resetGatewayReady = () => {
  _ready = false;
  _pollAttempts = 0;
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  abortActivePoll();
  const cbs = _waiters.splice(0);
  cbs.forEach((cb) => {
    try { cb(false); } catch (_) {}
  });
};
