import { z } from 'zod';
import { epochMs, isCalendarDate, MONTH_KEY } from './ids.ts';

const cost = z.number().nonnegative();
const monthKey = z.string().regex(MONTH_KEY);
const dayKey = z.string().refine(isCalendarDate, 'must be a calendar date');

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
    reservations: z.record(z.string(), z.object({ maxCost: cost, at: epochMs, batch: z.boolean() })),
  }),
});

export const closedMonthSchema = z.object({ cost, adminCost: cost.optional() });

export type LearnerReservation = z.infer<typeof learnerReservationSchema>;
export type LearnerUsage = z.infer<typeof learnerUsageSchema>;
export type PlatformUsage = z.infer<typeof platformUsageSchema>;
export type ClosedMonth = z.infer<typeof closedMonthSchema>;
