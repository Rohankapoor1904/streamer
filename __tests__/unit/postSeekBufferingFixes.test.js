import fs from 'fs';
import path from 'path';
import { PassThrough } from 'stream';
import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

let mockRouteParams = {};
const mockSetParams = jest.fn((patch) => {
  mockRouteParams = Object.freeze({ ...mockRouteParams, ...patch });
});
const mockNavigationObj = {
  setOptions: jest.fn(),
  setParams: mockSetParams,
  navigate: jest.fn(),
  goBack: jest.fn(),
  canGoBack: () => true,
  replace: jest.fn(),
  addListener: jest.fn(() => () => {}),
};

let mockVlcPropsHistory = [];
const mockVlcSeek = jest.fn();

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

jest.mock('expo-screen-orientation', () => ({
  lockAsync: jest.fn(() => Promise.resolve()),
  unlockAsync: jest.fn(() => Promise.resolve()),
  OrientationLock: { LANDSCAPE: 6, PORTRAIT_UP: 1 },
  Orientation: { LANDSCAPE_LEFT: 3, LANDSCAPE_RIGHT: 4 },
}));

jest.mock('expo-navigation-bar', () => ({
  setVisibilityAsync: jest.fn(() => Promise.resolve()),
  setBehaviorAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  getPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigationObj,
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: {
      colors: {
        background: '#000000',
        surface: '#111111',
        text: '#ffffff',
        textSecondary: '#aaaaaa',
        textTertiary: '#666666',
        primary: '#3B82F6',
        accent: '#3B82F6',
        cardBackground: '#1e1e1e',
        chipNeutral: '#333333',
        border: '#333333',
      },
    },
  }),
}));

const mockDownloadCtx = {
  setIsPlayerActive: jest.fn(),
  settings: { darkMode: true, audioLanguage: 'English', preferEmbeddedAudio: true },
  addons: [],
  addClipDownload: jest.fn(),
};

jest.mock('../../src/context/DownloadContext', () => ({
  useDownloadApp: () => mockDownloadCtx,
}));

jest.mock('../../src/utils/addons', () => ({
  searchAllAddons: jest.fn(() => Promise.resolve([])),
  getInbuiltAddons: jest.fn(() => []),
  fetchStreamsFromAddon: jest.fn(() => Promise.resolve([])),
}));

jest.mock('../../src/components/VideoTrimModal', () => () => null);

jest.mock('react-native-vlc-media-player', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  const VLCPlayer = ReactActual.forwardRef((props, ref) => {
    ReactActual.useImperativeHandle(ref, () => ({
      seek: mockVlcSeek,
      snapshot: jest.fn(),
    }));
    mockVlcPropsHistory.push(props);
    return ReactActual.createElement(View, { testID: 'mock-vlc-player', ...props });
  });
  return { VLCPlayer, default: VLCPlayer };
});

jest.mock('../../src/utils/systemVolume', () => ({
  getSystemVolume: jest.fn(() => Promise.resolve(0.5)),
  setSystemVolume: jest.fn(() => Promise.resolve(0.5)),
  addVolumeListener: jest.fn(() => () => {}),
}));

jest.mock('../../src/utils/continueWatching', () => ({
  __esModule: true,
  default: {
    getSavedProgress: jest.fn(() => Promise.resolve(null)),
    getContinueItem: jest.fn(() => Promise.resolve(null)),
    saveContinuePosition: jest.fn(() => Promise.resolve()),
    removeContinueItem: jest.fn(() => Promise.resolve()),
    markWatched: jest.fn(() => Promise.resolve()),
    advanceContinueEpisode: jest.fn(() => Promise.resolve()),
  },
}));

