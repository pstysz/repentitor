import { parseKey } from '../entry/key.ts';
import type { EntryState } from '../srs/state.ts';
import type { SessionCard } from './card.ts';

export const REVIEW_LIMIT = 25;
export const RANDOM_LIMIT = 20;

export type States = Readonly<Record<string, EntryState>>;
export type LessonPart = 'corrections' | 'vocabulary' | 'exercises' | 'all';

export const isNew = (state: EntryState | null): boolean => state === null || state.lastReviewAt === null;

export const isDue = (state: EntryState | null, now: number): boolean => state !== null && !isNew(state) && state.dueAt <= now;

const isItem = (card: SessionCard): boolean => parseKey(card.key).kind === 'item';

const isExercise = (card: SessionCard): boolean => parseKey(card.key).kind === 'exercise';

export const shuffled = <T>(items: readonly T[], random: () => number): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
};

export const reviewSet = (cards: readonly SessionCard[], states: States, now: number, random: () => number): SessionCard[] => {
  const entries = cards.filter((card) => !isExercise(card));
  const due = shuffled(
    entries.filter((card) => isDue(states[card.key] ?? null, now)),
    random,
  );
  const fresh = shuffled(
    entries.filter((card) => isNew(states[card.key] ?? null)),
    random,
  );
  return [...due, ...fresh].slice(0, REVIEW_LIMIT);
};

export const randomSet = (cards: readonly SessionCard[], random: () => number): SessionCard[] =>
  shuffled(
    cards.filter((card) => !isExercise(card)),
    random,
  ).slice(0, RANDOM_LIMIT);

const vocabulary = (cards: readonly SessionCard[], random: () => number): SessionCard[] =>
  shuffled(
    cards.filter((card) => card.type === 'vocab'),
    random,
  );

const corrections = (cards: readonly SessionCard[], random: () => number): SessionCard[] =>
  shuffled(
    cards.filter((card) => isItem(card) && (card.type === 'cloze' || card.type === 'fix')),
    random,
  );

export const ownSet = (cards: readonly SessionCard[], random: () => number): SessionCard[] =>
  shuffled(
    cards.filter((card) => parseKey(card.key).kind === 'own'),
    random,
  );

export const hardSet = (cards: readonly SessionCard[], states: States, random: () => number): SessionCard[] =>
  shuffled(
    cards.filter((card) => states[card.key]?.hard?.state === 'hard'),
    random,
  );

const exercises = (cards: readonly SessionCard[]): SessionCard[] => cards.filter(isExercise);

export const lessonSet = (cards: readonly SessionCard[], part: LessonPart, random: () => number): SessionCard[] => {
  if (part === 'vocabulary') return vocabulary(cards, random);
  if (part === 'corrections') return corrections(cards, random);
  if (part === 'exercises') return exercises(cards);
  return [...vocabulary(cards, random), ...corrections(cards, random), ...exercises(cards)];
};
