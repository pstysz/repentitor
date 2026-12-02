import type Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { capped, MAX_TEXT_LENGTH } from './explain.ts';

export const hintSchema = z.strictObject({ hint: z.string() });

export type Hint = z.infer<typeof hintSchema>;

export const hintJsonSchema = toStructuredSchema(hintSchema);

export const HINT_CARD_TYPES = ['vocab', 'cloze', 'fix', 'gap', 'translate'] as const;

export const hintInputSchema = z.strictObject({
  card: z.strictObject({
    type: z.enum(HINT_CARD_TYPES),
    prompt: capped(MAX_TEXT_LENGTH),
    answer: z.string().trim().min(1).pipe(capped(MAX_TEXT_LENGTH)),
  }),
});

export type HintInput = z.infer<typeof hintInputSchema>;

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const hintRequest = (prompt: string, input: HintInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt)],
  messages: [{ role: 'user', content: [text(`Card:\n${JSON.stringify(input.card)}`)] }],
});

const MIN_MASKED_LENGTH = 4;
const APOSTROPHES = /['’]/gu;

const maskPattern = (word: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(APOSTROPHES, "['’]?")}[\\p{L}\\p{N}]*`, 'giu');

export const maskHint = (hint: string, answer: string): string =>
  answer
    .split(/[^\p{L}\p{N}'’]+/u)
    .filter((word) => [...word.replace(APOSTROPHES, '')].length >= MIN_MASKED_LENGTH)
    .reduce((masked, word) => masked.replace(maskPattern(word), '…'), hint);
