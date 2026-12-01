import { readFileSync } from 'node:fs';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from '../request.ts';
import { explainInputSchema, explainJsonSchema, explainRequest, explanationSchema, MAX_EXAMPLE_LENGTH, MAX_TEXT_LENGTH } from './explain.ts';

const profile = { nativeLanguage: 'de', level: 'B1' };
const entry = { prompt: 'Ich habe Hunger', answer: 'I am hungry', note: 'Use be, not have.' };
const input = (overrides: Record<string, unknown> = {}): unknown => ({
  target: { key: 'L03:abc', page: null },
  entry,
  profile,
  previous: null,
  ...overrides,
});
const withTarget = (key: string, page: string | null): unknown => input({ target: { key, page } });
const previous = (overrides: Record<string, unknown> = {}): unknown =>
  input({ previous: { memo: 'm', compare: 'c', examples: ['a', 'b', 'c'], ...overrides } });

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

describe('explanationSchema', () => {
  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(explainJsonSchema)).toEqual([]);
  });

  test('it parses 3 examples', () => {
    expect(explanationSchema.safeParse({ memo: 'm', compare: 'c', examples: ['a', 'b', 'c'] }).success).toBe(true);
  });

  test.each([2, 4])('it rejects %i examples', (count) => {
    expect(explanationSchema.safeParse({ memo: 'm', compare: 'c', examples: Array.from({ length: count }, () => 'a') }).success).toBe(false);
  });
});

describe('explainInputSchema target', () => {
  test.each([
    ['L03:abc', null],
    ['L03:ex:abc', null],
    ['own:abc', '2026-11'],
  ])('it accepts %s with page %s', (key, page) => {
    expect(explainInputSchema.safeParse(withTarget(key, page)).success).toBe(true);
  });

  test.each([
    ['own:abc', null],
    ['L03:abc', '2026-11'],
    ['L03:../x', null],
    ['own:a.b', '2026-11'],
    ['own:abc', '2026-13'],
    [`L${'0'.repeat(100)}:abc`, null],
    ['own:abc', `2026-11-${'9'.repeat(20)}`],
  ])('it rejects %s with page %s', (key, page) => {
    expect(explainInputSchema.safeParse(withTarget(key, page)).success).toBe(false);
  });

  test('it rejects a native language tag over 35 characters', () => {
    expect(explainInputSchema.safeParse(input({ profile: { ...profile, nativeLanguage: `de${'-abcdefgh'.repeat(4)}` } })).success).toBe(false);
  });

  test('it rejects an extra top-level key', () => {
    expect(explainInputSchema.safeParse(input({ extra: 1 })).success).toBe(false);
  });
});

describe('explainInputSchema previous', () => {
  test('it strips the legacy at', () => {
    const parsed = explainInputSchema.parse(previous({ at: 1700000000000, examples: ['a'] }));
    expect(parsed.previous).toEqual({ memo: 'm', compare: 'c', examples: ['a'] });
  });

  test('it accepts 0 examples', () => {
    expect(explainInputSchema.safeParse(previous({ examples: [] })).success).toBe(true);
  });
});

describe('explainInputSchema caps', () => {
  test('an entry note over the cap is cut', () => {
    const parsed = explainInputSchema.parse(input({ entry: { ...entry, note: 'n'.repeat(MAX_TEXT_LENGTH + 1) } }));
    expect(parsed.entry.note).toBe('n'.repeat(MAX_TEXT_LENGTH));
  });

  test('a previous memo over the cap is cut', () => {
    const parsed = explainInputSchema.parse(previous({ memo: 'm'.repeat(MAX_TEXT_LENGTH + 1) }));
    expect(parsed.previous?.memo).toBe('m'.repeat(MAX_TEXT_LENGTH));
  });

  test('a previous example over the cap is cut', () => {
    const parsed = explainInputSchema.parse(previous({ examples: ['e'.repeat(MAX_EXAMPLE_LENGTH + 1)] }));
    expect(parsed.previous?.examples).toEqual(['e'.repeat(MAX_EXAMPLE_LENGTH)]);
  });

  test('a string at the cap is unchanged', () => {
    const note = 'n'.repeat(MAX_TEXT_LENGTH);
    expect(explainInputSchema.parse(input({ entry: { ...entry, note } })).entry.note).toBe(note);
  });

  test('a cut never leaves half of a surrogate pair', () => {
    const note = `${'n'.repeat(MAX_TEXT_LENGTH - 1)}😀`;
    expect(explainInputSchema.parse(input({ entry: { ...entry, note } })).entry.note).toBe('n'.repeat(MAX_TEXT_LENGTH - 1));
  });
});

describe('explainRequest', () => {
  const parsed = explainInputSchema.parse(previous({ memo: 'the earlier memo' }));
  const request = explainRequest('PROMPT', parsed);
  const content = request.messages[0]?.content;

  test('the system holds the prompt and the profile', () => {
    expect(texts(request.system)).toEqual(['PROMPT', JSON.stringify(profile)]);
  });

  test('the user message holds the entry and the previous explanation', () => {
    expect(texts(content)).toEqual([`Entry:\n${JSON.stringify(entry)}`, expect.stringContaining('the earlier memo')]);
  });

  test('the user message holds no previous explanation when there is none', () => {
    const first = explainRequest('PROMPT', explainInputSchema.parse(input()));
    expect(texts(first.messages[0]?.content)).toEqual([`Entry:\n${JSON.stringify(entry)}`]);
  });

  test('no target key reaches the request', () => {
    const own = explainRequest('PROMPT', explainInputSchema.parse(withTarget('own:abc', '2026-11')));
    const serialized = JSON.stringify(own);
    expect(serialized).not.toContain('own:abc');
    expect(serialized).not.toContain('2026-11');
  });
});

describe('explain prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/explain.md', import.meta.url), 'utf8'));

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
