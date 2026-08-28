/**
 * Format bytes to human-readable string (KB, MB, GB, etc.)
 * @param {number} bytes - Number of bytes to format
 * @param {number} [decimals=2] - Number of decimal places
 * @returns {string} Formatted string (e.g., "1.5 MB")
 * @example
 * formatBytes(1024) // "1 KB"
 * formatBytes(1536, 1) // "1.5 KB"
 * formatBytes(0) // "0 Bytes"
 */
export const formatBytes = (bytes, decimals = 2) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

/**
 * Extract filename from URL
 * Tries multiple strategies:
 * 1. Check query parameters (filename, name)
 * 2. Extract from URL path
 * 3. Generate fallback name with timestamp
 * 
 * @param {string} url - URL to extract filename from
 * @returns {string} Extracted or generated filename
 * @example
 * getFilenameFromUrl('https://example.com/video.mp4') // "video.mp4"
 * getFilenameFromUrl('https://example.com/stream?filename=movie.mkv') // "movie.mkv"
 * getFilenameFromUrl('https://example.com/') // "file_1234567890"
 */
export const getFilenameFromUrl = (url) => {
    try {
        const parsed = new URL(url);
        const fromQuery = parsed.searchParams.get('filename') || parsed.searchParams.get('name');
        if (fromQuery) return decodeURIComponent(fromQuery);

        const lastSegment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
        if (lastSegment && lastSegment.includes('.')) return lastSegment;

        if (parsed.searchParams.get('download') === '1') {
            const suffix = lastSegment || Date.now().toString();
            return `video_${suffix}.mp4`;
        }

        return lastSegment || `file_${Date.now()}`;
    } catch (e) {
        try {
            const fallback = url.split('/').pop().split('?')[0];
            return fallback || `file_${Date.now()}`;
        } catch (_) {
            return `file_${Date.now()}`;
        }
    }
};

/**
 * Sanitize filename for filesystem compatibility
 * - Removes illegal characters (/, \, ?, *, :, <, >, ", |)
 * - Collapses whitespace
 * - Limits length to 200 characters (preserving extension)
 * - Ensures non-empty result
 * 
 * @param {string} name - Filename to sanitize
 * @returns {string} Sanitized filename safe for all platforms
 * @example
 * sanitizeFilename('My Movie: Part 1.mp4') // "My Movie_ Part 1.mp4"
 * sanitizeFilename('a'.repeat(300) + '.mp4') // "aaa...aaa.mp4" (200 chars)
 * sanitizeFilename('') // "file_1234567890"
 */
export const sanitizeFilename = (name) => {
    if (!name || typeof name !== 'string') return `file_${Date.now()}`;
    // Strip characters illegal on Android / iOS / Windows filesystems
    let safe = name.replace(/[\/\\?*:<>"|]/g, '_').replace(/\s+/g, ' ').trim();
    // Collapse consecutive underscores
    safe = safe.replace(/_{2,}/g, '_');
    // Clamp length (keep extension intact)
    const MAX_LEN = 200;
    if (safe.length > MAX_LEN) {
        const dotIdx = safe.lastIndexOf('.');
        if (dotIdx > 0) {
            const ext = safe.slice(dotIdx);
            safe = safe.slice(0, MAX_LEN - ext.length) + ext;
        } else {
            safe = safe.slice(0, MAX_LEN);
        }
    }
    return safe || `file_${Date.now()}`;
};
