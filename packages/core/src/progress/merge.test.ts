import { describe, expect, test } from 'vitest';
import type { RatedRecord } from '../log/record.ts';
import { createScheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';
import { DAY } from '../srs/time.ts';
import { emptyCounters } from '../stats/day.ts';
import type { StoredDay } from '../stats/flush.ts';
import type { Buckets } from '../stats/interval.ts';
import { NOW } from '../test-support.ts';
import { mergeProgress, type ProgressCopy } from './merge.ts';

const scheduler = await createScheduler();

const entry = (key: string, patch: Partial<EntryState> = {}): EntryState => ({ ...newEntry(scheduler, key, NOW), ...patch });

const record = (patch: Partial<RatedRecord> = {}): RatedRecord => ({
  k: 'L01:i1',
  t: NOW,
  g: 3,
  o: 'correct',
  ms: 3000,
  fix: null,
  ...patch,
});

const copy = (patch: Partial<ProgressCopy> = {}): ProgressCopy => ({ entries: {}, log: {}, days: {}, ...patch });

const day = (patch: Partial<StoredDay> = {}): StoredDay => ({ ...emptyCounters(), ...patch });

describe('mergeProgress entries', () => {
  test('keeps the later review of the same entry', () => {
    const older = entry('L01:i1', { lastReviewAt: NOW - DAY });
    const newer = entry('L01:i1', { lastReviewAt: NOW });
    expect(mergeProgress(copy({ entries: { a: older } }), copy({ entries: { a: newer } })).entries.a).toBe(newer);
    expect(mergeProgress(copy({ entries: { a: newer } }), copy({ entries: { a: older } })).entries.a).toBe(newer);
  });

  test('keeps the entries of both copies when they are disjoint', () => {
    const a = entry('L01:a');
    const b = entry('L01:b');
    const merged = mergeProgress(copy({ entries: { a } }), copy({ entries: { b } }));
    expect(merged.entries).toEqual({ a, b });
  });

  test('a reviewed entry wins over one never reviewed', () => {
    const reviewed = entry('L01:i1', { lastReviewAt: NOW });
    const fresh = entry('L01:i1', { lastReviewAt: null });
    expect(mergeProgress(copy({ entries: { a: fresh } }), copy({ entries: { a: reviewed } })).entries.a).toBe(reviewed);
    expect(mergeProgress(copy({ entries: { a: reviewed } }), copy({ entries: { a: fresh } })).entries.a).toBe(reviewed);
  });

  test('an equal review time keeps the live entry', () => {
    const live = entry('L01:i1', { lastReviewAt: NOW, hard: { state: 'hard', at: NOW, auto: false } });
    const recovered = entry('L01:i1', { lastReviewAt: NOW, hard: null });
    expect(mergeProgress(copy({ entries: { a: live } }), copy({ entries: { a: recovered } })).entries.a).toBe(live);
  });
});

describe('mergeProgress review log', () => {
  test('merges the review log records of two copies as a union', () => {
    const r1 = record({ t: NOW - 2 });
    const r2 = record({ t: NOW - 1 });
    const r2Recovered = record({ t: NOW - 1, ms: 9999 });
    const r3 = record({ t: NOW });
    const merged = mergeProgress(copy({ log: { r1, r2 } }), copy({ log: { r2: r2Recovered, r3 } }));
    expect(Object.keys(merged.log).sort()).toEqual(['r1', 'r2', 'r3']);
    expect(merged.log.r2).toBe(r2);
  });
});

describe('mergeProgress days', () => {
  test('keeps the whole day of the copy with the larger n', () => {
    const live = day({ n: 5, ok: 5, cat: { gram: { n: 5, ok: 5 } } });
    const recovered = day({ n: 4, ok: 2, wrong: 2, cat: { gram: { n: 3, ok: 1 }, corr: { n: 1, ok: 1 } } });
    const merge = (a: StoredDay, b: StoredDay) => mergeProgress(copy({ days: { d: a } }), copy({ days: { d: b } })).days.d;
    expect(merge(live, recovered)).toEqual(live);
    expect(merge(recovered, live)).toEqual(live);
    expect(merge(live, { ...recovered, n: 6 })).toEqual({ ...recovered, n: 6 });
  });

  test('a tie on n keeps the live day', () => {
    const live = day({ n: 2, ok: 2, cat: { vocab: { n: 2, ok: 2 } } });
    const recovered = day({ n: 2, ok: 1, wrong: 1, cat: { vocab: { n: 2, ok: 1 } } });
    const merged = mergeProgress(copy({ days: { d: live } }), copy({ days: { d: recovered } }));
    expect(merged.days.d).toEqual(live);
  });

  test('two sparse stored days merge into numbers', () => {
    const sparse = (n: number) => ({ n, ok: n, ms: n * 1000, cat: { vocab: { n, ok: n } } });
    const merged = mergeProgress(copy({ days: { d: sparse(2) } }), copy({ days: { d: sparse(3) } })).days.d;
    expect(merged).toEqual({ n: 3, ok: 3, typo: 0, wrong: 0, hint: 0, ms: 3000, skip: 0, cat: { vocab: { n: 3, ok: 3 } } });
  });

  test('keeps the approx flag of the chosen day', () => {
    const rebuilt = day({ n: 3, ok: 3, approx: true });
    const stored = day({ n: 2, ok: 2 });
    expect(mergeProgress(copy({ days: { d: stored } }), copy({ days: { d: rebuilt } })).days.d?.approx).toBe(true);
    expect(mergeProgress(copy({ days: { d: rebuilt } }), copy({ days: { d: stored } })).days.d?.approx).toBe(true);
    expect(mergeProgress(copy({ days: { d: day({ n: 4, ok: 4 }) } }), copy({ days: { d: rebuilt } })).days.d?.approx).toBeUndefined();
  });

  test('keeps the buckets of the chosen day', () => {
    const liveBuckets: Buckets = [2, 0, 0, 0, 0, 1, 1];
    const recoveredBuckets: Buckets = [0, 1, 0, 0, 0, 0, 0];
    const live = day({ n: 2, buckets: liveBuckets });
    const recovered = day({ n: 1, buckets: recoveredBuckets });
    expect(mergeProgress(copy({ days: { d: live } }), copy({ days: { d: recovered } })).days.d?.buckets).toEqual(liveBuckets);
    expect(mergeProgress(copy({ days: { d: recovered } }), copy({ days: { d: live } })).days.d?.buckets).toEqual(liveBuckets);
    const withoutBuckets = day({ n: 3 });
    expect(mergeProgress(copy({ days: { d: withoutBuckets } }), copy({ days: { d: live } })).days.d?.buckets).toBeUndefined();
  });

  test('keeps the live telemetry when the recovered day wins without it', () => {
    const live = day({ n: 1, telemetry: { sessions: { quick: 1 } } });
    const recovered = day({ n: 5 });
    const merged = mergeProgress(copy({ days: { d: live } }), copy({ days: { d: recovered } })).days.d;
    expect(merged?.n).toBe(5);
    expect(merged?.telemetry).toEqual({ sessions: { quick: 1 } });
  });

  test('keeps a day that only one copy holds', () => {
    const live = day({ n: 2 });
    const recovered = day({ n: 4 });
    const merged = mergeProgress(copy({ days: { a: live } }), copy({ days: { b: recovered } }));
    expect(merged.days).toEqual({ a: live, b: recovered });
  });
});
