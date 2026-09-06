import axios from 'axios';
import { NativeModules } from 'react-native';
import { COMMON_HEADERS } from '../../utils/wafResolver';
import { getCookieHeader, setCookieString } from '../../utils/cookieManager';
import { bytesToBase64, base64ToBytes } from './base64';
import { providerRateLimiter } from './rateLimiter';
import { PROVIDER_FETCH_MAX_BYTES } from './protocol';
import { isPrivateHostname, validateProviderUrl } from './urlGuard';

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Vega parity: provider fetches route through the native OkHttp bridge when
 * available. RN's XHR layer cannot send raw byte bodies — provider modules'
 * multipart FormData POSTs (drive-leecher flows like UHDMovies modExtractor)
 * arrive corrupted through axios and the leecher replies HTTP 400. The
 * native module sends bodyBase64 byte-perfect (see ProviderHttpModule.kt).
 */
const getNativeProviderHttp = () => {
    try {
        return NativeModules?.ProviderHttpModule?.fetch ? NativeModules.ProviderHttpModule : null;
    } catch (_) {
        return null;
    }
};

const flattenHeaderPairs = (pairs) => {
    const entries = [];
    for (const pair of (pairs || [])) {
        if (Array.isArray(pair) && pair.length >= 2 && pair[0] != null) {
            entries.push([String(pair[0]), String(pair[1])]);
        }
    }
    return entries;
};

/** `Set-Cookie` is response-only. `Cookie` remains allowed for provider WAF flows. */
const BLOCKED_REQUEST_HEADERS = new Set(['set-cookie', 'set-cookie2']);

const toAxiosBody = (body) => {
  if (!body || body.kind === 'none') {
    return undefined;
  }
  if (body.kind === 'text') {
    return body.value;
  }
  return base64ToBytes(body.value);
};

const normalizeHeaders = (entries) => {
  const merged = { ...COMMON_HEADERS };
  for (const [rawKey, value] of (entries || [])) {
    const key = String(rawKey).trim();
    if (!key || BLOCKED_REQUEST_HEADERS.has(key.toLowerCase())) {
      continue;
    }
    // Reject header injection attempts outright.
    if (/[\r\n]/.test(key) || /[\r\n]/.test(String(value))) {
      throw new Error('Invalid header value');
    }
    merged[key] = String(value);
  }
  return merged;
};

const hasHeader = (headers, name) =>
  Object.keys(headers || {}).some(key => key.toLowerCase() === (name || '').toLowerCase());

const toBytes = (data) => {
  if (data == null) {
    return new Uint8Array(0);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (typeof data === 'string') {
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      /* eslint-disable no-bitwise */
      bytes[i] = data.charCodeAt(i) & 0xff;
      /* eslint-enable no-bitwise */
    }
    return bytes;
  }
  const text = JSON.stringify(data) ?? '';
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    /* eslint-disable no-bitwise */
    bytes[i] = text.charCodeAt(i) & 0xff;
    /* eslint-enable no-bitwise */
  }
  return bytes;
};

const flattenResponseHeaders = (raw) => {
  const entries = [];
  if (!raw || typeof raw !== 'object') {
    return entries;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      entries.push([key, value.join(', ')]);
    } else if (value != null) {
      entries.push([key, String(value)]);
    }
  }
  return entries;
};

