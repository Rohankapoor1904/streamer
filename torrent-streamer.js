const express = require('express');
const WebTorrent = require('webtorrent');
const RangeParser = require('range-parser');
const mime = require('mime');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT || 9999);
const DOWNLOAD_PATH = path.resolve(__dirname, 'torrent_cache');
const IDLE_TIMEOUT_MS = Number(process.env.IDLE_TIMEOUT_MS || 1000 * 60 * 10);
const READY_TIMEOUT_MS = Number(process.env.READY_TIMEOUT_MS || 60000);

const DEFAULT_TRACKERS = [
  'http://tracker.opentrackr.org:1337/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.openwebtorrent.com',
];

try {
  fs.mkdirSync(DOWNLOAD_PATH, { recursive: true });
} catch (_) { }

const client = new WebTorrent({
  maxConns: 100,
  dht: true,
  tracker: true,
  utp: true,
});
const app = express();
app.disable('x-powered-by');

const activeTorrents = new Map();
const inflightCreates = new Map();

const normalizeInfoHash = (rawValue) => {
  if (!rawValue) return '';
  const normalized = String(rawValue)
    .trim()
    .replace(/^magnet:\?xt=urn:btih:/i, '')
    .replace(/^urn:btih:/i, '')
    .split(/[/?#&]/)[0]
    .trim();
  if (!/^[a-zA-Z0-9]{32,40}$/.test(normalized)) return '';
  return normalized.length === 40 ? normalized.toLowerCase() : normalized.toUpperCase();
};

const parseTrackers = (query) => {
  const values = [];
  const raw = query?.tr;
  if (Array.isArray(raw)) values.push(...raw);
  else if (raw) values.push(raw);

  return [...new Set(values
    .flatMap((item) => String(item || '').split(','))
    .map((item) => item.trim())
    .filter(Boolean))];
};

const buildMagnet = (infoHash, trackers = []) => {
  const mergedTrackers = [...new Set([...DEFAULT_TRACKERS, ...trackers])];
  const trackerQuery = mergedTrackers.map((tracker) => `tr=${encodeURIComponent(tracker)}`).join('&');
  return `magnet:?xt=urn:btih:${infoHash}${trackerQuery ? `&${trackerQuery}` : ''}`;
};

const waitForReady = (torrent, timeoutMs = READY_TIMEOUT_MS) =>
  new Promise((resolve, reject) => {
    if (!torrent) {
      reject(new Error('TORRENT_MISSING'));
      return;
    }
    if (torrent.ready) {
      resolve(torrent);
      return;
    }

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('TORRENT_READY_TIMEOUT'));
    }, timeoutMs);

    const onReady = () => {
      cleanup();
      resolve(torrent);
    };
    const onError = (error) => {
      cleanup();
      reject(error || new Error('TORRENT_READY_FAILED'));
    };

    const cleanup = () => {
      clearTimeout(timer);
      torrent.removeListener('ready', onReady);
      torrent.removeListener('error', onError);
    };

    torrent.once('ready', onReady);
    torrent.once('error', onError);
  });

const chooseFile = (torrent, fileIdx) => {
  if (typeof fileIdx !== 'undefined' && Number.isInteger(Number(fileIdx))) {
    const idx = Number(fileIdx);
    if (torrent.files[idx]) return torrent.files[idx];
  }
  const extPriority = ['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v'];
  const sorted = torrent.files.slice().sort((a, b) => b.length - a.length);
  for (const ext of extPriority) {
    const match = sorted.find((entry) => String(entry?.name || '').toLowerCase().endsWith(ext));
    if (match) return match;
  }
  return sorted[0] || null;
};

const deleteTorrentFiles = (torrent) => {
  if (!torrent || !Array.isArray(torrent.files)) return;

  const filesToDelete = [];
  const dirsToDelete = new Set();

  torrent.files.forEach((file) => {
    if (!file || !file.path) return;
    const fullPath = path.join(torrent.path, file.path);
    filesToDelete.push(fullPath);

    const relativeDir = path.dirname(file.path);
    if (relativeDir && relativeDir !== '.' && relativeDir !== '/') {
      dirsToDelete.add(path.join(torrent.path, relativeDir));
    }
  });

  const attemptDeletion = () => {
    filesToDelete.forEach((filePath) => {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
          console.log(`[Streamer] manually deleted file: ${filePath}`);
        }
      } catch (_) {}
    });

    const sortedDirs = [...dirsToDelete].sort((a, b) => b.length - a.length);
    sortedDirs.forEach((dirPath) => {
      try {
        if (fs.existsSync(dirPath)) {
          const files = fs.readdirSync(dirPath);
          if (files.length === 0) {
            fs.rmdirSync(dirPath);
            console.log(`[Streamer] manually deleted empty directory: ${dirPath}`);
          }
        }
      } catch (_) {}
    });
  };

  attemptDeletion();
  // Retries to ensure locks are released
  setTimeout(attemptDeletion, 1000);
  setTimeout(attemptDeletion, 4000);
};

