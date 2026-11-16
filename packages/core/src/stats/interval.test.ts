import { describe, expect, test } from 'vitest';
import fixture from '../../../../seed/legacy-review-state.json' with { type: 'json' };
import { createScheduler, type EntryState, importLegacyEntry, intervalHistogram, masteredCount, newEntry } from '../index.ts';
import type { LegacyHard, LegacySrs } from '../legacy/map.ts';
import { DAY } from '../srs/time.ts';
import { intervalBucket } from './interval.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');

const srsMap: Record<string, LegacySrs> = fixture.srs;
const hardMap: Record<string, LegacyHard | undefined> = fixture.hard;

const importKey = async (key: string): Promise<EntryState> => {
  const legacy = srsMap[key];
  if (legacy === undefined) throw new Error(`missing fixture entry ${key}`);
  return (await importLegacyEntry(await createScheduler(), key, legacy, hardMap[key] ?? null)).state;
};

const reviewedAfter = async (dueInMs: number): Promise<EntryState> => ({
  ...newEntry(await createScheduler(), 'L01:L01-v01', NOW),
  lastReviewAt: NOW,
  dueAt: NOW + dueInMs,
});

describe('intervalBucket', () => {
  test.each(Object.entries(srsMap))('an imported entry lands in its legacy box: %s', async (key, legacy) => {
    expect(intervalBucket(await importKey(key))).toBe(legacy.box);
  });

  test.each([
    [0.4, 0],
    [0.5, 1],
    [1, 1],
    [2.6, 2],
    [3, 2],
    [6.4, 2],
    [6.5, 3],
    [7, 3],
    [16, 4],
    [35, 5],
    [89.4, 5],
    [90, 6],
    [400, 6],
  ])('an interval of %s days is in bucket %s', async (days, bucket) => {
    expect(intervalBucket(await reviewedAfter(days * DAY))).toBe(bucket);
  });

  test('a state without a review is in bucket 0', async () => {
    expect(intervalBucket(null)).toBe(0);
    expect(intervalBucket(newEntry(await createScheduler(), 'L01:L01-v01', NOW))).toBe(0);
  });

  test('an entry due minutes after its review is in bucket 0', async () => {
    expect(intervalBucket(await reviewedAfter(600_000))).toBe(0);
  });

  test('an entry due before its review is in bucket 0', async () => {
    expect(intervalBucket(await reviewedAfter(-DAY))).toBe(0);
  });
});

describe('intervalHistogram and masteredCount', () => {
  const itemKeys = ['L01:L01-v01', 'L01:L01-c01', 'H01:H01-v01', 'H01:H01-c01'];

  test('the fixture items give the legacy histogram', async () => {
    const states = await Promise.all(itemKeys.map(importKey));
    expect(intervalHistogram(states)).toEqual([2, 0, 0, 0, 0, 1, 1]);
    expect(masteredCount(states)).toBe(2);
  });

  test('a null state counts in bucket 0 and is not mastered', () => {
    expect(intervalHistogram([null])).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(masteredCount([null])).toBe(0);
  });

  test.each([
    [6.4, 0],
    [6.5, 1],
    [7, 1],
  ])('an interval of %s days gives a mastered count of %s', async (days, mastered) => {
    expect(masteredCount([await reviewedAfter(days * DAY)])).toBe(mastered);
  });
});
