import { useEffect, useState } from 'react';
import { getGatewaySessionFromUrl } from './playerHelpers';

/**
 * Polls the embedded torrent gateway `/api/status` endpoint for multi-file
 * torrents so the user can switch files from the player Files modal.
 */
export const useGatewayDeepScan = (safeUrl) => {
    const [torrentFiles, setTorrentFiles] = useState([]);
    const [filesModalOpen, setFilesModalOpen] = useState(false);

    useEffect(() => {
        const session = getGatewaySessionFromUrl(safeUrl);
        if (!session) {
            setTorrentFiles([]);
            return undefined;
        }
        let active = true;
        let pollTimer = null;

        const fetchStatus = async () => {
            try {
                const res = await fetch(`${session.origin}/api/status?infoHash=${encodeURIComponent(session.infoHash)}`);
                if (!active) return;
                const data = await res.json();
                if (data && data.status === 'ok' && data.files && data.files.length > 0) {
                    setTorrentFiles(data.files);
                    if (data.ready) {
                        return;
                    }
                }
            } catch (err) {
                console.warn('[PlayerScreen] Deep Scan fetch failed:', err);
            }
            if (active) {
                pollTimer = setTimeout(fetchStatus, 3000);
            }
        };

        fetchStatus();

        return () => {
            active = false;
            if (pollTimer) clearTimeout(pollTimer);
        };
    }, [safeUrl]);

    return {
        torrentFiles,
        filesModalOpen,
        setFilesModalOpen,
    };
};
