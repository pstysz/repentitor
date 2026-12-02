import { HARD_BONUS, staleness } from '../session/mix.ts';
import type { States } from '../session/sets.ts';
import { classOf } from '../srs/outcome.ts';
import type { Category } from './day.ts';
import { dayKey, type StoredDay } from './flush.ts';
import { type Buckets, masteredCount } from './interval.ts';
import { entryCounts, type Months, streakOf } from './summary.ts';

export const WEAK_LIMIT = 15;

const ACTIVITY_WEEKS = 18;
const TREND_WEEKS = 12;
const LEVELS = 3;
const MIN_ACCURACY_ANSWERS = 5;
const MIN_WEAK_ANSWERS = 6;
const WEAK_AREAS = 6;
const RETENTION_DAYS = 30;

export type ProgressEntry = { readonly key: string; readonly lessonId: string; readonly tags: readonly string[] };

type ActivityDay = {
  readonly day: string;
  readonly n: number;
  readonly ok: number;
  readonly percent: number | null;
  readonly level: 0 | 1 | 2 | 3;
  readonly future: boolean;
  readonly approx: boolean;
};

type WeakArea = { readonly name: string; readonly share: number; readonly n: number };

const addDays = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

const daysFrom = (first: string, count: number): string[] => Array.from({ length: count }, (_, i) => addDays(first, i));

const weeksEndingAt = (today: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => addDays(mondayOf(today), -7 * (count - 1 - i)));

const storedDay = (months: Months, day: string): StoredDay => months[day.slice(0, 7)]?.days?.[day.slice(8)] ?? {};

const totalOf = (months: Months, days: readonly string[], pick: (day: StoredDay) => number | undefined): number =>
  days.reduce((total, day) => total + (pick(storedDay(months, day)) ?? 0), 0);

const categoryTotals = (months: Months, days: readonly string[], categories: readonly Category[]): { n: number; ok: number } => {
  const each = (field: 'n' | 'ok') =>
    totalOf(months, days, (day) => categories.reduce((sum, category) => sum + (day.cat?.[category]?.[field] ?? 0), 0));
  return { n: each('n'), ok: each('ok') };
};

const percentOf = ({ n, ok }: { n: number; ok: number }): number | null => (n >= MIN_ACCURACY_ANSWERS ? Math.round((100 * ok) / n) : null);

export const kpisOf = (input: {
  months: Months;
  states: States;
  itemKeys: readonly string[];
  entryKeys: readonly string[];
  now: number;
  timeZone: string;
}): { today: number; accuracy: number | null; minutes: number; mastered: number; total: number; tricky: number; streak: number } => {
  const today = dayKey(input.now, input.timeZone);
  const week = daysFrom(addDays(today, -6), 7);
  const answered = totalOf(input.months, week, (day) => day.n);
  return {
    today: storedDay(input.months, today).n ?? 0,
    accuracy: answered === 0 ? null : Math.round((100 * totalOf(input.months, week, (day) => day.ok)) / answered),
    minutes: Math.round(
      totalOf(
        input.months,
        daysFrom(mondayOf(today), 7).filter((day) => day <= today),
        (day) => day.ms,
      ) / 60_000,
    ),
    mastered: masteredCount(input.itemKeys.map((key) => input.states[key] ?? null)),
    total: input.itemKeys.length,
    tricky: entryCounts({ states: input.states, keys: input.entryKeys, now: input.now }).hard,
    streak: streakOf(input.months, today),
  };
};

export const activityOf = (months: Months, today: string): { weeks: readonly (readonly ActivityDay[])[]; approxBefore: string | null } => {
  const stored = daysFrom(addDays(mondayOf(today), -7 * (ACTIVITY_WEEKS - 1)), ACTIVITY_WEEKS * 7).map((day) => ({
    day,
    stored: storedDay(months, day),
  }));
  const max = Math.max(...stored.map((each) => each.stored.n ?? 0));
  const days = stored.map(({ day, stored: each }): ActivityDay => {
    const n = each.n ?? 0;
    return {
      day,
      n,
      ok: each.ok ?? 0,
      percent: n === 0 ? null : Math.round((100 * (each.ok ?? 0)) / n),
      level: n === 0 ? 0 : (Math.ceil((LEVELS * n) / max) as 1 | 2 | 3),
      future: day > today,
      approx: each.approx === true,
    };
  });
  const lastApprox = days.findLast((day) => day.approx);
  return {
    weeks: Array.from({ length: ACTIVITY_WEEKS }, (_, i) => days.slice(7 * i, 7 * i + 7)),
    approxBefore: lastApprox === undefined ? null : addDays(lastApprox.day, 1),
  };
};

