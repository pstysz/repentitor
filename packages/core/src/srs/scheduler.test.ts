import { expect, test } from 'vitest';
import { NOW, reviewState } from '../test-support.ts';
import { review } from './review.ts';
import { createScheduler, firstRatings } from './scheduler.ts';

test('first ratings come from the library', async () => {
  expect(firstRatings(await createScheduler())).toEqual({
    againStability: 0.1104,
    againStabilityFast: 0.08832,
    goodDifficulty: 3.53072398,
    goodFastRatio: 0.8,
  });
});

test('fuzz off gives every key the unfuzzed interval', async () => {
  const scheduler = await createScheduler({ fuzz: false });
  const due = (key: string) => review(scheduler, key, reviewState(7), 'correct', NOW).state.dueAt;
  expect(due('L01:i3')).toBe(due('L01:i4'));
  expect(due('L01:i3')).toBe(Date.parse('2026-12-15T18:21:43.077Z'));
});
