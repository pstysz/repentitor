import { exerciseKey, itemKey, ownKey, placeOf } from '@repentitor/core/entry/key';
import { withoutRemoved } from '@repentitor/core/session/removed';
import type { EntryState } from '@repentitor/core/srs/state';
import { addCounters, type DayCounters, emptyCounters, hasCounts } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
import { addTelemetry, type Telemetry, telemetryIncrements } from '@repentitor/core/stats/telemetry';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import type { Word, WordPage } from '@repentitor/core/store/words';
import type { LearnerData } from './port.ts';

export const trainable = (word: Word): boolean => word.en.trim() !== '';

export const pageOfWord = (data: LearnerData, id: string): string | undefined =>
  Object.entries(data.words).find(([, page]) => page.words?.[id] !== undefined)?.[0];

const trainableIds = (data: LearnerData): string[] =>
  Object.values(data.words).flatMap((page) => Object.entries(page.words ?? {}).flatMap(([id, word]) => (trainable(word) ? [id] : [])));

const ownKeysOf = (data: LearnerData): string[] => trainableIds(data).map(ownKey);

export const statesOf = (data: LearnerData): Record<string, EntryState> => {
  const states: Record<string, EntryState> = {};
  for (const [lessonId, progress] of Object.entries(data.progress)) {
    for (const [id, state] of Object.entries(progress.items ?? {})) states[itemKey(lessonId, id)] = state;
    for (const [id, state] of Object.entries(progress.exercises ?? {})) states[exerciseKey(lessonId, id)] = state;
  }
  for (const page of Object.values(data.words)) {
    for (const [id, word] of Object.entries(page.words ?? {})) {
      const state = page.items?.[id];
      if (state !== undefined && trainable(word)) states[ownKey(id)] = state;
    }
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

export const itemKeysOf = (data: LearnerData): string[] => [
  ...withoutRemoved(
    Object.values(data.lessons).flatMap((lesson) => lesson.items.map((item) => itemKey(lesson.id, item.id))),
    removedKeysOf(data),
  ),
  ...ownKeysOf(data),
];

export const entryKeysOf = (data: LearnerData): string[] => [
  ...withoutRemoved(
    Object.values(data.lessons).flatMap((lesson) => [
      ...lesson.items.map((item) => itemKey(lesson.id, item.id)),
      ...lesson.exercises.map((exercise) => exerciseKey(lesson.id, exercise.id)),
    ]),
    removedKeysOf(data),
  ),
  ...ownKeysOf(data),
];

export const withStates = (data: LearnerData, states: Readonly<Record<string, EntryState>>): LearnerData => {
  const progress = { ...data.progress };
  const words = { ...data.words };
  for (const [key, state] of Object.entries(states)) {
    const place = placeOf(key);
    if (place.collection === 'words') {
      const pageId = pageOfWord(data, place.id);
      const page = pageId === undefined ? undefined : words[pageId];
      if (pageId !== undefined && page !== undefined) words[pageId] = { ...page, items: { ...page.items, [place.id]: state } };
      continue;
    }
    const doc = progress[place.doc] ?? { schemaVersion: SCHEMA_VERSION, updatedAt: null };
    progress[place.doc] = { ...doc, [place.map]: { ...doc[place.map], [place.id]: state } };
  }
  return { ...data, progress, words };
};

const without = <T>(map: Readonly<Record<string, T>>, id: string): Record<string, T> => {
  const { [id]: _, ...rest } = map;
  return rest;
};

export const withWord = (data: LearnerData, pageId: string, id: string, word: Word | null): LearnerData => {
  const page: WordPage = data.words[pageId] ?? { schemaVersion: SCHEMA_VERSION, updatedAt: null };
  const next: WordPage =
    word === null
      ? {
          ...page,
          words: without(page.words ?? {}, id),
          ...(page.items === undefined ? {} : { items: without(page.items, id) }),
          ...(page.explanations === undefined ? {} : { explanations: without(page.explanations, id) }),
        }
      : { ...page, words: { ...page.words, [id]: word } };
  return { ...data, words: { ...data.words, [pageId]: next } };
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
    if (seen === null) return true;
    if (state.lastReviewAt === null) return false;
    if (state.lastReviewAt > seen) return true;
    if (state.lastReviewAt < seen) return false;
    const flagged = current[key]?.hard ?? null;
    if (state.hard === null) return flagged === null;
    return flagged === null || state.hard.at >= flagged.at;
  });
  return withStates(data, Object.fromEntries(newer));
};