export const providerFetch = async (rawUrl, request) => {
  const url = validateProviderUrl(rawUrl);
  const release = await providerRateLimiter.acquire(url.hostname);

  try {
    const headers = normalizeHeaders(request?.headers ?? []);
    const body = request?.body ?? { kind: 'none' };
    if (
      body.kind === 'base64' &&
      body.contentType &&
      !hasHeader(headers, 'content-type')
    ) {
      headers['Content-Type'] = body.contentType;
    }
    const cookieKey = Object.keys(headers).find(
      key => key.toLowerCase() === 'cookie',
    );
    if (cookieKey && headers[cookieKey]) {
      // Sync manual Cookie header into native Android CookieManager so OkHttpClient sends it
      await setCookieString(url.toString(), headers[cookieKey]);
    }
    const nativeCookieHeader = await getCookieHeader(url.toString());
    if (nativeCookieHeader) {
      if (cookieKey && headers[cookieKey]) {
        const suppliedCookieNames = new Set(
          headers[cookieKey]
            .split(';')
            .map(cookie => cookie.split('=', 1)[0]?.trim())
            .filter(Boolean),
        );
        const missingNativeCookies = nativeCookieHeader
          .split(';')
          .map(cookie => cookie.trim())
          .filter(cookie => !suppliedCookieNames.has(cookie.split('=', 1)[0]));
        if (missingNativeCookies.length) {
          headers[cookieKey] =
            `${headers[cookieKey]}; ${missingNativeCookies.join('; ')}`;
        }
      } else {
        headers.Cookie = nativeCookieHeader;
      }
    }

    // Abort the request the moment it exceeds the size cap — checking only the
    // finished body would still have buffered the whole (possibly multi-GB)
    // response into the Java heap before the check could run.
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let abortedForSize = false;

    // Preferred transport: native OkHttp bridge (binary-safe bodies, Vega
    // parity). Falls back to axios when the native module is unavailable
    // (e.g. iOS, tests).
    const nativeHttp = getNativeProviderHttp();
    if (nativeHttp) {
      const options = {
        method: (request?.method || 'GET').toUpperCase(),
        headers: Object.entries(headers),
        redirect: request?.redirect === 'manual' ? 'manual' : 'follow',
        timeoutMs: REQUEST_TIMEOUT_MS,
      };
      if (body.kind === 'base64') {
        options.bodyBase64 = body.value;
        if (body.contentType) options.contentType = body.contentType;
      } else if (body.kind === 'text') {
        options.bodyText = body.value;
      }

      const res = await nativeHttp.fetch(url.toString(), options);
      const nativeFinalUrl = res.url || url.toString();
      try {
        const resolved = new URL(nativeFinalUrl);
        if (isPrivateHostname(resolved.hostname)) {
          throw new Error('Provider request redirected to a blocked host');
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('blocked host')) {
          throw error;
        }
      }
      return {
        status: res.status,
        statusText: res.statusText ?? '',
        url: nativeFinalUrl,
        headers: flattenHeaderPairs(res.headers),
        bodyBase64: res.bodyBase64 ?? '',
      };
    }

    const config = {
      url: url.toString(),
      method: (request?.method || 'GET').toUpperCase(),
      headers,
      data: toAxiosBody(body),
      responseType: 'arraybuffer',
      timeout: REQUEST_TIMEOUT_MS,
      maxRedirects: request?.redirect === 'manual' ? 0 : 5,
      signal: controller?.signal,
      onDownloadProgress: (event) => {
        if (Number(event?.loaded || 0) > PROVIDER_FETCH_MAX_BYTES) {
          abortedForSize = true;
          try {
            controller?.abort();
          } catch (_) { }
        }
      },
      // Providers inspect non-2xx responses (WAF detection), so never throw.
      validateStatus: () => true,
      transformResponse: [],
    };

    let response;
    try {
      response = await axios.request(config);
    } catch (error) {
      if (abortedForSize) {
        throw new Error('Provider response is too large');
      }
      throw error;
    }

    const finalUrl =
      (response.request?.responseURL) || url.toString();
    try {
      const resolved = new URL(finalUrl);
      if (isPrivateHostname(resolved.hostname)) {
        throw new Error('Provider request redirected to a blocked host');
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('blocked host')) {
        throw error;
      }
    }

    const bytes = toBytes(response.data);
    // Backstop for engines that never fire progress events: the download cap
    // is the primary guard, this only catches already-buffered overflow.
    if (bytes.byteLength > PROVIDER_FETCH_MAX_BYTES) {
      throw new Error('Provider response is too large');
    }

    return {
      status: response.status,
      statusText: response.statusText ?? '',
      url: finalUrl,
      headers: flattenResponseHeaders(response.headers),
      bodyBase64: bytesToBase64(bytes),
    };
  } finally {
    release();
  }
};
