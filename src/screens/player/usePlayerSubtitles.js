import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
    searchOnlineSubtitles as fetchOnlineSubtitles,
    downloadSubtitleToCache,
} from '../../utils/subtitleSearch';
import { extractLangCode } from './playerHelpers';

/**
 * Pure helper: resolves the active embedded text track ID for a new stream's
 * subtitle track list while strictly honoring `"none"` (off) mode.
 */
export const resolvePreferredTextTrack = (tracks, preferredLang = 'none') => {
    if (!Array.isArray(tracks) || tracks.length === 0) return -1;
    if (!preferredLang || preferredLang === 'none' || preferredLang === 'external') {
        return -1;
    }
    const target = String(preferredLang).toLowerCase();
    const matched = tracks.find((t) => {
        if (!t || t.id === undefined || t.id === -1) return false;
        const name = String(t.name || '').toLowerCase();
        const code = extractLangCode(name);
        if (code && code === target) return true;
        return name.includes(target);
    });
    return matched && typeof matched.id === 'number' ? matched.id : -1;
};

/**
 * Manages embedded VLC subtitle track selection, local SRT/VTT file picking,
 * strict "None" enforcement, and online OpenSubtitles search & download-to-cache
 * for PlayerScreen.
 */
export const usePlayerSubtitles = ({
    imdbId = '',
    defaultQuery = '',
    isSeries = false,
    season = null,
    episode = null,
    showQuickToast,
} = {}) => {
    const [externalSubtitleUri, setExternalSubtitleUri] = useState(null);
    const [externalSubtitleName, setExternalSubtitleName] = useState('');
    const [selectedTextTrack, setSelectedTextTrack] = useState(-1);
    const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
    const [availableTextTracks, setAvailableTextTracks] = useState([]);

    const [onlineSubOpen, setOnlineSubOpen] = useState(false);
    const [onlineSubQuery, setOnlineSubQuery] = useState(defaultQuery || '');
    const [onlineSubLang, setOnlineSubLang] = useState('eng');
    const [onlineSubResults, setOnlineSubResults] = useState([]);
    const [onlineSubLoading, setOnlineSubLoading] = useState(false);
    const [onlineSubError, setOnlineSubError] = useState('');
    const [downloadingSubId, setDownloadingSubId] = useState(null);

    const isMountedRef = useRef(true);
    const searchRequestIdRef = useRef(0);
    const downloadRequestIdRef = useRef(0);
    // Strict default: subtitles stay disabled ('none') until explicitly chosen by the user.
    const preferredSubtitleLangRef = useRef('none');
    const prevMediaKeyRef = useRef(`${imdbId}|${isSeries ? 1 : 0}|${season ?? ''}|${episode ?? ''}`);

    useEffect(() => () => {
        isMountedRef.current = false;
        searchRequestIdRef.current += 1;
        downloadRequestIdRef.current += 1;
    }, []);

    useEffect(() => {
        if (defaultQuery) {
            setOnlineSubQuery(defaultQuery);
        }
    }, [defaultQuery]);

    // Clear stale subtitle results and cancel in-flight lookups on episode/media change
    useEffect(() => {
        const nextKey = `${imdbId}|${isSeries ? 1 : 0}|${season ?? ''}|${episode ?? ''}`;
        if (prevMediaKeyRef.current === nextKey) return;
        prevMediaKeyRef.current = nextKey;
        searchRequestIdRef.current += 1;
        downloadRequestIdRef.current += 1;
        setOnlineSubResults([]);
        setOnlineSubError('');
        setOnlineSubLoading(false);
        setDownloadingSubId(null);
    }, [imdbId, isSeries, season, episode]);

    const pickExternalSubtitle = useCallback(async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                // Android frequently serves .srt/.ass/.ssa/.sub as application/octet-stream,
                // so allow any file type and validate strictly by file extension below.
                type: '*/*',
                copyToCacheDirectory: true,
                multiple: false,
            });
            if (!isMountedRef.current || result.canceled || !result.assets || result.assets.length === 0) return;
            const asset = result.assets[0];
            const name = asset.name || '';
            const lower = name.toLowerCase();
            if (!/\.(srt|vtt|ttml|dfxp|xml|ass|ssa|sub)$/i.test(lower)) {
                Alert.alert('Unsupported file', 'Please pick a .srt, .vtt, .ass, .ssa, .sub or .ttml subtitle file.');
                return;
            }
            preferredSubtitleLangRef.current = 'external';
            setSelectedTextTrack(-1);
            setExternalSubtitleUri(asset.uri);
            setExternalSubtitleName(name);
            Alert.alert('Subtitle added', name);
        } catch (e) {
            console.warn('[PlayerScreen] pickExternalSubtitle error:', e?.message || e);
        }
    }, []);

    const clearExternalSubtitle = useCallback(() => {
        downloadRequestIdRef.current += 1;
        if (preferredSubtitleLangRef.current === 'external') {
            preferredSubtitleLangRef.current = 'none';
        }
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
    }, []);

    const disableSubtitles = useCallback(() => {
        downloadRequestIdRef.current += 1;
        preferredSubtitleLangRef.current = 'none';
        setSelectedTextTrack(-1);
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
    }, []);

    const selectEmbeddedSubtitleTrack = useCallback((trackId, trackName = '') => {
        const numericId = typeof trackId === 'number' ? trackId : Number(trackId);
        if (!Number.isFinite(numericId) || numericId === -1) {
            disableSubtitles();
            return;
        }
        const lang = extractLangCode(trackName) || String(trackName || '').trim().toLowerCase() || 'custom';
        preferredSubtitleLangRef.current = lang;
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
        setSelectedTextTrack(numericId);
    }, [disableSubtitles]);

    const syncLoadedTextTracks = useCallback((rawTracks) => {
        if (!Array.isArray(rawTracks)) return;
        const realTracks = rawTracks.filter(t => t && t.id !== -1 && t.id !== undefined);
        setAvailableTextTracks(realTracks);
        if (preferredSubtitleLangRef.current === 'none') {
            setSelectedTextTrack(-1);
            return;
        }
        if (preferredSubtitleLangRef.current === 'external') {
            setSelectedTextTrack(-1);
            return;
        }
        const matchedId = resolvePreferredTextTrack(realTracks, preferredSubtitleLangRef.current);
        setSelectedTextTrack(matchedId);
    }, []);

    const resetSubtitlesForStreamSwitch = useCallback(() => {
        setSelectedTextTrack(-1);
        setAvailableTextTracks([]);
    }, []);

    const resetSubtitles = useCallback(() => {
        searchRequestIdRef.current += 1;
        downloadRequestIdRef.current += 1;
        if (preferredSubtitleLangRef.current === 'external') {
            preferredSubtitleLangRef.current = 'none';
        }
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
        setSelectedTextTrack(-1);
        setAvailableTextTracks([]);
        setOnlineSubResults([]);
        setOnlineSubError('');
        setOnlineSubLoading(false);
        setDownloadingSubId(null);
    }, []);

    const runOnlineSubtitleSearch = useCallback(async (overrideLang) => {
        const langToUse = overrideLang || onlineSubLang;
        const reqId = ++searchRequestIdRef.current;
        setOnlineSubLoading(true);
        setOnlineSubError('');
        try {
            const results = await fetchOnlineSubtitles({
                imdbId,
                query: onlineSubQuery,
                isSeries,
                season,
                episode,
                lang: langToUse,
            });
            if (!isMountedRef.current || searchRequestIdRef.current !== reqId) return;
            setOnlineSubResults(results);
            if (results.length === 0) {
                setOnlineSubError('No matching subtitles found.');
            }
        } catch (e) {
            if (!isMountedRef.current || searchRequestIdRef.current !== reqId) return;
            setOnlineSubError(e?.message || 'Subtitle search failed');
            setOnlineSubResults([]);
        } finally {
            if (isMountedRef.current && searchRequestIdRef.current === reqId) {
                setOnlineSubLoading(false);
            }
        }
    }, [imdbId, onlineSubQuery, isSeries, season, episode, onlineSubLang]);

    const applyOnlineSubtitle = useCallback(async (item) => {
        if (!item) return;
        const reqId = ++downloadRequestIdRef.current;
        setDownloadingSubId(item.id);
        setOnlineSubError('');
        try {
            const downloaded = await downloadSubtitleToCache(item);
            if (!isMountedRef.current || downloadRequestIdRef.current !== reqId) return;
            preferredSubtitleLangRef.current = 'external';
            setSelectedTextTrack(-1);
            setExternalSubtitleUri(downloaded.uri);
            setExternalSubtitleName(downloaded.name);
            setOnlineSubOpen(false);
            setSubtitleMenuOpen(false);
            showQuickToast?.(`Subtitle loaded: ${downloaded.name}`, 'chatbox-ellipses');
        } catch (e) {
            if (!isMountedRef.current || downloadRequestIdRef.current !== reqId) return;
            setOnlineSubError(e?.message || 'Could not download subtitle');
        } finally {
            if (isMountedRef.current && downloadRequestIdRef.current === reqId) {
                setDownloadingSubId(null);
            }
        }
    }, [showQuickToast]);

    const openOnlineSubtitleSearch = useCallback(() => {
        setSubtitleMenuOpen(false);
        setOnlineSubOpen(true);
        if (onlineSubResults.length === 0 && (imdbId || onlineSubQuery.trim())) {
            void runOnlineSubtitleSearch();
        }
    }, [imdbId, onlineSubQuery, onlineSubResults.length, runOnlineSubtitleSearch]);

    return {
        externalSubtitleUri,
        externalSubtitleName,
        selectedTextTrack,
        setSelectedTextTrack,
        subtitleMenuOpen,
        setSubtitleMenuOpen,
        availableTextTracks,
        setAvailableTextTracks,
        pickExternalSubtitle,
        clearExternalSubtitle,
        disableSubtitles,
        selectEmbeddedSubtitleTrack,
        syncLoadedTextTracks,
        resetSubtitlesForStreamSwitch,
        resetSubtitles,
        preferredSubtitleLangRef,
        onlineSubOpen,
        setOnlineSubOpen,
        onlineSubQuery,
        setOnlineSubQuery,
        onlineSubLang,
        setOnlineSubLang,
        onlineSubResults,
        onlineSubLoading,
        onlineSubError,
        downloadingSubId,
        runOnlineSubtitleSearch,
        applyOnlineSubtitle,
        openOnlineSubtitleSearch,
    };
};
