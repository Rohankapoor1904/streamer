/**
 * TMDB API configuration (Vega-parity runtime + build-time key support).
 *
 * Priority:
 *   1. User-configured custom TMDB API v3 key persisted in AsyncStorage (`@adm_tmdb_api_key_v1`).
 *   2. Build-time key supplied via `EXPO_PUBLIC_TMDB_API_KEY` (or `Constants.expoConfig.extra.tmdbApiKey`).
 *
 * SECURITY: never commit a real key here. `EXPO_PUBLIC_*` values are inlined
 * into the shipped JS bundle and can be extracted from the APK/IPA. A leaked
 * key can be abused (rate-limit exhaustion / quota theft).
 *
 * When no key is configured, TMDB-backed carousels degrade to the Cinemeta
 * fallbacks instead of firing unauthenticated 401 requests or crashing.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

export const TMDB_API_KEY_STORAGE_KEY = '@adm_tmdb_api_key_v1';
export const TMDB_BASE_URL = 'https://api.tmdb.org/3';

const ENV_TMDB_API_KEY = String(
    process.env.EXPO_PUBLIC_TMDB_API_KEY ||
    Constants?.expoConfig?.extra?.tmdbApiKey ||
    '',
).trim();

// Backwards-compatible static export of the bundled/env key (custom keys are read via getTmdbApiKey()).
export const TMDB_API_KEY = ENV_TMDB_API_KEY;

let _customTmdbApiKey = '';
let _tmdbKeyRevision = 0;
let _hydrated = false;
let _hydratePromise = null;
const _listeners = new Set();

const notifyListeners = () => {
    _listeners.forEach((listener) => {
        try {
            listener(_tmdbKeyRevision, getTmdbApiKey());
        } catch (_) {}
    });
};

export const getCustomTmdbApiKey = () => _customTmdbApiKey;
export const getBundledTmdbApiKey = () => ENV_TMDB_API_KEY;
export const getTmdbApiKey = () => _customTmdbApiKey || ENV_TMDB_API_KEY;
export const isTmdbConfigured = () => getTmdbApiKey().length > 0;
export const getTmdbApiKeyRevision = () => _tmdbKeyRevision;

export const subscribeTmdbApiKey = (listener) => {
    if (typeof listener !== 'function') return () => {};
    _listeners.add(listener);
    return () => {
        _listeners.delete(listener);
    };
};

export const hydrateTmdbApiKey = async () => {
    if (_hydratePromise) return _hydratePromise;
    _hydratePromise = AsyncStorage.getItem(TMDB_API_KEY_STORAGE_KEY)
        .then((stored) => {
            const nextKey = typeof stored === 'string' ? stored.trim() : '';
            _hydrated = true;
            if (nextKey !== _customTmdbApiKey) {
                _customTmdbApiKey = nextKey;
                _tmdbKeyRevision += 1;
                notifyListeners();
            }
            return _customTmdbApiKey;
        })
        .catch(() => {
            _hydrated = true;
            return _customTmdbApiKey;
        })
        .finally(() => {
            _hydratePromise = null;
        });
    return _hydratePromise;
};

export const isTmdbKeyHydrated = () => _hydrated;

export const setCustomTmdbApiKey = async (apiKey) => {
    const normalized = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (normalized) {
        await AsyncStorage.setItem(TMDB_API_KEY_STORAGE_KEY, normalized);
    } else {
        await AsyncStorage.removeItem(TMDB_API_KEY_STORAGE_KEY);
    }
    _hydrated = true;
    if (normalized !== _customTmdbApiKey) {
        _customTmdbApiKey = normalized;
        _tmdbKeyRevision += 1;
        notifyListeners();
    }
    return normalized;
};

export const clearCustomTmdbApiKey = () => setCustomTmdbApiKey('');

if (!ENV_TMDB_API_KEY && process.env.NODE_ENV !== 'test') {
    console.warn(
        '[tmdb] EXPO_PUBLIC_TMDB_API_KEY is not set — configure a custom TMDB API v3 key in Settings or via EXPO_PUBLIC_TMDB_API_KEY (Cinemeta fallbacks remain active).',
    );
}
