import { z } from 'zod';
import { reviewLogRecordSchema } from './entry.ts';
import { SCHEMA_VERSION } from './version.ts';
import { learner } from './writer.ts';

export const reviewLogDaySchema = z.strictObject({
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  r: learner(z.record(z.string().min(1), reviewLogRecordSchema)),
});

export type ReviewLogDay = z.infer<typeof reviewLogDaySchema>;
