import { ownKey, parseKey } from '@repentitor/core/entry/key';
import { lessonCards, type SessionCard, wordCount } from '@repentitor/core/session/card';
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

const MAX_SENTENCE_ENTRIES = 8;

export type GeneratedCard = SessionCard & { readonly generated: true };

export type SentenceEntry = { readonly key: string; readonly prompt: string; readonly answer: string; readonly note: string };

export type SentenceItem = {
  readonly key: string;
  readonly sentence: string;
  readonly answer: string;
  readonly accept: readonly string[];
  readonly native: string;
  readonly explain: string;
};

export const isGenerated = (card: SessionCard): card is GeneratedCard => 'generated' in card;

const isLessonExercise = (card: SessionCard): boolean => !isGenerated(card) && parseKey(card.key).kind === 'exercise';

export const shownCue = (card: SessionCard): string | null => (card.cue && (!isLessonExercise(card) || card.type === 'gap') ? card.cue : null);

export const gapWords = (card: SessionCard): number => (card.type === 'cloze' || card.type === 'gap' ? wordCount(card.answer) : 1);

export const newSentenceEntries = (marked: readonly string[], cards: readonly SessionCard[]): SentenceEntry[] => {
  const byKey = new Map(cards.map((card) => [card.key, card]));
  return marked
    .flatMap((key) => {
      const card = byKey.get(key);
      return card === undefined ? [] : [card];
    })
    .slice(0, MAX_SENTENCE_ENTRIES)
    .map((card) => ({
      key: card.key,
      prompt: card.cue && !isLessonExercise(card) ? card.cue : card.prompt,
      answer: card.answer,
      note: card.explain,
    }));
};

export const generatedCards = (items: readonly SentenceItem[], sources: ReadonlyMap<string, SessionCard>): GeneratedCard[] => {
  const built = new Map<string, GeneratedCard>();
  for (const item of items) {
    const source = sources.get(item.key);
    if (source === undefined || built.has(item.key)) continue;
    built.set(item.key, {
      key: source.key,
      type: 'gap',
      prompt: item.sentence,
      cue: item.native,
      answer: item.answer,
      target: { accept: [item.answer, ...item.accept], alt: [], strictPunct: false, strictSpelling: false },
      options: null,
      reveal: null,
      explain: item.explain,
      linkedKey: null,
      category: source.category,
      generated: true,
    });
  }
  return [...built.values()];
};
