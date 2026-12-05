/**
 * Memoized PlayerScreen sub-components (extracted verbatim from PlayerScreen.js).
 */
import React, { useState, useEffect } from 'react';
import { TouchableOpacity, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import styles from './playerStyles';
import { QUALITY_OPTIONS, SPEED_OPTIONS, CONTENT_FIT_LABELS } from './playerHelpers';

// --- Sub-components -----------------------------------------------------------
const ChipButton = React.memo(({ icon, label, onPress, accent = false, family = 'ionicons' }) => (
    <TouchableOpacity
        style={[styles.chipButton, accent && styles.chipButtonAccent]}
        onPress={onPress}
        activeOpacity={0.82}
        hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
        accessibilityRole="button"
    >
        {family === 'material'
            ? <MaterialIcons name={icon} size={16} color="#FFFFFF" />
            : <Ionicons name={icon} size={16} color="#FFFFFF" />}
        <Text style={[styles.chipLabel, accent && styles.chipLabelAccent]}>{label}</Text>
    </TouchableOpacity>
));


// LiveClockHud is extracted as an isolated React.memo component with its own 10s timer
// so that the clock update never triggers a root re-render of PlayerScreen.
const LiveClockHud = React.memo(({ clockMode, endsAtText, onCycleClockMode }) => {
    const [clockTime, setClockTime] = useState(() => {
        const d = new Date();
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });
    useEffect(() => {
        const timer = setInterval(() => {
            const d = new Date();
            setClockTime(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        }, 10000);
        return () => clearInterval(timer);
    }, []);

    return (
        <TouchableOpacity
            style={styles.clockPill}
            onPress={onCycleClockMode}
            activeOpacity={0.75}
            accessibilityLabel="Toggle clock display"
        >
            <Ionicons name="time-outline" size={12} color="rgba(255, 255, 255, 0.7)" />
            <Text style={styles.clockPillText}>
                {clockMode === 'clock'
                    ? clockTime
                    : clockMode === 'ends' && endsAtText
                        ? endsAtText
                        : `${clockTime}${endsAtText ? ` • ${endsAtText}` : ''}`}
            </Text>
        </TouchableOpacity>
    );
});

// BottomMenuRow is extracted as a React.memo component so it never re-renders
// on every VLC progress tick (currentTime changes). On Android TV the JS thread
// is slower; without memoization the ScrollView inside re-measured and re-laid
// out every ~250ms which was one of the main causes of player unresponsiveness.
const BottomMenuRow = React.memo(({
    torrentFilesCount = 0, selectedTextTrack, availableTextTracks = [],
    externalSubtitleUri = null, externalSubtitleName = '',
    qualityIndex = 0, speedIndex = 2,
    contentFit = 'contain',
    onFilesOpen, onSubtitleOpen, onAudioOpen, onQualityOpen, onSpeedOpen,
    onCycleContentFit,
    audioLabel, activeQualityLabel, qualityIconName = 'film-outline', activeVideoHeight = 0,
    accentColor = '#3B82F6',
    sleepTimerMinutes = null,
    onTakeSnapshot,
    availableAudioTracksCount = 0,
    selectedAudioTrack = -1,
    onMoreOpen,
    onPip,
    showFit: propShowFit,
    showSpeed: propShowSpeed,
    showPip: propShowPip,
    showSnapshot: propShowSnapshot,
    showFiles: propShowFiles,
}) => {
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const isPortrait = windowWidth < windowHeight;
    const availableWidth = isPortrait ? windowWidth : Math.max(windowWidth, windowHeight);

    // Responsive single-line overflow control:
    // Core controls (Audio, Subtitles, Quality, More) always stay on the main bar in one line.
    // Additional buttons are progressively displayed when screen width allows.
    // Overflow/leftover buttons are cleanly accessible in the "More" options modal.
    const showFit = typeof propShowFit === 'boolean' ? propShowFit : (availableWidth >= 460); // showFit = availableWidth >= 460
    const showSpeed = typeof propShowSpeed === 'boolean' ? propShowSpeed : (availableWidth >= 560); // showSpeed = availableWidth >= 560
    const showPip = typeof propShowPip === 'boolean' ? propShowPip : (availableWidth >= 670); // showPip = availableWidth >= 670
    const showSnapshot = typeof propShowSnapshot === 'boolean' ? propShowSnapshot : (availableWidth >= 780); // showSnapshot = availableWidth >= 780
    const showFiles = typeof propShowFiles === 'boolean' ? propShowFiles : (availableWidth >= 880 && torrentFilesCount > 1);

    const hasExternalSubtitle = Boolean(externalSubtitleUri);
    const hasActiveSubtitle = selectedTextTrack !== -1 || hasExternalSubtitle;
    const subtitleLabel = (() => {
        if (selectedTextTrack !== -1) {
            const found = availableTextTracks.find(t => t.id === selectedTextTrack);
            const name = found?.name;
            if (!name) return `Track ${selectedTextTrack}`;
            const lower = name.toLowerCase();
            if (lower.includes('hindi') || lower === 'hi' || lower === 'hin') return 'Hindi';
            if (lower.includes('english') || lower === 'en' || lower === 'eng') return 'English';
            if (lower.includes('spanish') || lower === 'es' || lower === 'esp' || lower === 'spa') return 'Spanish';
            if (lower.includes('french') || lower === 'fr' || lower === 'fra') return 'French';
            if (lower.includes('german') || lower === 'de' || lower === 'ger') return 'German';
            if (lower.includes('tamil') || lower === 'ta' || lower === 'tam') return 'Tamil';
            if (lower.includes('telugu') || lower === 'te' || lower === 'tel') return 'Telugu';
            if (lower.includes('korean') || lower === 'ko' || lower === 'kor') return 'Korean';
            if (lower.includes('japanese') || lower === 'ja' || lower === 'jpn') return 'Japanese';
            return name.length > 10 ? name.slice(0, 10) : name;
        }
        if (hasExternalSubtitle) {
            const base = String(externalSubtitleName || '').replace(/\.[^/.]+$/, '').trim();
            if (!base) return 'External';
            return base.length > 10 ? base.slice(0, 10) : base;
        }
        return 'None';
    })();

    const isQualityCustom = QUALITY_OPTIONS[qualityIndex] !== 'Auto' || activeVideoHeight > 0;
    const isSpeedCustom = SPEED_OPTIONS[speedIndex] !== 1;
    const isAspectCustom = contentFit !== 'contain';
    const isAudioActive = selectedAudioTrack !== -1 || availableAudioTracksCount > 1 || (Boolean(audioLabel) && !audioLabel.includes('Default') && !audioLabel.includes('AUD'));
    const isMoreActive = Boolean(sleepTimerMinutes);
    const displayAudioLabel = audioLabel ? audioLabel.replace(/^Audio:\s*/i, '').trim() || 'Audio' : 'Audio';

    // SPACING: buttons are spread evenly across a row whose max width scales with
    // how many buttons are visible (~118px per slot). This fills the screen like
    // 'space-between' did, without the huge gaps on wide landscape screens, and
    // without bunching everything in the middle.
    const visibleButtonCount = 4
        + (showSpeed ? 1 : 0)
        + (showPip ? 1 : 0)
        + (showFit ? 1 : 0)
        + (showSnapshot ? 1 : 0)
        + (showFiles ? 1 : 0);
    const rowMaxWidth = Math.max(360, visibleButtonCount * 118);

    return (
        <View style={styles.bottomMenuScroll}>
            <View style={[styles.bottomMenuRow, { maxWidth: rowMaxWidth }]}>
                {/* 1. Audio Track */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onAudioOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Audio Track"
                >
                    <MaterialCommunityIcons
                        name="waveform"
                        size={18}
                        color={isAudioActive ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isAudioActive && { color: accentColor }]} numberOfLines={1}>
                        {displayAudioLabel}
                    </Text>
                </TouchableOpacity>

                {/* 2. Subtitles Track */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onSubtitleOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Subtitles"
                >
                    <MaterialCommunityIcons
                        name="subtitles-outline"
                        size={18}
                        color={hasActiveSubtitle ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, hasActiveSubtitle && { color: accentColor }]} numberOfLines={1}>
                        {subtitleLabel}
                    </Text>
                </TouchableOpacity>

                {/* 3. Playback Speed (conditionally visible on bar, always in More) */}
                {showSpeed && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onSpeedOpen}
                        activeOpacity={0.7}
                        accessibilityLabel="Playback Speed"
                    >
                        <Ionicons
                            name="speedometer-outline"
                            size={16}
                            color={isSpeedCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                        />
                        <Text style={[styles.menuButtonText, isSpeedCustom && { color: accentColor }]} numberOfLines={1}>
                            {`${SPEED_OPTIONS[speedIndex]}x`}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 4. Picture in Picture (conditionally visible on bar, always in More) */}
                {showPip && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onPip}
                        activeOpacity={0.7}
                        accessibilityLabel="Picture in Picture"
                    >
                        <MaterialCommunityIcons
                            name="picture-in-picture-bottom-right-outline"
                            size={18}
                            color="rgba(255, 255, 255, 0.85)"
                        />
                        <Text style={styles.menuButtonText} numberOfLines={1}>PIP</Text>
                    </TouchableOpacity>
                )}

                {/* 5. Quality / Resolution (always on bar) */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onQualityOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="Quality"
                >
                    <Ionicons
                        name={qualityIconName || 'film-outline'}
                        size={17}
                        color={isQualityCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isQualityCustom && { color: accentColor }]} numberOfLines={1}>
                        {activeQualityLabel}
                    </Text>
                </TouchableOpacity>

                {/* 6. Aspect Ratio / Content Fit (conditionally visible on bar, always in More) */}
                {showFit && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onCycleContentFit}
                        activeOpacity={0.7}
                        accessibilityLabel="Aspect Ratio"
                    >
                        <MaterialCommunityIcons
                            name="fit-to-screen-outline"
                            size={18}
                            color={isAspectCustom ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                        />
                        <Text style={[styles.menuButtonText, isAspectCustom && { color: accentColor }]} numberOfLines={1}>
                            {CONTENT_FIT_LABELS[contentFit]}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 7. Quick snapshot action (conditionally visible on bar, always in More) */}
                {showSnapshot && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onTakeSnapshot}
                        activeOpacity={0.7}
                        accessibilityLabel="Take Snapshot"
                    >
                        <Ionicons name="camera-outline" size={17} color="rgba(255, 255, 255, 0.85)" />
                        <Text style={styles.menuButtonText} numberOfLines={1}>Snapshot</Text>
                    </TouchableOpacity>
                )}

                {/* 8. Torrent Files (if multi-file torrent and wide screen; always in More) */}
                {showFiles && (
                    <TouchableOpacity
                        style={styles.menuButton}
                        onPress={onFilesOpen}
                        activeOpacity={0.7}
                        accessibilityLabel={`Files (${torrentFilesCount})`}
                    >
                        <Ionicons name="list-outline" size={16} color={accentColor} />
                        <Text style={[styles.menuButtonText, { color: accentColor }]} numberOfLines={1}>
                            {`Files (${torrentFilesCount})`}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* 9. More Options / Quick Settings (Always present at the end of the line) */}
                <TouchableOpacity
                    style={styles.menuButton}
                    onPress={onMoreOpen}
                    activeOpacity={0.7}
                    accessibilityLabel="More Options"
                >
                    <Ionicons
                        name="ellipsis-horizontal-circle-outline"
                        size={16}
                        color={isMoreActive ? accentColor : 'rgba(255, 255, 255, 0.85)'}
                    />
                    <Text style={[styles.menuButtonText, isMoreActive && { color: accentColor }]} numberOfLines={1}>
                        More
                    </Text>
                    {isMoreActive && (
                        <View style={[styles.activeDotIndicator, { backgroundColor: accentColor }]} />
                    )}
                </TouchableOpacity>
            </View>
        </View>
    );
});