const destroyManagedTorrent = (key) => {
  const managed = activeTorrents.get(key);
  if (!managed) return;

  const torrentBackup = {
    path: managed.torrent.path,
    files: (managed.torrent.files || []).map((f) => ({ path: f.path })),
  };

  try {
    client.remove(managed.torrent, { destroyStore: true });
  } catch (_) {
    try {
      managed.torrent.destroy();
    } catch (_) { }
  }
  activeTorrents.delete(key);

  deleteTorrentFiles(torrentBackup);
};

const getOrCreateManaged = async (infoHash, trackers = []) => {
  const existing = activeTorrents.get(infoHash);
  if (existing) {
    existing.lastAccess = Date.now();
    return existing;
  }

  if (inflightCreates.has(infoHash)) {
    return inflightCreates.get(infoHash);
  }

  const createPromise = (async () => {
    let torrent = client.get(infoHash);
    if (!torrent) {
      const magnet = buildMagnet(infoHash, trackers);
      torrent = client.add(magnet, {
        path: DOWNLOAD_PATH,
        announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
        strategy: 'sequential',
        storeCacheSlots: 50
      });
    }

    const managed = {
      torrent,
      lastAccess: Date.now(),
      activeStreams: 0,
      readyPromise: waitForReady(torrent),
      lastError: '',
    };

    torrent.on('done', () => {
      console.log(`Torrent ${infoHash} done`);
    });
    torrent.on('error', (error) => {
      const message = error?.message || String(error);
      managed.lastError = message;
      console.warn(`Torrent ${infoHash} error:`, message);
    });

    activeTorrents.set(infoHash, managed);
    return managed;
  })();

  inflightCreates.set(infoHash, createPromise);
  try {
    return await createPromise;
  } finally {
    inflightCreates.delete(infoHash);
  }
};

