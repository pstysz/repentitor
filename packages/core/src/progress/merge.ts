import type { ReviewLogRecord } from '../log/record.ts';
import type { EntryState } from '../srs/state.ts';
import { emptyCounters } from '../stats/day.ts';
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

const mergeDay = (live: StoredDay, recovered: StoredDay): StoredDay => {
  const chosen = (recovered.n ?? 0) > (live.n ?? 0) ? recovered : live;
  const telemetry = chosen.telemetry ?? live.telemetry;
  return { ...emptyCounters(), ...chosen, ...(telemetry === undefined ? {} : { telemetry }) };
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
  log: { ...recovered.log, ...live.log },
  days: mergeDays(live.days, recovered.days),
});
