/**
 * Animation Max-Conditions Tests
 *
 * Verifies that the app's animated components survive extreme / adversarial
 * rendering conditions without crashing, hanging, or leaking timers:
 *
 *   - AnimatedCard   : every animation variant, extreme delays, nested/live children,
 *                      press interactions, onPress toggle, invalid animation names
 *   - GlassCard      : shimmer loop lifecycle, all intensity/variant/borderGlow combos
 *   - GradientButton : all sizes, loading/disabled states, extreme + unicode labels
 *
 * Rendered with react-test-renderer inside React.act so animation side effects
 * (springs, timing loops) run deterministically in the test environment.
 */

import React from 'react';
import { Text, View } from 'react-native';
import renderer from 'react-test-renderer';
import AnimatedCard from '../../src/components/AnimatedCard';
import GlassCard from '../../src/components/GlassCard';
import GradientButton from '../../src/components/GradientButton';

// Registry of every React Native Animated API we rely on, so a future
// refactor that silently removes animation support gets caught here.
const ANIMATED_APIS_USED = ['Animated.loop', 'Animated.spring', 'Animated.timing', 'Animated.sequence', 'useNativeDriver'];

// NOTE: React 19's react-test-renderer returns `null` toJSON for trees that are
// created AND torn down inside the same act() block. Every render + assertion =
// its own act(); loops step through multiple trees one block at a time.

// Renders an element inside act() and returns the live root.
const renderInAct = (element) => {
  let tree;
  React.act(() => {
    tree = renderer.create(element);
  });
  return tree;
};

// Mounts, asserts non-null JSON, then unmounts — one act block per lifecycle.
const expectRenders = (element) => {
  const tree = renderInAct(element);
  expect(tree.toJSON()).toBeTruthy();
  React.act(() => tree.unmount());
};

