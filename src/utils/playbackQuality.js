/**
 * Playback Quality and Resolution Engine (Vega Parity)
 *
 * Implements Vega's resolution classification, standard height resolution
 * reduction (including widescreen letterbox crop detection e.g. 1920x800 -> 1080p),
 * quality icon mapping, and clean server title formatting.
 */

const positiveHeight = (height) =>
    typeof height === 'number' && Number.isFinite(height) && height > 0
        ? Math.round(height)
        : 0;

/**
 * Standard heights in ascending order (common video display resolutions)
 */
export const STANDARD_RESOLUTIONS = [144, 240, 360, 480, 576, 720, 1080, 1440, 2160, 4320];

/**
 * Classifies video dimensions into a standard display resolution.
 * Accurately detects cinematic widescreen cropped frames (e.g., 1920x800 -> 1080p,
 * 3840x1600 -> 2160p / 4K, 1280x534 -> 720p) by analyzing retained width at 16:9.
 *
 * @param {{ width?: number, height?: number } | null | undefined} size
 * @returns {number} Standard height in pixels (e.g., 1080, 720, 2160) or 0 if unknown
 */
export const standardHeight = (size) => {
    const height = positiveHeight(size?.height);
    if (!height) return 0;
    const width = positiveHeight(size?.width);

    // Classify cropped widescreen frames by their retained width; also handle portrait video:
    const resolution = width
        ? Math.max(Math.min(width, height), (Math.max(width, height) * 9) / 16)
        : height;

    return STANDARD_RESOLUTIONS.reduce((nearest, candidate) =>
        Math.abs(candidate - resolution) < Math.abs(nearest - resolution) ? candidate : nearest
    );
};

/**
 * Resolves the playback resolution and display label following Vega's priority:
 * 1. Active video track selected height
 * 2. Decoded video frame dimensions (from media decoder onLoad / naturalSize)
 * 3. Parsed dimensions or explicit resolution tokens in source title / quality metadata
 *
 * @param {{ width?: number, height?: number } | null | undefined} decodedSize
 * @param {string} [sourceQuality]
 * @param {Array<{ height?: number, width?: number, selected?: boolean }>} [tracks=[]]
 * @returns {{ height: number, label: string }}
 */
export const getPlaybackQuality = (decodedSize, sourceQuality, tracks = []) => {
    // 1. Check if any video track is explicitly active
    if (Array.isArray(tracks) && tracks.length > 0) {
        const active = tracks.find((t) => t && t.selected && positiveHeight(t.height));
        const activeHeight = standardHeight(active);
        if (activeHeight > 0) {
            return {
                height: activeHeight,
                label: activeHeight >= 2160 ? '4K' : `${activeHeight}p`,
            };
        }
    }

    // 2. Check decoded video size from player engine
    const heightFromSize = standardHeight(decodedSize);
    if (heightFromSize > 0) {
        return {
            height: heightFromSize,
            label: heightFromSize >= 2160 ? '4K' : `${heightFromSize}p`,
        };
    }

    // 3. Fallback: Parse explicit resolution from sourceQuality or stream title
    const quality = String(sourceQuality || '').trim();
    const dimensions = quality.match(/\b(\d{2,5})\s*[x×]\s*(\d{2,5})\b/i);
    const pixels = quality.match(/\b(\d{3,4})p?\b/i);
    const k = quality.match(/\b(2|4|8)k\b/i);

    let fallback = 0;
    if (dimensions) {
        fallback = standardHeight({ width: Number(dimensions[1]), height: Number(dimensions[2]) });
    } else if (k) {
        const mapK = { '2': 1440, '4': 2160, '8': 4320 };
        fallback = mapK[k[1]] || 2160;
    } else if (pixels) {
        fallback = Number(pixels[1]);
    }

    const fallbackHeight = standardHeight({ height: fallback });
    if (fallbackHeight > 0) {
        return {
            height: fallbackHeight,
            label: fallbackHeight >= 2160 ? '4K' : `${fallbackHeight}p`,
        };
    }

    if (/\b(4K|2160P?|UHD)\b/i.test(quality)) return { height: 2160, label: '4K' };
    if (/\b(1440P?|2K|QHD)\b/i.test(quality)) return { height: 1440, label: '1440p' };
    if (/\b(1080P?|FHD)\b/i.test(quality)) return { height: 1080, label: '1080p' };
    if (/\b(720P?|HD)\b/i.test(quality)) return { height: 720, label: '720p' };
    if (/\b(480P?|SD)\b/i.test(quality)) return { height: 480, label: '480p' };
    if (/\b(360P?)\b/i.test(quality)) return { height: 360, label: '360p' };

    return { height: 0, label: 'Auto' };
};

