const http = require('http');
const WebTorrent = require('webtorrent');
const fs = require('fs');
const path = require('path');
const pump = require('pump');
const os = require('os');

const DEFAULT_TRACKERS = [
  'http://tracker.opentrackr.org:1337/announce',
  'http://tracker.openbittorrent.com:80/announce',
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.moeking.me:6969/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.fastcast.nz',
];

const READY_TIMEOUT_MS = Number(process.env.TORRENT_READY_TIMEOUT_MS || 180000);
// Keep sessions alive at most 20 minutes after last access so torrent pieces
// in the cache directory stay preserved during user pauses instead of wiping out.
const IDLE_TTL_MS = Number(process.env.INACTIVE_TORRENT_TTL_MS || 20 * 60 * 1000);
const REAPER_INTERVAL_MS = Number(process.env.REAPER_INTERVAL_MS || 60 * 1000);
// When ALL streams for a session end or pause, allow 15 minutes of grace period
// before eviction so resuming after 5-10 minutes is completely smooth.
const STREAM_IDLE_EVICT_MS = Number(process.env.STREAM_IDLE_EVICT_MS || 15 * 60 * 1000);

let client = null;
let server = null;
let serverHost = '127.0.0.1';
let serverPort = 3045;
let reaper = null;
let onLog = null;
let processHandlersRegistered = false;

const sessions = new Map();
const inflightCreates = new Map();

// Fix [TV-7]: IS_TV_DEVICE is set via process.env.IS_TV_DEVICE (sent from the
// React Native side through the nodejs-mobile channel on startup, or from a test
// environment variable). When true, connection and caching limits are reduced to
// prevent OOM and ANR on lower-memory Android TV SoCs.
let IS_TV_DEVICE = process.env.IS_TV_DEVICE === 'true' || process.env.IS_TV_DEVICE === '1';

// Upload (seeding) cap in KB/s. Without a cap WebTorrent seeds at full speed,
// which burns mobile data and competes with the download on weak uplinks.
// -1 = unlimited, 0 = no upload. Overridable at runtime via setDeviceConfig.
const DEFAULT_UPLOAD_LIMIT_KBPS = { mobile: 768, tv: 512 };
const parseUploadLimitKBps = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n < 0 ? -1 : Math.floor(n);
};
let uploadLimitOverrideKBps = parseUploadLimitKBps(process.env.TORRENT_UPLOAD_LIMIT_KBPS);
const getUploadLimitBytes = () => {
  const kbps = uploadLimitOverrideKBps !== null
    ? uploadLimitOverrideKBps
    : (IS_TV_DEVICE ? DEFAULT_UPLOAD_LIMIT_KBPS.tv : DEFAULT_UPLOAD_LIMIT_KBPS.mobile);
  return kbps < 0 ? -1 : kbps * 1024;
};
const applyUploadLimit = () => {
  if (client && typeof client.throttleUpload === 'function') {
    try { client.throttleUpload(getUploadLimitBytes()); } catch (_) { }
  }
};

// Clean up legacy downloads directory in App Data to free up space
try {
  const legacyDir = path.join(__dirname, 'downloads');
  if (fs.existsSync(legacyDir)) {
    fs.rmSync(legacyDir, { recursive: true, force: true });
  }
} catch (_) { }

// Use OS tmpdir (Android Cache) for torrent pieces so the OS and our Clear Cache button can wipe it
const DOWNLOADS_DIR = process.env.TORRENT_DOWNLOADS_DIR || path.join(os.tmpdir(), 'adm_torrent_cache');
try { fs.mkdirSync(DOWNLOADS_DIR, { recursive: true }); } catch (_) { }

const now = () => Date.now();

const log = (line) => {
  if (typeof onLog === 'function') {
    onLog(line);
  }
};

// ─── Security: loopback-only access ──────────────────────────────────────────
// The gateway used to bind 0.0.0.0 with `Access-Control-Allow-Origin: *`, which
// let any device on the same Wi-Fi (and any web page via the browser) drive the
// torrent engine, list the cache and wipe it. It now binds loopback only and
// rejects browser-originated cross-site requests. LAN exposure can be re-enabled
// explicitly for debugging with ADM_GATEWAY_ALLOW_LAN=1.
const ALLOW_LAN = process.env.ADM_GATEWAY_ALLOW_LAN === '1';
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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
    return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
};

const withCors = (headers = {}, reqOrigin = '') => {
  const cors = {
    'Access-Control-Allow-Headers': 'Range,Content-Type',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Content-Length,Content-Type',
    Vary: 'Origin',
  };
  // Only reflect loopback origins; never a wildcard.
  if (isLoopbackOrigin(reqOrigin)) {
    cors['Access-Control-Allow-Origin'] = reqOrigin;
  }
  return { ...cors, ...headers };
};

/**
 * Returns a rejection reason when a request must not be served, else null.
 * - Host header must be loopback (blocks DNS-rebinding attacks).
 * - Browser requests carrying a non-loopback Origin, or marked cross-site via
 *   Sec-Fetch-Site, are refused (blocks CSRF from web pages / WebViews).
 * Native clients (RN fetch/OkHttp, ExoPlayer, VLC) send neither header.
 */
