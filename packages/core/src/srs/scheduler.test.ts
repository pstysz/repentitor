import { expect, test } from 'vitest';
import { createScheduler, firstRatings } from './scheduler.ts';

test('first ratings come from the library', async () => {
  expect(firstRatings(await createScheduler())).toEqual({
    againStability: 0.1104,
    againStabilityFast: 0.08832,
    goodDifficulty: 3.53072398,
    goodFastRatio: 0.8,
  });
});