app.get('/api/stream', async (req, res) => {
  const infoHash = normalizeInfoHash(req.query.infoHash || req.query.infohash || req.query.hash);
  if (!infoHash) {
    res.status(400).send('Missing or invalid infoHash');
    return;
  }

  const fileIdx = req.query.fileIdx !== undefined ? req.query.fileIdx : undefined;
  const trackers = parseTrackers(req.query);

  let managed;
  try {
    managed = await getOrCreateManaged(infoHash, trackers);
    managed.lastAccess = Date.now();
    await Promise.race([
      managed.readyPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('TORRENT_READY_TIMEOUT')), READY_TIMEOUT_MS)),
    ]);
  } catch (error) {
    if (String(error?.message || '').includes('TORRENT_READY_TIMEOUT')) {
      destroyManagedTorrent(infoHash);
      res.status(504).send('Torrent metadata timed out');
      return;
    }
    console.error('Torrent preparation failed:', error?.message || error);
    res.status(500).send('Failed to prepare torrent');
    return;
  }

  const torrent = managed.torrent;
  const file = chooseFile(torrent, fileIdx);
  if (!file) {
    res.status(404).send('File not found in torrent');
    return;
  }

  // Deselect all OTHER files so WebTorrent focuses bandwidth on the target file only.
  // Then explicitly select the chosen file so its pieces are actively downloaded.
  try {
    if (Array.isArray(torrent.files)) {
      torrent.files.forEach((f) => {
        if (f && f !== file && typeof f.deselect === 'function') {
          f.deselect();
        }
      });
    }
    if (typeof file.select === 'function') {
      file.select();
    }
  } catch (_) { }

  // Prioritize start/end pieces for faster first frame and metadata reads.
  const pieceLength = torrent.pieceLength;
  if (pieceLength && file.length > 0) {
    const startPiece = Math.floor(file.offset / pieceLength);
    const endPiece = Math.ceil((file.offset + file.length) / pieceLength) - 1;
    const twentyMBPieces = Math.ceil((20 * 1024 * 1024) / pieceLength);
    const piecesToSelect = Math.min(twentyMBPieces, Math.max(1, endPiece - startPiece + 1));

    try {
      if (startPiece <= endPiece) {
        torrent.select(startPiece, Math.min(endPiece, startPiece + piecesToSelect - 1), true);
        torrent.critical(startPiece, Math.min(endPiece, startPiece + Math.min(12, piecesToSelect)));
      }
      if (endPiece >= startPiece + piecesToSelect) {
        torrent.select(Math.max(startPiece, endPiece - piecesToSelect + 1), endPiece, true);
      }
    } catch (_) { }
  }

  managed.activeStreams += 1;
  managed.lastAccess = Date.now();

  let streamClosed = false;
  const finishStream = () => {
    if (streamClosed) return;
    streamClosed = true;
    managed.activeStreams = Math.max(0, managed.activeStreams - 1);
    managed.lastAccess = Date.now();
  };

  const total = file.length;
  const range = req.headers.range;

  const writeHeaders = (statusCode, extra = {}) => {
    res.status(statusCode);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mime.getType(file.name) || 'application/octet-stream');
    Object.entries(extra).forEach(([key, value]) => {
      res.setHeader(key, value);
    });
  };

  const pipeStream = (readStream) => {
    req.once('close', () => {
      try { readStream.destroy(); } catch (_) { }
    });
    res.once('close', () => {
      try { readStream.destroy(); } catch (_) { }
      finishStream();
    });
    readStream.once('error', (error) => {
      console.warn('Torrent read stream error:', error?.message || error);
      if (!res.headersSent) {
        res.status(500).send('Failed to read torrent stream');
      } else {
        try { res.destroy(error); } catch (_) { }
      }
      finishStream();
    });
    readStream.pipe(res);
  };

  if (!range) {
    writeHeaders(200, { 'Content-Length': total });
    pipeStream(file.createReadStream());
    return;
  }

  const ranges = RangeParser(total, range, { combine: true });
  if (ranges === -1) {
    writeHeaders(416, { 'Content-Range': `bytes */${total}` });
    res.end();
    finishStream();
    return;
  }
  if (ranges === -2 || !ranges.length) {
    res.status(400).end();
    finishStream();
    return;
  }

  const { start, end } = ranges[0];
  const chunkSize = end - start + 1;

  writeHeaders(206, {
    'Content-Range': `bytes ${start}-${end}/${total}`,
    'Content-Length': chunkSize,
  });
  pipeStream(file.createReadStream({ start, end }));
});

app.get('/api/status', (req, res) => {
  const infoHash = normalizeInfoHash(req.query.infoHash || req.query.hash);
  if (!infoHash) {
    res.status(400).send('Missing or invalid infoHash');
    return;
  }
  const managed = activeTorrents.get(infoHash);
  if (!managed) {
    res.json({ status: 'not-found' });
    return;
  }

  const torrent = managed.torrent;
  res.json({
    status: 'ok',
    infoHash: torrent.infoHash,
    name: torrent.name,
    progress: torrent.progress || 0,
    downloaded: torrent.downloaded || 0,
    downloadSpeed: torrent.downloadSpeed || 0,
    uploaded: torrent.uploaded || 0,
    ratio: torrent.ratio || 0,
    numPeers: typeof torrent.numPeers === 'number' ? torrent.numPeers : (torrent._numPeers || 0),
    ready: Boolean(torrent.ready),
    done: Boolean(torrent.done),
    files: (torrent.files || []).map((entry) => ({ name: entry.name, length: entry.length })),
    lastError: managed.lastError || '',
  });
});

app.get('/api/destroy', (req, res) => {
  const infoHash = normalizeInfoHash(req.query.infoHash || req.query.hash);
  if (!infoHash) {
    res.status(400).send('Missing or invalid infoHash');
    return;
  }
  destroyManagedTorrent(infoHash);
  res.json({ ok: true, destroyed: true });
});

setInterval(() => {
  const current = Date.now();
  for (const [key, managed] of activeTorrents.entries()) {
    if (managed.activeStreams > 0) continue;
    if (current - managed.lastAccess <= IDLE_TIMEOUT_MS) continue;
    console.log(`Destroying idle torrent ${key}`);
    destroyManagedTorrent(key);
  }
}, 1000 * 60);

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Torrent streamer listening on http://127.0.0.1:${PORT}`);
  console.log('Stream endpoint: /api/stream?infoHash=<infoHash>&fileIdx=0&tr=tracker1&tr=tracker2');
});
