import fs from 'fs';
import path from 'path';
import React from 'react';
import { Text } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import AnimatedSheetModal from '../../src/components/AnimatedSheetModal';
import EmptyState from '../../src/components/EmptyState';
const { readPlayerSource } = require('../helpers/readPlayerSource');

describe('AnimatedSheetModal & App-Wide Transition Enhancements', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('AnimatedSheetModal renders sheet, dialog, and fullscreen variants and handles backdrop dismiss', () => {
    const onClose = jest.fn();
    const { getByLabelText, getByText, rerender, unmount } = render(
      <AnimatedSheetModal
        visible={true}
        variant="sheet"
        backdropAccessibilityLabel="Dismiss sheet"
        onRequestClose={onClose}
      >
        <Text>Sheet Body</Text>
      </AnimatedSheetModal>
    );

    expect(getByText('Sheet Body')).toBeTruthy();
    fireEvent.press(getByLabelText('Dismiss sheet'));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <AnimatedSheetModal
        visible={true}
        variant="dialog"
        dismissDisabled={true}
        backdropAccessibilityLabel="Dismiss dialog"
        onRequestClose={onClose}
      >
        <Text>Dialog Body</Text>
      </AnimatedSheetModal>
    );

    expect(getByText('Dialog Body')).toBeTruthy();
    fireEvent.press(getByLabelText('Dismiss dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <AnimatedSheetModal visible={true} variant="fullscreen" onRequestClose={onClose}>
        <Text>Fullscreen Body</Text>
      </AnimatedSheetModal>
    );
    expect(getByText('Fullscreen Body')).toBeTruthy();

    unmount();
  });

  test('EmptyState renders animated wrapper and triggers action press', () => {
    const onPress = jest.fn();
    const { getByText, unmount } = render(
      <EmptyState
        icon="film-outline"
        title="Nothing Here"
        subtitle="Try another filter."
        action={{ label: 'Explore', onPress }}
      />
    );

    expect(getByText('Nothing Here')).toBeTruthy();
    fireEvent.press(getByText('Explore'));
    expect(onPress).toHaveBeenCalledTimes(1);
    unmount();
  });

  test('Screens & modals wire AnimatedSheetModal and GPU-native transitions cleanly', () => {
    const read = (rel) => fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');

    const discoverSrc = read('src/screens/DiscoverScreen.js');
    expect(discoverSrc).toContain('AnimatedSheetModal');
    expect(discoverSrc).toContain('catalogTransitionAnim');
    expect(discoverSrc).toContain('heroRevealAnim');
    expect(discoverSrc).toContain('heroLogoOpacity');
    expect(discoverSrc).toContain('searchHistoryAnim');
    expect(discoverSrc).not.toContain('LayoutAnimation.configureNext');

    const homeSrc = read('src/screens/HomeScreen.js');
    expect(homeSrc).toContain('segmentAnim');
    expect(homeSrc).toContain('segmentDirRef');

    const librarySrc = read('src/screens/LibraryScreen.js');
    expect(librarySrc).toContain('segmentAnim');
    expect(librarySrc).toContain('filterFadeAnim');

    const addonsSrc = read('src/screens/AddonsScreen.js');
    expect(addonsSrc).toContain('filterTransitionAnim');

    const streamListSrc = read('src/screens/StreamListScreen.js');
    expect(streamListSrc).toContain('AnimatedSheetModal');
    expect(streamListSrc).toContain('skeletonPulse');
    expect(streamListSrc).toContain('tabTransitionAnim');

    const inlineSrc = read('src/components/InlineStreamList.js');
    expect(inlineSrc).toContain('AnimatedSheetModal');
    expect(inlineSrc).toContain('tabTransitionAnim');

    const detailsSrc = read('src/screens/MovieDetailsScreen.js');
    expect(detailsSrc).toContain('contentRevealAnim');
    expect(detailsSrc).toContain('seasonFadeAnim');
    expect(detailsSrc).toContain('trailerFadeAnim');
    expect(detailsSrc).toContain('likeBounceAnim');

    const actorsSrc = read('src/components/TopActorsSection.js');
    expect(actorsSrc).toContain('AnimatedSheetModal');
    expect(actorsSrc).toContain('castFadeAnim');

    const onboardingSrc = read('src/screens/OnboardingScreen.js');
    expect(onboardingSrc).toContain('mountAnim');
    expect(onboardingSrc).toContain('LayoutAnimation.configureNext');

    const seeAllSrc = read('src/screens/SeeAllScreen.js');
    expect(seeAllSrc).toContain('AnimatedSheetModal');

    const settingsSrc = read('src/screens/SettingsScreen.js');
    expect(settingsSrc).toContain('AnimatedSheetModal');

    const updateSrc = read('src/components/AppUpdateModal.js');
    expect(updateSrc).toContain('useModalTransition');

    const trimSrc = read('src/components/VideoTrimModal.js');
    expect(trimSrc).toContain('AnimatedSheetModal');
    expect(trimSrc).toContain('successAnim');

    const logsSrc = read('src/components/ErrorLogsModal.js');
    expect(logsSrc).toContain('AnimatedSheetModal');

    const playerSrc = readPlayerSource();
    expect(playerSrc).toContain('AnimatedSheetModal');
    expect(playerSrc).toContain('Animated.add(');
  });
});
