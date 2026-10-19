const express = require('express');
const fetch = globalThis.fetch || ((...args) => import('node-fetch').then(({ default: f }) => f(...args)));

const PORT = Number(process.env.PORT || 4000);
const STREAMER_BASE = process.env.STREAMER_BASE || 'http://127.0.0.1:9999/api/stream';
const DEFAULT_TRACKERS = [
  'http://tracker.opentrackr.org:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'wss://tracker.openwebtorrent.com'
];

const app = express();
app.disable('x-powered-by');

const normalizeInfoHash = (raw) => {
  if (!raw) return '';
  const v = String(raw).trim().replace(/^urn:btih:/i, '').replace(/[^a-zA-Z0-9]/g, '');
  return v.length === 40 ? v.toLowerCase() : v.toUpperCase();
};

// Words that appear in almost every release name and therefore carry no
// identifying power when matching a torrent back to the requested title.
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with',
  'part', 'movie', 'film', 'complete', 'multi', 'dual', 'audio', 'proper',
  'repack', 'extended', 'remastered', 'unrated', 'final', 'full'
]);

const titleTokens = (title) =>
  String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

// Lowercase + collapse every separator (dots, dashes, brackets) to a space so
// "The.Love.Hypothesis.2026" and "The Love Hypothesis (2026)" compare equal.
const normalizeRelease = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const startsWithTokens = (tokens, prefix) =>
  prefix.length > 0 && prefix.every((t, i) => tokens[i] === t);

/**
 * Guard against "search returns anything" results. apibay's q.php is a fuzzy
 * full-text search: a query like "The Fix 2026" happily returns "Masters of the
 * Universe FIX" and "[OnlyFans] ... Fix The Walls", and "Runner 2026" returns
 * "The Runner". Returning those as streams makes the player play a completely
 * different title than the one the user clicked.
 *
 * A torrent is kept only when the requested title survives as a contiguous
 * phrase (multi-word) or leads the release name (single word), and — when we
 * know the requested year — it either carries the same year or carries no year.
 */
const matchesRequestedTitle = (releaseTitle, query, queryYear) => {
  const rel = normalizeRelease(releaseTitle);
  if (!rel) return false;

  const relTokens = rel.split(' ');
  const queryTokens = titleTokens(query);
  if (queryTokens.length === 0) return true;

  if (queryTokens.length === 1) {
    // A single-word title is only trustworthy when it *leads* the release name
    // ("Verity 2026 ...", "Fix 2026 ...", "The Fix 2026 ..."). Matching it
    // anywhere let "Masters of the Universe FIX" and "... Fix The Walls" pass.
    const fullPrefix = normalizeRelease(query).split(' ');
    if (!startsWithTokens(relTokens, fullPrefix) && !startsWithTokens(relTokens, queryTokens)) {
      return false;
    }
  } else {
    // Multi-word titles must survive as a contiguous phrase, which keeps
    // alternate releases ("The Love Hypothesis ... ITA ENG") while rejecting
    // titles that merely share a word.
    let contiguous = false;
    for (let i = 0; i + queryTokens.length <= relTokens.length; i++) {
      if (queryTokens.every((t, j) => relTokens[i + j] === t)) { contiguous = true; break; }
    }
    if (!contiguous) return false;
  }

  // Year agreement: reject an explicit conflicting year, keep unknown-year releases.
  if (queryYear) {
    const yearMatches = rel.match(/\b(19\d{2}|20\d{2})\b/g);
    if (yearMatches && !yearMatches.includes(String(queryYear))) return false;
  }

  return true;
};

const buildStreamFromYts = (movie) => {
  if (!movie || !movie.torrents) return [];
  return movie.torrents.map(t => ({
    name: 'YTS',
    title: movie.title || movie.title_long || '',
    infoHash: normalizeInfoHash(t.hash || t.hashString || t.hash_value),
    fileIdx: 0,
    seeds: t.seeds || t.seed || 0,
    peers: t.peers || t.peers || 0,
    size: t.size || '',
    sources: DEFAULT_TRACKERS.map(tr => `tracker:${tr}`)
  }));
};

const buildStreamFromApiBay = (entry) => {
  if (!entry) return null;
  return {
    name: 'ThePirateBay (apibay)',
    title: entry.name || '',
    imdb: String(entry.imdb || '').trim().toLowerCase(),
    infoHash: normalizeInfoHash(entry.info_hash || entry.infoHash || entry.hash),
    fileIdx: 0,
    seeds: Number(entry.seeders || entry.seeds || 0),
    peers: Number(entry.leechers || entry.leech || 0),
    size: entry.size || '',
    sources: DEFAULT_TRACKERS.map(tr => `tracker:${tr}`)
  };
};

