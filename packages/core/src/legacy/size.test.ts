import { expect, test } from 'vitest';
import fixture from '../../../../seed/legacy-review-state.json' with { type: 'json' };
import { createScheduler, importLegacyEntry } from '../index.ts';
import { review } from '../srs/review.ts';
import type { LegacyHard, LegacySrs } from './map.ts';

const srsMap: Record<string, LegacySrs> = fixture.srs;
const hardMap: Record<string, LegacyHard | undefined> = fixture.hard;

const ADR_ENTRY_BYTES = 440;
const FULL_ENTRY = 'H01:ex:H01-e02';

const encoder = new TextEncoder();

const firestoreSize = (value: unknown): number => {
  if (typeof value === 'string') return encoder.encode(value).length + 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'boolean' || value === null) return 1;
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + firestoreSize(item), 0);
  return Object.entries(value as Record<string, unknown>).reduce((sum, [key, item]) => sum + firestoreSize(key) + firestoreSize(item), 0);
};

test('the largest mapped entry fits the ADR 0007 entry size', async () => {
  const scheduler = await createScheduler();
  const sizes: Record<string, number> = {};
  for (const [key, legacy] of Object.entries(srsMap)) {
    const { state } = importLegacyEntry(scheduler, key, legacy, hardMap[key] ?? null);
    const { state: reviewed } = review(scheduler, state, 'wrong', state.dueAt);
    const itemId = key.slice(key.lastIndexOf(':') + 1);
    sizes[key] = firestoreSize({ [itemId]: reviewed });
  }
  const largest = Math.max(...Object.values(sizes));
  console.info(`largest entry: ${largest} bytes`);
  expect(sizes[FULL_ENTRY]).toBe(largest);
  expect(largest).toBeLessThanOrEqual(ADR_ENTRY_BYTES);
});
