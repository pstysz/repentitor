import { describe, expect, test } from 'vitest';
import { DAY } from '../srs/time.ts';
import type { StatsMonth } from '../store/stats.ts';
import { SCHEMA_VERSION } from '../store/version.ts';
import { BERLIN, reviewState } from '../test-support.ts';
import {
  activityOf,
  kpisOf,
  minutesPerWeekOf,
  type ProgressEntry,
  retentionOf,
  WEAK_LIMIT,
  weakestOf,
  weakSet,
  weeklyAccuracyOf,
} from './progress.ts';
import type { Months } from './summary.ts';

const TODAY = '2026-11-18';
const NOW = Date.UTC(2026, 10, 18, 11);

const month = (days: NonNullable<StatsMonth['days']>): StatsMonth => ({ schemaVersion: SCHEMA_VERSION, days });

const months: Months = {
  '2026-08': month({ '31': { n: 9, ok: 7, cat: { vocab: { n: 3, ok: 3 }, corr: { n: 2, ok: 1 }, gram: { n: 4, ok: 4 } } } }),
  '2026-10': month({ '30': { n: 2, ok: 1, approx: true } }),
  '2026-11': month({
    '11': { n: 20, ok: 0, ms: 10_000 },
    '12': { n: 20, ok: 10, ms: 79_000 },
    '16': { n: 6, ok: 6, ms: 30_000, cat: { corr: { n: 6, ok: 6 } } },
    '17': { n: 10, ok: 5, ms: 90_000, cat: { gram: { n: 10, ok: 5 } } },
    '18': { n: 4, ok: 3, ms: 120_000, cat: { vocab: { n: 4, ok: 3 } } },
  }),
};

describe('kpisOf', () => {
  const itemKeys = ['L01:v1', 'L01:v2', 'L01:v3'];
  const states = {
    'L01:v1': reviewState(10),
    'L01:v2': reviewState(2, { hard: { state: 'hard', at: NOW, auto: true } }),
    'L01:ex:e1': reviewState(20, { hard: { state: 'hard', at: NOW, auto: true } }),
  };

  test('returns the figures of today, the last 7 days and the last 3 days', () => {
    const kpis = kpisOf({ months, states, itemKeys, entryKeys: [...itemKeys, 'L01:ex:e1'], now: NOW, timeZone: BERLIN });
    expect(kpis).toEqual({ today: 4, accuracy: 60, minutes: 4, mastered: 1, total: 3, tricky: 2, streak: 3 });
  });

  test('accuracy is null without answers', () => {
    const kpis = kpisOf({ months: {}, states: {}, itemKeys: [], entryKeys: [], now: NOW, timeZone: BERLIN });
    expect(kpis).toEqual({ today: 0, accuracy: null, minutes: 0, mastered: 0, total: 0, tricky: 0, streak: 0 });
  });

  const minuteMonths: Months = {
    '2026-11': month({
      '15': { n: 1, ms: 600_000 },
      ...Object.fromEntries(['16', '17', '18', '19', '20', '21', '22'].map((day) => [day, { n: 1, ms: 60_000 }])),
    }),
  };
  const minutesAt = (now: number): number => kpisOf({ months: minuteMonths, states: {}, itemKeys: [], entryKeys: [], now, timeZone: BERLIN }).minutes;

  test('this week on a Monday counts only that day', () => {
    expect(minutesAt(Date.UTC(2026, 10, 16, 11))).toBe(1);
  });

  test('this week on a Sunday counts the 7 days from Monday', () => {
    expect(minutesAt(Date.UTC(2026, 10, 22, 11))).toBe(7);
  });
});

