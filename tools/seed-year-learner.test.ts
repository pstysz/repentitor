import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { progressSchema } from '@repentitor/core/store/progress';
import { reviewLogDaySchema } from '@repentitor/core/store/review-log';
import { statsMonthSchema } from '@repentitor/core/store/stats';
import { wordPageSchema } from '@repentitor/core/store/words';
import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { main, YEAR_LEARNER, yearLearnerDocs } from './seed-year-learner.ts';

const USAGE = 'usage: node tools/seed-year-learner.ts --uid <uid>';
const HOST = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };
const UID = 'u1';

type Doc = ReturnType<typeof yearLearnerDocs>[number];

const inCollection = (docs: Doc[], name: string): Doc[] => docs.filter((doc) => doc.path.startsWith(`learners/${UID}/${name}/`));

const idOf = (doc: Doc): string => doc.path.split('/').at(-1) as string;

function storedEntryKeys(docs: Doc[]): Set<string> {
  const keys = (prefix: string, map: unknown): string[] => Object.keys((map ?? {}) as object).map((id) => `${prefix}${id}`);
  return new Set([
    ...inCollection(docs, 'progress').flatMap((doc) => [...keys(`${idOf(doc)}:`, doc.data.items), ...keys(`${idOf(doc)}:ex:`, doc.data.exercises)]),
    ...inCollection(docs, 'words').flatMap((doc) => keys('own:', doc.data.items)),
  ]);
}

function fakeDb(lessonsOffset = 0) {
  const written = new Map<string, Record<string, unknown>>();
  const under = (path: string): [string, Record<string, unknown>][] => [...written].filter(([each]) => each.startsWith(`${path}/`));
  const db = {
    doc: (path: string) => ({ path }),
    bulkWriter: () => ({
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        written.set(ref.path, data);
        return Promise.resolve({});
      },
      close: () => Promise.resolve(),
    }),
    collection: (path: string) => ({
      count: () => ({
        get: () => Promise.resolve({ data: () => ({ count: under(path).length + (path.endsWith('/lessons') ? 2 + lessonsOffset : 0) }) }),
      }),
      get: () => Promise.resolve({ docs: under(path).map(([, data]) => ({ data: () => data })) }),
    }),
  };
  return { db: vi.fn().mockReturnValue(db as unknown as Firestore), written };
}

describe('seed-year-learner main', () => {
  test('prints usage without --uid', async () => {
    const { db } = fakeDb();
    const log = vi.fn();
    expect(await main([], { env: HOST, db, log })).toBe(2);
    expect(log).toHaveBeenCalledWith(USAGE);
    expect(db).not.toHaveBeenCalled();
  });

  test('refuses without FIRESTORE_EMULATOR_HOST', async () => {
    const { db } = fakeDb();
    const log = vi.fn();
    expect(await main(['--uid', UID], { env: {}, db, log })).toBe(1);
    expect(log).toHaveBeenCalledWith('refused: FIRESTORE_EMULATOR_HOST is not set');
    expect(db).not.toHaveBeenCalled();
  });

  test('writes every document and prints the counts line', async () => {
    const { db, written } = fakeDb();
    const log = vi.fn();
    expect(await main(['--uid', UID], { env: HOST, db, log })).toBe(0);
    expect(db).toHaveBeenCalledWith('demo-repentitor');
    expect(written.size).toBe(yearLearnerDocs(UID).length);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toMatch(/^year learner: lessons 100, word pages 12, training days 250, bytes \d+$/);
  });

  test('fails with 3 when a read-back count differs', async () => {
    const { db } = fakeDb(-1);
    const log = vi.fn();
    expect(await main(['--uid', UID], { env: HOST, db, log })).toBe(3);
    expect(log).toHaveBeenCalledWith('failed: lessons 99, expected 100');
  });

  test('an invalid uid fails with 3 and writes nothing', async () => {
    const { db, written } = fakeDb();
    const log = vi.fn();
    expect(await main(['--uid', 'a/b'], { env: HOST, db, log })).toBe(3);
    expect(written.size).toBe(0);
  });
});

describe('yearLearnerDocs', () => {
  const docs = yearLearnerDocs(UID);

  test('generates the one-year learner', () => {
    expect(inCollection(docs, 'lessons').map(idOf)).toEqual(Array.from({ length: 98 }, (_, i) => `L${String(i + 2).padStart(2, '0')}`));
    const progress = inCollection(docs, 'progress').map(idOf);
    expect(progress).toHaveLength(YEAR_LEARNER.lessons);
    expect(progress).toEqual(expect.arrayContaining(['L01', 'H01']));
    const pages = inCollection(docs, 'words');
    expect(pages.map(idOf)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(pages.flatMap((page) => Object.keys(page.data.words as object))).toHaveLength(200);
    const months = inCollection(docs, 'stats');
    expect(months.map(idOf)).toEqual(pages.map(idOf));
    expect(months.flatMap((month) => month.data.activeDays as string[])).toHaveLength(YEAR_LEARNER.trainingDays);
    const days = inCollection(docs, 'reviewLog');
    expect(days).toHaveLength(YEAR_LEARNER.trainingDays);
    for (const day of days) expect(Object.keys(day.data.r as object)).toHaveLength(150);
  });

  test('every document passes its schema', () => {
    const schemas: Record<string, { parse(value: unknown): unknown }> = {
      lessons: lessonDocSchema,
      progress: progressSchema,
      words: wordPageSchema,
      stats: statsMonthSchema,
      reviewLog: reviewLogDaySchema,
    };
    for (const doc of docs) {
      const collection = doc.path.split('/')[2] as string;
      expect(() => schemas[collection]?.parse(doc.data), doc.path).not.toThrow();
    }
  });

  test('the log days are the active days and their records name stored entries', () => {
    const active = new Set(inCollection(docs, 'stats').flatMap((month) => month.data.activeDays as string[]));
    const entries = storedEntryKeys(docs);
    const days = inCollection(docs, 'reviewLog');
    expect(days.map(idOf).every((day) => active.has(day))).toBe(true);
    const records = days.flatMap((day) => Object.values(day.data.r as Record<string, { k: string }>));
    expect(records.every((record) => entries.has(record.k))).toBe(true);
  });

  test('generates the same documents twice', () => {
    expect(yearLearnerDocs(UID)).toEqual(docs);
  });
});
