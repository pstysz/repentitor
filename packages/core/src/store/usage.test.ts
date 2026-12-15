import { describe, expect, test } from 'vitest';
import {
  closedMonthSchema,
  closeSignUps,
  FAILURE_CLASSES,
  learnerLimits,
  learnerReservationSchema,
  learnerUsageSchema,
  newLearnerUsage,
  newPlatformUsage,
  platformUsageSchema,
  usageFigures,
} from './usage.ts';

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

  test.each([
    ['dailyRequests', { dailyRequests: 400 }],
    ['monthCost', { monthCost: 8.5 }],
    ['weekOneCost', { weekOneCost: 2 }],
    ['all three keys', { dailyRequests: 400, monthCost: 8.5, weekOneCost: 2 }],
  ])('accepts an override of %s', (_name, override) => {
    const input = { ...learnerUsage, override };
    expect(learnerUsageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['burstPerMinute', { burstPerMinute: 20 }],
    ['learnerShare', { learnerShare: 0.5 }],
    ['a zero value', { monthCost: 0 }],
    ['a negative value', { dailyRequests: -1 }],
    ['a fractional dailyRequests', { dailyRequests: 1.5 }],
  ])('rejects an override with %s', (_name, override) => {
    expect(learnerUsageSchema.safeParse({ ...learnerUsage, override }).success).toBe(false);
  });
});

