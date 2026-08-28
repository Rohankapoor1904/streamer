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

/** Called from both the channel event handler and the health poller. */
export const markGatewayReady = (host, port) => {
  if (host) _gatewayHost = host;
  if (port) _gatewayPort = port;
  if (_ready) return;
  _ready = true;
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  const cbs = _waiters.splice(0);
  cbs.forEach((cb) => cb(true));
};

/** Synchronous check â€” true once either detection path has fired. */
export const isGatewayReady = () => _ready;

/**
 * Start background health polling.  Call this from App.js immediately after
 * node.start() so the gateway is detected as soon as it accepts connections,
 * independently of whether the Node.js channel event fires.
 *
 * The interval auto-stops once the gateway is confirmed ready.
 */
export const startGatewayHealthPolling = (host = '127.0.0.1', port = 3045, intervalMs = 800) => {
  _gatewayHost = host;
  _gatewayPort = port;
  if (_ready || _pollTimer) return;
  _pollTimer = setInterval(async () => {
    if (_ready) { clearInterval(_pollTimer); _pollTimer = null; return; }
    try {
      const ctrl = new AbortController();
      const tmo = setTimeout(() => ctrl.abort(), 1000);
      const resp = await fetch(`http://${host}:${port}/api/health`, { signal: ctrl.signal });
      clearTimeout(tmo);
      if (resp.ok) markGatewayReady();
    } catch (_) { /* gateway not up yet â€” keep polling */ }
  }, intervalMs);
};

export const stopGatewayHealthPolling = () => {
  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
};

/**
 * Force-restart health polling (e.g. after a gateway restart/error).
 * Clears any existing timer and starts a fresh one.
 */
export const restartGatewayHealthPolling = (host = '127.0.0.1', port = 3045) => {
  if (_ready) return;
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  startGatewayHealthPolling(host, port);
};

/**
 * Called on AppState 'active' resume. Verifies the gateway is still alive.
 * If the Node process was killed by the OS while the app was backgrounded,
 * _ready would still be true from the previous session â€” this resets it so
 * the next waitForGatewayReady() correctly waits for re-boot.
 */
export const verifyAndRestartPolling = async () => {
  if (!_ready) {
    // Not marked ready yet â€” just make sure polling is running.
    startGatewayHealthPolling(_gatewayHost, _gatewayPort);
    return;
  }
  try {
    const ctrl = new AbortController();
    const tmo = setTimeout(() => ctrl.abort(), 2000);
    const resp = await fetch(`http://${_gatewayHost}:${_gatewayPort}/api/health`, { signal: ctrl.signal });
    clearTimeout(tmo);
    if (!resp.ok) throw new Error('non-ok');
    // Gateway still alive â€” nothing to do.
  } catch (_) {
    // Gateway is gone. Reset state so handlePlay will wait for re-boot.
    _ready = false;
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
 *   true  â€” gateway became ready within timeoutMs
 *   false â€” timed out (gateway did not start in time)
 *
 * Resolves immediately when already ready.
 */
export const waitForGatewayReady = (timeoutMs = 25000) => {
  if (_ready) return Promise.resolve(true);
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
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
};
