import type { Lesson } from '@repentitor/core/lesson/schema';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { learnerPath, lessonPath, sourcePath } from '@repentitor/core/store/paths';
import type { BatchRecord, SourceState } from '@repentitor/pipeline/run';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { firestoreStore, type Store } from './write.ts';

const UID = 'sync-write-learner';
const SOURCE = 'sync-write-source';
const OTHER = 'sync-write-other';
const RUN = 'sync-write-run-1';
const FOREIGN = 'sync-write-run-2';
const DOC_ID = 'sync-write-Doc_1';
const T = Date.parse('2026-12-10T10:00:00+01:00');
const TIMEOUT_MS = 1_800_000;
const SAVED = Timestamp.fromMillis(Date.parse('2026-12-01T08:00:00+01:00'));
const REQUESTED = Timestamp.fromMillis(Date.parse('2026-12-10T09:59:00+01:00'));
const LESSON = structuredClone(lessonSeed) as Lesson;
const BATCH: BatchRecord = {
  runId: 'sync-write-run-0',
  model: 'claude-sonnet-5-5',
  promptVersion: 5,
  submittedAt: '2026-12-10T08:00:00.000Z',
  sections: {},
};

let app: App;
let db: Firestore;
let store: Store;

const dataOf = async (path: string): Promise<Record<string, unknown> | undefined> => (await db.doc(path).get()).data();
const sourceOf = (id = SOURCE): Promise<Record<string, unknown> | undefined> => dataOf(sourcePath(UID, id));
const setSource = (data: Record<string, unknown>, id = SOURCE): Promise<unknown> => db.doc(sourcePath(UID, id)).set(data);
const leased = (runId = RUN): Record<string, unknown> => ({ docId: DOC_ID, sections: {}, lease: { runId, at: T } });

const lessonWith = (title: string): Lesson => ({ ...LESSON, title });
const finishInput = (state: SourceState, lessons: Lesson[] = [], docIds: string[] = ['L01'], leasedSections: SourceState['sections'] = {}) => ({
  state,
  leased: leasedSections,
  lessons: lessons.map((lesson) => ({ sectionId: lesson.id, stored: { lesson, hash: 'h-new', promptVersion: 5 } })),
  title: 'Notes 2026',
  docIds,
  outcome: { result: 'ok' as const },
});

const reset = async (): Promise<void> => {
  for (const name of ['sources', 'lessons']) {
    const docs = await db.collection(`${learnerPath(UID)}/${name}`).get();
    await Promise.all(docs.docs.map((snapshot) => snapshot.ref.delete()));
  }
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-write');
  db = getFirestore(app);
  store = firestoreStore(db)({ uid: UID, sourceId: SOURCE, runId: RUN });
});

beforeEach(reset);

afterAll(async () => {
  await reset();
  await deleteApp(app);
});

describe('takeLease', () => {
  test('takes a free source and returns its docId and state', async () => {
    const sections = { L01: { hash: 'h1' }, L02: { inOtherSource: true } };
    await setSource({ docId: DOC_ID, sections, firstImport: true, batch: BATCH });
    await expect(store.takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({
      kind: 'taken',
      docId: DOC_ID,
      state: { sections, firstImport: true, batch: BATCH },
    });
    expect((await sourceOf())?.lease).toStrictEqual({ runId: RUN, at: T });
  });

  test('exits on a lease younger than the timeout and keeps it', async () => {
    await setSource({ ...leased(FOREIGN), lease: { runId: FOREIGN, at: T - TIMEOUT_MS + 1 } });
    await expect(store.takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'leased' });
    expect((await sourceOf())?.lease).toStrictEqual({ runId: FOREIGN, at: T - TIMEOUT_MS + 1 });
  });

  test('takes an expired lease', async () => {
    await setSource({ ...leased(FOREIGN), lease: { runId: FOREIGN, at: T - TIMEOUT_MS } });
    await expect(store.takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
    expect((await sourceOf())?.lease).toStrictEqual({ runId: RUN, at: T });
  });

  test('exits on a gone source and writes nothing', async () => {
    await expect(store.takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'noSource' });
    expect(await sourceOf()).toBeUndefined();
  });
});

describe('otherSources and storedLessons', () => {
  test('otherSources gives the sections of every other source of the account', async () => {
    await setSource(leased());
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { hash: 'h1' } } }, OTHER);
    await expect(store.otherSources()).resolves.toStrictEqual([{ L01: { hash: 'h1' } }]);
  });

  test('storedLessons gives the content of each stored lesson, a tombstone included', async () => {
    const homework = { ...LESSON, id: 'H02', kind: 'homework', number: 2 };
    await db.doc(lessonPath(UID, 'L01')).set({ ...LESSON, promptVersion: 4, updatedAt: SAVED, explanations: { items: { 'L01-v01': {} } } });
    await db.doc(lessonPath(UID, 'H02')).set({ ...homework, updatedAt: SAVED, deletedAt: SAVED });
    const stored = await store.storedLessons(['L01', 'H02', 'L09']);
    expect([...stored.keys()].toSorted()).toStrictEqual(['H02', 'L01']);
    expect(stored.get('L01')).toStrictEqual({ lesson: LESSON });
    expect(stored.get('H02')).toStrictEqual({ lesson: homework });
  });

  test('storedLessons of no id reads nothing', async () => {
    await expect(store.storedLessons([])).resolves.toStrictEqual(new Map());
  });
});

