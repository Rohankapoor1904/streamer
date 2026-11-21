const fs = require('fs');
const path = require('path');

describe('Discover Tab Switching Animation & Player Single-Line Layout Verification', () => {
    const discoverScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/DiscoverScreen.js'),
        'utf8'
    );
    const playerScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/PlayerScreen.js'),
        'utf8'
    );
    const homeScreenSrc = fs.readFileSync(
        path.join(__dirname, '../../src/screens/HomeScreen.js'),
        'utf8'
    );

    describe('1. Discover Page Movies & Series Tab Switching Animation (HomeScreen Parity)', () => {
        test('DiscoverScreen imports and uses SegmentedControl with sliding thumb animation', () => {
            expect(discoverScreenSrc).toContain("import SegmentedControl from '../components/SegmentedControl';");
            expect(discoverScreenSrc).toContain('<SegmentedControl');
            expect(discoverScreenSrc).toContain("key: 'movie', label: 'Movies', icon: 'film'");
            expect(discoverScreenSrc).toContain("key: 'series', label: 'TV Series', icon: 'tv'");
        });

        test('DiscoverScreen configures LayoutAnimation matching HomeScreen switchSegment', () => {
            expect(discoverScreenSrc).toContain('LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);');
            expect(discoverScreenSrc).toContain('UIManager.setLayoutAnimationEnabledExperimental');
        });

        test('DiscoverScreen filter modal also uses SegmentedControl for content type tabs', () => {
            expect(discoverScreenSrc).toContain('CONTENT TYPE');
            expect(discoverScreenSrc).toMatch(/CONTENT TYPE[\s\S]*?<SegmentedControl/);
        });
    });

    describe('2. Player Series Extra Buttons Removal (Next Ep and Episodes removed from lower bar)', () => {
        test('BottomMenuRow does not render Next Ep and Episodes buttons on the lower bar', () => {
            // Find BottomMenuRow component body
            const bottomMenuRowMatch = playerScreenSrc.match(/const BottomMenuRow = React\.memo\(\(\{([\s\S]*?)\}\) => \{([\s\S]*?)\n\}\);/);
            expect(bottomMenuRowMatch).toBeTruthy();
            const bottomMenuRowBody = bottomMenuRowMatch[2];

            // Verify Next Ep and Episodes touchables are removed from BottomMenuRow
            expect(bottomMenuRowBody).not.toContain('accessibilityLabel="Next Episode"');
            expect(bottomMenuRowBody).not.toContain('accessibilityLabel="Episodes List"');
            expect(bottomMenuRowBody).not.toContain('>Next Ep<');
            expect(bottomMenuRowBody).not.toContain('>Episodes<');
        });

        test('Episodes drawer remains accessible via top header bar circle button and edge swipe', () => {
            expect(playerScreenSrc).toContain('accessibilityLabel="Episodes List"');
            expect(playerScreenSrc).toContain('name="albums-outline"');
            expect(playerScreenSrc).toContain('hasEpisodes && (');
            expect(playerScreenSrc).toContain('onEpisodesOpenCb');
        });

        test('More Options modal provides access to Episodes and Next Episode for series', () => {
            expect(playerScreenSrc).toContain('Series & Episodes');
            expect(playerScreenSrc).toContain('Episodes List');
            expect(playerScreenSrc).toContain('Next Episode');
            expect(playerScreenSrc).toContain('handlePlayNextEpisode');
        });
    });

    describe('3. Player Bottom Controls Single-Line Responsiveness & Overflow into More', () => {
        test('styles.bottomMenuRow enforces flexWrap: nowrap so buttons never wrap to another line', () => {
            const bottomMenuRowStyleMatch = playerScreenSrc.match(/bottomMenuRow:\s*\{([\s\S]*?)\}/);
            expect(bottomMenuRowStyleMatch).toBeTruthy();
            const styleBody = bottomMenuRowStyleMatch[1];

            expect(styleBody).toContain("flexDirection: 'row'");
            expect(styleBody).toContain("flexWrap: 'nowrap'");
            expect(styleBody).not.toContain("flexWrap: 'wrap'");
        });

        test('BottomMenuRow implements responsive single-line display adapting to screen width', () => {
            expect(playerScreenSrc).toContain('useWindowDimensions()');
            expect(playerScreenSrc).toContain('showFit = availableWidth >= 460');
            expect(playerScreenSrc).toContain('showSpeed = availableWidth >= 560');
            expect(playerScreenSrc).toContain('showPip = availableWidth >= 670');
            expect(playerScreenSrc).toContain('showSnapshot = availableWidth >= 780');
        });

        test('More Options modal contains fallbacks strictly for controls not shown on the bar', () => {
            expect(playerScreenSrc).toContain('Picture in Picture');
            expect(playerScreenSrc).toContain('Frame Snapshot');
            expect(playerScreenSrc).toContain('Speed');
            expect(playerScreenSrc).toContain('Aspect Ratio');
            expect(playerScreenSrc).toContain('Repeat Video');
        });

        test('styles.menuButton removes fixed minWidth: 82 to allow compact adaptive layout', () => {
            const menuButtonStyleMatch = playerScreenSrc.match(/menuButton:\s*\{([\s\S]*?)\}/);
            expect(menuButtonStyleMatch).toBeTruthy();
            const buttonStyleBody = menuButtonStyleMatch[1];

            expect(buttonStyleBody).toContain('minWidth: 0');
            expect(buttonStyleBody).not.toContain('minWidth: 82');
        });
    });
});
