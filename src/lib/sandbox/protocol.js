export const SANDBOX_INVOKE_TIMEOUT_MS = 45_000;
export const MAX_MODULE_SIZE = 2_000_000;
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const MAX_STATE_BYTES = 256_000;

/**
 * Hard cap enforced for provider fetches (10MB).
 * Accommodates provider HTML/JSON responses while bounding Hermes base64
 * encode/decode transient memory on low-end devices.
 */
export const PROVIDER_FETCH_MAX_BYTES = 10 * 1024 * 1024;
