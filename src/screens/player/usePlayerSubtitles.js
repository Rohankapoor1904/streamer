import { useCallback, useEffect, useState } from 'react';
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

    useEffect(() => {
        if (defaultQuery) {
            setOnlineSubQuery(defaultQuery);
        }
    }, [defaultQuery]);

    const pickExternalSubtitle = useCallback(async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: [
                    'text/plain',
                    'text/vtt',
                    'application/x-subrip',
                    'text/srt',
                    'application/ttml+xml',
                ],
                copyToCacheDirectory: true,
                multiple: false,
            });
            if (result.canceled || !result.assets || result.assets.length === 0) return;
            const asset = result.assets[0];
            const name = asset.name || '';
            const lower = name.toLowerCase();
            if (!/\.(srt|vtt|ttml|dfxp|xml|ass|ssa|sub)$/i.test(lower)) {
                Alert.alert('Unsupported file', 'Please pick a .srt, .vtt or .ttml subtitle file.');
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
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
    }, []);

    const resetSubtitles = useCallback(() => {
        setExternalSubtitleUri(null);
        setExternalSubtitleName('');
        setSelectedTextTrack(-1);
        setAvailableTextTracks([]);
        setOnlineSubResults([]);
        setOnlineSubError('');
        setDownloadingSubId(null);
    }, []);

    const runOnlineSubtitleSearch = useCallback(async (overrideLang) => {
        const langToUse = overrideLang || onlineSubLang;
        if (onlineSubLoading) return;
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
            setOnlineSubResults(results);
            if (results.length === 0) {
                setOnlineSubError('No matching subtitles found.');
            }
        } catch (e) {
            setOnlineSubError(e?.message || 'Subtitle search failed');
            setOnlineSubResults([]);
        } finally {
            setOnlineSubLoading(false);
        }
    }, [imdbId, onlineSubQuery, isSeries, season, episode, onlineSubLang, onlineSubLoading]);

    const applyOnlineSubtitle = useCallback(async (item) => {
        if (!item || downloadingSubId) return;
        setDownloadingSubId(item.id);
        setOnlineSubError('');
        try {
            const downloaded = await downloadSubtitleToCache(item);
            setExternalSubtitleUri(downloaded.uri);
            setExternalSubtitleName(downloaded.name);
            setOnlineSubOpen(false);
            setSubtitleMenuOpen(false);
            showQuickToast?.(`Subtitle loaded: ${downloaded.name}`, 'chatbox-ellipses');
        } catch (e) {
            setOnlineSubError(e?.message || 'Could not download subtitle');
        } finally {
            setDownloadingSubId(null);
        }
    }, [downloadingSubId, showQuickToast]);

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
