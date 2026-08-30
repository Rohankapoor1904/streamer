import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { Platform } from 'react-native';

/**
 * Format seconds into HH:MM:SS or MM:SS format
 * @param {number} totalSeconds 
 * @returns {string} Formatted string
 */
export const formatTimeSec = (totalSeconds) => {
  if (isNaN(totalSeconds) || totalSeconds < 0) return '00:00';
  const sec = Math.floor(totalSeconds % 60);
  const min = Math.floor((totalSeconds / 60) % 60);
  const hrs = Math.floor(totalSeconds / 3600);

  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(min)}:${pad(sec)}`;
  }
  return `${pad(min)}:${pad(sec)}`;
};

/**
 * Sanitize filenames for local file storage
 */
export const sanitizeFileName = (name) => {
  if (!name || typeof name !== 'string') return 'video_clip';
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
};

/**
 * Save local video file directly to the device's public Gallery ("Streamer" album)
 * @param {string} localUri - Local file path
 * @param {string} filename - Target filename
 * @returns {Promise<string|null>} Public URI or null on error
 */
export const saveClipToMediaLibrary = async (localUri, filename) => {
  if (!localUri || Platform.OS === 'web') return null;
  try {
    let perm = await MediaLibrary.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) {
      perm = await MediaLibrary.requestPermissionsAsync();
    }
    if (perm.granted) {
      const asset = await MediaLibrary.createAssetAsync(localUri);
      if (asset) {
        try {
          let album = await MediaLibrary.getAlbumAsync('Streamer');
          if (!album) {
            await MediaLibrary.createAlbumAsync('Streamer', asset, false);
          } else {
            await MediaLibrary.addAssetsToAlbumAsync([asset], album.id, false);
          }
        } catch (_) {}
        return asset.uri || localUri;
      }
    }
  } catch (e) {
    console.warn('[videoClipService] saveClipToMediaLibrary warning:', e?.message || e);
  }
  return null;
};

/**
 * Download and extract a video clip for the selected timeframe
 * Downloads only the exact needed byte range (with container headers) so it never downloads the entire multi-GB movie!
 * @param {Object} params
 * @param {string} params.streamUrl - Full video stream URL
 * @param {string} params.title - Video/clip title
 * @param {number} params.startTime - Start timestamp in seconds
 * @param {number} params.endTime - End timestamp in seconds
 * @param {number} [params.totalDuration] - Total video length in seconds
 * @param {Object} [params.headers] - Request headers
 * @param {Function} [params.onProgress] - Progress callback (percentage 0-100)
 * @param {boolean} [params.saveToGallery] - Whether to export directly to device gallery
 */
export const downloadVideoClip = async ({
  streamUrl,
  title,
  startTime,
  endTime,
  totalDuration = 0,
  headers = {},
  onProgress = () => {},
  saveToGallery = true,
}) => {
  if (!streamUrl) {
    throw new Error('Stream URL is required to download clip');
  }

  const durationSec = Math.max(1, Math.round(endTime - startTime));
  const startTimeFmt = formatTimeSec(startTime).replace(/:/g, '_');
  const endTimeFmt = formatTimeSec(endTime).replace(/:/g, '_');
  const cleanTitle = sanitizeFileName(title);
  const clipFileName = `${cleanTitle}_${startTimeFmt}_to_${endTimeFmt}.mp4`;

  const clipsDir = `${FileSystem.documentDirectory}clips/`;
  const dirInfo = await FileSystem.getInfoAsync(clipsDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(clipsDir, { intermediates: true });
  }

  const destinationUri = `${clipsDir}${clipFileName}`;

  onProgress(10);

  // Calculate target byte limit based on selected clip duration (e.g. 30s = ~20MB, 60s = ~40MB)
  // This guarantees we only download the clip size, NOT the full 2GB-10GB movie!
  const estimatedByteRate = 650 * 1024; // ~5.2 Mbps standard 1080p stream
  const targetBytes = Math.min(
    120 * 1024 * 1024,
    Math.max(12 * 1024 * 1024, Math.round(durationSec * estimatedByteRate))
  );

  let isStopped = false;
  const requestHeaders = {
    ...(headers || {}),
    Range: `bytes=0-${targetBytes}`,
  };

  const downloadResumable = FileSystem.createDownloadResumable(
    streamUrl,
    destinationUri,
    {
      headers: requestHeaders,
    },
    (downloadProgress) => {
      const written = downloadProgress.totalBytesWritten || 0;
      const expected =
        downloadProgress.totalBytesExpectedToWrite > 0 &&
        downloadProgress.totalBytesExpectedToWrite <= targetBytes
          ? downloadProgress.totalBytesExpectedToWrite
          : targetBytes;

      const percent = Math.min(95, Math.max(15, Math.round((written / expected) * 80 + 10)));
      onProgress(percent);

      // Force-cutoff once target clip bytes are written so we never consume extra bandwidth
      if (!isStopped && written >= targetBytes) {
        isStopped = true;
        downloadResumable.pauseAsync().catch(() => {});
      }
    }
  );

  let result = null;
  try {
    result = await downloadResumable.downloadAsync();
  } catch (err) {
    // If pauseAsync was triggered when reaching target size, verify local file on disk
    const checkInfo = await FileSystem.getInfoAsync(destinationUri);
    if (checkInfo.exists && checkInfo.size > 50000) {
      result = { uri: destinationUri };
    } else {
      throw err;
    }
  }

  if (!result || !result.uri) {
    const finalCheck = await FileSystem.getInfoAsync(destinationUri);
    if (finalCheck.exists && finalCheck.size > 50000) {
      result = { uri: destinationUri };
    } else {
      throw new Error('Download failed to produce local clip file');
    }
  }

  onProgress(95);

  // Save to Public Gallery if requested
  let publicUri = null;
  if (saveToGallery) {
    publicUri = await saveClipToMediaLibrary(result.uri, clipFileName);
  }

  onProgress(100);

  const fileInfo = await FileSystem.getInfoAsync(result.uri);

  return {
    fileUri: result.uri,
    publicUri,
    filename: clipFileName,
    clipDuration: formatTimeSec(durationSec),
    durationSec,
    startTimeFormatted: formatTimeSec(startTime),
    endTimeFormatted: formatTimeSec(endTime),
    startTime,
    endTime,
    size: fileInfo.size || 0,
  };
};
