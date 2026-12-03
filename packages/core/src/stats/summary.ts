import { parseKey } from '../entry/key.ts';
import { isDue, isNew, type States } from '../session/sets.ts';
import { DAY } from '../srs/time.ts';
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

const countedOf = (keys: readonly string[]): ((key: string) => boolean) => {
  const live = new Set(keys);
  return (key) => live.has(key) || parseKey(key).kind === 'own';
};

export const countedEntries = (input: { states: States; keys: readonly string[] }): string[] =>
  [...new Set([...input.keys, ...Object.keys(input.states).filter(countedOf(input.keys))])].filter((key) => parseKey(key).kind !== 'exercise');

export const entryCounts = (input: { states: States; keys: readonly string[]; now: number }): { due: number; new: number; hard: number } => {
  const counted = countedOf(input.keys);
  const entries = countedEntries(input);
  return {
    due: entries.filter((key) => isDue(input.states[key] ?? null, input.now)).length,
    new: entries.filter((key) => isNew(input.states[key] ?? null)).length,
    hard: Object.entries(input.states).filter(([key, state]) => counted(key) && state.hard?.state === 'hard').length,
  };
};

const FORECAST_DAYS = 7;

type Forecast = { due: readonly [number, number, number, number, number, number, number]; fresh: number };

export const forecastOf = (input: { states: States; keys: readonly string[]; now: number; timeZone: string }): Forecast => {
  const dayNumber = (t: number): number => Date.parse(`${dayKey(t, input.timeZone)}T00:00:00Z`) / DAY;
  const today = dayNumber(input.now);
  const states = countedEntries(input).map((key) => input.states[key] ?? null);
  const ahead = states.flatMap((state) => (state === null || isNew(state) ? [] : [Math.max(dayNumber(state.dueAt) - today, 0)]));
  const due = Array.from({ length: FORECAST_DAYS }, (_, day) => ahead.filter((each) => each === day).length);
  return { due: due as unknown as Forecast['due'], fresh: states.filter(isNew).length };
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
    forecast: forecastOf(input).due,
  };
};
