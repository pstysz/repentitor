import { z } from 'zod';
import { epochMs, isCalendarDate, MONTH_KEY } from './ids.ts';

const cost = z.number().nonnegative();
const monthKey = z.string().regex(MONTH_KEY);
const dayKey = z.string().refine(isCalendarDate, 'must be a calendar date');

export const FAILURE_CLASSES = ['refusal', 'truncated', 'stopped', 'schema', 'api'] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

const HOUR_KEY = /^\d{4}-(0[1-9]|1[0-2])-\d{2}T([01]\d|2[0-3])$/;
const MAX_HOURS = 744;

const hourKey = z
  .string()
  .regex(HOUR_KEY)
  .refine((key) => isCalendarDate(key.slice(0, 10)), 'must be a calendar date');

const hourBucketSchema = z.strictObject({
  cost,
  adminCost: cost,
  requests: z.int().nonnegative(),
  failed: z.partialRecord(z.enum(FAILURE_CLASSES), z.int().positive()),
});

const hours = z.record(hourKey, hourBucketSchema).refine((record) => Object.keys(record).length <= MAX_HOURS, `holds at most ${MAX_HOURS} hours`);

export const learnerReservationSchema = z.object({
  key: z.string(),
  maxCost: cost,
  at: epochMs,
  budget: z.enum(['firstImport', 'sync', 'interactive']),
  batch: z.boolean(),
});

export const learnerUsageSchema = z.looseObject({
  weekOneEnd: epochMs,
  current: z.looseObject({
    day: dayKey,
    requests: z.int().nonnegative(),
    month: monthKey,
    cost,
    weekOneCost: cost,
    minute: z.int().nonnegative(),
    burst: z.int().nonnegative(),
    reservations: z.record(z.string(), learnerReservationSchema),
  }),
});

export const platformUsageSchema = z.looseObject({
  current: z.looseObject({
    month: monthKey,
    cost,
    adminCost: cost.optional(),
    hours: hours.optional(),
    importPool: z.object({ day: dayKey, cost, waiting: z.int() }).exactOptional(),
    reservations: z.record(z.string(), z.object({ maxCost: cost, at: epochMs, batch: z.boolean(), pool: z.literal(true).exactOptional() })),
  }),
});

export const closedMonthSchema = z.object({ cost, adminCost: cost.optional(), hours: hours.optional() });

export type LearnerReservation = z.infer<typeof learnerReservationSchema>;
export type LearnerUsage = z.infer<typeof learnerUsageSchema>;
export type PlatformUsage = z.infer<typeof platformUsageSchema>;
export type ClosedMonth = z.infer<typeof closedMonthSchema>;
