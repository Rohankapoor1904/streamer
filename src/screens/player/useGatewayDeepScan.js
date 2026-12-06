import { useEffect, useState } from 'react';
import { getGatewaySessionFromUrl } from './playerHelpers';

const MAX_DEEP_SCAN_ATTEMPTS = 20;
const BASE_POLL_INTERVAL_MS = 3000;
const MAX_POLL_INTERVAL_MS = 15000;

/**
 * Polls the embedded torrent gateway `/api/status` endpoint for multi-file
 * torrents so the user can switch files from the player Files modal.
 * Keyed strictly by (origin, infoHash) so switching fileIdx does not restart polling,
 * and caps/backs off polling to avoid infinite loops when offline or stalled.
 */
export const useGatewayDeepScan = (safeUrl) => {
    const [torrentFiles, setTorrentFiles] = useState([]);
    const [filesModalOpen, setFilesModalOpen] = useState(false);

    const session = getGatewaySessionFromUrl(safeUrl);
    const sessionOrigin = session?.origin || '';
    const sessionInfoHash = session?.infoHash || '';

    useEffect(() => {
        if (!sessionOrigin || !sessionInfoHash) {
            setTorrentFiles([]);
            return undefined;
        }
        let active = true;
        let pollTimer = null;
        let activeController = null;
        let attempt = 0;

        const scheduleNextPoll = () => {
            if (!active || attempt >= MAX_DEEP_SCAN_ATTEMPTS) return;
            const delayMs = Math.min(
                MAX_POLL_INTERVAL_MS,
                Math.round(BASE_POLL_INTERVAL_MS * Math.pow(1.5, Math.min(attempt - 1, 4)))
            );
            pollTimer = setTimeout(fetchStatus, delayMs);
        };

        const fetchStatus = async () => {
            if (!active) return;
            attempt += 1;
            activeController = typeof AbortController !== 'undefined' ? new AbortController() : null;
            try {
                const res = await fetch(
                    `${sessionOrigin}/api/status?infoHash=${encodeURIComponent(sessionInfoHash)}`,
                    activeController ? { signal: activeController.signal } : undefined
                );
                if (!active) return;
                if (res && res.ok === false) {
                    scheduleNextPoll();
                    return;
                }
                const data = await res.json();
                if (!active) return;
                if (data && (data.ok === true || data.status === 'ok') && Array.isArray(data.files) && data.files.length > 0) {
                    setTorrentFiles(data.files);
                    if (data.ready) {
                        return;
                    }
                }
            } catch (err) {
                if (err?.name === 'AbortError' || !active) return;
                console.warn('[PlayerScreen] Deep Scan fetch failed:', err);
            }
            scheduleNextPoll();
        };

        fetchStatus();

        return () => {
            active = false;
            if (pollTimer) clearTimeout(pollTimer);
            try { activeController?.abort(); } catch (_) { }
        };
    }, [sessionOrigin, sessionInfoHash]);

    return {
        torrentFiles,
        filesModalOpen,
        setFilesModalOpen,
    };
};
