import { describe, expect, test } from 'vitest';
import { liveRecords } from '../log/record.ts';
import { NOW, reviewState } from '../test-support.ts';
import { overrideAnswer, reviewAnswer, skipAnswer } from './answer.ts';
import { createScheduler } from './scheduler.ts';
import type { EntryState } from './state.ts';
import { DAY } from './time.ts';

const removable = (): EntryState =>
  reviewState(7, {
    recent: [
      { t: NOW - 6 * DAY, o: 'correct' },
      { t: NOW - 3 * DAY, o: 'correct' },
    ],
    hard: { state: 'hard', at: NOW - 7 * DAY, auto: false },
  });

describe('skipAnswer', () => {
  test('logs a skip for each target and returns no state', () => {
    const result = skipAnswer({
      targets: [
        { key: 'L01:ex:L01-e01', state: reviewState(7), reviewId: 'r1' },
        { key: 'L01:L01-c01', state: null, reviewId: 'r2' },
      ],
      now: NOW,
      ms: 2100,
    });
    expect(result).not.toHaveProperty('states');
    expect(result.records).toEqual({
      r1: { k: 'L01:ex:L01-e01', t: NOW, g: null, o: 'skip', ms: 2100, fix: null },
      r2: { k: 'L01:L01-c01', t: NOW, g: null, o: 'skip', ms: 2100, fix: null },
    });
  });

  test('uses the latest review time when now is earlier', () => {
    const { records } = skipAnswer({
      targets: [{ key: 'L01:ex:L01-e01', state: reviewState(7, { lastReviewAt: NOW + 5000 }), reviewId: 'r1' }],
      now: NOW,
      ms: 2100,
    });
    expect(records.r1?.t).toBe(NOW + 5000);
  });

  test('rejects two targets with one key', () => {
    expect(() =>
      skipAnswer({
        targets: [
          { key: 'L01:L01-c01', state: null, reviewId: 'r1' },
          { key: 'L01:L01-c01', state: null, reviewId: 'r2' },
        ],
        now: NOW,
        ms: 2100,
      }),
    ).toThrow('two targets share this key');
  });

  test('leaves the entry state untouched', () => {
    const state = reviewState(7);
    const before = structuredClone(state);
    skipAnswer({ targets: [{ key: 'L01:ex:L01-e01', state, reviewId: 'r1' }], now: NOW, ms: 2100 });
    expect(state).toEqual(before);
  });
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
    expect(states['L01:i1']).toMatchObject({ reps: 1, recent: [{ t: NOW, o: 'correct' }] });
  });

  test('runs auto-removal on the card own entry only', async () => {
    const scheduler = await createScheduler();
    const { states } = reviewAnswer(scheduler, {
      targets: [
        { key: 'L01:ex:L01-e01', state: removable(), reviewId: 'r1' },
        { key: 'L01:L01-c01', state: removable(), reviewId: 'r2' },
      ],
      outcome: 'correct',
      now: NOW,
      ms: 4200,
    });
    expect(states['L01:ex:L01-e01']?.hard).toEqual({ state: 'off', at: NOW, auto: true });
    expect(states['L01:L01-c01']?.hard?.state).toBe('hard');
  });

  test('auto-removal stamps the effective time when now is before the last review', async () => {
    const scheduler = await createScheduler();
    const { states, records } = reviewAnswer(scheduler, {
      targets: [{ key: 'L01:i1', state: { ...removable(), lastReviewAt: NOW + DAY }, reviewId: 'r1' }],
      outcome: 'correct',
      now: NOW,
      ms: 4200,
    });
    expect(records.r1?.t).toBe(NOW + DAY);
    expect(states['L01:i1']?.hard).toEqual({ state: 'off', at: NOW + DAY, auto: true });
  });

  test('gives every entry of one answer the same time when now is before a last review', async () => {
    const scheduler = await createScheduler();
    const { states, records } = reviewAnswer(scheduler, {
      targets: [
        { key: 'L01:ex:L01-e01', state: reviewState(7, { lastReviewAt: NOW - DAY }), reviewId: 'r1' },
        { key: 'L01:L01-c01', state: reviewState(7, { lastReviewAt: NOW + DAY }), reviewId: 'r2' },
      ],
      outcome: 'correct',
      now: NOW,
      ms: 4200,
    });
    expect([records.r1?.t, records.r2?.t]).toEqual([NOW + DAY, NOW + DAY]);
    expect([states['L01:ex:L01-e01']?.lastReviewAt, states['L01:L01-c01']?.lastReviewAt]).toEqual([NOW + DAY, NOW + DAY]);
  });
});

