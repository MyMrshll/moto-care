import { addDays } from 'date-fns';
import { selectLatestRecord, selectVehicleRecords, useAppStore } from '../src/store/useAppStore';
import { planReminders } from '../src/services/reminderPlanner';
import { calculateOilStatus } from '../src/utils/statusEngine';
import { formatServiceDate, parseServiceDate } from '../src/utils/validation';

beforeEach(() => useAppStore.getState().resetAll());

test('creates a vehicle and its dated initial record in one state transition', () => {
  const listener = jest.fn();
  const unsubscribe = useAppStore.subscribe(listener);
  const changeDate = new Date(Date.now() - 20 * 86400000).toISOString();
  const id = useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 12000 }, { changeKM: 10000, changeDate, notes: 'Data awal' });
  unsubscribe();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(useAppStore.getState().oilRecords).toEqual([expect.objectContaining({ vehicleId: id, changeKM: 10000, changeDate })]);
  expect(useAppStore.getState().vehicles[0].currentKM).toBe(12000);
});

test('an invalid initial service record does not leave a partial vehicle behind', () => {
  expect(() => useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 12000 }, { changeKM: 13000, changeDate: new Date().toISOString() })).toThrow();
  expect(useAppStore.getState().vehicles).toHaveLength(0);
  expect(useAppStore.getState().oilRecords).toHaveLength(0);
});

test('recording a previous oil change preserves the newer current odometer', () => {
  const id = useAppStore.getState().addVehicle({ name: 'Vario', currentKM: 12000 });
  useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 10000, changeDate: new Date().toISOString() });
  expect(useAppStore.getState().vehicles[0].currentKM).toBe(12000);
});

test.each([NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects invalid odometer %s at every vehicle write boundary', (km) => {
  expect(() => useAppStore.getState().addVehicle({ name: 'Invalid', currentKM: km })).toThrow();
  const id = useAppStore.getState().addVehicle({ name: 'Valid', currentKM: 10000 });
  expect(() => useAppStore.getState().updateKM(id, km)).toThrow();
  expect(() => useAppStore.getState().updateVehicle(id, { currentKM: km })).toThrow();
});

test('rejects odometer rollback through either update path', () => {
  const id = useAppStore.getState().addVehicle({ name: 'A', currentKM: 12000 });
  expect(() => useAppStore.getState().updateKM(id, 11999)).toThrow();
  expect(() => useAppStore.getState().updateVehicle(id, { currentKM: 9000 })).toThrow();
  expect(useAppStore.getState().vehicles[0].currentKM).toBe(12000);
});

test('rejects records for missing vehicles without mutating state', () => {
  expect(() => useAppStore.getState().addOilRecord({ vehicleId: 'missing', changeKM: 100, changeDate: new Date().toISOString() })).toThrow();
  expect(useAppStore.getState().oilRecords).toHaveLength(0);
});

test('rejects invalid or future service dates without storing records', () => {
  const id = useAppStore.getState().addVehicle({ name: 'A', currentKM: 100 });
  for (const changeDate of ['not-a-date', '2026-02-30', new Date(Date.now() + 86400000).toISOString()]) {
    expect(() => useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 100, changeDate })).toThrow();
  }
  expect(useAppStore.getState().oilRecords).toHaveLength(0);
});

test('rejects mileage that contradicts earlier or later service records', () => {
  const id = useAppStore.getState().addVehicle({ name: 'A', currentKM: 12000 });
  const middle = new Date(2026, 0, 10, 10, 30);
  useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 10000, changeDate: middle.toISOString() });
  expect(() => useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 9000, changeDate: new Date(2026, 0, 11).toISOString() })).toThrow('KM servis tidak sesuai urutan tanggal riwayat');
  expect(() => useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 11000, changeDate: new Date(2026, 0, 9).toISOString() })).toThrow('KM servis tidak sesuai urutan tanggal riwayat');
  expect(useAppStore.getState().oilRecords).toHaveLength(1);
  expect(useAppStore.getState().vehicles[0].currentKM).toBe(12000);
});

test.each([10000, 12000])('accepts a higher mileage calendar-date service without rewriting legacy data or decreasing odometer %i', (currentKM) => {
  const legacyDate = '2026-01-10T10:30:00+07:00';
  const id = useAppStore.getState().addVehicle({ name: 'A', currentKM }, { changeKM: 10000, changeDate: legacyDate });
  const legacy = { ...useAppStore.getState().oilRecords[0] };
  // The form serializes local midnight; derive the local day so this also runs outside WIB.
  const calendarDate = formatServiceDate(new Date(legacyDate));
  const now = new Date(2026, 0, 20);
  const serviceDate = parseServiceDate(calendarDate, now)!;
  const changeDate = serviceDate.toISOString();

  expect(() => useAppStore.getState().addOilRecord({ vehicleId: id, changeKM: 11000, changeDate })).not.toThrow();

  const state = useAppStore.getState();
  const latest = state.oilRecords[1];
  expect(state.oilRecords).toEqual([
    legacy,
    expect.objectContaining({ vehicleId: id, changeKM: 11000, changeDate }),
  ]);
  expect(state.vehicles[0].currentKM).toBe(Math.max(currentKM, 11000));
  expect(selectLatestRecord(id)(state)).toBe(latest);
  expect(selectVehicleRecords(id)(state)).toEqual([latest, legacy]);
  expect(calculateOilStatus(state.vehicles[0], state.oilRecords, state.settings, now).lastRecord).toBe(latest);
  const due = planReminders(state, now).reminders.find((reminder) => reminder.phase === 'due');
  expect(due?.cycleKey).toBe(JSON.stringify([id, latest.id, latest.changeDate, latest.changeKM]));
  expect(due?.fireAt).toBe(addDays(serviceDate, state.settings.dayLimit).getTime());
  expect(() => state.updateKM(id, 10000)).toThrow('Odometer tidak boleh lebih kecil');
  expect(() => state.updateVehicle(id, { currentKM: 10000 })).toThrow('Odometer tidak boleh lebih kecil');
});

test('keeps an existing active vehicle when a stale notification selects an unknown ID', () => {
  const id = useAppStore.getState().addVehicle({ name: 'A', currentKM: 100 });
  useAppStore.getState().setActiveVehicle('removed');
  expect(useAppStore.getState().activeVehicleId).toBe(id);
});
