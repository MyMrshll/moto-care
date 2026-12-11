import { addDays, startOfDay } from 'date-fns';
import { planReminders } from '../src/services/reminderPlanner';
import { calculateOilStatus } from '../src/utils/statusEngine';
import type { OilRecord, Settings, Vehicle } from '../src/types';

const now = new Date('2026-06-20T10:00:00.000Z');
const settings: Settings = { kmLimit: 2500, dayLimit: 60, notificationEnabled: true };
const vehicle: Vehicle = {
  id: 'v1', name: 'Vario', currentKM: 1100, createdAt: now.toISOString(),
};
const record: OilRecord = {
  id: 'r1', vehicleId: vehicle.id, changeKM: 1000,
  changeDate: addDays(now, -10).toISOString(),
};

test('H-3 and due use the latest service date, not the time reconciliation runs', () => {
  const input = { vehicles: [vehicle], oilRecords: [record], settings };
  const first = planReminders(input, now);
  const reopened = planReminders(input, addDays(now, 1));

  expect(first.reminders.map((item) => [item.phase, item.fireAt])).toEqual([
    ['warning', startOfDay(addDays(new Date(record.changeDate), 57)).getTime()],
    ['due', startOfDay(addDays(new Date(record.changeDate), 60)).getTime()],
  ]);
  expect(reopened).toEqual(first);
  expect(first.reminders[0]).toMatchObject({ vehicleId: 'v1', vehicleName: 'Vario' });
});

test('legacy 23:00 service timestamps schedule H-3 and due at the status engine calendar-day boundaries', () => {
  const serviceDate = addDays(now, -10);
  serviceDate.setHours(23, 0, 0, 0);
  const legacy = { ...record, changeDate: serviceDate.toISOString() };
  const input = { vehicles: [vehicle], oilRecords: [legacy], settings };
  const warning = startOfDay(addDays(serviceDate, 57));
  const due = startOfDay(addDays(serviceDate, 60));

  expect(planReminders(input, now).reminders.map((item) => [item.phase, item.fireAt])).toEqual([
    ['warning', warning.getTime()], ['due', due.getTime()],
  ]);
  expect(calculateOilStatus(vehicle, [legacy], settings, warning).daysRemaining).toBe(3);
  expect(planReminders(input, warning).reminders[0]).toMatchObject({ phase: 'warning', fireAt: null });
  expect(calculateOilStatus(vehicle, [legacy], settings, due).status).toBe('URGENT');
  expect(planReminders(input, due).reminders).toEqual([expect.objectContaining({ phase: 'due', fireAt: null })]);
});

test('raw YYYY-MM-DD history schedules the same local calendar deadlines as the status engine', () => {
  const serviceStart = new Date(2026, 5, 10);
  const localNow = new Date(2026, 5, 20, 10);
  const rawDate = { ...record, changeDate: '2026-06-10' };
  const input = { vehicles: [vehicle], oilRecords: [rawDate], settings };
  const due = addDays(serviceStart, settings.dayLimit);
  expect(calculateOilStatus(vehicle, [rawDate], settings, localNow).daysDiff).toBe(10);
  expect(planReminders(input, localNow).reminders.map((item) => [item.phase, item.fireAt])).toEqual([
    ['warning', addDays(due, -3).getTime()], ['due', due.getTime()],
  ]);
  expect(planReminders(input, due).reminders).toEqual([
    expect.objectContaining({ phase: 'due', fireAt: null }),
  ]);
});

test.each([
  [3, 1100, [['warning', null], ['due', 3]]],
  [1, 1100, [['warning', null], ['due', 1]]],
  [0, 1100, [['due', null]]],
  [-5, 1100, [['due', null]]],
  [50, 3000, [['warning', null], ['due', 50]]],
  [50, 3500, [['due', null]]],
] as const)('remaining days %s, odometer %s: catch up now without scheduling past triggers', (days, km, expected) => {
  const changed = { ...record, changeDate: addDays(now, days - 60).toISOString() };
  const result = planReminders({ vehicles: [{ ...vehicle, currentKM: km }], oilRecords: [changed], settings }, now);
  expect(result.reminders.map((item) => [item.phase, item.fireAt])).toEqual(
    expected.map(([phase, delay]) => [phase, delay === null ? null : startOfDay(addDays(now, delay)).getTime()]),
  );
});

test.each([0, 3])('calendar-day remaining %s catches up at the start of the day, not 24 hours later', (daysRemaining) => {
  const morning = new Date(2026, 5, 20, 0, 5);
  const serviceDate = addDays(morning, daysRemaining - 60);
  serviceDate.setHours(23, 0, 0, 0);
  const result = planReminders({ vehicles: [vehicle], oilRecords: [{ ...record, changeDate: serviceDate.toISOString() }], settings }, morning);
  expect(result.reminders[0]).toMatchObject({ phase: daysRemaining === 0 ? 'due' : 'warning', fireAt: null });
});

test('planner shares the engine latest-record rules for invalid/future history and tied higher service KM', () => {
  const higher = { ...record, id: 'higher', changeKM: 3400 };
  const history = [
    { ...record, id: 'bad', changeDate: 'invalid legacy date' },
    { ...record, id: 'future', changeDate: addDays(now, 1).toISOString() },
    record, higher,
  ];
  const result = planReminders({ vehicles: [{ ...vehicle, currentKM: 3500 }], oilRecords: history, settings }, now);
  expect(result.reminders.map((item) => item.fireAt)).toEqual([startOfDay(addDays(now, 47)).getTime(), startOfDay(addDays(now, 50)).getTime()]);
  expect(result.cycleKeys[0]).toContain('higher');
});

test('disabled reminders keep the service-cycle keys but produce no native work', () => {
  const disabled = { ...settings, notificationEnabled: false };
  const input = { vehicles: [vehicle], oilRecords: [record] };
  expect(planReminders({ ...input, settings: disabled }, now)).toEqual({
    reminders: [], cycleKeys: planReminders({ ...input, settings }, now).cycleKeys,
  });
  expect(planReminders({ vehicles: [], oilRecords: [record], settings }, now)).toEqual({ reminders: [], cycleKeys: [] });
});

test('latest service and per-vehicle limits win without mutating history or using another vehicle', () => {
  const latest = { ...record, id: 'latest', changeDate: addDays(now, -2).toISOString() };
  const unrelated = { ...record, id: 'unrelated', vehicleId: 'other', changeDate: now.toISOString() };
  const history = [record, unrelated, latest];
  const plan = planReminders({
    vehicles: [{ ...vehicle, dayLimitOverride: 10, kmLimitOverride: 1000 }],
    oilRecords: history, settings,
  }, now);
  expect(plan.reminders.map((item) => item.fireAt)).toEqual([startOfDay(addDays(now, 5)).getTime(), startOfDay(addDays(now, 8)).getTime()]);
  expect(history.map((item) => item.id)).toEqual(['r1', 'unrelated', 'latest']);
  expect(planReminders({ vehicles: [{ ...vehicle, currentKM: 1800, kmLimitOverride: 1000 }], oilRecords: [record], settings }, now).reminders[0].fireAt).toBeNull();
});

test('new vehicles without a service record get an actionable immediate reminder, never a guessed date', () => {
  const result = planReminders({ vehicles: [vehicle], oilRecords: [], settings }, now);
  expect(result.reminders).toHaveLength(1);
  expect(result.reminders[0]).toMatchObject({ phase: 'due', fireAt: null });
  expect(result.reminders[0].body).toMatch(/belum.*catatan/i);
});