describe('activityOf', () => {
  const { weeks, approxBefore } = activityOf(months, TODAY);
  const days = weeks.flat();
  const dayOf = (day: string) => days.find((each) => each.day === day);

  test('returns 18 weeks of 7 days, Monday first, ending with the week of today', () => {
    expect(weeks).toHaveLength(18);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(dayOf('2026-07-20')).toBe(weeks[0]?.[0]);
    expect(weeks[17]?.[0]?.day).toBe('2026-11-16');
  });

  test('marks the days after today as future', () => {
    expect(days.filter((day) => day.future).map((day) => day.day)).toEqual(['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
  });

  test('scales the level to the busiest day', () => {
    expect(dayOf('2026-11-12')).toMatchObject({ n: 20, ok: 10, level: 3 });
    expect(dayOf('2026-11-17')?.level).toBe(2);
    expect(dayOf('2026-11-18')?.level).toBe(1);
    expect(dayOf('2026-11-13')).toMatchObject({ n: 0, level: 0 });
  });

  test('gives the rounded percent correct of each day and null without answers', () => {
    expect(dayOf('2026-11-12')?.percent).toBe(50);
    expect(dayOf('2026-11-18')?.percent).toBe(75);
    expect(dayOf('2026-11-11')?.percent).toBe(0);
    expect(dayOf('2026-11-13')?.percent).toBeNull();
  });

  test('reports the day after the latest approximate day', () => {
    expect(dayOf('2026-10-30')?.approx).toBe(true);
    expect(approxBefore).toBe('2026-10-31');
  });

  test('approxBefore is null without an approximate day', () => {
    expect(activityOf({ '2026-11': months['2026-11'] as StatsMonth }, TODAY).approxBefore).toBeNull();
  });
});

describe('weeklyAccuracyOf', () => {
  const weeks = weeklyAccuracyOf(months, TODAY);

  test('returns 12 weeks from Monday 2026-08-31 to Monday 2026-11-16', () => {
    expect(weeks).toHaveLength(12);
    expect(weeks[0]?.week).toBe('2026-08-31');
    expect(weeks[11]?.week).toBe('2026-11-16');
  });

  test('sums vocab and corr as items and gram as grammar', () => {
    expect(weeks[11]).toEqual({ week: '2026-11-16', items: 90, grammar: 50, itemsN: 10, grammarN: 10 });
  });

  test('a value under 5 answers is null', () => {
    expect(weeks[0]).toEqual({ week: '2026-08-31', items: 80, grammar: null, itemsN: 5, grammarN: 4 });
  });

  test('a week of a month without a document counts zero answers', () => {
    expect(weeks[1]).toEqual({ week: '2026-09-07', items: null, grammar: null, itemsN: 0, grammarN: 0 });
  });
});

describe('minutesPerWeekOf', () => {
  const weeks = minutesPerWeekOf(months, TODAY);

  test('rounds the milliseconds of a week to minutes', () => {
    expect(weeks).toHaveLength(12);
    expect(weeks[10]).toEqual({ week: '2026-11-09', minutes: 1, partial: false });
    expect(weeks[11]).toEqual({ week: '2026-11-16', minutes: 4, partial: true });
  });

  test('marks only the last week partial', () => {
    expect(weeks.filter((week) => week.partial)).toHaveLength(1);
  });
});

describe('retentionOf', () => {
  const buckets = [1, 2, 3, 4, 5, 6, 7] as const;
  const october = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [String(i + 1).padStart(2, '0'), i === 14 ? { n: 1 } : { n: 1, buckets }]));
  const retentionMonths: Months = {
    '2026-10': month(october),
    '2026-11': month({ '17': { n: 1, buckets }, '18': { n: 1, buckets: [9, 9, 9, 9, 9, 9, 9] } }),
  };
  const series = retentionOf(retentionMonths, TODAY, buckets);

  test('keeps the last 30 days with buckets, skips days without, and ends with today', () => {
    expect(series).toHaveLength(31);
    expect(series[0]?.day).toBe('2026-10-02');
    expect(series.map((point) => point.day)).not.toContain('2026-10-15');
    expect(series[29]?.day).toBe('2026-11-17');
    expect(series[30]?.day).toBe(TODAY);
  });

  test('takes today from the current buckets and groups them 0-2, 3-4, 5-6', () => {
    expect(series[30]?.groups).toEqual([6, 9, 13]);
  });
});

