const fs = require('fs');
const path = require('path');
const { parsePostTitleDetails } = require('../../src/utils/ExtensionManager');
const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('Discover Filters, Dynamic Quality, Responsive Layout & CW Resilience', () => {
    const discoverScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/DiscoverScreen.js'),
        'utf8'
    );
    const movieDetailsScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/MovieDetailsScreen.js'),
        'utf8'
    );
    const playerScreenSrc = readPlayerSource();
    const continueWatchingSrc = fs.readFileSync(
        path.join(__dirname, '../../src/utils/continueWatching.js'),
        'utf8'
    );
    const appNavigatorSrc = fs.readFileSync(
        path.join(__dirname, '../../src/navigation/AppNavigator.js'),
        'utf8'
    );

    describe('1. Dynamic Quality & Removal of Hardcoded Fake 4K Tag', () => {
        test('DiscoverScreen does not hardcode fake 4K ULTRA HD tag in hero banner', () => {
            expect(discoverScreenSrc).not.toContain('<Text style={styles.heroQualityText}>4K ULTRA HD</Text>');
            expect(discoverScreenSrc).toContain('4K UHD');
            expect(discoverScreenSrc).toContain('1080p FHD');
            expect(discoverScreenSrc).toContain('720p HD');
        });

        test('DiscoverScreen renders Hero Banner with Stream Now button when activeGenre is All', () => {
            expect(discoverScreenSrc).toContain('renderHeroBanner');
            expect(discoverScreenSrc).toContain('Stream Now');
            expect(discoverScreenSrc).toContain("activeGenre === 'All'");
            expect(discoverScreenSrc).toContain('heroPrimaryBtnText');
        });

        test('MovieDetailsScreen dynamically detects quality tag instead of hardcoded 4K', () => {
            expect(movieDetailsScreenSrc).not.toContain('<Text style={styles.qualityTag}>4K ULTRA HD</Text>');
            expect(movieDetailsScreenSrc).toContain('detectedQuality');
            expect(movieDetailsScreenSrc).toContain('4K UHD');
            expect(movieDetailsScreenSrc).toContain('1080p FHD');
        });
    });

    describe('2. Display Size Responsiveness & Adaptive Columns', () => {
        test('DiscoverScreen calculates dynamic numColumns based on screen width', () => {
            expect(discoverScreenSrc).toContain('useWindowDimensions');
            expect(discoverScreenSrc).toContain('numColumns');
            expect(discoverScreenSrc).toContain('windowWidth < 350');
            expect(discoverScreenSrc).toContain('return 2;');
            expect(discoverScreenSrc).toContain('windowWidth >= 600');
            expect(discoverScreenSrc).toContain('return 4;');
        });

        test('DiscoverScreen & MovieDetailsScreen constrain title logos for small display widths', () => {
            expect(discoverScreenSrc).toContain('maxWidth: \'85%\'');
            expect(movieDetailsScreenSrc).toContain('maxWidth: \'85%\'');
        });

        test('AppNavigator enables fluid gesture back and smooth animation duration', () => {
            expect(appNavigatorSrc).toContain('gestureEnabled: true');
            expect(appNavigatorSrc).toContain('fullScreenGestureEnabled: true');
            expect(appNavigatorSrc).toContain('animationDuration: 260');
        });
    });

    describe('3. Discover Filter Modal, Categories & Multi-Genre Selection', () => {
        test('ALL_GENRES starts with All and activeGenre defaults to All', () => {
            expect(discoverScreenSrc).toContain('const ALL_GENRES = [');
            expect(discoverScreenSrc).toContain('\'All\',');
            expect(discoverScreenSrc).toContain("const [activeGenre, setActiveGenre] = useState('All');");
        });

        test('renderFilterModal provides Content Type, Categories/Releases, and Sort By controls', () => {
            expect(discoverScreenSrc).toContain('CONTENT TYPE');
            expect(discoverScreenSrc).toContain('Movies');
            expect(discoverScreenSrc).toContain('TV Series');
            expect(discoverScreenSrc).toContain('CATEGORY & RELEASES');
            expect(discoverScreenSrc).toContain('Trending');
            expect(discoverScreenSrc).toContain('Top Rated');
            expect(discoverScreenSrc).toContain('SORT BY');
            expect(discoverScreenSrc).toContain('Highest Rated');
            expect(discoverScreenSrc).toContain('FILTER BY GENRE');
        });

        test('Catalog sorting supports Rating/IMDb score', () => {
            expect(discoverScreenSrc).toContain("sortBy === 'Rating'");
            expect(discoverScreenSrc).toContain('parseFloat(b.imdbRating');
        });

        test('Filter and CW bottom sheets avoid fixed percentage height inside AnimatedSheetModal', () => {
            expect(discoverScreenSrc).not.toMatch(/modalContent:\s*\{[^}]*height:\s*['"]65%['"]/);
            expect(discoverScreenSrc).toContain('Math.round(windowHeight * 0.85)');
            expect(discoverScreenSrc).toContain('style={{ flexShrink: 1 }}');
        });
    });

    describe('4. ExtensionManager Provider Details & Language Extraction', () => {
        test('parsePostTitleDetails extracts Hindi and English audio languages accurately', () => {
            const parsedDual = parsePostTitleDetails(
                'Deadpool and Wolverine 2024 Dual Audio Hindi Org 1080p Web-DL',
                '1080p',
                { description: 'Audio: Hindi + English DD 5.1' }
            );
            expect(parsedDual.languages).toEqual(expect.arrayContaining(['HI', 'EN']));
            expect(parsedDual.quality).toBe('1080p');
        });

        test('parsePostTitleDetails extracts Japanese and Tamil languages from tags', () => {
            const parsedAnime = parsePostTitleDetails(
                'Demon Slayer S04 720p Multi Sub [Japanese + Tamil]',
                '720p'
            );
            expect(parsedAnime.languages).toEqual(expect.arrayContaining(['JA', 'TA']));
        });
    });

    describe('5. Continue Watching Save on Exit & Tap Playback Resilience', () => {
        test('PlayerScreen lowers save threshold to pos > 2 and returns save promise', () => {
            expect(playerScreenSrc).toContain('if (pos <= 2 || (dur > 0 && pos >= dur * 0.95)) return Promise.resolve();');
            expect(playerScreenSrc).toContain('return ContinueWatching.saveContinuePosition');
        });

        test('PlayerScreen registers ref-backed beforeRemove listener without re-subscribing on currentTime ticks', () => {
            expect(playerScreenSrc).toContain("navigation.addListener('beforeRemove'");
            expect(playerScreenSrc).toContain('seekPositionRef.current > 0 ? seekPositionRef.current : (currentTimeRef.current > 0 ? currentTimeRef.current : savedPositionRef.current)');
            expect(playerScreenSrc).toContain('void ContinueWatching.markWatched(activeRouteId, s, e);');
            expect(playerScreenSrc).toContain('}, [navigation]);');
        });

        test('continueWatching resumeContinueWatchingItem supports torrent prewarm and direct stream playback', () => {
            expect(continueWatchingSrc).toContain('/api/stream?infoHash=');
            expect(continueWatchingSrc).toContain('/api/prewarm?');
            expect(continueWatchingSrc).toContain('resumeContinueWatchingItem');
        });
    });
});
