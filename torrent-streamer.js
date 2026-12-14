const express = require('express');
const RangeParser = require('range-parser');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT || 9999);
const DOWNLOAD_PATH = path.resolve(__dirname, 'torrent_cache');
const IDLE_TIMEOUT_MS = Number(process.env.IDLE_TIMEOUT_MS || 1000 * 60 * 10);
const READY_TIMEOUT_MS = Number(process.env.READY_TIMEOUT_MS || 60000);
const STORE_CACHE_SLOTS = 140;
const SEEK_CRITICAL_BYTES = 12 * 1024 * 1024;
const SEEK_LOOKAHEAD_BYTES = 25 * 1024 * 1024;
const INITIAL_WINDOW_BYTES = 20 * 1024 * 1024;

const DEFAULT_TRACKERS = [
  'http://tracker.opentrackr.org:1337/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.openwebtorrent.com',
];

const FALLBACK_MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.srt': 'application/x-subrip',
  '.vtt': 'text/vtt',
};

try {
  fs.mkdirSync(DOWNLOAD_PATH, { recursive: true });
} catch (_) { }

let WebTorrentCtor = null;
let mimeModule = null;
let client = null;
let clientPromise = null;
let mimePromise = null;

const importWebTorrent = async () => {
  try {
    return await import('webtorrent');
  } catch (err) {
    if (
      err?.code === 'ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING' ||
      String(err?.message || '').includes('experimental-vm-modules')
    ) {
      return require('webtorrent');
    }
    throw err;
  }
};

const importMime = async () => {
  try {
    return await import('mime');
  } catch (err) {
    if (
      err?.code === 'ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING' ||
      String(err?.message || '').includes('experimental-vm-modules')
    ) {
      return require('mime');
    }
    throw err;
  }
};

const ensureMime = async () => {
  if (mimeModule) return mimeModule;
  if (!mimePromise) {
    mimePromise = importMime()
      .then((mod) => {
        mimeModule = mod || null;
        return mimeModule;
      })
      .catch((err) => {
        mimePromise = null;
        throw err;
      });
  }
  return mimePromise;
};

const getMimeType = (filename) => {
  try {
    if (typeof mimeModule?.getType === 'function') {
      const resolved = mimeModule.getType(filename);
      if (resolved) return resolved;
    }
    if (typeof mimeModule?.default?.getType === 'function') {
      const resolved = mimeModule.default.getType(filename);
      if (resolved) return resolved;
    }
  } catch (_) { }
  const ext = path.extname(String(filename || '')).toLowerCase();
  return FALLBACK_MIME_TYPES[ext] || 'application/octet-stream';
};

const ensureClient = async () => {
  if (client) return client;
  if (!clientPromise) {
    clientPromise = (async () => {
      const [wtMod] = await Promise.all([
        importWebTorrent(),
        ensureMime().catch(() => null),
      ]);
      const resolvedCtor = wtMod?.default?.default || wtMod?.default || wtMod;
      if (typeof resolvedCtor !== 'function') {
        throw new Error('Failed to load WebTorrent ESM constructor');
      }
      WebTorrentCtor = resolvedCtor;
      client = new WebTorrentCtor({
        maxConns: 100,
        dht: true,
        tracker: true,
        utp: true,
      });
      return client;
    })().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
};

const app = express();
app.disable('x-powered-by');

const ALLOW_LAN = process.env.ADM_GATEWAY_ALLOW_LAN === '1';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const hostnameOf = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end > 0 ? raw.slice(0, end + 1) : raw;
  }
  return raw.split(':')[0];
};

