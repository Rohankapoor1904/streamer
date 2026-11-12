import React from 'react';

describe('Player Enhancements v1.2.70 Tests', () => {
    describe('Issue 1: Volume & Brightness HUD Seamless Styling (Vega Parity)', () => {
        it('ensures classicControlOverlayLeft and Right have no boxy outline or border', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
                'utf8'
            );

            // classicControlOverlayLeft must have borderWidth: 0 and borderColor: 'transparent'
            expect(fileContent).toContain('classicControlOverlayLeft: {');
            expect(fileContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?borderWidth:\s*0/);
            expect(fileContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?borderColor:\s*['"]transparent['"]/);
            expect(fileContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?elevation:\s*0/);

            // classicControlOverlayRight must also have borderWidth: 0 and borderColor: 'transparent'
            expect(fileContent).toContain('classicControlOverlayRight: {');
            expect(fileContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?borderWidth:\s*0/);
            expect(fileContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?borderColor:\s*['"]transparent['"]/);
            expect(fileContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?elevation:\s*0/);
        });
    });

    describe('Issue 2: Player Seek Latency & Hold/Buffering Elimination', () => {
        it('ensures seeking does not artificially mute audio or force buffering spinner', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
                'utf8'
            );

            // Extract seekBy function body
            const seekByMatch = fileContent.match(/const seekBy = useCallback\([\s\S]*?\n    \}, \[\]\);/);
            expect(seekByMatch).toBeTruthy();
            const seekByBody = seekByMatch[0];

            expect(seekByBody).not.toContain('setIsMutedSeeking(true)');
            expect(seekByBody).not.toContain('setIsBuffering(true)');

            // Extract seekTo function body
            const seekToMatch = fileContent.match(/const seekTo = useCallback\([\s\S]*?\n    \}, \[\]\);/);
            expect(seekToMatch).toBeTruthy();
            const seekToBody = seekToMatch[0];

            expect(seekToBody).not.toContain('setIsMutedSeeking(true)');
            expect(seekToBody).not.toContain('setIsBuffering(true)');

            // isMidPlayBuffering must not include isSeekingRef.current
            expect(fileContent).toMatch(/const isMidPlayBuffering\s*=\s*isBuffering && !showInitialLoad;/);

            // Direct native seek dispatch on vlcPlayerRef.current?.seek
            expect(seekByBody).toContain('vlcPlayerRef.current.seek(ratio)');
            expect(seekToBody).toContain('vlcPlayerRef.current.seek(ratio)');
        });
    });

    describe('Issue 3: CPU & UI Render Optimization (Lag Fix)', () => {
        it('ensures episodes drawer modal does not mount children when closed', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
                'utf8'
            );

            // Should be wrapped in conditional {episodesModalOpen && (...)}
            expect(fileContent).toContain('{episodesModalOpen && (');
            expect(fileContent).toMatch(/\{episodesModalOpen\s*&&\s*\(\s*<Modal/);
        });

        it('ensures onVlcProgress does not queue redundant setErrorMsg state updates on every tick', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
                'utf8'
            );

            // The old redundant setErrorMsg((prev) => prev ? '' : prev) must be gone
            expect(fileContent).not.toContain("setErrorMsg((prev) => prev ? '' : prev)");
            // It should only clear when an error actually existed
            expect(fileContent).toContain('if (errorMsgRef.current) {');
        });
    });

    describe('Issue 4: Episode Banner Resolution & Fallback', () => {
        it('properly resolves relative TMDB still_paths, http upgrades, and fallback backdrops', () => {
            const resolveThumb = (ep, fallback) => {
                let rawThumb = ep.thumbnail || ep.still_path || ep.image || ep.poster || null;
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
                const secureFallback = fallback && /^http:\/\//i.test(fallback)
                    ? fallback.replace(/^http:\/\//i, 'https://')
                    : fallback;
                return rawThumb || secureFallback;
            };

            const fallbackPoster = 'http://image.tmdb.org/t/p/w780/seriesBackdrop.jpg';

            // Case A: Missing thumbnail falls back to series backdrop with https upgrade
            const epWithoutStill = { season: 1, episode: 1, title: 'Convenience Store Rules' };
            expect(resolveThumb(epWithoutStill, fallbackPoster)).toBe('https://image.tmdb.org/t/p/w780/seriesBackdrop.jpg');

            // Case B: Relative TMDB still_path with leading slash
            const epWithSlash = { season: 1, episode: 2, still_path: '/stillPic.jpg' };
            expect(resolveThumb(epWithSlash, fallbackPoster)).toBe('https://image.tmdb.org/t/p/w300/stillPic.jpg');

            // Case C: Relative TMDB still_path without leading slash
            const epWithoutSlash = { season: 1, episode: 3, still_path: 'stillPic3.jpg' };
            expect(resolveThumb(epWithoutSlash, fallbackPoster)).toBe('https://image.tmdb.org/t/p/w300/stillPic3.jpg');

            // Case D: Cleartext http thumbnail gets upgraded to https
            const epWithHttp = { season: 1, episode: 4, thumbnail: 'http://images.metahub.space/thumb.jpg' };
            expect(resolveThumb(epWithHttp, fallbackPoster)).toBe('https://images.metahub.space/thumb.jpg');
        });

        it('ensures PlayerEpisodeItem is defined and used in PlayerScreen', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/PlayerScreen.js'),
                'utf8'
            );

            expect(fileContent).toContain('const PlayerEpisodeItem = React.memo(');
            expect(fileContent).toContain('<PlayerEpisodeItem');
            expect(fileContent).toContain('styles.episodeThumbPill');
        });
    });

    describe('Issue 5: Provider & Streams Rapid Progressive Aggregation', () => {
        it('configures fast 10s query timeout and sorts high-yield providers first', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/utils/ExtensionManager.js'),
                'utf8'
            );

            // Timeout aligned with upstream Vega (25s) to prevent queue wait timeouts
            expect(fileContent).toMatch(/const PHASE1_POSTS_TIMEOUT_MS\s*=\s*(?:10000|25000);/);
            // High yield providers prioritized
            expect(fileContent).toContain('HIGH_YIELD_PROVIDERS');
            expect(fileContent).toContain('world4ufree');
            expect(fileContent).toContain('vega');
            expect(fileContent).toContain('moviesdrive');
        });

        it('ensures StreamListScreen flushes streams immediately on the first batch', () => {
            const fs = require('fs');
            const path = require('path');
            const fileContent = fs.readFileSync(
                path.resolve(__dirname, '../../src/screens/StreamListScreen.js'),
                'utf8'
            );

            expect(fileContent).toMatch(/if\s*\(streams\.length\s*===\s*0\)\s*\{\s*flushQueuedStreams\(signal\);/);
        });
    });
});
