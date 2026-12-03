import { z } from 'zod';
import { storedDaySchema } from './entry.ts';
import { DAY_OF_MONTH, epochMs, isCalendarDate } from './ids.ts';
import { SCHEMA_VERSION } from './version.ts';
import { learner } from './writer.ts';

const dayKey = z.string().refine(isCalendarDate, 'must be a calendar date YYYY-MM-DD');
const count = z.int().nonnegative();

export const statsMonthSchema = z.strictObject({
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  activeDays: learner(z.array(dayKey).exactOptional()),
  days: learner(z.record(z.string().regex(DAY_OF_MONTH), storedDaySchema).exactOptional()),
});

export type StatsMonth = z.infer<typeof statsMonthSchema>;

export const statsSummarySchema = z.strictObject({
  schemaVersion: learner(z.literal(SCHEMA_VERSION)),
  at: learner(epochMs),
  streak: learner(count),
  lastDay: learner(dayKey.nullable()),
  due: learner(count),
  hard: learner(count),
  forecast: learner(z.tuple([count, count, count, count, count, count, count]).readonly().exactOptional()),
});

export type StatsSummary = z.infer<typeof statsSummarySchema>;
