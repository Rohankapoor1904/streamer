import fs from 'fs';
import path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    resolvePlayableUrl as sharedResolvePlayableUrl,
    parseGatewayTarget,
    buildGatewayTorrentUrl,
    extractStreamSpecs,
    checkGatewayReachable,
    GATEWAY_HOST_KEY,
    EMBEDDED_GATEWAY_TARGET,
    LOOPBACK_HOST_PATTERN,
} from '../../src/utils/streamPlayback';
import { resolvePlayableUrl as canonicalResolvePlayableUrl } from '../../src/screens/player/playerHelpers';
import {
    TMDB_API_KEY,
    TMDB_API_KEY_STORAGE_KEY,
    clearCustomTmdbApiKey,
    getTmdbApiKey,
    hydrateTmdbApiKey,
    isTmdbConfigured,
    setCustomTmdbApiKey,
    subscribeTmdbApiKey,
} from '../../src/config/tmdb';

const SRC_DIR = path.resolve(__dirname, '../../src');
const readSrc = (relPath) => fs.readFileSync(path.join(SRC_DIR, relPath), 'utf8');

describe('Shared gateway/stream helpers (deduplicated)', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
    });

    test('streamPlayback re-exports the canonical, unit-tested resolver', () => {
        expect(sharedResolvePlayableUrl).toBe(canonicalResolvePlayableUrl);
        expect(EMBEDDED_GATEWAY_TARGET).toBe('127.0.0.1:3045');
        expect(LOOPBACK_HOST_PATTERN.test('127.0.0.1')).toBe(true);
        expect(LOOPBACK_HOST_PATTERN.test('example.com')).toBe(false);
    });

    test('resolver applies an explicit gateway port consistently (no drift)', async () => {
        const raw = 'http://127.0.0.1:3045/api/stream?infoHash=abcdef0123456789abcdef0123456789abcdef01';

        await AsyncStorage.setItem(GATEWAY_HOST_KEY, '127.0.0.1:3045');
        await expect(sharedResolvePlayableUrl(raw)).resolves.toBe(raw);

        await AsyncStorage.removeItem(GATEWAY_HOST_KEY);
        await expect(sharedResolvePlayableUrl(raw)).resolves.toBe(raw);

        await AsyncStorage.setItem(GATEWAY_HOST_KEY, '192.168.1.5:8080');
        await expect(sharedResolvePlayableUrl(raw)).resolves.toBe(
            'http://192.168.1.5:8080/api/stream?infoHash=abcdef0123456789abcdef0123456789abcdef01',
        );
    });

    test('parseGatewayTarget defaults the port and supports IPv6', () => {
        expect(parseGatewayTarget('192.168.1.5')).toEqual({ host: '192.168.1.5', port: 3045 });
        expect(parseGatewayTarget('http://[::1]:3045')).toEqual({ host: '[::1]', port: 3045 });
        expect(parseGatewayTarget('')).toBeNull();
        expect(parseGatewayTarget(null)).toBeNull();
    });

    test('buildGatewayTorrentUrl brackets IPv6 hosts', () => {
        expect(buildGatewayTorrentUrl({ host: '::1', port: 3045 }, 'abc', 0)).toBe(
            'http://[::1]:3045/api/stream?infoHash=abc&fileIdx=0',
        );
    });

    test('extractStreamSpecs is shared and handles junk input', () => {
        expect(extractStreamSpecs('Movie 2160p HEVC HDR10 DDP5.1')).toEqual(
            expect.arrayContaining(['HEVC', 'HDR', '5.1 Audio']),
        );
        expect(extractStreamSpecs('')).toEqual([]);
        expect(extractStreamSpecs(null)).toEqual([]);
        expect(extractStreamSpecs(undefined)).toEqual([]);
    });

    test('checkGatewayReachable returns false instead of throwing', async () => {
        const prevFetch = global.fetch;
        global.fetch = jest.fn().mockRejectedValue(new Error('boom'));
        try {
            await expect(checkGatewayReachable('127.0.0.1', 3045)).resolves.toBe(false);
        } finally {
            global.fetch = prevFetch;
        }
    });

    test('screens import the shared helpers instead of redefining them', () => {
        const streamList = readSrc('screens/StreamListScreen.js');
        const inline = readSrc('components/InlineStreamList.js');
        for (const name of ['resolvePlayableUrl', 'parseGatewayTarget', 'buildGatewayTorrentUrl', 'extractStreamSpecs']) {
            expect(streamList).not.toContain(`const ${name} =`);
            expect(inline).not.toContain(`const ${name} =`);
        }
        expect(streamList).toContain("from '../utils/streamPlayback'");
        expect(inline).toContain("from '../utils/streamPlayback'");
    });
});

