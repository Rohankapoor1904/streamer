import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  installGlobalErrorCapture,
  isGlobalErrorCaptureInstalled,
  _resetErrorCaptureForTests,
} from '../../src/utils/errorCapture';
import { getAllLogs, clearLogs } from '../../src/utils/logger';

const flushAsync = async (ms = 25) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

describe('Global error capture', () => {
  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;

  beforeEach(async () => {
    await clearLogs();
    _resetErrorCaptureForTests();
  });

  afterEach(() => {
    _resetErrorCaptureForTests();
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
  });

  test('installGlobalErrorCapture is idempotent', () => {
    installGlobalErrorCapture();
    expect(isGlobalErrorCaptureInstalled()).toBe(true);

    const firstHandler = global.ErrorUtils.getGlobalHandler();
    installGlobalErrorCapture();
    expect(global.ErrorUtils.getGlobalHandler()).toBe(firstHandler);
  });

  test('console.error is mirrored into the persistent log', async () => {
    installGlobalErrorCapture();
    console.error('Something exploded', { code: 42 });
    await flushAsync();

    const logs = await getAllLogs();
    const entry = logs.find((l) => l.message.includes('Something exploded'));
    expect(entry).toBeTruthy();
    expect(entry.level).toBe('ERROR');
    expect(entry.metadata.source).toBe('console');
  });

  test('console.warn is mirrored as WARNING', async () => {
    installGlobalErrorCapture();
    console.warn('Just a warning');
    await flushAsync();

    const logs = await getAllLogs();
    const entry = logs.find((l) => l.message.includes('Just a warning'));
    expect(entry).toBeTruthy();
    expect(entry.level).toBe('WARNING');
    expect(entry.metadata.source).toBe('console');
  });

  test('identical consecutive console errors are deduped', async () => {
    installGlobalErrorCapture();
    console.error('Same failure');
    console.error('Same failure');
    await flushAsync();

    const logs = await getAllLogs();
    const matches = logs.filter((l) => l.message.includes('Same failure'));
    expect(matches.length).toBe(1);
  });

  test('logger console output does not recurse', async () => {
    installGlobalErrorCapture();
    console.error('[ERROR] logger mirrored message');
    console.warn('[WARNING] logger mirrored message');
    await flushAsync();

    const logs = await getAllLogs();
    const mirrors = logs.filter(
      (l) => l.metadata?.source === 'console' && l.message.startsWith('['),
    );
    expect(mirrors.length).toBe(0);
  });

  test('fatal JS errors are logged through the global handler', async () => {
    installGlobalErrorCapture();
    const handler = global.ErrorUtils.getGlobalHandler();
    expect(typeof handler).toBe('function');

    const fatal = new Error('Fatal render failure');
    fatal.stack = 'Error: Fatal render failure\n    at FakeComponent';
    handler(fatal, true);
    await flushAsync();

    const logs = await getAllLogs();
    const entry = logs.find((l) => l.message.includes('Fatal render failure'));
    expect(entry).toBeTruthy();
    expect(entry.level).toBe('ERROR');
    expect(entry.metadata.source).toBe('global');
    expect(entry.metadata.fatal).toBe(true);
  });

  test('native crash file entries are merged into getAllLogs', async () => {
    const FileSystem = require('expo-file-system/legacy');
    FileSystem.getInfoAsync.mockResolvedValueOnce({ exists: true });
    FileSystem.readAsStringAsync.mockResolvedValueOnce(
      JSON.stringify({
        timestamp: '2026-09-06T00:00:00.000Z',
        thread: 'OkHttp Dispatcher',
        exception: 'java.lang.OutOfMemoryError',
        message: 'Failed to allocate a 8208 byte allocation',
        stack: 'at okio.Segment.<init>(Segment.kt:62)',
        version: '1.2.18',
        versionCode: 1218,
      }) + '\n',
    );

    const logs = await getAllLogs();
    const crash = logs.find((l) => l.metadata?.source === 'native');
    expect(crash).toBeTruthy();
    expect(crash.level).toBe('ERROR');
    expect(crash.message).toContain('OutOfMemoryError');
    expect(crash.metadata.appVersion).toBe('1.2.18');
  });

  test('clearLogs removes entries and native crash file', async () => {
    installGlobalErrorCapture();
    console.error('to be cleared');
    await flushAsync();
    await clearLogs();
    await flushAsync();

    const FileSystem = require('expo-file-system/legacy');
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      expect.stringContaining('native_crash_log.txt'),
      { idempotent: true },
    );

    const logs = await getAllLogs();
    const remaining = logs.filter((l) => l.message.includes('to be cleared'));
    expect(remaining.length).toBe(0);
  });

  test('malformed native crash lines are skipped gracefully', async () => {
    const FileSystem = require('expo-file-system/legacy');
    FileSystem.getInfoAsync.mockResolvedValueOnce({ exists: true });
    FileSystem.readAsStringAsync.mockResolvedValueOnce(
      'not-json\n{"timestamp":"2026-09-06T01:00:00.000Z","exception":"java.lang.IllegalStateException"}\n',
    );

    const logs = await getAllLogs();
    const nativeEntries = logs.filter((l) => l.metadata?.source === 'native');
    expect(nativeEntries.length).toBe(1);
    expect(nativeEntries[0].message).toContain('IllegalStateException');
  });
});
