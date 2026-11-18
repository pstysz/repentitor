import { z } from 'zod';
import { reviewLogRecordSchema } from './entry.ts';

export const reviewLogDaySchema = z.strictObject({
  schemaVersion: z.literal(1),
  r: z.record(z.string().min(1), reviewLogRecordSchema),
});

export type ReviewLogDay = z.infer<typeof reviewLogDaySchema>;