describe('TMDB key is not hardcoded', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
        await clearCustomTmdbApiKey();
    });

    test('config is env-driven and contains no embedded key literal', () => {
        const src = readSrc('config/tmdb.js');
        expect(src).toContain('EXPO_PUBLIC_TMDB_API_KEY');
        // No 32-hex TMDB key literal may be committed as a fallback.
        expect(src).not.toMatch(/['"][0-9a-f]{32}['"]/i);
        expect(typeof TMDB_API_KEY).toBe('string');
    });

    test('custom TMDB API key persists, overrides env key, notifies subscribers, and clears cleanly', async () => {
        const listener = jest.fn();
        const unsubscribe = subscribeTmdbApiKey(listener);
        try {
            await setCustomTmdbApiKey('  my_custom_tmdb_v3_key  ');
            expect(getTmdbApiKey()).toBe('my_custom_tmdb_v3_key');
            expect(isTmdbConfigured()).toBe(true);
            await expect(AsyncStorage.getItem(TMDB_API_KEY_STORAGE_KEY)).resolves.toBe('my_custom_tmdb_v3_key');
            expect(listener).toHaveBeenCalledWith(expect.any(Number), 'my_custom_tmdb_v3_key');

            await clearCustomTmdbApiKey();
            expect(getTmdbApiKey()).toBe(TMDB_API_KEY);
            await expect(AsyncStorage.getItem(TMDB_API_KEY_STORAGE_KEY)).resolves.toBeNull();

            await AsyncStorage.setItem(TMDB_API_KEY_STORAGE_KEY, 'hydrated_key_123');
            await hydrateTmdbApiKey();
            expect(getTmdbApiKey()).toBe('hydrated_key_123');
        } finally {
            unsubscribe();
            await clearCustomTmdbApiKey();
        }
    });
});

describe('Storage corruption resilience', () => {
    test('ExtensionManager guards each provider-state JSON.parse', () => {
        const src = readSrc('utils/ExtensionManager.js');
        expect(src).toContain('AsyncStorage.removeItem(ACTIVE_SOURCE_KEY)');
        expect(src).toContain('AsyncStorage.removeItem(DISABLED_PROVIDERS_KEY)');
        expect(src).toContain('AsyncStorage.removeItem(PROVIDERS_KEY)');
        expect(src).toContain('Array.isArray(rawParsed)');
        expect(src).toContain('Array.isArray(parsedDisabled)');
    });
});

describe('WAF cookie poll resilience', () => {
    test('poll has an in-flight guard and swallows read errors', () => {
        const src = readSrc('components/WafWebViewDialog.js');
        expect(src).toContain('let polling = false;');
        expect(src).toContain('if (cancelled || polling || settledRef.current');
        expect(src).toContain('} finally {');
    });
});

describe('ProviderManager in-process execution is gated', () => {
    test('untrusted providers cannot fall back to in-process execution', () => {
        const src = readSrc('utils/ProviderManager.js');
        expect(src).toContain('static allowUntrustedInProcess = false;');
        expect(src).toContain('isTrustedInProcessSource');
        expect(src).toContain('UNTRUSTED_INPROCESS_BLOCKED');
    });
});
