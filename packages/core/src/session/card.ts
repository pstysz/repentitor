import { type CheckTarget, checkAnswer, type Verdict } from '../answer/check.ts';
import { exerciseKey, itemKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import { type Category, categoryOf } from '../stats/day.ts';
import type { CardType } from './mix.ts';

export type SessionCard = {
  readonly key: string;
  readonly type: CardType;
  readonly prompt: string;
  readonly cue: string | null;
  readonly cueIsMeaning?: boolean;
  readonly answer: string;
  readonly target: CheckTarget;
  readonly options: readonly string[] | null;
  readonly reveal: string | null;
  readonly explain: string;
  readonly linkedKey: string | null;
  readonly category: Category;
};

type Item = Lesson['items'][number];
type Exercise = Lesson['exercises'][number];

type Graded = {
  readonly accept?: readonly string[] | undefined;
  readonly alt?: readonly string[] | undefined;
  readonly strictPunct?: boolean | undefined;
  readonly strictSpelling?: boolean | undefined;
};

const targetOf = (entry: Graded, accept: readonly string[], strictSpelling: boolean): CheckTarget => ({
  accept,
  alt: entry.alt ?? [],
  strictPunct: entry.strictPunct ?? false,
  strictSpelling,
});

const itemCard = (lessonId: string, item: Item): SessionCard => {
  const key = itemKey(lessonId, item.id);
  const target = targetOf(item, item.accept, item.strictSpelling ?? false);
  const category = categoryOf(key, item.kind);
  if (item.kind === 'vocab') {
    return {
      key,
      type: 'vocab',
      prompt: item.native,
      cue: null,
      answer: item.en,
      target,
      options: null,
      reveal: item.context ?? null,
      explain: item.note,
      linkedKey: null,
      category,
    };
  }
  return {
    key,
    type: item.cloze === undefined ? 'fix' : 'cloze',
    prompt: item.cloze ?? (item.wrong as string),
    cue: item.native,
    answer: item.answer,
    target,
    options: null,
    reveal: item.full,
    explain: item.note,
    linkedKey: null,
    category,
  };
};

const exerciseCard = (lessonId: string, exercise: Exercise, items: readonly Item[]): SessionCard => {
  const key = exerciseKey(lessonId, exercise.id);
  const linked = exercise.type === 'gap' ? items.find((item) => item.kind === 'vocab' && item.id === exercise.itemId) : undefined;
  return {
    key,
    type: exercise.type,
    prompt: exercise.type === 'translate' ? exercise.native : exercise.sentence,
    cue: linked?.native ?? exercise.prompt,
    answer: exercise.answer,
    target: targetOf(exercise, exercise.accept ?? [exercise.answer], exercise.strictSpelling ?? false),
    options: exercise.type === 'choice' ? exercise.options : null,
    reveal: null,
    explain: exercise.explain,
    linkedKey: exercise.itemId === undefined ? null : itemKey(lessonId, exercise.itemId),
    category: categoryOf(key, undefined),
    ...(linked !== undefined && { cueIsMeaning: true }),
  };
};

export const lessonCards = (lesson: Lesson): SessionCard[] => [
  ...lesson.items.map((item) => itemCard(lesson.id, item)),
  ...lesson.exercises.map((exercise) => exerciseCard(lesson.id, exercise, lesson.items)),
];

export const wordCount = (text: string): number => Math.max(1, text.split(/\s+/).filter((word) => word !== '').length);

export const gradeCard = (card: SessionCard, input: string): Verdict =>
  card.options === null ? checkAnswer(input, card.target) : input === card.answer ? 'correct' : 'wrong';