const getRequestRejection = (req) => {
  if (ALLOW_LAN) return null;
  const headers = req.headers || {};
  const host = hostnameOf(headers.host);
  if (host && !LOOPBACK_HOSTNAMES.has(host)) return 'FORBIDDEN_HOST';
  const origin = headers.origin;
  if (origin && !isLoopbackOrigin(origin)) return 'FORBIDDEN_ORIGIN';
  const fetchSite = String(headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site' && !isLoopbackOrigin(origin)) return 'FORBIDDEN_CROSS_SITE';
  return null;
};

// Torrent payloads may only be written inside the gateway cache directory.
const resolveSafeDownloadDir = (requested) => {
  if (!requested) return DOWNLOADS_DIR;
  const base = path.resolve(DOWNLOADS_DIR);
  const candidate = path.resolve(base, String(requested));
  if (candidate === base || candidate.startsWith(base + path.sep)) return candidate;
  return null;
};

const sendJson = (res, status, payload, reqOrigin = '') => {
  if (!res || res.writableEnded || res.destroyed) return;
  if (res.headersSent) {
    try { res.destroy(); } catch (_) {}
    return;
  }
  const body = JSON.stringify(payload);
  res.writeHead(
    status,
    withCors({
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    }, reqOrigin)
  );
  res.end(body);
};

const parseTrackers = (urlObj) => {
  const direct = urlObj.searchParams.getAll('tr');
  const split = [];
  direct.forEach((item) => {
    String(item || '')
      .split(',')
      .forEach((part) => {
        const trimmed = part.trim();
        if (trimmed) split.push(trimmed);
      });
  });
  return [...new Set(split)];
};

const buildMagnet = (infoHash, trackers = []) => {
  const trackerPool = [...DEFAULT_TRACKERS, ...trackers];
  const unique = [...new Set(trackerPool)];
  const trQuery = unique.map((tracker) => `tr=${encodeURIComponent(tracker)}`).join('&');
  return `magnet:?xt=urn:btih:${infoHash}${trQuery ? `&${trQuery}` : ''}`;
};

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

const guessContentType = (name = '') => {
  const lower = name.toLowerCase();
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
};

// `Number(null)` and `Number('')` both equal 0, so an absent fileIdx used to be
// treated as "file 0" — which served a torrent's readme .txt instead of the
// movie (e.g. a YIFY release whose first file is "AhaShare.com.txt"). Return
// NaN for an absent value so the caller falls back to picking a real video.
const parseFileIndex = (raw) => {
  if (raw === null || raw === undefined || String(raw).trim() === '') return NaN;
  return Number(raw);
};

const chooseStreamFile = (torrent, fileIdx) => {
  if (!torrent || !Array.isArray(torrent.files) || torrent.files.length === 0) return null;
  const index = parseFileIndex(fileIdx);
  if (Number.isInteger(index) && index >= 0 && index < torrent.files.length) {
    return torrent.files[index];
  }

  const exts = ['.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v'];
  const sorted = torrent.files.slice().sort((a, b) => b.length - a.length);
  for (const ext of exts) {
    const found = sorted.find((entry) => String((entry && entry.name) || '').toLowerCase().endsWith(ext));
    if (found) return found;
  }
  return sorted[0] || null;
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

const getFolderSize = async (dirPath) => {
  let size = 0;
  try {
    const stats = await fs.promises.stat(dirPath);
    if (stats.isFile()) {
      return stats.size || 0;
    }
    const files = await fs.promises.readdir(dirPath);
    for (const file of files) {
      size += await getFolderSize(path.join(dirPath, file));
    }
  } catch (_) {}
  return size;
};

const touchSession = (session) => {
  session.lastAccessAt = now();
};

const pendingDeleteTimers = new Map();

const cancelPendingDeleteTimers = (infoHash) => {
  if (!infoHash) return;
  const timers = pendingDeleteTimers.get(infoHash);
  if (!timers) return;
  timers.forEach((t) => clearTimeout(t));
  pendingDeleteTimers.delete(infoHash);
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

  const attemptDeletion = async () => {
    if (infoHash && (sessions.has(infoHash) || inflightCreates.has(infoHash))) {
      return;
    }
    for (const filePath of filesToDelete) {
      try {
        await fs.promises.unlink(filePath);
        log(`[Gateway] manually deleted file: ${filePath}`);
      } catch (_) {}
    }

    const sortedDirs = [...dirsToDelete].sort((a, b) => b.length - a.length);
    for (const dirPath of sortedDirs) {
      try {
        const files = await fs.promises.readdir(dirPath);
        if (files.length === 0) {
          await fs.promises.rmdir(dirPath);
          log(`[Gateway] manually deleted empty directory: ${dirPath}`);
        }
      } catch (_) {}
    }
  };

  void attemptDeletion();
  // Retries to ensure locks are released; cancelled if session is reopened
  cancelPendingDeleteTimers(infoHash);
  const t1 = setTimeout(() => { void attemptDeletion(); }, 1000);
  const t2 = setTimeout(() => {
    if (infoHash) pendingDeleteTimers.delete(infoHash);
    void attemptDeletion();
  }, 4000);
  if (infoHash) {
    pendingDeleteTimers.set(infoHash, [t1, t2]);
  }
};

const removeSession = async (infoHash, reason = 'evict', force = false) => {
  const session = sessions.get(infoHash);

  if (!session) {
    // Background downloads skip `sessions` to avoid 10m stream timeouts.
    // Ensure we still aggressively rip them out of the raw WebTorrent client!
    if (client) {
      const zombie = client.get(infoHash);
      if (zombie) {
        log(`[Gateway] forcibly removed raw client torrent ${infoHash} (${reason})`);
        const torrentBackup = {
          path: zombie.path,
          files: (zombie.files || []).map((f) => ({ path: f.path })),
        };
        try { client.remove(zombie, { destroyStore: true }); } catch (_) { }
        deleteTorrentFiles(torrentBackup, infoHash);
        return true;
      }
    }
    return false;
  }

  if (!force && session.activeStreams > 0) return false;

  // Cancel any pending early-eviction timer before removing
  if (session._evictTimer) {
    clearTimeout(session._evictTimer);
    session._evictTimer = null;
  }

  sessions.delete(infoHash);

  const torrentBackup = {
    path: session.torrent.path,
    files: (session.torrent.files || []).map((f) => ({ path: f.path })),
  };

  try {
    client.remove(session.torrent, { destroyStore: true });
  } catch (_) { }

  deleteTorrentFiles(torrentBackup, infoHash);

  log(`[Gateway] removed mapped session ${infoHash} (${reason})`);
  return true;
};

const getOrCreateSession = async (infoHash, trackers) => {
  cancelPendingDeleteTimers(infoHash);
  const existing = sessions.get(infoHash);
  if (existing) {
    touchSession(existing);
    return existing;
  }

  if (inflightCreates.has(infoHash)) {
    const inflight = await inflightCreates.get(infoHash);
    touchSession(inflight);
    return inflight;
  }

  // Self-heal/reinitialize client if it got destroyed or nullified
  if (!client) {
    log('[Gateway] Client was null during session creation, re-initializing client');
    client = new WebTorrent({
      // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
      maxConns: IS_TV_DEVICE ? 45 : 72,
      dht: true,
      tracker: true,
      utp: true,
      lsd: false,
      uploadLimit: getUploadLimitBytes(),
    });
    client.on('error', (error) => {
      log(`[Gateway] client error: ${(error && error.message) || error}`);
    });
  }

  const createPromise = (async () => {
    let torrent = client.get(infoHash);
    if (!torrent) {
      const magnet = buildMagnet(infoHash, trackers);
      log(`[Gateway] adding torrent ${infoHash}`);
      torrent = client.add(magnet, {
        path: DOWNLOADS_DIR,
        announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
        strategy: 'sequential',
        maxConns: IS_TV_DEVICE ? 35 : 55,
        maxWebConns: IS_TV_DEVICE ? 4 : 10,
        destroyStoreOnDestroy: true,
        storeCacheSlots: IS_TV_DEVICE ? 24 : 96,
      });
      torrent.on('error', (err) => {
        log(`[Gateway] torrent ${infoHash} error: ${(err && err.message) || err}`);
      });
    } else {
      log(`[Gateway] existing client torrent found for ${infoHash}`);
    }

    const session = {
      infoHash,
      torrent,
      createdAt: now(),
      lastAccessAt: now(),
      activeStreams: 0,
      totalRequests: 0,
      readyPromise: waitForReady(torrent),
      lastError: '',
    };
    // Prevent UnhandledPromiseRejection if an abandoned /api/prewarm times out after 180s
    session.readyPromise.catch(() => {});

    sessions.set(infoHash, session);
    return session;
  })();

  inflightCreates.set(infoHash, createPromise);
  try {
    return await createPromise;
  } finally {
    inflightCreates.delete(infoHash);
  }
};

const cleanupStreamSession = (session) => {
  session.activeStreams = Math.max(0, session.activeStreams - 1);
  touchSession(session);

  // When the last active stream ends, schedule an early eviction to free
  // torrent pieces from the cache directory promptly.
  if (session.activeStreams === 0 && !session._evictTimer) {
    session._evictTimer = setTimeout(async () => {
      session._evictTimer = null;
      if (session.activeStreams === 0) {
        log(`[Gateway] early evict ${session.infoHash} (stream-idle)`);
        await removeSession(session.infoHash, 'stream-idle', true);
      }
    }, STREAM_IDLE_EVICT_MS);
  }
};

// --- Read-ahead selection bookkeeping ----------------------------------------
// WebTorrent's torrent.select() PUSHES a new selection on every call and serves
// same-priority selections round-robin (see shufflePriority in torrent.js). The
// gateway used to add a fresh priority window on EVERY Range request (= every
// VLC seek) and on EVERY /api/resume ping (fired by the player on each
// buffering toggle, anchored at the FILE START). Those stale windows were never
// removed, so after a +10s seek the real playhead only got a fraction of the
// peer bandwidth: VLC received the few critical MBs, played 2-3 s, starved,
// and the player's stall recovery re-seeked -> the "stuck / jumps back" loop.
// We now keep exactly ONE gateway-managed read-ahead window per session and
// MOVE it to the playhead instead of piling up new ones.
const setReadAheadWindow = (session, startPiece, forwardWindow, streamId = '__default__') => {
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !torrent.pieces || !torrent.pieces.length) return;
  const lastPiece = torrent.pieces.length - 1;
  startPiece = Math.max(0, Math.min(startPiece, lastPiece));
  forwardWindow = Math.max(startPiece, Math.min(forwardWindow, lastPiece));
  if (!session._streamWindows) {
    session._streamWindows = new Map();
  }
  const key = streamId || '__default__';
  const prev = session._streamWindows.get(key) || (key === '__default__' ? session._readAheadWindow : null);
  if (prev && prev.from === startPiece && prev.to === forwardWindow) return;
  if (prev) {
    try { torrent.deselect(prev.from, prev.to, true); } catch (_) { }
  }
  try {
    session.torrent.select(startPiece, forwardWindow, true);
    const nextWindow = { from: startPiece, to: forwardWindow };
    session._streamWindows.set(key, nextWindow);
    session._readAheadWindow = nextWindow;
  } catch (_) {
    session._streamWindows.delete(key);
  }
};

const releaseReadAheadWindow = (session, streamId) => {
  if (!session || !streamId || !session._streamWindows) return;
  const prev = session._streamWindows.get(streamId);
  if (!prev) return;
  session._streamWindows.delete(streamId);
  try {
    if (session.torrent && !session.torrent.destroyed) {
      session.torrent.deselect(prev.from, prev.to, true);
    }
  } catch (_) { }
  let latest = null;
  for (const w of session._streamWindows.values()) {
    latest = w;
  }
  session._readAheadWindow = latest;
};

const clearReadAheadWindow = (session) => {
  if (!session) return;
  const windows = [];
  if (session._streamWindows && session._streamWindows.size > 0) {
    for (const w of session._streamWindows.values()) {
      windows.push(w);
    }
    session._streamWindows.clear();
  } else if (session._readAheadWindow) {
    windows.push(session._readAheadWindow);
  }
  session._readAheadWindow = null;
  try {
    if (session.torrent && !session.torrent.destroyed) {
      for (const w of windows) {
        try { session.torrent.deselect(w.from, w.to, true); } catch (_) { }
      }
    }
  } catch (_) { }
};

const clearHeadTailRanges = (session) => {
  const ranges = session && session._headTailRanges;
  if (!Array.isArray(ranges) || ranges.length === 0) return;
  session._headTailRanges = [];
  if (!session.torrent || session.torrent.destroyed) return;
  for (const r of ranges) {
    try { session.torrent.deselect(r.from, r.to, true); } catch (_) { }
  }
};

const clearCriticalRange = (session) => {
  const prev = session && session._criticalRange;
  if (session) {
    session._criticalRange = null;
  }
  const torrent = session && session.torrent;
  if (!torrent || torrent.destroyed || !Array.isArray(torrent._critical)) return;
  if (torrent._critical.length > 0) {
    torrent._critical.fill(false);
  } else if (prev) {
    for (let i = prev.from; i <= prev.to; i += 1) {
      torrent._critical[i] = false;
    }
  }
};

// Select the stream file (whole file, background priority) plus its head/tail
// pieces (MP4 moov / MKV cues) ONCE per file instead of on every Range request.
// Re-running this per request pushed duplicate selections every seek.
const ensureStreamFileSelected = (session, file) => {
  if (!session || !file || session._selectedFile === file) return;
  if (session._selectedFile && session._selectedFile !== file) {
    clearReadAheadWindow(session);
    clearHeadTailRanges(session);
    clearCriticalRange(session);
  }
  // Deselect all OTHER files so WebTorrent focuses bandwidth on the target file only.
  // Then explicitly select the chosen file so its pieces are actively downloaded.
  try {
    if (Array.isArray(session.torrent.files)) {
      session.torrent.files.forEach((f) => {
        if (f && f !== file && typeof f.deselect === 'function') {
          f.deselect();
        }
      });
    }
    if (typeof file.select === 'function') {
      file.select();
    }
  } catch (_) { }

  // Prioritize first and last pieces for fast MOOV atom access
  const pieceLength = session.torrent.pieceLength;
  const headTailRanges = [];
  if (pieceLength && file.length > 0) {
    const startPiece = Math.floor(file.offset / pieceLength);
    const endPiece = Math.ceil((file.offset + file.length) / pieceLength) - 1;
    // Fix [TV-6]: Cap critical pieces at 6 and 8 MB max.
    const MAX_CRITICAL_BYTES = 8 * 1024 * 1024; // 8 MB
    const MAX_CRITICAL_PIECES = 6;
    const twentyMBPieces = Math.min(MAX_CRITICAL_PIECES, Math.ceil(MAX_CRITICAL_BYTES / pieceLength));
    const piecesToSelect = Math.min(twentyMBPieces, endPiece - startPiece + 1);
    try {
      if (startPiece <= endPiece) {
        const headEnd = Math.min(endPiece, startPiece + piecesToSelect - 1);
        session.torrent.select(startPiece, headEnd, true);
        headTailRanges.push({ from: startPiece, to: headEnd });
      }
      if (endPiece >= startPiece + piecesToSelect) {
        const tailStart = Math.max(startPiece, endPiece - piecesToSelect + 1);
        session.torrent.select(tailStart, endPiece, true);
        headTailRanges.push({ from: tailStart, to: endPiece });
      }
    } catch (_) { }
  }
  session._headTailRanges = headTailRanges;
  session._selectedFile = file;
};

// First piece at/after `fromPiece` that is not verified yet (the download
// frontier), so a re-armed window never wastes itself on finished pieces.
const firstMissingPiece = (torrent, fromPiece, toPiece) => {
  const bf = torrent && torrent.bitfield;
  if (!bf || typeof bf.get !== 'function') return fromPiece;
  let p = fromPiece;
  while (p < toPiece && bf.get(p)) p += 1;
  return p;
};

const streamFile = async (req, res, session, fileIdx, reqOrigin = '') => {
  log(`[Gateway] streamFile requested for ${session.infoHash} fileIdx=${fileIdx}`);
  const file = chooseStreamFile(session.torrent, fileIdx);
  if (!file) {
    sendJson(res, 404, { error: 'NO_VIDEO_FILE' }, reqOrigin);
    return;
  }

  // File + head/tail selection happens once per file (see ensureStreamFileSelected).
  ensureStreamFileSelected(session, file);
  const pieceLength = session.torrent.pieceLength;

  touchSession(session);
  session.totalRequests += 1;
  const streamId = `stream_${session.totalRequests}`;
  session.activeStreams += 1;
  let streamFinished = false;
  let isConcurrentProbe = false;
  const finishStream = () => {
    if (streamFinished) return;
    streamFinished = true;
    if (!isConcurrentProbe) {
      releaseReadAheadWindow(session, streamId);
    }
    cleanupStreamSession(session);
  };
  session.lastFile = file;
  session.lastFileIdx = fileIdx;
  session.isPaused = false;

  // Cancel any pending eviction timer: a new stream has started for this session
  if (session._evictTimer) {
    clearTimeout(session._evictTimer);
    session._evictTimer = null;
  }

  try {
    const commonHeaders = withCors({
      'Accept-Ranges': 'bytes',
      'Content-Type': guessContentType(file.name),
      'Cache-Control': 'no-cache, no-store, must-revalidate, no-transform',
      'X-Accel-Buffering': 'no',
      'Connection': 'keep-alive',
      'Keep-Alive': 'timeout=600',
    }, reqOrigin);

    const total = Number(file.length || 0);
    const range = req.headers.range;

    let start = 0;
    let end = total - 1;

    if (range) {
      const clean = String(range).replace(/bytes=/i, '').split(',')[0].trim();
      const dashIdx = clean.indexOf('-');
      const rawStart = dashIdx >= 0 ? clean.slice(0, dashIdx).trim() : clean;
      const rawEnd = dashIdx >= 0 ? clean.slice(dashIdx + 1).trim() : '';

      if (dashIdx < 0 || (rawStart === '' && rawEnd === '')) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }

      if (rawStart === '' && rawEnd !== '') {
        // Suffix byte range: bytes=-N requests the last N bytes
        const suffix = parseInt(rawEnd, 10);
        if (isNaN(suffix) || suffix <= 0 || total <= 0) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        start = Math.max(0, total - suffix);
        end = total - 1;
      } else {
        start = parseInt(rawStart, 10);
        end = rawEnd ? parseInt(rawEnd, 10) : total - 1;
        if (isNaN(start) || start < 0 || (rawEnd && (isNaN(end) || end < 0))) {
          res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
          res.end();
          finishStream();
          return;
        }
        if (end >= total) end = total - 1;
      }

      if (start > end || start >= total) {
        res.writeHead(416, withCors({ 'Content-Range': `bytes */${total}` }, reqOrigin));
        res.end();
        finishStream();
        return;
      }
    }

    // Mark the first needed piece as critical so the engine fetches it ASAP.
    // Clear prior critical pieces first so rapid seeks don't accumulate stale blocks.
    const globalStart = file.offset + start;
    const firstPiece = pieceLength ? Math.floor(globalStart / pieceLength) : 0;
    const fileEndPiece = pieceLength && file.length > 0
      ? Math.max(firstPiece, Math.ceil((file.offset + file.length) / pieceLength) - 1)
      : firstPiece;
    const rangeLen = end - start + 1;
    const isSmallOrTailProbe = Boolean(range) && (
      rangeLen <= 4 * 1024 * 1024 ||
      (total > 16 * 1024 * 1024 && start >= total - 8 * 1024 * 1024 && session.activeStreams > 1)
    );
    const hasActivePrimaryWindow = Boolean(
      session._readAheadWindow ||
      (session._streamWindows && session._streamWindows.size > 0)
    );
    isConcurrentProbe = isSmallOrTailProbe && hasActivePrimaryWindow;

    if (isConcurrentProbe) {
      try {
        session.torrent.critical(firstPiece, Math.min(fileEndPiece, firstPiece + 2));
      } catch (_) { }
    } else {
      if (start > 0) {
        clearHeadTailRanges(session);
      }
      // Fix [TV-6]: cap critical pieces at 6 max. numCritical used to be 12 which
      // at 4 MB pieceLength = 48 MB burst priority, stalling large-file streams on TV.
      const numCritical = pieceLength ? Math.min(IS_TV_DEVICE ? 6 : 8, Math.ceil((8 * 1024 * 1024) / pieceLength)) : 4;
      const critEnd = Math.min(fileEndPiece, firstPiece + numCritical);
      clearCriticalRange(session);
      try {
        session.torrent.critical(firstPiece, critEnd);
        session._criticalRange = { from: firstPiece, to: critEnd };
      } catch (_) { }
      if (pieceLength) {
        const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
        // Prioritize a forward sliding window (up to 64 pieces on mobile / 25 on TV)
        // so consecutive playback buffer pieces arrive cleanly in sequence.
        const forwardWindow = Math.min(rangeEndPiece, firstPiece + (IS_TV_DEVICE ? 25 : 64));
        const prevAnchorPiece = session._lastRangeStartPiece;
        if (session._streamWindows && session._streamWindows.has('__default__')) {
          releaseReadAheadWindow(session, '__default__');
        }
        setReadAheadWindow(session, firstPiece, forwardWindow, streamId);
        if (Number.isInteger(prevAnchorPiece) && Math.abs(firstPiece - prevAnchorPiece) > 8 && Array.isArray(session.torrent.wires)) {
          for (const wire of session.torrent.wires) {
            if (!wire || !Array.isArray(wire.requests) || typeof wire.cancel !== 'function') continue;
            for (const reqItem of wire.requests.slice()) {
              if (reqItem && (reqItem.piece < firstPiece || reqItem.piece > forwardWindow)) {
                try {
                  wire.cancel(reqItem.piece, reqItem.offset, reqItem.length);
                } catch (_) { }
              }
            }
          }
        }
        session._lastRangeStartPiece = firstPiece;
      }
    }

    // Send HTTP response headers IMMEDIATELY so the media player (VLC, etc.) does
    // not timeout waiting for a response and trigger a playback error.  The socket
    // stays open while we wait for the first verified piece; the player will simply
    // buffer until data starts flowing.
    if (range) {
      const chunkSize = end - start + 1;
      log(`[Gateway] serving range start=${start} end=${end} chunk=${chunkSize}`);
      res.writeHead(206, withCors({
        ...commonHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': chunkSize,
      }, reqOrigin));
    } else {
      log('[Gateway] serving full file');
      res.writeHead(200, withCors({
        ...commonHeaders,
        'Content-Length': total,
      }, reqOrigin));
    }

    // Wait up to 12 s for the first piece to be verified AND present on disk.
    // Resolves immediately if the client aborts/closes the Range request.
    await new Promise((resolve) => {
      const WAIT_MS = 12000;
      const deadline = Date.now() + WAIT_MS;
      const isLargeFile = file.length > 2 * 1024 * 1024 * 1024;
      const POLL_INTERVAL = (IS_TV_DEVICE || isLargeFile) ? 300 : 120;
      let timer = null;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        req.removeListener('aborted', finish);
        req.removeListener('close', finish);
        res.removeListener('close', finish);
        resolve();
      };

      req.once('aborted', finish);
      req.once('close', finish);
      res.once('close', finish);

      const targetReadyPieces = (!isConcurrentProbe && start > 0 && pieceLength && firstPiece < fileEndPiece && pieceLength < 4 * 1024 * 1024) ? 2 : 1;
      let cushionDeadline = null;

      const check = () => {
        if (settled || req.destroyed || res.destroyed || req.aborted) { finish(); return; }
        try {
          const bf = session.torrent && session.torrent.bitfield;
          if (bf && typeof bf.get === 'function' && bf.get(firstPiece)) {
            if (targetReadyPieces < 2 || bf.get(firstPiece + 1)) {
              finish();
              return;
            }
            if (cushionDeadline === null) {
              cushionDeadline = Math.min(deadline, Date.now() + 2500);
            }
            if (Date.now() >= cushionDeadline) {
              finish();
              return;
            }
          }
        } catch (_) { /* bitfield not ready yet */ }
        if (Date.now() >= deadline) { finish(); return; }
        timer = setTimeout(check, POLL_INTERVAL);
      };
      check();
    });

    if (req.destroyed || res.destroyed || req.aborted) {
      finishStream();
      return;
    }

    const destroyReadStream = (stream) => {
      try {
        if (stream && typeof stream.destroy === 'function' && !stream.destroyed) {
          stream.destroy();
        }
      } catch (_) { }
    };

    const stream = range ? file.createReadStream({ start, end }) : file.createReadStream();
    if (pieceLength && !isConcurrentProbe) {
      let streamedBytes = 0;
      let currentWindowStartPiece = firstPiece;
      let lastTrackedPiece = firstPiece;
      const windowSize = IS_TV_DEVICE ? 25 : 64;
      const stepThreshold = Math.max(1, Math.floor(windowSize / 8));
      const rangeEndPiece = Math.ceil((file.offset + end + 1) / pieceLength) - 1;
      stream.on('data', (chunk) => {
        if (!chunk || !chunk.length) return;
        streamedBytes += chunk.length;
        const currentPiece = Math.floor((globalStart + streamedBytes) / pieceLength);
        if (currentPiece > lastTrackedPiece) {
          if (Array.isArray(session.torrent._critical)) {
            const clearFrom = Math.max(firstPiece, currentPiece - 4);
            for (let p = clearFrom; p < currentPiece; p += 1) {
              session.torrent._critical[p] = false;
            }
          }
          const bf = session.torrent && session.torrent.bitfield;
          const lookaheadEnd = Math.min(rangeEndPiece, currentPiece + 3);
          for (let p = currentPiece + 1; p <= lookaheadEnd; p += 1) {
            if (bf && typeof bf.get === 'function' && !bf.get(p)) {
              try { session.torrent.critical(p, p); } catch (_) { }
            }
          }
          lastTrackedPiece = currentPiece;
        }
        if (currentPiece >= currentWindowStartPiece + stepThreshold) {
          currentWindowStartPiece = currentPiece;
          session._lastRangeStartPiece = currentPiece;
          setReadAheadWindow(session, currentPiece, Math.min(rangeEndPiece, currentPiece + windowSize), streamId);
        }
      });
    }
    req.once('aborted', () => destroyReadStream(stream));
    req.once('close', () => destroyReadStream(stream));
    res.once('close', () => destroyReadStream(stream));
    pump(stream, res, (error) => {
      if (error && error.message !== 'premature close') {
        log(`[Gateway] stream pump error (${range ? 'range' : 'full'}): ${(error && error.message) || error}`);
      }
      finishStream();
    });
  } catch (streamErr) {
    finishStream();
    throw streamErr;
  }
};

