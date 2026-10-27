import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collectStaleStorageKeys,
  cleanupStaleStorageKeys,
} from '../../src/utils/storageMaintenance';
import { getAllLogs } from '../../src/utils/logger';

const seedKey = async (key, value) => {
  await AsyncStorage.setItem(key, value);
};

describe('Storage maintenance (stale key cleanup)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  test('collects only stale-pattern keys', async () => {
    await seedKey('@adm_installed_providers_v1', 'old');
    await seedKey('@adm_installed_providers_v2', 'current');
    await seedKey('@adm_provider_modules_v2_mkvDrama', 'old-modules');
    await seedKey('@adm_provider_modules_v3_mkvDrama', 'current-modules');
    await seedKey('@adm_provider_cache_something', 'dead');
    await seedKey('@adm_manifest_cache_vega-org', 'dead');
    await seedKey('@adm_error_logs_v1', 'keep');
    await seedKey('@adm_settings', 'keep');

    const stale = await collectStaleStorageKeys();

    expect(stale).toContain('@adm_installed_providers_v1');
    expect(stale).toContain('@adm_provider_modules_v2_mkvDrama');
    expect(stale).toContain('@adm_provider_cache_something');
    expect(stale).toContain('@adm_manifest_cache_vega-org');
    expect(stale).not.toContain('@adm_installed_providers_v2');
    expect(stale).not.toContain('@adm_provider_modules_v3_mkvDrama');
    expect(stale).not.toContain('@adm_error_logs_v1');
    expect(stale).not.toContain('@adm_settings');
  });

  test('cleanup removes stale keys and frees space, keeps live keys', async () => {
    await seedKey('@adm_installed_providers_v1', 'x'.repeat(5000));
    await seedKey('@adm_manifest_cache_vega-org', 'y'.repeat(3000));
    await seedKey('@adm_installed_providers_v2', 'keep-me');

    const result = await cleanupStaleStorageKeys();

    expect(result.removed).toBe(2);
    expect(result.freedChars).toBe(8000);
    expect(await AsyncStorage.getItem('@adm_installed_providers_v1')).toBeNull();
    expect(await AsyncStorage.getItem('@adm_manifest_cache_vega-org')).toBeNull();
    expect(await AsyncStorage.getItem('@adm_installed_providers_v2')).toBe('keep-me');
  });

  test('cleanup is a no-op when storage is clean', async () => {
    await seedKey('@adm_settings', '{}');

    const result = await cleanupStaleStorageKeys();

    expect(result.removed).toBe(0);
    expect(result.freedChars).toBe(0);
  });

  test('cleanup reports what it removed into the log stream', async () => {
    await seedKey('@adm_installed_providers_v1', 'data');

    await cleanupStaleStorageKeys();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const logs = await getAllLogs();
    const entry = logs.find((l) => l.message.includes('Storage maintenance: removed 1 stale keys'));
    expect(entry).toBeTruthy();
  });

  test('prunes expired or corrupted cinemeta cache while preserving fresh entries', async () => {
    const now = Date.now();
    const freshPayload = JSON.stringify({ data: [{ id: 'fresh1' }], ts: now - 1000 * 60 * 60 }); // 1h old
    const expiredPayload = JSON.stringify({ data: [{ id: 'old1' }], ts: now - 1000 * 60 * 60 * 48 }); // 48h old
    const corruptPayload = 'not-valid-json';

    await seedKey('@cinemeta_popular:movie:0', freshPayload);
    await seedKey('@cinemeta_popular:series:0', expiredPayload);
    await seedKey('@cinemeta_search:broken', corruptPayload);

    const stale = await collectStaleStorageKeys();
    expect(stale).toContain('@cinemeta_popular:series:0');
    expect(stale).toContain('@cinemeta_search:broken');
    expect(stale).not.toContain('@cinemeta_popular:movie:0');

    await cleanupStaleStorageKeys();
    expect(await AsyncStorage.getItem('@cinemeta_popular:movie:0')).toBe(freshPayload);
    expect(await AsyncStorage.getItem('@cinemeta_popular:series:0')).toBeNull();
    expect(await AsyncStorage.getItem('@cinemeta_search:broken')).toBeNull();
  });
});
