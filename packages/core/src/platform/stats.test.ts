import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { ClosedMonth, PlatformUsage } from '../store/usage.ts';
import { CONSOLE_DAY_OFFSET, dayTotals, statisticsOf, statisticsWindow } from './stats.ts';

const HOUR_MS = 3_600_000;
const NOW = Date.UTC(2027, 0, 15, 12);
const MARCH_FIRST = Date.UTC(2027, 2, 1, 12);

const hourKey = (ms: number): string => new Date(ms).toISOString().slice(0, 13);
const bucket = (requests: number, cost: number, adminCost = 0) => ({ requests, cost, adminCost, failed: {} });
const usageOf = (month: string, current: Partial<PlatformUsage['current']> = {}): PlatformUsage => ({
  current: { month, cost: 3, adminCost: 1, reservations: {}, ...current },
});
const closedOf = (closed: Partial<ClosedMonth> = {}): ClosedMonth => ({ cost: 1.5, ...closed });

beforeAll(() => {
  vi.stubEnv('TZ', 'Europe/Berlin');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('statisticsWindow', () => {
  test('holds the 30 days that end on the day of now, oldest first', () => {
    const { days } = statisticsWindow(NOW);
    expect(days).toHaveLength(30);
    expect(days[0]).toBe('2026-12-17');
    expect(days[29]).toBe('2027-01-15');
  });

  test('names the month of now and the month before it', () => {
    expect(statisticsWindow(NOW)).toMatchObject({ month: '2027-01', previousMonth: '2026-12' });
  });

  test('starts on 31 January on 1 March of a year that is not a leap year', () => {
    const window = statisticsWindow(MARCH_FIRST);
    expect(window.days[0]).toBe('2027-01-31');
    expect(window.previousMonth).toBe('2027-02');
  });

  test('moves to the next console day at the offset hour', () => {
    expect(statisticsWindow(Date.UTC(2027, 0, 15, 7, 59), -8).days[29]).toBe('2027-01-14');
    expect(statisticsWindow(Date.UTC(2027, 0, 15, 8), -8).days[29]).toBe('2027-01-15');
  });
});

describe('dayTotals', () => {
  test('sums the hours that start at the console day boundary', () => {
    const day = '2027-01-10';
    const first = Date.parse(day) - CONSOLE_DAY_OFFSET * HOUR_MS;
    const hours = {
      [hourKey(first - HOUR_MS)]: bucket(5, 2),
      [hourKey(first)]: bucket(3, 1),
      [hourKey(first + 23 * HOUR_MS)]: bucket(1, 0.5),
      [hourKey(first + 24 * HOUR_MS)]: bucket(7, 4),
    };
    expect(dayTotals(hours, day)).toEqual({ requests: 4, cost: 1.5 });
    expect(dayTotals(hours, '2027-01-09')).toEqual({ requests: 5, cost: 2 });
    expect(dayTotals(hours, '2027-01-11')).toEqual({ requests: 7, cost: 4 });
  });

  test('sums the hours from D T08 to D+1 T07 at an offset of -8', () => {
    const hours = {
      '2027-01-10T07': bucket(1, 1),
      '2027-01-10T08': bucket(2, 2),
      '2027-01-11T07': bucket(4, 4),
      '2027-01-11T08': bucket(8, 8),
    };
    expect(dayTotals(hours, '2027-01-10', -8)).toEqual({ requests: 6, cost: 6 });
  });

  test('adds the admin cost to the cost', () => {
    expect(dayTotals({ '2027-01-10T12': bucket(1, 0.5, 0.25) }, '2027-01-10')).toEqual({ requests: 1, cost: 0.75 });
  });

  test('counts a day without hours as 0', () => {
    expect(dayTotals(undefined, '2027-01-10')).toEqual({ requests: 0, cost: 0 });
  });
});

describe('statisticsOf days', () => {
  const window = statisticsWindow(NOW);
  const dayOf = (figures: ReturnType<typeof statisticsOf>, day: string) => figures.days.find((figure) => figure.day === day);

  test('sums requests and cost from the hours of both sources', () => {
    const figures = statisticsOf({
      usage: usageOf('2027-01', { hours: { '2027-01-14T12': bucket(4, 0.5, 0.25) } }),
      closed: closedOf({ hours: { '2026-12-30T12': bucket(2, 1) } }),
      days: {},
      window,
    });
    expect(dayOf(figures, '2027-01-14')).toMatchObject({ requests: 4, cost: 0.75 });
    expect(dayOf(figures, '2026-12-30')).toMatchObject({ requests: 2, cost: 1 });
    expect(dayOf(figures, '2027-01-13')).toMatchObject({ requests: 0, cost: 0 });
  });

  test('takes the sign-ups from both sources', () => {
    const figures = statisticsOf({
      usage: usageOf('2027-01', { signUps: { '2027-01-14': 2 } }),
      closed: closedOf({ signUps: { '2026-12-30': 5 } }),
      days: {},
      window,
    });
    expect(dayOf(figures, '2027-01-14')?.signUps).toBe(2);
    expect(dayOf(figures, '2026-12-30')?.signUps).toBe(5);
    expect(dayOf(figures, '2027-01-13')?.signUps).toBe(0);
  });

  test('takes the active learners from the day document and leaves an absent document undefined', () => {
    const figures = statisticsOf({ usage: undefined, closed: undefined, days: { '2027-01-13': { active: 7 } }, window });
    expect(dayOf(figures, '2027-01-13')?.active).toBe(7);
    expect(dayOf(figures, '2027-01-14')?.active).toBeUndefined();
  });

  test('gives a day before the previous month null and a day of a month without a source 0', () => {
    const march = statisticsWindow(MARCH_FIRST);
    const figures = statisticsOf({ usage: usageOf('2027-03'), closed: undefined, days: {}, window: march });
    expect(dayOf(figures, '2027-01-31')).toMatchObject({ requests: null, cost: null, signUps: null });
    expect(dayOf(figures, '2027-02-01')).toMatchObject({ requests: 0, cost: 0, signUps: 0 });
  });

  test('serves a current month before the clock month as the previous month', () => {
    const figures = statisticsOf({
      usage: usageOf('2026-12', { hours: { '2026-12-30T12': bucket(6, 2, 1) } }),
      closed: undefined,
      days: {},
      window,
    });
    expect(dayOf(figures, '2026-12-30')).toMatchObject({ requests: 6, cost: 3 });
    expect(figures.months).toEqual([
      { month: '2027-01', cost: 0, costPerLearner: null },
      { month: '2026-12', cost: 4, costPerLearner: null },
    ]);
  });

  test('uses the offset to sum the day', () => {
    const figures = statisticsOf(
      { usage: usageOf('2027-01', { hours: { '2027-01-14T07': bucket(1, 1), '2027-01-14T08': bucket(2, 2) } }), closed: undefined, days: {}, window },
      -8,
    );
    expect(dayOf(figures, '2027-01-14')).toMatchObject({ requests: 2, cost: 2 });
    expect(dayOf(figures, '2027-01-13')).toMatchObject({ requests: 1, cost: 1 });
  });
});

describe('statisticsOf latest', () => {
  const window = statisticsWindow(NOW);

  test('is the newest present day document and skips the absent newest days', () => {
    const days = { '2027-01-12': { active: 3, weekActive: 8 }, '2027-01-13': { active: 4, weekActive: 9 } };
    expect(statisticsOf({ usage: undefined, closed: undefined, days, window }).latest).toEqual({ day: '2027-01-13', active: 4, weekActive: 9 });
  });

  test('is null without a day document', () => {
    expect(statisticsOf({ usage: undefined, closed: undefined, days: {}, window }).latest).toBeNull();
  });
});

describe('statisticsOf months', () => {
  const window = statisticsWindow(NOW);

  test('adds the admin cost to the cost of each month', () => {
    const { months } = statisticsOf({ usage: usageOf('2027-01'), closed: closedOf({ adminCost: 0.5 }), days: {}, window });
    expect(months.map(({ month, cost }) => [month, cost])).toEqual([
      ['2027-01', 4],
      ['2026-12', 2],
    ]);
  });

  test('counts a missing admin cost as 0', () => {
    const { months } = statisticsOf({ usage: usageOf('2027-01', { adminCost: undefined }), closed: closedOf(), days: {}, window });
    expect(months.map(({ cost }) => cost)).toEqual([3, 1.5]);
  });

  test('divides the learner cost by the model learners of the day before the month ends', () => {
    const days = { '2026-12-30': { active: 1, modelLearners: 2 }, '2026-12-31': { active: 1, modelLearners: 8 } };
    const { months } = statisticsOf({ usage: usageOf('2027-01'), closed: closedOf(), days, window });
    expect(months).toEqual([
      { month: '2027-01', cost: 4, costPerLearner: 0.375 },
      { month: '2026-12', cost: 1.5, costPerLearner: 0.75 },
    ]);
  });

  test('takes the newest day document of the month', () => {
    const days = { '2026-12-31': { active: 1, modelLearners: 8 }, '2027-01-14': { active: 1, modelLearners: 4 } };
    const { months } = statisticsOf({ usage: usageOf('2027-01'), closed: undefined, days, window });
    expect(months[0]?.costPerLearner).toBe(0.75);
  });

  test('skips a newer day document without model learners', () => {
    const days = { '2027-01-13': { active: 1, modelLearners: 4 }, '2027-01-14': { active: 1 } };
    const { months } = statisticsOf({ usage: usageOf('2027-01'), closed: undefined, days, window });
    expect(months[0]?.costPerLearner).toBe(0.75);
  });

  test.each([
    ['0 model learners', { '2027-01-14': { active: 1, modelLearners: 0 } }],
    ['no model learners', { '2027-01-14': { active: 1 } }],
    ['no day document of the month', {}],
  ])('has no cost per learner with %s', (_name, days) => {
    const { months } = statisticsOf({ usage: usageOf('2027-01'), closed: undefined, days, window });
    expect(months[0]?.costPerLearner).toBeNull();
  });

  test('has no cost per learner for a month without a source', () => {
    const days = { '2027-01-14': { active: 1, modelLearners: 4 } };
    const { months } = statisticsOf({ usage: undefined, closed: undefined, days, window });
    expect(months[0]).toEqual({ month: '2027-01', cost: 0, costPerLearner: null });
  });
});
