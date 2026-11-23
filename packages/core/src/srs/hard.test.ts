import { describe, expect, test } from 'vitest';
import { NOW, reviewState } from '../test-support.ts';
import { AUTO_REMOVE_GAP, autoRemoveHard, suggestHard } from './hard.ts';
import type { RatedOutcome } from './outcome.ts';
import { review } from './review.ts';
import { createScheduler } from './scheduler.ts';
import { DAY } from './time.ts';

const answers = (...entries: [RatedOutcome, number][]) => entries.map(([o, t]) => ({ t, o }));

describe('review with the hard cap', () => {
  test('caps a hard entry at seven days', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i2', reviewState(35, { hard: { state: 'hard', at: NOW - DAY, auto: false } }), 'correct', NOW);
    expect(state.dueAt).toBe(NOW + 7 * DAY);
    expect(state.scheduledDays).toBe(7);
  });

  test('leaves an entry without the flag uncapped', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i2', reviewState(35), 'correct', NOW);
    expect(state.dueAt).toBe(Date.parse('2027-04-20T10:00:00Z'));
    expect(state.scheduledDays).toBe(155);
  });

  test('leaves an off flag uncapped', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i2', reviewState(35, { hard: { state: 'off', at: NOW - DAY, auto: true } }), 'correct', NOW);
    expect(state.dueAt).toBe(Date.parse('2027-04-20T10:00:00Z'));
    expect(state.scheduledDays).toBe(155);
  });

  test('never raises a due date', async () => {
    const scheduler = await createScheduler();
    const plain = review(scheduler, 'L01:i2', reviewState(35), 'wrong', NOW).state;
    const { state } = review(scheduler, 'L01:i2', reviewState(35, { hard: { state: 'hard', at: NOW - DAY, auto: false } }), 'wrong', NOW);
    expect(state.dueAt).toBe(plain.dueAt);
    expect(state.dueAt).toBeLessThan(NOW + 7 * DAY);
    expect(state.scheduledDays).toBe(plain.scheduledDays);
  });
});

describe('suggestHard', () => {
  test('suggests after three wrong answers', () => {
    expect(suggestHard(reviewState(35, { recent: answers(['wrong', 1], ['wrong', 2], ['wrong', 3]) }))).toBe(true);
  });

  test('does not count a hint as wrong', () => {
    expect(suggestHard(reviewState(35, { recent: answers(['wrong', 1], ['hint', 2], ['wrong', 3]) }))).toBe(false);
  });

  test('does not count initials as wrong', () => {
    expect(suggestHard(reviewState(35, { recent: answers(['wrong', 1], ['initials', 2], ['wrong', 3]) }))).toBe(false);
  });

  test('counts only answers after the last flag change', () => {
    const state = reviewState(35, {
      recent: answers(['wrong', 1], ['wrong', 2], ['wrong', 3]),
      hard: { state: 'off', at: 3, auto: true },
    });
    expect(suggestHard(state)).toBe(false);
  });

  test('never suggests a hard entry', () => {
    const state = reviewState(35, {
      recent: answers(['wrong', 1], ['wrong', 2], ['wrong', 3]),
      hard: { state: 'hard', at: 0, auto: false },
    });
    expect(suggestHard(state)).toBe(false);
  });
});

describe('autoRemoveHard', () => {
  const hard = { state: 'hard', at: NOW, auto: false } as const;

  test('removes the flag after three spaced correct answers', () => {
    const state = reviewState(35, {
      hard,
      recent: answers(['correct', NOW], ['alt', NOW + AUTO_REMOVE_GAP], ['correct', NOW + 2 * AUTO_REMOVE_GAP]),
    });
    expect(autoRemoveHard(state, NOW + 3 * DAY).hard).toEqual({ state: 'off', at: NOW + 3 * DAY, auto: true });
  });

  test('keeps the flag when a gap is short', () => {
    const state = reviewState(35, {
      hard,
      recent: answers(['correct', NOW], ['correct', NOW + AUTO_REMOVE_GAP], ['correct', NOW + 2 * AUTO_REMOVE_GAP - 1]),
    });
    expect(autoRemoveHard(state, NOW + 3 * DAY)).toEqual(state);
  });

  test('keeps the flag when an answer is a hint', () => {
    const state = reviewState(35, {
      hard,
      recent: answers(['correct', NOW], ['hint', NOW + AUTO_REMOVE_GAP], ['correct', NOW + 2 * AUTO_REMOVE_GAP]),
    });
    expect(autoRemoveHard(state, NOW + 3 * DAY)).toEqual(state);
  });

  test('keeps the flag when the run starts before the flag', () => {
    const state = reviewState(35, {
      hard,
      recent: answers(['correct', NOW - 1], ['correct', NOW - 1 + AUTO_REMOVE_GAP], ['correct', NOW - 1 + 2 * AUTO_REMOVE_GAP]),
    });
    expect(autoRemoveHard(state, NOW + 3 * DAY)).toEqual(state);
  });

  test('keeps an off flag', () => {
    const state = reviewState(35, {
      hard: { state: 'off', at: NOW, auto: false },
      recent: answers(['correct', NOW], ['correct', NOW + AUTO_REMOVE_GAP], ['correct', NOW + 2 * AUTO_REMOVE_GAP]),
    });
    expect(autoRemoveHard(state, NOW + 3 * DAY)).toEqual(state);
  });

  test('keeps the flag with fewer than three answers', () => {
    const state = reviewState(35, { hard, recent: answers(['correct', NOW], ['correct', NOW + AUTO_REMOVE_GAP]) });
    expect(autoRemoveHard(state, NOW + 3 * DAY)).toEqual(state);
  });
});
