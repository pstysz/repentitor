import { z } from 'zod';
import { epochMs, isCalendarDate } from './ids.ts';

export const platformHealthSchema = z.looseObject({
  reportIssues: z.strictObject({ day: z.string().refine(isCalendarDate, 'must be a calendar date'), count: z.int().nonnegative() }).exactOptional(),
  dailySumAt: epochMs.exactOptional(),
  imports: z.object({ oldestDeferredAt: epochMs.exactOptional() }).exactOptional(),
  budget: z.object({ ratio: z.number(), at: epochMs, costIntervalStart: epochMs }).exactOptional(),
});

export const ERROR_FUNCTIONS = ['beforeUserCreated', 'clientError', 'budgetHandler', 'setServiceState', 'syncSource'] as const;
export type ErrorFunction = (typeof ERROR_FUNCTIONS)[number];

export const SYNC_RESULTS = ['ok', 'noChanges', 'waiting', 'limited', 'deferred', 'failed'] as const;
export type SyncResult = (typeof SYNC_RESULTS)[number];

const count = z.int().positive();

export const healthHourSchema = z.strictObject({
  errors: z.partialRecord(z.enum(ERROR_FUNCTIONS), count).exactOptional(),
  docs: z.strictObject({ ok: count.exactOptional(), failed: count.exactOptional() }).exactOptional(),
  sync: z.partialRecord(z.enum(SYNC_RESULTS), count).exactOptional(),
  fcm: z.strictObject({ sent: count.exactOptional(), failed: count.exactOptional() }).exactOptional(),
});

export type HealthHour = z.infer<typeof healthHourSchema>;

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
