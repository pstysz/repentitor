import type Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { entryKey } from '@repentitor/core/store/ids';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { capped, MAX_TEXT_LENGTH, profileSchema } from './explain.ts';

const MAX_ENTRIES = 8;

const sentencesShape = z.strictObject({
  items: z
    .array(
      z.strictObject({
        key: z.string(),
        sentence: z.string(),
        answer: z.string(),
        accept: z.array(z.string()).max(3),
        native: z.string(),
        explain: z.string(),
      }),
    )
    .max(MAX_ENTRIES),
});

export const sentencesJsonSchema = toStructuredSchema(sentencesShape);

export const sentencesSchema = sentencesShape.transform(({ items }) => ({
  items: items.filter(({ sentence, answer }) => sentence.includes('___') && answer.trim() !== ''),
}));

export type Sentences = z.infer<typeof sentencesSchema>;

export const sentencesInputSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        key: entryKey.max(64),
        prompt: capped(MAX_TEXT_LENGTH),
        answer: capped(MAX_TEXT_LENGTH),
        note: capped(MAX_TEXT_LENGTH),
      }),
    )
    .min(1)
    .max(MAX_ENTRIES),
  profile: profileSchema,
});

export type SentencesInput = z.infer<typeof sentencesInputSchema>;

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const sentencesRequest = (prompt: string, input: SentencesInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt), text(JSON.stringify(input.profile))],
  messages: [{ role: 'user', content: [text(`Entries:\n${JSON.stringify(input.entries)}`)] }],
});
