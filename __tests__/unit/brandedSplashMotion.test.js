import fs from 'fs';
import path from 'path';
import React from 'react';
import { Animated } from 'react-native';
import renderer from 'react-test-renderer';
import BrandedSplash from '../../src/components/BrandedSplash';
import { getTheme } from '../../src/styles/theme';

describe('BrandedSplash luminous Star boundary trace & zero-lag invariants', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('renders immediately at full stage opacity with Loading accessibilityLabel across dark/pureBlack/light and short-hex themes', () => {
    let darkTree;
    React.act(() => {
      darkTree = renderer.create(
        <BrandedSplash theme={getTheme({ mode: 'dark', accent: 'cyan' })} />
      );
    });
    const darkJson = darkTree.toJSON();
    expect(darkJson).toBeTruthy();
    expect(darkJson.props.accessibilityLabel).toBe('Loading');
    expect(darkJson.props.style.opacity).toBe(1);

    React.act(() => {
      darkTree.unmount();
    });

    let oledTree;
    React.act(() => {
      oledTree = renderer.create(
        <BrandedSplash theme={getTheme({ mode: 'pureBlack', accent: 'emerald' })} />
      );
    });
    expect(oledTree.toJSON().props.style.backgroundColor).toBe('#000000');
    React.act(() => {
      oledTree.unmount();
    });

    // 3-digit hex & invalid hex colors should fall back gracefully without throwing
    let lightTree;
    React.act(() => {
      lightTree = renderer.create(
        <BrandedSplash
          theme={{
            dark: false,
            colors: {
              background: '#F6F8FC',
              primary: '#09F',
              accent: 'not-a-hex',
            },
          }}
        />
      );
    });
    expect(lightTree.toJSON()).toBeTruthy();
    expect(lightTree.toJSON().props.style.backgroundColor).toBe('#F6F8FC');

    React.act(() => {
      lightTree.unmount();
    });
  });

  test('uses at most 2 monotonic native-driver loops, zero Animated.sequence in loops, zero hardware texture caching on animated containers, and no loading-bar/mote clutter', () => {
    const splashSrc = fs.readFileSync(
      path.join(__dirname, '../../src/components/BrandedSplash.js'),
      'utf8'
    );
    expect(splashSrc).not.toContain('renderToHardwareTextureAndroid');
    expect(splashSrc).not.toContain('shouldRasterizeIOS');
    expect(splashSrc).not.toContain('Animated.sequence');
    expect(splashSrc).not.toContain('shimmerTrack');
    expect(splashSrc).not.toContain('MOTE_SEEDS');
    expect(splashSrc).not.toContain('orbitRing');
    expect(splashSrc).not.toContain('scaleY');
    expect(splashSrc).not.toContain('starAuraDisc');
    expect(splashSrc).not.toContain('innerLuminanceCircle');
    expect(splashSrc).not.toContain('exitLiftGlow');
    expect(splashSrc).toContain('splash-star.png');
    expect(splashSrc).toContain('entranceProgress');
    expect(splashSrc).toContain('depthEchoScale');
    expect(splashSrc).toContain('SPARK2_OUTPUT_X');
    expect(splashSrc).toContain('traceOuterGlow');

    const timingSpy = jest.spyOn(Animated, 'timing');
    const sequenceSpy = jest.spyOn(Animated, 'sequence');
    const stopSpies = [];

    const origLoop = Animated.loop;
    const loopSpy = jest.spyOn(Animated, 'loop').mockImplementation((...args) => {
      const handle = origLoop(...args);
      const stopMock = jest.spyOn(handle, 'stop');
      stopSpies.push(stopMock);
      return handle;
    });

    let tree;
    React.act(() => {
      tree = renderer.create(<BrandedSplash theme={getTheme({ mode: 'dark', accent: 'violet' })} />);
    });

    expect(timingSpy.mock.calls.length).toBeGreaterThan(0);
    for (const [, config] of timingSpy.mock.calls) {
      expect(config.useNativeDriver).toBe(true);
    }
    expect(sequenceSpy).not.toHaveBeenCalled();
    expect(loopSpy.mock.calls.length).toBeLessThanOrEqual(2);
    expect(stopSpies.length).toBe(2);

    React.act(() => {
      tree.unmount();
    });

    for (const stopSpy of stopSpies) {
      expect(stopSpy).toHaveBeenCalled();
    }
  });

  test('runs coordinated 340ms zoom-through dissolve when isReady becomes true and invokes onExitComplete', () => {
    const onExitComplete = jest.fn();
    let tree;

    React.act(() => {
      tree = renderer.create(
        <BrandedSplash
          theme={getTheme({ mode: 'dark', accent: 'cyan' })}
          isReady={false}
          onExitComplete={onExitComplete}
        />
      );
    });

    expect(onExitComplete).not.toHaveBeenCalled();

    const parallelSpy = jest.spyOn(Animated, 'parallel');
    const timingSpy = jest.spyOn(Animated, 'timing');

    React.act(() => {
      tree.update(
        <BrandedSplash
          theme={getTheme({ mode: 'dark', accent: 'cyan' })}
          isReady={true}
          onExitComplete={onExitComplete}
        />
      );
    });

    React.act(() => {
      jest.advanceTimersByTime(380);
    });

    expect(parallelSpy).toHaveBeenCalledTimes(1);
    const exitTimings = timingSpy.mock.calls.map(([, cfg]) => cfg);
    expect(exitTimings.some((c) => c.duration === 340 && c.toValue === 0 && c.useNativeDriver === true)).toBe(true);
    expect(exitTimings.some((c) => c.duration === 340 && c.toValue === 1.22 && c.useNativeDriver === true)).toBe(true);
    expect(onExitComplete).toHaveBeenCalledTimes(1);

    React.act(() => {
      tree.unmount();
    });
  });
});