// --- Memoized Episode List Row (Vega Parity) -----------------------------------
const PlayerEpisodeItem = React.memo(({
    ep,
    idx,
    isActive,
    fallbackUri,
    imdbId,
    onSelect,
    accentColor = '#3B82F6',
}) => {
    const [imgError, setImgError] = useState(false);
    const epSeason = ep?.season ?? 1;
    const epNumber = ep?.episodeNumber ?? ep?.episode ?? (idx + 1);

    let rawThumb = ep?.thumbnail || ep?.still_path || ep?.image || ep?.poster || null;
    if (rawThumb && typeof rawThumb === 'string') {
        rawThumb = rawThumb.trim();
        if (rawThumb.startsWith('//')) {
            rawThumb = `https:${rawThumb}`;
        } else if (/^http:\/\//i.test(rawThumb)) {
            rawThumb = rawThumb.replace(/^http:\/\//i, 'https://');
        } else if (!rawThumb.startsWith('http://') && !rawThumb.startsWith('https://')) {
            rawThumb = `https://image.tmdb.org/t/p/w300/${rawThumb.replace(/^\/+/, '')}`;
        }
    } else {
        rawThumb = null;
    }

    // High-resolution CDN Episode Still via Metahub (covers all IMDb series)
    const metahubEpisodeStill = (imdbId && /^tt\d+/.test(imdbId))
        ? `https://episodes.metahub.space/${imdbId}/${epSeason}/${epNumber}/w300.jpg`
        : null;

    const secureFallback = fallbackUri && typeof fallbackUri === 'string'
        ? (fallbackUri.startsWith('//') ? `https:${fallbackUri}` : (/^http:\/\//i.test(fallbackUri) ? fallbackUri.replace(/^http:\/\//i, 'https://') : fallbackUri))
        : null;

    const primaryUri = rawThumb || metahubEpisodeStill;
    useEffect(() => {
        setImgError(false);
    }, [primaryUri]);

    if (!ep) return null;
    const finalUri = (!imgError && primaryUri) ? primaryUri : secureFallback;

    return (
        <TouchableOpacity
            style={[
                styles.trackButton,
                { marginVertical: 4, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8 },
                isActive && styles.trackButtonActive,
                isActive && { backgroundColor: `${accentColor}26`, borderColor: accentColor },
            ]}
            onPress={() => onSelect({ ...ep, season: epSeason, episode: epNumber, episodeNumber: epNumber, title: ep.title || ep.name })}
            activeOpacity={0.75}
        >
            <View style={styles.episodeThumbWrapper}>
                {finalUri ? (
                    <Image
                        source={{ uri: finalUri }}
                        recyclingKey={finalUri}
                        style={styles.episodeThumb}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        onError={() => {
                            if (!imgError && secureFallback && finalUri !== secureFallback) {
                                setImgError(true);
                            }
                        }}
                    />
                ) : (
                    <View style={styles.episodeThumb}>
                        <Ionicons name="film-outline" size={16} color="rgba(255,255,255,0.4)" />
                    </View>
                )}
                <View style={styles.episodeThumbPill}>
                    <Text style={styles.episodeThumbPillText}>{`E${epNumber}`}</Text>
                </View>
            </View>
            <View style={{ flex: 1 }}>
                <Text style={[styles.trackButtonText, { marginLeft: 0, fontSize: 13 }, isActive && styles.trackButtonTextActive]} numberOfLines={1}>
                    {`S${epSeason} E${epNumber} • ${ep.title || ep.name || `Episode ${epNumber}`}`}
                </Text>
                {ep.overview || ep.description ? (
                    <Text style={[styles.fileSizeText, { fontSize: 11, marginTop: 2 }, isActive && styles.fileSizeTextActive]} numberOfLines={2}>
                        {ep.overview || ep.description}
                    </Text>
                ) : null}
            </View>
            {isActive && (
                <Ionicons name="play-circle" size={22} color={accentColor || '#3B82F6'} />
            )}
        </TouchableOpacity>
    );
});

export { ChipButton, LiveClockHud, BottomMenuRow, PlayerEpisodeItem };