describe('learnerLimits', () => {
  const limits = {
    dailyRequests: 200,
    monthCost: 4,
    burstPerMinute: 10,
    weekOneCost: 1,
    weekOneDays: 7,
    learnerShare: 0.5,
    callTimeoutMs: 60_000,
  };

  test('returns the limits unchanged without an override', () => {
    expect(learnerLimits(limits, undefined)).toStrictEqual(limits);
  });

  test('changes only the key that the override sets', () => {
    expect(learnerLimits(limits, { monthCost: 8 })).toStrictEqual({ ...limits, monthCost: 8 });
  });

  test('changes the three keys and keeps the others', () => {
    const override = { dailyRequests: 300, monthCost: 8, weekOneCost: 2 };
    expect(learnerLimits(limits, override)).toStrictEqual({ ...limits, ...override });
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
    const input = { importPool: 1, current: { ...platformUsage.current, extra: 2 } };
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test('keeps an admin cost in current', () => {
    const input = { current: { ...platformUsage.current, adminCost: 2.5 } };
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a pool block', { current: { ...platformUsage.current, importPool: { day: '2026-11-30', cost: 1.5, waiting: 2 } } }],
    [
      'a pool block with a negative waiting count',
      { current: { ...platformUsage.current, importPool: { day: '2026-11-30', cost: 0, waiting: -1 } } },
    ],
    [
      'a pool reservation',
      { current: { ...platformUsage.current, reservations: { r1: { maxCost: 0.5, at: 1_767_225_600_000, batch: true, pool: true } } } },
    ],
  ])('keeps %s', (_name, input) => {
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['a fractional waiting count', { day: '2026-11-30', cost: 0, waiting: 1.5 }],
    ['a negative pool cost', { day: '2026-11-30', cost: -1, waiting: 0 }],
    ['a pool day that does not exist', { day: '2026-02-30', cost: 0, waiting: 0 }],
    ['a pool block without waiting', { day: '2026-11-30', cost: 0 }],
  ])('rejects a pool block with %s', (_name, importPool) => {
    expect(platformUsageSchema.safeParse({ current: { ...platformUsage.current, importPool } }).success).toBe(false);
  });

  test('rejects a pool flag of false', () => {
    const reservations = { r1: { maxCost: 0.5, at: 1, batch: true, pool: false } };
    expect(platformUsageSchema.safeParse({ current: { ...platformUsage.current, reservations } }).success).toBe(false);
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

const bucket = { cost: 0.5, adminCost: 0.25, requests: 3, failed: { schema: 1, api: 2 } };

const hoursOfDecember = (): Record<string, typeof bucket> => {
  const keys: string[] = [];
  for (let day = 1; day <= 31; day++) {
    for (let hour = 0; hour < 24; hour++) {
      keys.push(`2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}`);
    }
  }
  return Object.fromEntries(keys.map((key) => [key, bucket]));
};

const withHours = (hours: unknown) => ({ current: { ...platformUsage.current, hours } });

describe('hours of platform usage', () => {
  test('lists the failure classes of a model call', () => {
    expect(FAILURE_CLASSES).toStrictEqual(['refusal', 'truncated', 'stopped', 'schema', 'api']);
  });

  test('accepts a bucket in current', () => {
    const input = withHours({ '2026-11-30T09': bucket, '2026-11-30T10': { ...bucket, failed: {} } });
    expect(platformUsageSchema.parse(input)).toEqual(input);
  });

  test('keeps a platform usage without hours', () => {
    expect(platformUsageSchema.parse(platformUsage)).toEqual(platformUsage);
  });

  test('accepts a closed month with hours', () => {
    const input = { cost: 3.2, adminCost: 1.1, hours: { '2026-11-30T09': bucket } };
    expect(closedMonthSchema.parse(input)).toEqual(input);
  });

  test('accepts 744 hours in current and in a closed month', () => {
    const hours = hoursOfDecember();
    expect(Object.keys(hours)).toHaveLength(744);
    expect(platformUsageSchema.safeParse(withHours(hours)).success).toBe(true);
    expect(closedMonthSchema.safeParse({ cost: 1, hours }).success).toBe(true);
  });

  test('rejects 745 hours in current and in a closed month', () => {
    const hours = { ...hoursOfDecember(), '2027-01-01T00': bucket };
    expect(platformUsageSchema.safeParse(withHours(hours)).success).toBe(false);
    expect(closedMonthSchema.safeParse({ cost: 1, hours }).success).toBe(false);
  });

  test.each([
    ['hour 24', { '2026-11-30T24': bucket }],
    ['a date that does not exist', { '2026-02-30T01': bucket }],
    ['a key without an hour', { '2026-11-30': bucket }],
    ['a negative cost', { '2026-11-30T09': { ...bucket, cost: -1 } }],
    ['a negative admin cost', { '2026-11-30T09': { ...bucket, adminCost: -1 } }],
    ['a fractional request count', { '2026-11-30T09': { ...bucket, requests: 1.5 } }],
    ['an unknown failure class', { '2026-11-30T09': { ...bucket, failed: { timeout: 1 } } }],
    ['a failure count of 0', { '2026-11-30T09': { ...bucket, failed: { api: 0 } } }],
    ['a bucket without requests', { '2026-11-30T09': { cost: 0.5, adminCost: 0, failed: {} } }],
    ['a bucket with a uid', { '2026-11-30T09': { ...bucket, uid: 'u1' } }],
  ])('rejects %s', (_name, hours) => {
    expect(platformUsageSchema.safeParse(withHours(hours)).success).toBe(false);
    expect(closedMonthSchema.safeParse({ cost: 1, hours }).success).toBe(false);
  });
});

const signUps = { '2026-11-30': 3, '2026-12-01': 1 };

describe('sign-ups of platform usage', () => {
  test('accepts day counts in current and in a closed month', () => {
    const input = { current: { ...platformUsage.current, signUps } };
    expect(platformUsageSchema.parse(input)).toEqual(input);
    expect(closedMonthSchema.parse({ cost: 1, signUps })).toEqual({ cost: 1, signUps });
  });

  test.each([
    ['a key that is not a date', { x: 1 }],
    ['a date that does not exist', { '2026-02-30': 1 }],
    ['a month key', { '2026-11': 1 }],
    ['a count of 0', { '2026-11-30': 0 }],
    ['a fractional count', { '2026-11-30': 1.5 }],
    ['a text count', { '2026-11-30': '1' }],
  ])('rejects %s', (_name, bad) => {
    expect(platformUsageSchema.safeParse({ current: { ...platformUsage.current, signUps: bad } }).success).toBe(false);
    expect(closedMonthSchema.safeParse({ cost: 1, signUps: bad }).success).toBe(false);
  });
});

describe('newPlatformUsage', () => {
  test('is the first shape of the UTC month of now', () => {
    const usage = newPlatformUsage(Date.parse('2026-12-01T00:30+01:00'));
    expect(usage).toEqual({ current: { month: '2026-11', cost: 0, reservations: {} } });
    expect(platformUsageSchema.safeParse(usage).success).toBe(true);
  });
});

describe('blocked learner usage', () => {
  test('accepts blocked true', () => {
    expect(learnerUsageSchema.parse({ ...learnerUsage, blocked: true })).toEqual({ ...learnerUsage, blocked: true });
  });

  test('refuses blocked false', () => {
    expect(learnerUsageSchema.safeParse({ ...learnerUsage, blocked: false }).success).toBe(false);
  });

  test('accepts a usage without blocked', () => {
    expect(learnerUsageSchema.safeParse(learnerUsage).success).toBe(true);
  });
});

describe('newLearnerUsage', () => {
  const now = Date.parse('2026-12-01T00:30+01:00');

  test('is the first shape of the UTC day and month of now', () => {
    const usage = newLearnerUsage(now, 1_767_830_400_000);
    expect(learnerUsageSchema.parse(usage)).toEqual(usage);
    expect(usage).toEqual({
      weekOneEnd: 1_767_830_400_000,
      current: {
        day: '2026-11-30',
        requests: 0,
        month: '2026-11',
        cost: 0,
        weekOneCost: 0,
        minute: Math.floor(now / 60_000),
        burst: 0,
        reservations: {},
      },
    });
  });
});

describe('usageFigures', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const usageOf = (fields: unknown) => learnerUsageSchema.parse({ ...learnerUsage, current: fields });

  test('reads the month cost and the day requests of the current period', () => {
    expect(usageFigures(usageOf(current), now)).toEqual({ monthCost: 1.25, dayRequests: 3 });
  });

  test('counts a stale month as 0 cost', () => {
    expect(usageFigures(usageOf({ ...current, month: '2026-10' }), now)).toEqual({ monthCost: 0, dayRequests: 3 });
  });

  test('counts a stale day as 0 requests', () => {
    expect(usageFigures(usageOf({ ...current, day: '2026-11-29' }), now)).toEqual({ monthCost: 1.25, dayRequests: 0 });
  });

  test('counts an absent usage as 0', () => {
    expect(usageFigures(undefined, now)).toEqual({ monthCost: 0, dayRequests: 0 });
  });
});

describe('closeSignUps', () => {
  test('moves the keys of the closed month and keeps the keys of the new month', () => {
    expect(closeSignUps(signUps, '2026-12')).toEqual({ kept: { '2026-12-01': 1 }, closed: { '2026-11': { '2026-11-30': 3 } } });
  });

  test('groups a key of an earlier month under its own month', () => {
    const input = { '2026-10-31': 2, '2026-11-30': 3, '2026-12-01': 1 };
    expect(closeSignUps(input, '2026-12')).toEqual({
      kept: { '2026-12-01': 1 },
      closed: { '2026-10': { '2026-10-31': 2 }, '2026-11': { '2026-11-30': 3 } },
    });
  });

  test('keeps every key of the same month', () => {
    expect(closeSignUps({ '2026-12-01': 1, '2026-12-02': 2 }, '2026-12')).toEqual({ kept: { '2026-12-01': 1, '2026-12-02': 2 }, closed: {} });
  });

  test.each([
    ['empty sign-ups', {}],
    ['absent sign-ups', undefined],
  ])('returns nothing to close for %s', (_name, input) => {
    expect(closeSignUps(input, '2026-12')).toEqual({ kept: {}, closed: {} });
  });
});
