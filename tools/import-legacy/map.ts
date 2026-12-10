import { itemKey, parseKey } from '@repentitor/core/entry/key';
import { importLegacyEntry } from '@repentitor/core/legacy/map';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import type { ReviewLogRecord } from '@repentitor/core/log/record';
import type { Scheduler } from '@repentitor/core/srs/scheduler';
import type { EntryState } from '@repentitor/core/srs/state';
import { emptyCounters, type ItemKind } from '@repentitor/core/stats/day';
import { dayKey, type StoredDay } from '@repentitor/core/stats/flush';
import { rebuildDays } from '@repentitor/core/stats/rebuild';
import { entryStateSchema, reviewLogRecordSchema, storedDaySchema } from '@repentitor/core/store/entry';
import { entryKey, isCalendarDate } from '@repentitor/core/store/ids';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { lessonPath, progressPath, reviewLogPath, statsMonthPath } from '@repentitor/core/store/paths';
import { progressSchema } from '@repentitor/core/store/progress';
import { reviewLogDaySchema } from '@repentitor/core/store/review-log';
import { statsMonthSchema } from '@repentitor/core/store/stats';

export const STORED_DAYS_FROM = '2026-11-02';
export const OWN = 'own:';
const LAST_ANSWER_TIME = Date.UTC(9999, 11, 31);
const SOURCES = new Set(['tutor', 'homework', 'claude']);
const ENTRY_ERRORS: readonly (readonly [RegExp, string])[] = [
  [/: invalid legacy record: /, 'invalid legacy record'],
  [/: legacy right .* above seen /, 'right above seen'],
  [/: legacy box .* with no answers$/, 'box above 0 with no answers'],
  [/: legacy entry with answers has no updatedAt$/, 'answers without updatedAt'],
  [/^Expected valid Date$/, 'invalid date'],
];

type Json = Record<string, unknown>;
type Issue = { readonly path: readonly PropertyKey[]; readonly code: string; readonly message: string };
type Result = { readonly success: boolean; readonly error?: { readonly issues: readonly Issue[] } | undefined };
type Split<T> = { items?: Record<string, T>; exercises?: Record<string, T> };
type Lessons = { readonly valid: ReadonlyMap<string, Lesson>; readonly failed: ReadonlySet<string> };
export type LegacyExport = { readonly lessons: readonly unknown[]; readonly srs: Json; readonly hard: Json; readonly days: Json };

export type Collection = 'lessons' | 'progress' | 'reviewLog' | 'stats';

export type ImportDoc = { readonly collection: Collection; readonly path: string; readonly data: Json };

export type ImportReport = {
  readonly counts: Readonly<Record<Collection, number>>;
  readonly dropped: { readonly entries: number; readonly hardFlags: number };
  readonly own: { readonly entries: number; readonly hardFlags: number };
  readonly failures: Readonly<Record<string, number>>;
};

type Context = {
  readonly timeZone: string;
  readonly scheduler: Scheduler;
  readonly fail: (kind: string) => void;
  readonly dropped: { entries: number; hardFlags: number };
  readonly own: { entries: number; hardFlags: number };
};

type Entries = {
  readonly states: Record<string, EntryState>;
  readonly progress: Map<string, Split<EntryState>>;
  readonly explanations: Map<string, Split<unknown>>;
  readonly records: Map<string, Record<string, ReviewLogRecord>>;
};

export const isMap = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

export const mapOf = <T = unknown>(value: unknown): Record<string, T> => (isMap(value) ? (value as Record<string, T>) : {});

export const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const sorted = (map: Json): [string, unknown][] => Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1));

const kindsOf = (scope: string, issues: readonly Issue[], depth: number): string[] =>
  issues.map((issue) => {
    const path = issue.path
      .slice(0, depth)
      .map((part) => (typeof part === 'number' ? '*' : String(part)))
      .join('.');
    return [`${scope}:`, path, issue.code === 'custom' ? issue.message : issue.code].filter((part) => part !== '').join(' ');
  });

const SCHEMAS: Readonly<Record<Collection, { readonly safeParse: (value: unknown) => Result }>> = {
  lessons: lessonDocSchema,
  progress: progressSchema,
  reviewLog: reviewLogDaySchema,
  stats: statsMonthSchema,
};

