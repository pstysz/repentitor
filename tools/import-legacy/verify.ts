import { isDeepStrictEqual } from 'node:util';
import { parseKey } from '@repentitor/core/entry/key';
import { RECENT_LIMIT } from '@repentitor/core/srs/review';
import { entryKey, MONTH_KEY } from '@repentitor/core/store/ids';
import { learnerPath, sourcePath } from '@repentitor/core/store/paths';
import type { SectionState, SourceState } from '@repentitor/pipeline/run';
import type { Firestore } from 'firebase-admin/firestore';
import { type Collection, isMap, type LegacyExport, listOf, mapOf, OWN, STORED_DAYS_FROM } from './map.ts';

type Json = Record<string, unknown>;
type Expected = { readonly key: string; readonly srs: Json; readonly lessonId: string; readonly map: 'items' | 'exercises'; readonly id: string };
type Members = ReadonlyMap<string, Readonly<Record<'items' | 'exercises', ReadonlySet<unknown>>>>;

export type StoredDocs = Readonly<Record<Collection, Readonly<Record<string, Json>>>>;

const COLLECTIONS: readonly Collection[] = ['lessons', 'progress', 'reviewLog', 'stats'];
const COUNTERS = ['n', 'ok', 'typo', 'wrong', 'hint', 'ms'] as const;

const sizeOf = (value: unknown): number => Object.keys(mapOf(value)).length;

const shown = (value: unknown): string => (value === undefined ? 'missing' : JSON.stringify(value));

const line = (where: string, field: string, exported: unknown, stored: unknown): string =>
  `${where} ${field}: export ${shown(exported)}, stored ${shown(stored)}`;

const missing = (where: string, field: string): string => `${where} ${field}: export present, stored missing`;

const exportOf = (data: unknown): LegacyExport => {
  if (!isMap(data) || !Array.isArray(data.lessons) || !isMap(data.srs) || !isMap(data.hard) || !isMap(data.days)) {
    throw new Error('the export has no lessons, srs, hard and days');
  }
  return data as LegacyExport;
};

const membersOf = (lessons: readonly unknown[]): Members =>
  new Map(
    lessons.map(mapOf).map((lesson) => [
      String(lesson.id),
      {
        items: new Set(listOf(lesson.items).map((item) => mapOf(item).id)),
        exercises: new Set(listOf(lesson.exercises).map((exercise) => mapOf(exercise).id)),
      },
    ]),
  );

const storedDaysOf = (stats: Readonly<Record<string, Json>>): Map<string, Json> => {
  const days = new Map<string, Json>();
  for (const [month, doc] of Object.entries(stats)) {
    if (!MONTH_KEY.test(month)) continue;
    for (const [day, counters] of Object.entries(mapOf(doc.days))) days.set(`${month}-${day}`, mapOf(counters));
  }
  return new Map([...days].sort(([a], [b]) => (a < b ? -1 : 1)));
};

const entryLines = (key: string, srs: Json, hard: unknown, state: unknown): string[] => {
  if (!isMap(state)) return [missing(key, 'state')];
  const lines: string[] = [];
  if (state.dueAt !== srs.due) lines.push(line(key, 'dueAt', srs.due, state.dueAt));
  const flag = typeof srs.seen === 'number' && srs.seen > 0 ? (mapOf(hard).state ?? null) : null;
  const storedFlag = mapOf(state.hard).state ?? null;
  if (flag !== storedFlag) lines.push(line(key, 'hard', flag, storedFlag));
  return lines;
};

const dayLines = (day: string, legacy: Json, stored: Json | undefined): string[] => {
  if (stored === undefined) return [missing(day, 'day')];
  const lines: string[] = [];
  for (const field of COUNTERS) {
    if (stored[field] !== (legacy[field] ?? 0)) lines.push(line(day, field, legacy[field] ?? 0, stored[field]));
  }
  if (!isDeepStrictEqual(stored.cat, legacy.cat ?? {})) lines.push(line(day, 'cat', legacy.cat ?? {}, stored.cat));
  if (!isDeepStrictEqual(stored.buckets, legacy.boxes)) lines.push(line(day, 'buckets', legacy.boxes, stored.buckets));
  return lines;
};

