import { z } from 'zod';
import { storedDaySchema } from './entry.ts';
import { DAY_OF_MONTH, epochMs, isCalendarDate } from './ids.ts';

const dayKey = z.string().refine(isCalendarDate, 'must be a calendar date YYYY-MM-DD');
const count = z.int().nonnegative();

export const statsMonthSchema = z.strictObject({
  schemaVersion: z.literal(1),
  activeDays: z.array(dayKey).exactOptional(),
  days: z.record(z.string().regex(DAY_OF_MONTH), storedDaySchema).exactOptional(),
});

export type StatsMonth = z.infer<typeof statsMonthSchema>;

export const statsSummarySchema = z.strictObject({
  schemaVersion: z.literal(1),
  at: epochMs,
  streak: count,
  lastDay: dayKey.nullable(),
  due: count,
  hard: count,
});

export type StatsSummary = z.infer<typeof statsSummarySchema>;
