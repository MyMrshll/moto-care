import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { addDays, startOfDay } from 'date-fns';
import { useAppStore } from '../src/store/useAppStore';
import { startReminderSync } from '../src/services/reminderCoordinator';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  AndroidImportance: { MAX: 5 }, AndroidNotificationPriority: { MAX: 'max' },
  IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(), getAllScheduledNotificationsAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(), cancelAllScheduledNotificationsAsync: jest.fn(),
}));

const now = new Date('2026-06-20T10:00:00Z');
const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' } as const;
let pending: Map<string, any>;
let delivered: any[];
let stop: (() => void) | undefined;
let foreground: (state: string) => void;

/** Only native I/O is faked; planner, service, persisted store and coordinator are real. */
async function settle() {
  for (let turn = 0; turn < 8; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
}

function addServicedVehicle(daysAgo = 10) {
  const id = useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 1100 });
  useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 1000, changeDate: addDays(now, -daysAgo).toISOString() });
  return id;
}

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
  jest.setSystemTime(now);
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  AppState.currentState = 'active';
  pending = new Map();
  delivered = [];
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(granted as any);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(granted as any);
  jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockImplementation(async () => [...pending.values()]);
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementation(async (request) => {
    const id = request.identifier!;
    if (request.trigger && 'type' in request.trigger) pending.set(id, request);
    else delivered.push(request);
    return id;
  });
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async (id) => { pending.delete(id); });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    foreground = callback as typeof foreground;
    return { remove: jest.fn() };
  });
  await AsyncStorage.clear();
  useAppStore.getState().resetAll();
  await useAppStore.persist.rehydrate();
  useAppStore.getState().completeOnboarding();
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await settle();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('hydration must finish before native reconciliation; completion immediately schedules the restored vehicles', async () => {
  addServicedVehicle();
  const persisted = JSON.stringify({ state: useAppStore.getState(), version: 0 });
  let release!: (value: string) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const hydrating = useAppStore.persist.rehydrate();
  expect(useAppStore.persist.hasHydrated()).toBe(false);
  stop = startReminderSync();
  await settle();
  expect(Notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  release(persisted);
  await hydrating;
  await settle();
  expect(pending.size).toBe(2);
});

test('onboarding gates reminders and its completion starts synchronization', async () => {
  addServicedVehicle();
  useAppStore.setState({ hasSeenOnboarding: false });
  stop = startReminderSync();
  await settle();
  expect(pending.size).toBe(0);
  useAppStore.getState().completeOnboarding();
  await settle();
  expect(pending.size).toBe(2);
});

test('foreground rechecks revoked native permission, cancels stale schedules and never prompts a denied permission', async () => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ ...granted, status: 'denied', granted: false, canAskAgain: false } as any);
  foreground('active');
  await settle();
  expect(pending.size).toBe(0);
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(granted as any);
  foreground('active');
  await settle();
  expect(pending.size).toBe(2);
});

test('automatic permission prompt waits for a foreground vehicle context and remains once-only after reopen', async () => {
  const undetermined = { ...granted, status: 'undetermined', granted: false };
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(undetermined as any);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ ...undetermined, status: 'denied' } as any);
  AppState.currentState = 'background';
  stop = startReminderSync();
  await settle();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  const id = addServicedVehicle();
  await settle();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  foreground('active');
  await settle();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(pending.size).toBe(0);
  useAppStore.getState().updateKM(id, 1300);
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  await settle();
  stop!();
  stop = startReminderSync();
  await settle();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!).permissionPrompted).toBe(true);
});

test.each(['mutation', 'foreground', 'remount'] as const)('cancelled permission preflight stays askable on the next %s', async (retry) => {
  const id = addServicedVehicle();
  const undetermined = { ...granted, status: 'undetermined', granted: false };
  let release!: (value: any) => void;
  jest.mocked(Notifications.getPermissionsAsync)
    .mockResolvedValueOnce(undetermined as any)
    .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
    .mockResolvedValue(undetermined as any);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ ...undetermined, status: 'denied' } as any);
  stop = startReminderSync();
  await settle();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

  // A real odometer mutation invalidates the guard during the adapter recheck.
  // Backgrounding holds the retry until the explicitly tested future event.
  useAppStore.getState().updateKM(id, 1200);
  AppState.currentState = 'background';
  release(undetermined);
  await settle();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!).permissionPrompted).toBe(false);

  AppState.currentState = 'active';
  if (retry === 'mutation') useAppStore.getState().updateKM(id, 1300);
  if (retry === 'foreground') foreground('active');
  if (retry === 'remount') {
    stop!();
    stop = startReminderSync();
  }
  await settle();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!).permissionPrompted).toBe(true);
  foreground('active');
  await settle();
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

