import { ownKey } from '@repentitor/core/entry/key';
import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { withoutRemoved } from '@repentitor/core/session/removed';
import { categoryOf } from '@repentitor/core/stats/day';
import type { Word } from '@repentitor/core/store/words';
import { removedKeysOf, trainable } from '../learner/apply.ts';
import type { LearnerData } from '../learner/port.ts';

const ownCard = (id: string, word: Word): SessionCard => {
  const key = ownKey(id);
  return {
    key,
    type: 'vocab',
    prompt: word.native,
    cue: null,
    answer: word.en,
    target: { accept: [word.en, ...word.accept], alt: [], strictPunct: false, strictSpelling: false },
    options: null,
    reveal: word.example.trim() === '' ? null : word.example,
    explain: word.note,
    linkedKey: null,
    category: categoryOf(key, 'vocab'),
  };
};

export const cardsOf = (data: LearnerData): SessionCard[] => {
  const byKey = new Map<string, SessionCard>();
  for (const lesson of Object.values(data.lessons)) for (const card of lessonCards(lesson)) byKey.set(card.key, card);
  const own = Object.values(data.words).flatMap((page) =>
    Object.entries(page.words ?? {}).flatMap(([id, word]) => (trainable(word) ? [ownCard(id, word)] : [])),
  );
  return [...withoutRemoved([...byKey.values()], removedKeysOf(data)), ...own];
};
