import axios from 'axios';
import { NativeModules } from 'react-native';
import { COMMON_HEADERS } from '../../utils/wafResolver';
import {
  buildRequestCookieHeader,
  ensureJarHydrated,
  storeSetCookies,
  updateRedirectCookieHeader,
  providerAuthor,
} from './providerCookieJar';
import { bytesToBase64, base64ToBytes } from './base64';
import { providerRateLimiter } from './rateLimiter';
import { PROVIDER_FETCH_MAX_BYTES } from './protocol';
import { validateProviderUrl } from './urlGuard';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
let nextRequestId = 0;

/** `Set-Cookie` is response-only. `Cookie` remains allowed for provider WAF flows. */
const BLOCKED_REQUEST_HEADERS = new Set(['set-cookie', 'set-cookie2']);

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
    deleteHeader(merged, key);
    merged[key] = String(value);
  }
  return merged;
};

const hasHeader = (headers, name) =>
  Object.keys(headers || {}).some(key => key.toLowerCase() === (name || '').toLowerCase());

const deleteHeader = (headers, name) => {
  for (const key of Object.keys(headers || {})) {
    if (key.toLowerCase() === (name || '').toLowerCase()) {
      delete headers[key];
    }
  }
};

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

const isUrlLikeString = (val) =>
  typeof val === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(val.trim());

const isUrlObject = (val) => Boolean(
  val &&
  typeof val === 'object' &&
  typeof val.href === 'string' &&
  typeof val.protocol === 'string' &&
  typeof val.hostname === 'string'
);

const isSameOrigin = (a, b) => {
  if (!a || !b) return false;
  return a.protocol === b.protocol && a.host === b.host;
};

const applyRedirectHop = ({
  author,
  status,
  location,
  hopUrl,
  method,
  hopBody,
  headers,
  rawSetCookies,
  redirects,
}) => {
  if (redirects >= MAX_REDIRECTS) {
    throw new Error('Too many provider redirects');
  }

  let nextUrl;
  try {
    nextUrl = validateProviderUrl(new URL(location, hopUrl).toString());
  } catch {
    throw new Error('Provider request redirected to a blocked host');
  }

  let nextMethod = method;
  let nextBody = hopBody;
  if (
    status === 303 ||
    ((status === 301 || status === 302) && method !== 'GET' && method !== 'HEAD')
  ) {
    if (method !== 'HEAD') {
      nextMethod = 'GET';
    }
    nextBody = { kind: 'none' };
    deleteHeader(headers, 'content-type');
    deleteHeader(headers, 'content-length');
  }

  if (!isSameOrigin(nextUrl, hopUrl)) {
    deleteHeader(headers, 'authorization');
    deleteHeader(headers, 'proxy-authorization');
  }

  const hopCookie = isSameOrigin(nextUrl, hopUrl)
    ? updateRedirectCookieHeader(
        nextUrl.toString(),
        headers.Cookie,
        rawSetCookies,
      )
    : buildRequestCookieHeader(author, nextUrl.toString());

  deleteHeader(headers, 'cookie');
  if (hopCookie) {
    headers.Cookie = hopCookie;
  }

  return { nextUrl, nextMethod, nextBody };
};

