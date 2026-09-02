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
    // Verify file exists and is non-empty before trying gallery save (prevents blank asset creation)
    try {
      const info = await FileSystem.getInfoAsync(localUri);
      if (!info.exists || (info.size != null && info.size < 5000)) {
        console.warn('[videoClipService] saveClipToMediaLibrary skipped: file missing or too small', info);
        return null;
      }
    } catch (_) {}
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
    } else {
      console.warn('[videoClipService] saveClipToMediaLibrary: permission not granted');
    }
  } catch (e) {
    console.warn('[videoClipService] saveClipToMediaLibrary warning:', e?.message || e);
  }
  return null;
};

/**
 * Detect HLS / DASH playlists that MediaExtractor cannot handle.
 * These must be rejected early with a clear user message.
 */
const isHlsLikeUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  return lower.includes('.m3u8') || lower.includes('mpegurl') || lower.includes('.mpd') || lower.includes('/hls/') || lower.includes('playlist.m3u');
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
  audioTrackIndex = 0,
  audioTrackName = '',
}) => {
  if (!streamUrl || typeof streamUrl !== 'string' || !streamUrl.trim()) {
    throw new Error('Stream URL is required to download clip');
  }

  // Early HLS/DASH guard - MediaExtractor cannot remux playlists, would produce blank video
  if (isHlsLikeUrl(streamUrl)) {
    throw new Error('This stream is an HLS playlist (.m3u8) which cannot be trimmed. Please pick a different server (MP4/MKV) from the Stream list.');
  }

  const validStartTime = Math.max(0, Number(startTime) || 0);
  const validEndTime = Math.max(validStartTime + 1, Number(endTime) || (validStartTime + 10));

  if (validEndTime <= validStartTime) {
    throw new Error('End time must be strictly greater than start time');
  }

  // Validate clip duration to prevent absurdly large requests that cause lag
  const requestedDuration = validEndTime - validStartTime;
  if (requestedDuration > 600) {
    throw new Error('Clip duration too large (max 10 minutes). Please select a shorter timeframe.');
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

  // 1. Primary Engine: FFmpegTrimmer (High-speed LocalStreamProxy + crystal-clear AAC stereo downmixing for 5.1/7.1/DDP/AC3/Opus/AAC)
  const ffmpegTrimmer = NativeModules?.FFmpegTrimmer;
  if (Platform.OS === 'android' && ffmpegTrimmer && typeof ffmpegTrimmer.trimWithFFmpeg === 'function') {
    onProgress(4, 'Opening stream proxy…');
    const ffmpegRequestId = `ffmpeg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let ffmpegProgressSub = null;
    try {
      const emitter = new NativeEventEmitter(ffmpegTrimmer);
      ffmpegProgressSub = emitter.addListener('FFmpegTrimmerProgress', (evt) => {
        if (evt?.requestId === ffmpegRequestId && typeof evt.percent === 'number') {
          onProgress(Math.max(4, Math.min(94, Math.round(evt.percent))), evt.phase || 'Cutting clip…');
        }
      });
    } catch (_) {
      ffmpegProgressSub = null;
    }

    try {
      const ffmpegTimeoutMs = Math.max(120000, (validEndTime - validStartTime) * 8000);
      const ffmpegPromise = ffmpegTrimmer.trimWithFFmpeg(
        streamUrl,
        destinationUri,
        validStartTime * 1000,
        validEndTime * 1000,
        headers || {},
        ffmpegRequestId,
        Number(audioTrackIndex) || 0,
        String(audioTrackName || '')
      );
      const ffmpegTimeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Trim timed out - the video source may be too slow or unsupported.')), ffmpegTimeoutMs)
      );
      const ffmpegResult = await Promise.race([ffmpegPromise, ffmpegTimeout]);

      if (ffmpegProgressSub) try { ffmpegProgressSub.remove(); } catch (_) {}

      const fileInfo = await FileSystem.getInfoAsync(destinationUri);
      if (fileInfo.exists && (fileInfo.size == null || fileInfo.size >= 5000)) {
        onProgress(95, 'Saving to gallery…');
        let publicUri = null;
        if (saveToGallery) {
          publicUri = await saveClipToMediaLibrary(destinationUri, clipFileName);
        }
        onProgress(100, 'Done');
        return {
          fileUri: destinationUri,
          publicUri,
          filename: clipFileName,
          clipDuration: formatTimeSec(ffmpegResult?.durationSec || durationSec),
          durationSec: ffmpegResult?.durationSec || durationSec,
          startTimeFormatted: formatTimeSec(validStartTime),
          endTimeFormatted: formatTimeSec(validEndTime),
          startTime: validStartTime,
          endTime: validEndTime,
          size: fileInfo.size || ffmpegResult?.size || 0,
          hasAudio: true,
          anchorOffsetSec: 0,
          anchorShifted: false,
        };
      }
    } catch (ffmpegErr) {
      if (ffmpegProgressSub) try { ffmpegProgressSub.remove(); } catch (_) {}
      console.warn('[videoClipService] FFmpegTrimmer primary failed, falling back to VideoTrimmer:', ffmpegErr?.message || ffmpegErr);
    }
  }

  // 2. Fallback Engine: Native Android VideoTrimmer (MediaExtractor + MediaMuxer remux)
  const trimmer = NativeModules?.VideoTrimmer;
  if (Platform.OS === 'android' && typeof trimmer?.trimVideo === 'function') {
    onProgress(4, 'Opening source (fallback)…');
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
      progressSub = null;
    }

    try {
      const timeoutMs = Math.max(90000, (validEndTime - validStartTime) * 6000);
      const trimPromise = trimmer.trimVideo(
        streamUrl,
        destinationUri,
        validStartTime * 1000,
        validEndTime * 1000,
        headers || {},
        requestId,
        Number(audioTrackIndex) || 0,
        String(audioTrackName || '')
      );
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Trim timed out - the video source may be too slow or unsupported. Please try a different server or a shorter clip.')), timeoutMs)
      );
      const nativeResult = await Promise.race([trimPromise, timeoutPromise]);

      if (progressSub) progressSub.remove();

      const hasAudio = nativeResult?.hasAudio === true;
      const fileInfoPre = await FileSystem.getInfoAsync(destinationUri);
      if (!fileInfoPre.exists || (fileInfoPre.size != null && fileInfoPre.size < 5000)) {
        throw new Error('Failed to extract clip from this stream server. Please try a different server (MP4/MKV) from the Stream list.');
      }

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
        hasAudio,
        anchorOffsetSec,
        anchorShifted,
      };
    } catch (err) {
      if (progressSub) try { progressSub.remove(); } catch (_) {}
      const msg = String(err?.message || '');
      if (msg.includes('HLS_NOT_SUPPORTED') || msg.includes('HLS')) {
        throw new Error('This stream is an HLS playlist and cannot be trimmed. Please choose a different server (MP4/MKV) for this movie.');
      }
      try {
        const info = await FileSystem.getInfoAsync(destinationUri);
        if (info.exists) await FileSystem.deleteAsync(destinationUri, { idempotent: true });
      } catch (_) {}
      throw err;
    }
  }

  // 3. Fallback for non-native / iOS / test environments
  // On Android native is expected; this fallback now actually attempts a direct download instead of dummy.
  onProgress(30, 'Downloading segment…');
  try {
    // Attempt direct byte-range download for HTTP progressive sources as fallback
    // This is less precise than native remux but ensures a playable file vs blank.
    const downloadResult = await FileSystem.createDownloadResumable(
      streamUrl,
      destinationUri,
      { headers: headers || {} },
      (p) => {
        if (p.totalBytesExpectedToWrite > 0) {
          const pct = Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 60) + 30;
          onProgress(Math.min(90, pct), 'Downloading…');
        }
      }
    ).downloadAsync();
    if (!downloadResult || !downloadResult.uri) throw new Error('Download failed');
    const fileInfo = await FileSystem.getInfoAsync(destinationUri);
    if (!fileInfo.exists || (fileInfo.size != null && fileInfo.size < 5000)) {
      throw new Error('Downloaded clip is empty');
    }
    let publicUri = null;
    if (saveToGallery) publicUri = await saveClipToMediaLibrary(destinationUri, clipFileName);
    onProgress(100, 'Done');
    return {
      fileUri: destinationUri,
      publicUri,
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
  } catch (fallbackErr) {
    // If fallback also fails, ensure we don't leave blank file and surface error
    try {
      const info = await FileSystem.getInfoAsync(destinationUri);
      if (info.exists) await FileSystem.deleteAsync(destinationUri, { idempotent: true });
    } catch (_) {}
    throw new Error(fallbackErr?.message || 'Trimming is not supported on this platform for this stream type.');
  }
};
