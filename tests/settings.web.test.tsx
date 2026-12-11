/** @jest-environment jsdom */

import React, { act } from 'react';
import { afterEach, expect, it, jest } from '@jest/globals';
import { Linking } from 'react-native';
import { SettingsScreen } from '../src/screens/SettingsScreen';

const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: React.ReactNode): void; unmount(): void };
};

jest.mock('react-native', () => jest.requireActual('react-native-web'));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/services/notificationService', () => ({
  notificationService: { requestPermissions: jest.fn(), testNotification: jest.fn() },
}));
jest.mock('../src/store/useAppStore', () => {
  const state = {
    settings: { kmLimit: 3000, dayLimit: 90, notificationEnabled: false },
    vehicles: [],
    updateSettings: jest.fn(),
    resetAll: jest.fn(),
  };
  return { useAppStore: (selector: (state: unknown) => unknown) => selector(state) };
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('renders a keyboard-accessible Web license hyperlink without depending on popups', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const openPopup = jest.spyOn(window, 'open').mockReturnValue(null);
  const openURL = jest.spyOn(Linking, 'openURL');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => { root.render(<SettingsScreen />); });
    const link = container.querySelector('[aria-label="Baca lisensi GNU GPL v3"]');
    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(link?.getAttribute('href')).toBe('https://www.gnu.org/licenses/gpl-3.0.html');
    expect((link as HTMLAnchorElement).tabIndex).toBe(0);
    expect(link?.getAttribute('target')).not.toBe('_blank');

    const visibleURL = Array.from(container.querySelectorAll<HTMLElement>('*')).find(
      (element) => element.textContent === 'https://www.gnu.org/licenses/gpl-3.0.html',
    );
    expect(visibleURL).toBeDefined();
    expect(getComputedStyle(visibleURL!).userSelect).toBe('text');

    let defaultNavigationAllowed = false;
    const observeClick = (event: Event) => {
      defaultNavigationAllowed = !event.defaultPrevented;
      // jsdom has no navigation engine; observe, then stop only the test navigation.
      event.preventDefault();
    };
    container.addEventListener('click', observeClick, { once: true });
    await act(async () => {
      link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(defaultNavigationAllowed).toBe(true);
    expect(openPopup).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  }
});
