import { useCallback, useEffect, useRef, useState } from 'react';
import { getOptimizedImageUrl } from './cinemeta';

const normalizeSecureUri = (rawUri) => {
  if (!rawUri || typeof rawUri !== 'string') return '';
  const trimmed = rawUri.trim();
  if (!trimmed) return '';
  return /^http:\/\//i.test(trimmed) ? trimmed.replace(/^http:\/\//i, 'https://') : trimmed;
};

const optimizeImageSafe = (secure, type) =>
  typeof getOptimizedImageUrl === 'function' ? getOptimizedImageUrl(secure, type) : secure;

/**
 * Builds an ordered, deduplicated list of candidate hero/backdrop URLs so a
 * missing or transiently failing Metahub/TMDB URL falls back cleanly to poster
 * or secondary artwork instead of locking on an empty skeleton.
 */
export const buildHeroImageCandidates = (primary, fallback = null) => {
  const candidates = [];
  const seen = new Set();
  const push = (raw, type) => {
    const secure = normalizeSecureUri(raw);
    if (!secure) return;
    const optimized = optimizeImageSafe(secure, type);
    if (optimized && !seen.has(optimized)) {
      seen.add(optimized);
      candidates.push(optimized);
    }
  };

  push(primary?.background, 'backdrop');
  push(fallback?.background, 'backdrop');
  const imdbId = primary?.id || primary?.imdb_id || fallback?.id || fallback?.imdb_id;
  const cleanImdb = imdbId ? String(imdbId).split(':')[0] : '';
  if (cleanImdb && /^tt\d+/.test(cleanImdb)) {
    push(`https://images.metahub.space/background/medium/${cleanImdb}/img`, 'backdrop');
  }
  push(primary?.poster, 'poster');
  push(fallback?.poster, 'poster');
  return candidates;
};

/**
 * Bounded automatic retry hook for transient image load errors (e.g. 5G packet
 * drops / tower handoffs). Resets cleanly whenever `activeUri` changes.
 */
export const useImageRetry = (activeUri, maxRetries = 2) => {
  const [retryState, setRetryState] = useState({ uri: activeUri || '', count: 0 });
  const timerRef = useRef(null);

  const retryCount = retryState.uri === (activeUri || '') ? retryState.count : 0;

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRetryState({ uri: activeUri || '', count: 0 });
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [activeUri]);

  const scheduleRetry = useCallback(
    (onBeforeRetry) => {
      if (!activeUri || retryCount >= maxRetries) {
        return false;
      }
      if (timerRef.current) return true;
      const delayMs = 1100 * (retryCount + 1);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setRetryState((prev) => {
          const base = prev.uri === activeUri ? prev.count : 0;
          return { uri: activeUri, count: base + 1 };
        });
        onBeforeRetry?.();
      }, delayMs);
      return true;
    },
    [activeUri, retryCount, maxRetries],
  );

  return {
    retryCount,
    canRetry: Boolean(activeUri && retryCount < maxRetries),
    scheduleRetry,
  };
};