test.each<[string, number, number, number]>([
  ['near due', 58, 1100, 1],
  ['overdue', 65, 1100, 0],
  ['KM warning', 10, 3000, 1],
  ['KM urgent', 10, 3500, 0],
])('%s emits once per service-cycle phase, persisted across mutations and reopen', async (_label, age, km, futureCount) => {
  const id = addServicedVehicle(age);
  useAppStore.getState().updateKM(id, km);
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(1);
  expect(pending.size).toBe(futureCount);
  useAppStore.getState().updateKM(id, km + 1);
  useAppStore.getState().updateVehicle(id, { name: 'Vario Baru' });
  await settle();
  expect(delivered).toHaveLength(1);
  stop!();
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(1);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(Object.keys(saved.receipts).length).toBeGreaterThan(0);
});

test.each(['permission', 'channel'] as const)('a DATE deadline crossed during adapter %s awaits dispatches a real catch-up once', async (boundary) => {
  const deadline = addDays(now, 1);
  deadline.setHours(0, 0, 0, 0);
  jest.setSystemTime(deadline.getTime() - 60_000);
  const id = useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 1100 }, {
    changeKM: 1000, changeDate: addDays(deadline, -60).toISOString(),
  });
  let release!: () => void;
  if (boundary === 'permission') {
    jest.mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce(granted as any)
      .mockResolvedValueOnce(granted as any)
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(granted as any); }));
  } else {
    jest.mocked(Notifications.setNotificationChannelAsync)
      .mockResolvedValueOnce(null as any)
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(null as any); }));
  }
  const normalSchedule = jest.mocked(Notifications.scheduleNotificationAsync).getMockImplementation()!;
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementation(async (request) => {
    // Installed Expo Android accepts but silently drops DATE triggers in the past.
    if (request.trigger && 'type' in request.trigger && request.trigger.type === 'date'
      && new Date(request.trigger.date).getTime() <= Date.now()) return request.identifier!;
    return normalSchedule(request);
  });
  stop = startReminderSync();
  await settle();
  expect(delivered.map((item) => item.content.data.reminderKey.split(':').pop())).toEqual(['warning']);
  jest.setSystemTime(deadline.getTime() + 60_000);
  release();
  await settle();
  expect(delivered.map((item) => item.content.data.reminderKey.split(':').pop())).toEqual(['warning', 'due']);
  expect(delivered[1]).toMatchObject({ trigger: { channelId: 'motocare-reminders' }, content: { data: { fireAt: null } } });
  expect(pending.size).toBe(0);

  useAppStore.getState().updateKM(id, 1200);
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(2);
});

test('scheduled H-3 and due already handed to the OS do not turn into duplicate immediate catch-up notifications', async () => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  for (const [id, item] of pending) if (item.content.data.reminderKey.endsWith(':warning')) pending.delete(id);
  jest.setSystemTime(addDays(now, 48));
  foreground('active');
  await settle();
  expect(delivered).toHaveLength(0);
  expect(pending.size).toBe(1);
  pending.clear();
  jest.setSystemTime(addDays(now, 51));
  stop!();
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(0);
  expect(pending.size).toBe(0);
});

