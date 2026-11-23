import { type DefaultSchedulerCard, State } from 'ts-fsrs';
import type { RatedOutcome } from './outcome.ts';
import { firstRatings, type Scheduler } from './scheduler.ts';

const ENTRY_VERSION = 1;
const DIFFICULTY_MIN = 1;
const DIFFICULTY_MAX = 10;
const MIN_ANSWERS_FOR_ERROR_RATE = 3;

type RecentAnswer = { readonly t: number; readonly o: RatedOutcome };

type HardFlag = { readonly state: 'hard' | 'off'; readonly at: number; readonly auto: boolean };

type Card = DefaultSchedulerCard<'FSRS-7'>;

export type EntryState = {
  state: 0 | 1 | 2 | 3;
  scheduleStatus: 'new' | 'learning' | 'review';
  stability: number;
  stabilityFast: number;
  difficulty: number;
  dueAt: number;
  lastReviewAt: number | null;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  v: typeof ENTRY_VERSION;
  recent: readonly RecentAnswer[];
  hard: HardFlag | null;
};

export const fromCard = (card: Card, rest: Pick<EntryState, 'v' | 'recent' | 'hard'>): EntryState => ({
  state: card.state,
  scheduleStatus: card.scheduleStatus,
  stability: card.stability,
  stabilityFast: card.stabilityFast,
  difficulty: card.difficulty,
  dueAt: card.dueAt.getTime(),
  lastReviewAt: card.lastReviewAt === null ? null : card.lastReviewAt.getTime(),
  reps: card.reps,
  lapses: card.lapses,
  scheduledDays: card.scheduledDays,
  learningStep: card.learningStep,
  v: rest.v,
  recent: rest.recent,
  hard: rest.hard,
});

export const toCard = (key: string, state: EntryState): Card => ({
  cardId: key,
  state: state.state,
  scheduleStatus: state.scheduleStatus,
  stability: state.stability,
  stabilityFast: state.stabilityFast,
  difficulty: state.difficulty,
  dueAt: new Date(state.dueAt),
  lastReviewAt: state.lastReviewAt === null ? null : new Date(state.lastReviewAt),
  reps: state.reps,
  lapses: state.lapses,
  scheduledDays: state.scheduledDays,
  learningStep: state.learningStep,
});

export const newEntry = (scheduler: Scheduler, key: string, now: number): EntryState =>
  fromCard(scheduler.newCard({ now: new Date(now), cardId: key }), { v: ENTRY_VERSION, recent: [], hard: null });

type Answers = {
  readonly dueAt: number;
  readonly lastReviewAt: number;
  readonly intervalDays: number;
  readonly reps: number;
  readonly lapses: number;
};

export const answeredEntry = (scheduler: Scheduler, key: string, answers: Answers, rest: Pick<EntryState, 'recent' | 'hard'>): EntryState => {
  const first = firstRatings(scheduler);
  const relearning = answers.intervalDays === 0;
  const stability = relearning ? first.againStability : answers.intervalDays;
  return {
    ...newEntry(scheduler, key, answers.dueAt),
    state: relearning ? State.Relearning : State.Review,
    scheduleStatus: relearning ? 'learning' : 'review',
    stability,
    stabilityFast: relearning ? first.againStabilityFast : first.goodFastRatio * stability,
    difficulty:
      answers.reps < MIN_ANSWERS_FOR_ERROR_RATE
        ? first.goodDifficulty
        : DIFFICULTY_MIN + ((DIFFICULTY_MAX - DIFFICULTY_MIN) * answers.lapses) / answers.reps,
    scheduledDays: answers.intervalDays,
    lastReviewAt: answers.lastReviewAt,
    reps: answers.reps,
    lapses: answers.lapses,
    recent: rest.recent,
    hard: rest.hard,
  };
};
