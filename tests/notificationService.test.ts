import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { Alert, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { notificationService } from '../src/services/notificationService';
import type { PlannedReminder } from '../src/services/reminderPlanner';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  AndroidImportance: { MAX: 5 }, AndroidNotificationPriority: { MAX: 'max' },
  IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'scheduled'),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  addNotificationResponseReceivedListener: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponse: jest.fn(),
}));

const reminder: PlannedReminder = {
  identifier: 'motocare-reminder:v1:warning', vehicleId: 'v1', vehicleName: 'Vario',
  cycleKey: 'cycle-1', dedupeKey: 'cycle-1:warning', phase: 'warning',
  fireAt: new Date('2027-06-20T10:00:00Z').getTime(), title: 'Ganti Oli', body: 'Siapkan servis.',
};

beforeEach(() => {
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true, expires: 'never' } as any);
});

afterEach(() => { jest.restoreAllMocks(); });

test('the native test reports scheduled work, not a guaranteed banner or proof automatic reminders are enabled', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await notificationService.testNotification('Vario');
  const [title, message] = alert.mock.calls[0];
  expect(`${title} ${message}`).toMatch(/dijadwalkan/i);
  expect(message).toMatch(/pengaturan sistem/i);
  expect(message).not.toMatch(/akan muncul/i);
  const body = jest.mocked(Notifications.scheduleNotificationAsync).mock.calls[0][0].content.body;
  expect(body).toMatch(/tes notifikasi lokal/i);
  expect(body).not.toMatch(/sistem pengingat aktif/i);
});

test('live and cached copies of the same response navigate once and clear the native cache', async () => {
  const response = { notification: { date: 100, request: { identifier: 'response-1', content: { data: { vehicleId: 'v1' } } } }, actionIdentifier: 'default' } as any;
  let receive!: (value: any) => void;
  const remove = jest.fn();
  jest.mocked(Notifications.addNotificationResponseReceivedListener).mockImplementation((callback) => {
    receive = callback;
    return { remove };
  });
  jest.mocked(Notifications.getLastNotificationResponseAsync).mockResolvedValueOnce(response);
  const navigate = jest.fn();
  const cleanup = notificationService.setupResponseListener(navigate);
  receive(response);
  await Promise.resolve();
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(Notifications.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  cleanup();
  cleanup();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('a cached response resolved after cleanup cannot navigate an unmounted tree', async () => {
  let release!: (value: any) => void;
  const remove = jest.fn();
  jest.mocked(Notifications.addNotificationResponseReceivedListener).mockReturnValueOnce({ remove });
  jest.mocked(Notifications.getLastNotificationResponseAsync).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const navigate = jest.fn();
  const cleanup = notificationService.setupResponseListener(navigate);
  cleanup();
  release({ notification: { date: 101, request: { identifier: 'response-after-cleanup', content: { data: { vehicleId: 'v1' } } } }, actionIdentifier: 'default' });
  await Promise.resolve();
  expect(navigate).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('a denied native permission blocks scheduling even when the app toggle is on', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'denied', granted: false, canAskAgain: false, expires: 'never' } as any);
  await expect(notificationService.scheduleReminder(reminder)).resolves.toBe(false);
  await expect(notificationService.requestPermissions()).resolves.toBe(false);
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('the silent permission read recognizes iOS provisional permission without asking', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'undetermined', granted: false, canAskAgain: true, expires: 'never', ios: { status: 3 } } as any);
  await expect(notificationService.getPermissions()).resolves.toMatchObject({ granted: true, canAskAgain: true });
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('planned reminders use the installed Expo DATE trigger and stable dedup data', async () => {
  await expect(notificationService.scheduleReminder(reminder)).resolves.toBe(true);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
    identifier: reminder.identifier,
    content: expect.objectContaining({
      title: reminder.title, body: reminder.body,
      data: expect.objectContaining({ vehicleId: 'v1', screen: 'OilChange', reminderKey: reminder.dedupeKey, fireAt: reminder.fireAt }),
    }),
    trigger: { type: 'date', date: new Date(reminder.fireAt!), channelId: 'motocare-reminders' },
  });
  expect(Notifications.setNotificationChannelAsync).toHaveBeenCalled();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});
