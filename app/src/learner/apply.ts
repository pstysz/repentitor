import { exerciseKey, itemKey, placeOf } from '@repentitor/core/entry/key';
import type { EntryState } from '@repentitor/core/srs/state';
import { addCounters, type DayCounters, emptyCounters } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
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

export const itemKeysOf = (data: LearnerData): string[] =>
  Object.values(data.lessons).flatMap((lesson) => lesson.items.map((item) => itemKey(lesson.id, item.id)));

export const entryKeysOf = (data: LearnerData): string[] =>
  Object.values(data.lessons).flatMap((lesson) => [
    ...lesson.items.map((item) => itemKey(lesson.id, item.id)),
    ...lesson.exercises.map((exercise) => exerciseKey(lesson.id, exercise.id)),
  ]);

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

export const withDay = (data: LearnerData, day: string, counters: DayCounters, buckets: Buckets): LearnerData => {
  const { cat, ...flat } = counters;
  const answered = Object.values(flat).some((value) => value !== 0) || Object.values(cat).some(({ n, ok }) => n !== 0 || ok !== 0);
  if (!answered) return data;
  const month = day.slice(0, 7);
  const dd = day.slice(8);
  const stored = data.stats[month] ?? { schemaVersion: SCHEMA_VERSION };
  const before = stored.days?.[dd];
  const activeDays = stored.activeDays ?? [];
  const active = counters.n > 0 && !activeDays.includes(day) ? { activeDays: [...activeDays, day] } : {};
  return {
    ...data,
    stats: {
      ...data.stats,
      [month]: {
        ...stored,
        ...active,
        days: { ...stored.days, [dd]: { ...before, ...addCounters({ ...emptyCounters(), ...before }, counters), buckets } },
      },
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
