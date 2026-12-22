import { describe, expect, test } from 'vitest';
import { budgetMessageSchema, ERROR_FUNCTIONS, healthHourSchema, platformHealthSchema, SYNC_RESULTS } from './platform-health.ts';

const budget = { ratio: 0.85, at: 1_767_225_600_000, costIntervalStart: 1_764_576_000_000 };

describe('platformHealthSchema', () => {
  test.each([
    ['a daily sum time', { dailySumAt: 1_767_225_600_000 }],
    ['no field', {}],
    ['another field', { dailySumAt: 1_767_225_600_000, hours: {} }],
    ['an oldest deferred time', { imports: { oldestDeferredAt: 1_767_225_600_000 } }],
    ['an empty imports map', { dailySumAt: 1_767_225_600_000, imports: {} }],
    ['a budget reading', { budget }],
    ['a report issue counter', { reportIssues: { day: '2026-12-21', count: 3 } }],
    ['a report issue counter of 0', { reportIssues: { day: '2026-12-21', count: 0 } }],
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
    ['a report issue counter with a bad day', { reportIssues: { day: '2026-02-30', count: 1 } }],
    ['a report issue counter with a negative count', { reportIssues: { day: '2026-12-21', count: -1 } }],
    ['a report issue counter with a fractional count', { reportIssues: { day: '2026-12-21', count: 1.5 } }],
    ['a report issue counter without a day', { reportIssues: { count: 1 } }],
    ['a report issue counter with another field', { reportIssues: { day: '2026-12-21', count: 1, uid: 'u1' } }],
  ])('rejects %s', (_name, input) => {
    expect(platformHealthSchema.safeParse(input).success).toBe(false);
  });
});

const budgetMessage = { costAmount: 100.01, budgetAmount: 100, costIntervalStart: '2026-12-01T08:00:00Z', currencyCode: 'USD' };

describe('budgetMessageSchema', () => {
  test('reads the period start as epoch milliseconds and keeps extra fields', () => {
    expect(budgetMessageSchema.parse({ ...budgetMessage, budgetDisplayName: 'name' })).toEqual({
      ...budgetMessage,
      costIntervalStart: Date.UTC(2026, 11, 1, 8),
      budgetDisplayName: 'name',
    });
  });

  test.each([
    ['a text cost amount', { ...budgetMessage, costAmount: '100.01' }, 'costAmount'],
    ['an infinite cost amount', { ...budgetMessage, costAmount: Number.POSITIVE_INFINITY }, 'costAmount'],
    ['a budget amount of 0', { ...budgetMessage, budgetAmount: 0 }, 'budgetAmount'],
    ['a budget amount that gives an infinite ratio', { ...budgetMessage, budgetAmount: 1e-320 }, 'budgetAmount'],
    ['a bad period start', { ...budgetMessage, costIntervalStart: 'yesterday' }, 'costIntervalStart'],
    ['a period start before 1970', { ...budgetMessage, costIntervalStart: '1969-12-01T00:00:00Z' }, 'costIntervalStart'],
    ['a numeric period start', { ...budgetMessage, costIntervalStart: 1_764_576_000_000 }, 'costIntervalStart'],
    ['an empty currency code', { ...budgetMessage, currencyCode: '' }, 'currencyCode'],
    ['an array', [budgetMessage], ''],
  ])('rejects %s', (_name, input, path) => {
    const result = budgetMessageSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(new Set(result.error?.issues.map((issue) => issue.path.join('.')))).toEqual(new Set([path]));
  });
});

describe('healthHourSchema', () => {
  const hour = {
    errors: { syncSource: 2, clientError: 1 },
    docs: { ok: 3, failed: 1 },
    sync: { ok: 2, failed: 1 },
    fcm: { sent: 4, failed: 2 },
  };

  test.each([
    ['a full hour', hour],
    ['an empty hour', {}],
    ['only errors', { errors: { budgetHandler: 1 } }],
    ['every error function', { errors: Object.fromEntries(ERROR_FUNCTIONS.map((name) => [name, 1])) }],
    ['every sync result', { sync: Object.fromEntries(SYNC_RESULTS.map((name) => [name, 1])) }],
  ])('accepts %s', (_name, input) => {
    expect(healthHourSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an error key that is a uid', { errors: { u1: 1 } }],
    ['an unknown error function', { errors: { other: 1 } }],
    ['an error count of 0', { errors: { syncSource: 0 } }],
    ['an unknown sync result', { sync: { other: 1 } }],
    ['a fractional sync count', { sync: { ok: 1.5 } }],
    ['an unknown docs field', { docs: { ok: 1, other: 1 } }],
    ['a negative fcm count', { fcm: { sent: -1 } }],
    ['an unknown field', { uid: 'u1' }],
  ])('rejects %s', (_name, input) => {
    expect(healthHourSchema.safeParse(input).success).toBe(false);
  });
});
