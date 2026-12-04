/**
 * TMDB API configuration.
 *
 * The key is supplied at build time via `EXPO_PUBLIC_TMDB_API_KEY`.
 *
 * SECURITY: never commit a real key here. `EXPO_PUBLIC_*` values are inlined
 * into the shipped JS bundle and can be extracted from the APK/IPA. A leaked
 * key can be abused (rate-limit exhaustion / quota theft).
 *
 * When the key is absent, TMDB-backed carousels degrade to the Cinemeta
 * fallbacks instead of crashing.
 */
const ENV_TMDB_API_KEY = process.env.EXPO_PUBLIC_TMDB_API_KEY || '';

export const TMDB_API_KEY = String(ENV_TMDB_API_KEY).trim();
export const TMDB_BASE_URL = 'https://api.tmdb.org/3';
export const isTmdbConfigured = () => TMDB_API_KEY.length > 0;

if (!TMDB_API_KEY && process.env.NODE_ENV !== 'test') {
    console.warn(
        '[tmdb] EXPO_PUBLIC_TMDB_API_KEY is not set — TMDB features are disabled and will use Cinemeta fallbacks.',
    );
}

