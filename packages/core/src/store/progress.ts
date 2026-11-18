import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { entryStateSchema } from './entry.ts';
import { serverTime } from './ids.ts';

const entries = z.record(z.string().regex(ENTRY_ID), entryStateSchema);

export const progressSchema = z.strictObject({
  schemaVersion: z.literal(1),
  updatedAt: serverTime,
  items: entries.exactOptional(),
  exercises: entries.exactOptional(),
});

export type Progress = z.infer<typeof progressSchema>;
