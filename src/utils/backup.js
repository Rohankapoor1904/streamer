/**
 * Backup & restore of the user's library and preferences.
 *
 * A backup is a JSON file:
 *   { format: 'adm-streamer-backup', schema: 1, appVersion, createdAt, data: { [storageKey]: rawString } }
 *
 * Only an explicit allow-list of AsyncStorage keys is exported/restored.
 * Deliberately EXCLUDED:
 *   - downloads (file paths are device-specific)
 *   - cookies / provider cookie jars (session secrets)
 *   - error logs, cached provider modules, gateway host, onboarding flags
 * NOTE: addon URLs can embed debrid API keys, so the file must stay private.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

export const BACKUP_FORMAT = 'adm-streamer-backup';
export const BACKUP_SCHEMA = 1;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

// key -> { label, json } ; json=true means the stored value must parse as JSON.
export const BACKUP_KEY_INFO = {
  '@adm_settings_v1': { label: 'Settings', json: true },
  '@adm_theme_config_v7': { label: 'Theme', json: true },
  '@adm_likes_v1': { label: 'My List', json: true },
  '@adm_continue_watching_v1': { label: 'Continue Watching', json: true },
  '@adm_search_history_v1': { label: 'Search history', json: true },
  '@adm_addons_v1': { label: 'Addons', json: true },
  // Keeps the one-time "strip preset addons" migration from wiping restored addons.
  '@adm_addon_presets_v3_manual_addons': { label: 'Addons', json: false },
  '@adm_provider_sources_v2': { label: 'Providers', json: true },
  '@adm_active_provider_source_v2': { label: 'Providers', json: true },
  '@adm_installed_providers_v2': { label: 'Providers', json: true },
  '@adm_disabled_providers_v2': { label: 'Providers', json: true },
  '@adm_last_audio_lang': { label: 'Audio preference', json: false },
  '@adm_tmdb_api_key_v1': { label: 'TMDB API key', json: false },
};

const hasOwnKey = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const BACKUP_KEYS = Object.keys(BACKUP_KEY_INFO);

/** Collects the allow-listed keys into a backup object. */
export const buildBackup = async (appVersion = '') => {
  const pairs = await AsyncStorage.multiGet(BACKUP_KEYS);
  const data = {};
  (pairs || []).forEach(([key, value]) => {
    if (typeof value === 'string' && value.length > 0) data[key] = value;
  });
  return {
    format: BACKUP_FORMAT,
    schema: BACKUP_SCHEMA,
    appVersion: String(appVersion || ''),
    createdAt: new Date().toISOString(),
    data,
  };
};

/**
 * Validates backup file text. Returns { entries: [[key, value]], skipped, createdAt, appVersion }.
 * Throws a user-readable Error for anything that is not a usable backup.
 */
export const parseBackup = (text) => {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('The selected file is empty.');
  }
  if (text.length > MAX_BACKUP_BYTES) {
    throw new Error('The selected file is too large to be a Streamer backup.');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_) {
    throw new Error('The selected file is not a valid Streamer backup (invalid JSON).');
  }
  if (!parsed || typeof parsed !== 'object' || parsed.format !== BACKUP_FORMAT) {
    throw new Error('The selected file is not a Streamer backup.');
  }
  if (typeof parsed.schema !== 'number' || parsed.schema < 1) {
    throw new Error('This backup has an unknown format version.');
  }
  if (parsed.schema > BACKUP_SCHEMA) {
    throw new Error('This backup was made by a newer version of Streamer. Update the app first.');
  }
  const data = parsed.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('This backup contains no data.');
  }

  const entries = [];
  const skipped = [];
  Object.keys(data).forEach((key) => {
    const info = hasOwnKey(BACKUP_KEY_INFO, key) ? BACKUP_KEY_INFO[key] : null;
    const value = data[key];
    if (!info || typeof value !== 'string') {
      skipped.push(key);
      return;
    }
    if (info.json) {
      try {
        JSON.parse(value);
      } catch (_) {
        skipped.push(key);
        return;
      }
    }
    entries.push([key, value]);
  });

  if (entries.length === 0) {
    throw new Error('This backup contains nothing that can be restored.');
  }
  return {
    entries,
    skipped,
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
    appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : '',
  };
};

