// Standalone runner for the torrent gateway (development / emulator testing).
// Start this on the dev machine so the emulator can reach it via adb reverse.
//
//   node start-gateway.js
//
// Then make sure adb reverse is set:
//   adb reverse tcp:3045 tcp:3045

const os   = require('os');
const path = require('path');

// Redirect downloads to a temp folder so they NEVER land inside nodejs-assets
// (which gets bundled into the APK on every build).
process.env.TORRENT_DOWNLOADS_DIR = path.join(os.tmpdir(), 'adm-gateway-downloads');

const { startGateway } = require(path.join(__dirname, 'nodejs-assets', 'nodejs-project', 'torrent-gateway'));

startGateway({
  port: 3045,
  host: '127.0.0.1',
  onLog: (msg) => console.log('[gateway]', msg),
})
  .then(() => console.log('[gateway] Running at http://127.0.0.1:3045'))
  .catch((err) => { console.error('[gateway] Failed to start:', err); process.exit(1); });
