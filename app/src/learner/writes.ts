import { placeOf } from '@repentitor/core/entry/key';
import type { ReviewLogRecord } from '@repentitor/core/log/record';
import type { EntryState } from '@repentitor/core/srs/state';
import type { DayCounters } from '@repentitor/core/stats/day';
import { dayWrites } from '@repentitor/core/stats/flush';
import type { Buckets } from '@repentitor/core/stats/interval';
import { type Telemetry, telemetryIncrements } from '@repentitor/core/stats/telemetry';
import {
  learnerPath,
  progressPath,
  removedPath,
  reportPath,
  reviewLogPath,
  statsMonthPath,
  statsSummaryPath,
  wordPagePath,
} from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import type { StatsSummary } from '@repentitor/core/store/stats';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import type { Word, WordPage } from '@repentitor/core/store/words';
import type { Removals } from './apply.ts';
import type { WriteOp } from './port.ts';

export type Known = {
  progress: ReadonlySet<string>;
  months: ReadonlySet<string>;
  logDays: ReadonlySet<string>;
  removed: ReadonlySet<string>;
  words: ReadonlySet<string>;
};

type Field = WriteOp['fields'][number];

const value = (path: readonly string[], each: unknown): Field => ({ path, value: { kind: 'value', value: each } });

const schemaVersion = (): Field => value(['schemaVersion'], SCHEMA_VERSION);

const build = (path: string, known: boolean, fields: Field[]): WriteOp =>
  known ? { path, mode: 'update', fields } : { path, mode: 'merge', fields: [...fields, schemaVersion()] };

const progressOps = (uid: string, states: Readonly<Record<string, EntryState>>, known: Known): WriteOp[] => {
  const byLesson = new Map<string, Field[]>();
  for (const [key, state] of Object.entries(states)) {
    const place = placeOf(key);
    if (place.collection !== 'progress') continue;
    const fields = byLesson.get(place.doc) ?? [];
    fields.push(value([place.map, place.id], state));
    byLesson.set(place.doc, fields);
  }
  return [...byLesson].map(([lessonId, fields]) =>
    build(progressPath(uid, lessonId), known.progress.has(lessonId), [...fields, { path: ['updatedAt'], value: { kind: 'serverTime' } }]),
  );
};

const remove = (path: readonly string[]): Field => ({ path, value: { kind: 'delete' } });

const updatedAt = (): Field => ({ path: ['updatedAt'], value: { kind: 'serverTime' } });

const orphanDeletes = (page: WordPage | undefined, except?: string): Field[] =>
  Object.keys(page?.items ?? {})
    .filter((x) => x !== except && page?.words?.[x] === undefined)
    .flatMap((x) => [remove(['items', x]), remove(['explanations', x])]);

const ownStateOps = (
  uid: string,
  states: Readonly<Record<string, EntryState>>,
  pages: Readonly<Record<string, WordPage>>,
  known: Known,
): WriteOp[] => {
  const byPage = new Map<string, Field[]>();
  for (const [key, state] of Object.entries(states)) {
    const place = placeOf(key);
    if (place.collection !== 'words') continue;
    const pageId = Object.keys(pages).find((each) => pages[each]?.words?.[place.id] !== undefined);
    if (pageId === undefined) continue;
    const fields = byPage.get(pageId) ?? [];
    fields.push(value(['items', place.id], state));
    byPage.set(pageId, fields);
  }
  return [...byPage].map(([pageId, fields]) =>
    build(wordPagePath(uid, pageId), known.words.has(pageId), [...fields, ...orphanDeletes(pages[pageId]), updatedAt()]),
  );
};

export const hardOps = (uid: string, key: string, state: EntryState, pages: Readonly<Record<string, WordPage>>, known: Known): WriteOp[] => {
  const place = placeOf(key);
  if (place.collection !== 'progress') return ownStateOps(uid, { [key]: state }, pages, known);
  return [build(progressPath(uid, place.doc), known.progress.has(place.doc), [value([place.map, place.id, 'hard'], state.hard), updatedAt()])];
};

