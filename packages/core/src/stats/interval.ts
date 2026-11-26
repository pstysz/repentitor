import type { EntryState } from '../srs/state.ts';
import { DAY } from '../srs/time.ts';

export const EDGES = [1, 3, 7, 16, 35, 90];
const MASTERED_BUCKET = 3;

export type Buckets = readonly [number, number, number, number, number, number, number];

export const intervalBucket = (state: EntryState | null): number => {
  if (state === null || state.lastReviewAt === null) return 0;
  const days = Math.round((state.dueAt - state.lastReviewAt) / DAY);
  return EDGES.filter((edge) => edge <= days).length;
};

export const intervalHistogram = (states: readonly (EntryState | null)[]): Buckets => {
  const bucketOfEach = states.map(intervalBucket);
  return [0, 1, 2, 3, 4, 5, 6].map((bucket) => bucketOfEach.filter((each) => each === bucket).length) as unknown as Buckets;
};

export const masteredCount = (states: readonly (EntryState | null)[]): number =>
  states.filter((state) => intervalBucket(state) >= MASTERED_BUCKET).length;