const isLoopbackOrigin = (origin) => {
  if (!origin || origin === 'null') return false;
  try {
    const parsed = new URL(origin);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
};

// Block DNS-rebinding (non-loopback Host) and browser CSRF (non-loopback Origin / cross-site Sec-Fetch-Site)
app.use((req, res, next) => {
  if (ALLOW_LAN) {
    next();
    return;
  }
  const headers = req.headers || {};
  const host = hostnameOf(headers.host);
  if (host && !LOOPBACK_HOSTS.has(host)) {
    res.status(403).send('Forbidden Host');
    return;
  }
  const origin = headers.origin;
  if (origin && !isLoopbackOrigin(origin)) {
    res.status(403).send('Forbidden Origin');
    return;
  }
  const fetchSite = String(headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site' && !isLoopbackOrigin(origin)) {
    res.status(403).send('Forbidden Cross-Site Request');
    return;
  }
  if (isLoopbackOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  next();
});

const activeTorrents = new Map();
const inflightCreates = new Map();
const pendingDeletionTimers = new Map();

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
  if (!torrent || !Array.isArray(torrent.files) || torrent.files.length === 0) return null;
  const hasExplicitIdx = fileIdx !== undefined && fileIdx !== null && String(fileIdx).trim() !== '';
  if (hasExplicitIdx && Number.isInteger(Number(fileIdx))) {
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

const evictIdleTorrents = (exceptInfoHash = '') => {
  for (const [key, entry] of activeTorrents.entries()) {
    if (exceptInfoHash && key === exceptInfoHash) continue;
    if ((entry?.activeStreams || 0) > 0 || (entry?.pendingPrepares || 0) > 0) continue;
    destroyManagedTorrent(key);
  }
};

const computeSeekPieceWindow = ({ fileOffset, fileLength, pieceLength, rangeStart = 0, rangeEnd = null }) => {
  if (!pieceLength || pieceLength <= 0 || !fileLength || fileLength <= 0) return null;
  const startPiece = Math.floor(fileOffset / pieceLength);
  const endPiece = Math.max(startPiece, Math.ceil((fileOffset + fileLength) / pieceLength) - 1);
  const safeRangeStart = Math.max(0, Math.min(fileLength - 1, Number(rangeStart) || 0));
  const safeRangeEnd = rangeEnd === null || rangeEnd === undefined
    ? fileLength - 1
    : Math.max(safeRangeStart, Math.min(fileLength - 1, Number(rangeEnd) || safeRangeStart));

  const reqStartPiece = Math.max(startPiece, Math.floor((fileOffset + safeRangeStart) / pieceLength));
  const reqEndPiece = Math.min(endPiece, Math.floor((fileOffset + safeRangeEnd) / pieceLength));

  const targetCriticalPieces = pieceLength >= 2 * 1024 * 1024
    ? Math.min(12, Math.max(4, Math.ceil(SEEK_CRITICAL_BYTES / pieceLength)))
    : Math.max(8, Math.min(12, Math.ceil(SEEK_CRITICAL_BYTES / pieceLength)));
  const criticalEndPiece = Math.min(endPiece, reqStartPiece + targetCriticalPieces - 1);

  const lookaheadPieces = Math.max(targetCriticalPieces, Math.ceil(SEEK_LOOKAHEAD_BYTES / pieceLength));
  const lookaheadEndPiece = Math.min(endPiece, reqStartPiece + lookaheadPieces - 1);

  return {
    startPiece,
    endPiece,
    reqStartPiece,
    reqEndPiece,
    criticalStartPiece: reqStartPiece,
    criticalEndPiece,
    lookaheadStartPiece: reqStartPiece,
    lookaheadEndPiece,
  };
};

const prioritizeInitialFileWindows = (managed, file) => {
  const torrent = managed?.torrent;
  if (!torrent || !file || managed._headTailFile === file) return;
  if (Array.isArray(managed._headTailRanges) && typeof torrent.deselect === 'function') {
    managed._headTailRanges.forEach(([s, e]) => {
      try { torrent.deselect(s, e, true); } catch (_) { }
    });
  }
  managed._headTailRanges = [];
  managed._headTailFile = file;
  const pieceLength = torrent.pieceLength;
  if (!pieceLength || file.length <= 0) return;

  const startPiece = Math.floor(file.offset / pieceLength);
  const endPiece = Math.ceil((file.offset + file.length) / pieceLength) - 1;
  const initialPieces = Math.min(
    Math.ceil(INITIAL_WINDOW_BYTES / pieceLength),
    Math.max(1, endPiece - startPiece + 1)
  );
  try {
    if (startPiece <= endPiece) {
      const headEnd = Math.min(endPiece, startPiece + initialPieces - 1);
      torrent.select(startPiece, headEnd, true);
      managed._headTailRanges.push([startPiece, headEnd]);
      if (typeof torrent.critical === 'function') {
        torrent.critical(startPiece, Math.min(endPiece, startPiece + Math.min(11, initialPieces - 1)));
      }
    }
    if (endPiece >= startPiece + initialPieces) {
      const tailStart = Math.max(startPiece, endPiece - initialPieces + 1);
      torrent.select(tailStart, endPiece, true);
      managed._headTailRanges.push([tailStart, endPiece]);
    }
  } catch (_) { }
};

const prioritizeStreamRange = (managed, file, rangeStart, rangeEnd) => {
  const torrent = managed?.torrent;
  if (!torrent || !file) return null;
  const win = computeSeekPieceWindow({
    fileOffset: file.offset || 0,
    fileLength: file.length || 0,
    pieceLength: torrent.pieceLength,
    rangeStart,
    rangeEnd,
  });
  if (!win) return null;

  if (!managed.seekSelections) {
    managed.seekSelections = new Map();
  }
  const fileKey = file.path || file.name || String(file.offset || 0);
  const prev = managed.seekSelections.get(fileKey);

  try {
    if (
      prev &&
      (prev.startPiece !== win.lookaheadStartPiece || prev.endPiece !== win.lookaheadEndPiece) &&
      typeof torrent.deselect === 'function'
    ) {
      torrent.deselect(prev.startPiece, prev.endPiece, true);
    }
    if (typeof torrent.critical === 'function') {
      torrent.critical(win.criticalStartPiece, win.criticalEndPiece);
    }
    if (typeof torrent.select === 'function') {
      torrent.select(win.lookaheadStartPiece, win.lookaheadEndPiece, true);
    }
    managed.seekSelections.set(fileKey, {
      startPiece: win.lookaheadStartPiece,
      endPiece: win.lookaheadEndPiece,
    });
  } catch (_) { }

  return win;
};

const cancelPendingDeletions = (infoHash) => {
  if (!infoHash) return;
  const timers = pendingDeletionTimers.get(infoHash);
  if (!timers) return;
  timers.forEach((t) => clearTimeout(t));
  pendingDeletionTimers.delete(infoHash);
};

const deleteTorrentFiles = (torrent, infoHash = '') => {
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
    if (infoHash && (activeTorrents.has(infoHash) || inflightCreates.has(infoHash))) {
      return;
    }
    filesToDelete.forEach((filePath) => {
      fs.unlink(filePath, (err) => {
        if (!err) console.log(`[Streamer] manually deleted file: ${filePath}`);
      });
    });

    const sortedDirs = [...dirsToDelete].sort((a, b) => b.length - a.length);
    sortedDirs.forEach((dirPath) => {
      fs.rmdir(dirPath, (err) => {
        if (!err) console.log(`[Streamer] manually deleted empty directory: ${dirPath}`);
      });
    });
  };

  attemptDeletion();
  // Retries to ensure locks are released; cancelled if session is reopened
  cancelPendingDeletions(infoHash);
  const t1 = setTimeout(attemptDeletion, 1000);
  const t2 = setTimeout(() => {
    if (infoHash) pendingDeletionTimers.delete(infoHash);
    attemptDeletion();
  }, 4000);
  if (typeof t1.unref === 'function') t1.unref();
  if (typeof t2.unref === 'function') t2.unref();
  if (infoHash) {
    pendingDeletionTimers.set(infoHash, [t1, t2]);
  }
};

const destroyManagedTorrent = (key) => {
  const managed = activeTorrents.get(key);
  if (!managed) return;

  const torrentBackup = {
    path: managed.torrent.path,
    files: (managed.torrent.files || []).map((f) => ({ path: f.path })),
  };

  try {
    if (client && typeof client.remove === 'function') {
      client.remove(managed.torrent, { destroyStore: true });
    } else if (typeof managed.torrent?.destroy === 'function') {
      managed.torrent.destroy();
    }
  } catch (_) {
    try {
      managed.torrent.destroy();
    } catch (_) { }
  }
  activeTorrents.delete(key);

  deleteTorrentFiles(torrentBackup, key);
};

const getOrCreateManaged = async (infoHash, trackers = []) => {
  cancelPendingDeletions(infoHash);
  const existing = activeTorrents.get(infoHash);
  if (existing) {
    existing.lastAccess = Date.now();
    return existing;
  }

  if (inflightCreates.has(infoHash)) {
    return inflightCreates.get(infoHash);
  }

  const createPromise = (async () => {
    const activeClient = await ensureClient();
    evictIdleTorrents(infoHash);

    let torrent = activeClient.get(infoHash);
    if (!torrent) {
      const magnet = buildMagnet(infoHash, trackers);
      torrent = activeClient.add(magnet, {
        path: DOWNLOAD_PATH,
        announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
        strategy: 'sequential',
        storeCacheSlots: STORE_CACHE_SLOTS,
      });
    }

    const managed = {
      torrent,
      lastAccess: Date.now(),
      activeStreams: 0,
      pendingPrepares: 0,
      readyPromise: waitForReady(torrent),
      lastError: '',
      seekSelections: new Map(),
      _selectedFile: null,
      _headTailFile: null,
    };
    managed.readyPromise.catch(() => {});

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
  let countedPrepare = false;
  try {
    await ensureMime().catch(() => null);
    managed = await getOrCreateManaged(infoHash, trackers);
    managed.lastAccess = Date.now();
    managed.pendingPrepares = (managed.pendingPrepares || 0) + 1;
    countedPrepare = true;
    await Promise.race([
      managed.readyPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('TORRENT_READY_TIMEOUT')), READY_TIMEOUT_MS)),
    ]);
  } catch (error) {
    if (managed && countedPrepare) {
      managed.pendingPrepares = Math.max(0, (managed.pendingPrepares || 1) - 1);
      countedPrepare = false;
    }
    if (String(error?.message || '').includes('TORRENT_READY_TIMEOUT')) {
      destroyManagedTorrent(infoHash);
      res.status(504).send('Torrent metadata timed out');
      return;
    }
    console.error('Torrent preparation failed:', error?.message || error);
    res.status(500).send('Failed to prepare torrent');
    return;
  }

  const releasePrepare = () => {
    if (managed && countedPrepare) {
      managed.pendingPrepares = Math.max(0, (managed.pendingPrepares || 1) - 1);
      countedPrepare = false;
    }
  };

  const torrent = managed.torrent;
  const file = chooseFile(torrent, fileIdx);
  if (!file) {
    releasePrepare();
    res.status(404).send('File not found in torrent');
    return;
  }

  // Deselect all OTHER files only when switching onto a new file so WebTorrent
  // focuses bandwidth on the active episode without wiping seek selections on replay.
  if (managed._selectedFile !== file) {
    managed._selectedFile = file;
    try {
      if (managed.seekSelections && managed.seekSelections.size > 0 && typeof torrent.deselect === 'function') {
        for (const prev of managed.seekSelections.values()) {
          torrent.deselect(prev.startPiece, prev.endPiece, true);
        }
        managed.seekSelections.clear();
      }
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
  }

  prioritizeInitialFileWindows(managed, file);

  managed.activeStreams += 1;
  managed.lastAccess = Date.now();
  releasePrepare();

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
    res.setHeader('Content-Type', getMimeType(file.name));
    Object.entries(extra).forEach(([key, value]) => {
      res.setHeader(key, value);
    });
  };

  const pipeStream = (readStream) => {
    const abortRead = () => {
      try {
        if (readStream && typeof readStream.destroy === 'function' && !readStream.destroyed) {
          readStream.destroy();
        }
      } catch (_) { }
      finishStream();
    };
    const cleanupListeners = () => {
      req.removeListener('aborted', abortRead);
      req.removeListener('close', abortRead);
      res.removeListener('close', abortRead);
      res.removeListener('error', onResError);
    };
    const onResError = (error) => {
      const code = error?.code || '';
      if (code !== 'ECONNRESET' && code !== 'ERR_STREAM_PREMATURE_CLOSE' && !streamClosed) {
        console.warn('Torrent response stream error:', error?.message || error);
      }
      abortRead();
      cleanupListeners();
    };

    req.once('aborted', abortRead);
    req.once('close', abortRead);
    res.once('close', () => {
      abortRead();
      cleanupListeners();
    });
    res.once('error', onResError);
    readStream.once('end', () => {
      finishStream();
      cleanupListeners();
    });
    readStream.once('close', () => {
      finishStream();
      cleanupListeners();
    });
    readStream.once('error', (error) => {
      const code = error?.code || '';
      if (code !== 'ERR_STREAM_PREMATURE_CLOSE' && code !== 'ECONNRESET') {
        console.warn('Torrent read stream error:', error?.message || error);
      }
      if (!res.headersSent) {
        try { res.status(500).send('Failed to read torrent stream'); } catch (_) { }
      } else {
        try { if (!res.destroyed) res.destroy(); } catch (_) { }
      }
      finishStream();
      cleanupListeners();
    });
    readStream.pipe(res);
  };

  if (!range) {
    prioritizeStreamRange(managed, file, 0, Math.min(total - 1, SEEK_LOOKAHEAD_BYTES - 1));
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

  prioritizeStreamRange(managed, file, start, end);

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

const startServer = async () => {
  await ensureClient();

  const idleTimer = setInterval(() => {
    const current = Date.now();
    for (const [key, managed] of activeTorrents.entries()) {
      if (managed.activeStreams > 0) continue;
      if (current - managed.lastAccess <= IDLE_TIMEOUT_MS) continue;
      console.log(`Destroying idle torrent ${key}`);
      destroyManagedTorrent(key);
    }
  }, 1000 * 60);
  if (typeof idleTimer.unref === 'function') idleTimer.unref();

  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, ALLOW_LAN ? '0.0.0.0' : '127.0.0.1', () => {
      console.log(`Torrent streamer listening on http://${ALLOW_LAN ? '0.0.0.0' : '127.0.0.1'}:${PORT}`);
      console.log('Stream endpoint: /api/stream?infoHash=<infoHash>&fileIdx=0&tr=tracker1&tr=tracker2');
      resolve(server);
    });
    server.on('error', (error) => {
      clearInterval(idleTimer);
      reject(error);
    });
  });
};

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start torrent streamer:', err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  app,
  get client() {
    return client;
  },
  activeTorrents,
  STORE_CACHE_SLOTS,
  normalizeInfoHash,
  chooseFile,
  evictIdleTorrents,
  computeSeekPieceWindow,
  prioritizeStreamRange,
  getOrCreateManaged,
  destroyManagedTorrent,
  ensureClient,
  ensureMime,
  getMimeType,
  startServer,
};
