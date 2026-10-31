import {
    standardHeight,
    getPlaybackQuality,
    getQualityIconName,
    cleanServerTitle,
    findSameServer,
    STANDARD_RESOLUTIONS,
} from '../../src/utils/playbackQuality';

describe('Vega-Parity Playback Quality & Resolution Engine Tests', () => {
    describe('1. standardHeight (Widescreen Letterbox & Aspect Classification)', () => {
        it('accurately resolves standard 16:9 formats', () => {
            expect(standardHeight({ width: 1920, height: 1080 })).toBe(1080);
            expect(standardHeight({ width: 1280, height: 720 })).toBe(720);
            expect(standardHeight({ width: 3840, height: 2160 })).toBe(2160);
            expect(standardHeight({ width: 854, height: 480 })).toBe(480);
            expect(standardHeight({ width: 640, height: 360 })).toBe(360);
        });

        it('correctly classifies cropped cinematic widescreen frames to their true resolution', () => {
            // 1080p movies cropped to 2.35:1 or 2.40:1 (retained width is 1920)
            expect(standardHeight({ width: 1920, height: 800 })).toBe(1080);
            expect(standardHeight({ width: 1920, height: 808 })).toBe(1080);
            expect(standardHeight({ width: 1920, height: 816 })).toBe(1080);

            // 4K movies cropped to 2.39:1 (retained width is 3840)
            expect(standardHeight({ width: 3840, height: 1600 })).toBe(2160);
            expect(standardHeight({ width: 3840, height: 1608 })).toBe(2160);

            // 720p movies cropped to 2.39:1 (retained width is 1280)
            expect(standardHeight({ width: 1280, height: 534 })).toBe(720);
            expect(standardHeight({ width: 1280, height: 544 })).toBe(720);
        });

        it('handles portrait and vertical videos', () => {
            expect(standardHeight({ width: 1080, height: 1920 })).toBe(1080);
            expect(standardHeight({ width: 720, height: 1280 })).toBe(720);
        });

        it('handles missing or zero dimensions gracefully', () => {
            expect(standardHeight(null)).toBe(0);
            expect(standardHeight(undefined)).toBe(0);
            expect(standardHeight({ width: 0, height: 0 })).toBe(0);
            expect(standardHeight({ height: 1080 })).toBe(1080);
            expect(standardHeight({ height: 720 })).toBe(720);
        });
    });

    describe('2. getPlaybackQuality (Priority Hierarchy & Metadata Fallback)', () => {
        it('gives decoded frame size priority over stream metadata labels', () => {
            // Stream metadata only claimed "HD", but decoder reports 1920x800 (1080p widescreen)
            const result = getPlaybackQuality({ width: 1920, height: 800 }, 'HD');
            expect(result.height).toBe(1080);
            expect(result.label).toBe('1080p');
        });

        it('falls back to source quality string when decoded size is not yet available', () => {
            expect(getPlaybackQuality(null, '1080p')).toEqual({ height: 1080, label: '1080p' });
            expect(getPlaybackQuality(null, '4K UHD Remux')).toEqual({ height: 2160, label: '4K' });
            expect(getPlaybackQuality(null, 'Movie 720p WEB-DL')).toEqual({ height: 720, label: '720p' });
            expect(getPlaybackQuality(null, '1920x1080')).toEqual({ height: 1080, label: '1080p' });
            expect(getPlaybackQuality(null, '3840x2160')).toEqual({ height: 2160, label: '4K' });
            expect(getPlaybackQuality(null, '480p')).toEqual({ height: 480, label: '480p' });
            expect(getPlaybackQuality(null, 'Auto')).toEqual({ height: 0, label: 'Auto' });
        });

        it('respects explicitly selected video track height if present', () => {
            const tracks = [
                { height: 720, selected: false },
                { height: 1080, selected: true },
            ];
            const result = getPlaybackQuality(null, '720p', tracks);
            expect(result.height).toBe(1080);
            expect(result.label).toBe('1080p');
        });
    });

    describe('3. getQualityIconName (Ionicons Glyph Resolution)', () => {
        it('returns sparkles for 4K / 2160p+', () => {
            expect(getQualityIconName(2160, '4K')).toBe('sparkles');
            expect(getQualityIconName(0, '4K UHD')).toBe('sparkles');
        });

        it('returns sparkles-outline for 1440p / 2K', () => {
            expect(getQualityIconName(1440, '1440p')).toBe('sparkles-outline');
            expect(getQualityIconName(0, '2K')).toBe('sparkles-outline');
        });

        it('returns film-outline for 1080p, 720p, and SD', () => {
            expect(getQualityIconName(1080, '1080p')).toBe('film-outline');
            expect(getQualityIconName(720, '720p')).toBe('film-outline');
            expect(getQualityIconName(480, '480p')).toBe('film-outline');
        });
    });

    describe('4. cleanServerTitle (Redundant Prefix Stripping)', () => {
        it('strips redundant provider prefix when matching provider is given', () => {
            const stream = {
                name: '4khdHub • HubCloud Server 1',
                addonName: '4khdHub',
            };
            expect(cleanServerTitle(stream, '4khdHub')).toBe('HubCloud Server 1');
        });

        it('handles dash or pipe separators cleanly', () => {
            const stream = {
                name: 'World4uFree - Fast 1080p',
                addonName: 'World4uFree',
            };
            expect(cleanServerTitle(stream, 'World4uFree')).toBe('Fast 1080p');
        });

        it('falls back to server property or generic name if no prefix matches', () => {
            const stream = { server: 'Server 2' };
            expect(cleanServerTitle(stream)).toBe('Server 2');
            expect(cleanServerTitle(null)).toBe('Server');
        });
    });

    describe('5. findSameServer (Vega-Parity Continuity Across Episodes)', () => {
        const candidateStreams = [
            { server: 'FastCloud', quality: '720p', tag: 'Dual Audio', link: 'http://stream1' },
            { server: 'FastCloud', quality: '1080p', tag: 'Dual Audio', link: 'http://stream2' },
            { server: 'HubCloud', quality: '1080p', tag: 'Hindi', link: 'http://stream3' },
            { server: 'Mirror 3', quality: '480p', tag: '', link: 'http://stream4' },
        ];

        it('matches exact server, quality and tag when user was watching FastCloud 1080p', () => {
            const current = { server: 'FastCloud', quality: '1080p', tag: 'Dual Audio' };
            const match = findSameServer(candidateStreams, current);
            expect(match).toBeDefined();
            expect(match.link).toBe('http://stream2');
            expect(match.quality).toBe('1080p');
            expect(match.server).toBe('FastCloud');
        });

        it('prefers same server even if quality differs, but selects closest quality match', () => {
            const current = { server: 'FastCloud', quality: '720p', tag: 'English' };
            const match = findSameServer(candidateStreams, current);
            expect(match).toBeDefined();
            expect(match.link).toBe('http://stream1');
            expect(match.quality).toBe('720p');
        });

        it('returns undefined if candidate server is completely missing', () => {
            const current = { server: 'UnknownServer', quality: '1080p' };
            const match = findSameServer(candidateStreams, current);
            expect(match).toBeUndefined();
        });

        it('returns undefined if candidates array is empty or null', () => {
            expect(findSameServer([], { server: 'FastCloud' })).toBeUndefined();
            expect(findSameServer(null, { server: 'FastCloud' })).toBeUndefined();
        });
    });
});

