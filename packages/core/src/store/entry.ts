import { z } from 'zod';
import { ratingOf } from '../srs/outcome.ts';
import { RECENT_LIMIT } from '../srs/review.ts';
import { entryKey, epochMs } from './ids.ts';

const ratedOutcome = z.enum(['correct', 'alt', 'typo', 'initials', 'hint', 'wrong']);
const outcome = z.enum([...ratedOutcome.options, 'skip']);
const count = z.int().nonnegative();

export const entryStateSchema = z.strictObject({
  state: z.literal([0, 1, 2, 3]),
  scheduleStatus: z.enum(['new', 'learning', 'review']),
  stability: z.number(),
  stabilityFast: z.number(),
  difficulty: z.number(),
  dueAt: epochMs,
  lastReviewAt: epochMs.nullable(),
  reps: count,
  lapses: count,
  scheduledDays: z.number(),
  learningStep: count,
  v: z.literal(1),
  recent: z
    .array(z.strictObject({ t: epochMs, o: ratedOutcome }).readonly())
    .max(RECENT_LIMIT)
    .readonly(),
  hard: z
    .strictObject({ state: z.enum(['hard', 'off']), at: epochMs, auto: z.boolean() })
    .readonly()
    .nullable(),
});

export const reviewLogRecordSchema = z
  .strictObject({
    k: entryKey,
    t: epochMs,
    g: z.literal([1, 2, 3]).nullable(),
    o: outcome,
    ms: z.number().nullable(),
    fix: z.string().nullable(),
  })
  .refine((record) => (record.o === 'skip' ? record.g === null : record.g === ratingOf(record.o)), {
    path: ['g'],
    message: 'must equal the rating of o',
  })
  .readonly();

const categoryCounters = z.strictObject({ n: z.int(), ok: z.int() }).readonly();

const telemetrySchema = z
  .strictObject({
    sessions: z
      .partialRecord(z.enum(['quick', 'review', 'random', 'lesson', 'redo']), count)
      .readonly()
      .exactOptional(),
    answers: z
      .partialRecord(z.enum(['vocab', 'cloze', 'fix', 'gap', 'choice', 'translate']), z.partialRecord(outcome, count).readonly())
      .readonly()
      .exactOptional(),
    hints: z.strictObject({ l1: count.exactOptional(), l2: count.exactOptional() }).readonly().exactOptional(),
    ask: count.exactOptional(),
    reports: count.exactOptional(),
  })
  .readonly();

export const storedDaySchema = z
  .strictObject({
    n: z.int().exactOptional(),
    ok: z.int().exactOptional(),
    typo: z.int().exactOptional(),
    wrong: z.int().exactOptional(),
    hint: z.int().exactOptional(),
    ms: z.number().exactOptional(),
    skip: z.int().exactOptional(),
    cat: z
      .partialRecord(z.enum(['vocab', 'corr', 'gram']), categoryCounters)
      .readonly()
      .exactOptional(),
    buckets: z.tuple([count, count, count, count, count, count, count]).readonly().exactOptional(),
    approx: z.literal(true).exactOptional(),
    telemetry: telemetrySchema.exactOptional(),
  })
  .readonly();
