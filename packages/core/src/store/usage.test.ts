import { describe, expect, test } from 'vitest';
import { closedMonthSchema, learnerReservationSchema, learnerUsageSchema, platformUsageSchema } from './usage.ts';

const reservation = { key: 'a1b2', maxCost: 0.5, at: 1_767_225_600_000, budget: 'sync', batch: false };

const current = {
  day: '2026-11-30',
  requests: 3,
  month: '2026-11',
  cost: 1.25,
  weekOneCost: 0.75,
  minute: 1,
  burst: 2,
  reservations: { r1: reservation },
};

const learnerUsage = { weekOneEnd: 1_767_830_400_000, current };

const platformUsage = {
  current: { month: '2026-11', cost: 12.5, reservations: { r1: { maxCost: 0.5, at: 1_767_225_600_000, batch: true } } },
};

describe('learnerUsageSchema', () => {
  test.each([
    ['a full learner usage', learnerUsage],
    ['a learner usage without reservations', { ...learnerUsage, current: { ...current, reservations: {} } }],
  ])('accepts %s', (_name, input) => {
    expect(learnerUsageSchema.parse(input)).toEqual(input);
  });

  test('keeps an extra top-level field and an extra current field', () => {
    const input = { ...learnerUsage, limitOverride: 5, current: { ...current, signUps: 2 } };
    expect(learnerUsageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a negative cost', { ...learnerUsage, current: { ...current, cost: -0.01 } }],
    ['a day with month 13', { ...learnerUsage, current: { ...current, day: '2026-13-01' } }],
    ['a day that does not exist', { ...learnerUsage, current: { ...current, day: '2026-02-30' } }],
    ['a month without a leading zero', { ...learnerUsage, current: { ...current, month: '2026-1' } }],
    ['a negative burst', { ...learnerUsage, current: { ...current, burst: -1 } }],
    ['a fractional request count', { ...learnerUsage, current: { ...current, requests: 1.5 } }],
    ['a reservation budget of admin', { ...learnerUsage, current: { ...current, reservations: { r1: { ...reservation, budget: 'admin' } } } }],
    ['a negative reservation cost', { ...learnerUsage, current: { ...current, reservations: { r1: { ...reservation, maxCost: -1 } } } }],
    ['a missing week one end', { current }],
  ])('rejects %s', (_name, input) => {
    expect(learnerUsageSchema.safeParse(input).success).toBe(false);
  });
});

describe('learnerReservationSchema', () => {
  test.each(['firstImport', 'sync', 'interactive'])('accepts the %s budget', (budget) => {
    expect(learnerReservationSchema.safeParse({ ...reservation, budget }).success).toBe(true);
  });
});

describe('platformUsageSchema', () => {
  test.each([
    ['a platform usage', platformUsage],
    ['a platform usage without reservations', { current: { ...platformUsage.current, reservations: {} } }],
  ])('accepts %s', (_name, input) => {
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test('keeps an extra top-level field and an extra current field', () => {
    const input = { importPool: 1, current: { ...platformUsage.current, signUps: 2 } };
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test('keeps an admin cost in current', () => {
    const input = { current: { ...platformUsage.current, adminCost: 2.5 } };
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a negative admin cost', { current: { ...platformUsage.current, adminCost: -0.01 } }],
    ['a negative cost', { current: { ...platformUsage.current, cost: -1 } }],
    ['a month without a leading zero', { current: { ...platformUsage.current, month: '2026-1' } }],
    ['a reservation without a batch flag', { current: { ...platformUsage.current, reservations: { r1: { maxCost: 0.5, at: 1 } } } }],
  ])('rejects %s', (_name, input) => {
    expect(platformUsageSchema.safeParse(input).success).toBe(false);
  });
});

describe('closedMonthSchema', () => {
  test('accepts a cost', () => {
    expect(closedMonthSchema.parse({ cost: 3.2 })).toEqual({ cost: 3.2 });
  });

  test('keeps an admin cost', () => {
    expect(closedMonthSchema.parse({ cost: 3.2, adminCost: 1.1 })).toEqual({ cost: 3.2, adminCost: 1.1 });
  });

  test('rejects a negative cost', () => {
    expect(closedMonthSchema.safeParse({ cost: -3.2 }).success).toBe(false);
  });

  test('rejects a negative admin cost', () => {
    expect(closedMonthSchema.safeParse({ cost: 3.2, adminCost: -1 }).success).toBe(false);
  });
});
