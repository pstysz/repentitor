import type { ReviewCore } from '../srs/review.ts';

export type ReviewLogRecord = ReviewCore & { readonly ms: number | null; readonly fix: string | null };

export const liveRecords = (log: Readonly<Record<string, ReviewLogRecord>>): Record<string, ReviewLogRecord> => {
  const corrected = new Set(Object.values(log).map((record) => record.fix));
  return Object.fromEntries(Object.entries(log).filter(([reviewId]) => !corrected.has(reviewId)));
};
