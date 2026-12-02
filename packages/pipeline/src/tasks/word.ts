import type Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { learnerSchema } from '@repentitor/core/store/learner';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { capped, MAX_TEXT_LENGTH } from './explain.ts';

export const wordSuggestionSchema = z.strictObject({
  en: z.string(),
  example: z.string(),
  note: z.string(),
  accept: z.array(z.string()).max(3),
});

export type WordSuggestion = z.infer<typeof wordSuggestionSchema>;

export const wordJsonSchema = toStructuredSchema(wordSuggestionSchema);

export const wordInputSchema = z.strictObject({
  word: z.strictObject({
    native: z.string().trim().min(1).pipe(capped(MAX_TEXT_LENGTH)),
    en: capped(MAX_TEXT_LENGTH),
    example: capped(MAX_TEXT_LENGTH),
    note: capped(MAX_TEXT_LENGTH),
    accept: z.array(capped(MAX_TEXT_LENGTH)).max(3),
  }),
  profile: z.strictObject({ nativeLanguage: learnerSchema.shape.nativeLanguage.max(35), level: learnerSchema.shape.level }),
});

export type WordInput = z.infer<typeof wordInputSchema>;

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const wordRequest = (prompt: string, input: WordInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt), text(JSON.stringify(input.profile))],
  messages: [{ role: 'user', content: [text(`Word:\n${JSON.stringify(input.word)}`)] }],
});