export const docFailures = (doc: ImportDoc): string[] => kindsOf(doc.collection, SCHEMAS[doc.collection].safeParse(doc.data).error?.issues ?? [], 1);

const passes = (ctx: Context, scope: string, result: Result, depth = Number.POSITIVE_INFINITY): boolean => {
  for (const kind of kindsOf(scope, result.error?.issues ?? [], depth)) ctx.fail(kind);
  return result.success;
};

const exportOf = (ctx: Context, data: unknown): LegacyExport | null => {
  if (!isMap(data)) {
    ctx.fail('export: must be a map');
    return null;
  }
  const problems = [
    data.schemaVersion === 1 ? null : 'schemaVersion must be 1',
    Array.isArray(data.lessons) ? null : 'lessons must be an array',
    ...['srs', 'hard', 'days'].map((key) => (isMap(data[key]) ? null : `${key} must be a map`)),
  ].filter((problem) => problem !== null);
  for (const problem of problems) ctx.fail(`export: ${problem}`);
  return problems.length === 0 ? (data as LegacyExport) : null;
};

const withNative = (entry: Json): Json => {
  if (!('pl' in entry)) return entry;
  const { pl, ...rest } = entry;
  return { ...rest, native: pl };
};

const withSource = (entry: Json): Json => ({ ...entry, source: SOURCES.has(String(entry.source)) ? entry.source : 'tutor' });

const withAlt = (item: Json): Json => ('alt' in item ? item : { ...item, alt: [] });

const withoutEmptyAccept = (exercise: Json): Json => {
  if (!Array.isArray(exercise.accept) || exercise.accept.length > 0) return exercise;
  const { accept: _accept, ...rest } = exercise;
  return rest;
};

const withoutEmptyContext = (item: Json): Json => {
  if (item.context !== '') return item;
  const { context: _context, ...rest } = item;
  return rest;
};

const legacyExercise = (exercise: Json): Json => {
  if (exercise.type === 'translate') return withNative(exercise);
  return exercise.type === 'choice' ? withoutEmptyAccept(exercise) : exercise;
};

const mapList = (list: unknown, mapEntry: (entry: Json) => Json): unknown =>
  Array.isArray(list) ? list.map((entry) => (isMap(entry) ? mapEntry(entry) : entry)) : list;

const legacyLesson = (raw: unknown): unknown =>
  isMap(raw)
    ? {
        ...raw,
        items: mapList(raw.items, (item) => withSource(withNative(withAlt(withoutEmptyContext(item))))),
        grammar: mapList(raw.grammar, withSource),
        exercises: mapList(raw.exercises, legacyExercise),
      }
    : raw;

const lessonsOf = (ctx: Context, raws: readonly unknown[]): Lessons => {
  const valid = new Map<string, Lesson>();
  const failed = new Set<string>();
  for (const raw of raws) {
    const result = lessonSchema.safeParse(legacyLesson(raw));
    if (!passes(ctx, 'lesson', result) || result.data === undefined) {
      if (isMap(raw) && typeof raw.id === 'string') failed.add(raw.id);
    } else if (valid.has(result.data.id)) ctx.fail('lesson: repeated id');
    else valid.set(result.data.id, result.data);
  }
  return { valid, failed };
};

const placed = (lessons: ReadonlyMap<string, Lesson>, key: string): { lessonId: string; map: 'items' | 'exercises'; id: string } | null => {
  const entry = parseKey(key);
  if (entry.kind === 'own') return null;
  const lesson = lessons.get(entry.lessonId);
  const list: readonly { id: string }[] = (entry.kind === 'item' ? lesson?.items : lesson?.exercises) ?? [];
  return list.some(({ id }) => id === entry.id)
    ? { lessonId: entry.lessonId, map: entry.kind === 'item' ? 'items' : 'exercises', id: entry.id }
    : null;
};

const lessonIdOf = (key: string): string => {
  const entry = parseKey(key);
  return entry.kind === 'own' ? '' : entry.lessonId;
};

const flagOf = (legacy: LegacyExport, key: string): unknown => (Object.hasOwn(legacy.hard, key) ? (legacy.hard[key] ?? null) : null);

