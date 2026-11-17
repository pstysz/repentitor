import { describe, expect, test } from 'vitest';
import type { ReviewLogRecord } from '../../packages/core/src/log/record.ts';
import { mergeProgress } from '../../packages/core/src/progress/merge.ts';
import { ratingOf } from '../../packages/core/src/srs/outcome.ts';
import { review } from '../../packages/core/src/srs/review.ts';
import { type EntryState, newEntry } from '../../packages/core/src/srs/state.ts';
import { DAY } from '../../packages/core/src/srs/time.ts';
import type { StoredDay } from '../../packages/core/src/stats/flush.ts';
import { NOW, OUTCOMES, scheduler } from '../support/core.ts';
import { chance, intIn, pick, type Random, seeded } from '../support/random.ts';

const SEEDS = [1, 2, 3, 78, 20_261_117];
const ROUNDS = 40;
const START = NOW - 60 * DAY;
const SPARSE_FIELDS = ['ok', 'typo', 'wrong', 'hint', 'ms', 'cat'] as const;

type Copy = { entries: Record<string, EntryState>; log: Record<string, ReviewLogRecord>; days: Record<string, StoredDay> };
type Side = 'a' | 'b' | 'both';

const side = (random: Random): Side => pick(random, ['a', 'b', 'both', 'both']);

const place = <T>(a: Record<string, T>, b: Record<string, T>, key: string, where: Side, left: T, right: T = left) => {
  if (where !== 'b') a[key] = left;
  if (where !== 'a') b[key] = right;
};

const reviewed = (random: Random, key: string): EntryState => {
  let state = newEntry(scheduler, key, START);
  let t = START;
  for (let i = intIn(random, 0, 8); i > 0; i--) {
    t += intIn(random, 1, 5 * DAY);
    state = review(scheduler, key, state, pick(random, OUTCOMES), t).state;
  }
  return state;
};

const entryVersions = (random: Random, key: string): [EntryState, EntryState] => {
  const older = reviewed(random, key);
  if (chance(random, 0.3)) return [older, older];
  const newer = review(scheduler, key, older, pick(random, OUTCOMES), (older.lastReviewAt ?? START) + intIn(random, 1, 20 * DAY)).state;
  return chance(random, 0.5) ? [older, newer] : [newer, older];
};

const record = (random: Random, key: string, t: number): ReviewLogRecord => {
  const o = pick(random, OUTCOMES);
  return { k: key, t, g: ratingOf(o), o, ms: chance(random, 0.2) ? null : intIn(random, 500, 60_000), fix: null };
};

const fullDay = (random: Random, n: number): StoredDay => {
  const ok = intIn(random, 0, n);
  const counters = { n, ok, typo: n - ok, wrong: 0, hint: 0, ms: n * 4000, cat: { vocab: { n, ok } } };
  return chance(random, 0.5) ? { ...counters, buckets: [n, ok, 0, 0, 0, 0, 1] } : counters;
};

const day = (random: Random, n: number): StoredDay => {
  const full = fullDay(random, n);
  if (chance(random, 0.5)) return full;
  const sparse: Record<string, unknown> = { ...full };
  for (const field of SPARSE_FIELDS) if (chance(random, 0.5)) delete sparse[field];
  return sparse as StoredDay;
};

const copies = (random: Random): [Copy, Copy] => {
  const a: Copy = { entries: {}, log: {}, days: {} };
  const b: Copy = { entries: {}, log: {}, days: {} };
  for (let i = intIn(random, 0, 12); i > 0; i--) {
    const key = `L0${intIn(random, 1, 3)}:i${i}`;
    place(a.entries, b.entries, key, side(random), ...entryVersions(random, key));
    const t = NOW - intIn(random, 0, 40) * DAY;
    place(a.log, b.log, `${key}@${t}`, side(random), record(random, key, t));
  }
  for (let i = intIn(random, 0, 10); i > 0; i--) {
    const lower = day(random, intIn(random, 1, 50));
    const other = chance(random, 0.4) ? day(random, (lower.n ?? 0) + intIn(random, 1, 10)) : lower;
    const [left, right] = chance(random, 0.5) ? [lower, other] : [other, lower];
    place(a.days, b.days, String(i).padStart(2, '0'), side(random), left, right);
  }
  return [a, b];
};

describe('mergeProgress properties', () => {
  test.each(SEEDS)('seed %i: a self-merge keeps entries and log, and a merged copy merges with itself unchanged', (seed) => {
    const random = seeded(seed);
    for (let round = 0; round < ROUNDS; round++) {
      for (const copy of copies(random)) {
        const merged = mergeProgress(copy, copy);
        expect(merged.entries, `seed ${seed}, round ${round}`).toEqual(copy.entries);
        expect(merged.log, `seed ${seed}, round ${round}`).toEqual(copy.log);
        expect(mergeProgress(merged, merged), `seed ${seed}, round ${round}`).toEqual(merged);
      }
    }
  });

  test.each(SEEDS)('seed %i: outside ties the order of the two copies does not matter', (seed) => {
    const random = seeded(seed);
    for (let round = 0; round < ROUNDS; round++) {
      const [a, b] = copies(random);
      expect(mergeProgress(a, b), `seed ${seed}, round ${round}`).toEqual(mergeProgress(b, a));
    }
  });
});
