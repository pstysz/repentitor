import { type LogRating, type RatedOutcome, ratingOf } from './outcome.ts';
import type { Scheduler } from './scheduler.ts';
import { type EntryState, fromCard, toCard } from './state.ts';
import { DAY } from './time.ts';

export const RECENT_LIMIT = 8;
const HARD_MAX_DAYS = 7;

export type ReviewCore = { readonly k: string; readonly t: number; readonly g: LogRating; readonly o: RatedOutcome };

export const review = (
  scheduler: Scheduler,
  key: string,
  state: EntryState,
  outcome: RatedOutcome,
  now: number,
): { state: EntryState; record: ReviewCore } => {
  const g = ratingOf(outcome);
  const t = Math.max(now, state.lastReviewAt ?? now);
  const { card } = scheduler.review({ card: toCard(key, state), grade: g, now: new Date(t) });
  const capAt = t + HARD_MAX_DAYS * DAY;
  if (state.hard?.state === 'hard' && card.dueAt.getTime() > capAt) {
    card.dueAt = new Date(capAt);
    card.scheduledDays = HARD_MAX_DAYS;
  }
  return {
    state: fromCard(card, {
      v: state.v,
      recent: [...state.recent, { t, o: outcome }].slice(-RECENT_LIMIT),
      hard: state.hard,
    }),
    record: { k: key, t, g, o: outcome },
  };
};
