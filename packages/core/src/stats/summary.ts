import { parseKey } from '../entry/key.ts';
import { isDue, isNew, type States } from '../session/sets.ts';
import type { StatsMonth, StatsSummary } from '../store/stats.ts';
import { SCHEMA_VERSION } from '../store/version.ts';
import { dayKey } from './flush.ts';

export type Months = Readonly<Record<string, StatsMonth>>;

const counts = (months: Months, day: string): boolean => (months[day.slice(0, 7)]?.days?.[day.slice(8)]?.n ?? 0) > 0;

const dayBefore = (day: string): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export const streakOf = (months: Months, today: string): number => {
  let streak = 0;
  for (let day = counts(months, today) ? today : dayBefore(today); counts(months, day); day = dayBefore(day)) streak++;
  return streak;
};

const lastCountingDay = (months: Months): string | null => {
  const days = Object.entries(months).flatMap(([month, stats]) =>
    Object.entries(stats.days ?? {})
      .filter(([, day]) => (day.n ?? 0) > 0)
      .map(([day]) => `${month}-${day}`),
  );
  return days.sort().at(-1) ?? null;
};

export const entryCounts = (input: { states: States; keys: readonly string[]; now: number }): { due: number; new: number; hard: number } => {
  const live = new Set(input.keys);
  const counted = (key: string): boolean => live.has(key) || parseKey(key).kind === 'own';
  const entries = [...new Set([...input.keys, ...Object.keys(input.states).filter(counted)])].filter((key) => parseKey(key).kind !== 'exercise');
  return {
    due: entries.filter((key) => isDue(input.states[key] ?? null, input.now)).length,
    new: entries.filter((key) => isNew(input.states[key] ?? null)).length,
    hard: Object.entries(input.states).filter(([key, state]) => counted(key) && state.hard?.state === 'hard').length,
  };
};

export const summaryOf = (input: { months: Months; states: States; keys: readonly string[]; now: number; timeZone: string }): StatsSummary => {
  const { due, hard } = entryCounts(input);
  return {
    schemaVersion: SCHEMA_VERSION,
    at: input.now,
    streak: streakOf(input.months, dayKey(input.now, input.timeZone)),
    lastDay: lastCountingDay(input.months),
    due,
    hard,
  };
};
