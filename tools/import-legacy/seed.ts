import { createHash } from 'node:crypto';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { flattenDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { splitSections } from '@repentitor/core/lesson/split';
import { docLinkPath, sourcePath } from '@repentitor/core/store/paths';
import type { SectionState, SourceState } from '@repentitor/pipeline/run';
import { isMap, listOf, mapOf } from './map.ts';

const MIN_SETTLE_MS = 3_600_000;
const SETTLED_RESULTS: readonly unknown[] = ['ok', 'no-changes'];

export type SeedInput = { readonly docId: string; readonly key: string; readonly doc: GoogleDoc; readonly modifiedTime: string };

export type SeedCondition = {
  readonly holds: boolean;
  readonly modifiedTime: string;
  readonly lastSyncAt: unknown;
  readonly lastResult: unknown;
};

export type SeedPlan = { readonly state: SourceState; readonly withoutHash: readonly string[] };

export type RefusalInput = {
  readonly uid: string;
  readonly key: string;
  readonly stored: Readonly<Record<string, unknown>> | undefined;
  readonly docLinkExists: boolean;
  readonly sourceIds: readonly string[];
};

export type ExitInput = {
  readonly dryRun: boolean;
  readonly failures: number;
  readonly condition: { readonly holds: boolean } | null;
  readonly refusal: string | null;
};

export const docKey = (docId: string): string => createHash('sha256').update(docId).digest('hex');

export const seedInput = (doc: unknown, meta: unknown): SeedInput => {
  const { documentId, body } = mapOf(doc);
  if (typeof documentId !== 'string' || documentId === '') throw new Error('--doc: no documentId string');
  if (!Array.isArray(mapOf(body).content)) throw new Error('--doc: no body.content list');
  if (!isMap(meta)) throw new Error('--doc-meta: not a JSON object');
  const { id, modifiedTime } = meta;
  if (typeof modifiedTime !== 'string') throw new Error('--doc-meta: no modifiedTime string');
  if (id !== documentId) throw new Error(`--doc-meta id ${JSON.stringify(id)} differs from the --doc documentId ${JSON.stringify(documentId)}`);
  return { docId: documentId, key: docKey(documentId), doc: doc as GoogleDoc, modifiedTime };
};

export const seedCondition = (data: unknown, modifiedTime: string): SeedCondition => {
  const { lastSyncAt, lastResult } = mapOf(mapOf(mapOf(data).student).sync);
  const gap = typeof lastSyncAt === 'string' ? Date.parse(lastSyncAt) - Date.parse(modifiedTime) : Number.NaN;
  return {
    holds: gap >= MIN_SETTLE_MS && SETTLED_RESULTS.includes(lastResult),
    modifiedTime,
    lastSyncAt: lastSyncAt ?? null,
    lastResult: lastResult ?? null,
  };
};

export const seedState = async (doc: GoogleDoc, data: unknown): Promise<SeedPlan> => {
  const { sections, duplicates } = splitSections(flattenDoc(doc));
  if (duplicates.length > 0) throw new Error(`duplicate section headings: ${duplicates.join(', ')}`);
  const lessonIds = new Set(listOf(mapOf(data).lessons).map((lesson) => mapOf(lesson).id));
  const states: Record<string, SectionState> = {};
  const withoutHash: string[] = [];
  for (const { id, text } of sections) {
    if (lessonIds.has(id)) states[id] = { hash: await hashSection(text) };
    else {
      states[id] = {};
      withoutHash.push(id);
    }
  }
  return { state: { sections: states }, withoutHash };
};

export const mergeStates = (planned: SourceState, stored: SourceState | undefined): SourceState => ({
  sections: { ...planned.sections, ...stored?.sections },
});

export const refusalOf = ({ uid, key, stored, docLinkExists, sourceIds }: RefusalInput): string | null => {
  const path = sourcePath(uid, key);
  const extra = Object.keys(stored ?? {}).filter((field) => field !== 'sections');
  if (extra.length > 0) return `${path}: the source holds ${extra.join(', ')}, so a Doc link is set and the seed does not touch it`;
  if (docLinkExists) return `${docLinkPath(key)}: a Doc link entry exists for this Doc`;
  const other = sourceIds.filter((id) => id !== key);
  if (other.length > 0) return `${path}: the account has another source, ${other.join(', ')}`;
  return null;
};

export const exitCodeOf = ({ dryRun, failures, condition, refusal }: ExitInput): 0 | 1 => {
  if (failures > 0 || refusal !== null) return 1;
  return !dryRun && condition !== null && !condition.holds ? 1 : 0;
};
