import { describe, expect, test } from 'vitest';
import { createScheduler, type EntryState } from '../index.ts';
import { reviewAnswer } from './answer.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const DAY = 86_400_000;

const reviewState = (key: string, patch: Partial<EntryState> = {}): EntryState => ({
  cardId: key,
  state: 2,
  scheduleStatus: 'review',
  stability: 7,
  stabilityFast: 7,
  difficulty: 5,
  scheduledDays: 7,
  learningStep: 0,
  reps: 4,
  lapses: 1,
  lastReviewAt: NOW - 7 * DAY,
  dueAt: NOW,
  v: 1,
  recent: [],
  hard: null,
  ...patch,
});

const removable = (key: string): EntryState =>
  reviewState(key, {
    recent: [
      { t: NOW - 6 * DAY, o: 'correct' },
      { t: NOW - 3 * DAY, o: 'correct' },
    ],
    hard: { state: 'hard', at: NOW - 7 * DAY, auto: false },
  });

describe('reviewAnswer', () => {
  test('reviews the exercise entry and its linked item', async () => {
    const scheduler = await createScheduler();
    const { states, records } = reviewAnswer(scheduler, {
      targets: [
        { key: 'L01:ex:L01-e01', state: null, reviewId: 'r1' },
        { key: 'L01:L01-c01', state: null, reviewId: 'r2' },
      ],
      outcome: 'correct',
      now: NOW,
      ms: 4200,
    });
    expect(Object.keys(states)).toEqual(['L01:ex:L01-e01', 'L01:L01-c01']);
    expect(records).toEqual({
      r1: { k: 'L01:ex:L01-e01', t: NOW, g: 3, o: 'correct', ms: 4200, fix: null },
      r2: { k: 'L01:L01-c01', t: NOW, g: 3, o: 'correct', ms: 4200, fix: null },
    });
  });

  test('a generated card reviews only its origin entry', async () => {
    const scheduler = await createScheduler();
    const { states, records } = reviewAnswer(scheduler, {
      targets: [{ key: 'L01:ex:L01-e03', state: null, reviewId: 'r1' }],
      outcome: 'wrong',
      now: NOW,
      ms: 1500,
    });
    expect(Object.keys(states)).toEqual(['L01:ex:L01-e03']);
    expect(Object.keys(records)).toEqual(['r1']);
  });

  test('creates the state of a first answer', async () => {
    const scheduler = await createScheduler();
    const { states } = reviewAnswer(scheduler, {
      targets: [{ key: 'L01:i1', state: null, reviewId: 'r1' }],
      outcome: 'correct',
      now: NOW,
      ms: 2000,
    });
    expect(states['L01:i1']).toMatchObject({ cardId: 'L01:i1', reps: 1, recent: [{ t: NOW, o: 'correct' }] });
  });

  test('runs auto-removal on the card own entry only', async () => {
    const scheduler = await createScheduler();
    const { states } = reviewAnswer(scheduler, {
      targets: [
        { key: 'L01:ex:L01-e01', state: removable('L01:ex:L01-e01'), reviewId: 'r1' },
        { key: 'L01:L01-c01', state: removable('L01:L01-c01'), reviewId: 'r2' },
      ],
      outcome: 'correct',
      now: NOW,
      ms: 4200,
    });
    expect(states['L01:ex:L01-e01']?.hard).toEqual({ state: 'off', at: NOW, auto: true });
    expect(states['L01:L01-c01']?.hard?.state).toBe('hard');
  });
});