const handleStreamRequest = async (req, res, urlObj, pathInfoHash = '', reqOrigin = '') => {
  const rawInfoHash = pathInfoHash || urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash');
  if (!rawInfoHash) {
    sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    return;
  }
  const infoHash = normalizeInfoHash(rawInfoHash);
  if (!infoHash) {
    sendJson(res, 400, { error: 'INVALID_INFO_HASH' }, reqOrigin);
    return;
  }

  const trackers = parseTrackers(urlObj);
  const fileIdx = urlObj.searchParams.get('fileIdx');

  let session = null;
  try {
    session = await getOrCreateSession(infoHash, trackers);

    // Block and wait for torrent metadata (up to 60s) instead of redirecting
    if (!session.torrent.ready) {
      log(`[Gateway] Waiting for metadata for ${infoHash}...`);
      try {
        await Promise.race([
          session.readyPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('TORRENT_READY_TIMEOUT')), 60000))
        ]);
      } catch (err) {
        if (err && err.message === 'TORRENT_READY_TIMEOUT') {
          log(`[Gateway] Metadata timeout for ${infoHash}`);
          await removeSession(infoHash, 'ready-timeout', true);
          sendJson(res, 504, { error: 'TORRENT_READY_TIMEOUT' }, reqOrigin);
          return;
        }
        throw err;
      }
    }

    await streamFile(req, res, session, fileIdx, reqOrigin);
  } catch (error) {
    const message = (error && error.message) || String(error);
    if (session) session.lastError = message;
    // Headers may have already been sent by streamFile() — if so, we cannot
    // call writeHead again; just destroy the socket silently.
    if (res.headersSent) {
      try { res.destroy(); } catch (_) { }
      return;
    }
    if (message === 'TORRENT_READY_TIMEOUT') {
      await removeSession(infoHash, 'ready-timeout', true);
      sendJson(res, 504, { error: 'TORRENT_READY_TIMEOUT' }, reqOrigin);
      return;
    }
    sendJson(res, 500, { error: message || 'STREAM_PREPARE_FAILED' }, reqOrigin);
  }
};

