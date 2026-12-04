import { registerRootComponent } from 'expo';

import App from './App';
import { installGlobalErrorCapture } from './src/utils/errorCapture';

// Register Notifee background event handler at entry point so headless
// notification interactions never trigger missing-handler warnings.
try {
  const notifeeMod = require('@notifee/react-native');
  const notifee = notifeeMod?.default || notifeeMod;
  if (notifee && typeof notifee.onBackgroundEvent === 'function') {
    notifee.onBackgroundEvent(async () => {});
  }
} catch (_) {}

// Route fatal JS errors, console.error/warn and unhandled rejections into the
// persistent error log (Settings → Developer Tools → View Error Logs) so
// crashes are diagnosable from inside the app. Native (Java) crashes are
// captured separately by MainApplication's Kotlin handler.
installGlobalErrorCapture();

// Release builds: drop verbose console.log/info/debug output (≈50 call sites
// across the app). console.warn/error are kept — they feed the Error Logs.
if (typeof __DEV__ !== 'undefined' && !__DEV__) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
}

registerRootComponent(App);
