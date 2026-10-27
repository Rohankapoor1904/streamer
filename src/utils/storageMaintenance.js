/**
 * Storage maintenance for AsyncStorage (RKStorage).
 *
 * Schema migrations and the vega port left large values (~100-500 KB each)
 * under key patterns that NO current code reads. Dead values consume the
 * database's pages, and when SQLite cannot allocate new pages every write
 * in the app starts failing with `SQLITE_FULL` ("database or disk is full")
 * even when the disk itself has free space. Removing the dead keys frees
 * pages that SQLite can reuse, which unblocks writes again.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { logInfo, logWarning } from './logger';

// Only patterns verified unread by the current codebase:
//  - providers list migrated v1 -> v2 (ExtensionManager.js)
//  - provider modules migrated v2 -> v3 (ExtensionManager.js)
//  - `@adm_provider_cache_*` / `@adm_manifest_cache_*` have no code references
//    (the live manifest cache in addons.js is an in-memory Map)
const STALE_KEY_PATTERNS = [
  /^@adm_installed_providers_v1$/,
  /^@adm_provider_modules_v[12]_/,
  /^@adm_provider_cache_/,
  /^@adm_manifest_cache_/,
];

export const CINEMETA_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Find AsyncStorage keys that are safe to delete.
 * Includes legacy dead keys and expired/corrupted Cinemeta persistent catalog cache.
 * @returns {Promise<string[]>} Stale key names
 */
export const collectStaleStorageKeys = async () => {
  const keys = await AsyncStorage.getAllKeys();
  const stale = keys.filter((key) => STALE_KEY_PATTERNS.some((pattern) => pattern.test(key)));

  const cinemetaKeys = keys.filter((k) => k.startsWith('@cinemeta_'));
  if (cinemetaKeys.length > 0) {
    const now = Date.now();
    for (const key of cinemetaKeys) {
      try {
        const val = await AsyncStorage.getItem(key);
        if (!val) {
          stale.push(key);
          continue;
        }
        const parsed = JSON.parse(val);
        if (!parsed || typeof parsed.ts !== 'number' || (now - parsed.ts > CINEMETA_CACHE_MAX_AGE_MS)) {
          stale.push(key);
        }
      } catch (_) {
        stale.push(key); // Corrupted JSON entry
      }
    }
  }

  return stale;
};

/**
 * Delete all stale keys and report how much dead data was freed.
 * @returns {Promise<{removed: number, freedChars: number}>}
 */
export const cleanupStaleStorageKeys = async () => {
  try {
    const staleKeys = await collectStaleStorageKeys();
    if (staleKeys.length === 0) {
      return { removed: 0, freedChars: 0 };
    }
    let freedChars = 0;
    for (const key of staleKeys) {
      try {
        const value = await AsyncStorage.getItem(key);
        freedChars += value ? value.length : 0;
        await AsyncStorage.removeItem(key);
      } catch (_) {
        // Best effort per key — one bad key must not block the rest.
      }
    }
    await logInfo(
      `Storage maintenance: removed ${staleKeys.length} stale keys (~${Math.round(freedChars / 1024)} KB freed)`,
      { source: 'maintenance', keys: staleKeys },
    );
    return { removed: staleKeys.length, freedChars };
  } catch (error) {
    await logWarning(`Storage maintenance failed: ${error?.message || error}`, {
      source: 'maintenance',
    }).catch(() => {});
    return { removed: 0, freedChars: 0 };
  }
};