const handleDownloadRequest = async (req, res, urlObj, reqOrigin = '') => {
  const rawInfoHash = urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash');
  if (!rawInfoHash) {
    sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    return;
  }

  const infoHash = normalizeInfoHash(rawInfoHash);
  if (!infoHash) {
    sendJson(res, 400, { error: 'INVALID_INFO_HASH' }, reqOrigin);
    return;
  }

  if (!client) {
    sendJson(res, 503, { error: 'CLIENT_NOT_READY' }, reqOrigin);
    return;
  }

  const trackers = parseTrackers(urlObj);
  const downloadDir = resolveSafeDownloadDir(urlObj.searchParams.get('downloadDir'));
  if (!downloadDir) {
    sendJson(res, 400, { error: 'INVALID_DOWNLOAD_DIR' }, reqOrigin);
    return;
  }
  const fileIdx = urlObj.searchParams.get('fileIdx');

  try {
    let torrent = client.get(infoHash);
    if (!torrent) {
      const magnet = buildMagnet(infoHash, trackers);
      log(`[Gateway] adding download torrent ${infoHash} -> ${downloadDir}`);
      torrent = client.add(magnet, {
        path: downloadDir,
        announce: [...new Set([...DEFAULT_TRACKERS, ...trackers])],
        maxConns: IS_TV_DEVICE ? 25 : 55,
        maxWebConns: IS_TV_DEVICE ? 2 : 10,
        destroyStoreOnDestroy: true,
        storeCacheSlots: 20
      });
      torrent.on('error', (err) => {
        log(`[Gateway] download torrent ${infoHash} error: ${(err && err.message) || err}`);
      });
    } else {
      log(`[Gateway] reuse existing torrent for download ${infoHash}`);
    }
    const requestedFileIndex = parseFileIndex(fileIdx);
    if (Number.isInteger(requestedFileIndex) && requestedFileIndex >= 0) {
      const selectRequestedFile = () => {
        try {
          // Deselect all files first so WebTorrent doesn't waste swarm bandwidth 
          // downloading the entire massive season pack.
          if (Array.isArray(torrent.files)) {
            torrent.files.forEach((f) => {
              if (f && typeof f.deselect === 'function') {
                f.deselect();
              }
            });
          }

          const selected = chooseStreamFile(torrent, requestedFileIndex);
          if (selected && typeof selected.select === 'function') {
            selected.select();
          }
        } catch (_) { }
      };

      if (torrent.ready) {
        selectRequestedFile();
      } else {
        torrent.once('ready', selectRequestedFile);
      }
    }

    // respond with basic status
    sendJson(res, 202, {
      ok: true,
      infoHash: torrent.infoHash,
      name: torrent.name || '',
      downloadDir,
      ready: Boolean(torrent.ready),
    }, reqOrigin);
  } catch (error) {
    sendJson(res, 500, { error: (error && error.message) || 'DOWNLOAD_ADD_FAILED' }, reqOrigin);
  }
};