const expectedOf = (legacy: LegacyExport): Expected[] => {
  const members = membersOf(legacy.lessons);
  return Object.entries(legacy.srs).flatMap(([key, srs]): Expected[] => {
    if (key.startsWith(OWN) || !entryKey.safeParse(key).success) return [];
    const entry = parseKey(key);
    if (entry.kind === 'own') return [];
    const map = entry.kind === 'item' ? 'items' : 'exercises';
    return members.get(entry.lessonId)?.[map].has(entry.id) === true ? [{ key, srs: mapOf(srs), lessonId: entry.lessonId, map, id: entry.id }] : [];
  });
};

export const verifyExport = (data: unknown, stored: StoredDocs): string[] => {
  const legacy = exportOf(data);
  const expected = expectedOf(legacy);
  const lines: string[] = [];
  const records = new Set<string>();
  for (const { key, srs, lessonId, map, id } of expected) {
    for (const answer of listOf(srs.history).slice(-RECENT_LIMIT)) records.add(`${key}@${mapOf(answer).t}`);
    lines.push(...entryLines(key, srs, legacy.hard[key], mapOf(mapOf(stored.progress[lessonId])[map])[id]));
  }
  const storedDays = storedDaysOf(stored.stats);
  const legacyDays = Object.entries(legacy.days).filter(([day]) => day >= STORED_DAYS_FROM);
  for (const [day, raw] of legacyDays) lines.push(...dayLines(day, mapOf(raw), storedDays.get(day)));
  for (const [day, counters] of storedDays) {
    if (day < STORED_DAYS_FROM && counters.approx !== true) lines.push(line(day, 'approx', true, counters.approx));
  }
  const counts: [string, number, number][] = [
    ['lessons', legacy.lessons.length, Object.keys(stored.lessons).length],
    ['progress', expected.length, Object.values(stored.progress).reduce((sum, doc) => sum + sizeOf(doc.items) + sizeOf(doc.exercises), 0)],
    ['reviewLog', records.size, Object.values(stored.reviewLog).reduce((sum, doc) => sum + sizeOf(doc.r), 0)],
    ['days', legacyDays.length, [...storedDays.keys()].filter((day) => day >= STORED_DAYS_FROM).length],
  ];
  for (const [name, exported, inStore] of counts) if (exported !== inStore) lines.push(line('count', name, exported, inStore));
  return lines;
};

export const verifySource = (planned: SourceState, stored: SourceState | undefined): string[] =>
  Object.entries(planned.sections).flatMap(([id, state]): string[] => {
    const where = `source ${id}`;
    const storedState = stored?.sections[id];
    if (storedState === undefined)
      return [state.hash === undefined ? missing(where, 'state') : `${where} state: export hash ${shown(state.hash)}, stored missing`];
    return state.hash !== undefined && storedState.hash !== state.hash ? [line(where, 'hash', state.hash, storedState.hash)] : [];
  });

export const readSource = async (db: Firestore, uid: string, key: string): Promise<SourceState | undefined> => {
  const data = (await db.doc(sourcePath(uid, key)).get()).data();
  return data === undefined ? undefined : { sections: mapOf<SectionState>(data.sections) };
};

export const readStored = async (db: Firestore, uid: string): Promise<StoredDocs> => {
  const learner = db.doc(learnerPath(uid));
  const collections = await Promise.all(
    COLLECTIONS.map(async (name) => {
      const { docs } = await learner.collection(name).get();
      return [name, Object.fromEntries(docs.map((doc) => [doc.id, doc.data()]))] as const;
    }),
  );
  return Object.fromEntries(collections) as StoredDocs;
};
