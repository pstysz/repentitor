import type { DefaultSchedulerCard } from 'ts-fsrs';
import type { Outcome } from './outcome.ts';
import type { Scheduler } from './scheduler.ts';

const ENTRY_VERSION = 1;

type RecentAnswer = { readonly t: number; readonly o: Outcome };

type HardFlag = { readonly state: 'hard' | 'off'; readonly at: number; readonly auto: boolean };

type Card = DefaultSchedulerCard<'FSRS-7'>;

type EpochMs<T> = T extends Date ? number : T;

export type EntryState = { [Key in keyof Card]: Key extends 'cardId' ? string : EpochMs<Card[Key]> } & {
  v: typeof ENTRY_VERSION;
  recent: readonly RecentAnswer[];
  hard: HardFlag | null;
};

export const fromCard = (card: Card, rest: Pick<EntryState, 'v' | 'recent' | 'hard'>): EntryState => ({
  ...card,
  cardId: String(card.cardId),
  dueAt: card.dueAt.getTime(),
  lastReviewAt: card.lastReviewAt === null ? null : card.lastReviewAt.getTime(),
  ...rest,
});

export const toCard = (state: EntryState): Card => ({
  ...state,
  dueAt: new Date(state.dueAt),
  lastReviewAt: state.lastReviewAt === null ? null : new Date(state.lastReviewAt),
});

export const newEntry = (scheduler: Scheduler, key: string, now: number): EntryState =>
  fromCard(scheduler.newCard({ now: new Date(now), cardId: key }), { v: ENTRY_VERSION, recent: [], hard: null });
