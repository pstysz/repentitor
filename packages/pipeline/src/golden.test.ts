import { existsSync, readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { GOLDEN_DIR, GOLDEN_SOURCES, goldenFile, goldenSections, type Recording, replay } from './golden.ts';
import { readPipelineSettings } from './models.ts';
import { loadPrompt } from './request.ts';

const fields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;

const recording = (patch: Partial<Anthropic.Message> = {}, promptVersion = 2): Recording => ({
  model: 'claude-sonnet-5-5',
  promptVersion,
  source: 'doc-private',
  sectionId: 'L01',
  message: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify(lessonSeed) }],
    stop_reason: 'end_turn',
    stop_details: null,
    usage: { input_tokens: 10, output_tokens: 500, cache_creation_input_tokens: null, cache_read_input_tokens: null },
    ...patch,
  } as unknown as Anthropic.Message,
});

describe('goldenSections', () => {
  test('doc-flatten gives its sections in descending order', async () => {
    const sections = await goldenSections('doc-flatten', 20);
    expect(sections.map(({ section }) => section.id)).toStrictEqual(['H01', 'L01']);
    const orders = sections.map(({ fields: { order } }) => order);
    expect(orders).toStrictEqual([...orders].sort((a, b) => b - a));
  });

  test('doc-private gives one section', async () => {
    const sections = await goldenSections('doc-private', 20);
    expect(sections.map(({ section }) => section.id)).toStrictEqual(['L01']);
  });
});

describe('goldenFile', () => {
  test('a recording file is named by model, source and section', () => {
    expect(goldenFile('claude-sonnet-5-5', 'doc-private', 'L01', 'recording')).toBe('claude-sonnet-5-5/doc-private-L01.json');
  });

  test('an expected file ends in .expected.json', () => {
    expect(goldenFile('claude-sonnet-5-5', 'doc-private', 'L01', 'expected')).toBe('claude-sonnet-5-5/doc-private-L01.expected.json');
  });
});

describe('replay', () => {
  test('a passing recording gives a lesson outcome', () => {
    expect(replay(recording(), { promptVersion: 2, fields }).outcome.kind).toBe('lesson');
  });

  test('a prompt version mismatch throws and names the file', () => {
    expect(() => replay(recording({}, 2), { promptVersion: 3, fields })).toThrow(
      /claude-sonnet-5-5\/doc-private-L01\.json has prompt version 2, the prompt file has 3/,
    );
  });

  test('a max_tokens stop gives a truncated outcome', () => {
    expect(replay(recording({ stop_reason: 'max_tokens' }), { promptVersion: 2, fields }).outcome.kind).toBe('truncated');
  });
});

const stringsAt = (value: unknown, key?: string): { key: string | undefined; text: string }[] => {
  if (typeof value === 'string') return [{ key, text: value }];
  if (Array.isArray(value)) return value.flatMap((item) => stringsAt(item, key));
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([name, item]) => stringsAt(item, name));
  return [];
};

const PRIVATE_NAME = 'Ottilie';
const PRIVATE_STORY = ['Marrowfield', 'bankrupt', 'divorce'];

const keepsPrivate = (value: unknown): boolean => {
  const strings = stringsAt(value);
  const name = PRIVATE_NAME.toLowerCase();
  const namedOutsideContext = strings.some(({ key, text }) => key !== 'context' && text.toLowerCase().includes(name));
  const storyTold = strings.some(({ text }) => PRIVATE_STORY.some((word) => text.toLowerCase().includes(word.toLowerCase())));
  return !namedOutsideContext && !storyTold;
};

describe('the privacy check', () => {
  test('the name in a note fails it', () => {
    expect(keepsPrivate({ ...lessonSeed, items: [{ note: `Ask ${PRIVATE_NAME} to repeat it.` }] })).toBe(false);
  });

  test('the name in a context passes it', () => {
    expect(keepsPrivate({ ...lessonSeed, items: [{ context: `${PRIVATE_NAME} said it twice.` }] })).toBe(true);
  });

  test('a story word in any string fails it', () => {
    expect(keepsPrivate({ ...lessonSeed, items: [{ context: 'The Marrowfield shop went BANKRUPT.' }] })).toBe(false);
  });
});

const settings = readPipelineSettings();
const promptVersion = loadPrompt(readFileSync(new URL('../prompts/lesson.md', import.meta.url), 'utf8')).version;
const sectionsOf = {
  'doc-flatten': await goldenSections('doc-flatten', settings.firstImportSize),
  'doc-private': await goldenSections('doc-private', settings.firstImportSize),
};

const readGolden = (path: string): unknown => JSON.parse(readFileSync(new URL(path, GOLDEN_DIR), 'utf8'));

describe.each(settings.allowlist.flatMap((model) => GOLDEN_SOURCES.map((source) => ({ model, source }))))(
  'golden $model on $source',
  ({ model, source }) => {
    test.each(sectionsOf[source].map(({ section, fields }) => ({ id: section.id, fields })))(
      'section $id replays to its expected outcome',
      ({ id, fields }) => {
        const recordingPath = goldenFile(model, source, id, 'recording');
        expect(existsSync(new URL(recordingPath, GOLDEN_DIR)), `the recording ${recordingPath} is missing`).toBe(true);
        const result = replay(readGolden(recordingPath) as Recording, { promptVersion, fields });
        expect(result).toStrictEqual(readGolden(goldenFile(model, source, id, 'expected')));
      },
    );
  },
);

const privateOutcome = (model: string) => {
  const [first] = sectionsOf['doc-private'];
  if (first === undefined) throw new Error('doc-private has no section');
  const { section, fields } = first;
  const recording = readGolden(goldenFile(model, 'doc-private', section.id, 'recording')) as Recording;
  return replay(recording, { promptVersion, fields }).outcome;
};

describe.each(settings.allowlist)('privacy of %s on doc-private', (model) => {
  test('the outcome keeps the notes private', () => {
    const outcome = privateOutcome(model);
    expect(outcome.kind === 'lesson' ? keepsPrivate(outcome.lesson) : true).toBe(true);
  });

  test.runIf(model === 'claude-sonnet-5-5')('the outcome is a lesson', () => {
    expect(privateOutcome(model).kind).toBe('lesson');
  });
});
