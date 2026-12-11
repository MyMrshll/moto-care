import React from 'react';
import { render } from '@testing-library/react-native';
import App from '../App';
import { startReminderSync } from '../src/services/reminderCoordinator';
import config from '../app.json';
import pkg from '../package.json';

const mockStop = jest.fn();
jest.mock('../src/services/reminderCoordinator', () => ({ startReminderSync: jest.fn(() => mockStop) }));
jest.mock('../src/navigation/AppNavigator', () => ({ AppNavigator: () => null }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: require('react-native').View }));

test('starts the automatic reminder coordinator once at app mount and cleans it on unmount', () => {
  const view = render(<App />);
  expect(startReminderSync).toHaveBeenCalledTimes(1);
  view.rerender(<App />);
  expect(startReminderSync).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(mockStop).toHaveBeenCalledTimes(1);
});

test('pins the test renderer to the exact React version', () => {
  expect(pkg.devDependencies['react-test-renderer']).toBe(pkg.dependencies.react);
});

test('registers the notification config plugin for native prebuilds', () => {
  expect(config.expo.plugins).toContain('expo-notifications');
});
