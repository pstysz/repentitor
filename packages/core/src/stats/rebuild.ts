import { parseKey } from '../entry/key.ts';
import type { EntryState } from '../srs/state.ts';
import { addCounters, answerCounters, categoryOf, type DayCounters, emptyCounters, type ItemKind } from './day.ts';
import { dayKey, type StoredDay } from './flush.ts';

type RebuiltDay = DayCounters & { readonly approx: true };

const second = (t: number): number => Math.round(t / 1000);

export const rebuildDays = (input: {
  readonly entries: Readonly<Record<string, EntryState>>;
  readonly stored: Readonly<Record<string, StoredDay>>;
  readonly timeZone: string;
  readonly kinds: Readonly<Record<string, ItemKind>>;
}): Record<string, RebuiltDay | StoredDay> => {
  const { entries, stored, timeZone, kinds } = input;
  const exerciseSeconds = new Set(
    Object.entries(entries).flatMap(([key, { recent }]) => (parseKey(key).kind === 'exercise' ? recent.map(({ t }) => second(t)) : [])),
  );
  const days: Record<string, DayCounters> = {};
  for (const [key, { recent }] of Object.entries(entries)) {
    const isExercise = parseKey(key).kind === 'exercise';
    const category = categoryOf(key, kinds[key]);
    for (const { t, o } of recent) {
      const s = second(t);
      if (!isExercise && (exerciseSeconds.has(s) || exerciseSeconds.has(s + 1))) continue;
      const day = dayKey(t, timeZone);
      days[day] = addCounters(days[day] ?? emptyCounters(), answerCounters({ outcome: o, hinted: false, ms: 0, category }));
    }
  }
  const rebuilt = Object.fromEntries(Object.entries(days).map(([day, counters]): [string, RebuiltDay] => [day, { ...counters, approx: true }]));
  return { ...rebuilt, ...stored };
};
