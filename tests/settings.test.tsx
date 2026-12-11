import React from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { Alert, Linking, Switch } from 'react-native';
import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { useAppStore } from '../src/store/useAppStore';
import { notificationService } from '../src/services/notificationService';
import appConfig from '../app.json';

jest.mock('../src/services/notificationService', () => ({
  notificationService: { requestPermissions: jest.fn(), testNotification: jest.fn() },
}));

beforeEach(async () => {
  await useAppStore.persist.rehydrate();
  useAppStore.getState().resetAll();
  useAppStore.getState().updateSettings({ kmLimit: 3000, dayLimit: 90, notificationEnabled: false });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(notificationService.requestPermissions).mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

it('replaces unsaved drafts with reset settings so saving cannot restore stale limits', () => {
  const view = render(<SettingsScreen />);
  fireEvent.changeText(view.getByDisplayValue('3000'), '3333');
  fireEvent.changeText(view.getByDisplayValue('90'), '55');
  fireEvent.press(view.getByText('Reset Semua Data'));
  const resetButton = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Reset');
  expect(resetButton?.onPress).toBeDefined();
  act(() => { resetButton?.onPress?.(); });

  expect(view.getByDisplayValue('2500')).toBeTruthy();
  expect(view.getByDisplayValue('60')).toBeTruthy();
  expect(view.UNSAFE_getByType(Switch).props.value).toBe(true);
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings).toEqual({ kmLimit: 2500, dayLimit: 60, notificationEnabled: true });
});

it('resynchronizes drafts when the store is reset while Settings stays mounted', () => {
  const view = render(<SettingsScreen />);
  fireEvent.changeText(view.getByDisplayValue('3000'), '4444');
  act(() => { useAppStore.getState().resetAll(); });
  expect(view.getByDisplayValue('2500')).toBeTruthy();
  expect(view.getByDisplayValue('60')).toBeTruthy();
  expect(view.UNSAFE_getByType(Switch).props.value).toBe(true);
});

it.each(['0', '-1', '1.5', 'Infinity', '9007199254740992'])('rejects invalid KM limit %s without saving', (value) => {
  const view = render(<SettingsScreen />);
  fireEvent.changeText(view.getByDisplayValue('3000'), value);
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings.kmLimit).toBe(3000);
  expect(Alert.alert).toHaveBeenCalledWith('Error', expect.stringMatching(/bilangan bulat positif/i));
});

it.each(['0', '-1', '1.5', 'Infinity', '9007199254740992'])('rejects invalid day limit %s without saving', (value) => {
  const view = render(<SettingsScreen />);
  fireEvent.changeText(view.getByDisplayValue('90'), value);
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings.dayLimit).toBe(90);
  expect(Alert.alert).toHaveBeenCalledWith('Error', expect.stringMatching(/bilangan bulat positif/i));
});

it('shows the version from the Expo app configuration', () => {
  const view = render(<SettingsScreen />);
  expect(view.getByText(appConfig.expo.version)).toBeTruthy();
});

it('shows the copyright owner and GPL notice without claiming a warranty', () => {
  const view = render(<SettingsScreen />);
  expect(view.getByText('© 2026 Ferta Junindi (MyMrshll)')).toBeTruthy();
  expect(view.getByText(/GPL versi 3 atau versi lebih baru/)).toBeTruthy();
  expect(view.getByText(/tanpa jaminan/i)).toBeTruthy();
});

it('opens the official GPL license from an accessible link', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);
  const view = render(<SettingsScreen />);
  await act(async () => { fireEvent.press(view.getByRole('link', { name: 'Baca lisensi GNU GPL v3' })); });
  expect(openURL).toHaveBeenCalledWith('https://www.gnu.org/licenses/gpl-3.0.html');
});

it('reports a failed license link without changing saved settings', async () => {
  jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('Browser unavailable'));
  const savedSettings = useAppStore.getState().settings;
  const view = render(<SettingsScreen />);
  await act(async () => { await fireEvent.press(view.getByRole('link', { name: 'Baca lisensi GNU GPL v3' })); });
  expect(Alert.alert).toHaveBeenCalledWith('Lisensi tidak dapat dibuka', expect.stringContaining('https://www.gnu.org/licenses/gpl-3.0.html'));
  expect(useAppStore.getState().settings).toEqual(savedSettings);
});

it('requests permission when enabling reminders and keeps denied notifications off', async () => {
  jest.mocked(notificationService.requestPermissions).mockResolvedValue(false);
  const view = render(<SettingsScreen />);
  await act(async () => { fireEvent(view.UNSAFE_getByType(Switch), 'valueChange', true); });

  expect(notificationService.requestPermissions).toHaveBeenCalledTimes(1);
  expect(view.UNSAFE_getByType(Switch).props.value).toBe(false);
  expect(Alert.alert).toHaveBeenCalledWith(expect.stringMatching(/izin/i), expect.stringMatching(/nonaktif/i));
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings.notificationEnabled).toBe(false);
});

it('distinguishes H-3 time reminders from KM checks after manual odometer updates', () => {
  const view = render(<SettingsScreen />);
  expect(view.getByText(/H-3 sebelum batas waktu/)).toBeTruthy();
  expect(view.getByText(/KM diperiksa setelah odometer diperbarui secara manual/)).toBeTruthy();
});

it('does not save an unfinished permission decision and saves granted reminders afterwards', async () => {
  let resolvePermission!: (granted: boolean) => void;
  jest.mocked(notificationService.requestPermissions).mockImplementationOnce(
    () => new Promise((resolve) => { resolvePermission = resolve; }),
  );
  const view = render(<SettingsScreen />);
  fireEvent.changeText(view.getByDisplayValue('3000'), '4000');
  fireEvent(view.UNSAFE_getByType(Switch), 'valueChange', true);
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings.kmLimit).toBe(3000);
  expect(Alert.alert).not.toHaveBeenCalled();

  await act(async () => { resolvePermission(true); });
  expect(view.UNSAFE_getByType(Switch).props.value).toBe(true);
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings).toEqual({ kmLimit: 4000, dayLimit: 90, notificationEnabled: true });
});

it('does not let a late permission refusal overwrite a confirmed reset', async () => {
  let resolvePermission!: (granted: boolean) => void;
  jest.mocked(notificationService.requestPermissions).mockImplementationOnce(
    () => new Promise((resolve) => { resolvePermission = resolve; }),
  );
  const view = render(<SettingsScreen />);
  fireEvent(view.UNSAFE_getByType(Switch), 'valueChange', true);
  fireEvent.press(view.getByText('Reset Semua Data'));
  const resetButton = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Reset');
  act(() => { resetButton?.onPress?.(); });
  jest.mocked(Alert.alert).mockClear();
  await act(async () => { resolvePermission(false); });
  expect(view.UNSAFE_getByType(Switch).props.value).toBe(true);
  expect(Alert.alert).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Simpan Pengaturan'));
  expect(useAppStore.getState().settings.notificationEnabled).toBe(true);
});

it('does not show permission alerts after Settings has unmounted', async () => {
  let resolvePermission!: (granted: boolean) => void;
  jest.mocked(notificationService.requestPermissions).mockImplementationOnce(
    () => new Promise((resolve) => { resolvePermission = resolve; }),
  );
  const view = render(<SettingsScreen />);
  fireEvent(view.UNSAFE_getByType(Switch), 'valueChange', true);
  view.unmount();
  await act(async () => { resolvePermission(false); });
  expect(Alert.alert).not.toHaveBeenCalled();
});
