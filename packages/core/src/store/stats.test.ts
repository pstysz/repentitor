import { describe, expect, test } from 'vitest';
import { NOW } from '../test-support.ts';
import { statsMonthSchema, statsSummarySchema } from './stats.ts';

const day = { n: 2, ok: 1, typo: 0, wrong: 1, hint: 0, ms: 5000, cat: { vocab: { n: 2, ok: 1 } }, buckets: [2, 0, 0, 0, 0, 0, 0] };

const month = { schemaVersion: 1, activeDays: ['2026-10-31', '2026-11-01'], days: { '01': day, '18': { ...day, approx: true } } };

const summary = { schemaVersion: 1, at: NOW, streak: 3, lastDay: '2026-11-18', due: 12, hard: 2 };

describe('statsMonthSchema', () => {
  test.each([
    ['a month with days', month],
    ['an empty month', { schemaVersion: 1, activeDays: [], days: {} }],
    ['a month with an empty day', { ...month, days: { '31': {} } }],
    ['a month with only active days', { schemaVersion: 1, activeDays: ['2026-11-18'] }],
    ['a month with a leap day', { schemaVersion: 1, activeDays: ['2024-02-29'] }],
    ['a month with only days', { schemaVersion: 1, days: { '18': day } }],
  ])('accepts %s', (_name, input) => {
    expect(statsMonthSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...month, extra: 1 }],
    ['an extra field in a day', { ...month, days: { '01': { ...day, extra: 1 } } }],
    ['schemaVersion 2', { ...month, schemaVersion: 2 }],
    ['a month key in activeDays', { ...month, activeDays: ['2026-11'] }],
    ['February 31 in activeDays', { ...month, activeDays: ['2026-02-31'] }],
    ['February 29 of a common year in activeDays', { ...month, activeDays: ['2025-02-29'] }],
    ['day 32', { ...month, days: { '32': day } }],
    ['an unpadded day', { ...month, days: { '1': day } }],
  ])('rejects %s', (_name, input) => {
    expect(statsMonthSchema.safeParse(input).success).toBe(false);
  });
});

describe('statsSummarySchema', () => {
  test.each([
    ['a summary', summary],
    ['a summary with no last day', { ...summary, streak: 0, lastDay: null }],
    ['a summary with a leap day', { ...summary, lastDay: '2024-02-29' }],
    ['a summary with a forecast', { ...summary, forecast: [0, 1, 2, 3, 4, 5, 6] }],
  ])('accepts %s', (_name, input) => {
    expect(statsSummarySchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...summary, extra: 1 }],
    ['schemaVersion 2', { ...summary, schemaVersion: 2 }],
    ['a negative time', { ...summary, at: -1 }],
    ['a negative streak', { ...summary, streak: -1 }],
    ['a month as last day', { ...summary, lastDay: '2026-11' }],
    ['February 31 as last day', { ...summary, lastDay: '2026-02-31' }],
    ['February 29 of a common year as last day', { ...summary, lastDay: '2025-02-29' }],
    ['a fractional due count', { ...summary, due: 1.5 }],
    ['a negative hard count', { ...summary, hard: -1 }],
    ['a forecast of 6 days', { ...summary, forecast: [0, 0, 0, 0, 0, 0] }],
    ['a forecast of 8 days', { ...summary, forecast: [0, 0, 0, 0, 0, 0, 0, 0] }],
    ['a negative forecast count', { ...summary, forecast: [0, 0, 0, 0, 0, 0, -1] }],
    ['a fractional forecast count', { ...summary, forecast: [1.5, 0, 0, 0, 0, 0, 0] }],
  ])('rejects %s', (_name, input) => {
    expect(statsSummarySchema.safeParse(input).success).toBe(false);
  });
});