describe('save', () => {
  test('writes the section states and the batch record under the own lease', async () => {
    await setSource({ ...leased(), batch: BATCH, firstImport: true, sync: { title: 'Notes' } });
    await store.save({ sections: { L01: { failures: { hash: 'h1', count: 1 } } } });
    expect(await sourceOf()).toStrictEqual({
      docId: DOC_ID,
      sections: { L01: { failures: { hash: 'h1', count: 1 } } },
      lease: { runId: RUN, at: T },
      sync: { title: 'Notes' },
    });
    await store.save({ sections: {}, firstImport: true, batch: BATCH });
    expect(await sourceOf()).toMatchObject({ sections: {}, firstImport: true, batch: BATCH });
  });

  test.each([
    ['a foreign lease', leased(FOREIGN)],
    ['a missing lease', { docId: DOC_ID, sections: {} }],
  ])('throws on %s and writes nothing', async (_name, data) => {
    await setSource(data);
    await expect(store.save({ sections: { L01: { hash: 'h1' } }, batch: BATCH })).rejects.toThrow(RUN);
    expect(await sourceOf()).toStrictEqual(data);
  });

  test('throws on a gone source and creates nothing', async () => {
    await expect(store.save({ sections: {} })).rejects.toThrow(RUN);
    expect(await sourceOf()).toBeUndefined();
  });
});

