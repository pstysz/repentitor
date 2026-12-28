import type { Lesson } from '@repentitor/core/lesson/schema';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { learnerPath, lessonPath, platformUsagePath, sourcePath, syncFailurePath } from '@repentitor/core/store/paths';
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
const LIMIT = 3;
const HOLD_MS = 86_400_000;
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
const storeOf = (sourceId = SOURCE, trigger: 'schedule' | 'link' | 'refresh' | 'deferred' = 'refresh'): Store =>
  firestoreStore(db, LIMIT, HOLD_MS)({ uid: UID, sourceId, runId: RUN, trigger });
const setPool = (waiting: number): Promise<unknown> =>
  db.doc(platformUsagePath()).set({ current: { month: '2026-12', cost: 0, reservations: {}, importPool: { day: '2026-12-10', cost: 0, waiting } } });
const waitingOf = async (): Promise<unknown> => {
  const current = (await dataOf(platformUsagePath()))?.current as { importPool?: { waiting?: number } } | undefined;
  return current?.importPool?.waiting;
};
const mirrorOf = (): Promise<Record<string, unknown> | undefined> => dataOf(syncFailurePath(UID));
const HELD = { failures: { hash: 'h-held', count: 3, class: 'refusal' as const } };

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
  await db.doc(syncFailurePath(UID)).delete();
  await db.doc(platformUsagePath()).delete();
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-write');
  db = getFirestore(app);
  store = storeOf();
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

  test('a schedule run of a paused source exits and writes no lease', async () => {
    const data = { docId: DOC_ID, sections: {}, sync: { failedRuns: 3, paused: true } };
    await setSource(data);
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused' });
    expect(await sourceOf()).toStrictEqual(data);
  });

  test('a schedule run of a paused source with a batch record exits with that record and writes nothing', async () => {
    const data = { docId: DOC_ID, sections: {}, batch: BATCH, sync: { failedRuns: 3, paused: true } };
    await setSource(data);
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused', batch: BATCH });
    expect(await sourceOf()).toStrictEqual(data);
  });

  test('a schedule run of a paused source removes an expired lease', async () => {
    await setSource({ ...leased(FOREIGN), lease: { runId: FOREIGN, at: T - TIMEOUT_MS }, sync: { paused: true } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused' });
    expect((await sourceOf())?.lease).toBeUndefined();
  });

  test('a schedule run of a paused source with a young lease exits as leased', async () => {
    await setSource({ ...leased(FOREIGN), sync: { paused: true } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'leased' });
  });

  test.each(['refresh', 'link'] as const)('a %s run of a paused source takes the lease', async (trigger) => {
    await setSource({ docId: DOC_ID, sections: {}, sync: { paused: true } });
    await expect(storeOf(SOURCE, trigger).takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
    expect((await sourceOf())?.lease).toStrictEqual({ runId: RUN, at: T });
  });

  test('a schedule run of a source that is not paused takes the lease', async () => {
    await setSource({ docId: DOC_ID, sections: {}, sync: { failedRuns: 2 } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
  });
});

describe('takeLease of a paused source that holds an id', () => {
  const held = { docId: DOC_ID, sections: { L01: { hash: 'h1' } } };
  const pausedAt = (millis: number) => ({ failedRuns: 3, paused: true, pausedAt: Timestamp.fromMillis(millis) });

  test('a schedule run within the hold exits as paused and writes nothing', async () => {
    const data = { ...held, sync: pausedAt(T - HOLD_MS + 1) };
    await setSource(data);
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused' });
    expect(await sourceOf()).toStrictEqual(data);
  });

  test('a schedule run at the hold takes the lease as a probe', async () => {
    await setSource({ ...held, sync: pausedAt(T - HOLD_MS) });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
    expect((await sourceOf())?.lease).toStrictEqual({ runId: RUN, at: T });
  });

  test.each([
    ['missing', { L01: { hash: 'h1', missing: true } }],
    ['inOtherSource', { L01: { inOtherSource: true } }],
    ['no state', {}],
  ])('a schedule run past the hold exits as paused when the states are %s', async (_name, sections) => {
    await setSource({ docId: DOC_ID, sections, sync: pausedAt(T - HOLD_MS - 1) });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused' });
  });

  test.each([
    ['no pausedAt', { failedRuns: 3, paused: true }],
    ['a malformed pausedAt', { failedRuns: 3, paused: true, pausedAt: T }],
  ])('a schedule run with %s takes the lease', async (_name, sync) => {
    await setSource({ ...held, sync });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
  });
});

describe('takeLease of a queued source', () => {
  const queued = { docId: DOC_ID, sections: {}, sync: { deferredAt: SAVED } };

  test('a schedule run exits and writes no lease', async () => {
    await setSource(queued);
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'deferred' });
    expect(await sourceOf()).toStrictEqual(queued);
  });

  test('a schedule run removes an expired lease', async () => {
    await setSource({ ...queued, lease: { runId: FOREIGN, at: T - TIMEOUT_MS } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'deferred' });
    expect((await sourceOf())?.lease).toBeUndefined();
  });

  test('a schedule run with a young lease exits as leased', async () => {
    await setSource({ ...queued, lease: { runId: FOREIGN, at: T } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'leased' });
  });

  test('a paused source exits as paused', async () => {
    await setSource({ ...queued, sync: { deferredAt: SAVED, paused: true } });
    await expect(storeOf(SOURCE, 'schedule').takeLease(T, TIMEOUT_MS)).resolves.toStrictEqual({ kind: 'paused' });
  });

  test.each(['deferred', 'link', 'refresh'] as const)('a %s run takes the lease', async (trigger) => {
    await setSource(queued);
    await expect(storeOf(SOURCE, trigger).takeLease(T, TIMEOUT_MS)).resolves.toMatchObject({ kind: 'taken' });
  });
});

describe('the deferral queue', () => {
  const deferred = () => ({
    ...finishInput({ sections: {}, firstImport: true }, [], []),
    outcome: { result: 'deferred' as const },
  });

  test('a first deferral sets deferredAt and adds 1 to waiting', async () => {
    await setSource(leased());
    await setPool(0);
    await expect(store.finish(deferred())).resolves.toStrictEqual({ result: 'deferred', taken: [] });
    const sync = (await sourceOf())?.sync as Record<string, unknown>;
    expect(sync.deferredAt).toBeInstanceOf(Timestamp);
    expect(sync.result).toBe('deferred');
    expect(await waitingOf()).toBe(1);
  });

  test('a second deferral keeps deferredAt and waiting', async () => {
    await setSource({ ...leased(), sync: { deferredAt: SAVED } });
    await setPool(1);
    await store.finish(deferred());
    expect((await sourceOf())?.sync).toMatchObject({ deferredAt: SAVED });
    expect(await waitingOf()).toBe(1);
  });

  test('a deferral resets the failure count like a limited run', async () => {
    await setSource({ ...leased(), sync: { failedRuns: 2, paused: true } });
    await setPool(0);
    await store.finish(deferred());
    expect((await sourceOf())?.sync).toMatchObject({ failedRuns: 0 });
    expect((await sourceOf())?.sync).not.toHaveProperty('paused');
  });

  test('a deferred run that ends ok removes deferredAt and subtracts 1', async () => {
    await setSource({ ...leased(), sync: { deferredAt: SAVED } });
    await setPool(2);
    await storeOf(SOURCE, 'deferred').finish(finishInput({ sections: {} }));
    expect((await sourceOf())?.sync).not.toHaveProperty('deferredAt');
    expect(await waitingOf()).toBe(1);
  });

  test('a deferred run that ends failed through fail removes deferredAt and subtracts 1', async () => {
    await setSource({ ...leased(), sync: { deferredAt: SAVED } });
    await setPool(2);
    await storeOf(SOURCE, 'deferred').fail('error');
    expect((await sourceOf())?.sync).not.toHaveProperty('deferredAt');
    expect(await waitingOf()).toBe(1);
  });

  test('a refresh run that ends failed keeps deferredAt and waiting', async () => {
    await setSource({ ...leased(), sync: { deferredAt: SAVED } });
    await setPool(2);
    await storeOf(SOURCE, 'refresh').fail('error');
    expect((await sourceOf())?.sync).toMatchObject({ deferredAt: SAVED });
    expect(await waitingOf()).toBe(2);
  });

  test('a deferred run of a source without deferredAt ends ok and leaves waiting unchanged', async () => {
    await setSource(leased());
    await setPool(2);
    await storeOf(SOURCE, 'deferred').finish(finishInput({ sections: {} }));
    expect((await sourceOf())?.sync).toMatchObject({ result: 'ok' });
    expect(await waitingOf()).toBe(2);
  });

  test('a deferred run of a source without deferredAt that fails leaves waiting unchanged', async () => {
    await setSource(leased());
    await setPool(2);
    await storeOf(SOURCE, 'deferred').fail('error');
    expect(await waitingOf()).toBe(2);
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
    await db
      .doc(lessonPath(UID, 'L01'))
      .set({ ...LESSON, promptVersion: 4, hash: 'h-stored', updatedAt: SAVED, explanations: { items: { 'L01-v01': {} } } });
    await db.doc(lessonPath(UID, 'H02')).set({ ...homework, updatedAt: SAVED, deletedAt: SAVED });
    const stored = await store.storedLessons(['L01', 'H02', 'L09']);
    expect([...stored.keys()].toSorted()).toStrictEqual(['H02', 'L01']);
    expect(stored.get('L01')).toStrictEqual({ lesson: LESSON, hash: 'h-stored' });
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

  test('keeps a mark that was set on the source after the lease', async () => {
    await setSource({ docId: DOC_ID, sections: { L01: { hash: 'h1' }, L02: { hash: 'h2' } } });
    await store.takeLease(T, TIMEOUT_MS);
    await db.doc(sourcePath(UID, SOURCE)).update({ 'sections.L01.regenerate': true });
    await store.save({ sections: { L01: { hash: 'h1' }, L02: { hash: 'h2', regenerate: true } }, batch: BATCH });
    expect((await sourceOf())?.sections).toStrictEqual({ L01: { hash: 'h1', regenerate: true }, L02: { hash: 'h2', regenerate: true } });
  });

  test('leaves a mark that the run removed from a leased state', async () => {
    await setSource({ docId: DOC_ID, sections: { L01: { hash: 'h1', regenerate: true } } });
    await store.takeLease(T, TIMEOUT_MS);
    await store.save({ sections: { L01: { hash: 'h1' } } });
    expect((await sourceOf())?.sections).toStrictEqual({ L01: { hash: 'h1' } });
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
  test('keeps a mark that was set on the source after the lease and drops the mark of a written section', async () => {
    const leasedSections = { L01: { hash: 'h0' }, L02: { hash: 'h2' }, L03: { hash: 'h3' } };
    await setSource({ docId: DOC_ID, sections: leasedSections });
    await store.takeLease(T, TIMEOUT_MS);
    await db.doc(sourcePath(UID, SOURCE)).update({ 'sections.L01.regenerate': true, 'sections.L02.regenerate': true });
    const state: SourceState = { sections: { L01: { hash: 'h-new' }, L02: { hash: 'h2' }, L03: { hash: 'h3' } } };
    await store.finish(finishInput(state, [LESSON], ['L01', 'L02', 'L03'], leasedSections));
    expect((await sourceOf())?.sections).toStrictEqual({
      L01: { hash: 'h-new' },
      L02: { hash: 'h2', regenerate: true },
      L03: { hash: 'h3' },
    });
  });

  test('sets sync.regenerationDropped for a dropped count above 0', async () => {
    await setSource(leased());
    await store.finish({ ...finishInput({ sections: {} }), regenerationDropped: 2 });
    expect((await sourceOf())?.sync).toMatchObject({ regenerationDropped: 2 });
  });

  test.each([[undefined], [0]])('keeps sync.regenerationDropped of an earlier run for a dropped count of %s', async (dropped) => {
    await setSource({ ...leased(), sync: { regenerationDropped: 2 } });
    await store.finish({ ...finishInput({ sections: {} }), ...(dropped === undefined ? {} : { regenerationDropped: dropped }) });
    expect((await sourceOf())?.sync).toMatchObject({ regenerationDropped: 2 });
  });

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

  test('writes nothing when the source is deleted after the lease was taken', async () => {
    await setSource({ docId: DOC_ID, sections: {} });
    await store.takeLease(T, TIMEOUT_MS);
    await db.doc(sourcePath(UID, SOURCE)).delete();
    const input = finishInput({ sections: { L01: { hash: 'h-new', ...HELD } } }, [LESSON]);
    await expect(store.finish(input)).resolves.toBe(false);
    expect(await sourceOf()).toBeUndefined();
    expect(await dataOf(lessonPath(UID, 'L01'))).toBeUndefined();
    expect(await mirrorOf()).toBeUndefined();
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
      failedRuns: 0,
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
    expect(rest).toStrictEqual({
      ...LESSON,
      promptVersion: 5,
      hash: 'h-new',
      deletedAt: SAVED,
      explanations: { items: { 'L01-v01': { memo: 'kept' } } },
    });
    expect(updatedAt).toBeInstanceOf(Timestamp);
    expect((updatedAt as Timestamp).toMillis()).toBeGreaterThan(SAVED.toMillis());
  });

  test('a new lesson gets no explanations and no deletedAt', async () => {
    await setSource(leased());
    await store.finish(finishInput({ sections: { L01: { hash: 'h-new' } } }, [LESSON]));
    const { updatedAt, ...rest } = (await dataOf(lessonPath(UID, 'L01'))) ?? {};
    expect(rest).toStrictEqual({ ...LESSON, promptVersion: 5, hash: 'h-new' });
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

  test('a returned pipeline error keeps the count, the pause and the mirror entry', async () => {
    const entry = { cause: 'emptyBody', failedRuns: 3, paused: true, at: SAVED, held: {} };
    await setSource({ ...leased(), sync: { failedRuns: 3, paused: true } });
    await db.doc(syncFailurePath(UID)).set({ sources: { [SOURCE]: entry } });
    const input = finishInput({ sections: { L01: { hash: 'h-new' } } });
    await store.finish({ ...input, outcome: { result: 'failed', cause: 'pipeline' } });
    expect((await sourceOf())?.sync).toMatchObject({ result: 'failed', cause: 'pipeline', failedRuns: 3, paused: true });
    expect(await mirrorOf()).toStrictEqual({ sources: { [SOURCE]: entry } });
  });

  test('a returned pipeline error writes no mirror document', async () => {
    await setSource({ ...leased(), sync: { failedRuns: 1 } });
    await store.finish({ ...finishInput({ sections: { L01: { hash: 'h-new' } } }), outcome: { result: 'failed', cause: 'pipeline' } });
    expect(await mirrorOf()).toBeUndefined();
  });

  test.each(['ok', 'noChanges', 'waiting', 'limited'] as const)(
    '%s resets the count and the pause and removes the entry and the mirror document',
    async (result) => {
      await setSource({ ...leased(), sync: { failedRuns: 3, paused: true } });
      await db.doc(syncFailurePath(UID)).set({ sources: { [SOURCE]: { cause: 'error', failedRuns: 3, paused: true, at: SAVED, held: {} } } });
      await store.finish({ ...finishInput({ sections: { L01: { hash: 'h-new' } } }), outcome: { result } });
      const sync = (await sourceOf())?.sync as Record<string, unknown>;
      expect(sync.failedRuns).toBe(0);
      expect(sync).not.toHaveProperty('paused');
      expect(await mirrorOf()).toBeUndefined();
    },
  );

  test('a held section sets an entry with its class and no cause', async () => {
    await setSource({ ...leased(), sync: { failedRuns: 2, cause: 'error' } });
    const state: SourceState = {
      sections: { L01: { hash: 'h-new', ...HELD }, L02: { hash: 'h2', failures: { hash: 'h', count: 3 } }, L03: { hash: 'h3' } },
    };
    await store.finish(finishInput(state, [], ['L01', 'L02', 'L03']));
    const mirror = await mirrorOf();
    expect(mirror).toStrictEqual({
      sources: { [SOURCE]: { failedRuns: 0, paused: false, at: expect.any(Timestamp), held: { L01: 'refusal', L02: null } } },
    });
  });

  test('a held section of a section another source took is no hold', async () => {
    await setSource(leased());
    await setSource({ docId: 'sync-write-Doc_2', sections: { L01: { hash: 'h-other' } } }, OTHER);
    await store.finish(finishInput({ sections: { L01: { hash: 'h-new', ...HELD } } }));
    expect(await mirrorOf()).toBeUndefined();
  });

  test('two sources share one mirror document and the last removal deletes it', async () => {
    await setSource(leased());
    await setSource({ ...leased(), docId: 'sync-write-Doc_2' }, OTHER);
    const first = storeOf();
    const second = storeOf(OTHER);
    await first.fail('emptyBody');
    await second.fail('noSections');
    expect(Object.keys((await mirrorOf())?.sources ?? {}).toSorted()).toStrictEqual([OTHER, SOURCE]);
    await db.doc(sourcePath(UID, SOURCE)).update({ lease: { runId: RUN, at: T } });
    await first.finish(finishInput({ sections: {} }, [], []));
    expect(Object.keys((await mirrorOf())?.sources ?? {})).toStrictEqual([OTHER]);
    await db.doc(sourcePath(UID, OTHER)).update({ lease: { runId: RUN, at: T } });
    await second.finish(finishInput({ sections: {} }, [], []));
    expect(await mirrorOf()).toBeUndefined();
  });

  test('a lost lease writes no mirror', async () => {
    await setSource(leased(FOREIGN));
    await expect(store.finish(finishInput({ sections: { L01: { hash: 'h-new', ...HELD } } }))).resolves.toBe(false);
    expect(await mirrorOf()).toBeUndefined();
  });
});

describe('fail', () => {
  test('records failed with the cause, keeps the title and the states, counts one run and removes the lease', async () => {
    const sections = { L01: { hash: 'h0' } };
    await setSource({ ...leased(), sections, batch: BATCH, sync: { title: 'Notes', result: 'ok', sections: { inDoc: 1, withLesson: 1 } } });
    await expect(store.fail('readError')).resolves.toStrictEqual({ failedRuns: 1, pausedNow: false });
    const { sync, ...source } = (await sourceOf()) ?? {};
    expect(source).toStrictEqual({ docId: DOC_ID, sections, batch: BATCH });
    const { lastRunAt, ...status } = sync as Record<string, unknown>;
    expect(lastRunAt).toBeInstanceOf(Timestamp);
    expect(status).toStrictEqual({ title: 'Notes', result: 'failed', cause: 'readError', failedRuns: 1, sections: { inDoc: 1, withLesson: 1 } });
  });

  test('sets the entry with the cause, the count and the held sections', async () => {
    await setSource({ ...leased(), sections: { L01: { hash: 'h0', ...HELD }, L02: { hash: 'h2' } } });
    await store.fail('emptyBody');
    expect(await mirrorOf()).toStrictEqual({
      sources: { [SOURCE]: { cause: 'emptyBody', failedRuns: 1, paused: false, at: expect.any(Timestamp), held: { L01: 'refusal' } } },
    });
  });

  test('pauses at the limit once and counts on', async () => {
    await setSource({ ...leased(), sync: { failedRuns: LIMIT - 1 } });
    await expect(store.fail('error')).resolves.toStrictEqual({ failedRuns: LIMIT, pausedNow: true });
    expect((await sourceOf())?.sync).toMatchObject({ failedRuns: LIMIT, paused: true });
    expect(await mirrorOf()).toMatchObject({ sources: { [SOURCE]: { cause: 'error', failedRuns: LIMIT, paused: true } } });
    await setSource({ ...leased(), sync: { failedRuns: LIMIT, paused: true } });
    await expect(store.fail('error')).resolves.toStrictEqual({ failedRuns: LIMIT + 1, pausedNow: false });
    expect((await sourceOf())?.sync).toMatchObject({ failedRuns: LIMIT + 1, paused: true });
  });

  test.each([
    ['a gone source', undefined],
    ['a missing lease', { docId: DOC_ID, sections: {} }],
    ['a foreign lease', leased(FOREIGN)],
  ])('writes nothing for %s', async (_name, data) => {
    if (data !== undefined) await setSource(data);
    await expect(store.fail('error')).resolves.toBe(false);
    expect(await sourceOf()).toStrictEqual(data);
    expect(await mirrorOf()).toBeUndefined();
  });
});

describe('fail of a paused source', () => {
  const sections = {
    L01: { hash: 'h1', regenerate: true as const },
    L02: { inOtherSource: true as const },
    L03: { hash: 'h3', ...HELD },
    L04: { hash: 'h4', missing: true as const },
  };
  const probe = (): Promise<unknown> => setSource({ ...leased(), sections, sync: { failedRuns: LIMIT, paused: true, pausedAt: SAVED } });
  const pausedAtOf = async (): Promise<unknown> => (((await sourceOf())?.sync ?? {}) as Record<string, unknown>).pausedAt;

  test('the pause sets pausedAt to a server time', async () => {
    await setSource({ ...leased(), sync: { failedRuns: LIMIT - 1 } });
    await store.fail('error');
    const pausedAt = await pausedAtOf();
    expect(pausedAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((pausedAt as Timestamp).toMillis() - Date.now())).toBeLessThan(60_000);
  });

  test('a later failure of a refresh run keeps pausedAt', async () => {
    await probe();
    await store.fail('error');
    expect(await pausedAtOf()).toStrictEqual(SAVED);
  });

  test.each([
    ['emptyBody', undefined],
    ['noSections', undefined],
    ['readError', 401],
    ['readError', 403],
    ['readError', 404],
  ] as const)('a probe that fails with %s and status %s frees every held id', async (cause, status) => {
    await probe();
    await expect(storeOf(SOURCE, 'schedule').fail(cause, status)).resolves.toStrictEqual({ failedRuns: LIMIT + 1, pausedNow: false });
    const source = await sourceOf();
    expect(source?.sections).toStrictEqual({
      L01: { hash: 'h1', missing: true },
      L02: { inOtherSource: true },
      L03: { hash: 'h3', ...HELD, missing: true },
      L04: { hash: 'h4', missing: true },
    });
    expect(source?.sync).toMatchObject({ paused: true, pausedAt: SAVED, cause });
    expect(await mirrorOf()).toMatchObject({ sources: { [SOURCE]: { cause, paused: true, held: {} } } });
  });

  test('a freeing probe writes no other source', async () => {
    const other = { docId: 'sync-write-Doc_2', sections: { L01: { inOtherSource: true } } };
    await probe();
    await setSource(other, OTHER);
    await storeOf(SOURCE, 'schedule').fail('readError', 404);
    expect(await sourceOf(OTHER)).toStrictEqual(other);
  });

  test.each([
    ['readError', 503],
    ['readError', 429],
    ['readError', undefined],
    ['error', undefined],
    ['duplicateHeadings', undefined],
  ] as const)('a probe that fails with %s and status %s frees nothing and restarts the hold', async (cause, status) => {
    await probe();
    await storeOf(SOURCE, 'schedule').fail(cause, status);
    const source = await sourceOf();
    expect(source?.sections).toStrictEqual(sections);
    const pausedAt = ((source?.sync ?? {}) as Record<string, unknown>).pausedAt as Timestamp;
    expect(pausedAt.toMillis()).toBeGreaterThan(SAVED.toMillis());
    expect(Math.abs(pausedAt.toMillis() - Date.now())).toBeLessThan(60_000);
  });

  test('a refresh run frees nothing and keeps pausedAt', async () => {
    await probe();
    await store.fail('readError', 404);
    const source = await sourceOf();
    expect(source?.sections).toStrictEqual(sections);
    expect(await pausedAtOf()).toStrictEqual(SAVED);
  });

  test('a schedule run that pauses the source now frees nothing', async () => {
    await setSource({ ...leased(), sections, sync: { failedRuns: LIMIT - 1 } });
    await storeOf(SOURCE, 'schedule').fail('readError', 404);
    const source = await sourceOf();
    expect(source?.sections).toStrictEqual(sections);
    expect(await pausedAtOf()).toBeInstanceOf(Timestamp);
  });

  test('a reset removes pausedAt', async () => {
    await probe();
    await store.finish({ ...finishInput({ sections: {} }), outcome: { result: 'noChanges' } });
    const sync = (await sourceOf())?.sync as Record<string, unknown>;
    expect(sync).not.toHaveProperty('paused');
    expect(sync).not.toHaveProperty('pausedAt');
  });
});
