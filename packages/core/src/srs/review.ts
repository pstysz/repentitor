import { type LogRating, type Outcome, ratingOf } from './outcome.ts';
import type { Scheduler } from './scheduler.ts';
import { type EntryState, fromCard, toCard } from './state.ts';

const RECENT_LIMIT = 8;
const HARD_MAX_DAYS = 7;
const DAY = 86_400_000;

export type ReviewCore = { readonly k: string; readonly t: number; readonly g: LogRating; readonly o: Outcome };

export const review = (scheduler: Scheduler, state: EntryState, outcome: Outcome, now: number): { state: EntryState; record: ReviewCore } => {
  const g = ratingOf(outcome);
  const { card } = scheduler.review({ card: toCard(state), grade: g, now: new Date(now) });
  const capAt = now + HARD_MAX_DAYS * DAY;
  if (state.hard?.state === 'hard' && card.dueAt.getTime() > capAt) {
    card.dueAt = new Date(capAt);
    card.scheduledDays = HARD_MAX_DAYS;
  }
  return {
    state: fromCard(card, {
      v: state.v,
      recent: [...state.recent, { t: now, o: outcome }].slice(-RECENT_LIMIT),
      hard: state.hard,
    }),
    record: { k: state.cardId, t: now, g, o: outcome },
  };
};
