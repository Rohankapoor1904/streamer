/**
 * Torrentio Tracker & Stream Scraper
 * Extracts direct HTTP links from Stremio add-ons. 
 * Requires a Debrid service API Key (e.g. Real-Debrid) for torrent-to-http conversion.
 */

// If no Debrid key is provided, Torrentio returns magnet links which ADM cannot play.
// Providing a Real-Debrid key allows Torrentio to instantly return direct blazing-fast HTTP links.
const getBaseUrl = (debridProvider, debridApiKey) => {
    if (debridProvider && debridApiKey) {
        // e.g. realdebrid=API_KEY
        return `https://torrentio.strem.fun/${debridProvider}=${debridApiKey}`;
    }
    // Fallback to standard Torrentio (mostly returns infoHashes, but some http might exist)
    return 'https://torrentio.strem.fun';
};

/**
 * Fetch streams for a specific movie or series episode.
 * 
 * @param {string} type 'movie' or 'series'
 * @param {string} id IMDb ID (e.g. tt1234567)
 * @param {number} season (Optional) Season number for series
 * @param {number} episode (Optional) Episode number for series
 * @param {string} debridProvider e.g. 'realdebrid', 'alldebrid', 'premiumize'
 * @param {string} debridApiKey The user's Debrid API key
 * @returns {Array} Array of playable HTTP streams
 */
export const fetchStreams = async (type, id, season, episode, debridProvider, debridApiKey) => {
    try {
        const baseUrl = getBaseUrl(debridProvider, debridApiKey);

        // Stremio format for series is tt1234567:season:episode
        const queryId = type === 'series' && season && episode
            ? `${id}:${season}:${episode}`
            : id;

        const streamUrl = `${baseUrl}/stream/${type}/${queryId}.json`;
        console.log('[Torrentio] Fetching from:', streamUrl.replace(debridApiKey, '***'));

        const response = await fetch(streamUrl);
        const data = await response.json();

        if (!data || !data.streams) {
            return [];
        }

        // Filter ONLY for direct HTTP links. We cannot download infoHashes without a torrent engine.
        const httpStreams = data.streams.filter(stream => stream.url && stream.url.startsWith('http'));

        return httpStreams.map(stream => ({
            name: stream.name || 'Unknown',
            title: stream.title || 'Direct Link',
            url: stream.url,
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
