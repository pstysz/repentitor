export const REMINDER_STEP_MINUTES = 5;

export type ReminderSchedule = { readonly on: boolean; readonly time: string; readonly days: readonly number[] };

const DAY_MS = 86_400_000;
const LOOKAHEAD_DAYS = 8;

const formatters = new Map<string, Intl.DateTimeFormat>();

const localParts = (t: number, timeZone: string): { year: number; month: number; day: number; wall: number } => {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  const values: Record<string, number> = Object.fromEntries(formatter.formatToParts(t).map((part) => [part.type, Number(part.value)]));
  const { year, month, day, hour, minute, second } = values as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
  return { year, month, day, wall: Date.UTC(year, month - 1, day, hour, minute, second) };
};

const offsetAt = (t: number, timeZone: string): number => localParts(t, timeZone).wall - Math.floor(t / 1000) * 1000;

const wallToEpoch = (wall: number, timeZone: string): number => {
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  const valid = [wall - before, wall - after].filter((t) => offsetAt(t, timeZone) === wall - t);
  return valid.length === 0 ? wall - before : Math.min(...valid);
};

export const floorToStep = (time: string): string => {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const floored = minutes - (minutes % REMINDER_STEP_MINUTES);
  return `${String(Math.floor(floored / 60)).padStart(2, '0')}:${String(floored % 60).padStart(2, '0')}`;
};

export const nextReminderAt = (reminders: ReminderSchedule, timezone: string, now: number): number | undefined => {
  if (!reminders.on) return undefined;
  const hour = Number(reminders.time.slice(0, 2));
  const minute = Number(reminders.time.slice(3));
  const { year, month, day } = localParts(now, timezone);
  for (let offset = 0; offset < LOOKAHEAD_DAYS; offset++) {
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    const isoWeekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
    if (!reminders.days.includes(isoWeekday)) continue;
    const at = wallToEpoch(date.getTime() + (hour * 60 + minute) * 60_000, timezone);
    if (at > now) return at;
  }
  return undefined;
};
