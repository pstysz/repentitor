import type { ReviewLogRecord } from '../log/record.ts';
import { autoRemoveHard } from './hard.ts';
import type { Outcome } from './outcome.ts';
import { review } from './review.ts';
import type { Scheduler } from './scheduler.ts';
import { type EntryState, newEntry } from './state.ts';

type AnswerTarget = { readonly key: string; readonly state: EntryState | null; readonly reviewId: string };

type AnswerInput = {
  readonly targets: readonly [AnswerTarget, ...AnswerTarget[]];
  readonly outcome: Outcome;
  readonly now: number;
  readonly ms: number;
};

type AnswerResult = {
  readonly states: Readonly<Record<string, EntryState>>;
  readonly records: Readonly<Record<string, ReviewLogRecord>>;
};

export const reviewAnswer = (scheduler: Scheduler, { targets, outcome, now, ms }: AnswerInput): AnswerResult => {
  const states: Record<string, EntryState> = {};
  const records: Record<string, ReviewLogRecord> = {};
  targets.forEach(({ key, state, reviewId }, i) => {
    const reviewed = review(scheduler, state ?? newEntry(scheduler, key, now), outcome, now);
    states[key] = i === 0 ? autoRemoveHard(reviewed.state, now) : reviewed.state;
    records[reviewId] = { ...reviewed.record, ms, fix: null };
  });
  return { states, records };
};