/**
 * Maps a resolution height or fallback quality string to an Ionicons glyph name.
 *
 * @param {number} [height]
 * @param {string} [fallbackQuality]
 * @returns {string} Ionicons glyph name
 */
export const getQualityIconName = (height, fallbackQuality) => {
    const qStr = String(fallbackQuality || '').toLowerCase();
    const parsedHeight = Number(height) || 0;

    if (parsedHeight >= 3000 || qStr.includes('8k') || qStr.includes('4320')) {
        return 'sparkles';
    }
    if (parsedHeight >= 1500 || qStr.includes('4k') || qStr.includes('2160') || qStr.includes('uhd')) {
        return 'sparkles';
    }
    if (parsedHeight >= 1200 || qStr.includes('1440') || qStr.includes('2k')) {
        return 'sparkles-outline';
    }
    if (
        parsedHeight >= 500 ||
        qStr.includes('1080') ||
        qStr.includes('720') ||
        qStr.includes('hd') ||
        qStr.includes('fhd')
    ) {
        return 'film-outline';
    }
    if (parsedHeight > 0 || qStr.includes('480') || qStr.includes('360') || qStr.includes('sd')) {
        return 'film-outline';
    }

    return 'film-outline';
};

/**
 * Strips redundant provider prefixes to display a clean, concise server title (Vega Parity).
 * Example: "4khdHub • HubCloud Server 1" -> "HubCloud Server 1"
 *
 * @param {object} stream - Stream object
 * @param {string} [selectedProvider] - Optional currently selected provider name
 * @returns {string} Clean server title
 */
export const cleanServerTitle = (stream, selectedProvider) => {
    if (!stream) return 'Server';
    const raw = stream.server || stream.name || stream.addonName || 'Server';
    const provider = stream.addonName || stream.providerName || selectedProvider || '';

    if (provider) {
        const prefixRegex = new RegExp(`^${provider}\\s*[•·\\-|]\\s*`, 'i');
        if (prefixRegex.test(raw)) {
            const stripped = raw.replace(prefixRegex, '').trim();
            if (stripped.length > 0) return stripped;
        }
    }
    return raw;
};

/**
 * Finds the same server, quality, and audio tag in a list of streams (Vega Parity).
 * Matches:
 *  1. Server / provider name match (exact or substring)
 *  2. Resolution / quality match (+2 points)
 *  3. Tag / audio match (+1 point)
 *
 * @param {Array<object>} streams - List of candidate streams
 * @param {object} [current] - Active stream being watched
 * @returns {object|undefined} Best matching stream or fallback
 */
export const findSameServer = (streams, current) => {
    if (!Array.isArray(streams) || streams.length === 0 || !current) return undefined;
    const currentServer = (current.server || current.addonName || current.name || current.providerName || '').toLowerCase().trim();
    const currentQuality = (current.quality || '').toLowerCase().trim();
    const currentTag = (current.tag || '').toLowerCase().trim();

    let best = undefined;
    let bestScore = -1;

    for (const stream of streams) {
        if (!stream) continue;
        const serverName = (stream.server || stream.addonName || stream.name || stream.providerName || '').toLowerCase().trim();

        // Server match check (Vega Parity: requires matching server/provider identity)
        const serverMatched = Boolean(
            (currentServer && serverName && (serverName === currentServer || serverName.includes(currentServer) || currentServer.includes(serverName))) ||
            (current.addonId && stream.addonId && current.addonId === stream.addonId)
        );

        if (!serverMatched) continue;

        let score = (serverName === currentServer ? 4 : 2);

        // Quality match
        const sQuality = (stream.quality || '').toLowerCase().trim();
        if (currentQuality && sQuality && (sQuality === currentQuality || sQuality.includes(currentQuality) || currentQuality.includes(sQuality))) {
            score += 2;
        }

        // Tag / audio match
        const sTag = (stream.tag || '').toLowerCase().trim();
        if (currentTag && sTag && sTag === currentTag) {
            score += 1;
        }

        if (score > bestScore) {
            best = stream;
            bestScore = score;
        }
    }

    return best;
};


