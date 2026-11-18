import { isDeepStrictEqual } from 'node:util';
import type { ReviewLogRecord } from '@repentitor/core/log/record';
import { mergeProgress, type ProgressCopy } from '@repentitor/core/progress/merge';
import type { EntryState } from '@repentitor/core/srs/state';
import type { StoredDay } from '@repentitor/core/stats/flush';
import type { Collection, ImportDoc } from './map.ts';

type Json = Record<string, unknown>;

type Counts = { added: number; replaced: number; keptDiffers: number; same: number; storedOnly: number };

export type MergeBalance = {
  readonly lessons: { added: number; kept: number; keptDiffers: number; explanationsAdded: number };
  readonly progress: Counts;
  readonly reviewLog: Counts;
  readonly stats: Counts;
};

const NONE: ProgressCopy = { entries: {}, log: {}, days: {} };

const mapOf = <T>(value: unknown): Record<string, T> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, T>) : {};

const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

const withMap = (key: string, value: Json): Json => (Object.keys(value).length > 0 ? { [key]: value } : {});

const progressOf = (stored: Json, imported: Json): Json => {
  const entries = (map: 'items' | 'exercises'): Json =>
    mergeProgress({ ...NONE, entries: mapOf<EntryState>(stored[map]) }, { ...NONE, entries: mapOf<EntryState>(imported[map]) }).entries;
  return { ...stored, ...imported, ...withMap('items', entries('items')), ...withMap('exercises', entries('exercises')) };
};

const reviewLogOf = (stored: Json, imported: Json): Json => ({
  ...stored,
  ...imported,
  r: mergeProgress({ ...NONE, log: mapOf<ReviewLogRecord>(stored.r) }, { ...NONE, log: mapOf<ReviewLogRecord>(imported.r) }).log,
});

const statsOf = (stored: Json, imported: Json): Json => {
  const days = mergeProgress({ ...NONE, days: mapOf<StoredDay>(stored.days) }, { ...NONE, days: mapOf<StoredDay>(imported.days) }).days;
  const activeDays = [...new Set([...listOf(stored.activeDays), ...listOf(imported.activeDays)])].sort();
  return { ...stored, ...imported, ...(activeDays.length > 0 ? { activeDays } : {}), ...withMap('days', days) };
};

const explanationCount = (explanations: Json): number =>
  Object.keys(mapOf(explanations.items)).length + Object.keys(mapOf(explanations.exercises)).length;

const lessonOf = (stored: Json, imported: Json): Json => {
  const storedExplanations = mapOf(stored.explanations);
  const importedExplanations = mapOf(imported.explanations);
  const added = (map: 'items' | 'exercises'): Json => ({ ...mapOf(importedExplanations[map]), ...mapOf(storedExplanations[map]) });
  const explanations = { ...storedExplanations, ...withMap('items', added('items')), ...withMap('exercises', added('exercises')) };
  if (explanationCount(explanations) === explanationCount(storedExplanations)) return stored;
  return { ...stored, explanations, updatedAt: imported.updatedAt };
};

const MERGES: Readonly<Record<Collection, (stored: Json, imported: Json) => Json>> = {
  lessons: lessonOf,
  progress: progressOf,
  reviewLog: reviewLogOf,
  stats: statsOf,
};

export const mergeDoc = (doc: ImportDoc, stored: Json | undefined): ImportDoc =>
  stored === undefined ? doc : { ...doc, data: MERGES[doc.collection](stored, doc.data) };

const counts = (): Counts => ({ added: 0, replaced: 0, keptDiffers: 0, same: 0, storedOnly: 0 });

export const emptyBalance = (): MergeBalance => ({
  lessons: { added: 0, kept: 0, keptDiffers: 0, explanationsAdded: 0 },
  progress: counts(),
  reviewLog: counts(),
  stats: counts(),
});

const MAPS: Readonly<Record<Exclude<Collection, 'lessons'>, readonly string[]>> = {
  progress: ['items', 'exercises'],
  reviewLog: ['r'],
  stats: ['days'],
};

const lessonContent = ({ explanations: _explanations, updatedAt: _updatedAt, ...content }: Json): Json => content;

const groupOf = (stored: Json, imported: Json, merged: Json, key: string): keyof Counts => {
  if (!Object.hasOwn(stored, key)) return 'added';
  if (!Object.hasOwn(imported, key)) return 'storedOnly';
  if (isDeepStrictEqual(stored[key], imported[key])) return 'same';
  return isDeepStrictEqual(merged[key], imported[key]) ? 'replaced' : 'keptDiffers';
};

export const addBalance = (balance: MergeBalance, doc: ImportDoc, stored: Json | undefined, merged: ImportDoc): void => {
  if (doc.collection === 'lessons') {
    if (stored === undefined) {
      balance.lessons.added++;
      return;
    }
    if (isDeepStrictEqual(lessonContent(stored), lessonContent(doc.data))) balance.lessons.kept++;
    else balance.lessons.keptDiffers++;
    balance.lessons.explanationsAdded += explanationCount(mapOf(merged.data.explanations)) - explanationCount(mapOf(stored.explanations));
    return;
  }
  for (const name of MAPS[doc.collection]) {
    const [before, imported, after] = [mapOf(stored?.[name]), mapOf(doc.data[name]), mapOf(merged.data[name])];
    for (const key of new Set([...Object.keys(before), ...Object.keys(imported)])) {
      balance[doc.collection][groupOf(before, imported, after, key)]++;
    }
  }
};
