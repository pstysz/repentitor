import { describe, expect, test } from 'vitest';
import { NOW, reviewState } from '../test-support.ts';
import { classOf, type RatedOutcome, ratingOf } from './outcome.ts';
import { review } from './review.ts';
import { createScheduler } from './scheduler.ts';
import { type EntryState, newEntry } from './state.ts';
import { DAY } from './time.ts';

describe('ratingOf', () => {
  test.each([
    ['correct', 3],
    ['alt', 3],
    ['typo', 2],
    ['initials', 2],
    ['hint', 1],
    ['wrong', 1],
  ] as const)('maps %s to rating %i', (outcome, rating) => {
    expect(ratingOf(outcome)).toBe(rating);
  });
});

describe('classOf', () => {
  const RATED_CLASSES = { 3: 'right', 2: 'typo', 1: 'wrong' } as const;

  test.each(['correct', 'alt', 'typo', 'wrong'] as const)('matches the rating of %s', (outcome) => {
    expect(classOf(outcome)).toBe(RATED_CLASSES[ratingOf(outcome)]);
  });

  test('puts hint in the typo class', () => {
    expect(classOf('hint')).toBe('typo');
  });

  test('puts initials in the typo class', () => {
    expect(classOf('initials')).toBe('typo');
  });
});

describe('review', () => {
  test('first correct answer schedules six days', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW);
    expect(state).toMatchObject({
      state: 2,
      scheduleStatus: 'review',
      scheduledDays: 6,
      reps: 1,
      lastReviewAt: NOW,
      dueAt: Date.parse('2026-11-22T10:00:00Z'),
    });
    expect(state.stability).toBeCloseTo(3.9221, 4);
    expect(state.stabilityFast).toBeCloseTo(3.13768, 5);
    expect(state.difficulty).toBeCloseTo(3.53072398, 8);
  });

  test('a wrong answer four days later relearns', async () => {
    const scheduler = await createScheduler();
    const first = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW).state;
    const { state } = review(scheduler, 'L01:i1', first, 'wrong', NOW + 4 * DAY);
    expect(state).toMatchObject({
      state: 3,
      scheduleStatus: 'learning',
      lapses: 1,
      dueAt: NOW + 4 * DAY + 10 * 60_000,
    });
    expect(state.difficulty).toBeCloseTo(8.76766248, 8);
  });

  test('typo rates Hard', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'typo', NOW);
    expect(state.stability).toBeCloseTo(2.2395, 4);
    expect(state.difficulty).toBeCloseTo(5.26127831, 8);
  });

  test('initials rates Hard', async () => {
    const scheduler = await createScheduler();
    const fresh = newEntry(scheduler, 'L01:i1', NOW);
    const initials = review(scheduler, 'L01:i1', fresh, 'initials', NOW);
    const typo = review(scheduler, 'L01:i1', fresh, 'typo', NOW);
    expect({ ...initials.state, recent: [] }).toEqual({ ...typo.state, recent: [] });
    expect(initials.record.g).toBe(typo.record.g);
  });

  test('hint rates Again', async () => {
    const scheduler = await createScheduler();
    const { state } = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'hint', NOW);
    expect(state.stability).toBeCloseTo(0.1104, 4);
    expect(state.difficulty).toBeCloseTo(6.1686, 4);
  });

  test('returns the record core', async () => {
    const scheduler = await createScheduler();
    const { record } = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW);
    expect(record).toEqual({ k: 'L01:i1', t: NOW, g: 3, o: 'correct' });
  });

  test('keeps the last 8 answers', async () => {
    const scheduler = await createScheduler();
    const outcomes: RatedOutcome[] = ['correct', 'typo', 'wrong', 'alt', 'hint', 'wrong', 'correct', 'wrong', 'typo'];
    let state = newEntry(scheduler, 'L01:i1', NOW);
    outcomes.forEach((outcome, index) => {
      state = review(scheduler, 'L01:i1', state, outcome, NOW + index * DAY).state;
    });
    expect(state.recent).toHaveLength(8);
    expect(state.recent[0]).toEqual({ t: NOW + DAY, o: 'typo' });
    expect(state.recent[7]).toEqual({ t: NOW + 8 * DAY, o: 'typo' });
  });

  test('passes v and hard through', async () => {
    const scheduler = await createScheduler();
    const hard = { state: 'hard', at: NOW - DAY, auto: false } as const;
    const start = { ...newEntry(scheduler, 'L01:i1', NOW), hard };
    const { state } = review(scheduler, 'L01:i1', start, 'correct', NOW);
    expect(state.v).toBe(1);
    expect(state.hard).toEqual(hard);
  });

  test('accepts a state read back as JSON', async () => {
    const scheduler = await createScheduler();
    const first = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW).state;
    const fromJson: EntryState = JSON.parse(JSON.stringify(first));
    expect(review(scheduler, 'L01:i1', fromJson, 'correct', NOW + 6 * DAY)).toEqual(review(scheduler, 'L01:i1', first, 'correct', NOW + 6 * DAY));
  });

  test.each([
    ['one minute', 60_000],
    ['one day', DAY],
  ])('reviews at the last review time when now is %s before it', async (_name, skew) => {
    const scheduler = await createScheduler();
    const first = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW).state;
    for (const outcome of ['correct', 'wrong'] as const) {
      const { state, record } = review(scheduler, 'L01:i1', first, outcome, NOW - skew);
      expect(record.t).toBe(NOW);
      expect(state.recent.at(-1)).toEqual({ t: NOW, o: outcome });
      expect(state.lastReviewAt).toBe(NOW);
      expect(state.dueAt).toBeGreaterThan(NOW);
    }
  });

  test('caps a hard entry from the last review time when now is before it', async () => {
    const scheduler = await createScheduler();
    const hard = { state: 'hard', at: NOW - DAY, auto: false } as const;
    const start = reviewState(30, { lastReviewAt: NOW, dueAt: NOW + 30 * DAY, hard });
    const { state } = review(scheduler, 'L01:i1', start, 'correct', NOW - DAY);
    expect(state.dueAt).toBe(NOW + 7 * DAY);
  });

  test('fuzz is fixed per key', async () => {
    const scheduler = await createScheduler();
    const due = (key: string) => review(scheduler, key, reviewState(7), 'correct', NOW).state.dueAt;
    expect(due('L01:i3')).toBe(Date.parse('2026-12-15T10:00:00Z'));
    expect(due('L01:i4')).toBe(Date.parse('2026-12-18T10:00:00Z'));
    expect(due('L01:i3')).toBe(Date.parse('2026-12-15T10:00:00Z'));
    expect(due('L01:i4')).toBe(Date.parse('2026-12-18T10:00:00Z'));
  });
});