test.each<['warning' | 'due', 'permission' | 'pending read']>([
  ['warning', 'permission'], ['due', 'permission'],
  ['warning', 'pending read'], ['due', 'pending read'],
])('a previously scheduled %s delivered during a coordinator %s await is not replayed', async (phase, boundary) => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const existing = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(`:${phase}`))!;
  const fireAt = existing.content.data.fireAt;
  // Earlier phases were delivered before this race.
  for (const [id, request] of pending) {
    if (request.content.data.fireAt < fireAt) pending.delete(id);
  }
  jest.setSystemTime(fireAt - 60_000);
  let release!: () => void;
  if (boundary === 'permission') {
    jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(
      () => new Promise((resolve) => { release = () => resolve(granted as any); }),
    );
  } else {
    jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockImplementationOnce(
      () => new Promise((resolve) => { release = () => resolve([...pending.values()]); }),
    );
  }
  foreground('active');
  await settle();
  expect(release).toBeDefined();
  // The OS dispatches the original DATE and removes it from pending normally.
  jest.setSystemTime(fireAt + 60_000);
  pending.delete(existing.identifier);
  delivered.push(existing);
  release();
  await settle();
  const samePhase = () => delivered.filter((item) => item.content.data.reminderKey === existing.content.data.reminderKey);
  expect(samePhase()).toHaveLength(1);
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(samePhase()).toHaveLength(1);
});

test('a DATE delivered during an earlier cancellation is not replayed after a signature change', async () => {
  const id = addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const warning = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':warning'))!;
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  pending.delete(warning.identifier);
  delivered.push(warning);
  // Put a stale owned request before the DATE in the native pending snapshot.
  pending = new Map([['reminder-stale', { identifier: 'reminder-stale', content: { data: {} } }], ...pending]);
  jest.setSystemTime(due.content.data.fireAt - 60_000);
  let release!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (identifier) => {
    await new Promise<void>((resolve) => { release = resolve; });
    pending.delete(identifier);
  });
  useAppStore.getState().updateVehicle(id, { name: 'Vario Baru' });
  await settle();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('reminder-stale');
  // The pending-list snapshot is now stale: the OS delivered this DATE while awaiting cancellation.
  jest.setSystemTime(due.content.data.fireAt + 60_000);
  pending.delete(due.identifier);
  delivered.push(due);
  release();
  await settle();
  const dueDispatches = () => delivered.filter((item) => item.content.data.reminderKey === due.content.data.reminderKey);
  expect(dueDispatches()).toHaveLength(1);
  expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith(due.identifier);
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(dueDispatches()).toHaveLength(1);
});

test('KM warning escalates to urgent once, and a new service record starts a new cycle', async () => {
  const id = addServicedVehicle();
  stop = startReminderSync();
  await settle();
  useAppStore.getState().updateKM(id, 3000);
  await settle();
  expect(delivered.map((item) => item.content.data.reminderKey.split(':').pop())).toEqual(['warning']);
  useAppStore.getState().updateKM(id, 3500);
  await settle();
  expect(delivered.map((item) => item.content.data.reminderKey.split(':').pop())).toEqual(['warning', 'due']);
  expect(pending.size).toBe(0);
  useAppStore.getState().updateKM(id, 3600);
  await settle();
  expect(delivered).toHaveLength(2);
  useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 3600, changeDate: now.toISOString() });
  await settle();
  expect(pending.size).toBe(2);
  expect(delivered).toHaveLength(2);
});

test('rapid disable/enable/disable during an in-flight native schedule leaves no stale work', async () => {
  addServicedVehicle();
  let release!: () => void;
  const normalSchedule = jest.mocked(Notifications.scheduleNotificationAsync).getMockImplementation()!;
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementationOnce(async (request) => {
    await new Promise<void>((resolve) => { release = resolve; });
    return normalSchedule(request);
  });
  stop = startReminderSync();
  await settle();
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  release();
  await settle();
  expect(pending.size).toBe(0);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});

test('deleting an urgent vehicle during an async permission read does not send its obsolete immediate alert', async () => {
  const id = addServicedVehicle(65);
  let release!: (value: any) => void;
  jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  stop = startReminderSync();
  await settle();
  useAppStore.getState().removeVehicle(id);
  release(granted);
  await settle();
  expect(delivered).toHaveLength(0);
  expect(pending.size).toBe(0);
});

test('cleanup and remount serialize behind the old native call, so a late old result cannot resurrect disabled reminders', async () => {
  addServicedVehicle();
  let release!: () => void;
  const normalSchedule = jest.mocked(Notifications.scheduleNotificationAsync).getMockImplementation()!;
  jest.mocked(Notifications.scheduleNotificationAsync).mockImplementationOnce(async (request) => {
    await new Promise<void>((resolve) => { release = resolve; });
    return normalSchedule(request);
  });
  stop = startReminderSync();
  await settle();
  stop!();
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  stop = startReminderSync();
  await settle();
  release();
  await settle();
  expect(pending.size).toBe(0);
});

