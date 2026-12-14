import type { CardType } from '@repentitor/core/session/mix';
import type { Outcome } from '@repentitor/core/srs/outcome';
import { addTelemetry, SESSION_MODES, type SessionMode, type Telemetry } from '@repentitor/core/stats/telemetry';
import type { DayRow } from './port.ts';

const TELEMETRY_DAYS = 30;
const DAY_MS = 86_400_000;

const CARD_TYPES = ['vocab', 'cloze', 'fix', 'gap', 'choice', 'translate'] as const satisfies readonly CardType[];

export const OUTCOMES = ['correct', 'alt', 'typo', 'initials', 'hint', 'wrong', 'skip'] as const satisfies readonly Outcome[];

type Figures = { sessions: number; answers: number; l1: number; l2: number; ask: number; reports: number };

type Funnel = NonNullable<DayRow['funnel']>;

const total = (counts: readonly (number | undefined)[]): number => counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);

const figuresOf = ({ sessions, answers, hints, ask, reports }: Telemetry): Figures => ({
  sessions: total(Object.values(sessions ?? {})),
  answers: total(Object.values(answers ?? {}).flatMap((outcomes) => Object.values(outcomes ?? {}))),
  l1: hints?.l1 ?? 0,
  l2: hints?.l2 ?? 0,
  ask: ask ?? 0,
  reports: reports ?? 0,
});

export const dayWindow = (): string[] => {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return Array.from({ length: TELEMETRY_DAYS }, (_, i) => new Date(today - (TELEMETRY_DAYS - i) * DAY_MS).toISOString().slice(0, 10));
};

export const dailyOf = (rows: readonly DayRow[], days: readonly string[]): (Figures & { day: string })[] =>
  days.map((day) => ({ day, ...figuresOf(rows.find((candidate) => candidate.day === day)?.telemetry ?? {}) }));

export const totalsOf = (
  rows: readonly DayRow[],
): Figures & {
  modes: { mode: SessionMode; count: number }[];
  types: { type: CardType; total: number; counts: number[] }[];
} => {
  const sum = rows.reduce<Telemetry>((acc, { telemetry }) => addTelemetry(acc, telemetry), {});
  return {
    ...figuresOf(sum),
    modes: SESSION_MODES.map((mode) => ({ mode, count: sum.sessions?.[mode] ?? 0 })),
    types: CARD_TYPES.map((type) => {
      const counts = OUTCOMES.map((outcome) => sum.answers?.[type]?.[outcome] ?? 0);
      return { type, total: total(counts), counts };
    }),
  };
};

export const funnelOf = (rows: readonly DayRow[]): { day: string; funnel: Funnel } | null => {
  const last = rows.at(-1);
  return last?.funnel === undefined ? null : { day: last.day, funnel: last.funnel };
};
