import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { extractLangCode } from './playerHelpers';
import { usePlayerSubtitles } from './usePlayerSubtitles';

/**
 * Pure helper: matches a preferred audio language (e.g. "English", "hindi", "jpn")
 * against VLC's reported audio track list. Returns track.id or -1 for default.
 */
export const matchPreferredAudioTrackId = (tracks, preferredLang) => {
    if (!Array.isArray(tracks) || tracks.length === 0) return -1;
    if (!preferredLang || preferredLang === 'None') return -1;
    const targetLang = String(preferredLang).toLowerCase();
    const matched = tracks.find((t) => {
        if (!t || t.id === undefined || t.id === -1) return false;
        const name = String(t.name || '').toLowerCase();
        if (name.includes(targetLang)) return true;
        if (targetLang === 'english' && (name.includes('eng') || name.includes('en'))) return true;
        if (targetLang === 'spanish' && (name.includes('spa') || name.includes('es') || name.includes('esp'))) return true;
        if (targetLang === 'french' && (name.includes('fre') || name.includes('fra') || name.includes('fr'))) return true;
        if (targetLang === 'german' && (name.includes('ger') || name.includes('deu') || name.includes('de'))) return true;
        if (targetLang === 'hindi' && (name.includes('hin') || name.includes('hi'))) return true;
        if (targetLang === 'italian' && (name.includes('ita') || name.includes('it'))) return true;
        if (targetLang === 'portuguese' && (name.includes('por') || name.includes('pt'))) return true;
        if (targetLang === 'russian' && (name.includes('rus') || name.includes('ru'))) return true;
        if (targetLang === 'japanese' && (name.includes('jpn') || name.includes('ja'))) return true;
        if (targetLang === 'korean' && (name.includes('kor') || name.includes('ko'))) return true;
        if (targetLang === 'chinese' && (name.includes('chi') || name.includes('zho') || name.includes('zh'))) return true;
        return false;
    });
    return matched ? matched.id : -1;
};

/**
 * Vega-parity `useStreamTrackSelections` equivalent for ADM's VLC player:
 * coordinates embedded audio & subtitle track lists, enforces "None" subtitle
 * mode, persists remembered language preferences, and resets stale tracks
 * atomically whenever the active stream changes.
 */
