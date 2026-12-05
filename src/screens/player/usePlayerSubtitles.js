import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
    searchOnlineSubtitles as fetchOnlineSubtitles,
    downloadSubtitleToCache,
} from '../../utils/subtitleSearch';

/**
 * Manages embedded VLC subtitle track selection, local SRT/VTT file picking,
 * and online OpenSubtitles search & download-to-cache for PlayerScreen.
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
            setExternalSubtitleUri(asset.uri);
            setExternalSubtitleName(name);
            Alert.alert('Subtitle added', name);
        } catch (e) {
            console.warn('[PlayerScreen] pickExternalSubtitle error:', e?.message || e);
        }
    }, []);

    const clearExternalSubtitle = useCallback(() => {
        downloadRequestIdRef.current += 1;
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
    }, []);

    const resetSubtitles = useCallback(() => {
        searchRequestIdRef.current += 1;
        downloadRequestIdRef.current += 1;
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
        resetSubtitles,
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