const handleDownloadStatus = async (req, res, urlObj, reqOrigin = '') => {
  const rawInfoHash = urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash');
  if (!rawInfoHash) {
    sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    return;
  }
  const infoHash = normalizeInfoHash(rawInfoHash);
  if (!infoHash) {
    sendJson(res, 400, { error: 'INVALID_INFO_HASH' }, reqOrigin);
    return;
  }
  const session = sessions.get(infoHash);
  const torrent = (session && session.torrent) || (client ? client.get(infoHash) : null);
  if (!torrent) {
    sendJson(res, 404, { error: 'NOT_FOUND' }, reqOrigin);
    return;
  }

  const fileIdxStr = urlObj.searchParams.get('fileIdx');
  const fileIdx = fileIdxStr ? parseInt(fileIdxStr, 10) : -1;

  let progress = typeof torrent.progress === 'number' ? Math.round(torrent.progress * 100) : 0;
  let downloaded = torrent.downloaded || 0;
  let length = torrent.length || 0;
  let done = Boolean(torrent.done) || (typeof torrent.progress === 'number' && torrent.progress >= 0.999);

  if (fileIdx >= 0 && torrent.files && torrent.files[fileIdx]) {
    const file = torrent.files[fileIdx];
    length = file.length || 0;
    downloaded = typeof file.downloaded === 'number' ? file.downloaded : 0;
    progress = length > 0 ? Math.round((downloaded / length) * 100) : 0;
    done = downloaded >= length;
  }

  sendJson(res, 200, {
    ok: true,
    infoHash: torrent.infoHash,
    name: torrent.name || '',
    progress,
    downloaded,
    length,
    done,
    downloadSpeed: typeof torrent.downloadSpeed === 'number' ? torrent.downloadSpeed : 0,
    uploaded: torrent.uploaded || 0,
    numPeers: typeof torrent.numPeers === 'number' ? torrent.numPeers : (torrent._numPeers || 0),
    ready: Boolean(torrent.ready),
    files: (torrent.files || []).map((f) => ({ name: f.name, length: f.length })),
  }, reqOrigin);
};

