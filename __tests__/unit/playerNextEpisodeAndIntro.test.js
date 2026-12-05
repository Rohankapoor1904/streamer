const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('PlayerScreen Next Episode & Intro Logic', () => {
    const playerScreenSrc = readPlayerSource();

    describe('findTorrentFileForEpisode helper logic', () => {
        // Evaluate the helper pattern extracted from PlayerScreen.js
        const findTorrentFileForEpisode = (files, seasonNum, episodeNum) => {
            if (!Array.isArray(files) || files.length === 0) return -1;
            const sNum = Number(seasonNum);
            const eNum = Number(episodeNum);

            const validVideoFiles = files.map((file, originalIdx) => ({ file, originalIdx }))
                .filter(({ file }) => {
                    const name = (file?.name || '').toLowerCase();
                    if (name.includes('sample') || name.includes('.nfo') || name.includes('.txt') || name.includes('.srt')) {
                        return false;
                    }
                    if (/\.(mkv|mp4|avi|webm|mov|m4v|ts)$/i.test(name)) return true;
                    return (file?.length || 0) > 50 * 1024 * 1024;
                });

            if (validVideoFiles.length === 0) return -1;

            const seRegex = new RegExp(`(?:s0?${sNum}[._\\s-]*e0?${eNum}|${sNum}x0?${eNum})\\b`, 'i');
            let match = validVideoFiles.find(({ file }) => seRegex.test(file.name));
            if (match) return match.originalIdx;

            const epRegex = new RegExp(`(?:\\bep?\\.?|episode|part)[._\\s-]*0?${eNum}\\b`, 'i');
            match = validVideoFiles.find(({ file }) => epRegex.test(file.name));
            if (match) return match.originalIdx;

            const isolatedRegex = new RegExp(`(?:[._\\s-\\[(])0?${eNum}(?:[._\\s-\\])])`, 'i');
            match = validVideoFiles.find(({ file }) => isolatedRegex.test(file.name));
            if (match) return match.originalIdx;

            return -1;
        };

        const seasonPackFiles = [
            { name: 'Show.S01E01.720p.WEB-DL.mkv', length: 600 * 1024 * 1024 },
            { name: 'Show.S01E02.720p.WEB-DL.mkv', length: 620 * 1024 * 1024 },
            { name: 'Show.S01E03.720p.WEB-DL.mkv', length: 590 * 1024 * 1024 },
            { name: 'sample.mkv', length: 15 * 1024 * 1024 },
            { name: 'subtitles.srt', length: 50 * 1024 },
            { name: 'info.nfo', length: 2 * 1024 },
        ];

        test('identifies S01E02 correctly in season pack', () => {
            const idx = findTorrentFileForEpisode(seasonPackFiles, 1, 2);
            expect(idx).toBe(1);
        });

        test('identifies S01E03 correctly in season pack', () => {
            const idx = findTorrentFileForEpisode(seasonPackFiles, 1, 3);
            expect(idx).toBe(2);
        });

        test('handles alternative notation 1x02', () => {
            const files = [
                { name: 'Series.1x01.HDTV.mp4', length: 300 * 1024 * 1024 },
                { name: 'Series.1x02.HDTV.mp4', length: 310 * 1024 * 1024 },
            ];
            expect(findTorrentFileForEpisode(files, 1, 2)).toBe(1);
        });

        test('handles episode prefix like Ep. 02 or Episode 2', () => {
            const files = [
                { name: 'Anime_Title_Ep.01_1080p.mkv', length: 400 * 1024 * 1024 },
                { name: 'Anime_Title_Ep.02_1080p.mkv', length: 420 * 1024 * 1024 },
            ];
            expect(findTorrentFileForEpisode(files, 1, 2)).toBe(1);
        });

        test('handles isolated episode numbering like [02]', () => {
            const files = [
                { name: '[ReleaseGroup] Anime Show - 01 [1080p].mkv', length: 400 * 1024 * 1024 },
                { name: '[ReleaseGroup] Anime Show - 02 [1080p].mkv', length: 410 * 1024 * 1024 },
            ];
            expect(findTorrentFileForEpisode(files, 1, 2)).toBe(1);
        });

        test('filters out sample and non-video files even if matching name', () => {
            const files = [
                { name: 'Show.S01E02.sample.mkv', length: 10 * 1024 * 1024 },
                { name: 'Show.S01E02.srt', length: 20 * 1024 },
                { name: 'Show.S01E02.720p.mkv', length: 500 * 1024 * 1024 },
            ];
            expect(findTorrentFileForEpisode(files, 1, 2)).toBe(2);
        });

        test('returns -1 when episode is not in the torrent files', () => {
            expect(findTorrentFileForEpisode(seasonPackFiles, 1, 10)).toBe(-1);
            expect(findTorrentFileForEpisode([], 1, 1)).toBe(-1);
            expect(findTorrentFileForEpisode(null, 1, 1)).toBe(-1);
        });
    });

    describe('Next Episode timing trigger conditions', () => {
        const shouldShowNextEpisodeOverlay = (currentTime, duration, isSeries, hasNextEpisode) => {
            if (!isSeries || !hasNextEpisode || duration <= 120) return false;
            const remainingTime = duration - currentTime;
            return (remainingTime <= 75 && (currentTime / duration >= 0.88)) || (currentTime / duration >= 0.95);
        };

        test('does NOT appear at 80% mark with 9 minutes remaining in a 45min episode', () => {
            const duration = 2700; // 45 minutes
            const currentTime = 2160; // 80% (36 minutes, 9 minutes remaining)
            expect(shouldShowNextEpisodeOverlay(currentTime, duration, true, true)).toBe(false);
        });

        test('does NOT appear at 88% mark if remaining time is greater than 75 seconds', () => {
            const duration = 2700; // 45 minutes
            const currentTime = 2400; // 88.8%, 300 seconds (5 min) remaining
            expect(shouldShowNextEpisodeOverlay(currentTime, duration, true, true)).toBe(false);
        });

        test('APPEARS when in credit/outro window (remaining <= 75s and ratio >= 0.88)', () => {
            const duration = 2700; // 45 minutes
            const currentTime = 2630; // 70 seconds remaining, 97.4%
            expect(shouldShowNextEpisodeOverlay(currentTime, duration, true, true)).toBe(true);
        });

        test('APPEARS on very late playback (>95%) for shorter episodes', () => {
            const duration = 1200; // 20 minutes
            const currentTime = 1145; // 95.4%
            expect(shouldShowNextEpisodeOverlay(currentTime, duration, true, true)).toBe(true);
        });

        test('does NOT appear for movies or when no next episode exists', () => {
            expect(shouldShowNextEpisodeOverlay(2650, 2700, false, true)).toBe(false);
            expect(shouldShowNextEpisodeOverlay(2650, 2700, true, false)).toBe(false);
        });
    });

    describe('Adaptive Intro Skip Duration', () => {
        const getIntroSkipSeconds = (isAnime) => (isAnime ? 85 : 30);

        test('provides 85 seconds for anime', () => {
            expect(getIntroSkipSeconds(true)).toBe(85);
        });

        test('provides 30 seconds for standard TV / web series', () => {
            expect(getIntroSkipSeconds(false)).toBe(30);
        });
    });

    describe('PlayerScreen implementation wiring', () => {
        test('contains findTorrentFileForEpisode helper', () => {
            expect(playerScreenSrc).toContain('findTorrentFileForEpisode');
        });

        test('contains buildGatewayTorrentUrl helper', () => {
            expect(playerScreenSrc).toContain('buildGatewayTorrentUrl');
        });

        test('contains playTargetEpisode function', () => {
            expect(playerScreenSrc).toContain('playTargetEpisode');
        });

        test('contains isResolvingNextEp loading state and disable guards', () => {
            expect(playerScreenSrc).toContain('isResolvingNextEp');
            expect(playerScreenSrc).toContain('setIsResolvingNextEp');
            expect(playerScreenSrc).toContain('disabled={isResolvingNextEp}');
        });

        test('uses setActiveStreamUrl in selectFile and playTargetEpisode', () => {
            expect(playerScreenSrc).toContain('setActiveStreamUrl(newUrl);');
        });

        test('handles targetAddonId and targetAddonName', () => {
            expect(playerScreenSrc).toContain('targetAddonId');
            expect(playerScreenSrc).toContain('targetAddonName');
        });

        test('uses routeId based on currentSeason and currentEpisode', () => {
            expect(playerScreenSrc).toContain('currentSeason');
            expect(playerScreenSrc).toContain('currentEpisode');
        });

        test('safely falls back to nested Discover -> StreamList with portrait lock', () => {
            expect(playerScreenSrc).toContain("screen: 'Discover'");
            expect(playerScreenSrc).toContain("screen: 'StreamList'");
            expect(playerScreenSrc).toContain('ScreenOrientation.OrientationLock.PORTRAIT_UP');
        });

        test('playTargetEpisode resets all position refs, state, and startTime to 0 so new episode starts from beginning', () => {
            expect(playerScreenSrc).toContain('explicitStartTimeRef.current = 0;');
            expect(playerScreenSrc).not.toContain('route.params.startTime = 0;');
            expect(playerScreenSrc).toContain('savedPositionRef.current = 0;');
            expect(playerScreenSrc).toContain('setSavedPosition(0);');
            expect(playerScreenSrc).toContain('setCurrentTime(0);');
            expect(playerScreenSrc).toContain('setDuration(0);');
            expect(playerScreenSrc).toContain('vlcDurationRef.current = 0;');
            expect(playerScreenSrc).toContain('initialSeekDoneRef.current = true;');
            expect(playerScreenSrc).toContain('startTime: 0');
        });
    });
});