export const weeklyAccuracyOf = (
  months: Months,
  today: string,
): readonly { week: string; items: number | null; grammar: number | null; itemsN: number; grammarN: number }[] =>
  weeksEndingAt(today, TREND_WEEKS).map((week) => {
    const days = daysFrom(week, 7);
    const items = categoryTotals(months, days, ['vocab', 'corr']);
    const grammar = categoryTotals(months, days, ['gram']);
    return { week, items: percentOf(items), grammar: percentOf(grammar), itemsN: items.n, grammarN: grammar.n };
  });

export const minutesPerWeekOf = (months: Months, today: string): readonly { week: string; minutes: number; partial: boolean }[] =>
  weeksEndingAt(today, TREND_WEEKS).map((week, i) => ({
    week,
    minutes: Math.round(totalOf(months, daysFrom(week, 7), (day) => day.ms) / 60_000),
    partial: i === TREND_WEEKS - 1,
  }));

const groupsOf = (buckets: Buckets): readonly [number, number, number] => [
  buckets[0] + buckets[1] + buckets[2],
  buckets[3] + buckets[4],
  buckets[5] + buckets[6],
];

export const retentionOf = (
  months: Months,
  today: string,
  current: Buckets,
): readonly { day: string; groups: readonly [number, number, number] }[] => {
  const stored = Object.entries(months)
    .flatMap(([month, stats]) =>
      Object.entries(stats.days ?? {}).flatMap(([dayOfMonth, { buckets }]) =>
        buckets === undefined || `${month}-${dayOfMonth}` >= today ? [] : [{ day: `${month}-${dayOfMonth}`, groups: groupsOf(buckets) }],
      ),
    )
    .sort((a, b) => a.day.localeCompare(b.day));
  return [...stored.slice(-RETENTION_DAYS), { day: today, groups: groupsOf(current) }];
};

const weakAreasOf = (totals: ReadonlyMap<string, { n: number; right: number }>): WeakArea[] =>
  [...totals]
    .filter(([, total]) => total.n >= MIN_WEAK_ANSWERS)
    .map(([name, { n, right }]) => ({ name, share: right / n, n }))
    .sort((a, b) => a.share - b.share || a.name.localeCompare(b.name))
    .slice(0, WEAK_AREAS);

export const weakestOf = (input: {
  entries: readonly ProgressEntry[];
  states: States;
}): { lessons: readonly WeakArea[]; tags: readonly WeakArea[] } => {
  const lessons = new Map<string, { n: number; right: number }>();
  const tags = new Map<string, { n: number; right: number }>();
  const add = (totals: Map<string, { n: number; right: number }>, name: string, n: number, right: number) => {
    const total = totals.get(name) ?? { n: 0, right: 0 };
    totals.set(name, { n: total.n + n, right: total.right + right });
  };
  for (const entry of input.entries) {
    const recent = input.states[entry.key]?.recent ?? [];
    const right = recent.filter((answer) => classOf(answer.o) === 'right').length;
    add(lessons, entry.lessonId, recent.length, right);
    for (const tag of entry.tags) add(tags, tag, recent.length, right);
  }
  return { lessons: weakAreasOf(lessons), tags: weakAreasOf(tags) };
};

export const weakSet = (
  input: { entries: readonly ProgressEntry[]; states: States; kind: 'lesson' | 'tag'; name: string; now: number },
  random: () => number,
): string[] =>
  input.entries
    .filter((entry) => (input.kind === 'lesson' ? entry.lessonId === input.name : entry.tags.includes(input.name)))
    .map(({ key }) => {
      const state = input.states[key] ?? null;
      return { key, weight: staleness(state, input.now, random) + (state?.hard?.state === 'hard' ? HARD_BONUS : 0) };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, WEAK_LIMIT)
    .map(({ key }) => key);