const rec = (...outcomes: readonly ('correct' | 'typo' | 'wrong')[]) => outcomes.map((o, t) => ({ t, o }));

describe('weakestOf', () => {
  const entry = (key: string, tags: readonly string[] = []): ProgressEntry => ({ key, lessonId: key.slice(0, 3), tags });

  test('counts typo as not right and skips an area under 6 answers', () => {
    const entries = [entry('L01:v1'), entry('L01:v2'), entry('L02:v1')];
    const states = {
      'L01:v1': reviewState(5, { recent: rec('correct', 'wrong', 'typo') }),
      'L01:v2': reviewState(5, { recent: rec('correct', 'correct', 'wrong') }),
      'L02:v1': reviewState(5, { recent: rec('wrong', 'wrong', 'wrong', 'wrong', 'wrong') }),
    };
    expect(weakestOf({ entries, states }).lessons).toEqual([{ name: 'L01', share: 0.5, n: 6 }]);
  });

  test('takes the tags of an exercise from its entry', () => {
    const entries = [entry('L01:ex:e1', ['tense']), entry('L01:v1', ['tense', 'vocab']), entry('L01:v2')];
    const states = {
      'L01:ex:e1': reviewState(5, { recent: rec('correct', 'wrong', 'wrong') }),
      'L01:v1': reviewState(5, { recent: rec('correct', 'correct', 'wrong') }),
    };
    expect(weakestOf({ entries, states }).tags).toEqual([{ name: 'tense', share: 0.5, n: 6 }]);
  });

  test('orders by share then name and keeps at most 6', () => {
    const names = ['L10', 'L11', 'L12', 'L13', 'L14', 'L15', 'L16', 'L17'];
    const entries = names.map((name) => entry(`${name}:v1`));
    const states = Object.fromEntries(
      names.map((name) => [`${name}:v1`, reviewState(5, { recent: rec('correct', 'correct', 'correct', 'wrong', 'wrong', 'wrong') })]),
    );
    states['L17:v1'] = reviewState(5, { recent: rec('wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong') });
    const { lessons } = weakestOf({ entries, states });
    expect(lessons.map((area) => area.name)).toEqual(['L17', 'L10', 'L11', 'L12', 'L13', 'L14']);
  });
});

describe('weakSet', () => {
  const entry = (key: string, tags: readonly string[] = []): ProgressEntry => ({ key, lessonId: key.slice(0, 3), tags });
  const answered = (patch = {}) => reviewState(5, { lastReviewAt: NOW - DAY, recent: rec('correct'), ...patch });
  const hard = { state: 'hard', at: NOW, auto: true } as const;
  const random = () => 0;

  test('puts a hard entry before an equal non-hard one and a never-answered entry before a recent right one', () => {
    const entries = [entry('L01:v1'), entry('L01:v2'), entry('L01:v3'), entry('L02:v1')];
    const states = { 'L01:v1': answered({ hard }), 'L01:v2': answered(), 'L02:v1': answered() };
    const keys = weakSet({ entries, states, kind: 'lesson', name: 'L01', now: NOW }, random);
    expect(keys).toEqual(['L01:v1', 'L01:v3', 'L01:v2']);
  });

  test('picks by tag', () => {
    const entries = [entry('L01:v1', ['tense']), entry('L02:v1', ['tense']), entry('L02:v2', ['other'])];
    expect(weakSet({ entries, states: {}, kind: 'tag', name: 'tense', now: NOW }, random).sort()).toEqual(['L01:v1', 'L02:v1']);
  });

  test('caps at 15', () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(`L03:v${i}`));
    expect(weakSet({ entries, states: {}, kind: 'lesson', name: 'L03', now: NOW }, random)).toHaveLength(WEAK_LIMIT);
    expect(WEAK_LIMIT).toBe(15);
  });
});
