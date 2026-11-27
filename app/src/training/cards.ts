import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { withoutRemoved } from '@repentitor/core/session/removed';
import { removedKeysOf } from '../learner/apply.ts';
import type { LearnerData } from '../learner/port.ts';

export const cardsOf = (data: LearnerData): SessionCard[] => {
  const byKey = new Map<string, SessionCard>();
  for (const lesson of Object.values(data.lessons)) for (const card of lessonCards(lesson)) byKey.set(card.key, card);
  return withoutRemoved([...byKey.values()], removedKeysOf(data));
};
