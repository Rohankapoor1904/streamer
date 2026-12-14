import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';

let IntentLauncher = null;
try {
    IntentLauncher = require('expo-intent-launcher');
} catch (_) {}

/**
 * AppUpdateService
 * Connects to the Glacierhosting bot server using Cherrygram-parity OTA endpoints:
 *   GET https://1e4fecb5.glacierhosting.org/api/cherrygram/update/check?version=...&version_code=...&abi=...
 *
 * Provides:
 *   - Automatic device ABI detection (arm64-v8a, armeabi-v7a, universal, x86_64)
 *   - Semantic and integer version code comparison
 *   - Background resumable APK download with live byte progress
 *   - Android FileProvider package install intent execution
 */

export const BOT_SERVER_UPDATE_CHECK_URL = 'https://1e4fecb5.glacierhosting.org/api/streamer/update/check';
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour check throttle
const LAST_CHECK_KEY = '@adm_last_app_update_check_v1';

/**
 * Security: update APKs must come over HTTPS. Android also refuses to install
 * an update signed with a different key than the installed app, but we still
 * reject cleartext/garbled URLs and verify size + checksum when provided.
 */
export const isSafeUpdateUrl = (url) => {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || !/^https:\/\//i.test(trimmed) || /\s/.test(trimmed)) return false;
    // Parse manually instead of `new URL()`: React Native's URL polyfill
    // does not implement every getter consistently across versions.
    const rest = trimmed.slice(8);
    const sepIdx = rest.search(/[/?#]/);
    const authority = sepIdx === -1 ? rest : rest.slice(0, sepIdx);
    if (!authority || authority.includes('@') || authority.startsWith(':')) return false;
    const host = authority.toLowerCase().replace(/:\d+$/, '');
    const pathPart = sepIdx === -1 ? '/' : rest.slice(sepIdx);
    const pathOnly = pathPart.split(/[?#]/)[0];
    // Reject dot-segments, backslashes, or encoded dot traversal in path.
    if (/(?:^|\/|\\)\.\.?(?:\/|\\|$)|%2e/i.test(pathOnly) || pathOnly.includes('\\')) {
        return false;
    }
    return UPDATE_HOST_RULES.some((rule) => (
        (host === rule.host || (rule.subdomains && host.endsWith(`.${rule.host}`)))
        && (!rule.pathPrefix || pathOnly.toLowerCase().startsWith(rule.pathPrefix))
    ));
};

// Only these hosts may serve update APKs. A tampered update-check response
// can therefore not redirect users to an arbitrary third-party APK.
export const UPDATE_HOST_RULES = [
    { host: '1e4fecb5.glacierhosting.org' },
    { host: 'github.com', pathPrefix: '/rohankapoor1904/streamer-releases/' },
    { host: 'objects.githubusercontent.com' },
    { host: 'release-assets.githubusercontent.com' },
];

/**
 * The bot server's top-level `download_url` is hard-coded to `abi=arm64-v8a`.
 * Rewrite the abi query param so 32-bit / x86 devices get their own APK.
 */
export const withAbiParam = (url, abi) => {
    if (!url || !abi) return url;
    if (!/[?&]abi=[^&#]*/i.test(url)) return url;
    return url.replace(/([?&]abi=)[^&#]*/i, `$1${encodeURIComponent(abi)}`);
};

const normalizeHex = (value) => {
    const hex = String(value || '').trim().toLowerCase();
    return /^[a-f0-9]{32,128}$/.test(hex) ? hex : '';
};

// Size tolerance for the downloaded APK vs the server-advertised size.
const SIZE_TOLERANCE_BYTES = 1024;

export class UpdateVerificationError extends Error {
    constructor(message) {
        super(message);
        // defineProperty works even where Error.prototype is frozen.
        Object.defineProperty(this, 'name', { value: 'UpdateVerificationError', configurable: true, writable: true });
        this.code = 'UPDATE_VERIFICATION_FAILED';
    }
}

/**
 * Detect runtime device CPU ABI for targeted APK downloads
 */
export const getDeviceAbi = () => {
    try {
        const supportedAbis = Platform.constants?.SupportedABIs || [];
        if (Array.isArray(supportedAbis) && supportedAbis.length > 0) {
            if (supportedAbis.includes('arm64-v8a')) return 'arm64-v8a';
            if (supportedAbis.includes('armeabi-v7a')) return 'armeabi-v7a';
            if (supportedAbis.includes('x86_64')) return 'x86_64';
            if (supportedAbis.includes('x86')) return 'x86';
        }
    } catch (_) {}
    return 'arm64-v8a';
};

/**
 * Get current application version and versionCode
 */
export const getAppVersion = () => {
    return (
        Constants?.expoConfig?.version ||
        Constants?.manifest2?.extra?.expoClient?.version ||
        Constants?.manifest?.version ||
        '1.3.03'
    );
};

export const getAppVersionCode = () => {
    return (
        Constants?.expoConfig?.android?.versionCode ||
        Constants?.manifest?.android?.versionCode ||
        1303
    );
};

/**
 * Compare version strings semantically
 */
export const isVersionNewer = (currentVersion, remoteVersion) => {
    if (!remoteVersion) return false;
    if (!currentVersion) return true;
    const currentParts = String(currentVersion).split('.').map(n => parseInt(n, 10) || 0);
    const remoteParts = String(remoteVersion).split('.').map(n => parseInt(n, 10) || 0);
    const len = Math.max(currentParts.length, remoteParts.length);
    for (let i = 0; i < len; i++) {
        const v1 = currentParts[i] || 0;
        const v2 = remoteParts[i] || 0;
        if (v2 > v1) return true;
        if (v2 < v1) return false;
    }
    return false;
};

/**
 * Check if a newer version is available from the bot server
 */
export const checkForAppUpdates = async ({ force = false } = {}) => {
    if (Platform.OS !== 'android' && process.env.NODE_ENV !== 'test') return null;

    try {
        const now = Date.now();
        if (!force) {
            const lastCheck = await AsyncStorage.getItem(LAST_CHECK_KEY);
            if (lastCheck && now - Number(lastCheck) < UPDATE_CHECK_INTERVAL_MS) {
                return null;
            }
        }

        const currentVer = getAppVersion();
        const currentCode = getAppVersionCode();
        const abi = getDeviceAbi();

        const url = `${BOT_SERVER_UPDATE_CHECK_URL}?version=${encodeURIComponent(currentVer)}&version_code=${currentCode}&abi=${encodeURIComponent(abi)}`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);

        let response;
        try {
            response = await fetch(url, {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'User-Agent': `Streamer/${currentVer} (Android; ${abi})`,
                },
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timeout);
        }

        await AsyncStorage.setItem(LAST_CHECK_KEY, String(now));

        if (!response.ok) {
            return null;
        }

        const data = await response.json();
        if (!data || typeof data !== 'object') return null;

        const remoteVersion = data.version || '';
        const remoteVersionCode = Number(data.version_code) || 0;
        const isUpdateAvailableFlag = Boolean(data.update_available);

        const isNewVer = isVersionNewer(currentVer, remoteVersion);
        const isNewCode = remoteVersionCode > 0 && remoteVersionCode > currentCode;

        // Determine if genuinely newer
        const hasUpdate = (isUpdateAvailableFlag || force) && (isNewCode || isNewVer);
        if (!hasUpdate) {
            return null;
        }

        // Extract targeted or fallback APK download URL
        let downloadUrl = data.download_url || data.direct_download_url || '';
        let fallbackUrl = '';
        let fileSize = Number(data.file_size) || 0;
        let md5 = normalizeHex(data.md5);
        let sha256 = normalizeHex(data.sha256);
        let resolvedAbi = abi;

        if (data.files && typeof data.files === 'object') {
            // Never hand a 32-bit device the arm64 APK: only fall back to universal.
            resolvedAbi = data.files[abi] ? abi : (data.files.universal ? 'universal' : null);
            const abiFile = resolvedAbi ? data.files[resolvedAbi] : null;
            if (!abiFile) {
                console.warn(`[AppUpdateService] No compatible APK for device ABI "${abi}"`);
                return null;
            }
            // Prioritize primary direct server URL, fallback to abi-specific fallback_url
            downloadUrl = withAbiParam(data.download_url || data.direct_download_url, resolvedAbi)
                || abiFile.fallback_url || '';
            fallbackUrl = abiFile.fallback_url && abiFile.fallback_url !== downloadUrl ? abiFile.fallback_url : '';
            fileSize = abiFile.size || fileSize;
            md5 = normalizeHex(abiFile.md5) || md5;
            sha256 = normalizeHex(abiFile.sha256) || sha256;
        }

        if (!isSafeUpdateUrl(downloadUrl)) {
            if (isSafeUpdateUrl(fallbackUrl)) {
                downloadUrl = fallbackUrl;
                fallbackUrl = '';
            } else {
                console.warn('[AppUpdateService] Ignoring update with untrusted or non-HTTPS download URL');
                return null;
            }
        }
        if (fallbackUrl && !isSafeUpdateUrl(fallbackUrl)) fallbackUrl = '';

        return {
            hasUpdate: true,
            version: remoteVersion,
            versionCode: remoteVersionCode,
            minVersion: data.min_version || '',
            canNotSkip: Boolean(data.can_not_skip),
            title: data.title || `Streamer ${remoteVersion}`,
            changelog: data.changelog || '',
            releaseDate: data.release_date || '',
            downloadUrl,
            fallbackUrl,
            fileSize,
            md5,
            sha256,
            abi: resolvedAbi || data.abi || abi,
            githubUrl: data.github_url || '',
        };
    } catch (err) {
        console.warn('[AppUpdateService] Check update error:', err?.message);
        return null;
    }
};

/**
 * Verify a downloaded APK against the advertised size and MD5 checksum.
 * Deletes the file and throws UpdateVerificationError on mismatch.
 */
export const verifyDownloadedApk = async (localFileUri, updateInfo = {}) => {
    const expectedMd5 = normalizeHex(updateInfo.md5);
    const info = await FileSystem.getInfoAsync(localFileUri, expectedMd5 ? { md5: true } : {});
    const fail = async (reason) => {
        try { await FileSystem.deleteAsync(localFileUri, { idempotent: true }); } catch (_) {}
        throw new UpdateVerificationError(reason);
    };
    if (!info || !info.exists) {
        await fail('Downloaded update file is missing');
    }
    const expectedSize = Number(updateInfo.fileSize) || 0;
    if (expectedSize > 0 && Math.abs((info.size || 0) - expectedSize) > SIZE_TOLERANCE_BYTES) {
        await fail(`Update size mismatch (expected ${expectedSize}, got ${info.size || 0})`);
    }
    if (expectedMd5 && String(info.md5 || '').toLowerCase() !== expectedMd5) {
        await fail('Update checksum (MD5) mismatch — file may be corrupted or tampered');
    }
    if (!expectedMd5) {
        console.warn('[AppUpdateService] Update server sent no verifiable MD5 checksum; relying on size + Android signature check');
    }
    return true;
};

/**
 * Launch Android system package installer for the downloaded APK file
 */
export const installApk = async (localFileUri) => {
    if (Platform.OS !== 'android') return;
    if (!IntentLauncher || typeof IntentLauncher.startActivityAsync !== 'function') {
        throw new Error('Android installer module (expo-intent-launcher) is unavailable');
    }
    try {
        const contentUri = await FileSystem.getContentUriAsync(localFileUri);
        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
            data: contentUri,
            flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
            type: 'application/vnd.android.package-archive',
        });
    } catch (err) {
        console.error('[AppUpdateService] installApk failed:', err);
        throw err;
    }
};

/**
 * Downloads the update APK into local cache and launches installation
 */
export const downloadAndInstallUpdate = async (updateInfo, onProgress) => {
    if (!updateInfo || !updateInfo.downloadUrl) {
        throw new Error('Missing download URL');
    }
    if (!isSafeUpdateUrl(updateInfo.downloadUrl)) {
        throw new UpdateVerificationError('Refusing to download update over a non-HTTPS URL');
    }

    const otaDir = `${FileSystem.cacheDirectory}ota/`;
    const dirInfo = await FileSystem.getInfoAsync(otaDir);
    if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(otaDir, { intermediates: true });
    }

    const sanitizePathSegment = (val, fallback) => {
        const clean = String(val || '').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').replace(/^\.+|\.+$/g, '');
        return clean && clean !== '.' && clean !== '..' ? clean : fallback;
    };
    const targetVersion = sanitizePathSegment(updateInfo.version, 'latest');
    const safeAbi = sanitizePathSegment(updateInfo.abi, 'all');
    const localApkUri = `${otaDir}streamer_update_${targetVersion}_${safeAbi}.apk`;

    // Fast-path: check if file is already fully downloaded
    const existing = await FileSystem.getInfoAsync(localApkUri);
    if (existing.exists && updateInfo.fileSize > 0 && Math.abs(existing.size - updateInfo.fileSize) < 1024) {
        await verifyDownloadedApk(localApkUri, updateInfo);
        onProgress?.(1, existing.size, existing.size);
        await installApk(localApkUri);
        return localApkUri;
    }

    // Remove any incomplete stale file
    if (existing.exists) {
        await FileSystem.deleteAsync(localApkUri, { idempotent: true });
    }

    const downloadFrom = async (url) => {
        const downloadResumable = FileSystem.createDownloadResumable(
            url,
            localApkUri,
            {},
            (downloadProgress) => {
                const total = downloadProgress.totalBytesExpectedToWrite > 0
                    ? downloadProgress.totalBytesExpectedToWrite
                    : (updateInfo.fileSize || 0);
                const written = downloadProgress.totalBytesWritten;
                const progress = total > 0 ? Math.min(1, written / total) : 0;
                onProgress?.(progress, written, total);
            }
        );
        const res = await downloadResumable.downloadAsync();
        if (!res || !res.uri) throw new Error('Download failed');
        if (typeof res.status === 'number' && (res.status < 200 || res.status >= 300)) {
            try { await FileSystem.deleteAsync(localApkUri, { idempotent: true }); } catch (_) {}
            throw new Error(`Download failed with HTTP ${res.status}`);
        }
        await verifyDownloadedApk(res.uri, updateInfo);
        return res;
    };

    let result;
    try {
        result = await downloadFrom(updateInfo.downloadUrl);
    } catch (primaryErr) {
        // The bot server skips APKs >95 MB (Cloudflare limit) — retry the
        // GitHub Releases copy for this ABI before giving up.
        if (!updateInfo.fallbackUrl || !isSafeUpdateUrl(updateInfo.fallbackUrl)) throw primaryErr;
        console.warn('[AppUpdateService] Primary update download failed, trying GitHub fallback:', primaryErr?.message);
        result = await downloadFrom(updateInfo.fallbackUrl);
    }

    onProgress?.(1, updateInfo.fileSize || 0, updateInfo.fileSize || 0);
    await installApk(result.uri);
    return result.uri;
};

export default {
    getDeviceAbi,
    getAppVersion,
    getAppVersionCode,
    isVersionNewer,
    checkForAppUpdates,
    downloadAndInstallUpdate,
    verifyDownloadedApk,
    isSafeUpdateUrl,
    installApk,
};
