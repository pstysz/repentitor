import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { goldenFile, goldenSections, type Recording, replay } from './golden.ts';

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
