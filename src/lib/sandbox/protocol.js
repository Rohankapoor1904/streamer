export const SANDBOX_INVOKE_TIMEOUT_MS = 120_000;
export const MAX_MODULE_SIZE = 2_000_000;
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
export const MAX_STATE_BYTES = 256_000;

/**
 * Hard cap enforced DURING the download (not after) for every provider fetch.
 * Providers are metadata resolvers — pages/WAF challenges/API JSON are far
 * below this. If a provider URL resolves to a video/large file, the request
 * is aborted mid-flight so the response body never buffers into the Java
 * heap (the 512MB OutOfMemoryError crash source on stream loading).
 *
 * Deliberately 8MB, NOT Vega's 32MB (MAX_RESPONSE_BYTES): leech/mirror pages
 * (World4u-class) are routinely tens of MB of junk HTML that still fail to
 * parse — raising the cap only burned 4x the user's data before aborting
 * with the same "Provider response is too large" error. ProviderHttpModule.kt
 * enforces the same 8MB on the native transport.
 */
export const PROVIDER_FETCH_MAX_BYTES = 8 * 1024 * 1024;
