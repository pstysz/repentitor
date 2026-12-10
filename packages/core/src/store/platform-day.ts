import { z } from 'zod';
import { count, telemetrySchema } from './entry.ts';

export const platformDaySchema = z.strictObject({
  active: count,
  telemetry: telemetrySchema,
  weekActive: count.exactOptional(),
  modelLearners: count.exactOptional(),
  funnel: z.strictObject({ created: count, onboarded: count, answered: count, finished: count }).exactOptional(),
});

export type PlatformDay = z.infer<typeof platformDaySchema>;
