/**
 * Runtime configuration pushed to the embedded Node torrent gateway
 * (nodejs-assets/nodejs-project/main.js → setDeviceConfig).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const SETTINGS_KEY = '@adm_settings_v1';

// value: KB/s. null = Auto (gateway default: 768 KB/s phone, 512 KB/s TV),
// 0 = no seeding, -1 = unlimited.
export const UPLOAD_LIMIT_OPTIONS = [
  { value: null, label: 'Auto' },
  { value: 0, label: 'No seeding' },
  { value: 256, label: '256 KB/s' },
  { value: 1024, label: '1 MB/s' },
  { value: -1, label: 'No limit' },
];

export const normalizeUploadLimit = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n < 0 ? -1 : Math.floor(n);
};

export const describeUploadLimit = (value) => {
  const v = normalizeUploadLimit(value);
  if (v === null) return 'Auto — 768 KB/s on phones, 512 KB/s on TV';
  if (v === 0) return 'Seeding is off. Some torrents may start slower.';
  if (v === -1) return 'No limit. Uses more data and upload bandwidth.';
  return `Upload capped at ${v >= 1024 ? `${(v / 1024).toFixed(v % 1024 ? 1 : 0)} MB/s` : `${v} KB/s`}`;
};

/** Sends a setDeviceConfig message to the Node gateway. Returns true when sent. */
export const sendGatewayDeviceConfig = (config = {}) => {
  try {
    const node = require('nodejs-mobile-react-native');
    if (node && node.channel && typeof node.channel.send === 'function') {
      node.channel.send(JSON.stringify({ type: 'setDeviceConfig', ...config }));
      return true;
    }
  } catch (_) {
    // Native module unavailable (tests, web, iOS simulator without Node).
  }
  return false;
};

/** Applies an upload limit immediately (null = Auto). */
export const applyUploadLimit = (value) =>
  sendGatewayDeviceConfig({ uploadLimitKBps: normalizeUploadLimit(value) });

/** Reads the saved upload limit from persisted settings (null = Auto). */
export const readSavedUploadLimit = async () => {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeUploadLimit(parsed && parsed.uploadLimitKBps);
  } catch (_) {
    return null;
  }
};
