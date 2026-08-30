import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatTimeSec, downloadVideoClip } from '../utils/videoClipService';

const VideoTrimModal = ({
  visible,
  onClose,
  streamUrl,
  videoTitle = 'Video',
  currentPosition = 0,
  totalDuration = 0,
  headers = {},
  onClipSaved,
  theme,
}) => {
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(30);
  const [saveToGallery, setSaveToGallery] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [savedResult, setSavedResult] = useState(null);

  // Initialize start & end time relative to current playback position
  useEffect(() => {
    if (visible) {
      const pos = Math.max(0, Math.floor(currentPosition || 0));
      const maxDur = totalDuration > 0 ? Math.floor(totalDuration) : pos + 600;
      const initialStart = Math.max(0, pos - 15);
      const initialEnd = Math.min(maxDur, initialStart + 30);
      setStartTime(initialStart);
      setEndTime(initialEnd);
      setIsDownloading(false);
      setProgress(0);
      setSavedResult(null);
    }
  }, [visible, currentPosition, totalDuration]);

  const clipDuration = Math.max(1, endTime - startTime);
  const maxLimit = totalDuration > 0 ? Math.floor(totalDuration) : 99999;

  // Time adjuster helper
  const adjustTime = (type, delta) => {
    if (isDownloading) return;
    if (type === 'start') {
      const next = Math.max(0, Math.min(endTime - 1, startTime + delta));
      setStartTime(next);
    } else {
      const next = Math.min(maxLimit, Math.max(startTime + 1, endTime + delta));
      setEndTime(next);
    }
  };

  // Quick preset handlers
  const applyPreset = (durationSec, offsetFromCurrent = 0) => {
    if (isDownloading) return;
    const pos = Math.max(0, Math.floor(currentPosition || 0));
    let start = Math.max(0, pos + offsetFromCurrent);
    let end = Math.min(maxLimit, start + durationSec);
    if (end - start < durationSec && start > 0) {
      start = Math.max(0, end - durationSec);
    }
    setStartTime(start);
    setEndTime(end);
  };

  const handleStartDownload = async () => {
    if (isDownloading) return;
    if (endTime <= startTime) {
      Alert.alert('Invalid Range', 'End time must be greater than start time.');
      return;
    }

    try {
      setIsDownloading(true);
      setProgress(10);
      const result = await downloadVideoClip({
        streamUrl,
        title: videoTitle,
        startTime,
        endTime,
        totalDuration,
        headers,
        saveToGallery,
        onProgress: (p) => setProgress(p),
      });

      setSavedResult(result);
      setIsDownloading(false);
      if (onClipSaved) {
        onClipSaved(result);
      }
    } catch (err) {
      setIsDownloading(false);
      Alert.alert('Download Error', err?.message || 'Failed to download video clip. Please check connection and try again.');
    }
  };

  if (!visible) return null;

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={isDownloading ? undefined : onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: theme?.colors?.cardBackground || '#1E1E24' }]}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons name="cut" size={20} color="#E50914" />
              <Text style={[styles.headerTitle, { color: theme?.colors?.text || '#FFFFFF' }]} numberOfLines={1}>
                Trim & Download Video Clip
              </Text>
            </View>
            {!isDownloading && (
              <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                <Ionicons name="close" size={22} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Success Banner */}
          {savedResult ? (
            <View style={styles.successContainer}>
              <View style={styles.successIconCircle}>
                <Ionicons name="checkmark-circle" size={48} color="#10B981" />
              </View>
              <Text style={[styles.successTitle, { color: theme?.colors?.text || '#FFFFFF' }]}>
                Clip Downloaded Successfully!
              </Text>
              <Text style={styles.successSubtitle}>
                {savedResult.filename} ({savedResult.clipDuration})
              </Text>

              {savedResult.publicUri && (
                <View style={styles.galleryBadge}>
                  <Ionicons name="images" size={16} color="#10B981" />
                  <Text style={styles.galleryBadgeText}>Saved to Phone Gallery ("Streamer" album)</Text>
                </View>
              )}

              <View style={styles.successActions}>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: '#E50914', flex: 1 }]}
                  onPress={onClose}
                >
                  <Text style={styles.actionBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {/* Media Title & Current Time Preview */}
              <View style={styles.metaRow}>
                <Text style={[styles.mediaTitle, { color: theme?.colors?.textSecondary || '#9CA3AF' }]} numberOfLines={1}>
                  {videoTitle}
                </Text>
                <Text style={[styles.currentPosBadge, { color: '#E50914' }]}>
                  Current: {formatTimeSec(currentPosition)}
                </Text>
              </View>

              {/* Time Range Selectors */}
              <View style={styles.timeRangeContainer}>
                {/* Start Time Box */}
                <View style={styles.timeBox}>
                  <Text style={styles.timeBoxLabel}>START TIME</Text>
                  <Text style={styles.timeBoxValue}>{formatTimeSec(startTime)}</Text>
                  <View style={styles.adjustRow}>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', -10)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>-10s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', -1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>-1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', 1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>+1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', 10)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>+10s</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Arrow */}
                <View style={styles.arrowContainer}>
                  <Ionicons name="arrow-forward" size={20} color="#9CA3AF" />
                </View>

                {/* End Time Box */}
                <View style={styles.timeBox}>
                  <Text style={styles.timeBoxLabel}>END TIME</Text>
                  <Text style={styles.timeBoxValue}>{formatTimeSec(endTime)}</Text>
                  <View style={styles.adjustRow}>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', -10)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>-10s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', -1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>-1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', 1)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>+1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', 10)}
                      style={styles.adjustBtn}
                    >
                      <Text style={styles.adjustBtnText}>+10s</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Live Duration Indicator */}
              <View style={styles.durationPill}>
                <Ionicons name="timer-outline" size={16} color="#E50914" />
                <Text style={styles.durationText}>
                  Clip Length: <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>{formatTimeSec(clipDuration)}</Text>
                </Text>
              </View>

              {/* Quick Preset Buttons */}
              <Text style={styles.presetHeading}>QUICK PRESETS</Text>
              <View style={styles.presetRow}>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={styles.presetBtn}
                  onPress={() => applyPreset(30, -15)}
                >
                  <Text style={styles.presetBtnText}>Current 30s</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={styles.presetBtn}
                  onPress={() => applyPreset(30, 0)}
                >
                  <Text style={styles.presetBtnText}>Next 30s</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={styles.presetBtn}
                  onPress={() => applyPreset(60, 0)}
                >
                  <Text style={styles.presetBtnText}>1 Min Clip</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={styles.presetBtn}
                  onPress={() => applyPreset(120, 0)}
                >
                  <Text style={styles.presetBtnText}>2 Min Clip</Text>
                </TouchableOpacity>
              </View>

              {/* Gallery Export Toggle */}
              <TouchableOpacity
                disabled={isDownloading}
                style={styles.toggleRow}
                onPress={() => setSaveToGallery(!saveToGallery)}
              >
                <Ionicons
                  name={saveToGallery ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={saveToGallery ? '#E50914' : '#9CA3AF'}
                />
                <Text style={styles.toggleText}>
                  Save to Phone Gallery ("Streamer" Album)
                </Text>
              </TouchableOpacity>

              {/* Progress or Download Action */}
              {isDownloading ? (
                <View style={styles.progressContainer}>
                  <View style={styles.progressBarBackground}>
                    <View style={[styles.progressBarFill, { width: `${progress}%` }]} />
                  </View>
                  <View style={styles.progressLabelRow}>
                    <ActivityIndicator size="small" color="#E50914" />
                    <Text style={styles.progressText}>Downloading Clip... {progress}%</Text>
                  </View>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.downloadBtn}
                  onPress={handleStartDownload}
                >
                  <Ionicons name="download" size={20} color="#FFFFFF" />
                  <Text style={styles.downloadBtnText}>
                    Download {formatTimeSec(clipDuration)} Clip
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#2D2D38',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    padding: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  mediaTitle: {
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  currentPosBadge: {
    fontSize: 12,
    fontWeight: '700',
  },
  timeRangeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 8,
  },
  timeBox: {
    flex: 1,
    backgroundColor: '#121218',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2D2D38',
  },
  timeBoxLabel: {
    color: '#9CA3AF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  timeBoxValue: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 10,
  },
  adjustRow: {
    flexDirection: 'row',
    gap: 4,
  },
  adjustBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 6,
  },
  adjustBtnText: {
    color: '#E0E0E0',
    fontSize: 11,
    fontWeight: '700',
  },
  arrowContainer: {
    paddingHorizontal: 2,
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(229,9,20,0.12)',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(229,9,20,0.25)',
    marginBottom: 14,
  },
  durationText: {
    color: '#E0E0E0',
    fontSize: 13,
    fontWeight: '600',
  },
  presetHeading: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  presetBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2D2D38',
  },
  presetBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
    paddingVertical: 4,
  },
  toggleText: {
    color: '#E0E0E0',
    fontSize: 13,
    fontWeight: '500',
  },
  downloadBtn: {
    backgroundColor: '#E50914',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  downloadBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  progressContainer: {
    paddingVertical: 8,
  },
  progressBarBackground: {
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#E50914',
    borderRadius: 4,
  },
  progressLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  progressText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  successContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  successIconCircle: {
    marginBottom: 12,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  successSubtitle: {
    color: '#9CA3AF',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 14,
  },
  galleryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(16,185,129,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    marginBottom: 20,
  },
  galleryBadgeText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },
  successActions: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  actionBtn: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default VideoTrimModal;
