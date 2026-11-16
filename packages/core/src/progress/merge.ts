import type { ReviewLogRecord } from '../log/record.ts';
import type { EntryState } from '../srs/state.ts';
import type { Category, DayCounters } from '../stats/day.ts';
import type { StoredDay } from '../stats/flush.ts';

export type ProgressCopy = {
  readonly entries: Readonly<Record<string, EntryState>>;
  readonly log: Readonly<Record<string, ReviewLogRecord>>;
  readonly days: Readonly<Record<string, StoredDay>>;
};

const reviewedAt = (state: EntryState): number => state.lastReviewAt ?? Number.NEGATIVE_INFINITY;

const mergeEntries = (live: ProgressCopy['entries'], recovered: ProgressCopy['entries']): ProgressCopy['entries'] => {
  const merged = { ...live };
  for (const [key, state] of Object.entries(recovered)) {
    const current = merged[key];
    if (current === undefined || reviewedAt(state) > reviewedAt(current)) merged[key] = state;
  }
  return merged;
};

const mergeCategories = (live: DayCounters['cat'], recovered: DayCounters['cat']): DayCounters['cat'] => {
  const categories = new Set([...Object.keys(live), ...Object.keys(recovered)]) as Set<Category>;
  return Object.fromEntries(
    [...categories].map((category) => [
      category,
      {
        n: Math.max(live[category]?.n ?? 0, recovered[category]?.n ?? 0),
        ok: Math.max(live[category]?.ok ?? 0, recovered[category]?.ok ?? 0),
      },
    ]),
  );
};

const mergeDay = (live: StoredDay, recovered: StoredDay): StoredDay => {
  const buckets = live.buckets ?? recovered.buckets;
  return {
    n: Math.max(live.n, recovered.n),
    ok: Math.max(live.ok, recovered.ok),
    typo: Math.max(live.typo, recovered.typo),
    wrong: Math.max(live.wrong, recovered.wrong),
    hint: Math.max(live.hint, recovered.hint),
    ms: Math.max(live.ms, recovered.ms),
    cat: mergeCategories(live.cat, recovered.cat),
    ...(buckets === undefined ? {} : { buckets }),
  };
};

const mergeDays = (live: ProgressCopy['days'], recovered: ProgressCopy['days']): ProgressCopy['days'] => {
  const merged = { ...live };
  for (const [key, day] of Object.entries(recovered)) {
    const current = merged[key];
    merged[key] = current === undefined ? day : mergeDay(current, day);
  }
  return merged;
};

export const mergeProgress = (live: ProgressCopy, recovered: ProgressCopy): ProgressCopy => ({
  entries: mergeEntries(live.entries, recovered.entries),
  log: { ...live.log, ...recovered.log, ...live.log },
  days: mergeDays(live.days, recovered.days),
});
