import type Anthropic from '@anthropic-ai/sdk';
import { parseKey } from '@repentitor/core/entry/key';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { entryKey, PAGE_ID } from '@repentitor/core/store/ids';
import { learnerSchema } from '@repentitor/core/store/learner';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';

export const MAX_TEXT_LENGTH = 1000;
export const MAX_EXAMPLE_LENGTH = 300;

export const explanationSchema = z.strictObject({
  memo: z.string(),
  compare: z.string(),
  examples: z.array(z.string()).length(3),
});

export type Explanation = z.infer<typeof explanationSchema>;

export const explainJsonSchema = toStructuredSchema(explanationSchema);

const cut = (text: string, cap: number): string => {
  const head = text.slice(0, cap);
  return text.length > cap && /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head;
};

export const capped = (cap: number) => z.string().transform((text) => cut(text, cap));

const isOwnKey = (key: string): boolean => {
  try {
    return parseKey(key).kind === 'own';
  } catch {
    return false;
  }
};

const target = z
  .strictObject({ key: entryKey.max(64), page: z.string().max(16).regex(PAGE_ID).nullable() })
  .refine(({ key, page }) => (isOwnKey(key) ? page !== null : page === null), {
    path: ['page'],
    message: 'must be set for an own word and null for a lesson entry',
  });

export const profileSchema = z.strictObject({ nativeLanguage: learnerSchema.shape.nativeLanguage.max(35), level: learnerSchema.shape.level });

export const explainInputSchema = z.strictObject({
  target,
  entry: z.strictObject({ prompt: capped(MAX_TEXT_LENGTH), answer: capped(MAX_TEXT_LENGTH), note: capped(MAX_TEXT_LENGTH) }),
  profile: profileSchema,
  previous: z
    .object({ memo: capped(MAX_TEXT_LENGTH), compare: capped(MAX_TEXT_LENGTH), examples: z.array(capped(MAX_EXAMPLE_LENGTH)).max(3) })
    .nullable(),
});

export type ExplainInput = z.infer<typeof explainInputSchema>;

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const explainRequest = (prompt: string, input: ExplainInput): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt), text(JSON.stringify(input.profile))],
  messages: [
    {
      role: 'user',
      content: [
        text(`Entry:\n${JSON.stringify(input.entry)}`),
        ...(input.previous === null ? [] : [text(`Previous explanation JSON:\n${JSON.stringify(input.previous)}`)]),
      ],
    },
  ],
});
