/**
 * Torrentio Tracker & Stream Scraper
 * Extracts direct HTTP links and infoHash streams from the standard Torrentio add-on.
 */

const BASE_URL = 'https://torrentio.strem.fun';

/**
 * Fetch streams for a specific movie or series episode.
 * 
 * @param {string} type 'movie' or 'series'
 * @param {string} id IMDb ID (e.g. tt1234567)
 * @param {number} season (Optional) Season number for series
 * @param {number} episode (Optional) Episode number for series
 * @returns {Array} Array of playable HTTP streams
 */
export const fetchStreams = async (type, id, season, episode) => {
    try {
        // Stremio format for series is tt1234567:season:episode
        const queryId = type === 'series' && season && episode
            ? `${id}:${season}:${episode}`
            : id;

        const streamUrl = `${BASE_URL}/stream/${type}/${queryId}.json`;

        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeout = controller ? setTimeout(() => controller.abort(), 8000) : null;
        const response = await fetch(streamUrl, controller ? { signal: controller.signal } : {});
        if (timeout) clearTimeout(timeout);

        if (!response.ok) {
            return [];
        }

        const data = await response.json();

        if (!data || !data.streams) {
            return [];
        }

        // Direct HTTP links and infoHash torrents can both be played back by the app.
        return data.streams.map(stream => ({
            name: stream.name || 'Unknown',
            title: stream.title || 'Direct Link',
            url: stream.url || null,
            infoHash: stream.infoHash || null,
            size: extractSizeFromTitle(stream.title)
        }));
    } catch (error) {
        console.error(`[Torrentio] Error fetching streams for ${id}:`, error);
        return [];
    }
};

// Utility to parse the human-readable size out of the Torrentio title block
const extractSizeFromTitle = (title) => {
    if (!title) return 'Unknown Size';
    // Often looks like "🎬 Movie Name \n 🌐 1080p \n 📦 1.4 GB"
    const sizeMatch = title.match(/[\d.]+\s*(GB|MB)/i);
    return sizeMatch ? sizeMatch[0] : 'Unknown Size';
};
