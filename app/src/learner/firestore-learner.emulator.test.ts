import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { learnerPath, lessonPath, progressPath, statsMonthPath, statsSummaryPath, wordPagePath } from '@repentitor/core/store/paths';
import {
  collection,
  type DocumentData,
  disableNetwork,
  doc,
  type Firestore,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { firestoreLearnerPort } from './firestore-learner.ts';
import { type MarkStore, memoryMarkStore } from './marks.ts';
import type { LearnerState } from './port.ts';

const UID = 'u1';
const BERLIN = 'Europe/Berlin';
const NOVEMBER = '2026-11-20T12:00:00+01:00';
const OLD = new Timestamp(1_790_000_000, 123456789);
const LATER = new Timestamp(1_790_000_100, 0);
const LATEST = new Timestamp(1_790_000_200, 0);

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-repentitor' });
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env?.cleanup();
});

const client = (uid = UID) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const seed = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

const lesson = (id: 'L01' | 'L02', title: string, updatedAt: unknown, extra: DocumentData = {}) => ({
  schemaVersion: 1,
  id,
  kind: 'lesson',
  number: Number(id.slice(1)),
  title,
  topic: 'Present Simple',
  date: '2026-01-12',
  dateApprox: false,
  order: Number(id.slice(1)),
  items: [],
  grammar: [],
  exercises: [],
  updatedAt,
  ...extra,
});

const month = (activeDays: string[]) => ({ schemaVersion: 1, activeDays });

const start = (db: Firestore, marks: MarkStore, at: string) =>
  new Promise<LearnerState[]>((resolve) => {
    const states: LearnerState[] = [];
    firestoreLearnerPort(db, marks, () => Date.parse(at)).watch(UID, BERLIN, (state) => {
      states.push(state);
      if (state.status === 'fresh' || state.status === 'offline') resolve(states);
    });
  });

const dataOf = (states: LearnerState[]) => {
  const state = states.at(-1);
  if (state === undefined || state.status === 'loading') throw new Error('no data');
  return state.data;
};

const titles = (states: LearnerState[]) => Object.fromEntries(Object.entries(dataOf(states).lessons).map(([id, each]) => [id, each.title]));

const seedLessons = async () => {
  await seed(lessonPath(UID, 'L01'), lesson('L01', 'One', OLD));
  await seed(lessonPath(UID, 'L02'), lesson('L02', 'Two', OLD));
};

const afterDelta = async () => {
  await seedLessons();
  const db = client();
  const marks = memoryMarkStore();
  await start(db, marks, NOVEMBER);
  await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));
  await seed(lessonPath(UID, 'L02'), lesson('L02', 'Two new', OLD));
  const states = await start(db, marks, NOVEMBER);
  return { db, marks, states };
};

describe('emulator clients', () => {
  it('run under the project rules', async () => {
    await seed(lessonPath('u2', 'L01'), lesson('L01', 'One', OLD));
    await assertFails(getDocs(collection(client(), `${learnerPath('u2')}/lessons`)));
  });

  it('two owner clients have separate caches', async () => {
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-15']));
    const a = client();
    const b = client();
    await getDocsFromServer(collection(a, `${learnerPath(UID)}/stats`));
    expect((await getDocsFromCache(collection(a, `${learnerPath(UID)}/stats`))).size).toBe(1);
    expect((await getDocsFromCache(collection(b, `${learnerPath(UID)}/stats`))).size).toBe(0);
  });
});

