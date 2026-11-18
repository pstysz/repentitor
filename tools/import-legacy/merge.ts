import type { ReviewLogRecord } from '@repentitor/core/log/record';
import { mergeProgress, type ProgressCopy } from '@repentitor/core/progress/merge';
import type { EntryState } from '@repentitor/core/srs/state';
import type { StoredDay } from '@repentitor/core/stats/flush';
import type { Collection, ImportDoc } from './map.ts';

type Json = Record<string, unknown>;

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