test('a vehicle deleted during the adapter permission recheck is blocked just before native delivery', async () => {
  const id = addServicedVehicle(65);
  let release!: (value: any) => void;
  jest.mocked(Notifications.getPermissionsAsync)
    .mockResolvedValueOnce(granted as any)
    .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  stop = startReminderSync();
  await settle();
  useAppStore.getState().removeVehicle(id);
  release(granted);
  await settle();
  expect(delivered).toHaveLength(0);
});

test('losing vehicle context while permission request is preparing does not open a stale OS dialog', async () => {
  const id = addServicedVehicle();
  const undetermined = { ...granted, status: 'undetermined', granted: false };
  let release!: (value: any) => void;
  jest.mocked(Notifications.getPermissionsAsync)
    .mockResolvedValueOnce(undetermined as any)
    .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
    .mockResolvedValue(undetermined as any);
  stop = startReminderSync();
  await settle();
  useAppStore.getState().removeVehicle(id);
  release(undetermined);
  await settle();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('a failed native delivery rolls back its receipt and foreground retries without poisoning the serial queue', async () => {
  addServicedVehicle(65);
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(Notifications.scheduleNotificationAsync).mockRejectedValueOnce(new Error('native scheduling failed'));
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(0);
  expect(warning).toHaveBeenCalled();
  foreground('active');
  await settle();
  expect(delivered).toHaveLength(1);
  foreground('active');
  await settle();
  expect(delivered).toHaveLength(1);
});

test('cancelling an OS-pending DATE after its deadline retains its reservation instead of replaying', async () => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const warning = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':warning'))!;
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  // H-3 actually dispatched, but the OS still holds the delayed due request.
  pending.delete(warning.identifier);
  delivered.push(warning);
  jest.setSystemTime(due.content.data.fireAt + 60_000);
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(due.identifier);
  expect(pending.size).toBe(0);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts[due.content.data.reminderKey]).toMatchObject({ fireAt: due.content.data.fireAt });
  expect(saved.receipts[warning.content.data.reminderKey]).toBeDefined();

  useAppStore.getState().updateSettings({ notificationEnabled: true });
  await settle();
  expect(delivered.map((item) => item.content.data.reminderKey.split(':').pop())).toEqual(['warning']);
  // No replay is allowed even if cancellation actually won and the due alert was missed.
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(delivered).toHaveLength(1);
});

test('a late pending DATE cancellation retains its reservation across cleanup and remount', async () => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const warning = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':warning'))!;
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  pending.delete(warning.identifier);
  // Another OS request makes the old reconciliation hit its guard after cancellation.
  pending.set('unrelated', { identifier: 'unrelated', content: { data: {} } });
  jest.setSystemTime(due.content.data.fireAt + 60_000);
  let release!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (id) => {
    await new Promise<void>((resolve) => { release = resolve; });
    pending.delete(id);
  });
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(due.identifier);
  stop!();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  stop = startReminderSync();
  release();
  await settle();
  expect(delivered).toHaveLength(0);
  expect([...pending.keys()]).toEqual(['unrelated']);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts[due.content.data.reminderKey]).toMatchObject({ fireAt: due.content.data.fireAt });
  foreground('active');
  await settle();
  expect(delivered).toHaveLength(0);
});

