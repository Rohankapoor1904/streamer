import React from 'react';
import { Text, View } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import ErrorBoundary from '../../src/components/ErrorBoundary';
import * as navigationRefModule from '../../src/navigation/navigationRef';

jest.mock('../../src/utils/logger', () => ({
  reportCrash: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../src/navigation/navigationRef', () => ({
  resetToHome: jest.fn(),
  navigationRef: {
    isReady: jest.fn(() => true),
    reset: jest.fn(),
  },
}));

const ProblemChild = ({ shouldThrow }) => {
  if (shouldThrow) {
    throw new Error('Test crash in child component');
  }
  return <Text>Child OK</Text>;
};

describe('ErrorBoundary Component', () => {
  // Suppress console.error in test output for intentional errors
  const originalError = console.error;
  beforeAll(() => {
    console.error = jest.fn();
  });
  afterAll(() => {
    console.error = originalError;
  });

  test('renders children normally when there is no error', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <ProblemChild shouldThrow={false} />
      </ErrorBoundary>
    );
    expect(getByText('Child OK')).toBeTruthy();
  });

  test('catches child error and displays fallback UI', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <ProblemChild shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(getByText('Something went wrong')).toBeTruthy();
    expect(getByText('Your data is safe. Tap Retry to continue.')).toBeTruthy();
    expect(getByText('Retry')).toBeTruthy();
    expect(getByText('Return to Home')).toBeTruthy();
    expect(getByText('Reset App Data')).toBeTruthy();
  });

  test('tapping Return to Home calls resetToHome', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <ProblemChild shouldThrow={true} />
      </ErrorBoundary>
    );

    const homeButton = getByText('Return to Home');
    fireEvent.press(homeButton);

    expect(navigationRefModule.resetToHome).toHaveBeenCalled();
  });

  test('tapping Show Error Details reveals error text', () => {
    const { getByText, queryByText } = render(
      <ErrorBoundary>
        <ProblemChild shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(getByText('Show Error Details')).toBeTruthy();
    fireEvent.press(getByText('Show Error Details'));

    expect(getByText('Test crash in child component')).toBeTruthy();
    expect(getByText('Hide Error Details')).toBeTruthy();
  });
});
