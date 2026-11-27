import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { epochMs, serverTime } from './ids.ts';
import { SCHEMA_VERSION } from './version.ts';
import { learner } from './writer.ts';

const marks = z.record(z.string().regex(ENTRY_ID), epochMs);

export const removedSchema = z.strictObject({
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  updatedAt: learner(serverTime),
  items: learner(marks.exactOptional()),
  exercises: learner(marks.exactOptional()),
});

export type Removed = z.infer<typeof removedSchema>;
