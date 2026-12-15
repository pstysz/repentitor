import { readFileSync } from 'node:fs';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from '../request.ts';
import { MAX_TEXT_LENGTH } from './explain.ts';
import { HINT_CARD_TYPES, hintInputSchema, hintJsonSchema, hintRequest, maskHint } from './hint.ts';

const card = { type: 'vocab', prompt: 'kot', answer: 'cat' };
const input = (overrides: Record<string, unknown> = {}): unknown => ({ card, ...overrides });
const withCard = (overrides: Record<string, unknown>): unknown => input({ card: { ...card, ...overrides } });

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

describe('hintJsonSchema', () => {
  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(hintJsonSchema)).toEqual([]);
  });
});

describe('hintInputSchema', () => {
  test.each(HINT_CARD_TYPES)('it accepts the card type %s', (type) => {
    expect(hintInputSchema.safeParse(withCard({ type })).success).toBe(true);
  });

  test('it rejects the card type choice', () => {
    expect(hintInputSchema.safeParse(withCard({ type: 'choice' })).success).toBe(false);
  });

  test.each(['', '   '])('it rejects the answer %j', (answer) => {
    expect(hintInputSchema.safeParse(withCard({ answer })).success).toBe(false);
  });

  test('it rejects an extra top-level key', () => {
    expect(hintInputSchema.safeParse(input({ extra: 1 })).success).toBe(false);
  });

  test('it rejects an extra card key', () => {
    expect(hintInputSchema.safeParse(withCard({ extra: 1 })).success).toBe(false);
  });

  test('a prompt over the cap is cut', () => {
    const parsed = hintInputSchema.parse(withCard({ prompt: 'x'.repeat(MAX_TEXT_LENGTH + 1) }));
    expect(parsed.card.prompt).toBe('x'.repeat(MAX_TEXT_LENGTH));
  });

  test('an answer over the cap is cut', () => {
    const parsed = hintInputSchema.parse(withCard({ answer: 'x'.repeat(MAX_TEXT_LENGTH + 1) }));
    expect(parsed.card.answer).toBe('x'.repeat(MAX_TEXT_LENGTH));
  });
});

describe('hintRequest', () => {
  const parsed = hintInputSchema.parse(input());
  const request = hintRequest('PROMPT', parsed);

  test('the system holds the prompt only', () => {
    expect(texts(request.system)).toEqual(['PROMPT']);
  });

  test('the user message holds the card', () => {
    expect(texts(request.messages[0]?.content)).toEqual([`Card:\n${JSON.stringify(parsed.card)}`]);
  });
});

describe('maskHint', () => {
  test('it masks an answer word', () => {
    expect(maskHint('She works in an office.', 'works')).toBe('She … in an office.');
  });

  test('it masks a hint word that starts with the answer word', () => {
    expect(maskHint('Works hard. A worksheet helps.', 'works')).toBe('… hard. A … helps.');
  });

  test('it keeps other forms of the answer word', () => {
    expect(maskHint('She is working hard.', 'works')).toBe('She is working hard.');
  });

  test('it keeps words under 4 letters', () => {
    expect(maskHint('It is a short one.', 'is a cat')).toBe('It is a short one.');
  });

  test('it treats curly and straight apostrophes as equal and drops them before the count', () => {
    expect(maskHint('Do not use dont here.', 'don’t')).toBe('Do not use … here.');
    expect(maskHint("Do not use don't here.", 'don’t')).toBe('Do not use … here.');
    expect(maskHint('Do not use don’t here.', "don't")).toBe('Do not use … here.');
  });

  test('it counts unicode letters', () => {
    expect(maskHint('Ich wähle Straße.', 'Straße')).toBe('Ich wähle ….');
  });

  test.each(['works', 'through the museum'])('it leaves no upper case word of the answer %j', (answer) => {
    const words = answer.split(' ').filter((word) => word.length >= 4);
    const hint = words.map((word) => `see ${word.toUpperCase()} now`).join(' and ');
    const masked = maskHint(hint, answer).toLowerCase();
    for (const word of words) expect(masked).not.toContain(word.toLowerCase());
  });
});

describe('hint prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/hint.md', import.meta.url), 'utf8'));

  test('it is version 2', () => {
    expect(prompt.version).toBe(2);
  });

  test.each(['definition', 'synonym', 'antonym', 'collocation'])('it names the fact source %s', (source) => {
    expect(prompt.body).toContain(source);
  });

  test('it forbids restating the grammar the card shows', () => {
    expect(prompt.body).toContain('It never restates the grammar, the subject or the tense that the card shows.');
  });

  test.each([
    "For `fix`, the hint is one short phrase that names only the kind of error, such as 'a verb ending is wrong'. It never names the subject, the tense or the rule. It never hints at the corrected form.",
    'An antonym must be a true opposite. If none exists, give a definition, a synonym or a collocation instead.',
    'Use no word or detail of the prompt or the native meaning, such as a time, a place or an object the card shows. A collocation names things the card does not show.',
    '`hint` repeats no word or detail of the card.',
  ])('it pins the rule %s', (rule) => {
    expect(prompt.body).toContain(rule);
  });

  test('it says what each card type already shows', () => {
    expect(prompt.body).toContain('The learner already sees these parts of the card.');
  });

  test('it keeps the rule of generated names of ADR 0011', () => {
    expect(prompt.body).toContain("Generated content names nobody outside a language point, except the learner's own first name.");
  });

  test('it limits the hint to 25 words', () => {
    expect(prompt.body).toContain('25 words');
  });
});
