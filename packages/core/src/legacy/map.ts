import { parseKey } from '../entry/key.ts';
import type { ReviewLogRecord } from '../log/record.ts';
import { type Outcome, ratingOf } from '../srs/outcome.ts';
import { firstRatings, type Scheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';

const BOX_DAYS = [0, 1, 3, 7, 16, 35, 90];
const FAST_RATIO = 0.8;
const LEGACY_OUTCOMES: readonly string[] = ['correct', 'typo', 'wrong'];
const HARD_STATES: readonly string[] = ['hard', 'off'];

export type LegacySrs = {
  readonly box: number;
  readonly due: number;
  readonly seen?: number;
  readonly right?: number;
  readonly history?: readonly { readonly t: number; readonly o: string }[];
  readonly updatedAt?: number;
};

export type LegacyHard = { readonly state: string; readonly at?: number; readonly auto?: boolean; readonly explain?: unknown };

type Answered = { readonly box: number; readonly seen: number; readonly right: number; readonly updatedAt: number };

const reviewedFields = (scheduler: Scheduler, srs: Answered): Partial<EntryState> => {
  const first = firstRatings(scheduler);
  const relearning = srs.box === 0;
  const days = BOX_DAYS[srs.box] ?? 0;
  const stability = relearning ? first.againStability : days;
  return {
    state: relearning ? 3 : 2,
    scheduleStatus: relearning ? 'learning' : 'review',
    stability,
    stabilityFast: relearning ? first.againStabilityFast : FAST_RATIO * stability,
    difficulty: srs.seen < 3 ? first.goodDifficulty : 1 + (9 * (srs.seen - srs.right)) / srs.seen,
    scheduledDays: days,
    lastReviewAt: srs.updatedAt,
    reps: srs.seen,
    lapses: srs.seen - srs.right,
  };
};

const answeredOf = (key: string, srs: LegacySrs): Answered | null => {
  if (!Number.isInteger(srs.box) || srs.box < 0 || srs.box >= BOX_DAYS.length) throw new Error(`${key}: unknown legacy box ${srs.box}`);
  const seen = srs.seen ?? 0;
  if (srs.box > 0 && seen === 0) throw new Error(`${key}: legacy box ${srs.box} with no answers`);
  if (seen === 0) return null;
  if (srs.updatedAt === undefined) throw new Error(`${key}: legacy entry with answers has no updatedAt`);
  return { box: srs.box, seen, right: srs.right ?? 0, updatedAt: srs.updatedAt };
};

export const importLegacyEntry = (
  scheduler: Scheduler,
  key: string,
  srs: LegacySrs,
  hard: LegacyHard | null,
): { state: EntryState; records: Record<string, ReviewLogRecord>; explain: unknown } => {
  parseKey(key);
  const answered = answeredOf(key, srs);
  const recent = (srs.history ?? []).map(({ t, o }) => {
    if (!LEGACY_OUTCOMES.includes(o)) throw new Error(`${key}: unknown legacy outcome "${o}"`);
    return { t, o: o as Outcome };
  });
  if (hard !== null && !HARD_STATES.includes(hard.state)) throw new Error(`${key}: unknown legacy hard state "${hard.state}"`);
  const state: EntryState = {
    ...newEntry(scheduler, key, srs.due),
    ...(answered === null ? {} : reviewedFields(scheduler, answered)),
    recent,
    hard: hard === null ? null : { state: hard.state as 'hard' | 'off', at: hard.at ?? 0, auto: hard.auto ?? false },
  };
  const records = Object.fromEntries(
    recent.map(({ t, o }): [string, ReviewLogRecord] => [`${key}@${t}`, { k: key, t, g: ratingOf(o), o, ms: null, fix: null }]),
  );
  return { state, records, explain: hard?.explain ?? null };
};
