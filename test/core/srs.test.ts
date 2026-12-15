import { describe, expect, test } from 'vitest';
import { importLegacyEntry } from '../../packages/core/src/legacy/map.ts';
import { review } from '../../packages/core/src/srs/review.ts';
import { DAY } from '../../packages/core/src/srs/time.ts';
import { NOW, OUTCOMES, scheduler } from '../support/core.ts';
import { chance, intIn, pick, type Random, seeded } from '../support/random.ts';

const SEEDS = [1, 78, 20_261_117];
const ENTRIES = 150;
const MINUTE = 60_000;
const GAPS = [10 * MINUTE, 3 * 60 * MINUTE, 1440 * MINUTE, 3 * 1440 * MINUTE, 9 * 1440 * MINUTE, 40 * 1440 * MINUTE];
const ANSWERS = ['correct', 'correct', 'typo', 'wrong'] as const;

const gap = (random: Random): number => Math.round(pick(random, GAPS) * (0.5 + random()));

const legacyRecord = (random: Random, end: number) => {
  const gaps = Array.from({ length: intIn(random, 1, 20) }, () => gap(random));
  let t = end - gaps.reduce((sum, each) => sum + each, 0);
  const history = gaps.map((each) => {
    t += each;
    return { t, o: pick(random, ANSWERS) };
  });
  const box = intIn(random, 0, 6);
  const seen = intIn(random, box > 0 ? 1 : 0, 40);
  const updatedAt = history.length > 0 ? (history[history.length - 1] as { t: number }).t : end;
  return { box, due: updatedAt + gap(random), seen, right: intIn(random, 0, seen), history, updatedAt };
};

const importedEntry = (random: Random, key: string) => {
  const srs = chance(random, 0.1) ? { box: 0, due: NOW - intIn(random, 0, 30) * DAY } : legacyRecord(random, NOW);
  const hard = chance(random, 0.4) ? { state: pick(random, ['hard', 'off']), at: NOW - 40 * DAY, auto: false } : null;
  return importLegacyEntry(scheduler, key, srs, hard).state;
};

describe('review of imported entries', () => {
  test.each(SEEDS)('seed %i gives a due date not before the review and caps a hard entry at 7 days', (seed) => {
    const random = seeded(seed);
    let capped = 0;
    for (let i = 0; i < ENTRIES; i++) {
      const key = `L01:i${i}`;
      const state = importedEntry(random, key);
      const now = (state.lastReviewAt ?? NOW) + intIn(random, 0, 60) * DAY + intIn(random, 0, DAY);
      for (const outcome of OUTCOMES) {
        const next = review(scheduler, key, state, outcome, now).state;
        const context = `seed ${seed}, entry ${i}, ${outcome} at ${now}: ${JSON.stringify(state)}`;
        expect(next.dueAt, context).toBeGreaterThanOrEqual(now);
        if (state.hard?.state === 'hard') expect(next.dueAt, context).toBeLessThanOrEqual(now + 7 * DAY);
        if (state.hard?.state === 'hard' && next.dueAt === now + 7 * DAY) capped++;
      }
    }
    expect(capped, `seed ${seed}`).toBeGreaterThan(0);
  });
});
