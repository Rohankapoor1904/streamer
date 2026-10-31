import {
  reportCrash,
  setCrashReporter,
  getCrashReporter,
  getAllLogs,
  clearLogs,
  redactSensitiveData,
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

  test('redactSensitiveData redacts tokens, cookies, API keys, magnet links and signed URLs (Phase 6)', () => {
    const rawUrl = 'https://api.tmdb.org/3/search/movie?api_key=secret123456789&query=batman';
    const redactedUrl = redactSensitiveData(rawUrl);
    expect(redactedUrl).toContain('api_key=[REDACTED]');
    expect(redactedUrl).not.toContain('secret123456789');

    const magnet = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Test';
    expect(redactSensitiveData(magnet)).toBe('magnet:?[REDACTED]');

    const payload = {
      user: 'alice',
      token: 'jwt.token.secret123',
      cookie: 'session=abcdef123456',
      normalProp: 'visibleValue',
      nested: {
        apiKey: 'key_xyz987654321',
        url: 'https://cdn.example.com/stream.mp4?token=sig_98765',
      },
    };
    const cleaned = redactSensitiveData(payload);
    expect(cleaned.user).toBe('alice');
    expect(cleaned.normalProp).toBe('visibleValue');
    expect(cleaned.token).toBe('[REDACTED]');
    expect(cleaned.cookie).toBe('[REDACTED]');
    expect(cleaned.nested.apiKey).toBe('[REDACTED]');
    expect(cleaned.nested.url).toContain('token=[REDACTED]');
  });
});
