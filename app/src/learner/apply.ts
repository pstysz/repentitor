import { exerciseKey, itemKey, placeOf } from '@repentitor/core/entry/key';
import { withoutRemoved } from '@repentitor/core/session/removed';
import type { EntryState } from '@repentitor/core/srs/state';
import { addCounters, type DayCounters, emptyCounters, hasCounts } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
import { addTelemetry, type Telemetry, telemetryIncrements } from '@repentitor/core/stats/telemetry';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import type { LearnerData } from './port.ts';

export const statesOf = (data: LearnerData): Record<string, EntryState> => {
  const states: Record<string, EntryState> = {};
  for (const [lessonId, progress] of Object.entries(data.progress)) {
    for (const [id, state] of Object.entries(progress.items ?? {})) states[itemKey(lessonId, id)] = state;
    for (const [id, state] of Object.entries(progress.exercises ?? {})) states[exerciseKey(lessonId, id)] = state;
  }
  return states;
};

export const removalsOf = (data: LearnerData): Record<string, number> => {
  const removals: Record<string, number> = {};
  for (const lesson of Object.values(data.lessons)) {
    const marks = data.removed[lesson.id];
    for (const item of lesson.items) {
      const at = marks?.items?.[item.id];
      if (at !== undefined) removals[itemKey(lesson.id, item.id)] = at;
    }
    for (const exercise of lesson.exercises) {
      const at = marks?.exercises?.[exercise.id];
      if (at !== undefined) removals[exerciseKey(lesson.id, exercise.id)] = at;
    }
  }
  return removals;
};

export const removedKeysOf = (data: LearnerData): ReadonlySet<string> => new Set(Object.keys(removalsOf(data)));

export const itemKeysOf = (data: LearnerData): string[] =>
  withoutRemoved(
    Object.values(data.lessons).flatMap((lesson) => lesson.items.map((item) => itemKey(lesson.id, item.id))),
    removedKeysOf(data),
  );

export const entryKeysOf = (data: LearnerData): string[] =>
  withoutRemoved(
    Object.values(data.lessons).flatMap((lesson) => [
      ...lesson.items.map((item) => itemKey(lesson.id, item.id)),
      ...lesson.exercises.map((exercise) => exerciseKey(lesson.id, exercise.id)),
    ]),
    removedKeysOf(data),
  );

export const withStates = (data: LearnerData, states: Readonly<Record<string, EntryState>>): LearnerData => {
  const progress = { ...data.progress };
  for (const [key, state] of Object.entries(states)) {
    const place = placeOf(key);
    if (place.collection !== 'progress') throw new Error(`${key}: not a progress key`);
    const doc = progress[place.doc] ?? { schemaVersion: SCHEMA_VERSION, updatedAt: null };
    progress[place.doc] = { ...doc, [place.map]: { ...doc[place.map], [place.id]: state } };
  }
  return { ...data, progress };
};

export type Removals = Readonly<Record<string, number | null>>;

export const withRemovals = (data: LearnerData, removals: Removals): LearnerData => {
  const removed = { ...data.removed };
  for (const [key, at] of Object.entries(removals)) {
    const place = placeOf(key);
    if (place.collection !== 'progress') throw new Error(`${key}: not a lesson entry key`);
    const doc = removed[place.doc] ?? { schemaVersion: SCHEMA_VERSION, updatedAt: null };
    const { [place.id]: _, ...rest } = doc[place.map] ?? {};
    removed[place.doc] = { ...doc, [place.map]: at === null ? rest : { ...rest, [place.id]: at } };
  }
  return { ...data, removed };
};

export const withDay = (data: LearnerData, day: string, counters: DayCounters, buckets: Buckets, telemetry: Telemetry | null): LearnerData => {
  const counted = hasCounts(counters);
  const telemetered = telemetry !== null && telemetryIncrements(day, telemetry).length > 0;
  if (!counted && !telemetered) return data;
  const month = day.slice(0, 7);
  const dd = day.slice(8);
  const stored = data.stats[month] ?? { schemaVersion: SCHEMA_VERSION };
  const before = stored.days?.[dd];
  const activeDays = stored.activeDays ?? [];
  const active = counters.n > 0 && !activeDays.includes(day) ? { activeDays: [...activeDays, day] } : {};
  const counts = counted ? { ...addCounters({ ...emptyCounters(), ...before }, counters), buckets } : {};
  const sums = telemetered ? { telemetry: addTelemetry(before?.telemetry ?? {}, telemetry) } : {};
  return {
    ...data,
    stats: {
      ...data.stats,
      [month]: { ...stored, ...active, days: { ...stored.days, [dd]: { ...before, ...counts, ...sums } } },
    },
  };
};

export const withNewer = (data: LearnerData, written: Readonly<Record<string, EntryState>>): LearnerData => {
  const current = statesOf(data);
  const newer = Object.entries(written).filter(([key, state]) => {
    const seen = current[key]?.lastReviewAt ?? null;
    return seen === null || (state.lastReviewAt !== null && state.lastReviewAt > seen);
  });
  return withStates(data, Object.fromEntries(newer));
};