jest.mock('../../src/utils/cinemeta', () => ({
  fetchMetaDetail: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('../../src/utils/ExtensionManager', () => ({
  extensionManager: {
    initialize: jest.fn(() => Promise.resolve()),
    installedProviders: [],
    getStreamForProvider: jest.fn(() => Promise.resolve([])),
    getProviderPosts: jest.fn(() => Promise.resolve([])),
    setPreferredProvider: jest.fn(() => Promise.resolve()),
    getCachedStreams: jest.fn(() => []),
    prefetchEpisodeStreams: jest.fn(() => Promise.resolve()),
  },
}));

jest.mock('../../src/utils/localStreamProxy', () => ({
  registerProxiedStream: jest.fn(async (url) => url),
  unregisterProxiedStream: jest.fn(async () => {}),
  isLocalProxyUrl: jest.fn((url) => typeof url === 'string' && url.includes('/local-stream-proxy/')),
}));

jest.mock('../../src/utils/GatewayReady', () => ({
  verifyAndRestartPolling: jest.fn(() => Promise.resolve(true)),
  waitForGatewayReady: jest.fn(() => Promise.resolve(true)),
}));

import PlayerScreen from '../../src/screens/PlayerScreen';
import {
  SEEK_BUFFER_GRACE_MS,
  SEEK_COALESCE_DEBOUNCE_MS,
  buildVlcInitOptions,
} from '../../src/screens/player/playerHelpers';

const {
  _streamFileForTests: streamGatewayFile,
} = require('../../nodejs-assets/nodejs-project/torrent-gateway');

const ROOT = path.resolve(__dirname, '..', '..');
const PROXY_KT_PATH = path.join(ROOT, 'android', 'app', 'src', 'main', 'java', 'com', 'rohan', 'admclone', 'LocalStreamProxyModule.kt');
const GATEWAY_PATH = path.join(ROOT, 'nodejs-assets', 'nodejs-project', 'torrent-gateway.js');
const PLAYER_PATH = path.join(ROOT, 'src', 'screens', 'PlayerScreen.js');
const HELPERS_PATH = path.join(ROOT, 'src', 'screens', 'player', 'playerHelpers.js');

const latestVlcProps = () => mockVlcPropsHistory[mockVlcPropsHistory.length - 1];

const flushMicrotasks = async (rounds = 8) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

describe('Post-Seek Periodic Buffering Fixes (Phases 1-3)', () => {
  const ktSrc = fs.readFileSync(PROXY_KT_PATH, 'utf8');
  const gwSrc = fs.readFileSync(GATEWAY_PATH, 'utf8');
  const playerSrc = fs.readFileSync(PLAYER_PATH, 'utf8');
  const helpersSrc = fs.readFileSync(HELPERS_PATH, 'utf8');

  beforeEach(() => {
    jest.clearAllMocks();
    mockVlcPropsHistory = [];
    mockRouteParams = Object.freeze({
      url: `http://127.0.0.1:3045/api/stream?infoHash=${'b'.repeat(40)}&fileIdx=0`,
      title: 'Post-Seek Test',
      mediaTitle: 'Post-Seek Test',
      id: 'tt8888888',
      streamType: 'movie',
      startTime: 0,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Phase 1: LocalStreamProxyModule.kt post-seek async read-ahead & HLS pool safety', () => {
    test('routes requiresBoundedRanges through streamSingleWithReadAhead instead of synchronous streamBoundedChunks', () => {
      expect(ktSrc).not.toContain('private fun streamBoundedChunks(');
      expect(ktSrc).not.toContain('streamBoundedChunks(');
      expect(ktSrc).toContain('if (method == "GET" && urlState.totalLength > 0 && urlState.requiresBoundedRanges)');
      expect(ktSrc).toContain('initialCall: Call? = null');
      expect(ktSrc).toContain('initialResponse: okhttp3.Response? = null');
      expect(ktSrc).toContain('initialCall = null');
      expect(ktSrc).toContain('initialResponse = null');
    });

    test('removes eager urlState.parallel fast-path on seek and tunes streamParallelChunks to 1 MB with eager window top-up', () => {
      const innerStart = ktSrc.indexOf('private fun proxyStreamRequestInner(');
      const innerBody = ktSrc.slice(innerStart, ktSrc.indexOf('private fun streamSingleWithReadAhead(', innerStart));
      const firstOpenIdx = innerBody.indexOf('val req = buildUpstreamRequest(initUrl');
      const preOpenFastPath = innerBody.slice(0, firstOpenIdx);

      expect(preOpenFastPath).not.toContain('streamParallelChunks(');
      expect(ktSrc).toContain('private const val MAX_PARALLEL_CHUNK_BYTES = 1024 * 1024');
      expect(ktSrc).toContain('chunkSize = minOf(MAX_PARALLEL_CHUNK_BYTES, chunkSize * 2)');

      const parallelStart = ktSrc.indexOf('private fun streamParallelChunks(');
      const parallelBody = ktSrc.slice(parallelStart, ktSrc.indexOf('private fun fetchChunkBytes(', parallelStart));
      const removeIdx = parallelBody.indexOf('val fut = futures.removeFirst()');
      const queuedCapIdx = parallelBody.indexOf('while (futures.size < maxQueued && nextChunkStart <= endInclusive)');
      const futGetIdx = parallelBody.indexOf('bytes = fut.get(250, TimeUnit.MILLISECONDS)');
      const deliveredIdx = parallelBody.indexOf('deliveredPos?.addAndGet(bytes.size.toLong())');
      const postWriteTopUpIdx = parallelBody.indexOf('while (futures.size < limit && nextChunkStart <= endInclusive)');
      expect(removeIdx).toBeGreaterThan(-1);
      expect(parallelBody).toContain('val maxQueued = if (firstWriteDone) maxOf(0, limit - 1) else maxOf(0, minOf(2, limit) - 1)');
      expect(queuedCapIdx).toBeGreaterThan(removeIdx);
      expect(queuedCapIdx).toBeLessThan(futGetIdx);
      expect(postWriteTopUpIdx).toBeGreaterThan(deliveredIdx);
    });

    test('enforces tighter stale large-stream pruning (2 max, 1s stale) without list.size >= 2 precondition', () => {
      expect(ktSrc).toContain('private const val MAX_CONCURRENT_LARGE_STREAMS_PER_ENTRY = 2');
      expect(ktSrc).toContain('private const val STALE_LARGE_STREAM_NANOS = 1_000_000_000L');
      const reqStart = ktSrc.indexOf('private fun proxyStreamRequest(');
      const reqBody = ktSrc.slice(reqStart, ktSrc.indexOf('private fun proxyStreamRequestInner(', reqStart));
      expect(reqBody).not.toContain('list.size >= 2');
      expect(reqBody).toContain('(nowNs - h.lastWriteAtNs.get()) > STALE_LARGE_STREAM_NANOS');
    });

    test('proxyHlsTarget guards headersSent and clientWriteFailed and never calls proxyConnectionPool.evictAll()', () => {
      const hlsStart = ktSrc.indexOf('private fun proxyHlsTarget(');
      const hlsBody = ktSrc.slice(hlsStart, ktSrc.indexOf('private fun handleClientSocket(', hlsStart));
      expect(hlsBody).toContain('var headersSent = false');
      expect(hlsBody).toContain('var clientWriteFailed = false');
      expect(hlsBody).toContain('if (attempt == 1 && !headersSent && !clientWriteFailed && !socket.isClosed && !socket.isOutputShutdown)');
      expect(hlsBody).not.toContain('proxyConnectionPool.evictAll()');
    });
  });

  describe('Phase 2: torrent-gateway.js post-seek piece scheduling, wire cancellation & resume safety', () => {
    test('clearCriticalRange resets the entire _critical array and /api/resume skips __default__ when active stream exists', () => {
      expect(gwSrc).toContain('torrent._critical.fill(false)');
      expect(gwSrc).toContain('const hasActiveStreamWindow = session.activeStreams > 0 || (session._streamWindows && session._streamWindows.size > 0);');
      expect(gwSrc).toContain('if (startPiece <= forwardWindow && !hasActiveStreamWindow)');
    });

    test('non-probe forward seek clears headTailRanges, clears stale _critical flags, cancels out-of-window wire requests, and slides lookahead', async () => {
      const pieceLength = 1024 * 1024;
      const totalLength = 200 * pieceLength;
      const cancelSpy = jest.fn();
      const wire = {
        requests: [
          { piece: 5, offset: 0, length: 16384 },
          { piece: 105, offset: 0, length: 16384 },
        ],
        cancel: cancelSpy,
      };
      const readStream = new PassThrough();
      const torrent = {
        pieceLength,
        pieces: new Array(200).fill({}),
        destroyed: false,
        bitfield: { get: () => true },
        critical: jest.fn(),
        select: jest.fn(),
        deselect: jest.fn(),
        wires: [wire],
        _critical: new Array(200).fill(true),
        files: [],
      };
      const file = {
        name: 'movie.mkv',
        offset: 0,
        length: totalLength,
        select: jest.fn(),
        deselect: jest.fn(),
        createReadStream: jest.fn(() => readStream),
      };
      torrent.files.push(file);

      const session = {
        infoHash: 'c'.repeat(40),
        torrent,
        activeStreams: 0,
        totalRequests: 0,
        _selectedFile: file,
        _headTailRanges: [{ from: 0, to: 5 }, { from: 194, to: 199 }],
        _lastRangeStartPiece: 5,
        _streamWindows: new Map(),
      };

      const req = new PassThrough();
      req.headers = { range: `bytes=${100 * pieceLength}-` };
      req.aborted = false;
      const res = new PassThrough();
      res.writeHead = jest.fn();
      res.destroyed = false;

      await streamGatewayFile(req, res, session, 0, '');

      // headTailRanges cleared and deselected
      expect(session._headTailRanges).toEqual([]);
      expect(torrent.deselect).toHaveBeenCalledWith(0, 5, true);
      expect(torrent.deselect).toHaveBeenCalledWith(194, 199, true);

      // Entire stale _critical array cleared before marking new critical pieces [100..108]
      expect(torrent._critical[5]).toBe(false);
      expect(torrent._critical[190]).toBe(false);
      expect(torrent.critical).toHaveBeenCalledWith(100, expect.any(Number));

      // Out-of-window wire request (piece 5) cancelled, in-window request (piece 105) preserved
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(cancelSpy).toHaveBeenCalledWith(5, 0, 16384);

      // Simulate missing lookahead piece 102 and advance stream by > 1 piece
      torrent.bitfield = { get: (idx) => idx !== 102 };
      torrent.critical.mockClear();
      readStream.push(Buffer.alloc(pieceLength + 1024));
      await new Promise((r) => setTimeout(r, 20));
      expect(torrent.critical).toHaveBeenCalledWith(102, 102);

      readStream.destroy();
      res.emit('close');
    });
  });

  describe('Phase 3: PlayerScreen.js & playerHelpers.js buffering grace, caching & seek guards', () => {
    test('sets SEEK_BUFFER_GRACE_MS = 1200 and 4000ms/4500ms loopback caching with full prefetch', () => {
      expect(SEEK_BUFFER_GRACE_MS).toBe(1200);
      expect(helpersSrc).toContain('const SEEK_BUFFER_GRACE_MS = 1200;');

      const opts = buildVlcInitOptions({}, true, { isLocalhost: true, isLocalProxy: true });
      expect(opts).toContain(Platform.isTV ? '--network-caching=4500' : '--network-caching=4000');
      expect(opts).toContain(Platform.isTV ? '--file-caching=2500' : '--file-caching=2000');
      expect(opts).toContain('--prefetch-buffer-size=16384');
      expect(opts).toContain('--prefetch-read-size=1048576');
    });

    test('sets initialSeekDoneRef in seekBy/seekTo, guards onVlcLoad with !manualSeekPerformedRef, and resets manualSeekPerformedRef on handleResumeStall remount', () => {
      const seekBySlice = playerSrc.slice(
        playerSrc.indexOf('const seekBy = useCallback'),
        playerSrc.indexOf('const triggerRewindBtnPress = useCallback')
      );
      const seekToSlice = playerSrc.slice(
        playerSrc.indexOf('const seekTo = useCallback'),
        playerSrc.indexOf('const zoomScaleAnim = useRef')
      );
      expect(seekBySlice).toContain('initialSeekDoneRef.current = true;');
      expect(seekToSlice).toContain('initialSeekDoneRef.current = true;');

      const onLoadSlice = playerSrc.slice(
        playerSrc.indexOf('const onVlcLoad = useCallback'),
        playerSrc.indexOf('const onVlcProgress = useCallback')
      );
      expect(onLoadSlice).toContain('if (!initialSeekDoneRef.current && effectiveDur > 0 && !manualSeekPerformedRef.current)');

      const stallSlice = playerSrc.slice(
        playerSrc.indexOf('const handleResumeStall = useCallback'),
        playerSrc.indexOf('const startResumeStallWatchdog = useCallback')
      );
      expect(stallSlice).toContain('initialSeekDoneRef.current = remountResumePos <= 2;');
      expect(stallSlice).toContain('manualSeekPerformedRef.current = false;');

      const prematureEndStart = playerSrc.indexOf('prematureEndTimerRef.current = setTimeout(');
      const prematureEndSlice = playerSrc.slice(
        prematureEndStart,
        playerSrc.indexOf('}, 1200);', prematureEndStart)
      );
      expect(prematureEndSlice).toContain('manualSeekPerformedRef.current = false;');
      expect(prematureEndSlice).toContain(
        'pendingResumeTargetRef.current = savedPositionRef.current > 2 ? savedPositionRef.current : 0;'
      );

      const audioSwitchSlice = playerSrc.slice(
        playerSrc.indexOf('if (prevAudioUrlRef.current === audioUrl) return;'),
        playerSrc.indexOf('if (prevAudioUrlRef.current === audioUrl) return;') + 650
      );
      expect(audioSwitchSlice).toContain('initialSeekDoneRef.current = false;');
      expect(audioSwitchSlice).toContain('manualSeekPerformedRef.current = false;');
    });

    test('short pause/resume or post-seek playback does NOT send spurious /api/resume pings to torrent gateway', async () => {
      jest.useFakeTimers();
      const fetchCalls = [];
      global.fetch = jest.fn(async (url) => {
        fetchCalls.push(String(url));
        return { ok: true, json: async () => ({ ok: true }) };
      });

      const rendered = render(<PlayerScreen />);
      await act(async () => { await flushMicrotasks(); });

      await act(async () => {
        latestVlcProps().onLoad({ duration: 3600000, isSeekable: true });
        latestVlcProps().onPlaying();
        latestVlcProps().onProgress({ currentTime: 10000, duration: 3600000, isSeekable: true });
        jest.advanceTimersByTime(1600);
        await flushMicrotasks();
      });

      fetchCalls.length = 0;

      // Pause briefly (under 60s grace timer) and resume, then seek forward
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Pause'));
        jest.advanceTimersByTime(500);
        await flushMicrotasks();
      });
      await act(async () => {
        fireEvent.press(rendered.getByLabelText('Play'));
        await flushMicrotasks();
      });

      const fwdBtn = rendered.getByLabelText('Fast forward 10 seconds');
      await act(async () => {
        fireEvent.press(fwdBtn);
        jest.advanceTimersByTime(SEEK_COALESCE_DEBOUNCE_MS + 50);
        await flushMicrotasks();
      });

      expect(fetchCalls.some((u) => u.includes('/api/resume'))).toBe(false);
      rendered.unmount();
    });
  });
});
