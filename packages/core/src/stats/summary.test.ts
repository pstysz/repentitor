import { describe, expect, test } from 'vitest';
import { DAY } from '../srs/time.ts';
import { type StatsMonth, statsSummarySchema } from '../store/stats.ts';
import { SCHEMA_VERSION } from '../store/version.ts';
import { BERLIN, NOW, reviewState } from '../test-support.ts';
import { entryCounts, forecastOf, type Months, streakOf, summaryOf } from './summary.ts';

const month = (days: Record<string, { n?: number; skip?: number }>): StatsMonth => ({ schemaVersion: SCHEMA_VERSION, days });

const nov: Months = { '2026-11': month({ '14': { n: 3 }, '15': { n: 1 }, '16': { n: 2 } }) };

describe('streakOf', () => {
  test('counts back from today when today counts', () => {
    expect(streakOf(nov, '2026-11-16')).toBe(3);
  });

  test('starts at yesterday when today has no entry', () => {
    expect(streakOf(nov, '2026-11-17')).toBe(3);
  });

  test('is 0 when yesterday does not count', () => {
    expect(streakOf(nov, '2026-11-18')).toBe(0);
  });

  test('crosses a month boundary', () => {
    const months: Months = { '2026-10': month({ '31': { n: 1 } }), '2026-11': month({ '01': { n: 1 } }) };
    expect(streakOf(months, '2026-11-01')).toBe(2);
  });

  test('a day with only skips breaks the streak', () => {
    const months: Months = { '2026-11': month({ '14': { n: 1 }, '15': { n: 0, skip: 1 }, '16': { n: 1 } }) };
    expect(streakOf(months, '2026-11-16')).toBe(1);
  });

  test('crosses a year boundary', () => {
    const months: Months = { '2025-12': month({ '31': { n: 1 } }), '2026-01': month({ '01': { n: 1 } }) };
    expect(streakOf(months, '2026-01-01')).toBe(2);
  });

  test('a month without days breaks the streak', () => {
    const months: Months = { '2026-10': { schemaVersion: SCHEMA_VERSION }, '2026-11': month({ '01': { n: 1 } }) };
    expect(streakOf(months, '2026-11-01')).toBe(1);
  });
});

describe('entryCounts', () => {
  test('counts due, new and hard apart', () => {
    const states = {
      'L01:v1': reviewState(5, { dueAt: NOW - 1 }),
      'L01:v2': reviewState(5, { dueAt: NOW + 1 }),
    };
    const keys = ['L01:v1', 'L01:v2', 'L01:v3', 'L01:ex:e1'];
    expect(entryCounts({ states, keys, now: NOW })).toEqual({ due: 1, new: 1, hard: 0 });
  });

  test('counts a state without a review as new, not due', () => {
    const states = { 'L01:v1': reviewState(5, { dueAt: NOW - 1, lastReviewAt: null }) };
    expect(entryCounts({ states, keys: ['L01:v1'], now: NOW })).toEqual({ due: 0, new: 1, hard: 0 });
  });
});

