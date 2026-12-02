import { parseKey } from '@repentitor/core/entry/key';
import type { SessionCard } from '@repentitor/core/session/card';
import { buildMix, type MixCard } from '@repentitor/core/session/mix';
import { statesOf } from '../learner/apply.ts';
import type { LearnerData } from '../learner/port.ts';
import { cardsOf } from './cards.ts';

export const quickCards = (data: LearnerData, minutes: 5 | 10 | 15, now: number, random: () => number, modelGrading: boolean): SessionCard[] => {
  const all = cardsOf(data);
  const byKey = new Map(all.map((card) => [card.key, card]));
  const states = statesOf(data);
  const mixCards = all.map((card): MixCard => ({ key: card.key, type: card.type, state: states[card.key] ?? null }));
  const isExercise = (card: MixCard) => parseKey(card.key).kind === 'exercise';
  const mix = buildMix(
    { items: mixCards.filter((card) => !isExercise(card)), exercises: mixCards.filter(isExercise), minutes, now, modelGrading },
    random,
  );
  return mix.cards.map((card) => byKey.get(card.key) as SessionCard);
};