/** Human summary, e.g. "My List, Continue Watching, Settings". */
export const describeBackup = (parsedBackup) => {
  const labels = [];
  (parsedBackup?.entries || []).forEach(([key]) => {
    const label = hasOwnKey(BACKUP_KEY_INFO, key) ? BACKUP_KEY_INFO[key]?.label : null;
    if (label && !labels.includes(label)) labels.push(label);
  });
  return labels.join(', ');
};

/** Writes a backup file to cache and opens the share sheet (save to Drive/Files/etc). */
export const exportBackup = async ({ appVersion = '' } = {}) => {
  const backup = await buildBackup(appVersion);
  const count = Object.keys(backup.data).length;
  if (count === 0) {
    throw new Error('There is nothing to back up yet.');
  }
  const stamp = backup.createdAt.replace(/[:T]/g, '-').slice(0, 16);
  const uri = `${FileSystem.cacheDirectory}streamer-backup-${stamp}.json`;
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(backup));

  let Sharing = null;
  try {
    Sharing = require('expo-sharing');
  } catch (_) {
    Sharing = null;
  }
  if (Sharing && typeof Sharing.isAvailableAsync === 'function' && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/json',
      dialogTitle: 'Save Streamer backup',
      UTI: 'public.json',
    });
    return { uri, count, shared: true };
  }
  return { uri, count, shared: false };
};

/** Opens the system file picker and returns the chosen file's text. */
export const pickBackupFile = async () => {
  let DocumentPicker = null;
  try {
    DocumentPicker = require('expo-document-picker');
  } catch (_) {
    DocumentPicker = null;
  }
  if (!DocumentPicker || typeof DocumentPicker.getDocumentAsync !== 'function') {
    throw new Error('The file picker is not available on this device.');
  }
  // '*/*' because many Android file managers do not tag .json files correctly;
  // the content is validated by parseBackup instead.
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (!result || result.canceled || result.type === 'cancel') {
    return { canceled: true };
  }
  const asset = (Array.isArray(result.assets) && result.assets[0]) || result;
  if (!asset || !asset.uri) {
    throw new Error('Could not open the selected file.');
  }
  let fileSize = asset.size !== undefined && asset.size !== null ? Number(asset.size) : NaN;
  if (asset.size !== undefined && asset.size !== null && (!Number.isFinite(fileSize) || fileSize < 0)) {
    throw new Error('The selected backup file size could not be verified.');
  }
  if (!Number.isFinite(fileSize) || fileSize < 0) {
    const info = await FileSystem.getInfoAsync(asset.uri, { size: true }).catch(() => null);
    fileSize = Number(info?.size);
  }
  if (!Number.isFinite(fileSize) || fileSize < 0 || fileSize > MAX_BACKUP_BYTES) {
    throw new Error('The selected file is too large to be a Streamer backup.');
  }
  const text = await FileSystem.readAsStringAsync(asset.uri);
  if (typeof text === 'string' && text.length > MAX_BACKUP_BYTES) {
    throw new Error('The selected file is too large to be a Streamer backup.');
  }
  return { canceled: false, text, name: asset.name || '' };
};

/** Writes validated entries back to storage. The app must restart to load them. */
export const restoreBackupEntries = async (entries) => {
  const safe = (entries || []).filter(
    ([key, value]) => hasOwnKey(BACKUP_KEY_INFO, key) && typeof value === 'string',
  );
  if (safe.length === 0) return 0;
  await AsyncStorage.multiSet(safe);
  return safe.length;
};

export default {
  BACKUP_FORMAT,
  BACKUP_SCHEMA,
  BACKUP_KEYS,
  buildBackup,
  parseBackup,
  describeBackup,
  exportBackup,
  pickBackupFile,
  restoreBackupEntries,
};
