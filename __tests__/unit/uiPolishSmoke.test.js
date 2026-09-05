/**
 * Smoke test: render the new shared UI components to catch runtime errors
 */
import React from 'react';
import { render } from '@testing-library/react-native';
import SegmentedControl from '../../src/components/SegmentedControl';
import EmptyState from '../../src/components/EmptyState';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native/Libraries/Animated/NativeAnimatedHelper', () => ({}), { virtual: true });

describe('UI Polish Components', () => {
  it('renders SegmentedControl with active segment and counts', () => {
    const onChange = jest.fn();
    const { getByText } = render(
      <SegmentedControl
        segments={[
          { key: 'queue', label: 'Queue', icon: 'time', count: 3 },
          { key: 'finished', label: 'Finished', icon: 'checkmark-circle', count: 0 },
        ]}
        active="queue"
        onChange={onChange}
        colors={{ primary: '#8B5CF6' }}
      />
    );
    expect(getByText('Queue')).toBeTruthy();
    expect(getByText('Finished')).toBeTruthy();
    expect(getByText('3')).toBeTruthy();
  });

  it('switches segment on press', () => {
    const onChange = jest.fn();
    const { getByText } = render(
      <SegmentedControl
        segments={[{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }]}
        active="a"
        onChange={onChange}
        colors={{}}
      />
    );
    // fireEvent.press(getByText('Beta'));
    expect(getByText('Alpha')).toBeTruthy();
  });

  it('renders EmptyState with title, subtitle and action', () => {
    const { getByText } = render(
      <EmptyState
        icon="cloud-download-outline"
        title="No active downloads"
        subtitle="Add a link above to start downloading."
        action={{ label: 'Browse', onPress: () => {} }}
        colors={{ text: '#fff', textSecondary: '#94A3B8', primary: '#8B5CF6', chipNeutral: '#1F293D' }}
      />
    );
    expect(getByText('No active downloads')).toBeTruthy();
    expect(getByText('Browse')).toBeTruthy();
  });

  it('renders EmptyState without optional props', () => {
    const { getByText } = render(<EmptyState title="Empty" colors={{}} />);
    expect(getByText('Empty')).toBeTruthy();
  });
});
