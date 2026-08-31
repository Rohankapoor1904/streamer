import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  reportCrash,
  setCrashReporter,
  getCrashReporter,
  logError,
  getAllLogs,
  clearLogs,
} from '../../src/utils/logger';

describe('Logger & Crash Reporting Service', () => {
  beforeEach(async () => {
    await clearLogs();
    setCrashReporter(null);
    delete global.Sentry;
    delete global.crashlytics;
  });

  afterEach(() => {
    setCrashReporter(null);
    delete global.Sentry;
    delete global.crashlytics;
  });

  test('setCrashReporter registers custom crash reporter', () => {
    const dummyReporter = jest.fn();
    setCrashReporter(dummyReporter);
    expect(getCrashReporter()).toBe(dummyReporter);

    setCrashReporter(null);
    expect(getCrashReporter()).toBeNull();
  });

  test('reportCrash logs to AsyncStorage in development mode (__DEV__ = true)', async () => {
    const origDev = global.__DEV__;
    global.__DEV__ = true;

    const error = new Error('Dev test error');
    const customReporter = jest.fn();
    setCrashReporter(customReporter);

    await reportCrash(error, { extraKey: 'devValue' });

    const logs = await getAllLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].message).toBe('Dev test error');
    expect(logs[0].metadata.extraKey).toBe('devValue');

    // Should NOT call external crash reporter in __DEV__ mode
    expect(customReporter).not.toHaveBeenCalled();

    global.__DEV__ = origDev;
  });

  test('reportCrash forwards to custom crash reporter in production mode (__DEV__ = false)', async () => {
    const origDev = global.__DEV__;
    global.__DEV__ = false;

    const error = new Error('Prod test error');
    const customReporter = jest.fn();
    setCrashReporter(customReporter);

    await reportCrash(error, { env: 'production' });

    const logs = await getAllLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].message).toBe('Prod test error');

    expect(customReporter).toHaveBeenCalledTimes(1);
    expect(customReporter).toHaveBeenCalledWith(error, { env: 'production' });

    global.__DEV__ = origDev;
  });

  test('reportCrash forwards to global.Sentry in production mode if available', async () => {
    const origDev = global.__DEV__;
    global.__DEV__ = false;

    const mockCaptureException = jest.fn();
    global.Sentry = { captureException: mockCaptureException };

    const error = new Error('Sentry error test');
    await reportCrash(error, { scope: 'unit-test' });

    expect(mockCaptureException).toHaveBeenCalledWith(error, { extra: { scope: 'unit-test' } });

    global.__DEV__ = origDev;
  });

  test('reportCrash forwards to global.crashlytics in production mode if available', async () => {
    const origDev = global.__DEV__;
    global.__DEV__ = false;

    const mockLog = jest.fn();
    const mockRecordError = jest.fn();
    global.crashlytics = () => ({
      log: mockLog,
      recordError: mockRecordError,
    });

    const error = new Error('Crashlytics error test');
    await reportCrash(error, { feature: 'player' });

    expect(mockLog).toHaveBeenCalledWith(JSON.stringify({ feature: 'player' }));
    expect(mockRecordError).toHaveBeenCalledWith(error);

    global.__DEV__ = origDev;
  });

  test('reportCrash handles string errors gracefully', async () => {
    const origDev = global.__DEV__;
    global.__DEV__ = true;

    await reportCrash('String error message', { param: 1 });

    const logs = await getAllLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].message).toBe('String error message');

    global.__DEV__ = origDev;
  });
});
