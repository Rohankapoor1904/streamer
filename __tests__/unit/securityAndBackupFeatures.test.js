/**
 * Phase 1–4 hardening & features (Quick review, Nov 2026):
 *  - torrent gateway: loopback-only access, safe download dir, upload cap
 *  - provider in-process fallback trust bound to the official source URL
 *  - OTA update URL allow-list + per-ABI download URL
 *  - backup / restore of library & preferences
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import path from 'path';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA,
  buildBackup,
  parseBackup,
  describeBackup,
  restoreBackupEntries,
} from '../../src/utils/backup';
import { normalizeUploadLimit, describeUploadLimit, readSavedUploadLimit } from '../../src/utils/gatewayConfig';
import { isSafeUpdateUrl, withAbiParam } from '../../src/utils/AppUpdateService';
import { ProviderManager } from '../../src/utils/ProviderManager';

const gateway = require('../../nodejs-assets/nodejs-project/torrent-gateway');

describe('Torrent gateway security & upload cap', () => {
  const reject = gateway._getRequestRejectionForTests;

  test('allows the app itself (loopback, no Origin)', () => {
    expect(reject({ headers: { host: '127.0.0.1:3045' } })).toBeNull();
    expect(reject({ headers: { host: 'localhost:3045' } })).toBeNull();
    expect(reject({ headers: {} })).toBeNull();
  });

  test('blocks LAN devices and DNS rebinding', () => {
    expect(reject({ headers: { host: '192.168.1.20:3045' } })).toBe('FORBIDDEN_HOST');
    expect(reject({ headers: { host: 'evil.example:3045' } })).toBe('FORBIDDEN_HOST');
  });

  test('blocks web pages (CSRF) via Origin / Sec-Fetch-Site', () => {
    expect(reject({ headers: { host: '127.0.0.1:3045', origin: 'https://evil.example' } })).toBe('FORBIDDEN_ORIGIN');
    expect(reject({ headers: { host: '127.0.0.1:3045', 'sec-fetch-site': 'cross-site' } })).toBe('FORBIDDEN_CROSS_SITE');
    expect(reject({ headers: { host: '127.0.0.1:3045', origin: 'http://localhost:8081' } })).toBeNull();
  });

  test('download dir cannot escape the cache directory', () => {
    const base = gateway._getDownloadsDirForTests();
    expect(gateway._resolveSafeDownloadDirForTests(null)).toBe(base);
    expect(gateway._resolveSafeDownloadDirForTests('sub')).toBe(path.join(base, 'sub'));
    expect(gateway._resolveSafeDownloadDirForTests('../../etc')).toBeNull();
  });

  test('upload limit defaults to 768 KB/s and follows setDeviceConfig', () => {
    expect(gateway.getGatewayState().uploadLimitKBps).toBe(768);
    gateway.setDeviceConfig({ uploadLimitKBps: 256 });
    expect(gateway.getGatewayState().uploadLimitKBps).toBe(256);
    gateway.setDeviceConfig({ uploadLimitKBps: -1 });
    expect(gateway.getGatewayState().uploadLimitKBps).toBe(-1);
    gateway.setDeviceConfig({ uploadLimitKBps: null });
    gateway.setDeviceConfig({ isTV: true });
    expect(gateway.getGatewayState().uploadLimitKBps).toBe(512);
    gateway.setDeviceConfig({ isTV: false });
  });
});

describe('gatewayConfig helpers', () => {
  test('normalizeUploadLimit', () => {
    expect(normalizeUploadLimit(undefined)).toBeNull();
    expect(normalizeUploadLimit('abc')).toBeNull();
    expect(normalizeUploadLimit(-20)).toBe(-1);
    expect(normalizeUploadLimit('256.7')).toBe(256);
    expect(normalizeUploadLimit(0)).toBe(0);
  });

  test('describeUploadLimit', () => {
    expect(describeUploadLimit(null)).toMatch(/Auto/);
    expect(describeUploadLimit(1024)).toMatch(/1 MB\/s/);
    expect(describeUploadLimit(0)).toMatch(/off/i);
  });

  test('readSavedUploadLimit reads persisted settings', async () => {
    await AsyncStorage.setItem('@adm_settings_v1', JSON.stringify({ uploadLimitKBps: 256 }));
    await expect(readSavedUploadLimit()).resolves.toBe(256);
    await AsyncStorage.setItem('@adm_settings_v1', 'not json');
    await expect(readSavedUploadLimit()).resolves.toBeNull();
  });
});

describe('Provider in-process fallback trust', () => {
  const OFFICIAL = 'https://raw.githubusercontent.com/vega-org/vega-providers/main';

  test('official source is trusted, look-alike author is not', () => {
    expect(ProviderManager.isTrustedInProcessSource('vega-org', null)).toBe(true);
    expect(ProviderManager.isTrustedInProcessSource('vega-org', `${OFFICIAL}/`)).toBe(true);
    expect(ProviderManager.isTrustedInProcessSource('vega-org', 'https://raw.githubusercontent.com/attacker/providers/main')).toBe(false);
    expect(ProviderManager.isTrustedInProcessSource('someone-else', null)).toBe(false);
  });
});

describe('OTA update URL safety', () => {
  test('only HTTPS from allow-listed hosts', () => {
    expect(isSafeUpdateUrl('https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=arm64-v8a')).toBe(true);
    expect(isSafeUpdateUrl('https://github.com/Rohankapoor1904/streamer-releases/releases/download/v1.3.03/app.apk')).toBe(true);
    expect(isSafeUpdateUrl('https://github.com/attacker/repo/releases/download/x/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('https://1e4fecb5.glacierhosting.org.evil.example/app.apk')).toBe(false);
    expect(isSafeUpdateUrl('http://1e4fecb5.glacierhosting.org/app.apk')).toBe(false);
  });

  test('withAbiParam rewrites the abi query param', () => {
    expect(withAbiParam('https://h/d?abi=arm64-v8a', 'armeabi-v7a')).toBe('https://h/d?abi=armeabi-v7a');
    expect(withAbiParam('https://h/app.apk', 'x86')).toBe('https://h/app.apk');
  });
});

describe('Backup & restore', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  test('buildBackup exports allow-listed keys only (no cookies or downloads)', async () => {
    await AsyncStorage.setItem('@adm_likes_v1', JSON.stringify([{ id: 'tt1' }]));
    await AsyncStorage.setItem('@adm_settings_v1', JSON.stringify({ wifiOnly: true }));
    await AsyncStorage.setItem('@adm_domain_cookies_v1', JSON.stringify({ secret: 'x' }));
    await AsyncStorage.setItem('@adm_downloads_v1', JSON.stringify([{ fileUri: 'file:///x' }]));

    const backup = await buildBackup('1.3.03');
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.schema).toBe(BACKUP_SCHEMA);
    expect(Object.keys(backup.data).sort()).toEqual(['@adm_likes_v1', '@adm_settings_v1']);
  });

  test('round trip: parse + restore', async () => {
    await AsyncStorage.setItem('@adm_likes_v1', JSON.stringify([{ id: 'tt1' }]));
    const text = JSON.stringify(await buildBackup('1.3.03'));
    await AsyncStorage.clear();

    const parsed = parseBackup(text);
    expect(describeBackup(parsed)).toBe('My List');
    await expect(restoreBackupEntries(parsed.entries)).resolves.toBe(1);
    await expect(AsyncStorage.getItem('@adm_likes_v1')).resolves.toBe(JSON.stringify([{ id: 'tt1' }]));
  });

  test('rejects files that are not usable backups', () => {
    expect(() => parseBackup('')).toThrow(/empty/);
    expect(() => parseBackup('{oops')).toThrow(/invalid JSON/);
    expect(() => parseBackup(JSON.stringify({ format: 'other' }))).toThrow(/not a Streamer backup/);
    expect(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, schema: 99, data: {} }))).toThrow(/newer version/);
    expect(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, schema: 1, data: { '@adm_domain_cookies_v1': '{}' } })))
      .toThrow(/nothing that can be restored/);
  });

  test('skips unknown keys and corrupt JSON values', () => {
    const parsed = parseBackup(JSON.stringify({
      format: BACKUP_FORMAT,
      schema: 1,
      data: {
        '@adm_likes_v1': '[]',
        '@adm_settings_v1': '{broken',
        '@adm_domain_cookies_v1': '{}',
        '@adm_last_audio_lang': 'Hindi',
      },
    }));
    expect(parsed.entries.map(([k]) => k).sort()).toEqual(['@adm_last_audio_lang', '@adm_likes_v1']);
    expect(parsed.skipped.sort()).toEqual(['@adm_domain_cookies_v1', '@adm_settings_v1']);
  });
});
