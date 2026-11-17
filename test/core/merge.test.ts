import { beforeAll, describe, expect, test } from 'vitest';
import { importLegacyEntry } from '../../packages/core/src/legacy/map.ts';
import type { ReviewLogRecord } from '../../packages/core/src/log/record.ts';
import { mergeProgress } from '../../packages/core/src/progress/merge.ts';
import { type Outcome, ratingOf } from '../../packages/core/src/srs/outcome.ts';
import { review } from '../../packages/core/src/srs/review.ts';
import { createScheduler, type Scheduler } from '../../packages/core/src/srs/scheduler.ts';
import type { EntryState } from '../../packages/core/src/srs/state.ts';
import { DAY } from '../../packages/core/src/srs/time.ts';
import type { StoredDay } from '../../packages/core/src/stats/flush.ts';
import { legacyHistory } from '../legacy/history.ts';
import { chance, intIn, pick, type Random, seeded } from '../legacy/random.ts';
import { loadLegacy } from '../legacy/source.ts';

const SEEDS = [1, 2, 3, 78, 20_261_117];
const ROUNDS = 40;
const END = Date.parse('2026-11-17T09:00:00Z');
const OUTCOMES: readonly Outcome[] = ['correct', 'alt', 'typo', 'hint', 'wrong', 'skip'];

type Copy = { entries: Record<string, EntryState>; log: Record<string, ReviewLogRecord>; days: Record<string, StoredDay> };
type Side = 'a' | 'b' | 'both';

const legacy = loadLegacy();
let scheduler: Scheduler;

beforeAll(async () => {
  scheduler = await createScheduler();
});

const side = (random: Random): Side => pick(random, ['a', 'b', 'both', 'both']);

const place = <T>(a: Record<string, T>, b: Record<string, T>, key: string, where: Side, left: T, right: T = left) => {
  if (where !== 'b') a[key] = left;
  if (where !== 'a') b[key] = right;
};

const entryVersions = (random: Random, key: string): [EntryState, EntryState] => {
  if (chance(random, 0.15)) {
    const state = importLegacyEntry(scheduler, key, { box: 0, due: END }, null).state;
    return [state, state];
  }
  const older = importLegacyEntry(scheduler, key, legacyHistory(legacy, random, END - 30 * DAY, 8), null).state;
  if (chance(random, 0.3)) return [older, older];
  const newer = review(scheduler, older, pick(random, OUTCOMES), (older.lastReviewAt as number) + intIn(random, 1, 20 * DAY)).state;
  return chance(random, 0.5) ? [older, newer] : [newer, older];
};

const record = (random: Random, key: string, t: number): ReviewLogRecord => {
  const o = pick(random, OUTCOMES);
  return {
    k: key,
    t,
    g: ratingOf(o),
    o,
    ms: chance(random, 0.2) ? null : intIn(random, 500, 60_000),
    fix: null,
  };
};

const day = (random: Random, n: number): StoredDay => {
  const ok = intIn(random, 0, n);
  const counters = { n, ok, typo: n - ok, wrong: 0, hint: 0, ms: n * 4000, cat: { vocab: { n, ok } } };
  return chance(random, 0.5) ? { ...counters, buckets: [n, ok, 0, 0, 0, 0, 1] } : counters;
};

const copies = (random: Random): [Copy, Copy] => {
  const a: Copy = { entries: {}, log: {}, days: {} };
  const b: Copy = { entries: {}, log: {}, days: {} };
  for (let i = intIn(random, 0, 12); i > 0; i--) {
    const key = `L0${intIn(random, 1, 3)}:i${i}`;
    place(a.entries, b.entries, key, side(random), ...entryVersions(random, key));
    const t = END - intIn(random, 0, 40) * DAY;
    place(a.log, b.log, `${key}@${t}`, side(random), record(random, key, t));
  }
  for (let i = intIn(random, 0, 10); i > 0; i--) {
    const lower = day(random, intIn(random, 1, 50));
    const other = chance(random, 0.4) ? day(random, lower.n + intIn(random, 1, 10)) : lower;
    const [left, right] = chance(random, 0.5) ? [lower, other] : [other, lower];
    place(a.days, b.days, String(i).padStart(2, '0'), side(random), left, right);
  }
  return [a, b];
};

describe('mergeProgress properties', () => {
  test.each(SEEDS)('seed %i: merging a copy with itself returns the copy', (seed) => {
    const random = seeded(seed);
    for (let round = 0; round < ROUNDS; round++) {
      const [a, b] = copies(random);
      expect(mergeProgress(a, a), `seed ${seed}, round ${round}`).toEqual(a);
      expect(mergeProgress(b, b), `seed ${seed}, round ${round}`).toEqual(b);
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