const handleDownloadsList = async (req, res, reqOrigin = '') => {
  // list folders under DOWNLOADS_DIR
  try {
    const entries = await fs.promises.readdir(DOWNLOADS_DIR, { withFileTypes: true });
    const items = entries.map((e) => ({ name: e.name, isDirectory: e.isDirectory() }));
    sendJson(res, 200, { ok: true, path: DOWNLOADS_DIR, items }, reqOrigin);
  } catch (error) {
    sendJson(res, 500, { error: (error && error.message) || 'LIST_FAILED' }, reqOrigin);
  }
};

const requestHandler = async (req, res) => {
  const rejection = getRequestRejection(req);
  if (rejection) {
    log(`[Gateway] rejected ${req.method} ${String(req.url || '').split('?')[0]} (${rejection})`);
    sendJson(res, 403, { error: rejection }, '');
    return;
  }
  const rawOrigin = req.headers && req.headers.origin;
  const reqOrigin = isLoopbackOrigin(rawOrigin) ? rawOrigin : '';

  // ExoPlayer sends HEAD /api/stream?infoHash=... to probe Accept-Ranges before
  // opening the actual stream. Return real metadata if the session is already
  // ready in memory; otherwise respond immediately with synthetic 200 headers.
  if (req.method === 'HEAD') {
    const urlObjH = new URL(req.url || '/', 'http://127.0.0.1');
    if (urlObjH.pathname === '/api/stream' || urlObjH.pathname.startsWith('/api/stream/')) {
      const rawIh = urlObjH.pathname.startsWith('/api/stream/')
        ? urlObjH.pathname.replace('/api/stream/', '').trim()
        : (urlObjH.searchParams.get('infoHash') || urlObjH.searchParams.get('hash'));
      const ih = normalizeInfoHash(rawIh);
      const readySession = ih ? sessions.get(ih) : null;
      if (readySession && readySession.torrent && readySession.torrent.ready) {
        const file = chooseStreamFile(readySession.torrent, urlObjH.searchParams.get('fileIdx'));
        if (file) {
          res.writeHead(200, withCors({
            'Accept-Ranges': 'bytes',
            'Content-Type': guessContentType(file.name),
            'Content-Length': Number(file.length || 0),
            'Cache-Control': 'no-cache, no-store',
          }, reqOrigin));
          res.end();
          return;
        }
      }
      res.writeHead(200, withCors({
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-cache, no-store',
      }, reqOrigin));
      res.end();
      return;
    }
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, withCors({}, reqOrigin));
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = urlObj.pathname || '/';

  if (pathname === '/healthz' || pathname === '/health' || pathname === '/api/health') {
    const activeStreams = [...sessions.values()].reduce((acc, entry) => acc + entry.activeStreams, 0);
    sendJson(res, 200, {
      ok: true,
      running: true,
      host: serverHost,
      port: serverPort,
      uptimeSec: Math.floor(process.uptime()),
      torrents: sessions.size,
      activeStreams,
    }, reqOrigin);
    return;
  }

  if (pathname === '/api') {
    sendJson(res, 200, {
      ok: true,
      streamBase: '/api/stream',
      docs: 'Use /api/stream?infoHash=<hash> or /api/stream/<hash>',
    }, reqOrigin);
    return;
  }

  // Pre-warm endpoint: creates the WebTorrent session immediately and returns
  // 202 without waiting for metadata or pieces to be ready.
  // Mirrors Stremio's stremio-server behaviour: the streaming server starts
  // loading the torrent as soon as the user sees the stream list, so by the
  // time the player calls /api/stream the DHT + peer connections are already
  // time the player calls /api/stream the DHT + peer connections are already
  // warm and the first piece often arrives within seconds instead of minutes.
  if (pathname === '/api/prewarm') {
    const rawInfoHash = urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash');
    if (!rawInfoHash) { sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin); return; }
    const infoHash = normalizeInfoHash(rawInfoHash);
    if (!infoHash) { sendJson(res, 400, { error: 'INVALID_INFO_HASH' }, reqOrigin); return; }
    const trackers = parseTrackers(urlObj);
    // Fire-and-forget — we don't await the promise; the session registers in
    // the `sessions` Map and WebTorrent starts DHT/tracker peer discovery.
    getOrCreateSession(infoHash, trackers).catch(() => { });
    sendJson(res, 202, { ok: true, infoHash, warming: true }, reqOrigin);
    return;
  }

  if (pathname === '/api/stream') {
    await handleStreamRequest(req, res, urlObj, '', reqOrigin);
    return;
  }

  if (pathname.startsWith('/api/stream/')) {
    const infoHash = pathname.replace('/api/stream/', '').trim();
    await handleStreamRequest(req, res, urlObj, infoHash, reqOrigin);
    return;
  }

  if (pathname === '/api/download') {
    await handleDownloadRequest(req, res, urlObj, reqOrigin);
    return;
  }

  if (pathname === '/api/download/status' || pathname === '/api/status' || pathname.startsWith('/api/status/')) {
    await handleDownloadStatus(req, res, urlObj, reqOrigin);
    return;
  }

  if (pathname === '/api/downloads') {
    await handleDownloadsList(req, res, reqOrigin);
    return;
  }

  if (pathname === '/api/cache-size') {
    try {
      const size = await getFolderSize(DOWNLOADS_DIR);
      sendJson(res, 200, { ok: true, size }, reqOrigin);
    } catch (e) {
      sendJson(res, 500, { error: e.message || 'SIZE_FAILED' }, reqOrigin);
    }
    return;
  }

  if (pathname === '/api/clear-cache') {
    try {
      // Forcefully wipe all active background torrent sessions so they release files
      for (const infoHash of [...sessions.keys()]) {
        await removeSession(infoHash, 'clear-cache', true);
      }
      if (client) {
        try {
          client.torrents.forEach(t => client.remove(t, { destroyStore: true }));
        } catch (_) { }
      }

      // Attempt to asynchronously delete Node.js cache directory contents without blocking the event loop
      const wipeDirectory = async (dir) => {
        try {
          const entries = await fs.promises.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              await wipeDirectory(fullPath);
              await fs.promises.rmdir(fullPath).catch(() => {});
            } else {
              await fs.promises.unlink(fullPath).catch(() => {});
            }
          }
        } catch (_) {}
      };
      await wipeDirectory(DOWNLOADS_DIR);

      sendJson(res, 200, { ok: true, cleared: true }, reqOrigin);
    } catch (e) {
      sendJson(res, 500, { error: e.message || 'CLEAR_FAILED' }, reqOrigin);
    }
    return;
  }

  if (pathname === '/api/pause') {
    const infoHash = normalizeInfoHash(urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash'));
    if (infoHash) {
      const session = sessions.get(infoHash);
      if (session && session.torrent) {
        session.isPaused = true;
        touchSession(session);
        try {
          if (session.torrent.files && Array.isArray(session.torrent.files)) {
            session.torrent.files.forEach((f) => {
              if (f && typeof f.deselect === 'function') f.deselect();
            });
          }
          if (typeof session.torrent.deselect === 'function' && session.torrent.pieces) {
            session.torrent.deselect(0, session.torrent.pieces.length - 1, false);
          }
          clearReadAheadWindow(session);
          clearHeadTailRanges(session);
          clearCriticalRange(session);
          // file.deselect() above removed the whole-file selection; re-arm on resume.
          session._selectedFile = null;
        } catch (_) {}
        log(`[Gateway] paused stream piece downloading for ${infoHash} (zero background data/storage usage)`);
      }
      sendJson(res, 200, { ok: true, paused: true }, reqOrigin);
    } else {
      sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    }
    return;
  }

  if (pathname === '/api/resume') {
    const infoHash = normalizeInfoHash(urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash'));
    if (infoHash) {
      const session = sessions.get(infoHash);
      if (session) {
        session.isPaused = false;
        touchSession(session);
        if (session._evictTimer) {
          clearTimeout(session._evictTimer);
          session._evictTimer = null;
        }

        // Re-select stream file and forward priority pieces so WebTorrent resumes pulling blocks from peers
        try {
          if (session.torrent && session.torrent.ready) {
            const reqFileIdx = urlObj.searchParams.get('fileIdx') || session.lastFileIdx;
            const file = chooseStreamFile(session.torrent, reqFileIdx) || session.lastFile;
            if (file) {
              ensureStreamFileSelected(session, file);
              const pieceLength = session.torrent.pieceLength;
              if (pieceLength && file.length > 0) {
                const fileStartPiece = Math.floor(file.offset / pieceLength);
                const endPiece = Math.ceil((file.offset + file.length) / pieceLength) - 1;
                // SEEK FIX: anchor the window at the PLAYHEAD (last served Range,
                // advanced to the download frontier), not the file start. A
                // file-start window used to steal bandwidth from mid-movie playback
                // on every resume ping.
                const lastServed = session._lastRangeStartPiece;
                const anchorPiece = Number.isInteger(lastServed) && lastServed >= fileStartPiece && lastServed <= endPiece
                  ? lastServed
                  : fileStartPiece;
                const startPiece = firstMissingPiece(session.torrent, anchorPiece, endPiece);
                // Forward buffer window (up to 50 pieces ~100MB on mobile, 25 pieces on TV)
                const forwardWindow = Math.min(endPiece, startPiece + (IS_TV_DEVICE ? 25 : 50));
                const hasActiveStreamWindow = session.activeStreams > 0 || (session._streamWindows && session._streamWindows.size > 0);
                if (startPiece <= forwardWindow && !hasActiveStreamWindow) {
                  setReadAheadWindow(session, startPiece, forwardWindow);
                }
              }
            }
          }
        } catch (_) {}
        log(`[Gateway] resumed session for ${infoHash} (pieces re-selected)`);
        sendJson(res, 200, { ok: true, resumed: true, sessionActive: true }, reqOrigin);
      } else {
        // Session was not in memory (e.g. past 20m inactivity). If trackers are provided, re-warm in background.
        const trackers = parseTrackers(urlObj);
        if (trackers && trackers.length > 0) {
          getOrCreateSession(infoHash, trackers).catch(() => {});
        }
        sendJson(res, 200, { ok: true, resumed: true, sessionActive: false }, reqOrigin);
      }
    } else {
      sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    }
    return;
  }

  if (pathname === '/api/destroy') {
    const infoHash = normalizeInfoHash(urlObj.searchParams.get('infoHash') || urlObj.searchParams.get('hash'));
    if (infoHash) {
      await removeSession(infoHash, 'client-request', true);
      sendJson(res, 200, { ok: true, destroyed: true }, reqOrigin);
    } else {
      sendJson(res, 400, { error: 'MISSING_INFO_HASH' }, reqOrigin);
    }
    return;
  }

  sendJson(res, 404, { error: 'NOT_FOUND' }, reqOrigin);
};

const startGateway = ({ port = 3045, host = '127.0.0.1', onLog: logger } = {}) =>
  new Promise((resolve, reject) => {
    onLog = logger;
    serverPort = Number(port) || 3045;
    serverHost = host || '127.0.0.1';

    if (server && server.listening) {
      resolve({ host: serverHost, port: serverPort });
      return;
    }

    // Clean up a non-listening server left over from a previous failed attempt
    if (server && !server.listening) {
      try { server.close(); } catch (_) { }
      server = null;
    }

    if (!processHandlersRegistered) {
      processHandlersRegistered = true;
      // Catch fatal errors so they don't crash the React Native Host Process
      process.on('uncaughtException', (err) => {
        log(`[Gateway] Uncaught Exception: ${(err && err.message) || err}`);
      });
      process.on('unhandledRejection', (reason) => {
        log(`[Gateway] Unhandled Rejection: ${(reason && reason.message) || reason}`);
      });
    }

    if (!client) {

      client = new WebTorrent({
        // Scale connections conservatively to avoid saturating consumer Wi-Fi router NAT tables.
        maxConns: IS_TV_DEVICE ? 45 : 72,
        dht: true,
        tracker: true,
        utp: true,
        lsd: false,
        uploadLimit: getUploadLimitBytes(),
      });

      client.on('error', (error) => {
        log(`[Gateway] client error: ${(error && error.message) || error}`);
      });
    }

    server = http.createServer((req, res) => {
      Promise.resolve(requestHandler(req, res)).catch((error) => {
        sendJson(res, 500, { error: (error && error.message) || 'UNHANDLED_ERROR' });
      });
    });

    server.keepAliveTimeout = 600000;
    server.headersTimeout = 610000;
    server.requestTimeout = 0;

    // Bind loopback only. Every in-app consumer (RN fetch, ExoPlayer, VLC,
    // external players on the same phone) reaches the gateway via 127.0.0.1.
    // LAN exposure is opt-in for debugging only (ADM_GATEWAY_ALLOW_LAN=1).
    const bindHost = ALLOW_LAN ? '0.0.0.0' : serverHost;

    const basePort = serverPort;
    let attemptPort = basePort;

    const startReaper = () => {
      if (reaper) clearInterval(reaper);
      reaper = setInterval(() => {
        const cutoff = now() - IDLE_TTL_MS;
        for (const session of sessions.values()) {
          if (session.activeStreams > 0) continue;
          if (session.lastAccessAt > cutoff) continue;
          removeSession(session.infoHash, 'idle', false);
        }
      }, REAPER_INTERVAL_MS);
    };

    const tryListen = (port) => {
      server.listen(port, bindHost, () => {
        serverPort = port;
        startReaper();
        log(`[Gateway] listening on http://${bindHost}:${serverPort}`);
        resolve({ host: serverHost, port: serverPort });
      });
    };

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE' && attemptPort - basePort < 5) {
        log(`[Gateway] port ${attemptPort} in use, retrying on ${attemptPort + 1}...`);
        attemptPort++;
        tryListen(attemptPort);
      } else {
        log(`[Gateway] server error: ${(error && error.message) || error}`);
        if (reaper) {
          clearInterval(reaper);
          reaper = null;
        }
        // Reject so main.js boot() can catch this and retry
        try { server.close(); } catch (_) { }
        server = null;
        reject(error);
      }
    });

    tryListen(attemptPort);
  });

