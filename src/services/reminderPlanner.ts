import { addDays, parseISO, startOfDay } from 'date-fns';
import { calculateOilStatus } from '../utils/statusEngine';
import { isServiceLimit } from '../utils/validation';
import type { OilRecord, Settings, Vehicle } from '../types';

export type ReminderPhase = 'warning' | 'due';

export interface PlannedReminder {
  identifier: string;
  vehicleId: string;
  vehicleName: string;
  cycleKey: string;
  dedupeKey: string;
  phase: ReminderPhase;
  /** null delivers immediately; a timestamp is an absolute service-date deadline. */
  fireAt: number | null;
  title: string;
  body: string;
}

export interface ReminderSnapshot {
  vehicles: Vehicle[];
  oilRecords: OilRecord[];
  settings: Settings;
}

export interface ReminderPlan {
  cycleKeys: string[];
  reminders: PlannedReminder[];
}

export const REMINDER_PREFIX = 'motocare-reminder:';

/** No clock reads or native calls: the same service cycle has stable deadlines and keys. */
export function planReminders(snapshot: ReminderSnapshot, now: Date): ReminderPlan {
  const plan: ReminderPlan = { cycleKeys: [], reminders: [] };
  for (const vehicle of snapshot.vehicles) {
    const status = calculateOilStatus(vehicle, snapshot.oilRecords, snapshot.settings, now);
    const record = status.lastRecord;
    const cycleKey = JSON.stringify([vehicle.id, record?.id, record?.changeDate, record?.changeKM]);
    plan.cycleKeys.push(cycleKey);
    if (!snapshot.settings.notificationEnabled) continue;
    const configuredDays = vehicle.dayLimitOverride ?? snapshot.settings.dayLimit;
    const configuredKM = vehicle.kmLimitOverride ?? snapshot.settings.kmLimit;
    const dayLimit = isServiceLimit(configuredDays) ? configuredDays : 60;
    const kmLimit = isServiceLimit(configuredKM) ? configuredKM : 2500;
    const due = record ? startOfDay(addDays(parseISO(record.changeDate), dayLimit)) : now;
    const warningAt = addDays(due, -3).getTime();
    const kmUsed = status.kmDiff;
    const urgent = status.status === 'URGENT';
    for (const phase of (urgent ? ['due'] : ['warning', 'due']) as ReminderPhase[]) {
      const immediate = urgent || (phase === 'warning' && (status.daysRemaining <= 3 || kmUsed >= kmLimit * 0.8));
      plan.reminders.push({
        identifier: `${REMINDER_PREFIX}${vehicle.id}:${phase}`,
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        cycleKey,
        dedupeKey: `${cycleKey}:${phase}`,
        phase,
        fireAt: immediate ? null : (phase === 'warning' ? warningAt : due.getTime()),
        title: phase === 'due' ? 'Waktunya Ganti Oli' : 'Pengingat Ganti Oli',
        body: !record
          ? `Motor ${vehicle.name} belum memiliki catatan ganti oli. Catat servis terakhir untuk menentukan jadwal berikutnya.`
          : phase === 'due'
            ? `Oli motor ${vehicle.name} sudah mencapai batas servis. Segera lakukan penggantian oli.`
            : `Oli motor ${vehicle.name} mendekati batas servis. Siapkan jadwal ganti oli.`,
      });
    }
  }
  return plan;
}
