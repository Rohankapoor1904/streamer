export const SANDBOX_INVOKE_TIMEOUT_MS = 120_000;
export const MAX_MODULE_SIZE = 2_000_000;
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
export const MAX_STATE_BYTES = 256_000;

/**
 * Hard cap enforced for provider fetches (Vega parity: 32MB).
 * Leech/mirror pages and complex JSON responses are accommodated without
 * premature "Provider response is too large" failures.
 */
export const PROVIDER_FETCH_MAX_BYTES = 32 * 1024 * 1024;
