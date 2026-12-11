import { addDays, subDays } from 'date-fns';
import { calculateOilStatus } from '../src/utils/statusEngine';
import { formatServiceDate, parseServiceDate } from '../src/utils/validation';
import { OilRecord, Settings, Vehicle } from '../src/types';

const settings: Settings = { kmLimit: 2500, dayLimit: 60, notificationEnabled: true };
const vehicle: Vehicle = { id: 'v', name: 'A', currentKM: 12000, createdAt: new Date().toISOString() };
const record = (changeKM: number, date: Date, id = 'r'): OilRecord => ({ id, vehicleId: 'v', changeKM, changeDate: date.toISOString() });

test('uses the supplied clock to calculate service age', () => {
  const now = subDays(new Date(), 30);
  const status = calculateOilStatus(vehicle, [record(12000, subDays(now, 45))], settings, now);
  expect(status.daysDiff).toBe(45);
  expect(status.status).toBe('WARNING');
});

test('chooses the higher odometer for two services on the same calendar date', () => {
  const date = subDays(new Date(), 1);
  const status = calculateOilStatus(vehicle, [record(9000, date, 'initial'), record(11000, date, 'latest')], settings);
  expect(status.lastRecord?.id).toBe('latest');
  expect(status.kmDiff).toBe(1000);
});

test('uses the higher mileage service on the same local day for mixed-precision status limits', () => {
  const legacy: OilRecord = { id: 'legacy', vehicleId: vehicle.id, changeKM: 10000, changeDate: '2026-01-10T10:30:00+07:00' };
  const localDate = formatServiceDate(new Date(legacy.changeDate));
  const midnight = parseServiceDate(localDate, new Date(2026, 0, 20))!;
  const latest: OilRecord = { id: 'latest', vehicleId: vehicle.id, changeKM: 11000, changeDate: midnight.toISOString() };
  const now = addDays(midnight, 10);

  for (const records of [[legacy, latest], [latest, legacy]]) {
    expect(calculateOilStatus(vehicle, records, settings, now)).toEqual(expect.objectContaining({
      lastRecord: latest,
      status: 'SAFE',
      kmDiff: 1000,
      kmRemaining: 1500,
      daysDiff: 10,
      daysRemaining: 50,
    }));
  }
});

test('keeps later calendar days ahead of mileage even for inconsistent legacy history', () => {
  const older = record(11000, new Date(2026, 0, 10, 23, 59), 'older');
  const latest = record(10000, new Date(2026, 0, 11), 'latest');
  const now = new Date(2026, 0, 20);
  for (const records of [[older, latest], [latest, older]]) {
    expect(calculateOilStatus(vehicle, records, settings, now).lastRecord).toBe(latest);
  }
});

test('breaks equal calendar-day and mileage ties by ID regardless of input order', () => {
  const first = record(11000, new Date(2026, 0, 10), 'a');
  const second = record(11000, new Date(2026, 0, 10, 10, 30), 'z');
  const now = new Date(2026, 0, 20);
  for (const records of [[first, second], [second, first]]) {
    expect(calculateOilStatus(vehicle, records, settings, now).lastRecord).toBe(first);
  }
});

test('uses locale-independent lexical IDs for equal-day equal-mileage records', () => {
  const first = record(11000, new Date(2026, 0, 10), 'm5j00000');
  const second = record(11000, new Date(2026, 0, 10), 'm5y00000');
  const now = new Date(2026, 0, 20);
  for (const history of [[first, second], [second, first]]) {
    expect(calculateOilStatus(vehicle, history, settings, now).lastRecord).toBe(first);
  }
});

test.each([0, 10])('treats a raw date-only service as local midnight at age %i calendar days', (daysDiff) => {
  const latest: OilRecord = { id: 'date-only', vehicleId: vehicle.id, changeKM: 11000, changeDate: '2026-01-10' };
  // Local constructors cover both today's validity and calendar age in any runner timezone.
  const now = addDays(new Date(2026, 0, 10, 0, 30), daysDiff);
  expect(calculateOilStatus(vehicle, [latest], settings, now)).toEqual(expect.objectContaining({
    lastRecord: latest,
    daysDiff,
    daysRemaining: settings.dayLimit - daysDiff,
  }));
});

test('invalid legacy dates do not produce a falsely safe status', () => {
  const status = calculateOilStatus(vehicle, [{ ...record(12000, new Date()), changeDate: 'broken' }], settings);
  expect(status.status).toBe('URGENT');
  expect(Number.isFinite(status.percentUsed)).toBe(true);
});
