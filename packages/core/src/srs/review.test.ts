import { describe, expect, test } from 'vitest';
import { createScheduler, type EntryState, newEntry } from '../index.ts';
import { type Outcome, ratingOf } from './outcome.ts';
import { review } from './review.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const DAY = 86_400_000;

const reviewState = (stability: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability,
  stabilityFast: stability,
  difficulty: 5,
  scheduledDays: stability,
  learningStep: 0,
  reps: 4,
  lapses: 1,
  lastReviewAt: NOW - stability * DAY,
  dueAt: NOW,
  v: 1,
  recent: [],
  hard: null,
});

describe('ratingOf', () => {
  test.each([
    ['correct', 3],
    ['alt', 3],
    ['typo', 2],
    ['hint', 1],
    ['wrong', 1],
    ['skip', 1],
  ] as const)('maps %s to rating %i', (outcome, rating) => {
    expect(ratingOf(outcome)).toBe(rating);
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
    const outcomes: Outcome[] = ['correct', 'typo', 'wrong', 'alt', 'hint', 'skip', 'correct', 'wrong', 'typo'];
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
  ])('does not throw when now is %s before the last review', async (_name, skew) => {
    const scheduler = await createScheduler();
    const first = review(scheduler, 'L01:i1', newEntry(scheduler, 'L01:i1', NOW), 'correct', NOW).state;
    for (const outcome of ['correct', 'wrong'] as const) {
      const { state, record } = review(scheduler, 'L01:i1', first, outcome, NOW - skew);
      expect(record.t).toBe(NOW - skew);
      expect(state.recent.at(-1)).toEqual({ t: NOW - skew, o: outcome });
    }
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