const entryErrorKind = (error: unknown): string => {
  const message = error instanceof Error ? error.message : '';
  return `entry: ${ENTRY_ERRORS.find(([pattern]) => pattern.test(message))?.[1] ?? 'unknown error'}`;
};

const put = <T>(target: Map<string, Split<T>>, lessonId: string, map: 'items' | 'exercises', id: string, value: T): void => {
  const split = target.get(lessonId) ?? {};
  split[map] ??= {};
  split[map][id] = value;
  target.set(lessonId, split);
};

const mappedEntry = (ctx: Context, key: string, srs: unknown, hard: unknown): ReturnType<typeof importLegacyEntry> | null => {
  try {
    const mapped = importLegacyEntry(ctx.scheduler, key, srs, hard);
    if (mapped.state.recent.every(({ t }) => t >= 0 && t < LAST_ANSWER_TIME)) return mapped;
    ctx.fail('entry: answer time out of range');
  } catch (error) {
    ctx.fail(entryErrorKind(error));
  }
  return null;
};

const keepEntry = (ctx: Context, entries: Entries, place: NonNullable<ReturnType<typeof placed>>, mapped: ReturnType<typeof importLegacyEntry>) => {
  const { state, records, explain } = mapped;
  if (passes(ctx, 'progress', entryStateSchema.safeParse(state))) put(entries.progress, place.lessonId, place.map, place.id, state);
  if (state.hard !== null && explain !== null) put(entries.explanations, place.lessonId, place.map, place.id, explain);
  for (const [reviewId, record] of Object.entries(records)) {
    if (!passes(ctx, 'reviewLog', reviewLogRecordSchema.safeParse(record))) continue;
    const day = dayKey(record.t, ctx.timeZone);
    const log = entries.records.get(day) ?? {};
    log[reviewId] = record;
    entries.records.set(day, log);
  }
};

const addOwnEntry = (ctx: Context, entries: Entries, srs: unknown, hard: unknown): void => {
  // Legacy own word ids are UUIDs, longer than an entry id. The stand-in key only feeds the day rebuild.
  const standIn = `${OWN}w${ctx.own.entries++}`;
  const mapped = mappedEntry(ctx, standIn, srs, hard);
  if (mapped !== null) entries.states[standIn] = mapped.state;
};

const addLessonEntry = (ctx: Context, entries: Entries, lessons: Lessons, key: string, srs: unknown, hard: unknown): void => {
  if (!entryKey.safeParse(key).success) {
    ctx.fail('entry: not an entry key');
    return;
  }
  const mapped = mappedEntry(ctx, key, srs, hard);
  if (mapped === null) return;
  entries.states[key] = mapped.state;
  if (lessons.failed.has(lessonIdOf(key))) return;
  const place = placed(lessons.valid, key);
  if (place === null) ctx.dropped.entries++;
  else keepEntry(ctx, entries, place, mapped);
  if (hard !== null && (place === null || mapped.state.hard === null)) ctx.dropped.hardFlags++;
};

const entriesOf = (ctx: Context, legacy: LegacyExport, lessons: Lessons): Entries => {
  const entries: Entries = { states: {}, progress: new Map(), explanations: new Map(), records: new Map() };
  for (const [key, srs] of sorted(legacy.srs)) {
    const hard = flagOf(legacy, key);
    if (key.startsWith(OWN)) addOwnEntry(ctx, entries, srs, hard);
    else addLessonEntry(ctx, entries, lessons, key, srs, hard);
  }
  return entries;
};

const countFlags = (ctx: Context, legacy: LegacyExport, lessons: Lessons): void => {
  for (const [key, flag] of sorted(legacy.hard)) {
    if (flag === null) continue;
    if (key.startsWith(OWN)) ctx.own.hardFlags++;
    else if (Object.hasOwn(legacy.srs, key)) continue;
    else if (!entryKey.safeParse(key).success) ctx.fail('hard: not an entry key');
    else if (!lessons.failed.has(lessonIdOf(key))) ctx.dropped.hardFlags++;
  }
};

