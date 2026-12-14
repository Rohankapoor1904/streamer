import React, { useState, useEffect } from 'react';
import {
    Animated,
    Modal,
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    ActivityIndicator,
    Alert,
    Platform,
} from 'react-native';
import { useModalTransition } from './AnimatedSheetModal';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { downloadAndInstallUpdate, getAppVersion } from '../utils/AppUpdateService';

/**
 * AppUpdateModal
 * Cherrygram-parity OTA Update Bottom Sheet.
 * Displays version details, changelog, download progress, and triggers installation.
 */
const AppUpdateModal = ({ visible, updateInfo, onClose }) => {
    const { theme } = useTheme();
    const [isDownloading, setIsDownloading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [bytesWritten, setBytesWritten] = useState(0);
    const [totalBytes, setTotalBytes] = useState(0);
    const [downloadCompleted, setDownloadCompleted] = useState(false);
    const [errorMsg, setErrorMsg] = useState(null);

    const currentVersion = getAppVersion();
    const { backdropOpacity, contentAnimatedStyle } = useModalTransition(Boolean(visible && updateInfo), 'sheet');

    useEffect(() => {
        if (visible) {
            setProgress(0);
            setBytesWritten(0);
            setTotalBytes(updateInfo?.fileSize || 0);
            setDownloadCompleted(false);
            setIsDownloading(false);
            setErrorMsg(null);
        }
    }, [visible, updateInfo]);

    if (!visible || !updateInfo) return null;

    const formatBytes = (bytes) => {
        if (!bytes || bytes <= 0) return '';
        const mb = bytes / (1024 * 1024);
        return `${mb.toFixed(1)} MB`;
    };

    const handleDownloadAndInstall = async () => {
        if (isDownloading) return;
        setIsDownloading(true);
        setErrorMsg(null);
        try {
            await downloadAndInstallUpdate(updateInfo, (prog, written, total) => {
                setProgress(prog);
                setBytesWritten(written);
                setTotalBytes(total);
                if (prog >= 1) {
                    setDownloadCompleted(true);
                }
            });
            setIsDownloading(false);
        } catch (err) {
            setIsDownloading(false);
            setErrorMsg(err?.message || 'Download failed');
            Alert.alert(
                'Update Error',
                `Unable to download update: ${err?.message || 'Network error'}. You can check your connection or download directly from GitHub.`,
                [{ text: 'OK' }]
            );
        }
    };

    const c = theme?.colors || {};
    const accentColor = c.primary || '#3B82F6';
    const onPrimaryColor = c.onPrimary || '#FFFFFF';
    const percentInt = Math.round(progress * 100);

    return (
        <Modal
            visible={visible}
            transparent
            animationType="none"
            statusBarTranslucent
            onRequestClose={() => {
                if (!isDownloading) {
                    onClose?.();
                }
            }}
        >
            <View style={styles.backdrop}>
                <Animated.View
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        { backgroundColor: c.overlay || 'rgba(0,0,0,0.72)', opacity: backdropOpacity },
                    ]}
                />
                <TouchableOpacity
                    style={StyleSheet.absoluteFill}
                    activeOpacity={1}
                    onPress={() => {
                        if (!isDownloading) {
                            onClose?.();
                        }
                    }}
                    accessibilityLabel="Dismiss update backdrop"
                />
                <Animated.View
                    style={[
                        styles.sheetContainer,
                        theme?.shadows?.elevated,
                        {
                            backgroundColor: c.glassBackgroundStrong || c.surfaceElevated || '#121420',
                            borderColor: c.glassHighlight || c.glassBorder || 'rgba(255,255,255,0.14)',
                        },
                        contentAnimatedStyle,
                    ]}
                >
                    <View style={[styles.grabHandle, { backgroundColor: c.glassHighlight || 'rgba(255,255,255,0.22)' }]} />
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={[styles.iconWrap, { backgroundColor: c.badgeBg || `${accentColor}25`, borderColor: c.badgeBorder || 'transparent', borderWidth: 1 }]}>
                            <Ionicons name="rocket-outline" size={24} color={accentColor} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.title, { color: c.text || '#FFFFFF' }]} numberOfLines={2}>
                                {updateInfo.title || 'App Update Available'}
                            </Text>
                            <View style={styles.versionRow}>
                                <View style={[styles.versionBadge, { backgroundColor: c.badgeBg || `${accentColor}20`, borderColor: c.badgeBorder || 'transparent', borderWidth: 1 }]}>
                                    <Text style={[styles.versionText, { color: accentColor }]}>
                                        {`v${updateInfo.version}`}
                                    </Text>
                                </View>
                                <Text style={[styles.subtext, { color: c.textSecondary || 'rgba(255,255,255,0.6)' }]}>
                                    {`Current: v${currentVersion}`}
                                    {updateInfo.fileSize > 0 ? ` • ${formatBytes(updateInfo.fileSize)}` : ''}
                                </Text>
                            </View>
                        </View>
                        {!isDownloading && (
                            <TouchableOpacity
                                style={[styles.closeBtn, { backgroundColor: c.chipNeutral || 'rgba(255,255,255,0.08)' }]}
                                onPress={onClose}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                accessibilityLabel="Close update dialog"
                                accessibilityRole="button"
                            >
                                <Ionicons name="close" size={20} color={c.textSecondary || 'rgba(255,255,255,0.6)'} />
                            </TouchableOpacity>
                        )}
                    </View>

                    {/* Changelog section */}
                    <Text style={[styles.sectionLabel, { color: c.textTertiary || 'rgba(255,255,255,0.5)' }]}>WHAT'S NEW</Text>
                    <ScrollView
                        style={[
                            styles.changelogScroll,
                            {
                                backgroundColor: c.cardBackgroundAlt || 'rgba(0,0,0,0.30)',
                                borderColor: c.cardBorder || c.border || 'rgba(255,255,255,0.08)',
                                borderWidth: 1,
                            },
                        ]}
                        contentContainerStyle={styles.changelogScrollContent}
                        showsVerticalScrollIndicator={true}
                        nestedScrollEnabled={true}
                    >
                        <View style={styles.changelogContent}>
                            {updateInfo.changelog ? (
                                updateInfo.changelog.split('\n').map((line, idx) => {
                                    const cleanLine = line.trim();
                                    if (!cleanLine) return null;
                                    const isBullet = cleanLine.startsWith('- ') || cleanLine.startsWith('• ') || cleanLine.startsWith('•') || (cleanLine.startsWith('* ') && !cleanLine.startsWith('**'));
                                    const textWithoutBullet = cleanLine.replace(/^([-•]\s*|\*(?!\*)\s*)/, '');
                                    const displayText = isBullet ? textWithoutBullet : cleanLine;

                                    return (
                                        <View key={`${idx}-${displayText.slice(0, 24)}`} style={styles.changelogLineWrap}>
                                            {isBullet ? (
                                                <View style={[styles.bulletDot, { backgroundColor: accentColor }]} />
                                            ) : null}
                                            <Text style={[styles.changelogLineText, { color: c.textSecondary || 'rgba(255,255,255,0.88)' }]}>
                                                {displayText.split(/(\*\*[^*]+\*\*)/g).map((part, pIdx) => {
                                                    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
                                                        return (
                                                            <Text key={pIdx} style={[styles.changelogBoldText, { color: c.text || '#FFFFFF' }]}>
                                                                {part.slice(2, -2)}
                                                            </Text>
                                                        );
                                                    }
                                                    return part;
                                                })}
                                            </Text>
                                        </View>
                                    );
                                })
                            ) : (
                                <Text style={[styles.changelogLineText, { color: c.textSecondary || 'rgba(255,255,255,0.88)' }]}>
                                    Performance improvements, bug fixes, and general player optimizations.
                                </Text>
                            )}
                        </View>
                    </ScrollView>

                    {/* Download Progress Bar */}
                    {isDownloading && (
                        <View style={styles.progressContainer}>
                            <View style={[styles.progressTrack, { backgroundColor: c.chipNeutral || 'rgba(255,255,255,0.1)' }]}>
                                <View style={[styles.progressFill, { width: `${percentInt}%`, backgroundColor: accentColor }]} />
                            </View>
                            <View style={styles.progressInfoRow}>
                                <Text style={[styles.progressText, { color: c.textSecondary || 'rgba(255,255,255,0.6)' }]}>
                                    {`Downloading: ${percentInt}%`}
                                </Text>
                                <Text style={[styles.progressText, { color: c.textSecondary || 'rgba(255,255,255,0.6)' }]}>
                                    {`${formatBytes(bytesWritten)} / ${formatBytes(totalBytes)}`}
                                </Text>
                            </View>
                        </View>
                    )}

                    {errorMsg && (
                        <Text style={[styles.errorText, { color: c.error || '#EF4444' }]} numberOfLines={2}>
                            {errorMsg}
                        </Text>
                    )}

                    {/* Action Buttons */}
                    <View style={styles.buttonRow}>
                        <TouchableOpacity
                            style={[styles.primaryBtnWrap, theme?.shadows?.accentGlow]}
                            onPress={handleDownloadAndInstall}
                            disabled={isDownloading}
                            activeOpacity={0.85}
                        >
                            <LinearGradient
                                colors={c.primaryGradient || [accentColor, accentColor]}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={styles.primaryBtn}
                            >
                                {isDownloading ? (
                                    <View style={styles.btnInner}>
                                        <ActivityIndicator size="small" color={onPrimaryColor} />
                                        <Text style={[styles.primaryBtnText, { color: onPrimaryColor }]}>
                                            {`Downloading (${percentInt}%)`}
                                        </Text>
                                    </View>
                                ) : (
                                    <View style={styles.btnInner}>
                                        <Ionicons
                                            name={downloadCompleted ? "checkmark-circle" : "cloud-download-outline"}
                                            size={18}
                                            color={onPrimaryColor}
                                        />
                                        <Text style={[styles.primaryBtnText, { color: onPrimaryColor }]}>
                                            {downloadCompleted
                                                ? 'Install Update Now'
                                                : `Update Now ${updateInfo.fileSize > 0 ? `(${formatBytes(updateInfo.fileSize)})` : ''}`}
                                        </Text>
                                    </View>
                                )}
                            </LinearGradient>
                        </TouchableOpacity>

                        {!isDownloading && (
                            <TouchableOpacity
                                style={[
                                    styles.secondaryBtn,
                                    {
                                        backgroundColor: c.chipNeutral || 'rgba(255,255,255,0.06)',
                                        borderColor: c.border || 'rgba(255,255,255,0.09)',
                                        borderWidth: 1,
                                    },
                                ]}
                                onPress={onClose}
                                activeOpacity={0.7}
                                accessibilityLabel="Remind me later"
                                accessibilityRole="button"
                            >
                                <Text style={[styles.secondaryBtnText, { color: c.textSecondary || 'rgba(255,255,255,0.7)' }]}>Remind Me Later</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </Animated.View>
            </View>
        </Modal>
    );
};

