import { describe, expect, test } from 'vitest';
import type { Outcome } from '../srs/outcome.ts';
import { addCounters, answerCounters, type Category, categoryOf, type DayCounters, emptyCounters, hasCounts, overrideCounters } from './day.ts';

const answer = (category: Category, outcome: Outcome, hinted: boolean, ms: number) => answerCounters({ outcome, hinted, ms, category });

describe('answerCounters', () => {
  test('the answer table sums to the day', () => {
    const counters = [
      answer('gram', 'correct', false, 5000),
      answer('corr', 'alt', false, 130000),
      answer('vocab', 'hint', true, 4000),
      answer('vocab', 'wrong', true, 3000),
      answer('gram', 'skip', false, -5),
    ].reduce(addCounters, emptyCounters());
    const expected: DayCounters = {
      n: 4,
      ok: 2,
      typo: 1,
      wrong: 1,
      hint: 2,
      ms: 132000,
      skip: 1,
      cat: { gram: { n: 1, ok: 1 }, corr: { n: 1, ok: 1 }, vocab: { n: 2, ok: 0 } },
    };
    expect(counters).toEqual(expected);
  });

  test.each([
    ['correct', 1, 0, 0],
    ['alt', 1, 0, 0],
    ['typo', 0, 1, 0],
    ['hint', 0, 1, 0],
    ['wrong', 0, 0, 1],
  ] as const)('%s counts n 1, ok %i, typo %i, wrong %i', (outcome, ok, typo, wrong) => {
    const counters = answer('vocab', outcome, false, 1000);
    expect([counters.n, counters.ok, counters.typo, counters.wrong]).toEqual([1, ok, typo, wrong]);
  });

  test('an initials answer counts as typo and hint', () => {
    const counters = answerCounters({ outcome: 'initials', hinted: false, ms: 1000, category: 'vocab' });
    expect([counters.typo, counters.hint, counters.ok, counters.wrong]).toEqual([1, 1, 0, 0]);
  });

  test('counts a skip only in skip', () => {
    expect(answerCounters({ outcome: 'skip', hinted: false, ms: 4000, category: 'vocab' })).toEqual({ ...emptyCounters(), skip: 1 });
  });

  test('counts a hinted skip only in skip', () => {
    expect(answerCounters({ outcome: 'skip', hinted: true, ms: 4000, category: 'vocab' })).toEqual({ ...emptyCounters(), skip: 1 });
  });

  test('a hinted wrong answer counts a hint', () => {
    expect(answer('vocab', 'wrong', true, 1000).hint).toBe(1);
  });

  test.each(['correct', 'alt', 'typo'] as const)('a hinted %s answer counts as the hint outcome', (outcome) => {
    const counters = answer('vocab', outcome, true, 1000);
    expect([counters.ok, counters.typo, counters.wrong, counters.hint]).toEqual([0, 1, 0, 1]);
    expect(counters.cat.vocab).toEqual({ n: 1, ok: 0 });
  });

  test('clamps the duration to 0 and 120000 ms', () => {
    expect(answer('vocab', 'correct', false, -5).ms).toBe(0);
    expect(answer('vocab', 'correct', false, 130000).ms).toBe(120000);
  });
});

describe('addCounters', () => {
  test('adds skip counters', () => {
    const skip = answer('vocab', 'skip', false, 1000);
    expect(addCounters(skip, skip).skip).toBe(2);
  });
});

describe('overrideCounters', () => {
  test('an override moves one answer from wrong to ok', () => {
    const counters = addCounters(answer('gram', 'wrong', false, 1000), overrideCounters('gram'));
    expect(counters).toMatchObject({ n: 1, ok: 1, wrong: 0, cat: { gram: { n: 1, ok: 1 } } });
  });
});

describe('categoryOf', () => {
  test.each([
    ['L01:ex:L01-e01', undefined, 'gram'],
    ['own:w1', undefined, 'vocab'],
    ['L01:L01-c01', 'correction', 'corr'],
    ['L01:L01-v01', 'vocab', 'vocab'],
    ['L99:L99-c01', undefined, 'vocab'],
  ] as const)('%s with kind %s is %s', (key, kind, category) => {
    expect(categoryOf(key, kind)).toBe(category);
  });

  test('throws on a key that is not an entry key', () => {
    expect(() => categoryOf('L01-c01', 'correction')).toThrow('L01-c01: not an entry key');
  });
});

describe('hasCounts', () => {
  test('is false for empty counters', () => {
    expect(hasCounts(emptyCounters())).toBe(false);
  });

  test('is true for a flat counter', () => {
    expect(hasCounts({ ...emptyCounters(), skip: 1 })).toBe(true);
  });

  test('is true for a category value', () => {
    expect(hasCounts({ ...emptyCounters(), cat: { vocab: { n: 0, ok: 1 } } })).toBe(true);
  });
});
