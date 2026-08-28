/**
 * Utility functions for extracting YouTube trailers
 */

/**
 * Extracts a 11-character YouTube video ID from various YouTube URL formats or strings.
 *
 * @param {string} source - The source string or URL
 * @returns {string|null} The YouTube video ID or null if invalid
 */
export const extractYoutubeId = (source) => {
  if (!source || typeof source !== 'string') return null;

  const cleaned = source.trim();

  // YouTube URLs patterns
  const patterns = [
    /youtube\.com\/watch\?v=([^&\s?#]+)/i,
    /youtube\.com\/embed\/([^&\s?#]+)/i,
    /youtube\.com\/v\/([^&\s?#]+)/i,
    /youtu\.be\/([^&\s?#]+)/i,
    /youtube\.com\/shorts\/([^&\s?#]+)/i
  ];

  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }

  // If no URL pattern matched, check if it's already a clean 11-char ID
  if (cleaned.length === 11) {
    return cleaned;
  }

  return null;
};

/**
 * Finds the trailer YouTube ID from Cinemeta's metadata structure.
 *
 * @param {object} meta - The metadata object from Cinemeta
 * @returns {string|null} The YouTube video ID or null
 */
export const getTrailerId = (meta) => {
  if (!meta) return null;

  // 1. Check meta.trailers array (modern Stremio format)
  if (Array.isArray(meta.trailers) && meta.trailers.length > 0) {
    const first = meta.trailers.find(t => t && t.source);
    if (first) {
      const id = extractYoutubeId(first.source);
      if (id) return id;
    }
  }

  // 2. Check meta.trailer field (legacy format / single string)
  if (meta.trailer) {
    if (typeof meta.trailer === 'string') {
      const id = extractYoutubeId(meta.trailer);
      if (id) return id;
    }
    if (typeof meta.trailer === 'object' && meta.trailer.source) {
      const id = extractYoutubeId(meta.trailer.source);
      if (id) return id;
    }
  }

  return null;
};
