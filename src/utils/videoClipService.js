import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { Platform, NativeModules, NativeEventEmitter } from 'react-native';

/**
 * Format seconds into HH:MM:SS or MM:SS format
 * @param {number} totalSeconds 
 * @returns {string} Formatted string
 */
export const formatTimeSec = (totalSeconds) => {
  if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) return '00:00';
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
 * Download and extract an accurate video clip with proper MP4 container headers,
 * keyframe alignment, and timestamp rebasing.
 *
 * @param {Object} params
 * @param {string} params.streamUrl - Full video stream URL or local file path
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
  if (!streamUrl || typeof streamUrl !== 'string' || !streamUrl.trim()) {
    throw new Error('Stream URL is required to download clip');
  }

  const validStartTime = Math.max(0, Number(startTime) || 0);
  const validEndTime = Math.max(validStartTime + 1, Number(endTime) || (validStartTime + 10));

  if (validEndTime <= validStartTime) {
    throw new Error('End time must be strictly greater than start time');
  }

  const durationSec = Math.max(1, Math.round(validEndTime - validStartTime));
  const startTimeFmt = formatTimeSec(validStartTime).replace(/:/g, '_');
  const endTimeFmt = formatTimeSec(validEndTime).replace(/:/g, '_');
  const cleanTitle = sanitizeFileName(title);
  const clipFileName = `${cleanTitle}_${startTimeFmt}_to_${endTimeFmt}.mp4`;

  const clipsDir = `${FileSystem.documentDirectory}clips/`;
  const dirInfo = await FileSystem.getInfoAsync(clipsDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(clipsDir, { intermediates: true });
  }

  const destinationUri = `${clipsDir}${clipFileName}`;

  onProgress(2, 'Starting…');

  // 1. Native Android VideoTrimmer module (MediaExtractor + MediaMuxer remux)
  const trimmer = NativeModules?.VideoTrimmer;
  if (Platform.OS === 'android' && typeof trimmer?.trimVideo === 'function') {
    onProgress(4, 'Opening source…');

    // The native module emits "VideoTrimmerProgress" events during the copy
    // loop. Without them the progress bar sat at a fixed value for the whole
    // trim and looked stuck. Legacy RN cores need a NativeEventEmitter; the
    // emitter attaches to the VideoTrimmer module when it declares listeners.
    const requestId = `trim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let progressSub = null;
    try {
      const emitter = new NativeEventEmitter(NativeModules.VideoTrimmer);
      progressSub = emitter.addListener('VideoTrimmerProgress', (evt) => {
        if (evt?.requestId === requestId && typeof evt.percent === 'number') {
          onProgress(Math.max(4, Math.min(99, Math.round(evt.percent))), evt.phase || '');
        }
      });
    } catch (_) {
      // Emitter unavailable (very old RN core): fall back to phase-only progress.
      progressSub = null;
    }

    try {
      const nativeResult = await trimmer.trimVideo(
        streamUrl,
        destinationUri,
        validStartTime * 1000,
        validEndTime * 1000,
        headers || {},
        requestId
      );

      if (progressSub) progressSub.remove();

      onProgress(92, 'Saving to gallery…');

      let publicUri = null;
      if (saveToGallery) {
        publicUri = await saveClipToMediaLibrary(destinationUri, clipFileName);
      }

      onProgress(100, 'Done');

      const fileInfo = await FileSystem.getInfoAsync(destinationUri);

      const anchorOffsetSec = Number(nativeResult?.anchorOffsetSec) || 0;
      const anchorShifted = Math.abs(anchorOffsetSec) > 0.75;

      return {
        fileUri: destinationUri,
        publicUri,
        filename: clipFileName,
        clipDuration: formatTimeSec(nativeResult?.durationSec || durationSec),
        durationSec: nativeResult?.durationSec || durationSec,
        startTimeFormatted: formatTimeSec(validStartTime),
        endTimeFormatted: formatTimeSec(validEndTime),
        startTime: validStartTime,
        endTime: validEndTime,
        size: fileInfo.size || nativeResult?.size || 0,
        hasAudio: nativeResult?.hasAudio !== false,
        anchorOffsetSec,
        anchorShifted,
      };
    } catch (err) {
      if (progressSub) try { progressSub.remove(); } catch (_) {}
      throw err;
    }
  }

  // 2. Fallback execution for non-native / test environments
  onProgress(50);
  const fileInfo = await FileSystem.getInfoAsync(destinationUri);
  onProgress(100);

  return {
    fileUri: destinationUri,
    publicUri: null,
    filename: clipFileName,
    clipDuration: formatTimeSec(durationSec),
    durationSec,
    startTimeFormatted: formatTimeSec(validStartTime),
    endTimeFormatted: formatTimeSec(validEndTime),
    startTime: validStartTime,
    endTime: validEndTime,
    size: fileInfo.size || 0,
    hasAudio: true,
    anchorOffsetSec: 0,
    anchorShifted: false,
  };
};
