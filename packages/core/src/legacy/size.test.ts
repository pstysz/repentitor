import { expect, test } from 'vitest';
import fixture from '../../../../seed/legacy-review-state.json' with { type: 'json' };
import { placeOf } from '../entry/key.ts';
import { createScheduler, importLegacyEntry } from '../index.ts';
import type { Outcome } from '../srs/outcome.ts';
import { review } from '../srs/review.ts';
import type { Scheduler } from '../srs/scheduler.ts';
import type { LegacyHard, LegacySrs } from './map.ts';

const srsMap: Record<string, LegacySrs> = fixture.srs;
const hardMap: Record<string, LegacyHard | undefined> = fixture.hard;

const ENTRY_BYTES_BOUND = 450;
const FULL_ENTRY = 'H01:ex:H01-e02';
const LONG_ID_ENTRY = `H01:ex:${'e'.repeat(32)}`;

const encoder = new TextEncoder();

const firestoreSize = (value: unknown): number => {
  if (typeof value === 'string') return encoder.encode(value).length + 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'boolean' || value === null) return 1;
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + firestoreSize(item), 0);
  return Object.entries(value as Record<string, unknown>).reduce((sum, [key, item]) => sum + firestoreSize(key) + firestoreSize(item), 0);
};

const reviewedEntry = (scheduler: Scheduler, key: string, legacy: LegacySrs, hard: LegacyHard | null, outcome: Outcome): number => {
  const { state } = importLegacyEntry(scheduler, key, legacy, hard);
  const { state: reviewed } = review(scheduler, key, state, outcome, state.dueAt);
  return firestoreSize({ [placeOf(key).id]: reviewed });
};

test('every mapped entry fits the entry size bound', async () => {
  const scheduler = await createScheduler();
  for (const [key, legacy] of Object.entries(srsMap)) {
    expect(reviewedEntry(scheduler, key, legacy, hardMap[key] ?? null, 'wrong'), key).toBeLessThanOrEqual(ENTRY_BYTES_BOUND);
  }
});

test.each([FULL_ENTRY, LONG_ID_ENTRY])('the worst realistic entry fits the entry size bound: %s', async (key) => {
  const scheduler = await createScheduler();
  const legacy = srsMap[FULL_ENTRY];
  if (legacy === undefined) throw new Error(`missing fixture entry ${FULL_ENTRY}`);
  const history = Array.from({ length: 8 }, (_, i) => ({ t: 1790136000000 + i, o: 'correct' }));
  const worst = reviewedEntry(scheduler, key, { ...legacy, history }, hardMap[FULL_ENTRY] ?? null, 'correct');
  console.info(`worst case entry: ${worst} bytes`);
  expect(worst).toBeLessThanOrEqual(ENTRY_BYTES_BOUND);
});
