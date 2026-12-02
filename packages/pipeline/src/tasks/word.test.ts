import { readFileSync } from 'node:fs';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from '../request.ts';
import { MAX_TEXT_LENGTH } from './explain.ts';
import { wordInputSchema, wordJsonSchema, wordRequest, wordSuggestionSchema } from './word.ts';

const profile = { nativeLanguage: 'pl', level: 'B1' };
const word = { native: 'NATIVE: cat', en: '', example: '', note: '', accept: [] as string[] };
const input = (overrides: Record<string, unknown> = {}): unknown => ({ word, profile, ...overrides });
const withWord = (overrides: Record<string, unknown>): unknown => input({ word: { ...word, ...overrides } });

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

describe('wordSuggestionSchema', () => {
  const suggestion = (accept: string[]) => ({ en: 'cat', example: 'The cat sleeps.', note: 'n', accept });

  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(wordJsonSchema)).toEqual([]);
  });

  test.each([0, 3])('it parses %i accept values', (count) => {
    expect(wordSuggestionSchema.safeParse(suggestion(Array.from({ length: count }, () => 'a'))).success).toBe(true);
  });

  test('it rejects 4 accept values', () => {
    expect(wordSuggestionSchema.safeParse(suggestion(['a', 'b', 'c', 'd'])).success).toBe(false);
  });
});

describe('wordInputSchema', () => {
  test('it accepts a word with only the native text', () => {
    expect(wordInputSchema.safeParse(input()).success).toBe(true);
  });

  test.each(['', '   '])('it rejects the native text %j', (native) => {
    expect(wordInputSchema.safeParse(withWord({ native })).success).toBe(false);
  });

  test('it rejects 4 accept values', () => {
    expect(wordInputSchema.safeParse(withWord({ accept: ['a', 'b', 'c', 'd'] })).success).toBe(false);
  });

  test('it rejects an extra top-level key', () => {
    expect(wordInputSchema.safeParse(input({ extra: 1 })).success).toBe(false);
  });

  test('it rejects an extra word key', () => {
    expect(wordInputSchema.safeParse(withWord({ extra: 1 })).success).toBe(false);
  });

  test('it rejects a native language tag over 35 characters', () => {
    expect(wordInputSchema.safeParse(input({ profile: { ...profile, nativeLanguage: `pl${'-abcdefgh'.repeat(4)}` } })).success).toBe(false);
  });
});

describe('wordInputSchema caps', () => {
  const over = 'x'.repeat(MAX_TEXT_LENGTH + 1);
  const cut = 'x'.repeat(MAX_TEXT_LENGTH);

  test.each(['native', 'en', 'example', 'note'])('a %s over the cap is cut', (field) => {
    const parsed = wordInputSchema.parse(withWord({ [field]: over }));
    expect(parsed.word[field as 'native']).toBe(cut);
  });

  test('an accept value over the cap is cut', () => {
    expect(wordInputSchema.parse(withWord({ accept: [over] })).word.accept).toEqual([cut]);
  });

  test('a cut never leaves half of a surrogate pair', () => {
    const note = `${'n'.repeat(MAX_TEXT_LENGTH - 1)}😀`;
    expect(wordInputSchema.parse(withWord({ note })).word.note).toBe('n'.repeat(MAX_TEXT_LENGTH - 1));
  });
});

describe('wordRequest', () => {
  const parsed = wordInputSchema.parse(withWord({ en: 'cat', accept: ['kitty'] }));
  const request = wordRequest('PROMPT', parsed);

  test('the system holds the prompt and the profile', () => {
    expect(texts(request.system)).toEqual(['PROMPT', JSON.stringify(parsed.profile)]);
  });

  test('the user message holds the word', () => {
    expect(texts(request.messages[0]?.content)).toEqual([`Word:\n${JSON.stringify(parsed.word)}`]);
  });
});

describe('word prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/word.md', import.meta.url), 'utf8'));

  test('it is version 1', () => {
    expect(prompt.version).toBe(1);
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
