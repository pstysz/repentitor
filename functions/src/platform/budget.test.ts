import { describe, expect, test } from 'vitest';
import { budgetTargetOf, decideBudget, parseBudgetMessage } from './budget.ts';

const THRESHOLDS = { maintenance: 0.8, hardStop: 1 };
const PERIOD_START = Date.UTC(2026, 11, 1, 8);
const NOW = Date.UTC(2026, 11, 10, 12);

const googleExample = {
  budgetDisplayName: 'name-of-budget',
  alertThresholdExceeded: 1,
  costAmount: 100.01,
  costIntervalStart: '2026-12-01T08:00:00Z',
  budgetAmount: 100,
  budgetAmountType: 'SPECIFIED_AMOUNT',
  currencyCode: 'USD',
};

const config = (serviceState?: 'normal' | 'maintenance' | 'hardStop') => ({
  ...(serviceState === undefined ? {} : { serviceState }),
  limits: { budgetMaintenance: 0.8, budgetHardStop: 1 },
});

const message = (ratio: number) => ({
  costAmount: ratio * 20,
  budgetAmount: 20,
  costIntervalStart: PERIOD_START,
  currencyCode: 'USD',
});

describe('parseBudgetMessage', () => {
  test('accepts the Google example and ignores the extra fields', () => {
    expect(parseBudgetMessage(googleExample)).toEqual({
      ok: true,
      message: { costAmount: 100.01, budgetAmount: 100, costIntervalStart: PERIOD_START, currencyCode: 'USD' },
    });
  });

  test.each([
    ['a missing cost amount', { ...googleExample, costAmount: undefined }, ['costAmount']],
    ['a missing budget amount', { ...googleExample, budgetAmount: undefined }, ['budgetAmount']],
    ['a missing period start', { ...googleExample, costIntervalStart: undefined }, ['costIntervalStart']],
    ['a missing currency code', { ...googleExample, currencyCode: undefined }, ['currencyCode']],
    ['a text amount', { ...googleExample, costAmount: '100.01' }, ['costAmount']],
    ['a budget amount of 0', { ...googleExample, budgetAmount: 0 }, ['budgetAmount']],
    ['a bad date', { ...googleExample, costIntervalStart: 'yesterday' }, ['costIntervalStart']],
    ['a date that is not text', { ...googleExample, costIntervalStart: 1_764_576_000_000 }, ['costIntervalStart']],
    ['a date before 1970', { ...googleExample, costIntervalStart: '1969-12-01T00:00:00Z' }, ['costIntervalStart']],
    ['a budget amount that gives an infinite ratio', { ...googleExample, budgetAmount: 1e-320 }, ['budgetAmount']],
    ['two bad fields', { ...googleExample, costAmount: 'x', currencyCode: 1 }, ['costAmount', 'currencyCode']],
    ['a string', 'text', ['$']],
    ['null', null, ['$']],
    ['an array', [googleExample], ['$']],
    ['undefined', undefined, ['$']],
  ])('rejects %s and names the failing fields', (_name, input, paths) => {
    expect(parseBudgetMessage(input)).toEqual({ ok: false, paths });
  });

  test('names no value of a rejected field', () => {
    expect(JSON.stringify(parseBudgetMessage({ ...googleExample, costAmount: 'secret' }))).not.toContain('secret');
  });
});

describe('budgetTargetOf', () => {
  test.each([
    [0, 'normal'],
    [0.79, 'normal'],
    [0.8, 'maintenance'],
    [16 / 20, 'maintenance'],
    [0.99, 'maintenance'],
    [1, 'hardStop'],
    [1.5, 'hardStop'],
    [-0.5, 'normal'],
  ] as const)('maps the ratio %s to %s', (ratio, expected) => {
    expect(budgetTargetOf(ratio, THRESHOLDS)).toBe(expected);
  });
});

describe('decideBudget', () => {
  const decide = (ratio: number, input: { config?: unknown; health?: unknown } = {}) =>
    decideBudget({
      message: message(ratio),
      config: 'config' in input ? input.config : config('normal'),
      health: input.health,
    });

  test.each([
    [0.85, 'maintenance'],
    [1, 'hardStop'],
    [1.2, 'hardStop'],
  ] as const)('raises normal to the target of the ratio %s', (ratio, to) => {
    expect(decide(ratio)).toEqual({
      kind: 'raise',
      from: 'normal',
      to,
      health: { ratio, costIntervalStart: PERIOD_START },
    });
  });

  test('raises maintenance to hardStop', () => {
    expect(decide(1, { config: config('maintenance') })).toMatchObject({ kind: 'raise', from: 'maintenance', to: 'hardStop' });
  });

  test('keeps normal below the maintenance threshold', () => {
    expect(decide(0.5)).toEqual({ kind: 'keep', state: 'normal', health: { ratio: 0.5, costIntervalStart: PERIOD_START } });
  });

  test.each([
    ['hardStop', 0.85],
    ['maintenance', 0.1],
    ['maintenance', 0.85],
    ['hardStop', 0.5],
  ] as const)('keeps %s at the ratio %s', (state, ratio) => {
    expect(decide(ratio, { config: config(state) })).toEqual({
      kind: 'keep',
      state,
      health: { ratio, costIntervalStart: PERIOD_START },
    });
  });

  test('ignores a message of an older period and gives no health', () => {
    const health = { budget: { ratio: 0.5, at: NOW, costIntervalStart: PERIOD_START + 1 } };
    expect(decide(1, { health })).toEqual({ kind: 'stale', state: 'normal' });
  });

  test('processes a message of the same period', () => {
    const health = { budget: { ratio: 0.5, at: NOW, costIntervalStart: PERIOD_START } };
    expect(decide(0.85, { health })).toMatchObject({ kind: 'raise', to: 'maintenance' });
  });

  test('processes a message of a newer period', () => {
    const health = { budget: { ratio: 0.9, at: NOW, costIntervalStart: PERIOD_START - 1 } };
    expect(decide(0.1, { health })).toMatchObject({ kind: 'keep' });
  });

  test('counts an unparsable health document as no stored budget', () => {
    const health = { budget: { ratio: 'x', at: NOW, costIntervalStart: PERIOD_START + 1 } };
    expect(decide(0.85, { health })).toMatchObject({ kind: 'raise', to: 'maintenance' });
  });

  test.each([
    ['no limits', { serviceState: 'maintenance' }, 'maintenance'],
    ['one threshold', { limits: { budgetMaintenance: 0.8 } }, 'normal'],
  ] as const)('gives noThresholds for %s', (_name, input, state) => {
    expect(decide(1, { config: input })).toEqual({ kind: 'noThresholds', state });
  });

  test('counts a missing config document as normal without thresholds', () => {
    expect(decide(1, { config: undefined })).toEqual({ kind: 'noThresholds', state: 'normal' });
  });
});
