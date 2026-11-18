import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { entryStateSchema } from './entry.ts';
import { epochMs, serverTime } from './ids.ts';

const wordId = z.string().regex(ENTRY_ID);

const word = z.strictObject({
  native: z.string(),
  en: z.string(),
  example: z.string(),
  note: z.string(),
  accept: z.array(z.string()).max(3),
  at: epochMs,
});

export const wordPageSchema = z.strictObject({
  schemaVersion: z.literal(1),
  updatedAt: serverTime,
  words: z.record(wordId, word).exactOptional(),
  items: z.record(wordId, entryStateSchema).exactOptional(),
  explanations: z.record(wordId, z.unknown()).exactOptional(),
});

export type WordPage = z.infer<typeof wordPageSchema>;
