import type { RatedOutcome } from '../srs/outcome.ts';
import type { ReviewCore } from '../srs/review.ts';

export type SkipCore = { readonly k: string; readonly t: number; readonly g: null; readonly o: 'skip' };

export type ReviewLogRecord = (ReviewCore | SkipCore) & { readonly ms: number | null; readonly fix: string | null };

export type RatedRecord = Extract<ReviewLogRecord, { readonly o: RatedOutcome }>;

export const liveRecords = (log: Readonly<Record<string, ReviewLogRecord>>): Record<string, ReviewLogRecord> => {
  const corrected = new Set(Object.values(log).map((record) => record.fix));
  return Object.fromEntries(Object.entries(log).filter(([reviewId]) => !corrected.has(reviewId)));
};
