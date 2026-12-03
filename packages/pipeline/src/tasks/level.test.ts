import { readFileSync } from 'node:fs';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from '../request.ts';
import {
  type LevelLesson,
  levelInputLessons,
  levelInputSchema,
  levelJsonSchema,
  levelRequest,
  levelSuggestionSchema,
  pickLevelLessons,
} from './level.ts';

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

describe('levelSuggestionSchema', () => {
  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(levelJsonSchema)).toEqual([]);
  });

  test('the level property holds only a type and an enum', () => {
    const properties = levelJsonSchema.properties as Record<string, object>;
    expect(Object.keys(properties.level ?? {}).sort()).toEqual(['enum', 'type']);
  });

  test('it parses a level with a reason', () => {
    expect(levelSuggestionSchema.safeParse({ level: 'B2', reason: 'r' }).success).toBe(true);
  });

  test('it rejects a level outside CEFR', () => {
    expect(levelSuggestionSchema.safeParse({ level: 'B3', reason: 'r' }).success).toBe(false);
  });

  test('it rejects an extra key', () => {
    expect(levelSuggestionSchema.safeParse({ level: 'B2', reason: 'r', extra: 1 }).success).toBe(false);
  });
});

describe('levelInputSchema', () => {
  test('it parses an empty object', () => {
    expect(levelInputSchema.safeParse({}).success).toBe(true);
  });

  test.each([{ a: 1 }, null])('it rejects %j', (value) => {
    expect(levelInputSchema.safeParse(value).success).toBe(false);
  });
});

describe('levelInputLessons', () => {
  test('it reads the lesson count from docs/parameters.md', () => {
    const markdown = readFileSync(new URL('../../../../docs/parameters.md', import.meta.url), 'utf8');
    expect(levelInputLessons(markdown)).toBe(5);
  });

  test('it throws when the row has no digit count', () => {
    expect(() => levelInputLessons('| Level suggestion input | the five lessons | x |')).toThrow();
  });
});

describe('pickLevelLessons', () => {
  const doc = (id: string, order: number, extra: Record<string, unknown> = {}): LevelLesson => ({
    id,
    order,
    kind: id.startsWith('H') ? 'homework' : 'lesson',
    ...extra,
  });
  const ids = (lessons: Record<string, unknown>[]): unknown[] => lessons.map((lesson) => lesson.id);

  test('it keeps the 5 latest lessons with their homework, oldest first', () => {
    const docs = [
      doc('L07', 7),
      doc('H06', 6.5),
      doc('L06', 6),
      doc('L05', 5),
      doc('H04', 4.5),
      doc('L04', 4),
      doc('L03', 3),
      doc('H02', 2.5),
      doc('L02', 2),
      doc('L01', 1),
    ];
    const picked = pickLevelLessons(docs, 5);
    expect(ids(picked.lessons)).toEqual(['L03', 'L04', 'H04', 'L05', 'L06', 'H06', 'L07']);
    expect(picked.complete).toBe(true);
  });

  test('it skips a tombstone and does not count it', () => {
    const docs = [
      doc('L06', 6),
      doc('L05', 5, { deletedAt: 'gone' }),
      doc('H05', 4.5),
      doc('L04', 4),
      doc('L03', 3),
      doc('L02', 2),
      doc('L01', 1),
      doc('L00', 0),
    ];
    const picked = pickLevelLessons(docs, 5);
    expect(ids(picked.lessons)).toEqual(['L01', 'L02', 'L03', 'L04', 'H05', 'L06']);
    expect(picked.complete).toBe(true);
  });

  test('it reports an incomplete walk with fewer lessons than the count', () => {
    const picked = pickLevelLessons([doc('L02', 2), doc('H01', 1.5), doc('L01', 1), doc('H00', 0.5)], 5);
    expect(ids(picked.lessons)).toEqual(['H00', 'L01', 'H01', 'L02']);
    expect(picked.complete).toBe(false);
  });

  test('it keeps a single homework', () => {
    const picked = pickLevelLessons([doc('H00', 0.5)], 5);
    expect(ids(picked.lessons)).toEqual(['H00']);
    expect(picked.complete).toBe(false);
  });

  test('it drops the keys outside the lesson content', () => {
    const picked = pickLevelLessons([doc('L01', 1, { explanations: {}, promptVersion: 1, updatedAt: 'x', deletedAt: undefined, title: 't' })], 5);
    expect(Object.keys(picked.lessons[0] ?? {}).sort()).toEqual(['id', 'kind', 'order', 'title']);
  });
});

describe('levelRequest', () => {
  const profile = { nativeLanguage: 'pl', level: 'B1' as const };
  const lessons = [{ id: 'L01' }, { id: 'H01' }];
  const request = levelRequest('PROMPT', profile, lessons);

  test('the system holds the prompt and the profile', () => {
    expect(texts(request.system)).toEqual(['PROMPT', JSON.stringify(profile)]);
  });

  test('the user message holds one text per lesson', () => {
    expect(texts(request.messages[0]?.content)).toEqual(lessons.map((lesson) => `Lesson JSON:\n${JSON.stringify(lesson)}`));
  });
});

describe('level prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/level.md', import.meta.url), 'utf8'));

  test('it is version 1', () => {
    expect(prompt.version).toBe(1);
  });

  test('it keeps the rule of generated names of ADR 0011', () => {
    expect(prompt.body).toContain("Generated content names nobody outside a language point, except the learner's own first name.");
  });

  test('it names the native field and no fixed language', () => {
    expect(prompt.body).toContain('nativeLanguage');
    expect(prompt.body).not.toContain('Polish');
    expect(prompt.body).not.toContain('"pl"');
  });
});
