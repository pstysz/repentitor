import { readFileSync } from 'node:fs';
import { lessonJsonSchema } from '@repentitor/core/lesson/json-schema';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { splitSections } from '@repentitor/core/lesson/split';
import { describe, expect, test, vi } from 'vitest';
import { buildParams, countPromptTokens, type MessagesApi } from './client.ts';
import type { PipelineSettings } from './models.ts';
import {
  applyCodeFields,
  buildRequest,
  type CodeFields,
  codeFields,
  type LearnerProfile,
  lessonCall,
  loadPrompt,
  type RequestInput,
  toProfile,
} from './request.ts';

const readSeed = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../../seed/${name}`, import.meta.url), 'utf8'));

const seedSections = () => {
  const { lines } = readSeed('source.json') as { lines: string[] };
  return splitSections(lines.join('\n')).sections;
};

const sectionsOf = (text: string) => splitSections(text).sections;

const fields: CodeFields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 };

describe('codeFields', () => {
  test('codeFields sets the fields of the first seed lesson', () => {
    expect(codeFields(seedSections(), 0)).toStrictEqual({ id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 });
  });

  test('codeFields places the seed homework half a step after its lesson', () => {
    expect(codeFields(seedSections(), 1)).toStrictEqual({ id: 'H01', kind: 'homework', number: 1, title: 'Homework 1', order: 1.5 });
  });

  test('codeFields orders the later seed lessons by their number', () => {
    const sections = seedSections();
    expect(codeFields(sections, 2).order).toBe(2);
    expect(codeFields(sections, 3).order).toBe(3);
  });

  test('codeFields adds a tenth for each earlier homework after the same lesson', () => {
    const sections = sectionsOf('# Lesson 4\na\n# HOMEWORK 4\nb\n# HOMEWORK 5\nc\n# HOMEWORK 6\nd');
    expect([1, 2, 3].map((index) => codeFields(sections, index).order)).toStrictEqual([4.5, 4.6, 4.7]);
  });

  test('codeFields orders a homework before any lesson by its number', () => {
    expect(codeFields(sectionsOf('# HOMEWORK 8\na\n# Lesson 9\nb'), 0)).toStrictEqual({
      id: 'H08',
      kind: 'homework',
      number: 8,
      title: 'Homework 8',
      order: 8.5,
    });
  });

  test('codeFields orders each homework before any lesson by its own number', () => {
    const sections = sectionsOf('# HOMEWORK 7\na\n# HOMEWORK 8\nb\n# Lesson 9\nc');
    expect([0, 1].map((index) => codeFields(sections, index).order)).toStrictEqual([7.5, 8.5]);
  });

  test('codeFields keeps a homework 0 before any lesson above 0', () => {
    expect(codeFields(sectionsOf('# HOMEWORK 0\na'), 0).order).toBe(0.5);
  });
});

describe('codeFields errors', () => {
  test('codeFields throws when no section sits at the index', () => {
    expect(() => codeFields(seedSections(), 99)).toThrow('no section at index 99');
  });
});

describe('applyCodeFields', () => {
  test('applyCodeFields reports no difference when the output matches and keeps other keys', () => {
    const output = { ...fields, date: '2026-01-12', items: [] };
    expect(applyCodeFields(output, fields)).toStrictEqual({ lesson: output, differed: [] });
  });

  test('applyCodeFields replaces a string number and a wrong order', () => {
    const { lesson, differed } = applyCodeFields({ ...fields, number: '1', order: 2 }, fields);
    expect(lesson).toStrictEqual(fields);
    expect(differed).toStrictEqual(['number', 'order']);
  });

  test('applyCodeFields sets a missing title and counts it', () => {
    const { title: _title, ...output } = fields;
    const { lesson, differed } = applyCodeFields(output, fields);
    expect(lesson.title).toBe('Lesson 1');
    expect(differed).toStrictEqual(['title']);
  });

  test('applyCodeFields does not mutate the output', () => {
    const output = { ...fields, number: '1' };
    applyCodeFields(output, fields);
    expect(output).toStrictEqual({ ...fields, number: '1' });
  });
});

describe('loadPrompt', () => {
  test('loadPrompt returns the version and the body after the front matter', () => {
    expect(loadPrompt('---\nversion: 3\n---\nbody text')).toStrictEqual({ version: 3, body: 'body text' });
  });

  test('loadPrompt throws without front matter', () => {
    expect(() => loadPrompt('no front matter')).toThrow();
  });
});

describe('toProfile', () => {
  test('toProfile keeps only the four model fields of the seed learner', () => {
    const { learner } = readSeed('profile.json') as { learner: Parameters<typeof toProfile>[0] };
    const profile = toProfile(learner);
    expect(profile).toStrictEqual({ firstName: 'Learner', nativeLanguage: 'pl', level: 'B1', interests: ['cooking', 'music'] });
    expect(profile).not.toHaveProperty('origin');
  });
});

describe('buildRequest', () => {
  const profile: LearnerProfile = { firstName: 'Learner', nativeLanguage: 'pl', level: 'B1', interests: ['cooking', 'music'] };
  const section = seedSections()[0];
  if (section === undefined) throw new Error('seed has no first section');
  const input: RequestInput = { prompt: 'PROMPT BODY', profile, date: '2026-01-12', section };

  test('buildRequest puts the prompt and the cached profile in system', () => {
    expect(buildRequest(input).system).toStrictEqual([
      { type: 'text', text: 'PROMPT BODY' },
      { type: 'text', text: JSON.stringify(profile), cache_control: { type: 'ephemeral' } },
    ]);
  });

  test('buildRequest sends the date and the section in one user message without a breakpoint', () => {
    const { messages } = buildRequest(input);
    expect(messages).toHaveLength(1);
    const [message] = messages;
    expect(message?.role).toBe('user');
    const blocks = message?.content as { type: string; text: string; cache_control?: unknown }[];
    expect(blocks).toHaveLength(2);
    expect(blocks.map((block) => block.type)).toStrictEqual(['text', 'text']);
    expect(blocks[0]?.text).toContain('2026-01-12');
    expect(blocks[1]?.text).toContain(section.text);
    expect(blocks.some((block) => 'cache_control' in block)).toBe(false);
  });

  test('buildRequest adds the previous JSON in changed mode', () => {
    const previous = readSeed('L01.json') as Lesson;
    const blocks = buildRequest({ ...input, previous }).messages[0]?.content as { text: string; cache_control?: unknown }[];
    expect(blocks).toHaveLength(3);
    expect(blocks[2]?.text).toContain(JSON.stringify(previous));
    expect(blocks.some((block) => 'cache_control' in block)).toBe(false);
  });
});

describe('lessonCall', () => {
  const settings: PipelineSettings = {
    allowlist: ['claude-haiku-test', 'claude-sonnet-test'],
    model: 'claude-sonnet-test',
    effort: 'high',
    maxTokens: 32000,
    firstImportSize: 20,
    callTimeoutMs: 300000,
    pendingBatchLifetimeMs: 90_000_000,
    shortSectionThreshold: 0,
    resultRetentionMs: 2_505_600_000,
  };
  const profile: LearnerProfile = { firstName: 'Learner', nativeLanguage: 'pl', level: 'B1', interests: ['cooking', 'music'] };
  const section = seedSections()[0];
  if (section === undefined) throw new Error('seed has no first section');
  const input: RequestInput = { prompt: 'PROMPT BODY', profile, date: '2026-01-12', section };
  const format = { type: 'json_schema', schema: lessonJsonSchema };

  test('lessonCall builds the pipeline model call', () => {
    expect(lessonCall(settings, input)).toStrictEqual({
      model: 'claude-sonnet-test',
      effort: 'high',
      maxTokens: 32000,
      format,
      ...buildRequest(input),
    });
  });

  test('lessonCall takes another allowlisted model', () => {
    expect(lessonCall(settings, input, 'claude-haiku-test').model).toBe('claude-haiku-test');
  });

  test('lessonCall params use adaptive thinking and no fallbacks', () => {
    const params = buildParams(lessonCall(settings, input));
    expect(params.max_tokens).toBe(32000);
    expect(params.thinking).toStrictEqual({ type: 'adaptive' });
    expect(params.output_config).toStrictEqual({ effort: 'high', format });
    expect(params).not.toHaveProperty('fallbacks');
  });

  test('a model outside the allowlist sends no request', () => {
    const stream = vi.fn();
    const countTokens = vi.fn();
    const api = { stream, countTokens } as unknown as MessagesApi;
    expect(() => countPromptTokens(api, lessonCall(settings, input, 'claude-opus-test'))).toThrow('not in the allowlist');
    expect(stream).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
  });

  test('lessonCall rejects a display name', () => {
    expect(() => lessonCall(settings, input, 'Claude Sonnet test')).toThrow('not in the allowlist');
  });
});
