import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test } from 'vitest';
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import legacyExport from '../../seed/legacy-export.json' with { type: 'json' };
import { capitalPhrases, compareWithLegacy, countLesson, keptIds, type LessonLike, retention } from './quality.ts';

const section = `# Lesson 3
## WARM UP
She GO to work. → She GOES to work.
I think A LOT. Hi, I am here.
**I WENT**, then ŁÓDŹ.
I DIDN’T know. I DIDN’T know.`;

const vocab = (id: string, full?: string) => ({ id, kind: 'vocab', ...(full === undefined ? {} : { full }) });
const correction = (id: string, full: string) => ({ id, kind: 'correction', full });
const lessonOf = (items: LessonLike['items'], exercises: LessonLike['exercises'] = []): LessonLike => ({ items, exercises });

describe('capitalPhrases', () => {
  test('capitalPhrases skips headings and single capitals', () => {
    expect(capitalPhrases(section)).toStrictEqual(['GO', 'GOES', 'A LOT', 'I WENT', 'ŁÓDŹ', 'I DIDN’T', 'I DIDN’T']);
  });

  test('capitalPhrases skips headings inside a list', () => {
    expect(capitalPhrases('# Lesson 3\n- ## WARM UP\n  - # GRAMMAR FOCUS\n- She GOES home\nok')).toStrictEqual(['GOES']);
  });
});

describe('countLesson', () => {
  test('countLesson counts items, corrections and exercises', () => {
    const lesson = lessonOf([vocab('v1'), vocab('v2'), correction('c1', 'x'), correction('c2', 'y')], [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }]);
    expect(countLesson(section, lesson)).toStrictEqual({ items: 4, corrections: 2, exercises: 3, capitals: { reached: 0, total: 7 } });
  });

  test('countLesson reaches a phrase found in a correction full', () => {
    const lesson = lessonOf([correction('c1', 'She GOES to work.'), correction('c2', "I DIDN'T know.")]);
    expect(countLesson(section, lesson).capitals).toStrictEqual({ reached: 3, total: 7 });
  });

  test('countLesson reaches a phrase in closing quotes', () => {
    expect(countLesson('He said ‘I GO’ → ‘I WENT’.', lessonOf([correction('c1', 'He said I WENT.')])).capitals).toStrictEqual({
      reached: 1,
      total: 2,
    });
  });

  test('countLesson does not reach a phrase inside a longer word', () => {
    const lesson = lessonOf([correction('c1', 'She GOES to work.')]);
    expect(countLesson(section, lesson).capitals).toStrictEqual({ reached: 1, total: 7 });
  });

  test('countLesson is case-sensitive', () => {
    const lesson = lessonOf([correction('c1', 'She goes to work.')]);
    expect(countLesson(section, lesson).capitals.reached).toBe(0);
  });

  test('countLesson ignores full on vocab items', () => {
    const lesson = lessonOf([vocab('v1', 'She GOES to work.')]);
    expect(countLesson(section, lesson).capitals.reached).toBe(0);
  });

  test('countLesson gives zeros for an empty lesson', () => {
    expect(countLesson(section, lessonOf([]))).toStrictEqual({ items: 0, corrections: 0, exercises: 0, capitals: { reached: 0, total: 7 } });
  });
});

describe('compareWithLegacy', () => {
  test('compareWithLegacy counts both lessons on the same text', () => {
    const legacy = legacyExport.lessons.find((lesson) => lesson.id === 'L01') as LessonLike;
    const candidate = lessonSchema.parse(lessonSeed);
    expect(compareWithLegacy(section, candidate, legacy)).toStrictEqual({
      candidate: countLesson(section, candidate),
      legacy: countLesson(section, legacy),
    });
  });
});

describe('keptIds', () => {
  test('keptIds counts candidate ids found in the previous lesson', () => {
    const previous = lessonOf([vocab('a'), vocab('b'), vocab('c')], [{ id: 'x' }, { id: 'y' }]);
    const candidate = lessonOf([vocab('a'), vocab('c'), vocab('d')], [{ id: 'y' }]);
    expect(keptIds(previous, candidate)).toStrictEqual({ items: { kept: 2, previous: 3 }, exercises: { kept: 1, previous: 2 } });
  });
});

describe('retention', () => {
  const base = lessonSchema.parse(lessonSeed);
  const [vocabItem, correctionItem] = base.items as [Lesson['items'][number], Lesson['items'][number]];
  const [gapExercise, choiceExercise] = base.exercises as [Lesson['exercises'][number], Lesson['exercises'][number]];
  const reworded = { ...correctionItem, id: 'L01-c01', full: 'She WORKS in a shop.', answer: 'works in a shop' } as Lesson['items'][number];
  const lessonWith = (items: Lesson['items'], exercises: Lesson['exercises']): Lesson => ({ ...base, items, exercises });

  test('retention counts same, renamed and reused entries by content', () => {
    const previous = lessonWith([vocabItem, correctionItem], [gapExercise, choiceExercise]);
    const next = lessonWith(
      [
        { ...vocabItem, id: 'L01-v09' },
        { ...reworded, id: 'L01-c01' },
      ],
      [gapExercise],
    );
    expect(retention(previous, next)).toStrictEqual({
      items: { previous: 2, same: 0, renamed: 1, reused: 1, gone: 1 },
      exercises: { previous: 2, same: 1, renamed: 0, reused: 0, gone: 1 },
    });
  });

  test('retention counts an unchanged lesson as all same', () => {
    const lesson = lessonWith([vocabItem, correctionItem], [gapExercise]);
    expect(retention(lesson, lesson)).toStrictEqual({
      items: { previous: 2, same: 2, renamed: 0, reused: 0, gone: 0 },
      exercises: { previous: 1, same: 1, renamed: 0, reused: 0, gone: 0 },
    });
  });
});
