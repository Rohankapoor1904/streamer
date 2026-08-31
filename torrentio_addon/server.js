const express = require('express');
const fetch = require('node-fetch');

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
    infoHash: normalizeInfoHash(entry.info_hash || entry.infoHash || entry.hash),
    fileIdx: 0,
    seeds: Number(entry.seeders || entry.seeds || 0),
    peers: Number(entry.leechers || entry.leech || 0),
    size: entry.size || '',
    sources: DEFAULT_TRACKERS.map(tr => `tracker:${tr}`)
  };
};

const searchYts = async (query) => {
  try {
    const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query)}&limit=25`;
    const res = await fetch(url, { timeout: 15000 });
    const json = await res.json();
    if (!json || !json.data || !json.data.movies) return [];
    let streams = [];
    json.data.movies.forEach(m => streams.push(...buildStreamFromYts(m)));
    return streams;
  } catch (e) {
    console.warn('YTS search failed', e.message || e);
    return [];
  }
};

const searchApiBay = async (query) => {
  try {
    // apibay simple search endpoint
    const url = `https://apibay.org/q.php?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { timeout: 15000 });
    const json = await res.json();
    if (!Array.isArray(json)) return [];
    return json.map(buildStreamFromApiBay).filter(Boolean);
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
  const { type, id } = req.params;
  const queryTitle = req.query.title || '';

  // If id looks like IMDb (tt123), use it as search term fallback
  const searchTerm = queryTitle || id || '';

  // Run multiple providers in parallel and combine results
  const providers = [searchYts(searchTerm), searchApiBay(searchTerm)];
  const results = await Promise.allSettled(providers);

  let streams = [];
  results.forEach(r => {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) streams.push(...r.value);
  });

  streams = dedupeByHash(streams);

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

app.listen(PORT, () => {
  console.log(`Torrentio-like addon listening on http://0.0.0.0:${PORT}`);
  console.log(`Manifest: http://0.0.0.0:${PORT}/manifest.json`);
});
