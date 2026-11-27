import { describe, expect, test } from 'vitest';
import { BERLIN, NOW } from '../test-support.ts';
import { addCounters, answerCounters, type Category, emptyCounters, overrideCounters } from './day.ts';
import { dayKey, dayWrites, type FieldWrite, overrideWrites, type StoredDay } from './flush.ts';
import type { Buckets } from './interval.ts';

const BUCKETS: Buckets = [2, 0, 0, 0, 0, 1, 1];

const answer = (category: Category, outcome: 'correct' | 'alt' | 'hint' | 'wrong' | 'skip', hinted: boolean, ms: number) =>
  answerCounters({ outcome, hinted, ms, category });

const applyIncrements = (target: Record<string, unknown>, writes: readonly FieldWrite<number>[]) => {
  for (const { path, value } of writes) {
    let node = target;
    for (const segment of path.slice(0, -1)) {
      node[segment] ??= {};
      node = node[segment] as Record<string, unknown>;
    }
    const last = path[path.length - 1] as string;
    node[last] = ((node[last] as number | undefined) ?? 0) + value;
  }
};

describe('dayKey', () => {
  test.each([
    ['2026-11-15T23:30:00Z', BERLIN, '2026-11-16'],
    ['2026-11-15T23:30:00Z', 'UTC', '2026-11-15'],
    ['2026-03-28T23:30:00Z', BERLIN, '2026-03-29'],
    ['2026-11-16T07:00:00Z', 'America/Los_Angeles', '2026-11-15'],
  ])('%s in %s is %s', (time, timeZone, expected) => {
    expect(dayKey(Date.parse(time), timeZone)).toBe(expected);
  });

  test('an unknown timezone throws', () => {
    expect(() => dayKey(NOW, 'Mars/Base')).toThrow(RangeError);
  });
});

describe('dayWrites', () => {
  test('a flush writes every counter and every touched category, zeros included', () => {
    const counters = [
      answer('gram', 'correct', false, 5000),
      answer('corr', 'alt', false, 130000),
      answer('vocab', 'hint', true, 4000),
      answer('vocab', 'wrong', true, 3000),
      answer('gram', 'skip', false, -5),
    ].reduce(addCounters, emptyCounters());
    const writes = dayWrites('2026-11-16', counters, BUCKETS);
    expect(writes.month).toBe('2026-11');
    expect(writes.increments).toHaveLength(13);
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'n'], value: 4 });
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'ms'], value: 132000 });
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'cat', 'gram', 'ok'], value: 1 });
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'cat', 'vocab', 'ok'], value: 0 });
    expect(writes.buckets).toEqual({ path: ['days', '16', 'buckets'], value: BUCKETS });
  });

  test('a day with one skip writes the skip counter', () => {
    const writes = dayWrites('2026-11-16', answer('vocab', 'skip', false, 1000), BUCKETS);
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'skip'], value: 1 });
  });

  test('an override flush decrements wrong', () => {
    const writes = dayWrites('2026-11-16', overrideCounters('gram'), BUCKETS);
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'wrong'], value: -1 });
  });

  test('a day of only correct answers is stored with every counter', () => {
    const counters = [answer('vocab', 'correct', false, 1000), answer('vocab', 'correct', false, 2000)].reduce(addCounters, emptyCounters());
    const stored: Record<string, unknown> = {};
    applyIncrements(stored, dayWrites('2026-11-16', counters, BUCKETS).increments);
    expect((stored.days as Record<string, unknown>)['16']).toEqual({
      n: 2,
      ok: 2,
      typo: 0,
      wrong: 0,
      hint: 0,
      ms: 3000,
      skip: 0,
      cat: { vocab: { n: 2, ok: 2 } },
    });
  });

  test('a flush without answers writes nothing', () => {
    const writes = dayWrites('2026-11-16', emptyCounters(), BUCKETS);
    expect(writes.increments).toEqual([]);
    expect(writes.buckets).toBeNull();
  });

  test('a stored or rebuilt day leaks neither buckets, approx nor telemetry into the increments', () => {
    const leaky: Required<StoredDay> = { ...emptyCounters(), n: 1, ok: 1, buckets: BUCKETS, approx: true, telemetry: { ask: 1 } };
    const names = dayWrites('2026-11-16', leaky, BUCKETS).increments.map(({ path }) => path.slice(2).join('.'));
    expect(names).toEqual(['n', 'ok', 'typo', 'wrong', 'hint', 'ms', 'skip']);
  });

  test('two devices add their answers to the same day', () => {
    const device = (count: number) =>
      dayWrites(
        '2026-11-16',
        Array.from({ length: count }, () => answer('vocab', 'correct', false, 1000)).reduce(addCounters, emptyCounters()),
        BUCKETS,
      );
    const stored: Record<string, unknown> = {};
    applyIncrements(stored, device(2).increments);
    applyIncrements(stored, device(3).increments);
    const day = (stored.days as Record<string, Record<string, number>>)['16'];
    expect(day?.n).toBe(5);
    expect(day?.ok).toBe(5);
  });
});

describe('overrideWrites', () => {
  test('an override after midnight writes to the day of the answer', () => {
    const answeredAt = Date.parse('2026-11-16T22:59:00Z');
    const overriddenAt = Date.parse('2026-11-16T23:01:00Z');
    expect(dayKey(answeredAt, BERLIN)).toBe('2026-11-16');
    expect(dayKey(overriddenAt, BERLIN)).toBe('2026-11-17');
    const stored: Record<string, unknown> = {};
    applyIncrements(stored, dayWrites('2026-11-16', answer('gram', 'wrong', false, 1000), BUCKETS).increments);
    const override = overrideWrites(answeredAt, BERLIN, 'gram');
    applyIncrements(stored, override.increments);
    const days = stored.days as Record<string, Record<string, unknown>>;
    expect(override.month).toBe('2026-11');
    expect(Object.keys(days)).toEqual(['16']);
    expect(days['16']).toMatchObject({ n: 1, ok: 1, wrong: 0, cat: { gram: { n: 1, ok: 1 } } });
  });
});
