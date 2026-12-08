import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { entryStateSchema } from './entry.ts';
import { epochMs, serverTime } from './ids.ts';
import { SCHEMA_VERSION } from './version.ts';
import { fn, learner } from './writer.ts';

const wordId = z.string().regex(ENTRY_ID);

export const wordSchema = z.strictObject({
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
  words: learner(z.record(wordId, wordSchema).exactOptional()),
  items: learner(z.record(wordId, entryStateSchema).exactOptional()),
  explanations: fn(z.record(wordId, z.unknown()).exactOptional()),
});

export type Word = z.infer<typeof wordSchema>;

export type WordPage = z.infer<typeof wordPageSchema>;

export const WORD_PAGE_CAP = 200;

const ID_LENGTH = 12;
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

export const newWordId = (bytes: Uint8Array): string => {
  if (bytes.length !== ID_LENGTH) throw new Error(`${bytes.length}: a word id needs ${ID_LENGTH} bytes`);
  return Array.from(bytes, (byte) => ID_ALPHABET.charAt(byte & 63)).join('');
};

export const wordPageFor = (pages: Readonly<Record<string, WordPage>>, month: string): string => {
  const pattern = new RegExp(`^${month}(?:-(\\d+))?$`);
  const numbered = Object.keys(pages).flatMap((id) => {
    const match = pattern.exec(id);
    return match === null ? [] : [{ id, number: Number(match[1] ?? 1) }];
  });
  const last = numbered.reduce<(typeof numbered)[number] | undefined>((a, b) => (a === undefined || b.number > a.number ? b : a), undefined);
  if (last === undefined) return month;
  if (Object.keys(pages[last.id]?.words ?? {}).length < WORD_PAGE_CAP) return last.id;
  return `${month}-${last.number + 1}`;
};