export const providerFetch = async (authorRaw, rawUrl, request, signal = null) => {
  // Support both (rawUrl, request, signal) and (author, rawUrl, request, signal) signatures
  let author = 'default';
  let targetUrl = rawUrl;
  let req = request;
  let abortSignal = signal;

  if (
    typeof authorRaw === 'string' &&
    !isUrlLikeString(authorRaw) &&
    (typeof rawUrl === 'string' || isUrlObject(rawUrl))
  ) {
    author = providerAuthor(authorRaw);
    targetUrl = rawUrl;
    req = request;
    abortSignal = signal;
  } else {
    // Legacy 2/3-argument call: (rawUrl, request, signal)
    author = 'default';
    targetUrl = authorRaw;
    req = rawUrl;
    abortSignal = request;
  }

  if (abortSignal?.aborted) {
    throw new Error('Provider request aborted');
  }

  const url = validateProviderUrl(targetUrl);
  const release = await providerRateLimiter.acquire(url.hostname, abortSignal);

  const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const requestId = `provider-http-${++nextRequestId}`;
  const onAbort = () => {
    try { abortController?.abort(); } catch (_) {}
    try { NativeModules?.ProviderHttpModule?.cancel?.(requestId); } catch (_) {}
  };
  if (abortSignal) {
    abortSignal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    if (abortSignal?.aborted) {
      throw new Error('Provider request aborted');
    }

    await ensureJarHydrated(author);
    const headers = normalizeHeaders(req?.headers ?? []);
    const body = req?.body ?? { kind: 'none' };
    if (
      body.kind === 'base64' &&
      body.contentType &&
      !hasHeader(headers, 'content-type')
    ) {
      headers['Content-Type'] = body.contentType;
    }

    // Attach cookies from author's jar
    const cookieKey = Object.keys(headers).find(
      key => key.toLowerCase() === 'cookie',
    );
    const cookieHeader = buildRequestCookieHeader(
      author,
      url.toString(),
      cookieKey ? headers[cookieKey] : undefined,
    );
    if (cookieKey) {
      delete headers[cookieKey];
    }
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }

    // Preferred transport: native OkHttp bridge with cookie recording and cancellation
    const nativeHttp = getNativeProviderHttp();
    if (nativeHttp) {
      const followRedirects = req?.redirect !== 'manual';
      let hopUrl = url;
      let method = (req?.method || 'GET').toUpperCase();
      let hopBody = body;

      for (let redirects = 0; ; redirects++) {
        if (abortSignal?.aborted) throw new Error('Provider request aborted');
        const headerPairs = Object.entries(headers);
        const options = {
          method,
          headers: headerPairs,
          redirect: 'manual', // Manual hops so we record Set-Cookie from every hop
          timeoutMs: REQUEST_TIMEOUT_MS,
          requestId,
        };
        if (hopBody.kind === 'base64') {
          options.bodyBase64 = hopBody.value;
          if (hopBody.contentType) options.contentType = hopBody.contentType;
        } else if (hopBody.kind === 'text') {
          options.bodyText = hopBody.value;
        }

        const res = await nativeHttp.fetch(hopUrl.toString(), options);
        if (abortSignal?.aborted) throw new Error('Provider request aborted');
        if (typeof res?.bodyBase64 === 'string' && Math.floor((res.bodyBase64.length * 3) / 4) > PROVIDER_FETCH_MAX_BYTES) {
          throw new Error('Provider response is too large');
        }

        const finalUrl = res.url || hopUrl.toString();

        // Record Set-Cookie from this hop
        for (const pair of (res.cookies || [])) {
          if (Array.isArray(pair) && pair.length >= 2) {
            storeSetCookies(author, pair[0], [pair[1]]);
          }
        }

        const location = (flattenHeaderPairs(res.headers)).find(
          pair => pair && pair.length >= 2 && pair[0].toLowerCase() === 'location',
        )?.[1];

        if (!followRedirects || !REDIRECT_STATUSES.has(res.status) || !location) {
          return {
            status: res.status,
            statusText: res.statusText || '',
            url: finalUrl,
            headers: (() => {
              const out = [];
              for (const pair of (res.headers || [])) {
                if (Array.isArray(pair) && pair.length >= 2) {
                  out.push(pair);
                  if (String(pair[0]).toLowerCase() === 'set-cookie') {
                    out.push(['x-set-cookie', pair[1]]);
                  }
                }
              }
              return out;
            })(),
            bodyBase64: res.bodyBase64 || '',
          };
        }

        if (redirects >= MAX_REDIRECTS) {
          throw new Error('Too many provider redirects');
        }

        const hopResult = applyRedirectHop({
          author,
          status: res.status,
          location,
          hopUrl,
          method,
          hopBody,
          headers,
          rawSetCookies: (res.cookies || []).filter(p => Array.isArray(p) && p.length >= 2).map(p => p[1]),
          redirects,
        });
        hopUrl = hopResult.nextUrl;
        method = hopResult.nextMethod;
        hopBody = hopResult.nextBody;
      }
    }

    // Axios fallback (e.g. tests or environments without native module) — manual hop loop enforces SSRF & header stripping
    const followRedirects = req?.redirect !== 'manual';
    let hopUrl = url;
    let method = (req?.method || 'GET').toUpperCase();
    let hopBody = body;

    for (let redirects = 0; ; redirects++) {
      if (abortSignal?.aborted) throw new Error('Provider request aborted');
      let abortedForSize = false;

      const config = {
        url: hopUrl.toString(),
        method,
        headers: { ...headers },
        data: toAxiosBody(hopBody),
        responseType: 'arraybuffer',
        timeout: REQUEST_TIMEOUT_MS,
        maxRedirects: 0,
        signal: abortController?.signal,
        withCredentials: false,
        validateStatus: () => true,
        transformResponse: [],
        onDownloadProgress: (event) => {
          if (Number(event?.loaded || 0) > PROVIDER_FETCH_MAX_BYTES) {
            abortedForSize = true;
            try {
              abortController?.abort();
            } catch (_) {}
          }
        },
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

      const finalUrl = response.request?.responseURL || hopUrl.toString();
      try {
        validateProviderUrl(finalUrl);
      } catch {
        throw new Error('Provider request redirected to a blocked host');
      }

      const rawSetCookie = response.headers?.['set-cookie'];
      const cookieHeaders = rawSetCookie
        ? (Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie])
        : [];
      if (cookieHeaders.length > 0) {
        storeSetCookies(author, finalUrl, cookieHeaders);
      }

      const location = response.headers?.location || response.headers?.Location;
      const locationStr = Array.isArray(location) ? location[0] : location;

      if (!followRedirects || !REDIRECT_STATUSES.has(response.status) || !locationStr) {
        const bytes = toBytes(response.data);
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
      }

      const hopResult = applyRedirectHop({
        author,
        status: response.status,
        location: String(locationStr),
        hopUrl,
        method,
        hopBody,
        headers,
        rawSetCookies: cookieHeaders,
        redirects,
      });
      hopUrl = hopResult.nextUrl;
      method = hopResult.nextMethod;
      hopBody = hopResult.nextBody;
    }
  } finally {
    if (abortSignal) {
      abortSignal.removeEventListener('abort', onAbort);
    }
    release();
  }
};