describe('firestoreLearnerPort', () => {
  it('first start reads every collection in full', async () => {
    await seedLessons();
    await seed(progressPath(UID, 'L01'), { schemaVersion: 1, updatedAt: serverTimestamp() });
    await seed(progressPath(UID, 'L02'), { schemaVersion: 99, updatedAt: serverTimestamp() });
    await seed(wordPagePath(UID, '2026-11'), { schemaVersion: 1, updatedAt: serverTimestamp(), words: {} });
    await seed(statsMonthPath(UID, '2026-10'), month(['2026-10-01']));
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-01']));
    await seed(statsSummaryPath(UID), { schemaVersion: 1, at: 0, streak: 1, lastDay: '2026-11-16', due: 2, hard: 0 });
    const marks = memoryMarkStore();

    const states = await start(client(), marks, NOVEMBER);

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'fresh']);
    const data = dataOf(states);
    expect(Object.keys(data.lessons).sort()).toEqual(['L01', 'L02']);
    expect(Object.keys(data.progress)).toEqual(['L01']);
    expect(Object.keys(data.words)).toEqual(['2026-11']);
    expect(Object.keys(data.stats).sort()).toEqual(['2026-10', '2026-11']);
    expect(marks.read(UID).progress?.count).toBe(2);
    expect(marks.read(UID).statsMonth).toBe('2026-11');
  });

  it('delta read returns only the changed document', async () => {
    const { states } = await afterDelta();

    expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
  });

  it('unchanged collection keeps the stale cache', async () => {
    const { db, marks } = await afterDelta();

    const states = await start(db, marks, NOVEMBER);

    expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
  });

  it('fewer cached documents trigger a full read', async () => {
    const { marks } = await afterDelta();

    const states = await start(client(), marks, NOVEMBER);

    expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two new' });
  });

  it('fewer cached stats months trigger a full stats read', async () => {
    await seed(statsMonthPath(UID, '2026-10'), month(['2026-10-01']));
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-01']));
    const marks = memoryMarkStore();
    await start(client(), marks, NOVEMBER);

    const states = await start(client(), marks, NOVEMBER);

    expect(Object.keys(dataOf(states).stats).sort()).toEqual(['2026-10', '2026-11']);
    expect(marks.read(UID).statsCount).toBe(2);
  });

  it('tombstone removes a lesson', async () => {
    const { db, marks } = await afterDelta();
    await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATEST, { deletedAt: LATEST }));

    const states = await start(db, marks, NOVEMBER);

    expect(Object.keys(dataOf(states).lessons)).toEqual(['L02']);
    expect(marks.read(UID).lessons?.count).toBe(2);
  });

  it('stats months across a month change', async () => {
    await seed(statsMonthPath(UID, '2026-10'), month(['2026-10-01']));
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-01']));
    const db = client();
    const marks = memoryMarkStore();
    await start(db, marks, '2026-11-30T23:30:00+01:00');
    await seed(statsMonthPath(UID, '2026-10'), month(['2026-10-01', '2026-10-02']));
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-01', '2026-11-30']));
    await seed(statsMonthPath(UID, '2026-12'), month(['2026-12-01']));

    const states = await start(db, marks, '2026-12-01T00:30:00+01:00');

    const { stats } = dataOf(states);
    expect(stats['2026-10']?.activeDays).toEqual(['2026-10-01']);
    expect(stats['2026-11']?.activeDays).toEqual(['2026-11-01', '2026-11-30']);
    expect(stats['2026-12']?.activeDays).toEqual(['2026-12-01']);
    expect(marks.read(UID).statsMonth).toBe('2026-12');
  });

  it('offline start keeps the cache', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    await start(db, marks, NOVEMBER);
    const before = structuredClone(marks.read(UID));
    await disableNetwork(db);

    const states = await start(db, marks, '2026-12-01T00:30:00+01:00');

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'offline']);
    expect(states[2]).toEqual({ ...states[1], status: 'offline' });
    expect(titles(states)).toEqual({ L01: 'One', L02: 'Two' });
    expect(marks.read(UID)).toEqual(before);
  });

  it('stop suppresses every later emission', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    const states: LearnerState[] = [];
    const stop = firestoreLearnerPort(db, marks, () => Date.parse(NOVEMBER)).watch(UID, BERLIN, (state) => states.push(state));
    stop();

    await start(db, marks, NOVEMBER);

    expect(states).toEqual([{ status: 'loading' }]);
  });
});
