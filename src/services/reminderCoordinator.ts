import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppStore } from '../store/useAppStore';
import { notificationService } from './notificationService';
import { planReminders, REMINDER_PREFIX } from './reminderPlanner';

const REMINDER_STATE_KEY = 'motocare-reminder-state-v1';
// Shared across mounts: a late native promise cannot race a cleanup/remount.
let serializedWork: Promise<void> = Promise.resolve();

interface ReminderState {
  permissionPrompted: boolean;
  // Phase reservations, not evidence of native delivery or presentation.
  receipts: Record<string, { cycleKey: string; fireAt: number }>;
}

async function readReminderState(): Promise<ReminderState> {
  const raw = await AsyncStorage.getItem(REMINDER_STATE_KEY);
  const state = raw ? JSON.parse(raw) : {};
  return { permissionPrompted: state.permissionPrompted === true, receipts: state.receipts || {} };
}

async function saveReminderState(state: ReminderState) {
  await AsyncStorage.setItem(REMINDER_STATE_KEY, JSON.stringify(state));
}

async function reconcile(isCurrent: () => boolean) {
  if (!useAppStore.persist.hasHydrated()) return;
  const snapshot = useAppStore.getState();
  const now = new Date();
  const plan = planReminders(snapshot, now);
  const saved = await readReminderState();
  if (!isCurrent()) return;
  let permissions = await notificationService.getPermissions();
  if (!isCurrent()) return;
  if (snapshot.hasSeenOnboarding && snapshot.settings.notificationEnabled && snapshot.vehicles.length > 0
    && AppState.currentState === 'active' && !saved.permissionPrompted
    && permissions?.status === 'undetermined' && permissions.canAskAgain && !permissions.granted) {
    // At most one contextual automatic prompt; Settings may still request explicitly.
    saved.permissionPrompted = true;
    await saveReminderState(saved);
    if (!isCurrent()) {
      saved.permissionPrompted = false;
      await saveReminderState(saved);
      return;
    }
    let attempted = false;
    try {
      await notificationService.requestPermissions(
        () => isCurrent() && AppState.currentState === 'active',
        () => { attempted = true; },
      );
      permissions = await notificationService.getPermissions();
    } finally {
      // A cancelled preflight is not a dialog attempt, even if its revision expired.
      if (!attempted && !permissions?.granted && permissions?.status !== 'denied' && permissions?.canAskAgain !== false) {
        saved.permissionPrompted = false;
        await saveReminderState(saved);
      }
    }
  }
  if (!isCurrent()) return;
  if (!snapshot.hasSeenOnboarding || !permissions?.granted) plan.reminders = [];
  const scheduled = await notificationService.getScheduledReminders();
  if (!isCurrent()) return;
  const desired = new Map(plan.reminders.map((item) => [item.identifier, item]));
  const desiredKeys = new Set(plan.reminders.map((item) => item.dedupeKey));
  // Elapsed reservations suppress replay even when native cancellation is ambiguous.
  const completed = new Set(Object.keys(saved.receipts).filter((key) => saved.receipts[key].fireAt <= Date.now()));
  const unchanged = new Set<string>();
  for (const request of scheduled) {
    if (!isCurrent()) return;
    const reminder = desired.get(request.identifier);
    // An earlier cancellation can outlast another DATE's native delivery.
    const receipt = reminder && saved.receipts[reminder.dedupeKey];
    if (reminder && receipt && receipt.fireAt <= Date.now()) completed.add(reminder.dedupeKey);
    if (reminder && (request.content.data?.reminderSignature === JSON.stringify(reminder)
      || (completed.has(reminder.dedupeKey) && request.content.data?.reminderKey === reminder.dedupeKey))) {
      // Keep late OS deliveries rather than cancelling and replaying them as immediate alerts.
      unchanged.add(reminder.identifier);
    } else if (request.identifier.startsWith(REMINDER_PREFIX) || request.identifier.startsWith('reminder-')) {
      await notificationService.cancelScheduledReminder(request.identifier);
      const key = request.content.data?.reminderKey;
      const fireAt = request.content.data?.fireAt;
      // Expo resolves void even if the DATE fired during this cancellation await.
      // Invalidate only a matching DATE still in the future at acknowledgement.
      if (typeof key === 'string' && typeof fireAt === 'number'
        && saved.receipts[key]?.fireAt === fireAt && fireAt > Date.now()) {
        delete saved.receipts[key];
        completed.delete(key);
        // Persist cancellation even if the next guard abandons this old revision.
        await saveReminderState(saved);
      }
    }
  }
  // Persist future cancellation invalidations before a revision guard can return.
  // Native awaits can cross a deadline: prune against live time, retaining ambiguity.
  for (const [key, receipt] of Object.entries(saved.receipts)) {
    if (!plan.cycleKeys.includes(receipt.cycleKey)
      || (receipt.fireAt > Date.now() && !desiredKeys.has(key))) delete saved.receipts[key];
  }
  for (const reminder of plan.reminders) {
    if (!isCurrent()) break;
    const previous = saved.receipts[reminder.dedupeKey];
    // A prior OS handoff can finish while native reads/cancellations are awaited.
    // Recheck the live clock before replacing that receipt with a catch-up.
    if (completed.has(reminder.dedupeKey) || (previous && previous.fireAt <= Date.now())) continue;
    saved.receipts[reminder.dedupeKey] = { cycleKey: reminder.cycleKey, fireAt: reminder.fireAt ?? now.getTime() };
    if (unchanged.has(reminder.identifier)) continue;
    // Favor no replay: storage/native dispatch cannot share an atomic transaction.
    // Reserve before dispatch so reopening cannot replay an immediate phase.
    await saveReminderState(saved);
    if (!isCurrent()) {
      if (previous) saved.receipts[reminder.dedupeKey] = previous;
      else delete saved.receipts[reminder.dedupeKey];
      break;
    }
    try {
      if (!(await notificationService.scheduleReminder(reminder, isCurrent))) delete saved.receipts[reminder.dedupeKey];
    } catch (error) {
      delete saved.receipts[reminder.dedupeKey];
      await saveReminderState(saved);
      throw error;
    }
  }
  await saveReminderState(saved);
}

/** Mount once at the app root; cleanup is safe even with native work in flight. */
export function startReminderSync(): () => void {
  let stopped = false;
  let running = false;
  let dirty = false;
  let revision = 0;

  const invalidate = () => {
    if (stopped) return;
    revision++;
    dirty = true;
    if (running) return;
    running = true;
    serializedWork = serializedWork.then(async () => {
      try {
        while (dirty && !stopped) {
          dirty = false;
          const version = revision;
          try {
            await reconcile(() => !stopped && version === revision && useAppStore.persist.hasHydrated());
          } catch (error) {
            console.warn('Reminder synchronization failed:', error);
          }
        }
      } finally {
        running = false;
        if (dirty && !stopped) invalidate();
      }
    });
  };

  const unsubscribe = useAppStore.subscribe(invalidate);
  const unsubscribeHydration = useAppStore.persist.onFinishHydration(invalidate);
  const appStateSubscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') invalidate();
  });
  invalidate();
  return () => {
    stopped = true;
    unsubscribe();
    unsubscribeHydration();
    appStateSubscription.remove();
  };
}
