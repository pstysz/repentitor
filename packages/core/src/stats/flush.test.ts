import { describe, expect, test } from 'vitest';
import { addCounters, answerCounters, dayKey, dayWrites, emptyCounters, overrideCounters } from '../index.ts';
import type { Category } from './day.ts';
import type { FieldWrite } from './flush.ts';
import type { Buckets } from './interval.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const BERLIN = 'Europe/Berlin';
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
  test('a flush writes one increment per non-zero counter', () => {
    const counters = [
      answer('gram', 'correct', false, 5000),
      answer('corr', 'alt', false, 130000),
      answer('vocab', 'hint', true, 4000),
      answer('vocab', 'wrong', true, 3000),
      answer('gram', 'skip', false, -5),
    ].reduce(addCounters, emptyCounters());
    const writes = dayWrites('2026-11-16', counters, BUCKETS);
    expect(writes.month).toBe('2026-11');
    expect(writes.increments).toHaveLength(11);
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'n'], value: 5 });
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'ms'], value: 132000 });
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'cat', 'gram', 'ok'], value: 1 });
    expect(writes.increments.some(({ path }) => path.join('.').endsWith('cat.vocab.ok'))).toBe(false);
    expect(writes.buckets).toEqual({ path: ['days', '16', 'buckets'], value: BUCKETS });
  });

  test('an override flush decrements wrong', () => {
    const writes = dayWrites('2026-11-16', overrideCounters('gram'), BUCKETS);
    expect(writes.increments).toContainEqual({ path: ['days', '16', 'wrong'], value: -1 });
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
