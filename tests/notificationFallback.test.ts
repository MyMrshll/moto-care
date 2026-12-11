import { afterEach, expect, jest, test } from '@jest/globals';
import { Alert, Platform } from 'react-native';

jest.mock('expo-notifications', () => { throw new Error('Native notifications unavailable in this client'); });

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('unavailable-native fallback is explicitly an in-app alert, not a successful OS notification', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { notificationService } = require('../src/services/notificationService');
  await expect(notificationService.requestPermissions()).resolves.toBe(false);
  await expect(notificationService.getPermissions()).resolves.toBeNull();
  await notificationService.testNotification('Vario');
  jest.runAllTimers();
  expect(alert).toHaveBeenCalledTimes(1);
  const [title, message] = alert.mock.calls[0];
  expect(`${title} ${message}`).toMatch(/bukan notifikasi (sistem|OS)/i);
  expect(message).toMatch(/development build|build native/i);
  expect(message).not.toMatch(/otomatis aktif|berhasil.*(dipemicu|dikirim)/i);
});
