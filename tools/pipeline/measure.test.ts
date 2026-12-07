import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { checkInputSchema } from '@repentitor/pipeline/tasks/check';
import { explainInputSchema, profileSchema } from '@repentitor/pipeline/tasks/explain';
import { hintInputSchema } from '@repentitor/pipeline/tasks/hint';
import { type LevelLesson, pickLevelLessons } from '@repentitor/pipeline/tasks/level';
import { sentencesInputSchema } from '@repentitor/pipeline/tasks/sentences';
import { wordInputSchema } from '@repentitor/pipeline/tasks/word';
import { describe, expect, it } from 'vitest';

type Case = { id: string; input: unknown };

const casesOf = (taskClass: string): Case[] =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../../seed/cases', `${taskClass}.json`), 'utf8')) as Case[];

const schemas: Record<string, { safeParse: (value: unknown) => unknown }> = {
  hint: hintInputSchema,
  check: checkInputSchema,
  explain: explainInputSchema,
  word: wordInputSchema,
  sentences: sentencesInputSchema,
};

type LevelInput = { profile: unknown; lessons: LevelLesson[] };

const levelInput = (): LevelInput => {
  const [first] = casesOf('level');
  if (first === undefined) throw new Error('no level case');
  return first.input as LevelInput;
};

describe('measurement cases', () => {
  for (const [taskClass, schema] of Object.entries(schemas)) {
    it(`parses every ${taskClass} case with its input schema`, () => {
      const cases = casesOf(taskClass);
      expect(cases.length).toBeGreaterThan(0);
      for (const { id, input } of cases) expect(schema.safeParse(input), id).toMatchObject({ success: true });
    });
  }

  it('holds one hint case and one check case per card type', () => {
    for (const taskClass of ['hint', 'check']) {
      const types = casesOf(taskClass).map(({ input }) => (input as { card: { type: string } }).card.type);
      expect(types.sort()).toEqual(['cloze', 'fix', 'gap', 'translate', 'vocab']);
    }
  });

  it('covers the verdicts alt, typo and wrong in the check cases', () => {
    const verdicts = new Set(casesOf('check').map(({ input }) => (input as { card: { verdict: string } }).card.verdict));
    expect([...verdicts].sort()).toEqual(['alt', 'typo', 'wrong']);
  });

  it('covers a lesson entry and an own word, each with previous null and set', () => {
    const shapes = casesOf('explain').map(({ input }) => {
      const { target, previous } = input as { target: { page: string | null }; previous: unknown };
      return `${target.page === null ? 'lesson' : 'own'}:${previous === null ? 'null' : 'set'}`;
    });
    expect(shapes.sort()).toEqual(['lesson:null', 'lesson:set', 'own:null', 'own:set']);
  });

  it('holds a word case with only native set and one with fields filled', () => {
    const words = casesOf('word').map(
      ({ input }) => (input as { word: { native: string; en: string; example: string; note: string; accept: string[] } }).word,
    );
    expect(words).toHaveLength(2);
    expect(words.some(({ en, example, note, accept }) => en === '' && example === '' && note === '' && accept.length === 0)).toBe(true);
    expect(words.some(({ en, example, note, accept }) => en !== '' || example !== '' || note !== '' || accept.length > 0)).toBe(true);
  });

  it('holds a sentences case with 1 entry and one with 8 entries', () => {
    const sizes = casesOf('sentences').map(({ input }) => (input as { entries: unknown[] }).entries.length);
    expect(sizes.sort()).toEqual([1, 8]);
  });

  it('holds one level case that the profile schema and the lesson schema accept', () => {
    expect(casesOf('level')).toHaveLength(1);
    const { profile, lessons } = levelInput();
    expect(profileSchema.parse(profile)).toEqual({ nativeLanguage: 'pl', level: 'B1' });
    expect(lessons).toHaveLength(10);
    for (const lesson of lessons) expect(lessonSchema.safeParse(lesson), String(lesson.id)).toMatchObject({ success: true });
    expect(lessons.filter(({ kind }) => kind === 'lesson')).toHaveLength(5);
    expect(lessons.filter(({ kind }) => kind === 'homework')).toHaveLength(5);
    expect(new Set(lessons.map(({ id }) => id)).size).toBe(10);
    expect(new Set(lessons.map(({ order }) => order)).size).toBe(10);
  });

  it('lets pickLevelLessons return all 10 documents of the level case', () => {
    const picked = pickLevelLessons(levelInput().lessons, 5);
    expect(picked.lessons).toHaveLength(10);
    expect(picked.complete).toBe(true);
  });

  it('keeps case ids unique per class', () => {
    for (const taskClass of ['hint', 'check', 'explain', 'word', 'sentences', 'level']) {
      const ids = casesOf(taskClass).map(({ id }) => id);
      expect(new Set(ids).size, taskClass).toBe(ids.length);
    }
  });
});
