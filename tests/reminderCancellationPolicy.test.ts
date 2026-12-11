import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { addDays } from 'date-fns';
import { useAppStore } from '../src/store/useAppStore';
import { startReminderSync } from '../src/services/reminderCoordinator';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(), setNotificationChannelAsync: jest.fn(),
  AndroidImportance: { MAX: 5 }, AndroidNotificationPriority: { MAX: 'max' },
  IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
  PermissionStatus: { GRANTED: 'granted' },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(), getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(), getPresentedNotificationsAsync: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(),
}));

const now = new Date('2026-06-20T10:00:00Z');
const stateKey = 'motocare-reminder-state-v1';
const granted: Notifications.NotificationPermissionsStatus = {
  status: Notifications.PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: 'never',
};
const baseGet = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
const baseSet = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
let stop: (() => void) | undefined;
let foreground: (state: AppStateStatus) => void;

async function settle() {
  for (let turn = 0; turn < 8; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
}

function clone(value: unknown): unknown {
  return value === undefined ? { resultType: 'void' } : JSON.parse(JSON.stringify(value));
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  jest.spyOn(Math, 'random').mockReturnValue(0.4);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    foreground = callback;
    return { remove: jest.fn() };
  });
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await settle();
  jest.mocked(AsyncStorage.getItem).mockImplementation(baseGet);
  jest.mocked(AsyncStorage.setItem).mockImplementation(baseSet);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** Real coordinator/service/planner/store; only storage and native boundaries are simulated. */