export const usePlayerTracks = ({
    imdbId = '',
    defaultQuery = '',
    isSeries = false,
    season = null,
    episode = null,
    audioLanguageSetting = null,
    languages = null,
    languageUrls = null,
    safeUrl = '',
    showQuickToast,
} = {}) => {
    const subtitles = usePlayerSubtitles({
        imdbId,
        defaultQuery,
        isSeries,
        season,
        episode,
        showQuickToast,
    });

    const preferredAudioLangRef = useRef(null);
    const userChoseDefaultAudioRef = useRef(false);
    const nonDefaultAudioActiveRef = useRef(false);
    const [selectedVlcAudioTrack, setSelectedVlcAudioTrack] = useState(-1);
    if (selectedVlcAudioTrack !== -1) {
        nonDefaultAudioActiveRef.current = true;
    }
    const [availableAudioTracks, setAvailableAudioTracks] = useState([]);
    const [selectedAudioIndex, setSelectedAudioIndex] = useState(0);

    const rememberAudioTrack = useCallback((track) => {
        if (!track) return;
        userChoseDefaultAudioRef.current = false;
        nonDefaultAudioActiveRef.current = true;
        AsyncStorage.setItem('@adm_last_audio_track_id', String(track.id));
        const langCode = extractLangCode(track.name || '');
        if (langCode) {
            AsyncStorage.setItem('@adm_last_audio_lang', langCode);
            preferredAudioLangRef.current = langCode;
        }
    }, []);

    const selectDefaultAudioTrack = useCallback(() => {
        userChoseDefaultAudioRef.current = true;
        preferredAudioLangRef.current = null;
        AsyncStorage.removeItem('@adm_last_audio_lang').catch(() => {});
        AsyncStorage.removeItem('@adm_last_audio_track_id').catch(() => {});
        setSelectedVlcAudioTrack(-1);
    }, []);

    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const lang = await AsyncStorage.getItem('@adm_last_audio_lang');
                if (mounted && lang) preferredAudioLangRef.current = lang;
            } catch (_) {}
        })();
        return () => { mounted = false; };
    }, []);

    const audioLanguages = useMemo(
        () => languages || (languageUrls ? Object.keys(languageUrls) : ['Original']),
        [languages, languageUrls],
    );

    const audioUrl = useMemo(() => {
        if (!languageUrls) return safeUrl;
        if (Array.isArray(languageUrls)) return languageUrls[selectedAudioIndex] || safeUrl;
        return languageUrls[audioLanguages[selectedAudioIndex]] || safeUrl;
    }, [languageUrls, selectedAudioIndex, audioLanguages, safeUrl]);

    useEffect(() => {
        if (!audioLanguageSetting || audioLanguageSetting === 'None') {
            setSelectedAudioIndex(0);
            return;
        }
        const preferredLang = String(audioLanguageSetting).toLowerCase();
        const matchIdx = audioLanguages.findIndex((lang) => {
            const l = String(lang).toLowerCase();
            if (l.includes(preferredLang)) return true;
            if (preferredLang === 'english' && (l.includes('eng') || l.includes('en'))) return true;
            if (preferredLang === 'spanish' && (l.includes('spa') || l.includes('es') || l.includes('esp'))) return true;
            if (preferredLang === 'french' && (l.includes('fre') || l.includes('fra') || l.includes('fr'))) return true;
            if (preferredLang === 'german' && (l.includes('ger') || l.includes('deu') || l.includes('de'))) return true;
            if (preferredLang === 'hindi' && (l.includes('hin') || l.includes('hi'))) return true;
            if (preferredLang === 'italian' && (l.includes('ita') || l.includes('it'))) return true;
            if (preferredLang === 'portuguese' && (l.includes('por') || l.includes('pt'))) return true;
            if (preferredLang === 'russian' && (l.includes('rus') || l.includes('ru'))) return true;
            if (preferredLang === 'japanese' && (l.includes('jpn') || l.includes('ja'))) return true;
            if (preferredLang === 'korean' && (l.includes('kor') || l.includes('ko'))) return true;
            if (preferredLang === 'chinese' && (l.includes('chi') || l.includes('zho') || l.includes('zh'))) return true;
            return false;
        });
        setSelectedAudioIndex(matchIdx !== -1 ? matchIdx : 0);
    }, [audioLanguages, audioLanguageSetting]);

    const syncLoadedTracks = useCallback((meta) => {
        if (meta?.textTracks && Array.isArray(meta.textTracks)) {
            subtitles.syncLoadedTextTracks(meta.textTracks);
        }
        if (meta?.audioTracks && Array.isArray(meta.audioTracks)) {
            const realTracks = meta.audioTracks.filter(t => t && t.id !== undefined && t.id !== -1);
            setAvailableAudioTracks(realTracks);
            setSelectedVlcAudioTrack((current) => {
                if (current !== -1 && realTracks.some(t => t.id === current)) {
                    return current;
                }
                if (userChoseDefaultAudioRef.current) {
                    return -1;
                }
                const preferredLang = audioLanguageSetting || preferredAudioLangRef.current;
                const matchedId = matchPreferredAudioTrackId(realTracks, preferredLang);
                if (matchedId !== -1) {
                    nonDefaultAudioActiveRef.current = true;
                }
                return matchedId;
            });
        }
    }, [subtitles.syncLoadedTextTracks, audioLanguageSetting]);

    const resetTracksForStreamSwitch = useCallback(() => {
        subtitles.resetSubtitlesForStreamSwitch();
        userChoseDefaultAudioRef.current = false;
        nonDefaultAudioActiveRef.current = false;
        setAvailableAudioTracks([]);
        setSelectedVlcAudioTrack(-1);
    }, [subtitles.resetSubtitlesForStreamSwitch]);

    // ReactVlcPlayerView.setAudioTrack ignores track < 0, so once a non-default
    // track has been active we pass the first valid track ID to restore Default.
    const defaultVlcAudioTrackId = useMemo(() => {
        const firstReal = availableAudioTracks.find(t => typeof t?.id === 'number' && t.id >= 0);
        return firstReal ? firstReal.id : undefined;
    }, [availableAudioTracks]);

    const vlcAudioTrackProp = availableAudioTracks.length > 0 && selectedVlcAudioTrack !== -1
        ? selectedVlcAudioTrack
        : (nonDefaultAudioActiveRef.current && defaultVlcAudioTrackId !== undefined ? defaultVlcAudioTrackId : undefined);

    return {
        ...subtitles,
        preferredAudioLangRef,
        selectedVlcAudioTrack,
        setSelectedVlcAudioTrack,
        vlcAudioTrackProp,
        availableAudioTracks,
        setAvailableAudioTracks,
        selectedAudioIndex,
        setSelectedAudioIndex,
        audioLanguages,
        audioUrl,
        rememberAudioTrack,
        selectDefaultAudioTrack,
        syncLoadedTracks,
        resetTracksForStreamSwitch,
    };
};
