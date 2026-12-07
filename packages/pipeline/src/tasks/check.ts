import type Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { capped, MAX_TEXT_LENGTH, profileSchema } from './explain.ts';

export const checkSchema = z.strictObject({
  verdict: z.enum(['correct', 'acceptable', 'wrong']),
  explanation: z.string(),
  corrected: z.string(),
});

export type Check = z.infer<typeof checkSchema>;

export const checkJsonSchema = toStructuredSchema(checkSchema);

export const CHECK_CARD_TYPES = ['vocab', 'cloze', 'fix', 'gap', 'translate'] as const;

const MAX_ACCEPTED = 8;

const nonEmpty = z.string().trim().min(1).pipe(capped(MAX_TEXT_LENGTH));

export const checkInputSchema = z.strictObject({
  card: z.strictObject({
    type: z.enum(CHECK_CARD_TYPES),
    prompt: capped(MAX_TEXT_LENGTH),
    answer: nonEmpty,
    accept: z.array(capped(MAX_TEXT_LENGTH)).transform((accept) => accept.slice(0, MAX_ACCEPTED)),
    given: nonEmpty,
    verdict: z.enum(['alt', 'typo', 'wrong']),
  }),
  profile: profileSchema,
});

export type CheckInput = z.infer<typeof checkInputSchema>;

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const checkRequest = (prompt: string, input: CheckInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt), text(JSON.stringify(input.profile))],
  messages: [{ role: 'user', content: [text(`Card:\n${JSON.stringify(input.card)}`)] }],
});