describe('duplicate keys', () => {
  test('reviewAnswer throws with the key', async () => {
    const scheduler = await createScheduler();
    expect(() =>
      reviewAnswer(scheduler, {
        targets: [
          { key: 'L01:i1', state: null, reviewId: 'r1' },
          { key: 'L01:i1', state: null, reviewId: 'r2' },
        ],
        outcome: 'correct',
        now: NOW,
        ms: 1,
      }),
    ).toThrow('L01:i1');
  });

  test('overrideAnswer throws with the key', async () => {
    const scheduler = await createScheduler();
    expect(() =>
      overrideAnswer(scheduler, {
        targets: [
          { key: 'L01:i1', before: null, hard: null, corrects: 'r1', reviewId: 'r3' },
          { key: 'L01:i1', before: null, hard: null, corrects: 'r2', reviewId: 'r4' },
        ],
        answeredAt: NOW,
        ms: 1,
      }),
    ).toThrow('L01:i1');
  });
});

describe('overrideAnswer', () => {
  const keys = ['L01:ex:L01-e01', 'L01:L01-c01'] as const;
  const before = keys.map(() => reviewState(7));
  const wrong = (scheduler: Awaited<ReturnType<typeof createScheduler>>) =>
    reviewAnswer(scheduler, {
      targets: [
        { key: keys[0], state: before[0] ?? null, reviewId: 'r1' },
        { key: keys[1], state: before[1] ?? null, reviewId: 'r2' },
      ],
      outcome: 'wrong',
      now: NOW,
      ms: 3000,
    });
  const override = (scheduler: Awaited<ReturnType<typeof createScheduler>>) =>
    overrideAnswer(scheduler, {
      targets: [
        { key: keys[0], before: before[0] ?? null, hard: null, corrects: 'r1', reviewId: 'r3' },
        { key: keys[1], before: before[1] ?? null, hard: null, corrects: 'r2', reviewId: 'r4' },
      ],
      answeredAt: NOW,
      ms: 5000,
    });

  test('recomputes every touched entry from its state before the answer', async () => {
    const scheduler = await createScheduler();
    const expected = reviewAnswer(scheduler, {
      targets: [
        { key: keys[0], state: before[0] ?? null, reviewId: 'r3' },
        { key: keys[1], state: before[1] ?? null, reviewId: 'r4' },
      ],
      outcome: 'alt',
      now: NOW,
      ms: 5000,
    });
    expect(override(scheduler).states).toEqual(expected.states);
  });

  test('appends records that name the corrected ones', async () => {
    const scheduler = await createScheduler();
    const { records } = override(scheduler);
    expect(records.r3).toMatchObject({ k: keys[0], t: NOW, g: 3, o: 'alt', ms: 5000, fix: 'r1' });
    expect(records.r4).toMatchObject({ k: keys[1], t: NOW, g: 3, o: 'alt', ms: 5000, fix: 'r2' });
  });

  test('the log reader keeps only the corrections', async () => {
    const scheduler = await createScheduler();
    const log = { ...wrong(scheduler).records, ...override(scheduler).records };
    expect(Object.keys(liveRecords(log))).toEqual(['r3', 'r4']);
  });

  test('recomputes the exercise entry too', async () => {
    const scheduler = await createScheduler();
    const { states } = override(scheduler);
    expect(states[keys[0]]?.recent.at(-1)).toEqual({ t: NOW, o: 'alt' });
  });

  test('runs auto-removal on the first target', async () => {
    const scheduler = await createScheduler();
    const { states } = overrideAnswer(scheduler, {
      targets: [{ key: keys[0], before: removable(), hard: removable().hard, corrects: 'r1', reviewId: 'r3' }],
      answeredAt: NOW,
      ms: 5000,
    });
    expect(states[keys[0]]?.hard).toEqual({ state: 'off', at: NOW, auto: true });
  });

  test('keeps the hard flag set after the answer', async () => {
    const scheduler = await createScheduler();
    const hard = { state: 'hard', at: NOW + 1000, auto: false } as const;
    const { states } = overrideAnswer(scheduler, {
      targets: [
        { key: keys[0], before: before[0] ?? null, hard, corrects: 'r1', reviewId: 'r3' },
        { key: keys[1], before: null, hard, corrects: 'r2', reviewId: 'r4' },
      ],
      answeredAt: NOW,
      ms: 5000,
    });
    expect(states[keys[0]]?.hard).toEqual(hard);
    expect(states[keys[1]]?.hard).toEqual(hard);
  });
});
