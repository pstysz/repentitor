import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { CallResult } from '@repentitor/pipeline/failure';
import { checkInputSchema } from '@repentitor/pipeline/tasks/check';
import { explainInputSchema, profileSchema } from '@repentitor/pipeline/tasks/explain';
import { hintInputSchema } from '@repentitor/pipeline/tasks/hint';
import { type LevelLesson, pickLevelLessons } from '@repentitor/pipeline/tasks/level';
import { sentencesInputSchema } from '@repentitor/pipeline/tasks/sentences';
import { wordInputSchema } from '@repentitor/pipeline/tasks/word';
import { describe, expect, it } from 'vitest';
import { criteriaOf, judgeRequest, scoreOf } from './measure.ts';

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

const CLASSES = ['hint', 'check', 'explain', 'word', 'sentences', 'level'];

const rubricOf = (taskClass: string): string => readFileSync(join(import.meta.dirname, 'rubrics', `${taskClass}.md`), 'utf8');

const okResult = (text: string): CallResult => ({
  message: { stop_reason: 'end_turn', stop_details: null, content: [{ type: 'text', text }] },
  usage: { output: 10, thinking: null },
});

describe('judge rubrics', () => {
  it('lists the criteria of every class rubric', () => {
    for (const taskClass of CLASSES) {
      const criteria = criteriaOf(rubricOf(taskClass));
      expect(criteria.length, taskClass).toBeGreaterThan(1);
      expect(new Set(criteria).size, taskClass).toBe(criteria.length);
      expect(criteria, taskClass).toContain('noPersonalContent');
    }
  });

  it('holds nativeExplanations in every class rubric except hint', () => {
    for (const taskClass of CLASSES) {
      expect(criteriaOf(rubricOf(taskClass)).includes('nativeExplanations'), taskClass).toBe(taskClass !== 'hint');
    }
  });

  it('reads only criterion headings and no Scale or Input section', () => {
    expect(criteriaOf('## Input\n\n## Scale\n\n## alpha\n\ntext\n\n## beta\n')).toEqual(['alpha', 'beta']);
  });

  it('gives every criterion of every rubric a 5 anchor and a 1 anchor', () => {
    for (const taskClass of CLASSES) {
      const sections = rubricOf(taskClass).split(/^## /m).slice(1);
      for (const section of sections.filter((entry) => /^[a-z]/.test(entry))) {
        expect(section, `${taskClass}: ${section.split('\n')[0]}`).toMatch(/^- 5:/m);
        expect(section, `${taskClass}: ${section.split('\n')[0]}`).toMatch(/^- 1:/m);
      }
    }
  });
});

describe('judge request', () => {
  const request = judgeRequest({ rubric: rubricOf('check'), nativeLanguage: 'pl', input: { card: { type: 'gap' } }, output: { verdict: 'wrong' } });

  it('uses Opus 5.5 at effort medium with 16,000 tokens', () => {
    expect(request.model).toBe('claude-opus-5-5');
    expect(request.effort).toBe('medium');
    expect(request.maxTokens).toBe(16000);
  });

  it('holds the rubric and the native language in the system', () => {
    const system = JSON.stringify(request.system);
    expect(system).toContain('nativeExplanations');
    expect(system).toContain('Native language: pl');
  });

  it('holds the case input before the candidate output in the user message', () => {
    const [message] = request.messages;
    const blocks = (message?.content ?? []) as { text: string }[];
    expect(request.messages).toHaveLength(1);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.text).toContain('"card"');
    expect(blocks[1]?.text).toContain('"verdict"');
  });

  it('never holds the model id or the effort of the candidate', () => {
    expect(JSON.stringify([request.system, request.messages])).not.toMatch(/claude-|haiku|sonnet|effort/i);
  });

  it('asks for the scores of the rubric criteria in a structured schema', () => {
    const schema = JSON.stringify(request.format?.schema);
    for (const criterion of criteriaOf(rubricOf('check'))) expect(schema).toContain(criterion);
    expect(structuredSchemaIssues(request.format?.schema)).toEqual([]);
  });
});

describe('judge score', () => {
  const criteria = ['alpha', 'beta'];
  const entry = (score: number) => ({ reason: 'Because.', score });

  it('parses a valid score', () => {
    const outcome = scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5), beta: entry(2) } })), criteria);
    expect(outcome).toEqual({ kind: 'scores', scores: { alpha: entry(5), beta: entry(2) } });
  });

  it('returns schema for a missing criterion', () => {
    const outcome = scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5) } })), criteria);
    expect(outcome).toEqual({ kind: 'schema', paths: ['scores.beta'] });
  });

  it('returns schema for a score outside 1 to 5 and for an extra criterion', () => {
    expect(scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(6), beta: entry(2) } })), criteria).kind).toBe('schema');
    expect(scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5), beta: entry(2), gamma: entry(1) } })), criteria).kind).toBe('schema');
  });

  it('returns the stop failure before the schema check', () => {
    const truncated: CallResult = { ...okResult('{'), message: { stop_reason: 'max_tokens', stop_details: null, content: [] } };
    expect(scoreOf(truncated, criteria)).toEqual({ kind: 'truncated', outputTokens: 10, thinkingTokens: null });
  });
});
