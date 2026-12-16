import { readFileSync } from 'node:fs';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from '../request.ts';
import { MAX_TEXT_LENGTH } from './explain.ts';
import { sentencesInputSchema, sentencesJsonSchema, sentencesRequest, sentencesSchema } from './sentences.ts';

const profile = { nativeLanguage: 'pl', level: 'B1' };
const entry = { key: 'L01:a1', prompt: 'NATIVE: prompt', answer: 'went', note: '' };
const input = (overrides: Record<string, unknown> = {}): unknown => ({ entries: [entry], profile, ...overrides });
const withEntry = (overrides: Record<string, unknown>): unknown => input({ entries: [{ ...entry, ...overrides }] });
const entries = (count: number): unknown[] => Array.from({ length: count }, (_, index) => ({ ...entry, key: `L01:a${index}` }));

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

const item = (overrides: Record<string, unknown> = {}) => ({
  key: 'L01:a1',
  sentence: 'Yesterday we ___ to the park.',
  answer: 'went',
  accept: ['walked'],
  native: 'NATIVE: sentence',
  explain: 'NATIVE: explanation',
  ...overrides,
});

describe('sentencesSchema', () => {
  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(sentencesJsonSchema)).toEqual([]);
  });

  test('it keeps a valid item unchanged', () => {
    expect(sentencesSchema.parse({ items: [item()] })).toEqual({ items: [item()] });
  });

  test('it drops an item whose sentence has no gap', () => {
    expect(
      sentencesSchema.parse({ items: [item({ sentence: 'Yesterday we went to the park.' }), item({ key: 'L01:a2' })] }).items.map(({ key }) => key),
    ).toEqual(['L01:a2']);
  });

  test.each(['', '   '])('it drops an item with the answer %j', (answer) => {
    expect(sentencesSchema.parse({ items: [item({ answer })] }).items).toEqual([]);
  });

  test('it rejects 9 items', () => {
    expect(sentencesSchema.safeParse({ items: Array.from({ length: 9 }, () => item()) }).success).toBe(false);
  });

  test('it rejects 4 accept values', () => {
    expect(sentencesSchema.safeParse({ items: [item({ accept: ['a', 'b', 'c', 'd'] })] }).success).toBe(false);
  });
});

describe('sentencesInputSchema', () => {
  test.each([1, 8])('it accepts %i entries', (count) => {
    expect(sentencesInputSchema.safeParse(input({ entries: entries(count) })).success).toBe(true);
  });

  test.each([0, 9])('it rejects %i entries', (count) => {
    expect(sentencesInputSchema.safeParse(input({ entries: entries(count) })).success).toBe(false);
  });

  test('it rejects a key that is not an entry key', () => {
    expect(sentencesInputSchema.safeParse(withEntry({ key: 'nope' })).success).toBe(false);
  });

  test('it rejects an extra top-level key', () => {
    expect(sentencesInputSchema.safeParse(input({ extra: 1 })).success).toBe(false);
  });

  test('it rejects an extra entry key', () => {
    expect(sentencesInputSchema.safeParse(withEntry({ extra: 1 })).success).toBe(false);
  });

  test.each(['prompt', 'answer', 'note'])('a %s over the cap is cut', (field) => {
    const parsed = sentencesInputSchema.parse(withEntry({ [field]: 'x'.repeat(MAX_TEXT_LENGTH + 1) }));
    expect(parsed.entries[0]?.[field as 'prompt']).toBe('x'.repeat(MAX_TEXT_LENGTH));
  });
});

describe('sentencesRequest', () => {
  const parsed = sentencesInputSchema.parse(input({ entries: entries(2) }));
  const request = sentencesRequest('PROMPT', parsed);

  test('the system holds the prompt and the profile', () => {
    expect(texts(request.system)).toEqual(['PROMPT', JSON.stringify(parsed.profile)]);
  });

  test('the user message holds the entries', () => {
    expect(texts(request.messages[0]?.content)).toEqual([`Entries:\n${JSON.stringify(parsed.entries)}`]);
  });
});

describe('sentences prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/sentences.md', import.meta.url), 'utf8'));

  test('it is version 2', () => {
    expect(prompt.version).toBe(2);
  });

  test.each([
    'The context fixes one target meaning. Add a detail that rules out words with another meaning, such as a time phrase, a reason or a result. When the practised point is a tense, add a time phrase that fixes it.',
    '`accept` holds only other forms with the same meaning and the same grammar point that also fit the gap, such as a shorter form of a phrasal verb or a continuous form that means the same. It holds at most 3 values and never holds `answer`. It is empty when no other form fits.',
    'A word with another meaning, such as a related action, never goes in `accept`. Change the context until it no longer fits.',
    "`native` is the whole sentence in the learner's native language. It translates `answer` with its exact meaning, not a related word.",
    'For each gap, try a synonym, a related word and another tense. A word with another meaning that fits means the sentence must change. A form with the same meaning that fits goes in `accept`.',
  ])('it pins the rule %s', (rule) => {
    expect(prompt.body).toContain(rule);
  });

  test('it keeps the rule of generated names of ADR 0011', () => {
    expect(prompt.body).toContain("Generated content names nobody outside a language point, except the learner's own first name.");
  });

  test('it names the native field and no fixed language', () => {
    expect(prompt.body).toContain('native');
    expect(prompt.body).not.toContain('Polish');
    expect(prompt.body).not.toContain('"pl"');
  });
});
