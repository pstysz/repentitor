import fixture from '../../../seed/legacy-review-state.json' with { type: 'json' };
import { importLegacyEntry } from './legacy/map.ts';
import type { Scheduler } from './srs/scheduler.ts';
import type { EntryState } from './srs/state.ts';
import { DAY } from './srs/time.ts';

export const NOW = Date.parse('2026-11-16T10:00:00Z');
export const BERLIN = 'Europe/Berlin';

type FixtureSrs = (typeof fixture.srs)[keyof typeof fixture.srs];

export const srsMap: Record<string, FixtureSrs> = fixture.srs;
export const hardMap: Record<string, unknown> = fixture.hard;

export const importFixture = (scheduler: Scheduler, key: string, legacy: unknown) => importLegacyEntry(scheduler, key, legacy, hardMap[key] ?? null);

export const reviewState = (stability: number, patch: Partial<EntryState> = {}): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability,
  stabilityFast: stability,
  difficulty: 5,
  scheduledDays: stability,
  learningStep: 0,
  reps: 4,
  lapses: 1,
  lastReviewAt: NOW - stability * DAY,
  dueAt: NOW,
  v: 1,
  recent: [],
  hard: null,
  ...patch,
});
