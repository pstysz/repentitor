import { describe, expect, test } from 'vitest';
import { platformHealthSchema } from './platform-health.ts';

describe('platformHealthSchema', () => {
  test.each([
    ['a daily sum time', { dailySumAt: 1_767_225_600_000 }],
    ['no field', {}],
    ['another field', { dailySumAt: 1_767_225_600_000, budget: { spent: 1 } }],
  ])('accepts %s', (_name, input) => {
    expect(platformHealthSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a negative time', { dailySumAt: -1 }],
    ['a non-integer time', { dailySumAt: 1.5 }],
  ])('rejects %s', (_name, input) => {
    expect(platformHealthSchema.safeParse(input).success).toBe(false);
  });
});
