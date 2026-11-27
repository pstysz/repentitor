import { type Category, type DayCounters, overrideCounters } from './day.ts';
import type { Buckets } from './interval.ts';
import type { Telemetry } from './telemetry.ts';

export type StoredDay = Partial<DayCounters> & {
  readonly buckets?: Buckets;
  readonly approx?: true;
  readonly telemetry?: Telemetry;
};

export type FieldWrite<T> = { readonly path: readonly string[]; readonly value: T };

const COUNTERS = ['n', 'ok', 'typo', 'wrong', 'hint', 'ms', 'skip'] as const;

const formatters = new Map<string, Intl.DateTimeFormat>();

export const dayKey = (t: number, timeZone: string): string => {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(t);
  const part = (type: string) => parts.find((each) => each.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const dayIncrements = (day: string, counters: DayCounters): FieldWrite<number>[] => {
  const base = ['days', day.slice(8)];
  const increments = COUNTERS.map((name) => ({ path: [...base, name], value: counters[name] }));
  for (const [category, each] of Object.entries(counters.cat)) {
    increments.push({ path: [...base, 'cat', category, 'n'], value: each.n });
    increments.push({ path: [...base, 'cat', category, 'ok'], value: each.ok });
  }
  return increments;
};

export const dayWrites = (
  day: string,
  counters: DayCounters,
  buckets: Buckets,
): {
  readonly month: string;
  readonly increments: readonly FieldWrite<number>[];
  readonly buckets: FieldWrite<Buckets> | null;
} => {
  const increments = dayIncrements(day, counters);
  const answered = increments.some(({ value }) => value !== 0);
  return {
    month: day.slice(0, 7),
    increments: answered ? increments : [],
    buckets: answered ? { path: ['days', day.slice(8), 'buckets'], value: buckets } : null,
  };
};

export const overrideWrites = (
  answeredAt: number,
  timeZone: string,
  category: Category,
): { readonly month: string; readonly increments: readonly FieldWrite<number>[] } => {
  const day = dayKey(answeredAt, timeZone);
  return { month: day.slice(0, 7), increments: dayIncrements(day, overrideCounters(category)) };
};