const copiedDay = (raw: unknown): unknown => {
  if (!isMap(raw)) return raw;
  const { boxes, updatedAt: _updatedAt, ...rest } = raw;
  return { ...emptyCounters(), ...rest, ...(boxes === undefined ? {} : { buckets: boxes }) };
};

const daysOf = (ctx: Context, legacy: LegacyExport, entries: Entries, lessons: Lessons): [string, StoredDay][] => {
  const kinds: Record<string, ItemKind> = {};
  for (const lesson of lessons.valid.values()) for (const item of lesson.items) kinds[itemKey(lesson.id, item.id)] = item.kind;
  const rebuilt = rebuildDays({ entries: entries.states, stored: {}, timeZone: ctx.timeZone, kinds });
  const days: [string, unknown][] = Object.entries(rebuilt).filter(([day]) => day < STORED_DAYS_FROM);
  for (const [day, raw] of sorted(legacy.days)) {
    if (!isCalendarDate(day)) ctx.fail('stats: not a day key');
    else if (day >= STORED_DAYS_FROM) days.push([day, copiedDay(raw)]);
  }
  return days.filter((day): day is [string, StoredDay] => passes(ctx, 'stats', storedDaySchema.safeParse(day[1]), 1));
};

const monthsOf = (days: readonly [string, StoredDay][]): Map<string, Json> => {
  const months = new Map<string, { activeDays: string[]; days: Record<string, StoredDay> }>();
  for (const [day, counters] of [...days].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const month = months.get(day.slice(0, 7)) ?? { activeDays: [], days: {} };
    month.days[day.slice(8)] = counters;
    if ((counters.n ?? 0) > 0) month.activeDays.push(day);
    months.set(day.slice(0, 7), month);
  }
  return new Map(
    [...months].map(([key, month]) => [
      key,
      { schemaVersion: 1, ...(month.activeDays.length > 0 ? { activeDays: month.activeDays } : {}), days: month.days },
    ]),
  );
};

export const mapExport = (input: {
  readonly uid: string;
  readonly data: unknown;
  readonly timeZone: string;
  readonly scheduler: Scheduler;
  readonly serverTime: unknown;
}): { readonly docs: readonly ImportDoc[]; readonly report: ImportReport } => {
  const failures = new Map<string, number>();
  const ctx: Context = {
    timeZone: input.timeZone,
    scheduler: input.scheduler,
    fail: (kind) => failures.set(kind, (failures.get(kind) ?? 0) + 1),
    dropped: { entries: 0, hardFlags: 0 },
    own: { entries: 0, hardFlags: 0 },
  };
  const docs: ImportDoc[] = [];
  const counts: Record<Collection, number> = { lessons: 0, progress: 0, reviewLog: 0, stats: 0 };
  const add = (collection: Collection, path: string, data: Json): void => {
    const doc = { collection, path, data };
    for (const kind of docFailures(doc)) ctx.fail(kind);
    docs.push(doc);
    counts[collection]++;
  };
  const legacy = exportOf(ctx, input.data);
  if (legacy !== null) {
    const lessons = lessonsOf(ctx, legacy.lessons);
    const entries = entriesOf(ctx, legacy, lessons);
    countFlags(ctx, legacy, lessons);
    const days = daysOf(ctx, legacy, entries, lessons);
    for (const [id, lesson] of lessons.valid) {
      const explanations = entries.explanations.get(id);
      add('lessons', lessonPath(input.uid, id), {
        ...lesson,
        ...(explanations === undefined ? {} : { explanations }),
        updatedAt: input.serverTime,
      });
    }
    for (const [id, split] of entries.progress) {
      add('progress', progressPath(input.uid, id), { schemaVersion: 1, updatedAt: input.serverTime, ...split });
    }
    for (const [day, r] of entries.records) add('reviewLog', reviewLogPath(input.uid, day), { schemaVersion: 1, r });
    for (const [month, data] of monthsOf(days)) add('stats', statsMonthPath(input.uid, month), data);
  }
  return {
    docs: docs.sort((a, b) => (a.path < b.path ? -1 : 1)),
    report: {
      counts,
      dropped: ctx.dropped,
      own: ctx.own,
      failures: Object.fromEntries([...failures].sort(([a], [b]) => (a < b ? -1 : 1))),
    },
  };
};
