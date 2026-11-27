import { dayKey } from '@repentitor/core/stats/flush';
import type { entryStateSchema } from '@repentitor/core/store/entry';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { z } from 'zod';

type EntryState = z.infer<typeof entryStateSchema>;

export const sortedLessons = (lessons: Record<string, LessonDoc>): LessonDoc[] => Object.values(lessons).sort((a, b) => b.order - a.order);

export const matchesLesson = (lesson: LessonDoc, query: string): boolean => {
  const needle = query.trim().toLocaleLowerCase();
  const texts = [
    lesson.id,
    lesson.title,
    lesson.topic,
    ...lesson.items.flatMap((item) => [item.native, item.kind === 'vocab' ? item.en : item.full]),
  ];
  return texts.some((text) => text.toLocaleLowerCase().includes(needle));
};

export const formatLessonDate = (date: string, approx: boolean, language: string): string => {
  const text = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  return approx ? `~${text}` : text;
};

export const formatRemovalDate = (at: number, timeZone: string, language: string): string => formatLessonDate(dayKey(at, timeZone), false, language);

export const lastResult = (entry: Pick<EntryState, 'recent'> | undefined): 'wrong' | 'done' | null => {
  const last = entry?.recent.at(-1);
  if (last === undefined) return null;
  return last.o === 'wrong' ? 'wrong' : 'done';
};