test.each(['permission', 'cancellation'] as const)('an ambiguous DATE reservation prevents replay across remount when its deadline passes during %s', async (boundary) => {
  addServicedVehicle(58);
  stop = startReminderSync();
  await settle();
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  const warningKey = delivered[0].content.data.reminderKey;
  expect(delivered).toHaveLength(1);
  expect(delivered[0].content.data.fireAt).toBeNull();
  const before = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  // The later request forces a revision guard before the old reconcile's final save.
  pending.set('unrelated', { identifier: 'unrelated', content: { data: {} } });
  jest.setSystemTime(due.content.data.fireAt - 60_000);
  let releasePermission!: () => void;
  let releaseCancellation!: () => void;
  jest.mocked(Notifications.getPermissionsAsync).mockImplementationOnce(
    () => new Promise((resolve) => { releasePermission = () => resolve(granted as any); }),
  );
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (id) => {
    await new Promise<void>((resolve) => { releaseCancellation = resolve; });
    pending.delete(id);
  });
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(releasePermission).toBeDefined();
  // Cross the deadline at either native boundary while the OS still holds the DATE.
  if (boundary === 'permission') jest.setSystemTime(due.content.data.fireAt + 60_000);
  releasePermission();
  await settle();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(due.identifier);
  expect(pending.has(due.identifier)).toBe(true);
  if (boundary === 'cancellation') jest.setSystemTime(due.content.data.fireAt + 60_000);
  stop!();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  stop = startReminderSync();
  releaseCancellation();
  await settle();

  const dueDispatches = () => delivered.filter((item) => item.content.data.reminderKey === due.content.data.reminderKey);
  expect(dueDispatches()).toHaveLength(0);
  expect([...pending.keys()]).toEqual(['unrelated']);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts[due.content.data.reminderKey]).toEqual(before.receipts[due.content.data.reminderKey]);
  expect(saved.receipts[warningKey]).toEqual(before.receipts[warningKey]);

  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(dueDispatches()).toHaveLength(0);
  expect(delivered).toHaveLength(1);
});

test.each(['rename', 'disable/remount/reenable'] as const)('a DATE delivered during its own cancellation is not replayed after %s', async (action) => {
  const id = addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const warning = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':warning'))!;
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  pending.delete(warning.identifier);
  delivered.push(warning);
  jest.setSystemTime(due.content.data.fireAt - 1);
  let release!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (identifier) => {
    await new Promise<void>((resolve) => { release = resolve; });
    // Expo returns void even if this DATE already fired and disappeared.
    pending.delete(identifier);
  });
  if (action === 'rename') useAppStore.getState().updateVehicle(id, { name: 'Vario Baru' });
  else useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(due.identifier);
  expect(release).toBeDefined();
  jest.setSystemTime(due.content.data.fireAt + 1);
  pending.delete(due.identifier);
  delivered.push(due);
  if (action === 'disable/remount/reenable') {
    stop!();
    useAppStore.getState().updateSettings({ notificationEnabled: true });
    stop = startReminderSync();
  }
  release();
  await settle();
  const dueDispatches = () => delivered.filter((item) => item.content.data.reminderKey === due.content.data.reminderKey);
  expect(dueDispatches()).toHaveLength(1);
  expect(dueDispatches()[0]).toBe(due);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts[due.content.data.reminderKey]).toMatchObject({ fireAt: due.content.data.fireAt });
  foreground('active');
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  stop!();
  stop = startReminderSync();
  await settle();
  expect(dueDispatches()).toHaveLength(1);
});

test.each([-1, 0, 1])('DATE reservation pruning uses live cancellation completion at deadline %i ms', async (offset) => {
  addServicedVehicle(58);
  stop = startReminderSync();
  await settle();
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  const before = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  jest.setSystemTime(due.content.data.fireAt - 2);
  let release!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (identifier) => {
    await new Promise<void>((resolve) => { release = resolve; });
    pending.delete(identifier);
  });
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(release).toBeDefined();
  jest.setSystemTime(due.content.data.fireAt + offset);
  release();
  await settle();
  expect(pending.size).toBe(0);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  if (offset < 0) expect(saved.receipts[due.content.data.reminderKey]).toBeUndefined();
  else expect(saved.receipts[due.content.data.reminderKey]).toEqual(before.receipts[due.content.data.reminderKey]);

  jest.setSystemTime(due.content.data.fireAt + 2);
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  await settle();
  const dueDispatches = () => delivered.filter((item) => item.content.data.reminderKey === due.content.data.reminderKey);
  expect(dueDispatches()).toHaveLength(offset < 0 ? 1 : 0);
  foreground('active');
  stop!();
  stop = startReminderSync();
  await settle();
  expect(dueDispatches()).toHaveLength(offset < 0 ? 1 : 0);
});

