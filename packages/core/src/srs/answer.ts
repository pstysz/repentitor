import type { ReviewLogRecord } from '../log/record.ts';
import { autoRemoveHard } from './hard.ts';
import type { Outcome } from './outcome.ts';
import { review } from './review.ts';
import type { Scheduler } from './scheduler.ts';
import { type EntryState, newEntry } from './state.ts';

type AnswerTarget = { readonly key: string; readonly state: EntryState | null; readonly reviewId: string };

type AnswerInput = {
  readonly targets: readonly [own: AnswerTarget, ...linked: AnswerTarget[]];
  readonly outcome: Outcome;
  readonly now: number;
  readonly ms: number;
};

type AnswerResult = {
  readonly states: Readonly<Record<string, EntryState>>;
  readonly records: Readonly<Record<string, ReviewLogRecord>>;
};

type OverrideTarget = {
  readonly key: string;
  readonly before: EntryState | null;
  readonly hard: EntryState['hard'];
  readonly corrects: string;
  readonly reviewId: string;
};

type OverrideInput = {
  readonly targets: readonly [own: OverrideTarget, ...linked: OverrideTarget[]];
  readonly answeredAt: number;
  readonly ms: number;
};

type Reviewed = { readonly key: string; readonly state: EntryState | null; readonly reviewId: string; readonly fix: string | null };

const reviewTargets = (scheduler: Scheduler, targets: readonly Reviewed[], outcome: Outcome, now: number, ms: number): AnswerResult => {
  const keys = new Set<string>();
  for (const { key } of targets) {
    if (keys.has(key)) throw new Error(`${key}: two targets share this key`);
    keys.add(key);
  }
  const at = Math.max(now, ...targets.map(({ state }) => state?.lastReviewAt ?? now));
  const states: Record<string, EntryState> = {};
  const records: Record<string, ReviewLogRecord> = {};
  targets.forEach(({ key, state, reviewId, fix }, i) => {
    const reviewed = review(scheduler, key, state ?? newEntry(scheduler, key, at), outcome, at);
    states[key] = i === 0 ? autoRemoveHard(reviewed.state, at) : reviewed.state;
    records[reviewId] = { ...reviewed.record, ms, fix };
  });
  return { states, records };
};

export const reviewAnswer = (scheduler: Scheduler, { targets, outcome, now, ms }: AnswerInput): AnswerResult =>
  reviewTargets(
    scheduler,
    targets.map(({ key, state, reviewId }) => ({ key, state, reviewId, fix: null })),
    outcome,
    now,
    ms,
  );

export const overrideAnswer = (scheduler: Scheduler, { targets, answeredAt, ms }: OverrideInput): AnswerResult =>
  reviewTargets(
    scheduler,
    targets.map(({ key, before, hard, reviewId, corrects }) => ({
      key,
      state: { ...(before ?? newEntry(scheduler, key, answeredAt)), hard },
      reviewId,
      fix: corrects,
    })),
    'alt',
    answeredAt,
    ms,
  );
