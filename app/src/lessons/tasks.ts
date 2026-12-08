import { exerciseKey, itemKey, ownKey } from '@repentitor/core/entry/key';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { trainable } from '../learner/apply.ts';

export type Task = {
  key: string;
  type: 'correction' | 'vocab' | 'exercise' | 'own';
  title: string;
  native?: string;
  nativeTitle?: true;
};

export type LessonTask = Task & { lesson: LessonDoc; type: 'correction' | 'vocab' | 'exercise' };

export const tasksOf = (lesson: LessonDoc): LessonTask[] => [
  ...lesson.items.map((item) =>
    item.kind === 'vocab'
      ? { key: itemKey(lesson.id, item.id), lesson, type: 'vocab' as const, title: item.en, native: item.native }
      : { key: itemKey(lesson.id, item.id), lesson, type: 'correction' as const, title: item.full },
  ),
  ...lesson.exercises.map((exercise) => ({
    key: exerciseKey(lesson.id, exercise.id),
    lesson,
    type: 'exercise' as const,
    title: exercise.type === 'translate' ? exercise.native : exercise.sentence,
    ...(exercise.type === 'translate' && { nativeTitle: true as const }),
  })),
];

export const ownTasksOf = (pages: Record<string, WordPage>): Task[] =>
  Object.values(pages).flatMap((page) =>
    Object.entries(page.words ?? {}).flatMap(([id, word]) =>
      trainable(word) ? [{ key: ownKey(id), type: 'own' as const, title: word.en, native: word.native }] : [],
    ),
  );
