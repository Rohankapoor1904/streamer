import { NativeModules, Platform } from 'react-native';

const PROXY_PATH_SEGMENT = '/local-stream-proxy/';

export const isLocalProxyUrl = (rawUrl) =>
  typeof rawUrl === 'string' && rawUrl.includes(PROXY_PATH_SEGMENT);

const shouldProxyUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  // Already proxied, loopback (torrent gateway), or playlist manifest (relative segments).
  if (isLocalProxyUrl(trimmed)) return false;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[?::1\]?)[:/]/i.test(trimmed)) return false;
  if (/\.m3u8(?:$|\?)|\.mpd(?:$|\?)|\/playlist\b/i.test(trimmed)) return false;
  return true;
};

/**
 * Registers a progressive HTTP/HTTPS video URL with the native OkHttp parallel-range proxy
 * so libVLC receives custom headers (Origin, Authorization, Cookie, Referer) over a pooled
 * connection and multi-connection Range throughput when single sockets are throttled.
 * Falls back to the original URL when unavailable (iOS, Jest, HLS, or loopback gateway).
 */
export const registerProxiedStream = async (url, headers = null) => {
  if (Platform.OS !== 'android' || !shouldProxyUrl(url)) {
    return url;
  }
  const mod = NativeModules?.LocalStreamProxyModule;
  if (!mod || typeof mod.registerStream !== 'function') {
    return url;
  }
  try {
    const cleanHeaders = headers && typeof headers === 'object' ? headers : null;
    const proxied = await mod.registerStream(url, cleanHeaders);
    return typeof proxied === 'string' && proxied ? proxied : url;
  } catch (_) {
    return url;
  }
};

export const unregisterProxiedStream = (proxyUrl) => {
  if (Platform.OS !== 'android' || !isLocalProxyUrl(proxyUrl)) return;
  try {
    NativeModules?.LocalStreamProxyModule?.unregisterStream?.(proxyUrl);
  } catch (_) {}
};