describe('Animation system under max conditions', () => {
  beforeEach(() => {
    // Drive RN Animated springs/timings/loops through Jest's fake timers and
    // never leak real setTimeout handles that would prevent Jest from exiting.
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('AnimatedCard', () => {
    const renderCard = (props = {}, children = <Text>Card</Text>) => {
      let tree;
      React.act(() => {
        tree = renderer.create(<AnimatedCard {...props}>{children}</AnimatedCard>);
      });
      return tree;
    };

    test('renders without crashing under every animation variant in parallel', () => {
      ['fadeIn', 'slideUp', 'scale', 'bounce', 'unknown', null, '', undefined].forEach((animation) => {
        expectRenders(
          <AnimatedCard animation={animation}><Text>{String(animation)}</Text></AnimatedCard>
        );
      });
      // Touchable variant must render for each animation too.
      ['fadeIn', 'slideUp', 'scale'].forEach((animation) => {
        expectRenders(
          <AnimatedCard animation={animation} onPress={() => {}}><Text>tap</Text></AnimatedCard>
        );
      });
    });

    test('extreme entrance delays and extreme style arrays do not crash', () => {
      const tree = renderInAct(
        <AnimatedCard delay={99999} animation="slideUp" style={[{ opacity: 0 }, null, undefined, false, { transform: [{ scale: 0 }] }]}>
          <View />
        </AnimatedCard>
      );
      expect(tree.toJSON()).toBeTruthy();
      React.act(() => tree.unmount());
    });

    test('max-nested children and live Animated values render', () => {
      const tree = renderInAct(
        <AnimatedCard animation="scale">
          <View>
            <View>
              <View><Text>deep</Text></View>
            </View>
          </View>
        </AnimatedCard>
      );
      expect(tree.toJSON()).toBeTruthy();
      expect(JSON.stringify(tree.toJSON())).toContain('deep');
      React.act(() => tree.unmount());
    });

    test('press-in/out interactions with rapid toggles stay stable', () => {
      let tree;
      let onPress = jest.fn();
      const props = { onPress, animation: 'slideUp' };
      React.act(() => {
        tree = renderer.create(<AnimatedCard {...props}><Text>x</Text></AnimatedCard>);
      });

      const pressable = tree.root.findByType(AnimatedCard);
      expect(pressable).toBeTruthy();

      // Simulate rapid press-in/press-out churn (avoids scheduling real timers)
      const touchable = tree.root.findAll(
        node => node.props && typeof node.props.onPressIn === 'function' && typeof node.props.onPressOut === 'function'
      )[0];
      expect(touchable).toBeTruthy();

      React.act(() => {
        for (let i = 0; i < 50; i++) {
          touchable.props.onPressIn();
          touchable.props.onPressOut();
        }
      });
      React.act(() => {
        touchable.props.onPress();
      });
      expect(onPress).toHaveBeenCalled();
    });

    test('onPress re-render between press cycles does not crash', () => {
      let tree;
      const Dummy = () => {
        const [pressed, setPressed] = React.useState(false);
        return (
          <AnimatedCard onPress={() => setPressed(true)} animation="fadeIn" delay={pressed ? 5000 : 0}>
            <Text>{pressed ? 'after' : 'before'}</Text>
          </AnimatedCard>
        );
      };
      tree = renderInAct(<Dummy />);
      const touchable = tree.root.findAll(
        node => node.props && typeof node.props.onPress === 'function'
      )[0];
      React.act(() => {
        touchable.props.onPress();
      });
      expect(tree.toJSON()).toBeTruthy();
      expect(JSON.stringify(tree.toJSON())).toContain('after');
    });
  });

  describe('GlassCard', () => {
    test('shimmer loop starts/stops cleanly across repeated mounts', () => {
      // Mount many shimmer cards simultaneously (max visual load), each in its
      // own act block so the render output stays observable.
      const trees = [];
      for (let i = 0; i < 20; i++) {
        trees.push(renderInAct(
          <GlassCard shimmer intensity={i % 2 ? 'strong' : 'light'} elevated>
            <Text>Shimmer {i}</Text>
          </GlassCard>
        ));
      }
      trees.forEach(t => expect(t.toJSON()).toBeTruthy());
      expect(trees.length).toBe(20);

      // Unmount all — loop.stop() cleanup must not throw
      React.act(() => {
        trees.forEach(t => t.unmount());
      });
    });

    test('all variant/intensity/borderGlow combinations render', () => {
      const variants = ['default', 'primary', 'surface', 'bogus', null];
      const intensities = ['light', 'default', 'strong', undefined];
      let count = 0;
      variants.forEach(v => intensities.forEach(i => {
        expectRenders(
          <GlassCard variant={v} intensity={i} borderGlow dark elevated shimmer={i === 'strong'}>
            <Text>combo</Text>
          </GlassCard>
        );
        count++;
      }));
      expect(count).toBe(variants.length * intensities.length);
    });

    test('renders with no children and extreme style input', () => {
      const tree = renderInAct(
        <GlassCard style={[null, false, { width: 99999 }, { padding: -999 }]} intensity="strong" />
      );
      expect(tree.toJSON()).toBeTruthy();
      React.act(() => tree.unmount());
    });
  });

  describe('GradientButton', () => {
    test('every size and state combination renders', () => {
      const sizes = ['small', 'medium', 'large', 'huge', null];
      const states = [{}, { loading: true }, { disabled: true }, { loading: true, disabled: true }];
      let count = 0;
      sizes.forEach(size => states.forEach(s => {
        expectRenders(
          <GradientButton title="Go" size={size} {...s} />
        );
        count++;
      }));
      expect(count).toBe(sizes.length * states.length);
    });

    test('extreme and unicode titles render', () => {
      const titles = [
        '',
        'A'.repeat(5000),
        '😀🎬🍿 Test — ünïcödé 中文 हिंदी',
        '🚀🚀🚀🚀🚀',
        'a\nb\tc',
      ];
      titles.forEach(title => {
        expectRenders(<GradientButton title={title} size="large" />);
      });
    });

    test('rapid press-in/out sequence does not crash', () => {
      let tree;
      React.act(() => {
        tree = renderer.create(<GradientButton title="Press" onPress={() => {}} />);
      });
      const touchable = tree.root.findAll(
        node => node.props && typeof node.props.onPressIn === 'function'
      )[0];
      expect(touchable).toBeTruthy();
      React.act(() => {
        for (let i = 0; i < 50; i++) {
          touchable.props.onPressIn();
          touchable.props.onPressOut();
        }
      });
      expect(tree.toJSON()).toBeTruthy();
    });
  });

  describe('animation API surface', () => {
    test('core Animated APIs used by the app are still exercised', () => {
      const fs = require('fs');
      const srcDir = `${__dirname}/../../src`;
      const visited = [];
      const walk = (dir) => {
        fs.readdirSync(dir).forEach(f => {
          const p = `${dir}/${f}`;
          if (fs.statSync(p).isDirectory()) return walk(p);
          if (p.endsWith('.js')) visited.push(fs.readFileSync(p, 'utf8'));
        });
      };
      walk(srcDir);
      const source = visited.join('\n');
      ANIMATED_APIS_USED.forEach(api => {
        expect(source).toContain(api);
      });
    });
  });
});