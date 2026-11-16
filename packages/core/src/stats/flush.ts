import type { DayCounters } from './day.ts';
import type { Buckets } from './interval.ts';

export type StoredDay = DayCounters & { readonly buckets?: Buckets };

export type FieldWrite<T> = { readonly path: readonly string[]; readonly value: T };

export const dayKey = (t: number, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t);
  const part = (type: string) => parts.find((each) => each.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};

export const dayWrites = (
  day: string,
  counters: DayCounters,
  buckets: Buckets,
): {
  readonly month: string;
  readonly increments: readonly FieldWrite<number>[];
  readonly buckets: FieldWrite<Buckets>;
} => {
  const base = ['days', day.slice(8)];
  const { cat, ...flat } = counters;
  const counts: FieldWrite<number>[] = Object.entries(flat).map(([name, value]) => ({ path: [...base, name], value }));
  for (const [category, each] of Object.entries(cat)) {
    counts.push({ path: [...base, 'cat', category, 'n'], value: each.n });
    counts.push({ path: [...base, 'cat', category, 'ok'], value: each.ok });
  }
  return {
    month: day.slice(0, 7),
    increments: counts.filter(({ value }) => value !== 0),
    buckets: { path: [...base, 'buckets'], value: buckets },
  };
};