export default AppUpdateModal;

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.72)',
        justifyContent: 'flex-end',
    },
    sheetContainer: {
        width: '100%',
        maxHeight: '86%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderWidth: 1,
        borderBottomWidth: 0,
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    },
    grabHandle: {
        alignSelf: 'center',
        width: 38,
        height: 4,
        borderRadius: 2,
        marginBottom: 14,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        marginBottom: 16,
    },
    iconWrap: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        fontSize: 18,
        fontWeight: '700',
        lineHeight: 24,
        letterSpacing: 0.2,
    },
    versionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 4,
    },
    versionBadge: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
    },
    versionText: {
        fontSize: 12,
        fontWeight: '700',
    },
    subtext: {
        fontSize: 12,
        color: 'rgba(255,255,255,0.6)',
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    sectionLabel: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.8,
        color: 'rgba(255,255,255,0.5)',
        marginBottom: 8,
    },
    changelogScroll: {
        maxHeight: 250,
        backgroundColor: 'rgba(0,0,0,0.30)',
        borderRadius: 16,
        paddingHorizontal: 16,
        paddingVertical: 12,
        marginBottom: 16,
    },
    changelogScrollContent: {
        paddingBottom: 8,
    },
    changelogContent: {
        gap: 8,
    },
    changelogLineWrap: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 9,
    },
    bulletDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        marginTop: 7,
    },
    changelogLineText: {
        flex: 1,
        fontSize: 13.5,
        lineHeight: 20,
        color: 'rgba(255,255,255,0.88)',
        flexWrap: 'wrap',
    },
    changelogBoldText: {
        fontWeight: '700',
        color: '#FFFFFF',
    },
    progressContainer: {
        marginBottom: 16,
        gap: 6,
    },
    progressTrack: {
        height: 6,
        width: '100%',
        backgroundColor: 'rgba(255,255,255,0.1)',
        borderRadius: 3,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 3,
    },
    progressInfoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    progressText: {
        fontSize: 11,
        color: 'rgba(255,255,255,0.6)',
    },
    errorText: {
        color: '#EF4444',
        fontSize: 12,
        marginBottom: 10,
        textAlign: 'center',
    },
    buttonRow: {
        gap: 10,
    },
    primaryBtnWrap: {
        width: '100%',
        borderRadius: 999,
        borderCurve: 'continuous',
        overflow: 'hidden',
    },
    primaryBtn: {
        width: '100%',
        height: 48,
        borderRadius: 999,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
    },
    btnInner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    primaryBtnText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    secondaryBtn: {
        width: '100%',
        height: 44,
        borderRadius: 999,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.06)',
    },
    secondaryBtnText: {
        color: 'rgba(255,255,255,0.7)',
        fontSize: 13,
        fontWeight: '600',
    },
});
