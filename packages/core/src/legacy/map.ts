import { z } from 'zod';
import { parseKey } from '../entry/key.ts';
import type { ReviewLogRecord } from '../log/record.ts';
import { ratingOf } from '../srs/outcome.ts';
import { RECENT_LIMIT } from '../srs/review.ts';
import type { Scheduler } from '../srs/scheduler.ts';
import { answeredEntry, type EntryState, newEntry } from '../srs/state.ts';
import { EDGES } from '../stats/interval.ts';

const BOX_DAYS = [0, ...EDGES];

const legacySrs = z.object({
  box: z
    .int()
    .min(0)
    .max(BOX_DAYS.length - 1),
  due: z.number(),
  seen: z.int().min(0).optional(),
  right: z.int().min(0).optional(),
  history: z.array(z.object({ t: z.number(), o: z.enum(['correct', 'typo', 'wrong']) })).optional(),
  updatedAt: z.number().optional(),
});

const legacyHard = z
  .object({ state: z.enum(['hard', 'off']), at: z.number().optional(), auto: z.boolean().optional(), explain: z.unknown().optional() })
  .nullable();

type LegacySrs = z.infer<typeof legacySrs>;

type Answered = { readonly box: number; readonly seen: number; readonly right: number; readonly updatedAt: number };

const parsed = <T>(schema: z.ZodType<T>, key: string, value: unknown): T => {
  const result = schema.safeParse(value, { reportInput: true });
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}, got ${JSON.stringify(issue.input)}`);
    throw new Error(`${key}: invalid legacy record: ${issues.join('; ')}`);
  }
  return result.data;
};

const answeredOf = (key: string, srs: LegacySrs): Answered | null => {
  const seen = srs.seen ?? 0;
  const right = srs.right ?? 0;
  if (right > seen) throw new Error(`${key}: legacy right ${right} above seen ${seen}`);
  if (srs.box > 0 && seen === 0) throw new Error(`${key}: legacy box ${srs.box} with no answers`);
  if (seen === 0) return null;
  if (srs.updatedAt === undefined) throw new Error(`${key}: legacy entry with answers has no updatedAt`);
  return { box: srs.box, seen, right, updatedAt: srs.updatedAt };
};

export const importLegacyEntry = (
  scheduler: Scheduler,
  key: string,
  srsInput: unknown,
  hardInput: unknown,
): { state: EntryState; records: Record<string, ReviewLogRecord>; explain: unknown } => {
  parseKey(key);
  const srs = parsed(legacySrs, key, srsInput);
  const hard = parsed(legacyHard, key, hardInput);
  const answered = answeredOf(key, srs);
  const history = srs.history ?? [];
  const rest = {
    recent: history.slice(-RECENT_LIMIT),
    hard: hard === null || answered === null ? null : { state: hard.state, at: hard.at ?? 0, auto: hard.auto ?? false },
  };
  const state: EntryState =
    answered === null
      ? { ...newEntry(scheduler, key, srs.due), ...rest }
      : answeredEntry(
          scheduler,
          key,
          {
            dueAt: srs.due,
            lastReviewAt: answered.updatedAt,
            intervalDays: BOX_DAYS[answered.box] ?? 0,
            reps: answered.seen,
            lapses: answered.seen - answered.right,
          },
          rest,
        );
  const records = Object.fromEntries(
    rest.recent.map(({ t, o }): [string, ReviewLogRecord] => [`${key}@${t}`, { k: key, t, g: ratingOf(o), o, ms: null, fix: null }]),
  );
  return { state, records, explain: hard?.explain ?? null };
};
