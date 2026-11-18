import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { entryStateSchema } from './entry.ts';
import { epochMs, serverTime } from './ids.ts';
import { SCHEMA_VERSION } from './version.ts';
import { fn, learner } from './writer.ts';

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
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  updatedAt: learner(serverTime),
  words: learner(z.record(wordId, word).exactOptional()),
  items: learner(z.record(wordId, entryStateSchema).exactOptional()),
  explanations: fn(z.record(wordId, z.unknown()).exactOptional()),
});

export type WordPage = z.infer<typeof wordPageSchema>;
