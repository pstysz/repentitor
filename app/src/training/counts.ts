import { parseKey } from '@repentitor/core/entry/key';
import { isNew } from '@repentitor/core/session/sets';
import { dayKey } from '@repentitor/core/stats/flush';
import { type Buckets, intervalHistogram, masteredCount } from '@repentitor/core/stats/interval';
import { entryCounts } from '@repentitor/core/stats/summary';
import { entryKeysOf, itemKeysOf, statesOf } from '../learner/apply.ts';
import type { LearnerData } from '../learner/port.ts';

export type Counts = {
  due: number;
  new: number;
  tricky: number;
  mastered: number;
  total: number;
  exercises: number;
  ownWords: number;
  buckets: Buckets;
  next: { day: string; count: number } | null;
};

export const countsOf = (data: LearnerData, now: number, timeZone: string): Counts => {
  const states = statesOf(data);
  const { due, new: fresh, hard } = entryCounts({ states, keys: entryKeysOf(data), now });
  const itemStates = itemKeysOf(data).map((key) => states[key] ?? null);
  const days = itemStates.flatMap((state) => (state !== null && !isNew(state) && state.dueAt > now ? [dayKey(state.dueAt, timeZone)] : []));
  const day = days.sort()[0];
  return {
    due,
    new: fresh,
    tricky: hard,
    mastered: masteredCount(itemStates),
    total: itemStates.length,
    exercises: entryKeysOf(data).filter((key) => parseKey(key).kind === 'exercise').length,
    ownWords: Object.values(data.words).reduce((sum, page) => sum + Object.keys(page.words ?? {}).length, 0),
    buckets: intervalHistogram(itemStates),
    next: day === undefined ? null : { day, count: days.filter((each) => each === day).length },
  };
};
