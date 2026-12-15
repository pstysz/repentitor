import { describe, expect, test } from 'vitest';
import { platformHealthSchema } from './platform-health.ts';

const budget = { ratio: 0.85, at: 1_767_225_600_000, costIntervalStart: 1_764_576_000_000 };

describe('platformHealthSchema', () => {
  test.each([
    ['a daily sum time', { dailySumAt: 1_767_225_600_000 }],
    ['no field', {}],
    ['another field', { dailySumAt: 1_767_225_600_000, hours: {} }],
    ['an oldest deferred time', { imports: { oldestDeferredAt: 1_767_225_600_000 } }],
    ['an empty imports map', { dailySumAt: 1_767_225_600_000, imports: {} }],
    ['a budget reading', { budget }],
  ])('accepts %s', (_name, input) => {
    expect(platformHealthSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a negative time', { dailySumAt: -1 }],
    ['a non-integer time', { dailySumAt: 1.5 }],
    ['a negative oldest deferred time', { imports: { oldestDeferredAt: -1 } }],
    ['a non-integer oldest deferred time', { imports: { oldestDeferredAt: 1.5 } }],
    ['a negative budget time', { budget: { ...budget, at: -1 } }],
    ['a fractional budget time', { budget: { ...budget, at: 1.5 } }],
    ['a fractional budget period start', { budget: { ...budget, costIntervalStart: 1.5 } }],
    ['a text budget ratio', { budget: { ...budget, ratio: '0.85' } }],
    ['a budget without a ratio', { budget: { at: budget.at, costIntervalStart: budget.costIntervalStart } }],
    ['a budget without a time', { budget: { ratio: budget.ratio, costIntervalStart: budget.costIntervalStart } }],
    ['a budget without a period start', { budget: { ratio: budget.ratio, at: budget.at } }],
  ])('rejects %s', (_name, input) => {
    expect(platformHealthSchema.safeParse(input).success).toBe(false);
  });
});
