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
  readonly seen: number;
  readonly right: number;
  readonly history: readonly { readonly t: number; readonly o: string }[];
  readonly updatedAt: number;
};

export type LegacyHard = { readonly state: string; readonly at: number; readonly auto?: boolean; readonly explain?: unknown };

const difficultyOf = (scheduler: Scheduler, seen: number, right: number): number => {
  if (seen === 0) return 0;
  if (seen < 3) return firstRatings(scheduler).goodDifficulty;
  return 1 + (9 * (seen - right)) / seen;
};

const reviewedFields = (scheduler: Scheduler, srs: LegacySrs): Partial<EntryState> => {
  const first = firstRatings(scheduler);
  const relearning = srs.box === 0;
  const days = BOX_DAYS[srs.box] ?? 0;
  const stability = relearning ? first.againStability : days;
  return {
    state: relearning ? 3 : 2,
    scheduleStatus: relearning ? 'learning' : 'review',
    stability,
    stabilityFast: relearning ? first.againStabilityFast : FAST_RATIO * stability,
    difficulty: difficultyOf(scheduler, srs.seen, srs.right),
    scheduledDays: days,
    lastReviewAt: srs.updatedAt,
    reps: srs.seen,
    lapses: srs.seen - srs.right,
  };
};

export const importLegacyEntry = (
  scheduler: Scheduler,
  key: string,
  srs: LegacySrs,
  hard: LegacyHard | null,
): { state: EntryState; records: Record<string, ReviewLogRecord>; explain: unknown } => {
  if (!Number.isInteger(srs.box) || srs.box < 0 || srs.box >= BOX_DAYS.length) throw new Error(`${key}: unknown legacy box ${srs.box}`);
  if (srs.box > 0 && srs.seen === 0) throw new Error(`${key}: legacy box ${srs.box} with no answers`);
  const recent = srs.history.map(({ t, o }) => {
    if (!LEGACY_OUTCOMES.includes(o)) throw new Error(`${key}: unknown legacy outcome "${o}"`);
    return { t, o: o as Outcome };
  });
  if (hard !== null && !HARD_STATES.includes(hard.state)) throw new Error(`${key}: unknown legacy hard state "${hard.state}"`);
  const state: EntryState = {
    ...newEntry(scheduler, key, srs.due),
    ...(srs.seen > 0 ? reviewedFields(scheduler, srs) : {}),
    recent,
    hard: hard === null ? null : { state: hard.state as 'hard' | 'off', at: hard.at, auto: hard.auto ?? false },
  };
  const records = Object.fromEntries(
    recent.map(({ t, o }): [string, ReviewLogRecord] => [`${key}@${t}`, { k: key, t, g: ratingOf(o), o, ms: null, fix: null }]),
  );
  return { state, records, explain: hard?.explain ?? null };
};
