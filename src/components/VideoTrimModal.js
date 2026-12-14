import React, { useState, useEffect, useRef } from 'react';
import {
  Animated,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import AnimatedSheetModal from './AnimatedSheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatTimeSec, downloadVideoClip } from '../utils/videoClipService';

const VideoTrimModal = ({
  visible,
  onClose,
  streamUrl,
  videoTitle = 'Video',
  currentPosition = 0,
  totalDuration = 0,
  headers = {},
  audioTrackIndex = 0,
  audioTrackName = '',
  onClipSaved,
  onDownloadingChange,
  theme,
}) => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscape = width > height || height < 520;

  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(10);
  const [saveToGallery, setSaveToGallery] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressPhase, setProgressPhase] = useState('');
  const [savedResult, setSavedResult] = useState(null);
  const progressTimerRef = useRef(null);
  const successAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!savedResult) {
      successAnim.setValue(0);
      return;
    }
    successAnim.setValue(0);
    Animated.spring(successAnim, {
      toValue: 1,
      tension: 210,
      friction: 18,
      useNativeDriver: true,
    }).start();
  }, [savedResult, successAnim]);

  // Active progress ticker to ensure progress never looks frozen during heavy FFmpeg processing
  useEffect(() => {
    if (isDownloading) {
      progressTimerRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev < 90) {
            return prev + 1;
          }
          return prev;
        });
      }, 700);
    } else {
      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }
    }
    return () => {
      if (progressTimerRef.current) {
        clearInterval(progressTimerRef.current);
        progressTimerRef.current = null;
      }
    };
  }, [isDownloading]);

  // Initialize start & end time relative to current playback position.
  // Playback is paused while the modal is open, so the position the player
  // reports at open time is the one to remember — later position ticks
  // (e.g. a resumed stream) must NOT reset the user's selection.
  const openPosRef = useRef(0);
  useEffect(() => {
    if (visible) {
      const pos = Math.max(0, Math.floor(currentPosition || 0));
      const maxDur = totalDuration > 0 ? Math.max(1, Math.floor(totalDuration)) : pos + 600;
      const clampedPos = Math.min(pos, maxDur);
      openPosRef.current = clampedPos;
      // Default to a focused 10-second clip window clamped within [0, maxDur]
      let initialStart = Math.max(0, clampedPos - 5);
      let initialEnd = Math.min(maxDur, initialStart + 10);
      if (initialEnd <= initialStart) {
        initialStart = Math.max(0, initialEnd - 10);
      }
      setStartTime(initialStart);
      setEndTime(initialEnd);
      setIsDownloading(false);
      setProgress(0);
      setProgressPhase('');
      setSavedResult(null);
    }
    // currentPosition/totalDuration intentionally omitted: only re-init on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const clipDuration = Math.max(1, endTime - startTime);
  const maxLimit = totalDuration > 0 ? Math.max(1, Math.floor(totalDuration)) : 99999;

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
    const pos = openPosRef.current;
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
      if (onDownloadingChange) onDownloadingChange(true);
      setProgress(2);
      setProgressPhase('Starting…');
      const result = await downloadVideoClip({
        streamUrl,
        title: videoTitle,
        startTime,
        endTime,
        totalDuration,
        headers,
        saveToGallery,
        audioTrackIndex,
        audioTrackName,
        onProgress: (p, phase) => {
          setProgress(p);
          if (phase) setProgressPhase(phase);
        },
      });

      setSavedResult(result);
      setIsDownloading(false);
      if (onDownloadingChange) onDownloadingChange(false);
      if (onClipSaved) {
        onClipSaved(result);
      }
    } catch (err) {
      setIsDownloading(false);
      if (onDownloadingChange) onDownloadingChange(false);
      setProgress(0);
      const isCancelled = String(err?.message || '').includes('CANCELLED');
      Alert.alert(
        isCancelled ? 'Trim Cancelled' : 'Trim Error',
        isCancelled
          ? 'The clip extraction was cancelled.'
          : (err?.message ? `Failed to extract clip: ${err.message}` : 'Unable to extract clip from this stream. Please check your network or try another stream.')
      );
    }
  };

  if (!visible) return null;

  return (
    <AnimatedSheetModal
      visible={visible}
      variant="dialog"
      dismissDisabled={isDownloading}
      backdropColor="rgba(0,0,0,0.85)"
      overlayStyle={{
        paddingTop: Math.max(10, insets.top),
        paddingBottom: Math.max(10, insets.bottom),
        paddingLeft: Math.max(12, insets.left),
        paddingRight: Math.max(12, insets.right),
      }}
      onRequestClose={isDownloading ? undefined : onClose}
    >
        <View style={[
          styles.container,
          {
            backgroundColor: theme?.colors?.cardBackground || '#1E1E24',
            maxHeight: isLandscape ? Math.min(height - 16, 380) : Math.min(height - (insets.top + insets.bottom + 20), 680),
            paddingHorizontal: isLandscape ? 16 : 20,
            paddingVertical: isLandscape ? 10 : 16,
          }
        ]}>
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: Math.max(16, insets.bottom + 8) }
            ]}
            showsVerticalScrollIndicator={true}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
          {/* Header */}
          <View style={[styles.header, isLandscape && styles.compactHeader]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons name="cut" size={isLandscape ? 18 : 20} color="#E50914" />
              <Text style={[styles.headerTitle, { color: theme?.colors?.text || '#FFFFFF', fontSize: isLandscape ? 15 : 17 }]} numberOfLines={1}>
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
            <Animated.View
              style={[
                styles.successContainer,
                {
                  opacity: successAnim,
                  transform: [
                    { scale: successAnim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
                    { translateY: successAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
                  ],
                },
              ]}
            >
              <View style={styles.successIconCircle}>
                <Ionicons name="checkmark-circle" size={48} color="#10B981" />
              </View>
              <Text style={[styles.successTitle, { color: theme?.colors?.text || '#FFFFFF' }]}>
                Clip Downloaded Successfully!
              </Text>
              <Text style={styles.successSubtitle}>
                {savedResult.filename} ({savedResult.clipDuration})
              </Text>

              {savedResult.anchorShifted && savedResult.anchorOffsetSec != null ? (
                <View style={styles.noticeBadge}>
                  <Ionicons name="time-outline" size={14} color="#F59E0B" />
                  <Text style={styles.noticeText}>
                    {savedResult.anchorOffsetSec > 0
                      ? `Clip starts ${Math.round(savedResult.anchorOffsetSec)}s after your start time (keyframe limit)`
                      : `Clip starts ${Math.abs(Math.round(savedResult.anchorOffsetSec))}s before your start time (keyframe limit)`}
                  </Text>
                </View>
              ) : null}

              {savedResult.hasAudio === false ? (
                <View style={styles.noticeBadge}>
                  <Ionicons name="volume-mute-outline" size={14} color="#F59E0B" />
                  <Text style={styles.noticeText}>
                    This source's audio codec can't be saved — clip is video only
                  </Text>
                </View>
              ) : null}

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
            </Animated.View>
          ) : (
            <>
              {/* Media Title & Current Time Preview & Audio Track */}
              <View style={[styles.metaRow, isLandscape && styles.compactMetaRow]}>
                <Text style={[styles.mediaTitle, { color: theme?.colors?.textSecondary || '#9CA3AF' }]} numberOfLines={1}>
                  {videoTitle}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {audioTrackName ? (
                    <View style={styles.audioBadge}>
                      <Ionicons name="musical-notes" size={11} color={theme?.colors?.primary || '#F59E0B'} />
                      <Text style={styles.audioBadgeText} numberOfLines={1}>{audioTrackName}</Text>
                    </View>
                  ) : null}
                  <Text style={[styles.currentPosBadge, { color: '#E50914' }]}>
                    {formatTimeSec(currentPosition)}
                  </Text>
                </View>
              </View>

              {/* Time Range Selectors */}
              <View style={[styles.timeRangeContainer, isLandscape && styles.compactTimeRange]}>
                {/* Start Time Box */}
                <View style={[styles.timeBox, isLandscape && styles.compactTimeBox]}>
                  <Text style={styles.timeBoxLabel}>START TIME</Text>
                  <Text style={[styles.timeBoxValue, isLandscape && styles.compactTimeBoxValue]}>{formatTimeSec(startTime)}</Text>
                  <View style={styles.adjustRow}>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', -10)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>-10s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', -1)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>-1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', 1)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>+1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('start', 10)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>+10s</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Arrow */}
                <View style={styles.arrowContainer}>
                  <Ionicons name="arrow-forward" size={18} color="#9CA3AF" />
                </View>

                {/* End Time Box */}
                <View style={[styles.timeBox, isLandscape && styles.compactTimeBox]}>
                  <Text style={styles.timeBoxLabel}>END TIME</Text>
                  <Text style={[styles.timeBoxValue, isLandscape && styles.compactTimeBoxValue]}>{formatTimeSec(endTime)}</Text>
                  <View style={styles.adjustRow}>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', -10)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>-10s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', -1)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>-1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', 1)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>+1s</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDownloading}
                      onPress={() => adjustTime('end', 10)}
                      style={[styles.adjustBtn, isLandscape && styles.compactAdjustBtn]}
                    >
                      <Text style={styles.adjustBtnText}>+10s</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Live Duration Indicator */}
              <View style={[styles.durationPill, isLandscape && styles.compactDurationPill]}>
                <Ionicons name="timer-outline" size={15} color="#E50914" />
                <Text style={styles.durationText}>
                  Clip Length: <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>{formatTimeSec(clipDuration)}</Text>
                </Text>
              </View>

              {/* Quick Preset Buttons with 10s Options */}
              <Text style={[styles.presetHeading, isLandscape && styles.compactHeading]}>Quick Presets</Text>
              <View style={[styles.presetRow, isLandscape && styles.compactPresetRow]}>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={[styles.presetBtn, isLandscape && styles.compactPresetBtn]}
                  onPress={() => applyPreset(10, -5)}
                >
                  <Text style={styles.presetBtnText}>⚡ 10s (Current)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={[styles.presetBtn, isLandscape && styles.compactPresetBtn]}
                  onPress={() => applyPreset(10, 0)}
                >
                  <Text style={styles.presetBtnText}>⚡ 10s (Next)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={[styles.presetBtn, isLandscape && styles.compactPresetBtn]}
                  onPress={() => applyPreset(30, -15)}
                >
                  <Text style={styles.presetBtnText}>30s Clip</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={[styles.presetBtn, isLandscape && styles.compactPresetBtn]}
                  onPress={() => applyPreset(60, 0)}
                >
                  <Text style={styles.presetBtnText}>1 Min</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={isDownloading}
                  style={[styles.presetBtn, isLandscape && styles.compactPresetBtn]}
                  onPress={() => applyPreset(120, 0)}
                >
                  <Text style={styles.presetBtnText}>2 Min</Text>
                </TouchableOpacity>
              </View>

              {/* Gallery Export Toggle */}
              <TouchableOpacity
                disabled={isDownloading}
                style={[styles.toggleRow, isLandscape && styles.compactToggleRow]}
                onPress={() => setSaveToGallery(!saveToGallery)}
              >
                <Ionicons
                  name={saveToGallery ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={saveToGallery ? '#E50914' : '#9CA3AF'}
                />
                <Text style={[styles.toggleText, isLandscape && { fontSize: 12 }]}>
                  Save to Phone Gallery ("Streamer" Album)
                </Text>
              </TouchableOpacity>

              {/* Progress or Download Action */}
              {isDownloading ? (
                <View style={styles.progressContainer}>
                  <View style={styles.progressBarBackground}>
                    <View style={[styles.progressBarFill, { width: `${Math.max(5, progress)}%` }]} />
                  </View>
                  <View style={styles.progressLabelRow}>
                    <ActivityIndicator size="small" color="#E50914" />
                    <Text style={styles.progressText} numberOfLines={1}>
                      {progressPhase || 'Processing Clip & Audio…'} {progress}%
                    </Text>
                  </View>
                  <Text style={styles.progressHint}>
                    ⚡ Processing stream in background (may take 10–30s). Please keep this open.
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={[styles.downloadBtn, isLandscape && styles.compactDownloadBtn]}
                  onPress={handleStartDownload}
                >
                  <Ionicons name="download" size={18} color="#FFFFFF" />
                  <Text style={[styles.downloadBtnText, isLandscape && { fontSize: 14 }]}>
                    Download {formatTimeSec(clipDuration)} Clip
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}
          </ScrollView>
        </View>
    </AnimatedSheetModal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2D2D38',
  },
  scrollContent: {
    paddingVertical: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  compactHeader: {
    marginBottom: 6,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  closeBtn: {
    padding: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  compactMetaRow: {
    marginBottom: 8,
  },
  mediaTitle: {
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  currentPosBadge: {
    fontSize: 12,
    fontWeight: '600',
  },
  audioBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderColor: 'rgba(59, 130, 246, 0.35)',
    borderWidth: 1,
    borderRadius: 999,
    borderCurve: 'continuous',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    gap: 4,
    maxWidth: 120,
  },
  audioBadgeText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
  },
  timeRangeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 8,
  },
  compactTimeRange: {
    marginBottom: 8,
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
  compactTimeBox: {
    padding: 8,
  },
  timeBoxLabel: {
    color: '#9CA3AF',
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  timeBoxValue: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  compactTimeBoxValue: {
    fontSize: 16,
    marginBottom: 4,
  },
  adjustRow: {
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  adjustBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    minWidth: 38,
    alignItems: 'center',
  },
  compactAdjustBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    minWidth: 32,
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
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(229,9,20,0.25)',
    marginBottom: 14,
  },
  compactDurationPill: {
    paddingVertical: 5,
    marginBottom: 8,
  },
  durationText: {
    color: '#E0E0E0',
    fontSize: 13,
    fontWeight: '600',
  },
  presetHeading: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  compactHeading: {
    marginBottom: 4,
    fontSize: 10,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  compactPresetRow: {
    gap: 6,
    marginBottom: 8,
  },
  presetBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: '#2D2D38',
  },
  compactPresetBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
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
    marginBottom: 16,
    paddingVertical: 4,
  },
  compactToggleRow: {
    marginBottom: 8,
    paddingVertical: 2,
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
  compactDownloadBtn: {
    paddingVertical: 10,
    borderRadius: 10,
  },
  downloadBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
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
    fontWeight: '700',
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
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    marginBottom: 20,
  },
  galleryBadgeText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },
  noticeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(59,130,246,0.12)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.3)',
    marginBottom: 14,
    alignSelf: 'center',
  },
  noticeText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
    maxWidth: 380,
  },
  progressHint: {
    color: '#9CA3AF',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 8,
  },
  successActions: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  actionBtn: {
    paddingVertical: 12,
    borderRadius: 999,
    borderCurve: 'continuous',
    alignItems: 'center',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default VideoTrimModal;
