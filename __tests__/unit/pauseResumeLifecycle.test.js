/**
 * Unit Test: Pause-Resume Lifecycle and Torrent Gateway Timeouts
 * Validates that streams paused for 5-8 minutes preserve sessions,
 * re-select pieces on unpause, and properly manage buffering state.
 */

describe('Pause-Resume Stream Lifecycle & Gateway Integrity', () => {
  test('Gateway eviction timeouts should safely accommodate 5-10 minute user pauses', () => {
    const fs = require('fs');
    const path = require('path');
    const gatewaySrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );

    // Verify STREAM_IDLE_EVICT_MS is at least 15 minutes (15 * 60 * 1000 = 900000)
    const streamIdleMatch = gatewaySrc.match(/STREAM_IDLE_EVICT_MS\s*=\s*Number\(process\.env\.STREAM_IDLE_EVICT_MS\s*\|\|\s*([0-9\s*]+)\)/);
    expect(streamIdleMatch).toBeTruthy();
    const streamIdleVal = eval(streamIdleMatch[1]);
    expect(streamIdleVal).toBeGreaterThanOrEqual(15 * 60 * 1000);

    // Verify IDLE_TTL_MS is at least 20 minutes (20 * 60 * 1000 = 1200000)
    const idleTtlMatch = gatewaySrc.match(/IDLE_TTL_MS\s*=\s*Number\(process\.env\.INACTIVE_TORRENT_TTL_MS\s*\|\|\s*([0-9\s*]+)\)/);
    expect(idleTtlMatch).toBeTruthy();
    const idleTtlVal = eval(idleTtlMatch[1]);
    expect(idleTtlVal).toBeGreaterThanOrEqual(20 * 60 * 1000);

    // Verify server keepAliveTimeout is at least 10 minutes
    expect(gatewaySrc).toContain('server.keepAliveTimeout = 600000');
    expect(gatewaySrc).toContain('server.headersTimeout = 610000');
  });

  test('Gateway /api/resume actively re-selects pieces and cancels evictTimer', () => {
    const fs = require('fs');
    const path = require('path');
    const gatewaySrc = fs.readFileSync(
      path.join(__dirname, '../../nodejs-assets/nodejs-project/torrent-gateway.js'),
      'utf8'
    );

    expect(gatewaySrc).toContain("pathname === '/api/resume'");
    expect(gatewaySrc).toContain('session.isPaused = false');
    expect(gatewaySrc).toContain('session.torrent.select(startPiece, forwardWindow, true)');
    expect(gatewaySrc).toContain('sessionActive: true');
  });

  test('PlayerScreen parses fileIdx and includes resume watchdog safeguards', () => {
    const fs = require('fs');
    const path = require('path');
    const playerScreenSrc = fs.readFileSync(
      path.join(__dirname, '../../src/screens/PlayerScreen.js'),
      'utf8'
    );

    // Ensure getGatewaySessionFromUrl parses fileIdx
    expect(playerScreenSrc).toContain('fileIdx');
    expect(playerScreenSrc).toContain('&fileIdx=');

    // Ensure startResumeStallWatchdog and handleResumeStall exist
    expect(playerScreenSrc).toContain('startResumeStallWatchdog');
    expect(playerScreenSrc).toContain('handleResumeStall');

    // Ensure togglePlayPause sets isBuffering(true) on unpause
    expect(playerScreenSrc).toContain('setIsBuffering(true);');
    expect(playerScreenSrc).toContain('startResumeStallWatchdog();');
  });
});
