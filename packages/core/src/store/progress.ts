import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { entryStateSchema } from './entry.ts';
import { serverTime } from './ids.ts';
import { SCHEMA_VERSION } from './version.ts';
import { learner } from './writer.ts';

const entries = z.record(z.string().regex(ENTRY_ID), entryStateSchema);

export const progressSchema = z.strictObject({
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  updatedAt: learner(serverTime),
  items: learner(entries.exactOptional()),
  exercises: learner(entries.exactOptional()),
});

export type Progress = z.infer<typeof progressSchema>;