describe('finish', () => {
  test.each([
    ['a gone source', undefined],
    ['a missing lease', { docId: DOC_ID, sections: { L01: { hash: 'h0' } } }],
    ['a foreign lease', { ...leased(FOREIGN), sections: { L01: { hash: 'h0' } } }],
  ])('writes nothing for %s', async (_name, data) => {
    if (data !== undefined) await setSource(data);
    await expect(store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]))).resolves.toBe(false);
    expect(await sourceOf()).toStrictEqual(data);
    expect(await dataOf(lessonPath(UID, 'L01'))).toBeUndefined();
  });

  test('writes the lessons, the section states, the batch record and the sync status and removes the lease', async () => {
    const leasedSections = { L01: { hash: 'h0' }, L02: { hash: 'h2' }, L03: {} };
    await setSource({
      ...leased(),
      sections: leasedSections,
      firstImport: true,
      batch: BATCH,
      sync: { title: 'Old title', requestedAt: REQUESTED, result: 'failed', cause: 'error', failedRuns: 2 },
    });
    const state: SourceState = { sections: { L01: { hash: 'h-new' }, L02: { hash: 'h2', missing: true }, L03: {}, L04: { notImported: true } } };
    await expect(store.finish(finishInput(state, [LESSON], ['L01', 'L03', 'L04'], leasedSections))).resolves.toStrictEqual({
      result: 'ok',
      taken: [],
    });
    const { sync, ...source } = (await sourceOf()) ?? {};
    expect(source).toStrictEqual({ docId: DOC_ID, sections: state.sections });
    const { lastRunAt, ...status } = sync as Record<string, unknown>;
    expect(lastRunAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((lastRunAt as Timestamp).toMillis() - Date.now())).toBeLessThan(60_000);
    expect(status).toStrictEqual({
      title: 'Notes 2026',
      requestedAt: REQUESTED,
      result: 'ok',
      failedRuns: 2,
      sections: { inDoc: 3, withLesson: 1 },
    });
  });

  test('a lesson write keeps the server updatedAt, the kept explanations and a stored deletedAt', async () => {
    await setSource(leased());
    await db.doc(lessonPath(UID, 'L01')).set({
      ...lessonWith('Old'),
      promptVersion: 4,
      updatedAt: SAVED,
      deletedAt: SAVED,
      explanations: { items: { 'L01-v01': { memo: 'kept' }, 'L01-v09': { memo: 'dropped' } }, exercises: { 'L01-e09': { memo: 'dropped' } } },
    });
    await store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]));
    const stored = (await dataOf(lessonPath(UID, 'L01'))) ?? {};
    expect(lessonDocSchema.safeParse(stored).success).toBe(true);
    const { updatedAt, ...rest } = stored;
    expect(rest).toStrictEqual({ ...LESSON, promptVersion: 5, deletedAt: SAVED, explanations: { items: { 'L01-v01': { memo: 'kept' } } } });
    expect(updatedAt).toBeInstanceOf(Timestamp);
    expect((updatedAt as Timestamp).toMillis()).toBeGreaterThan(SAVED.toMillis());
  });

  test('a new lesson gets no explanations and no deletedAt', async () => {
    await setSource(leased());
    await store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]));
    const { updatedAt, ...rest } = (await dataOf(lessonPath(UID, 'L01'))) ?? {};
    expect(rest).toStrictEqual({ ...LESSON, promptVersion: 5 });
    expect(updatedAt).toBeInstanceOf(Timestamp);
  });

  test('marks a section that another source took meanwhile with the mark alone and writes no lesson for it', async () => {
    const homework = { ...LESSON, id: 'H02', kind: 'homework' as const, number: 2 };
    await setSource({ ...leased(), sections: { H02: { hash: 'h0' } } });
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { hash: 'h-other' }, H02: { hash: 'h-other' } } }, OTHER);
    const state: SourceState = { sections: { L01: { hash: 'h-new' }, H02: { hash: 'h-new' } } };
    const input = { ...finishInput(state, [LESSON, homework], ['L01', 'H02'], { H02: { hash: 'h0' } }), outcome: { result: 'noChanges' as const } };
    await expect(store.finish(input)).resolves.toStrictEqual({ result: 'ok', taken: ['L01'] });
    const source = await sourceOf();
    expect(source?.sections).toStrictEqual({ L01: { inOtherSource: true }, H02: { hash: 'h-new' } });
    expect(source?.sync).toMatchObject({ result: 'ok', sections: { inDoc: 2, withLesson: 1 } });
    expect(await dataOf(lessonPath(UID, 'L01'))).toBeUndefined();
    expect(await dataOf(lessonPath(UID, 'H02'))).toMatchObject({ id: 'H02', promptVersion: 5 });
  });

  test('writes no lesson and reads none when the only lesson was taken meanwhile', async () => {
    await setSource(leased());
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { notImported: true } } }, OTHER);
    await expect(store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]))).resolves.toStrictEqual({
      result: 'ok',
      taken: ['L01'],
    });
    expect((await sourceOf())?.sections).toStrictEqual({ L01: { inOtherSource: true } });
    expect(await dataOf(lessonPath(UID, 'L01'))).toBeUndefined();
  });

  test('a section the run held first in a mid-run save and another source holds is a take', async () => {
    await setSource(leased());
    await store.save({ sections: { L01: { hash: 'h0' } } });
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { hash: 'h-other' } } }, OTHER);
    await expect(store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]))).resolves.toStrictEqual({
      result: 'ok',
      taken: ['L01'],
    });
    expect((await sourceOf())?.sections).toStrictEqual({ L01: { inOtherSource: true } });
    expect(await dataOf(lessonPath(UID, 'L01'))).toBeUndefined();
  });

  test('a section another source has only as missing is no take', async () => {
    await setSource(leased());
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { hash: 'h0', missing: true } } }, OTHER);
    await store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]));
    expect((await sourceOf())?.sections).toStrictEqual({ L01: { hash: 'h-new' } });
    expect(await dataOf(lessonPath(UID, 'L01'))).toMatchObject({ promptVersion: 5 });
  });

  test('a returned pipeline error writes failed with its cause, the lessons and the states', async () => {
    await setSource({ ...leased(), batch: BATCH, sync: { title: 'Notes' } });
    const input = { ...finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]), title: undefined };
    await expect(store.finish({ ...input, outcome: { result: 'failed', cause: 'pipeline' } })).resolves.toStrictEqual({
      result: 'failed',
      taken: [],
    });
    const source = await sourceOf();
    expect(source?.batch).toBeUndefined();
    expect(source?.sync).toMatchObject({ title: 'Notes', result: 'failed', cause: 'pipeline' });
    expect(await dataOf(lessonPath(UID, 'L01'))).toMatchObject({ promptVersion: 5 });
  });
});

describe('fail', () => {
  test('records failed with the cause, keeps the title and the states and removes the lease', async () => {
    const sections = { L01: { hash: 'h0' } };
    await setSource({ ...leased(), sections, batch: BATCH, sync: { title: 'Notes', result: 'ok', sections: { inDoc: 1, withLesson: 1 } } });
    await expect(store.fail('readError')).resolves.toBe(true);
    const { sync, ...source } = (await sourceOf()) ?? {};
    expect(source).toStrictEqual({ docId: DOC_ID, sections, batch: BATCH });
    const { lastRunAt, ...status } = sync as Record<string, unknown>;
    expect(lastRunAt).toBeInstanceOf(Timestamp);
    expect(status).toStrictEqual({ title: 'Notes', result: 'failed', cause: 'readError', sections: { inDoc: 1, withLesson: 1 } });
  });

  test.each([
    ['a gone source', undefined],
    ['a missing lease', { docId: DOC_ID, sections: {} }],
    ['a foreign lease', leased(FOREIGN)],
  ])('writes nothing for %s', async (_name, data) => {
    if (data !== undefined) await setSource(data);
    await expect(store.fail('error')).resolves.toBe(false);
    expect(await sourceOf()).toStrictEqual(data);
  });
});
