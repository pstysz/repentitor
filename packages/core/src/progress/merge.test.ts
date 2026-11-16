import { describe, expect, test } from 'vitest';
import { createScheduler, type EntryState, emptyCounters, mergeProgress, newEntry } from '../index.ts';
import type { ReviewLogRecord } from '../log/record.ts';
import { DAY } from '../srs/time.ts';
import type { StoredDay } from '../stats/flush.ts';
import type { Buckets } from '../stats/interval.ts';
import type { ProgressCopy } from './merge.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');

const scheduler = await createScheduler();

const entry = (key: string, patch: Partial<EntryState> = {}): EntryState => ({ ...newEntry(scheduler, key, NOW), ...patch });

const record = (patch: Partial<ReviewLogRecord> = {}): ReviewLogRecord => ({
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
    expect(Object.keys(merged.log)).toEqual(['r1', 'r2', 'r3']);
    expect(merged.log.r2).toBe(r2);
  });
});

describe('mergeProgress days', () => {
  test('keeps the larger value of each day counter', () => {
    const live = day({ n: 5, ok: 2, cat: { gram: { n: 2, ok: 1 } } });
    const recovered = day({ n: 3, ok: 3, cat: { gram: { n: 1, ok: 1 }, corr: { n: 1, ok: 1 } } });
    const merged = mergeProgress(copy({ days: { '2026-11-16': live } }), copy({ days: { '2026-11-16': recovered } }));
    expect(merged.days['2026-11-16']).toEqual(day({ n: 5, ok: 3, cat: { gram: { n: 2, ok: 1 }, corr: { n: 1, ok: 1 } } }));
  });

  test('keeps the live buckets of a day, else the recovered ones', () => {
    const liveBuckets: Buckets = [2, 0, 0, 0, 0, 1, 1];
    const recoveredBuckets: Buckets = [0, 1, 0, 0, 0, 0, 0];
    const both = mergeProgress(copy({ days: { d: day({ buckets: liveBuckets }) } }), copy({ days: { d: day({ buckets: recoveredBuckets }) } }));
    expect(both.days.d?.buckets).toEqual(liveBuckets);
    const onlyRecovered = mergeProgress(copy({ days: { d: day() } }), copy({ days: { d: day({ buckets: recoveredBuckets }) } }));
    expect(onlyRecovered.days.d?.buckets).toEqual(recoveredBuckets);
  });

  test('keeps a day that only one copy holds', () => {
    const live = day({ n: 2 });
    const recovered = day({ n: 4 });
    const merged = mergeProgress(copy({ days: { a: live } }), copy({ days: { b: recovered } }));
    expect(merged.days).toEqual({ a: live, b: recovered });
  });
});
