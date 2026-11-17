import { describe, expect, test } from 'vitest';
import { importLegacyEntry } from '../../packages/core/src/legacy/map.ts';
import { review } from '../../packages/core/src/srs/review.ts';
import { DAY } from '../../packages/core/src/srs/time.ts';
import { intervalBucket } from '../../packages/core/src/stats/interval.ts';
import { NOW, OUTCOMES, scheduler } from '../support/core.ts';
import { chance, intIn, pick, type Random, seeded } from '../support/random.ts';
import { legacyHistory } from './history.ts';
import { loadLegacy } from './source.ts';

const SEEDS = [1, 78, 20_261_117];
const ENTRIES = 150;

const legacy = loadLegacy();

describe('legacy nextSrs states through importLegacyEntry', () => {
  test.each(SEEDS)('seed %i keeps recent, last review, due date and box bucket', (seed) => {
    const random = seeded(seed);
    const boxes = new Set<number>();
    for (let i = 0; i < ENTRIES; i++) {
      const srs = legacyHistory(legacy, random, NOW);
      const { state } = importLegacyEntry(scheduler, `L01:i${i}`, srs, null);
      const context = `seed ${seed}, entry ${i}: ${JSON.stringify(srs)}`;
      expect(state.recent, context).toEqual(srs.history.slice(-8));
      expect(state.lastReviewAt, context).toBe(srs.updatedAt);
      expect(state.dueAt, context).toBe(srs.due);
      expect(intervalBucket(state), context).toBe(srs.box);
      boxes.add(srs.box);
    }
    expect([...boxes].sort(), `seed ${seed}`).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

const importedEntry = (random: Random, key: string) => {
  const srs = chance(random, 0.1) ? { box: 0, due: NOW - intIn(random, 0, 30) * DAY } : legacyHistory(legacy, random, NOW);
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
