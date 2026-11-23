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
        '1.2.96'
    );
};

export const getAppVersionCode = () => {
    return (
        Constants?.expoConfig?.android?.versionCode ||
        Constants?.manifest?.android?.versionCode ||
        1296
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

        const response = await fetch(url, {
            method: 'GET',
            headers: {
                Accept: 'application/json',
                'User-Agent': `Streamer/${currentVer} (Android; ${abi})`,
            },
            signal: controller.signal,
        });
        clearTimeout(timeout);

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
        let fileSize = Number(data.file_size) || 0;

        if (data.files && typeof data.files === 'object') {
            const abiFile = data.files[abi] || data.files['universal'] || data.files['arm64-v8a'];
            if (abiFile) {
                // Prioritize primary direct server URL, fallback to abi-specific fallback_url
                downloadUrl = data.download_url || data.direct_download_url || abiFile.fallback_url || downloadUrl;
                fileSize = abiFile.size || fileSize;
            }
        }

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
            fileSize,
            abi: data.abi || abi,
            githubUrl: data.github_url || '',
        };
    } catch (err) {
        console.warn('[AppUpdateService] Check update error:', err?.message);
        return null;
    }
};

/**
 * Launch Android system package installer for the downloaded APK file
 */
export const installApk = async (localFileUri) => {
    if (Platform.OS !== 'android') return;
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

    const otaDir = `${FileSystem.cacheDirectory}ota/`;
    const dirInfo = await FileSystem.getInfoAsync(otaDir);
    if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(otaDir, { intermediates: true });
    }

    const targetVersion = updateInfo.version || 'latest';
    const localApkUri = `${otaDir}streamer_update_${targetVersion}_${updateInfo.abi || 'all'}.apk`;

    // Fast-path: check if file is already fully downloaded
    const existing = await FileSystem.getInfoAsync(localApkUri);
    if (existing.exists && existing.size > 0 && (!updateInfo.fileSize || Math.abs(existing.size - updateInfo.fileSize) < 1024)) {
        onProgress?.(1, existing.size, existing.size);
        await installApk(localApkUri);
        return localApkUri;
    }

    // Remove any incomplete stale file
    if (existing.exists) {
        await FileSystem.deleteAsync(localApkUri, { idempotent: true });
    }

    const downloadResumable = FileSystem.createDownloadResumable(
        updateInfo.downloadUrl,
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

    const result = await downloadResumable.downloadAsync();
    if (!result || !result.uri) {
        throw new Error('Download failed');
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
    installApk,
};