const searchYts = async (query, queryYear) => {
  try {
    const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&limit=25`;
    const res = await fetch(url, { timeout: 15000 });
    const json = await res.json();
    if (!json || !json.data || !json.data.movies) return [];
    let streams = [];
    json.data.movies
      .filter(m => matchesRequestedTitle(m.title_long || m.title, query, queryYear))
      .forEach(m => streams.push(...buildStreamFromYts(m)));
    return streams;
  } catch (e) {
    console.warn('YTS search failed', e.message || e);
    return [];
  }
};

const searchApiBay = async (query, queryYear, imdbId) => {
  try {
    // apibay simple search endpoint
    const url = `https://apibay.org/q.php?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { timeout: 15000 });
    const json = await res.json();
    if (!Array.isArray(json)) return [];
    return json
      .filter(entry => entry && entry.name && entry.name !== 'No results returned')
      // When we know the IMDb id, apibay's own imdb field is the strongest
      // signal — it rejects fuzzy matches like "The Runner" for "Runner".
      .filter(entry => imdbId
        ? String(entry.imdb || '').toLowerCase() === imdbId
        : matchesRequestedTitle(entry.name, query, queryYear))
      .map(buildStreamFromApiBay)
      .filter(Boolean);
  } catch (e) {
    console.warn('apibay search failed', e.message || e);
    return [];
  }
};

const dedupeByHash = (items) => {
  const map = new Map();
  items.forEach(it => {
    const key = (it.infoHash || it.hash || '') + '|' + (it.size || '') + '|' + (it.title || '');
    if (!map.has(key)) map.set(key, it);
    else {
      // prefer higher seeds
      const prev = map.get(key);
      if ((it.seeds || 0) > (prev.seeds || 0)) map.set(key, it);
    }
  });
  return Array.from(map.values());
};

app.get('/manifest.json', (req, res) => {
  const manifest = {
    id: 'local.torrentio.advanced',
    version: '1.0.0',
    name: 'Local Torrentio-like Addon (Advanced Scaffold)',
    description: 'Offers torrent sources (YTS + apibay) and returns stream objects with infoHash for local streamer integration.',
    resources: ['stream'],
    types: ['movie', 'series'],
    catalogs: [],
    logo: null
  };
  res.json(manifest);
});

// Stream endpoint shape expected by stremio-style clients: /stream/:type/:id.json
app.get('/stream/:type/:id.json', async (req, res) => {
  const { id } = req.params;
  const queryTitle = req.query.title || '';

  // The app always queries with the IMDb id in the path. Prefer it — apibay's
  // own imdb field then pins results to the exact title. Fall back to a
  // caller-supplied ?title= when no id is usable.
  const isImdbId = /^tt\d+$/i.test(id || '');
  const requestedYearMatch = String(queryTitle).match(/\b(19\d{2}|20\d{2})\b/);
  const requestedYear = requestedYearMatch ? requestedYearMatch[1] : null;

  const requestedTitle = !isImdbId && queryTitle ? queryTitle : '';
  const searchTerm = isImdbId ? id : (queryTitle || id || '');

  // Run multiple providers in parallel and combine results
  const providers = [
    searchYts(searchTerm, requestedYear),
    searchApiBay(searchTerm, requestedYear, isImdbId ? String(id).toLowerCase() : ''),
  ];
  const results = await Promise.allSettled(providers);

  let streams = [];
  results.forEach(r => {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) streams.push(...r.value);
  });

  streams = dedupeByHash(streams);

  // Second-pass guard: an IMDb-id query is already pinned by the provider, but
  // a title query must still match the requested title/year.
  if (requestedTitle) {
    streams = streams.filter(s => matchesRequestedTitle(s.title, requestedTitle, requestedYear));
  }

  // Map to the Torrentio-like stream object format
  const mapped = streams.map(s => {
    const infoHash = s.infoHash || '';
    const streamObj = {
      name: s.name || 'torrent',
      title: s.title || '',
      // no direct url - we return infoHash so the client can use a local streamer
      url: null,
      infoHash: infoHash,
      fileIdx: s.fileIdx || 0,
      sources: s.sources || [],
      seeds: s.seeds || 0,
      peers: s.peers || 0,
      size: s.size || ''
    };

    // For convenience, also expose a ready-to-play http streaming URL if STREAMER_BASE points to a streamer
    if (infoHash) {
      const trackerParams = (s.sources || []).filter(x => x.startsWith('tracker:')).map(tr => `tr=${encodeURIComponent(tr.slice('tracker:'.length))}`).join('&');
      streamObj.trackerParams = trackerParams;
      streamObj.resolvedUrl = `${STREAMER_BASE}?infoHash=${encodeURIComponent(infoHash)}${trackerParams ? `&${trackerParams}` : ''}`;
    }

    return streamObj;
  });

  res.json({ streams: mapped });
});

// Only bind a port when run directly; requiring this file (e.g. from tests)
// must not start a listening server.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Torrentio-like addon listening on http://0.0.0.0:${PORT}`);
    console.log(`Manifest: http://0.0.0.0:${PORT}/manifest.json`);
  });
}

module.exports = { app, matchesRequestedTitle, titleTokens, normalizeInfoHash };