describe('forecastOf', () => {
  const now = Date.UTC(2026, 9, 24, 10);
  const due = (dueAt: number) => reviewState(5, { dueAt });

  test('counts the entries due on each of the next 7 local days across the DST change', () => {
    const states = {
      'L01:v1': due(Date.UTC(2026, 9, 25, 23, 30)),
      'L01:v2': due(now - DAY),
      'L01:v3': due(Date.UTC(2026, 9, 30, 23)),
      'L01:v4': due(now + 3_600_000),
      'L01:v5': due(Date.UTC(2026, 9, 30, 22)),
    };
    const keys = Object.keys(states);
    expect(forecastOf({ states, keys, now, timeZone: BERLIN }).due).toEqual([2, 0, 1, 0, 0, 0, 1]);
  });

  test('leaves out a removed key and an exercise', () => {
    const states = { 'L05:v1': due(now - DAY), 'L01:ex:e1': due(now - DAY) };
    expect(forecastOf({ states, keys: ['L01:ex:e1'], now, timeZone: BERLIN }).due).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  test('fresh counts states without a review and keys without a state', () => {
    const states = { 'L01:v1': reviewState(5, { lastReviewAt: null }), 'L01:v2': due(now - DAY) };
    const forecast = forecastOf({ states, keys: ['L01:v1', 'L01:v2', 'L01:v3'], now, timeZone: BERLIN });
    expect(forecast.fresh).toBe(2);
    expect(forecast.fresh).toBe(entryCounts({ states, keys: ['L01:v1', 'L01:v2', 'L01:v3'], now }).new);
  });
});

describe('summaryOf', () => {
  test('returns the latest counting day, due and hard counts', () => {
    const states = {
      'L01:v1': reviewState(5, { dueAt: NOW - 1 }),
      'L01:v2': reviewState(5, { dueAt: NOW + 1, hard: { state: 'hard', at: NOW, auto: true } }),
      'L01:v3': reviewState(5, { dueAt: NOW, hard: { state: 'off', at: NOW, auto: false } }),
    };
    const months: Months = { ...nov, '2026-10': month({ '31': { n: 4 } }) };
    const summary = summaryOf({ months, states, keys: ['L01:v1', 'L01:v2', 'L01:v3', 'L01:v4'], now: NOW, timeZone: BERLIN });
    expect(summary).toEqual({
      schemaVersion: SCHEMA_VERSION,
      at: NOW,
      streak: 3,
      lastDay: '2026-11-16',
      due: 2,
      hard: 1,
      forecast: [3, 0, 0, 0, 0, 0, 0],
    });
    expect(statsSummarySchema.safeParse(summary).success).toBe(true);
  });

  test('forecasts the same days as forecastOf and counts today at least as many as due', () => {
    const states = { 'L01:v1': reviewState(5, { dueAt: NOW - 1 }), 'L01:v2': reviewState(5, { dueAt: NOW + 2 * DAY }) };
    const input = { states, keys: ['L01:v1', 'L01:v2'], now: NOW, timeZone: BERLIN };
    const summary = summaryOf({ months: {}, ...input });
    expect(summary.forecast).toEqual(forecastOf(input).due);
    expect(summary.due).toBeLessThanOrEqual(summary.forecast?.[0] ?? -1);
  });

  test('leaves exercise states out of due', () => {
    const states = { 'L01:ex:e1': reviewState(5, { dueAt: NOW - 1 }), 'L01:v1': reviewState(5, { dueAt: NOW - 1 }) };
    expect(summaryOf({ months: {}, states, keys: ['L01:ex:e1', 'L01:v1'], now: NOW, timeZone: BERLIN }).due).toBe(1);
  });

  test('leaves the states of a removed lesson out of due and hard', () => {
    const states = {
      'L01:v1': reviewState(5, { dueAt: NOW - 1 }),
      'L05:v1': reviewState(5, { dueAt: NOW - 1, hard: { state: 'hard', at: NOW, auto: true } }),
    };
    const summary = summaryOf({ months: {}, states, keys: ['L01:v1'], now: NOW, timeZone: BERLIN });
    expect(summary.due).toBe(1);
    expect(summary.hard).toBe(0);
  });

  test('counts a hard exercise state whose key is in keys', () => {
    const states = { 'L01:ex:e1': reviewState(5, { dueAt: NOW + 1, hard: { state: 'hard', at: NOW, auto: true } }) };
    expect(summaryOf({ months: {}, states, keys: ['L01:ex:e1'], now: NOW, timeZone: BERLIN }).hard).toBe(1);
  });

  test('counts a hard own-word state that is not in keys', () => {
    const states = { 'own:w1': reviewState(5, { dueAt: NOW + 1, hard: { state: 'hard', at: NOW, auto: true } }) };
    expect(summaryOf({ months: {}, states, keys: [], now: NOW, timeZone: BERLIN }).hard).toBe(1);
  });

  test('does not count item keys without a state as due', () => {
    expect(summaryOf({ months: {}, states: {}, keys: ['L01:v1', 'L01:v2'], now: NOW, timeZone: BERLIN }).due).toBe(0);
  });

  test('does not count an item key whose state is not yet due', () => {
    const states = { 'L01:v1': reviewState(5, { dueAt: NOW + 1 }) };
    expect(summaryOf({ months: {}, states, keys: ['L01:v1'], now: NOW, timeZone: BERLIN }).due).toBe(0);
  });

  test('does not count an exercise key without a state', () => {
    expect(summaryOf({ months: {}, states: {}, keys: ['L01:ex:e1'], now: NOW, timeZone: BERLIN }).due).toBe(0);
  });

  test('counts a due own-word state that is not in keys', () => {
    const states = { 'own:w1': reviewState(5, { dueAt: NOW - 1 }) };
    expect(summaryOf({ months: {}, states, keys: [], now: NOW, timeZone: BERLIN }).due).toBe(1);
  });

  test('skips a month without days and a day without n for lastDay', () => {
    const months: Months = { '2026-10': { schemaVersion: SCHEMA_VERSION }, '2026-11': month({ '16': { n: 2 }, '17': { skip: 1 } }) };
    const summary = summaryOf({ months, states: {}, keys: [], now: NOW, timeZone: BERLIN });
    expect(summary.lastDay).toBe('2026-11-16');
  });

  test('with no months the streak is 0 and lastDay is null', () => {
    const summary = summaryOf({ months: {}, states: {}, keys: [], now: NOW, timeZone: BERLIN });
    expect(summary).toEqual({ schemaVersion: SCHEMA_VERSION, at: NOW, streak: 0, lastDay: null, due: 0, hard: 0, forecast: [0, 0, 0, 0, 0, 0, 0] });
  });
});