export const wordOps = (uid: string, pageId: string, id: string, word: Word | null, page: WordPage | undefined, known: Known): WriteOp => {
  const fields = word === null ? [remove(['words', id]), remove(['items', id]), remove(['explanations', id])] : [value(['words', id], word)];
  return build(wordPagePath(uid, pageId), known.words.has(pageId), [...fields, ...orphanDeletes(page, id), updatedAt()]);
};

export const removalOps = (uid: string, removals: Removals, known: Known): WriteOp[] => {
  const byLesson = new Map<string, Field[]>();
  for (const [key, at] of Object.entries(removals)) {
    const place = placeOf(key);
    if (place.collection !== 'progress') throw new Error(`${key}: not a lesson entry key`);
    const fields = byLesson.get(place.doc) ?? [];
    fields.push(at === null ? { path: [place.map, place.id], value: { kind: 'delete' } } : value([place.map, place.id], at));
    byLesson.set(place.doc, fields);
  }
  return [...byLesson].map(([lessonId, fields]) =>
    build(removedPath(uid, lessonId), known.removed.has(lessonId), [...fields, { path: ['updatedAt'], value: { kind: 'serverTime' } }]),
  );
};

export const answerOps = (input: {
  uid: string;
  day: string;
  states: Readonly<Record<string, EntryState>>;
  records: Readonly<Record<string, ReviewLogRecord>>;
  pages: Readonly<Record<string, WordPage>>;
  known: Known;
}): WriteOp[] => {
  const { uid, day, states, records, pages, known } = input;
  const ops = [...progressOps(uid, states, known), ...ownStateOps(uid, states, pages, known)];
  const log = Object.entries(records).map(([reviewId, record]) => value(['r', reviewId], record));
  if (log.length > 0) ops.push(build(reviewLogPath(uid, day), known.logDays.has(day), log));
  return ops;
};

export const flushOps = (input: {
  uid: string;
  day: string;
  counters: DayCounters;
  buckets: Buckets;
  telemetry: Telemetry | null;
  known: Known;
}): WriteOp[] => {
  const { uid, day, counters, buckets, telemetry, known } = input;
  const writes = dayWrites(day, counters, buckets);
  const fields: Field[] = writes.increments.map(({ path, value: by }) => ({ path, value: { kind: 'increment', by } }));
  if (writes.buckets !== null) fields.push(value(writes.buckets.path, writes.buckets.value));
  if (counters.n > 0) fields.push({ path: ['activeDays'], value: { kind: 'union', values: [day] } });
  if (telemetry !== null) {
    for (const { path, value: by } of telemetryIncrements(day, telemetry)) fields.push({ path, value: { kind: 'increment', by } });
  }
  if (fields.length === 0) return [];
  return [build(statsMonthPath(uid, writes.month), known.months.has(writes.month), fields)];
};

export const summaryOp = (uid: string, summary: StatsSummary): WriteOp => ({
  path: statsSummaryPath(uid),
  mode: 'set',
  fields: Object.entries(summary).map(([key, each]) => value([key], each)),
});

export type ReportFields = Omit<Report, 'createdAt' | 'status' | 'claudeVerdict' | 'resolution' | 'handling'>;

export type ReportCounters = { openReports: number; reportSeq: number };

export const reportOps = (uid: string, report: ReportFields, { openReports, reportSeq }: ReportCounters): WriteOp[] => [
  { path: learnerPath(uid), mode: 'update', fields: [value(['openReports'], openReports + 1), value(['reportSeq'], reportSeq + 1)] },
  {
    path: reportPath(uid, reportSeq + 1),
    mode: 'set',
    fields: [
      ...Object.entries(report).map(([name, each]) => value([name], each)),
      value(['status'], 'open'),
      { path: ['createdAt'], value: { kind: 'serverTime' } },
    ],
  },
];
