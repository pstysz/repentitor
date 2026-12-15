import { z } from 'zod';
import { epochMs } from './ids.ts';

export const platformHealthSchema = z.looseObject({
  dailySumAt: epochMs.exactOptional(),
  imports: z.object({ oldestDeferredAt: epochMs.exactOptional() }).exactOptional(),
  budget: z.object({ ratio: z.number(), at: epochMs, costIntervalStart: epochMs }).exactOptional(),
});

export const budgetMessageSchema = z
  .looseObject({
    costAmount: z.number(),
    budgetAmount: z.number().positive(),
    costIntervalStart: z
      .string()
      .transform((value) => Date.parse(value))
      .pipe(epochMs),
    currencyCode: z.string().min(1),
  })
  .refine((message) => Number.isFinite(message.costAmount / message.budgetAmount), { path: ['budgetAmount'] });
