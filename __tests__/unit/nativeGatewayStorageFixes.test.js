import http from 'http';
import fs from 'fs';
import path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

import {
  BACKUP_FORMAT,
  MAX_BACKUP_BYTES,
  parseBackup,
  pickBackupFile,
  restoreBackupEntries,
} from '../../src/utils/backup';
import {
  markGatewayReady,
  resetGatewayReady,
  startGatewayHealthPolling,
  stopGatewayHealthPolling,
  waitForGatewayReady,
} from '../../src/utils/GatewayReady';
import {
  checkStoragePermission,
  requestStoragePermission,
} from '../../src/utils/permissions';

describe('Native / Gateway / Storage / Config Phase Fixes', () => {
  const origOs = Platform.OS;
  const origVersionDesc = Object.getOwnPropertyDescriptor(Platform, 'Version');

  afterEach(() => {
    Platform.OS = origOs;
    if (origVersionDesc) {
      Object.defineProperty(Platform, 'Version', origVersionDesc);
    }
    stopGatewayHealthPolling();
    resetGatewayReady();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('backup.js blocks NaN/unknown size before reading and checks own properties only', async () => {
    await expect(restoreBackupEntries([['toString', 'bad'], ['constructor', 'bad']])).resolves.toBe(0);

    const parsed = parseBackup(JSON.stringify({
      format: BACKUP_FORMAT,
      schema: 1,
      data: {
        toString: 'bad',
        '@adm_last_audio_lang': 'English',
      },
    }));
    expect(parsed.entries).toEqual([['@adm_last_audio_lang', 'English']]);
    expect(parsed.skipped).toEqual(['toString']);

    const mockGetDocumentAsync = jest.fn();
    jest.doMock('expo-document-picker', () => ({
      getDocumentAsync: mockGetDocumentAsync,
    }));

    FileSystem.readAsStringAsync.mockClear();
    FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: undefined });

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/backup.json', size: NaN, name: 'backup.json' }],
    });
    await expect(pickBackupFile()).rejects.toThrow(/size/i);
    expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/big.json', size: MAX_BACKUP_BYTES + 10, name: 'big.json' }],
    });
    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/unknown.json', name: 'unknown.json' }],
    });
    await expect(pickBackupFile()).rejects.toThrow(/too large|size/i);
    expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  test('GatewayReady settles dangling waiters on resetGatewayReady and prevents overlapping polls', async () => {
    jest.useFakeTimers();
    let resolveFetch;
    global.fetch = jest.fn(() => new Promise((res) => { resolveFetch = res; }));

    resetGatewayReady();
    const waitPromise = waitForGatewayReady(25000);
    // Reset while a waiter is pending — must settle cleanly with false instead of hanging
    resetGatewayReady();
    await expect(waitPromise).resolves.toBe(false);

    // Start polling cleanly: two intervals while fetch is hung must only issue 1 request
    startGatewayHealthPolling('127.0.0.1', 3045, 800);
    jest.advanceTimersByTime(1700);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    resolveFetch({ ok: true });
    await Promise.resolve();
    await Promise.resolve();
    markGatewayReady('127.0.0.1', 3045);
  });

  test('permissions.js uses PermissionsAndroid on Android instead of probing private documentDirectory', async () => {
    Platform.OS = 'android';
    Object.defineProperty(Platform, 'Version', { value: 34, configurable: true });

    const checkSpy = jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
    const reqMultipleSpy = jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [PermissionsAndroid.PERMISSIONS.READ_MEDIA_VIDEO]: 'denied',
      [PermissionsAndroid.PERMISSIONS.READ_MEDIA_AUDIO]: 'denied',
    });

    await AsyncStorage.clear();
    const checkDenied = await checkStoragePermission();
    expect(checkDenied).toEqual({ status: 'denied', granted: false });
    expect(checkSpy).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.READ_MEDIA_VIDEO);

    const reqDenied = await requestStoragePermission();
    expect(reqDenied.granted).toBe(false);
    expect(reqMultipleSpy).toHaveBeenCalled();

    Object.defineProperty(Platform, 'Version', { value: 30, configurable: true });
    checkSpy.mockResolvedValue(true);
    const checkLegacy = await checkStoragePermission();
    expect(checkLegacy).toEqual({ status: 'granted', granted: true });
    expect(checkSpy).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
  });

  test('systemVolume.js ref-counts listeners so unsubscribing one does not call stopListening', () => {
    jest.resetModules();
    const { NativeModules: NM, Platform: P } = require('react-native');
    P.OS = 'android';
    NM.SystemVolumeModule = {
      getSystemVolume: jest.fn(),
      setSystemVolume: jest.fn(),
      startListening: jest.fn(),
      stopListening: jest.fn(),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    const { addVolumeListener } = require('../../src/utils/systemVolume');
    const unsub1 = addVolumeListener(jest.fn());
    const unsub2 = addVolumeListener(jest.fn());
    expect(NM.SystemVolumeModule.startListening).toHaveBeenCalledTimes(1);

    unsub1();
    expect(NM.SystemVolumeModule.stopListening).not.toHaveBeenCalled();

    unsub1(); // idempotent double call
    expect(NM.SystemVolumeModule.stopListening).not.toHaveBeenCalled();

    unsub2();
    expect(NM.SystemVolumeModule.stopListening).toHaveBeenCalledTimes(1);
    delete NM.SystemVolumeModule;
    // Keep reference to outer import to satisfy lint
    expect(NativeModules).toBeDefined();
  });

  test('torrent-streamer.js enforces Host/Origin/Sec-Fetch-Site CSRF protections', async () => {
    jest.resetModules();
    const streamer = require('../../torrent-streamer');
    const server = http.createServer(streamer.app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    const makeReq = (headers) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/status?infoHash=invalid',
            method: 'GET',
            headers,
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on('error', reject);
        req.end();
      });

    try {
      await expect(makeReq({ Host: 'evil.example:9999' })).resolves.toBe(403);
      await expect(makeReq({ Host: `127.0.0.1:${port}`, Origin: 'https://evil.example' })).resolves.toBe(403);
      await expect(makeReq({ Host: `127.0.0.1:${port}`, 'Sec-Fetch-Site': 'cross-site' })).resolves.toBe(403);
      // Loopback request reaches handler (400 for invalid infoHash, not 403)
      await expect(makeReq({ Host: `127.0.0.1:${port}` })).resolves.toBe(400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('AndroidManifest disables allowBackup and gateway/Kotlin fixes remain intact', () => {
    const root = path.resolve(__dirname, '../..');
    const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).not.toContain('android:allowBackup="true"');

    const storageKt = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/rohan/admclone/AppStorageModule.kt'), 'utf8');
    expect(storageKt).not.toContain('deleteAndMeasure(reactContext.noBackupFilesDir)');
    expect(storageKt).toContain('queryOwnedMediaStoreInfo');
    expect(storageKt).toContain('resolver.delete(itemUri, null, null)');
  });
});
