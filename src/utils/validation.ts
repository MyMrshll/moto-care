import { format, isValid, parseISO, startOfDay } from 'date-fns';

export function isOdometer(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function isServiceLimit(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function parseOdometer(value: string): number | null {
  const text = value.trim();
  const number = Number(text);
  return /^\d+$/.test(text) && isOdometer(number) ? number : null;
}

export function formatServiceDate(value = new Date()): string {
  return format(value, 'yyyy-MM-dd');
}

/** A local calendar date, never a silently normalized or future date. */
export function parseServiceDate(value: string, now = new Date()): Date | null {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = parseISO(text);
  return isValid(date) && formatServiceDate(date) === text && date <= startOfDay(now) ? date : null;
}