test('future DATE cancellation invalidation is persisted before an expired revision exits', async () => {
  addServicedVehicle(58);
  stop = startReminderSync();
  await settle();
  const due = [...pending.values()].find((item) => item.content.data.reminderKey.endsWith(':due'))!;
  // Force the next request to encounter the stopped revision's guard.
  pending.set('unrelated', { identifier: 'unrelated', content: { data: {} } });
  jest.setSystemTime(due.content.data.fireAt - 2);
  let release!: () => void;
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementationOnce(async (identifier) => {
    await new Promise<void>((resolve) => { release = resolve; });
    pending.delete(identifier);
  });
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(release).toBeDefined();
  stop!();
  stop = undefined;
  jest.setSystemTime(due.content.data.fireAt - 1);
  release();
  await settle();
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts[due.content.data.reminderKey]).toBeUndefined();
  jest.setSystemTime(due.content.data.fireAt + 1);
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  stop = startReminderSync();
  await settle();
  expect(delivered.filter((item) => item.content.data.reminderKey === due.content.data.reminderKey)).toHaveLength(1);
  expect([...pending.keys()]).toEqual(['unrelated']);
});

test('turning reminders off before a deadline removes future receipts, so reenable can catch up honestly', async () => {
  addServicedVehicle();
  stop = startReminderSync();
  await settle();
  useAppStore.getState().updateSettings({ notificationEnabled: false });
  await settle();
  expect(pending.size).toBe(0);
  const saved = JSON.parse((await AsyncStorage.getItem('motocare-reminder-state-v1'))!);
  expect(saved.receipts).toEqual({});
  jest.setSystemTime(addDays(now, 51));
  useAppStore.getState().updateSettings({ notificationEnabled: true });
  await settle();
  expect(delivered).toHaveLength(1);
  expect(delivered[0].content.data.reminderKey.endsWith(':due')).toBe(true);
});

test('real add + service actions coalesce into two absolute deadlines after startup', async () => {
  stop = startReminderSync();
  await settle();
  expect(pending.size).toBe(0);
  const id = addServicedVehicle();
  await settle();
  expect(pending.size).toBe(2);
  expect([...pending.values()].map((item) => item.content.data.vehicleId)).toEqual([id, id]);
  expect([...pending.values()].map((item) => item.trigger.date.getTime())).toEqual([
    startOfDay(addDays(now, 47)).getTime(), startOfDay(addDays(now, 50)).getTime(),
  ]);
  expect(delivered).toEqual([]);
});

test.each(['disabled', 'deleted', 'reset'] as const)('%s cancels every owned schedule including the legacy id, without touching unrelated work', async (action) => {
  const id = addServicedVehicle();
  pending.set(`reminder-${id}`, { identifier: `reminder-${id}`, content: { data: { vehicleId: id } } });
  pending.set('unrelated', { identifier: 'unrelated', content: { data: {} } });
  stop = startReminderSync();
  await settle();
  if (action === 'disabled') useAppStore.getState().updateSettings({ notificationEnabled: false });
  if (action === 'deleted') useAppStore.getState().removeVehicle(id);
  if (action === 'reset') useAppStore.getState().resetAll();
  await settle();
  expect([...pending.keys()]).toEqual(['unrelated']);
});

test('unchanged state is idempotent; global limits, overrides and deleting a service log replace stale dates', async () => {
  const id = addServicedVehicle();
  stop = startReminderSync();
  await settle();
  const initialCalls = jest.mocked(Notifications.scheduleNotificationAsync).mock.calls.length;
  useAppStore.getState().setActiveVehicle(id);
  useAppStore.getState().updateKM(id, 1200);
  await settle();
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(initialCalls);
  useAppStore.getState().updateSettings({ dayLimit: 30 });
  await settle();
  expect([...pending.values()].map((item) => item.trigger.date.getTime())).toEqual([startOfDay(addDays(now, 17)).getTime(), startOfDay(addDays(now, 20)).getTime()]);
  useAppStore.getState().updateVehicle(id, { dayLimitOverride: 20 });
  await settle();
  expect([...pending.values()].map((item) => item.trigger.date.getTime())).toEqual([startOfDay(addDays(now, 7)).getTime(), startOfDay(addDays(now, 10)).getTime()]);
  useAppStore.getState().removeOilRecord(useAppStore.getState().oilRecords[0].id);
  await settle();
  expect(pending.size).toBe(0);
  expect(delivered).toHaveLength(1);
});
