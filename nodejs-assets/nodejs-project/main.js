const rnBridge = require('rn-bridge');
const { startGateway, stopGateway, getGatewayState } = require('./torrent-gateway');

const DEFAULT_PORT = Number(process.env.ADM_GATEWAY_PORT || 3045);
const MAX_BOOT_RETRIES = 4;
let started = false;
let bootRetryCount = 0;
let bootPromise = null;
let retryTimer = null;

const clearRetryTimer = () => {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
};

const send = (event, payload = {}) => {
  try {
    rnBridge.channel.post(event, payload);
  } catch (_) {}
};

const boot = () => {
  if (bootPromise) return bootPromise;
  if (started && getGatewayState().running) return Promise.resolve(getGatewayState());
  clearRetryTimer();
  started = true;

  bootPromise = (async () => {
    try {
      const gatewayInfo = await startGateway({
        port: DEFAULT_PORT,
        host: '127.0.0.1',
        onLog: (message) => send('gatewayLog', { message }),
      });
      bootRetryCount = 0;
      send('gatewayReady', {
        running: true,
        host: gatewayInfo.host || '127.0.0.1',
        port: gatewayInfo.port || DEFAULT_PORT,
      });
      return gatewayInfo;
    } catch (error) {
      started = false; // allow retry
      bootRetryCount++;
      const willRetry = bootRetryCount < MAX_BOOT_RETRIES;
      send('gatewayError', {
        message: (error && error.message) || String(error),
        retryCount: bootRetryCount,
        maxRetries: MAX_BOOT_RETRIES,
        willRetry,
      });
      if (willRetry) {
        // Exponential backoff: 4 s, 8 s, 12 s
        const delayMs = bootRetryCount * 4000;
        clearRetryTimer();
        retryTimer = setTimeout(() => {
          retryTimer = null;
          void boot();
        }, delayMs);
      }
      return null;
    } finally {
      bootPromise = null;
    }
  })();

  return bootPromise;
};

rnBridge.channel.on('message', async (raw) => {
  let msg;
  if (raw && typeof raw === 'object') {
    msg = raw;
  } else if (typeof raw === 'string') {
    try { msg = JSON.parse(raw); } catch (_) { msg = { type: raw }; }
  } else {
    msg = { type: String(raw || '') };
  }
  switch (msg.type) {
    case 'gatewayStatus':
      send('gatewayStatus', getGatewayState());
      break;
    case 'gatewayStop':
      clearRetryTimer();
      if (bootPromise) {
        await bootPromise.catch(() => null);
      }
      await stopGateway();
      started = false;
      send('gatewayStatus', getGatewayState());
      send('gatewayStopped', { type: 'gatewayStopped' });
      break;
    case 'gatewayStart':
      if (!getGatewayState().running && !bootPromise) {
        started = false;
      }
      await boot();
      send('gatewayStatus', getGatewayState());
      break;
    case 'setDeviceConfig':
      // Allow the React Native side to push device capability flags (e.g. isTV)
      // so the gateway can tune its connection and caching limits accordingly
      // without requiring a full process restart.
      if (msg.isTV !== undefined || msg.uploadLimitKBps !== undefined) {
        try {
          const gw = require('./torrent-gateway');
          if (typeof gw.setDeviceConfig === 'function') {
            gw.setDeviceConfig({
              isTV: msg.isTV !== undefined ? Boolean(msg.isTV) : undefined,
              uploadLimitKBps: msg.uploadLimitKBps,
            });
          }
        } catch (_) {}
      }
      break;
    default:
      break;
  }
});

boot();