const stopGateway = async () => {
  if (reaper) {
    clearInterval(reaper);
    reaper = null;
  }

  for (const infoHash of [...sessions.keys()]) {
    // eslint-disable-next-line no-await-in-loop
    await removeSession(infoHash, 'shutdown', true);
  }

  if (client) {
    try {
      client.destroy();
    } catch (_) { }
    client = null;
  }

  if (server) {
    await new Promise((resolve) => {
      try {
        server.close(() => resolve());
      } catch (_) {
        resolve();
      }
    });
    server = null;
  }
};

const getGatewayState = () => ({
  running: Boolean(server && server.listening),
  host: serverHost,
  port: serverPort,
  torrents: sessions.size,
  uploadLimitKBps: getUploadLimitBytes() < 0 ? -1 : Math.round(getUploadLimitBytes() / 1024),
});

const setDeviceConfig = ({ isTV, uploadLimitKBps } = {}) => {
  if (isTV !== undefined) {
    IS_TV_DEVICE = Boolean(isTV);
    log(`[Gateway] Device config updated: IS_TV_DEVICE=${IS_TV_DEVICE}`);
  }
  if (uploadLimitKBps !== undefined) {
    uploadLimitOverrideKBps = parseUploadLimitKBps(uploadLimitKBps);
  }
  if (isTV !== undefined || uploadLimitKBps !== undefined) {
    applyUploadLimit();
    const bytes = getUploadLimitBytes();
    log(`[Gateway] Upload limit: ${bytes < 0 ? 'unlimited' : `${Math.round(bytes / 1024)} KB/s`}`);
  }
};

module.exports = {
  startGateway,
  stopGateway,
  getGatewayState,
  setDeviceConfig,
};

// Testing helper: expose internal client (may be null until gateway started)
module.exports._getInternalClientForTests = () => client;
module.exports._chooseStreamFileForTests = chooseStreamFile;
module.exports._parseFileIndexForTests = parseFileIndex;
module.exports._setReadAheadWindowForTests = setReadAheadWindow;
module.exports._releaseReadAheadWindowForTests = releaseReadAheadWindow;
module.exports._clearReadAheadWindowForTests = clearReadAheadWindow;
module.exports._streamFileForTests = streamFile;
module.exports._firstMissingPieceForTests = firstMissingPiece;
module.exports._getRequestRejectionForTests = getRequestRejection;
module.exports._resolveSafeDownloadDirForTests = resolveSafeDownloadDir;
module.exports._getDownloadsDirForTests = () => DOWNLOADS_DIR;
