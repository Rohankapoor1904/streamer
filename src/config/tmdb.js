/**
 * TMDB API configuration.
 *
 * Configurable via EXPO_PUBLIC_TMDB_API_KEY environment variable.
 * Defaults to the application's registered client key.
 */
export const TMDB_API_KEY = process.env.EXPO_PUBLIC_TMDB_API_KEY || '4ef0d7355d9ffb5151e987764708ce96';
export const TMDB_BASE_URL = 'https://api.tmdb.org/3';

