/**
 * Phase 3 Streaming Engine Fixes — Verification Suite
 *
 * Covers:
 * 1. Cleanup of unused boilerplate / duplicate gateway files & file.list sync
 * 2. torrent-gateway.js fixes (per-request reqOrigin CORS, head/tail + critical piece cleanup,
 *    self-heal uploadLimit, client null guards, readyPromise error handler & single process handler,
 *    bitfield disconnect wakeup, ready HEAD metadata, async fs.promises folder/delete helpers)
 * 3. PlayerScreen.js /api/status progress scaling fix (0-100 vs 0-1)
 * 4. LocalStreamProxyModule.kt streaming fixes (truncated chunk rejection, 64KB flush tracker,
 *    1.8 MB/s & 4-conn tuning, superseded seek cancellation, bounded 12-thread pool & 64 urlStates + expiry)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const GATEWAY_PATH = path.join(ROOT, 'nodejs-assets', 'nodejs-project', 'torrent-gateway.js');
const PROXY_KT_PATH = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'LocalStreamProxyModule.kt');
const PLAYER_PATH = path.join(ROOT, 'src', 'screens', 'PlayerScreen.js');
const FILE_LIST_PATH = path.join(ROOT, 'nodejs-assets', 'file.list');

describe('Phase 3 Fix 1: Duplicate & boilerplate torrent file cleanup', () => {
  test('removes sample-main.js, sample-package.json, and any torrent-gateway (1).js duplicate', () => {
    expect(fs.existsSync(GATEWAY_PATH)).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'nodejs-assets', 'nodejs-project', 'sample-main.js'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'nodejs-assets', 'nodejs-project', 'sample-package.json'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'torrent-gateway (1).js'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'nodejs-assets', 'nodejs-project', 'torrent-gateway (1).js'))).toBe(false);
  });

  test('keeps nodejs-assets/file.list in sync without removed boilerplate entries', () => {
    const fileList = fs.readFileSync(FILE_LIST_PATH, 'utf8');
    expect(fileList).toContain('nodejs-project/torrent-gateway.js');
    expect(fileList).not.toContain('sample-main.js');
    expect(fileList).not.toContain('sample-package.json');
  });
});

describe('Phase 3 Fix 2: torrent-gateway.js & PlayerScreen.js fixes', () => {
  const gatewaySrc = fs.readFileSync(GATEWAY_PATH, 'utf8');
  const playerSrc = fs.readFileSync(PLAYER_PATH, 'utf8');

  test('eliminates mutable global currentRequestOrigin in favor of explicit reqOrigin parameter', () => {
    expect(gatewaySrc).not.toContain('let currentRequestOrigin');
    expect(gatewaySrc).toMatch(/const withCors\s*=\s*\(\s*headers\s*=\s*\{\}\s*,\s*reqOrigin\s*=\s*['"]['"]\s*\)/);
    expect(gatewaySrc).toMatch(/const sendJson\s*=\s*\(\s*res\s*,\s*status\s*,\s*payload\s*,\s*reqOrigin\s*=\s*['"]['"]\s*\)/);
  });

  test('tracks and cleans up _headTailRanges and _criticalRange on file switch and /api/pause', () => {
    expect(gatewaySrc).toContain('const clearHeadTailRanges = (session) =>');
    expect(gatewaySrc).toContain('const clearCriticalRange = (session) =>');
    expect(gatewaySrc).toContain('session._headTailRanges = headTailRanges');
    expect(gatewaySrc).toContain('session._criticalRange = { from: firstPiece, to: critEnd }');
    expect(gatewaySrc).toContain('clearHeadTailRanges(session)');
    expect(gatewaySrc).toContain('clearCriticalRange(session)');
  });

  test('preserves uploadLimit on self-heal WebTorrent client and guards null client in download endpoints', () => {
    expect(gatewaySrc).toMatch(/client = new WebTorrent\(\{[^}]*uploadLimit:\s*getUploadLimitBytes\(\)/s);
    expect(gatewaySrc).toContain("sendJson(res, 503, { error: 'CLIENT_NOT_READY' }, reqOrigin)");
    expect(gatewaySrc).toContain('(session && session.torrent) || (client ? client.get(infoHash) : null)');
  });

  test('handles readyPromise rejection, avoids duplicate process handlers, and wakes fast on disconnect', () => {
    expect(gatewaySrc).toContain('session.readyPromise.catch(() => {})');
    expect(gatewaySrc).toContain('let processHandlersRegistered = false');
    expect(gatewaySrc).toMatch(/req\.once\('aborted'[\s\S]*res\.once\('close'/);
  });

  test('serves real metadata on ready HEAD requests and uses async fs.promises for directory ops', () => {
    expect(gatewaySrc).toContain("'Content-Type': guessContentType(file.name)");
    expect(gatewaySrc).toContain('fs.promises.readdir');
    expect(gatewaySrc).toContain('fs.promises.stat');
    expect(gatewaySrc).toContain('fs.promises.unlink');
    expect(gatewaySrc).toContain('fs.promises.rmdir');
    expect(gatewaySrc).not.toContain('fs.readdirSync');
    expect(gatewaySrc).not.toContain('fs.rmdirSync');
    expect(gatewaySrc).not.toContain('fs.unlinkSync');
  });

  test('handles both 0-100 and 0-1 progress scaling in PlayerScreen /api/status polling without inflating 1% to 100%', () => {
    expect(playerSrc).toMatch(/const rawProgress = Number\(data\.progress \|\| 0\);[\s\S]*\(rawProgress > 0 && rawProgress < 1\) \? rawProgress \* 100 : rawProgress/);
  });

  test('gateway module loads cleanly and exports hardened configuration API', () => {
    const gw = require('../../nodejs-assets/nodejs-project/torrent-gateway');
    const state = gw.getGatewayState();
    expect(state).toHaveProperty('uploadLimitKBps');
    expect(typeof gw._getRequestRejectionForTests).toBe('function');
  });
});

describe('Phase 3 Fix 3: LocalStreamProxyModule.kt streaming fixes', () => {
  const ktSrc = fs.readFileSync(PROXY_KT_PATH, 'utf8');

  test('rejects truncated chunks instead of returning short bytes silently', () => {
    expect(ktSrc).toContain('if (bytes.size < expectedLen)');
    expect(ktSrc).toContain('Truncated chunk: received');
  });

  test('uses 64 KB output buffer with BufferedFlushTracker and per-chunk parallel flushes', () => {
    expect(ktSrc).toContain('private const val OUTPUT_BUFFER_BYTES = 64 * 1024');
    expect(ktSrc).toContain('private class BufferedFlushTracker');
    expect(ktSrc).toContain('flushTracker.writeAndMaybeFlush(output, buffer, read)');
    expect(ktSrc).toMatch(/output\.write\((bytes|buffer)/);
    expect(ktSrc).toContain('output.flush()');
  });

  test('tunes parallel upgrade threshold, connection count, and chunk sizes for responsiveness', () => {
    expect(ktSrc).toContain('private const val MAX_CONNECTIONS = 4');
    expect(ktSrc).toContain('private const val SLOW_BYTES_PER_SECOND = 650_000L');
    expect(ktSrc).toContain('private const val FIRST_CHUNK_BYTES = 256 * 1024');
    expect(ktSrc).toContain('private const val MAX_CHUNK_BYTES = 2 * 1024 * 1024');
  });

  test('cancels superseded large streams cleanly and bounds workerExecutor and urlStates', () => {
    expect(ktSrc).toContain('private val activeLargeStreams = ConcurrentHashMap<String, MutableList<ActiveStreamHandle>>()');
    expect(ktSrc).toContain('private const val WORKER_POOL_THREADS = 12');
    expect(ktSrc).toContain('Executors.newFixedThreadPool(WORKER_POOL_THREADS)');
    expect(ktSrc).toContain('private const val MAX_URL_STATES = 64');
    expect(ktSrc).toContain('private const val UNSUITABLE_EXPIRY_NANOS = 60_000_000_000L');
    expect(ktSrc).toContain('removeUrlStateIfUnused(it.url)');
    expect(ktSrc).toContain('fut.get(250, TimeUnit.MILLISECONDS)');
  });
});