async function simulate(action: 'rename' | 'disable/remount/reenable', nativeDeliveryWins: boolean) {
  stop?.();
  stop = undefined;
  await settle();
  jest.setSystemTime(now);
  AppState.currentState = 'active';
  jest.mocked(AsyncStorage.getItem).mockImplementation(baseGet);
  jest.mocked(AsyncStorage.setItem).mockImplementation(baseSet);
  await AsyncStorage.clear();
  useAppStore.getState().resetAll();
  await useAppStore.persist.rehydrate();
  useAppStore.getState().completeOnboarding();

  const observed: Record<string, unknown>[] = [];
  const pending = new Map<string, Notifications.NotificationRequest>();
  const delivered: Notifications.NotificationRequest[] = [];
  const tray: Notifications.Notification[] = [];
  async function observe<T>(method: string, args: unknown[], work: () => T | Promise<T>): Promise<T> {
    observed.push({ method, edge: 'call', at: Date.now(), args: clone(args) });
    const result = await work();
    observed.push({ method, edge: 'return', at: Date.now(), result: clone(result) });
    return result;
  }
  jest.mocked(AsyncStorage.getItem).mockImplementation((key) => observe('storage.getItem', [key], () => baseGet(key)));
  jest.mocked(AsyncStorage.setItem).mockImplementation((key, value) => observe('storage.setItem', [key, value], () => baseSet(key, value)));
  jest.mocked(Notifications.getPermissionsAsync).mockImplementation(() => observe('permissions', [], () => granted));
  jest.mocked(Notifications.requestPermissionsAsync).mockImplementation((...args) => observe('requestPermissions', args, () => granted));
  jest.mocked(Notifications.setNotificationChannelAsync).mockImplementation((...args) => observe('channel', args, () => null));
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockImplementation(() => observe('pending', [], () => [...pending.values()]));
  jest.mocked(Notifications.getPresentedNotificationsAsync).mockImplementation(() => observe('presented', [], () => [...tray]));
  jest.mocked(Notifications.getLastNotificationResponseAsync).mockImplementation(() => observe('lastResponse', [], () => null));
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementation((input) => observe('schedule', [input], () => {
    if (!input.identifier) throw new Error('The coordinator must supply a stable identifier');
    const request: Notifications.NotificationRequest = {
      identifier: input.identifier, trigger: input.trigger,
      content: {
        title: input.content.title ?? null, subtitle: input.content.subtitle ?? null,
        body: input.content.body ?? null, data: input.content.data ?? {},
        categoryIdentifier: input.content.categoryIdentifier ?? null, sound: 'default',
      },
    };
    if (request.trigger && 'type' in request.trigger) pending.set(request.identifier, request);
    else delivered.push(request);
    return request.identifier;
  }));
  let releaseCancellation!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation((identifier) => observe('cancel', [identifier], async () => {
    await new Promise<void>((resolve) => { releaseCancellation = resolve; });
    pending.delete(identifier);
    // The installed Expo Promise<void> cannot distinguish removal from an already absent ID.
  }));

  const id = useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 1100 }, {
    changeKM: 1000, changeDate: addDays(now, -10).toISOString(),
  });
  stop = startReminderSync();
  await settle();
  const warning = [...pending.values()].find((request) => String(request.content.data.reminderKey).endsWith(':warning'))!;
  const due = [...pending.values()].find((request) => String(request.content.data.reminderKey).endsWith(':due'))!;
  const fireAt = due.content.data.fireAt;
  const dueKey = due.content.data.reminderKey;
  if (typeof fireAt !== 'number' || typeof dueKey !== 'string') throw new Error('Expected a scheduled DATE reservation');
  pending.delete(warning.identifier);
  delivered.push(warning);
  jest.setSystemTime(fireAt - 1);
  expect(await Notifications.getPresentedNotificationsAsync()).toEqual([]);
  if (action === 'rename') useAppStore.getState().updateVehicle(id, { name: 'Vario Baru' });
  else useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(releaseCancellation).toBeDefined();

  // The alternatives are deliberately invisible to JS. Cancellation can remove the DATE
  // before its deadline, yet its acknowledgement can arrive after the deadline.
  if (!nativeDeliveryWins) pending.delete(due.identifier);
  AppState.currentState = 'background';
  jest.setSystemTime(fireAt + 1);
  if (nativeDeliveryWins) {
    pending.delete(due.identifier);
    delivered.push(due);
    tray.push({ date: fireAt, request: due });
    tray.length = 0; // Displayed then dismissed without a tap/response.
  }
  if (action === 'disable/remount/reenable') {
    stop!();
    useAppStore.getState().updateSettings({ notificationEnabled: true });
    stop = startReminderSync();
  }
  releaseCancellation();
  await settle();
  expect(await Notifications.getPresentedNotificationsAsync()).toEqual([]);
  expect(await Notifications.getLastNotificationResponseAsync()).toBeNull();

  // Neither a foreground retry, toggle nor another remount may replay the reserved phase.
  AppState.currentState = 'active';
  foreground('active');
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  stop!();
  stop = startReminderSync();
  await settle();
  const durable = await AsyncStorage.getItem(stateKey);
  const dueDispatches = delivered.filter((request) => request.content.data.reminderKey === dueKey);
  const result = {
    observed, durable, dueKey, fireAt,
    hiddenNativeDueDeliveries: Number(nativeDeliveryWins),
    immediateDueDispatches: dueDispatches.filter((request) => !request.trigger || !('type' in request.trigger)).length,
    totalDueDeliveries: dueDispatches.length,
  };
  stop!();
  stop = undefined;
  await settle();
  jest.mocked(AsyncStorage.getItem).mockImplementation(baseGet);
  jest.mocked(AsyncStorage.setItem).mockImplementation(baseSet);
  return result;
}

test.each(['rename', 'disable/remount/reenable'] as const)(
  'no replay after %s with identical observable I/O and zero or one hidden native delivery',
  async (action) => {
    const cancellationWins = await simulate(action, false);
    const deliveryWins = await simulate(action, true);
    const evidenceDir = process.env.MOTOCARE_REMINDER_EVIDENCE_DIR;
    if (evidenceDir) {
      writeFileSync(join(evidenceDir, action === 'rename' ? 'rename-pair.json' : 'toggle-pair.json'),
        JSON.stringify({ action, cancellationWins, deliveryWins }, null, 2));
    }
    expect(deliveryWins.observed).toEqual(cancellationWins.observed);
    expect(deliveryWins.durable).toBe(cancellationWins.durable);
    expect(cancellationWins.hiddenNativeDueDeliveries).toBe(0);
    expect(deliveryWins.hiddenNativeDueDeliveries).toBe(1);
    expect(cancellationWins.immediateDueDispatches).toBe(0);
    expect(deliveryWins.immediateDueDispatches).toBe(0);
    expect(cancellationWins.totalDueDeliveries).toBe(0); // Accepted miss, not fabricated catch-up.
    expect(deliveryWins.totalDueDeliveries).toBe(1);
    expect(JSON.parse(cancellationWins.durable!)).toMatchObject({
      receipts: { [cancellationWins.dueKey]: { fireAt: cancellationWins.fireAt } },
    });
  },
);
