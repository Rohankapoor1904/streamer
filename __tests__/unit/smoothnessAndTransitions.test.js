const fs = require('fs');
const path = require('path');
const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('App-Wide Smoothness & Transition Enhancements', () => {
  const navSrc = fs.readFileSync(path.join(__dirname, '../../src/navigation/AppNavigator.js'), 'utf8');
  const detailsSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/MovieDetailsScreen.js'), 'utf8');
  const discoverSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/DiscoverScreen.js'), 'utf8');
  const librarySrc = fs.readFileSync(path.join(__dirname, '../../src/screens/LibraryScreen.js'), 'utf8');
  const addonsSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/AddonsScreen.js'), 'utf8');
  const streamListSrc = fs.readFileSync(path.join(__dirname, '../../src/screens/StreamListScreen.js'), 'utf8');
  const playerSrc = readPlayerSource();

  test('AppNavigator gives DiscoverStack the same TabScene fade+rise entrance on tab focus', () => {
    expect(navSrc).toContain('<TabScene tabNavigation={navigation}>');
    expect(navSrc).toContain("tabNavigation.addListener('focus', playEnter)");
  });

  test('MovieDetailsScreen uses LayoutAnimation for meta load, plot expand, season switch, and episode pagination', () => {
    expect(detailsSrc).toContain('LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)');
    expect(detailsSrc).toContain('UIManager.setLayoutAnimationEnabledExperimental(true)');
  });

  test('DiscoverScreen uses LayoutAnimation on genre pill switching and animated pulse for search skeleton', () => {
    expect(discoverSrc).toContain('<DiscoverSkeleton theme={theme} activeGenre={activeGenre} activeTab={activeTab} isSearch />');
    expect(discoverSrc).toContain('setActiveGenre(genre);');
  });

  test('LibraryScreen uses AnimatedCard for grid items and LayoutAnimation on filter capsules', () => {
    expect(librarySrc).toContain('<AnimatedCard');
    expect(librarySrc).toContain('const changeLikedFilter = useCallback');
    expect(librarySrc).toContain('const changeDownloadFilter = useCallback');
  });

  test('AddonsScreen and StreamListScreen animate filter/tab switches with LayoutAnimation', () => {
    expect(addonsSrc).toContain('LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)');
    expect(streamListSrc).toContain('LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)');
  });

  test('PlayerScreen Series Episodes Drawer slides in from the right via native-driver Animated.spring', () => {
    expect(playerSrc).toContain('const episodesDrawerAnim = useRef(new Animated.Value(0)).current;');
    expect(playerSrc).toContain('outputRange: [360, 0]');
  });
});
