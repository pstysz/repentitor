import { parameterCell } from '@repentitor/pipeline/models';
import { describe, expect, test } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { promptTokensOf, reservationOf, selectRegeneration } from './regenerate.ts';

const SONNET = { input: 2, output: 10, cacheWrite5m: 2.5, cacheRead: 0.2 };
const held = { hash: 'h' };

const lesson = (id: string, order: number, promptVersion?: unknown, deleted = false) => ({
  id,
  order,
  ...(promptVersion === undefined ? {} : { promptVersion }),
  ...(deleted ? { deletedAt: new Date() } : {}),
});

describe('selectRegeneration', () => {
  const sources = [{ id: 'a', sections: { L01: held, L02: held, L03: held } }];

  test('keeps lessons with a missing, non-number or lower promptVersion', () => {
    const lessons = [lesson('L01', 1), lesson('L02', 2, 'x'), lesson('L03', 3, 1), lesson('L04', 4, 2)];
    const all = [{ id: 'a', sections: { L01: held, L02: held, L03: held, L04: held } }];
    const result = selectRegeneration({ lessons, sources: all, version: 2, size: 10 });
    expect(result.below).toBe(3);
    expect(result.marked.map(({ id }) => id)).toStrictEqual(['L03', 'L02', 'L01']);
  });

  test('skips a tombstone', () => {
    const result = selectRegeneration({ lessons: [lesson('L01', 1, 1, true), lesson('L02', 2, 1)], sources, version: 2, size: 10 });
    expect(result.marked.map(({ id }) => id)).toStrictEqual(['L02']);
  });

  test('skips a lesson that no source holds', () => {
    const lessons = [lesson('L01', 1, 1), lesson('L09', 9, 1), lesson('L08', 8, 1), lesson('L07', 7, 1)];
    const states = [
      {
        id: 'a',
        sections: { L01: held, L09: { inOtherSource: true as const }, L08: { hash: 'h', missing: true as const } },
      },
    ];
    const result = selectRegeneration({ lessons, sources: states, version: 2, size: 10 });
    expect(result.below).toBe(1);
    expect(result.marked).toStrictEqual([{ id: 'L01', sourceId: 'a' }]);
  });

  test('sorts by order descending and takes the size', () => {
    const lessons = [lesson('L01', 1, 1), lesson('L02', 3, 1), lesson('L03', 2, 1)];
    const result = selectRegeneration({ lessons, sources, version: 2, size: 2 });
    expect(result.below).toBe(3);
    expect(result.marked).toStrictEqual([
      { id: 'L02', sourceId: 'a' },
      { id: 'L03', sourceId: 'a' },
    ]);
  });

  test('names the source that holds each lesson', () => {
    const lessons = [lesson('L01', 1, 1), lesson('L02', 2, 1)];
    const two = [
      { id: 'a', sections: { L01: held } },
      { id: 'b', sections: { L02: held, L01: { inOtherSource: true as const } } },
    ];
    const result = selectRegeneration({ lessons, sources: two, version: 2, size: 10 });
    expect(result.marked).toStrictEqual([
      { id: 'L02', sourceId: 'b' },
      { id: 'L01', sourceId: 'a' },
    ]);
  });

  test('returns nothing below the current version', () => {
    expect(selectRegeneration({ lessons: [lesson('L01', 1, 2)], sources, version: 2, size: 10 })).toStrictEqual({ below: 0, marked: [] });
  });
});

describe('the dry run cost', () => {
  test('reads 13,000 prompt tokens from the parameters', () => {
    expect(promptTokensOf(parameters)).toBe(13_000);
  });

  test('reserves about 1.76 USD for 10 sections at the Sonnet Batch prices', () => {
    const maxTokens = Number(/^([\d,]+) tokens/.exec(parameterCell(parameters, 'Lesson pipeline `max_tokens`'))?.[1]?.replaceAll(',', ''));
    expect(reservationOf(10, SONNET, promptTokensOf(parameters), maxTokens, 0.5)).toBeCloseTo(1.76, 2);
  });

  test('reserves nothing for no section', () => {
    expect(reservationOf(0, SONNET, 13_000, 32_000, 0.5)).toBe(0);
  });
});
