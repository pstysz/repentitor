import { z } from 'zod';
import { epochMs } from './ids.ts';

export const platformHealthSchema = z.looseObject({
  dailySumAt: epochMs.exactOptional(),
  imports: z.object({ oldestDeferredAt: epochMs.exactOptional() }).exactOptional(),
  budget: z.object({ ratio: z.number(), at: epochMs, costIntervalStart: epochMs }).exactOptional(),
});
