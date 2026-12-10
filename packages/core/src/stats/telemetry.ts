import type { CardType } from '../session/mix.ts';
import type { Outcome } from '../srs/outcome.ts';
import type { FieldWrite } from './flush.ts';

export const SESSION_MODES = ['quick', 'review', 'random', 'lesson', 'redo', 'own', 'weak', 'hard'] as const;

export type SessionMode = (typeof SESSION_MODES)[number];

export type Telemetry = {
  readonly sessions?: Readonly<Partial<Record<string, number>>>;
  readonly answers?: Readonly<Partial<Record<CardType, Readonly<Partial<Record<Outcome, number>>>>>>;
  readonly hints?: Readonly<{ l1?: number; l2?: number }>;
  readonly ask?: number;
  readonly reports?: number;
};

type Tree = { readonly [key: string]: number | Tree };

const sum = (a: Tree, b: Tree): Tree => {
  const merged: Record<string, number | Tree> = { ...a };
  for (const [key, value] of Object.entries(b)) {
    const current = merged[key];
    merged[key] = typeof value === 'number' ? ((current as number | undefined) ?? 0) + value : sum((current as Tree | undefined) ?? {}, value);
  }
  return merged;
};

const leaves = (tree: Tree, path: readonly string[]): FieldWrite<number>[] =>
  Object.entries(tree).flatMap(([key, value]) => (typeof value === 'number' ? [{ path: [...path, key], value }] : leaves(value, [...path, key])));

export const addTelemetry = (a: Telemetry, b: Telemetry): Telemetry => sum(a as Tree, b as Tree) as Telemetry;

export const answerTelemetry = (type: CardType, outcome: Outcome): Telemetry => ({ answers: { [type]: { [outcome]: 1 } } });

export const HINT_TELEMETRY: Telemetry = { hints: { l1: 1 } };

export const DESCRIBE_TELEMETRY: Telemetry = { hints: { l2: 1 } };

export const ASK_TELEMETRY: Telemetry = { ask: 1 };

export const REPORT_TELEMETRY: Telemetry = { reports: 1 };

export const sessionTelemetry = (mode: SessionMode): Telemetry => ({ sessions: { [mode]: 1 } });

export const telemetryIncrements = (day: string, telemetry: Telemetry): FieldWrite<number>[] =>
  leaves(telemetry as Tree, ['days', day.slice(8), 'telemetry']);
