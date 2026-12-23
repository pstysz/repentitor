import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import type { ReviewLogRecord } from '@repentitor/core/log/record';
import type { EntryState } from '@repentitor/core/srs/state';
import { emptyCounters } from '@repentitor/core/stats/day';
import type { Buckets } from '@repentitor/core/stats/interval';
import {
  learnerPath,
  lessonPath,
  progressPath,
  removedPath,
  reportPath,
  reviewLogPath,
  statsMonthPath,
  statsSummaryPath,
  wordPagePath,
} from '@repentitor/core/store/paths';
import type { StatsSummary } from '@repentitor/core/store/stats';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  type DocumentData,
  disableNetwork,
  doc,
  enableNetwork,
  type Firestore,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  initializeFirestore,
  memoryEagerGarbageCollector,
  memoryLocalCache,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryMarkStore } from '../test-learner.ts';
import { firestoreLearnerPort, type Net } from './firestore-learner.ts';
import type { MarkStore } from './marks.ts';
import type { LearnerState } from './port.ts';
import { answerOps, flushOps, type Known, type ReportFields, removalOps, reportOps, summaryOp } from './writes.ts';

vi.mock('firebase/firestore', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...original,
    getDocFromServer: vi.fn(original.getDocFromServer),
    getDocsFromCache: vi.fn(original.getDocsFromCache),
    getDocsFromServer: vi.fn(original.getDocsFromServer),
  };
});

const UID = 'u1';
const BERLIN = 'Europe/Berlin';
const NOVEMBER = '2026-11-20T12:00:00+01:00';
const OLD = new Timestamp(1_790_000_000, 123456789);
const LATER = new Timestamp(1_790_000_100, 0);
const LATEST = new Timestamp(1_790_000_200, 0);
const profile = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: [] };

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

const manualNet = (onLine: boolean) => {
  const target = new EventTarget();
  const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
  const net: Net & { timers: typeof timers; state: { onLine: boolean } } = {
    target,
    state: { onLine },
    onLine: () => net.state.onLine,
    timers,
    later: (ms, run) => {
      const timer = { ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  };
  return net;
};

const start = (db: Firestore, marks: MarkStore, at: string, zone = BERLIN) =>
  new Promise<LearnerState[]>((resolve) => {
    const states: LearnerState[] = [];
    firestoreLearnerPort(db, marks, () => Date.parse(at), manualNet(false)).watch(UID, zone, (state) => {
      states.push(state);
      if (state.status === 'fresh' || state.status === 'offline') resolve(states);
    });
  });

const watching = (db: Firestore, marks: MarkStore, at: string, net: Net, now = () => Date.parse(at)) => {
  const states: LearnerState[] = [];
  const waiting: { status: LearnerState['status']; resolve: () => void }[] = [];
  const port = firestoreLearnerPort(db, marks, now, net);
  const stop = port.watch(UID, BERLIN, (state) => {
    states.push(state);
    for (const each of waiting.filter(({ status }) => status === state.status)) each.resolve();
  });
  const next = (status: LearnerState['status']) => new Promise<void>((resolve) => waiting.push({ status, resolve }));
  return { port, stop, states, next };
};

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
    await seed(removedPath(UID, 'L01'), { schemaVersion: 1, updatedAt: serverTimestamp(), items: { c01: 1_790_000_000_000 } });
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
    expect(Object.keys(data.removed)).toEqual(['L01']);
    expect(Object.keys(data.stats).sort()).toEqual(['2026-10', '2026-11']);
    expect(marks.read(UID).progress?.count).toBe(2);
    expect(marks.read(UID).removed?.count).toBe(1);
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

  it('unknown time zone gives offline with the cache', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    await start(db, marks, NOVEMBER);
    const before = structuredClone(marks.read(UID));

    const states = await start(db, marks, NOVEMBER, 'Mars/Olympus');

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'offline']);
    expect(titles(states)).toEqual({ L01: 'One', L02: 'Two' });
    expect(marks.read(UID)).toEqual(before);
  });

  it('stop suppresses every later emission', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    const states: LearnerState[] = [];
    const stop = firestoreLearnerPort(db, marks, () => Date.parse(NOVEMBER), manualNet(false)).watch(UID, BERLIN, (state) => states.push(state));
    stop();

    await start(db, marks, NOVEMBER);

    expect(states).toEqual([{ status: 'loading' }]);
  });

  describe('after an offline start', () => {
    const offlineStart = async (onLine = false) => {
      await seedLessons();
      const db = client();
      const marks = memoryMarkStore();
      await start(db, marks, NOVEMBER);
      await disableNetwork(db);
      const net = manualNet(onLine);
      const online = net.target;
      const add = vi.spyOn(online, 'addEventListener');
      const remove = vi.spyOn(online, 'removeEventListener');
      const watch = watching(db, marks, NOVEMBER, net);
      await watch.next('offline');
      await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
      return { db, marks, net, online, add, remove, ...watch };
    };

    const retried = (net: ReturnType<typeof manualNet>, count: number) => vi.waitFor(() => expect(net.timers).toHaveLength(count));

    const statuses = (states: LearnerState[]) => states.map((state) => state.status);

    it('offline start reads again on the next online event', async () => {
      const { db, net, online, states, next } = await offlineStart();
      await enableNetwork(db);
      await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));
      const fresh = next('fresh');

      online.dispatchEvent(new Event('online'));
      await fresh;

      expect(statuses(states)).toEqual(['loading', 'cached', 'offline', 'fresh']);
      expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
      expect(net.timers).toHaveLength(0);
    });

    it('offline start while online retries after 5 s', async () => {
      const { db, net, add, states, next } = await offlineStart(true);
      await retried(net, 1);
      await enableNetwork(db);
      await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));
      const fresh = next('fresh');

      net.timers[0]?.run();
      await fresh;

      expect(net.timers.map(({ ms }) => ms)).toEqual([5000]);
      expect(add).toHaveBeenCalledTimes(1);
      expect(statuses(states)).toEqual(['loading', 'cached', 'offline', 'fresh']);
      expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
    });

    const afterThreeRetries = async () => {
      const begun = await offlineStart(true);
      for (const index of [0, 1, 2]) {
        await retried(begun.net, index + 1);
        const offline = begun.next('offline');
        begun.net.timers[index]?.run();
        await offline;
      }
      return begun;
    };

    it('three failed retries wait for the online event', async () => {
      const { net, add } = await afterThreeRetries();

      expect(net.timers.map(({ ms }) => ms)).toEqual([5000, 30000, 120000]);
      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith('online', expect.any(Function));
    });

    it('online event restarts the retries', async () => {
      const { net, online, next } = await afterThreeRetries();
      const offline = next('offline');

      online.dispatchEvent(new Event('online'));
      await offline;

      await retried(net, 4);
      expect(net.timers.at(-1)?.ms).toBe(5000);
    });

    it('stop removes the listener and cancels a pending retry', async () => {
      const { net, remove, stop } = await offlineStart(true);
      await retried(net, 1);

      stop();

      expect(net.timers[0]?.cancelled).toBe(true);
      expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
    });

    it('online event during a pending retry reads at once', async () => {
      const { db, net, online, remove, states, next } = await offlineStart(true);
      await retried(net, 1);
      expect(net.timers[0]?.ms).toBe(5000);
      await enableNetwork(db);
      await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));
      const fresh = next('fresh');

      online.dispatchEvent(new Event('online'));
      await fresh;

      expect(net.timers[0]?.cancelled).toBe(true);
      expect(net.timers).toHaveLength(1);
      expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
      await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('online', expect.any(Function)));
    });

    it('online event restarts the retry count', async () => {
      const { net, online, next } = await offlineStart(true);
      for (const index of [0, 1]) {
        await retried(net, index + 1);
        const offline = next('offline');
        net.timers[index]?.run();
        await offline;
      }
      await retried(net, 3);
      const offline = next('offline');

      online.dispatchEvent(new Event('online'));
      await offline;

      await retried(net, 4);
      expect(net.timers.map(({ ms }) => ms)).toEqual([5000, 30000, 120000, 5000]);
    });

    it('online event during a running read reads once more', async () => {
      const { db, marks, online, states } = await offlineStart();

      online.dispatchEvent(new Event('online'));
      online.dispatchEvent(new Event('online'));
      online.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(statuses(states).filter((status) => status === 'offline')).toHaveLength(3));
      await start(db, marks, NOVEMBER);

      expect(statuses(states)).toEqual(['loading', 'cached', 'offline', 'offline', 'offline']);
    });

    it('failed re-read waits for the next online event', async () => {
      const { db, online, states, next } = await offlineStart();
      const second = next('offline');
      online.dispatchEvent(new Event('online'));
      await second;
      await enableNetwork(db);
      const fresh = next('fresh');

      online.dispatchEvent(new Event('online'));
      await fresh;

      expect(statuses(states)).toEqual(['loading', 'cached', 'offline', 'offline', 'fresh']);
    });

    it('stop after an offline start removes the online listener', async () => {
      const { db, marks, online, remove, stop, states } = await offlineStart();

      stop();
      await enableNetwork(db);
      online.dispatchEvent(new Event('online'));
      await start(db, marks, NOVEMBER);

      expect(statuses(states)).toEqual(['loading', 'cached', 'offline']);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
    });

    it('stop before an offline load ends arms no online listener', async () => {
      await seedLessons();
      const db = client();
      const marks = memoryMarkStore();
      await start(db, marks, NOVEMBER);
      await disableNetwork(db);
      const net = manualNet(false);
      const add = vi.spyOn(net.target, 'addEventListener');
      const { stop } = watching(db, marks, NOVEMBER, net);

      stop();
      await start(db, marks, NOVEMBER);

      expect(add).not.toHaveBeenCalled();
    });

    it('two online events run one re-read', async () => {
      const { db, marks, online, states, next } = await offlineStart();
      await enableNetwork(db);
      const fresh = next('fresh');

      online.dispatchEvent(new Event('online'));
      online.dispatchEvent(new Event('online'));
      await fresh;
      await start(db, marks, NOVEMBER);

      expect(statuses(states).filter((status) => status === 'fresh')).toHaveLength(1);
    });
  });
});

describe('refreshLessons', () => {
  const statuses = (states: LearnerState[]) => states.map((state) => state.status);

  const freshCount = (states: LearnerState[]) => statuses(states).filter((status) => status === 'fresh').length;

  const freshStart = async () => {
    await seedLessons();
    await seed(progressPath(UID, 'L01'), { schemaVersion: 1, updatedAt: OLD });
    const db = client();
    const marks = memoryMarkStore();
    const watch = watching(db, marks, NOVEMBER, manualNet(false));
    await watch.next('fresh');
    return { db, marks, ...watch };
  };

  it('emits the changed lesson with the old progress and moves only the lessons mark', async () => {
    const { marks, port, states, next } = await freshStart();
    const before = structuredClone(marks.read(UID));
    await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));
    await seed(progressPath(UID, 'L02'), { schemaVersion: 1, updatedAt: LATER });
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect(statuses(states)).toEqual(['loading', 'cached', 'fresh', 'fresh']);
    expect(titles(states)).toEqual({ L01: 'One new', L02: 'Two' });
    expect(Object.keys(dataOf(states).progress)).toEqual(['L01']);
    expect(marks.read(UID).lessons).toEqual({ seconds: LATER.seconds, nanoseconds: 0, count: 2 });
    expect(marks.read(UID).progress).toEqual(before.progress);
    expect(marks.read(UID).statsMonth).toBe(before.statsMonth);
  });

  it.each([
    ['a stored', ['2026-11']],
    ['a new', []],
  ])('keeps the day counters written since the start in %s stats month', async (_name, stored) => {
    for (const id of stored) await seed(statsMonthPath(UID, id), { schemaVersion: 1, days: { '26': { ...emptyCounters(), n: 1 } } });
    const { port, states, next } = await freshStart();
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(stored), logDays: new Set(), removed: new Set(), words: new Set() };
    const ops = flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known });
    const summary: StatsSummary = { schemaVersion: 1, at: 1_000, streak: 1, lastDay: '2026-11-26', due: 0, hard: 0 };
    await port.write([...ops, summaryOp(UID, summary)]);
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    const { stats } = dataOf(states);
    expect(Object.keys(stats)).toEqual(['2026-11']);
    expect(stats['2026-11']?.days?.['26']).toMatchObject({ n: 2 + stored.length, ok: 2, ms: 900 });
  });

  it('keeps the day counters written while the lessons read ran', async () => {
    const { port, states, next } = await freshStart();
    const server = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
    vi.mocked(getDocFromServer).mockClear();
    vi.mocked(getDocsFromServer).mockImplementationOnce(async (ref) => {
      const lessons = await server.getDocsFromServer(ref);
      await Promise.all(vi.mocked(getDocFromServer).mock.results.map((result) => result.value));
      await port.write(flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
      return lessons;
    });
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect(dataOf(states).stats['2026-11']?.days?.['26']).toMatchObject({ n: 2, ok: 2, ms: 900 });
  });

  it('keeps the counters of the month this tab read after another tab moved the stats month', async () => {
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-15']));
    const marks = memoryMarkStore();
    let at = '2026-11-30T23:30:00+01:00';
    const { port, states, next } = watching(client(), marks, at, manualNet(false), () => Date.parse(at));
    await next('fresh');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(['2026-11']), logDays: new Set(), removed: new Set(), words: new Set() };
    await port.write(flushOps({ uid: UID, day: '2026-11-30', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
    await start(client(), marks, '2026-12-01T00:30:00+01:00');
    expect(marks.read(UID).statsMonth).toBe('2026-12');
    at = '2026-12-01T00:35:00+01:00';
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect(dataOf(states).stats['2026-11']?.days?.['30']).toMatchObject({ n: 2, ok: 2, ms: 900 });
  });

  it('reads the month that began while the lessons read ran', async () => {
    let at = '2026-11-30T23:59:00+01:00';
    const { port, states, next } = watching(client(), memoryMarkStore(), at, manualNet(false), () => Date.parse(at));
    await next('fresh');
    const server = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
    vi.mocked(getDocsFromServer).mockImplementationOnce(async (ref) => {
      const lessons = await server.getDocsFromServer(ref);
      at = '2026-12-01T00:00:30+01:00';
      await port.write(flushOps({ uid: UID, day: '2026-12-01', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
      return lessons;
    });
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect(dataOf(states).stats['2026-12']?.days?.['01']).toMatchObject({ n: 2, ok: 2, ms: 900 });
  });

  it.each([
    ['a lesson refresh', 'refreshLessons', '2026-11'],
    ['a reread', 'reread', '2026-12'],
  ] as const)('reads the month that began while the stats read of %s ran', async (_name, trigger, statsMonth) => {
    let at = '2026-11-30T23:59:59+01:00';
    const marks = memoryMarkStore();
    const { port, states, next } = watching(client(), marks, at, manualNet(false), () => Date.parse(at));
    await next('fresh');
    const server = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
    let written: Promise<void> | undefined;
    vi.mocked(getDocFromServer).mockImplementationOnce(async (ref) => {
      const november = await server.getDocFromServer(ref);
      at = '2026-12-01T00:00:30+01:00';
      written = port.write(flushOps({ uid: UID, day: '2026-12-01', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
      return november;
    });
    const fresh = next('fresh');

    port[trigger]();
    await fresh;
    await written;

    expect(dataOf(states).stats['2026-12']?.days?.['01']).toMatchObject({ n: 2, ok: 2, ms: 900 });
    expect(marks.read(UID).statsMonth).toBe(statsMonth);
  });

  it('keeps the day counters written after their month read while an older month read ran', async () => {
    let at = '2026-11-30T23:59:00+01:00';
    const { port, states, next } = watching(client(), memoryMarkStore(), at, manualNet(false), () => Date.parse(at));
    await next('fresh');
    at = '2026-12-01T00:00:30+01:00';
    const server = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
    let written: Promise<void> | undefined;
    vi.mocked(getDocFromServer).mockClear();
    vi.mocked(getDocFromServer).mockImplementationOnce(async (ref) => {
      const november = await server.getDocFromServer(ref);
      await vi.mocked(getDocFromServer).mock.results[1]?.value;
      written = port.write(flushOps({ uid: UID, day: '2026-12-01', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
      return november;
    });
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;
    await written;

    expect(dataOf(states).stats['2026-12']?.days?.['01']).toMatchObject({ n: 2, ok: 2, ms: 900 });
  });

  const eagerStart = async () => {
    const app = initializeApp({ projectId: 'demo-repentitor', apiKey: 'demo-key' }, 'eager-cache');
    const db = initializeFirestore(app, { localCache: memoryLocalCache({ garbageCollector: memoryEagerGarbageCollector() }) });
    const { host, port } = env.emulators.firestore as { host: string; port: number };
    connectFirestoreEmulator(db, host, port, { mockUserToken: { sub: UID } });
    const watch = watching(db, memoryMarkStore(), NOVEMBER, manualNet(false));
    await watch.next('fresh');
    const close = () => {
      watch.stop();
      return deleteApp(app);
    };
    return { db, close, ...watch };
  };

  it('keeps the loaded stats months when the cache dropped them', async () => {
    await seed(statsMonthPath(UID, '2026-11'), month(['2026-11-15']));
    const { db, port, states, next, close } = await eagerStart();
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect((await getDocsFromCache(collection(db, `${learnerPath(UID)}/stats`))).size).toBe(0);
    expect(Object.keys(dataOf(states).stats)).toEqual(['2026-11']);
    await close();
  });

  it('keeps every day of a stats month merged into on a cache that drops documents', async () => {
    await seed(statsMonthPath(UID, '2026-11'), { ...month(['2026-11-15']), days: { '15': { ...emptyCounters(), n: 1 } } });
    const { port, states, next, close } = await eagerStart();
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    const known: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
    await port.write(flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known }));
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    const stats = dataOf(states).stats['2026-11'];
    expect(stats?.activeDays).toEqual(['2026-11-15', '2026-11-26']);
    expect(stats?.days?.['15']).toMatchObject({ n: 1 });
    expect(stats?.days?.['26']).toMatchObject({ n: 2, ok: 2, ms: 900 });
    await close();
  });

  it('a tombstone removes the lesson from the emitted data', async () => {
    const { port, states, next } = await freshStart();
    await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER, { deletedAt: LATER }));
    const fresh = next('fresh');

    port.refreshLessons();
    await fresh;

    expect(Object.keys(dataOf(states).lessons)).toEqual(['L02']);
  });

  it('a trigger during the start read gives one more fresh state after it', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    const { port, states } = watching(db, marks, NOVEMBER, manualNet(false));

    port.refreshLessons();
    port.refreshLessons();
    await vi.waitFor(() => expect(freshCount(states)).toBe(2));
    await start(db, marks, NOVEMBER);

    expect(statuses(states)).toEqual(['loading', 'cached', 'fresh', 'fresh']);
  });

  it('a trigger during a lessons read gives one more read after it', async () => {
    const { db, marks, port, states } = await freshStart();

    port.refreshLessons();
    port.refreshLessons();
    port.refreshLessons();
    await vi.waitFor(() => expect(freshCount(states)).toBe(3));
    await start(db, marks, NOVEMBER);

    expect(freshCount(states)).toBe(3);
  });

  it('a trigger after an offline start emits nothing', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    await start(db, marks, NOVEMBER);
    await disableNetwork(db);
    const { port, states, next } = watching(db, marks, NOVEMBER, manualNet(false));
    await next('offline');

    port.refreshLessons();
    await start(db, marks, NOVEMBER);

    expect(statuses(states)).toEqual(['loading', 'cached', 'offline']);
  });

  it('a trigger during an offline start read gives no lessons read after the retry', async () => {
    await seedLessons();
    const db = client();
    const marks = memoryMarkStore();
    await start(db, marks, NOVEMBER);
    await disableNetwork(db);
    const net = manualNet(false);
    const add = vi.spyOn(net.target, 'addEventListener');
    const { port, states, next } = watching(db, marks, NOVEMBER, net);
    port.refreshLessons();
    await next('offline');
    await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    await enableNetwork(db);
    const fresh = next('fresh');

    net.target.dispatchEvent(new Event('online'));
    await fresh;
    await start(db, marks, NOVEMBER);

    expect(statuses(states)).toEqual(['loading', 'cached', 'offline', 'fresh']);
  });

  it('a trigger after stop emits nothing', async () => {
    const { db, marks, port, states, stop } = await freshStart();

    stop();
    port.refreshLessons();
    await start(db, marks, NOVEMBER);

    expect(statuses(states)).toEqual(['loading', 'cached', 'fresh']);
  });

  it('a failed lessons read emits nothing and keeps the marks', async () => {
    const { db, marks, port, states } = await freshStart();
    const before = structuredClone(marks.read(UID));
    await disableNetwork(db);

    port.refreshLessons();
    await start(db, marks, NOVEMBER);

    expect(statuses(states)).toEqual(['loading', 'cached', 'fresh']);
    expect(marks.read(UID)).toEqual(before);
  });
});

describe('reread', () => {
  const entry = (reps: number, lastReviewAt: number): EntryState => ({
    state: 2,
    scheduleStatus: 'review',
    stability: 3,
    stabilityFast: 2,
    difficulty: 5,
    dueAt: 5_000,
    lastReviewAt,
    reps,
    lapses: 0,
    scheduledDays: 3,
    learningStep: 0,
    v: 1,
    recent: [],
    hard: null,
  });

  const none: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };

  const freshStart = async () => {
    await seedLessons();
    await seed(progressPath(UID, 'L01'), { schemaVersion: 1, updatedAt: OLD, items: { c01: entry(1, 1000) } });
    const db = client();
    const marks = memoryMarkStore();
    const watch = watching(db, marks, NOVEMBER, manualNet(false));
    await watch.next('fresh');
    return { db, marks, ...watch };
  };

  it('after a second client write emits its newer item', async () => {
    const { port, states, next } = await freshStart();
    const second = firestoreLearnerPort(client(), memoryMarkStore(), () => Date.parse(NOVEMBER), manualNet(false));
    await second.write(answerOps({ uid: UID, day: '2026-11-26', states: { 'L01:c01': entry(2, 2000) }, records: {}, pages: {}, known: none }));
    const fresh = next('fresh');

    port.reread();
    await fresh;

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'fresh', 'fresh']);
    expect(dataOf(states).progress.L01?.items?.c01).toEqual(entry(2, 2000));
  });

  it('heard during a lessons read emits one full read with the newer item and lesson', async () => {
    const { port, states } = await freshStart();
    const second = firestoreLearnerPort(client(), memoryMarkStore(), () => Date.parse(NOVEMBER), manualNet(false));
    await second.write(answerOps({ uid: UID, day: '2026-11-26', states: { 'L01:c01': entry(2, 2000) }, records: {}, pages: {}, known: none }));
    await seed(lessonPath(UID, 'L01'), lesson('L01', 'One new', LATER));

    port.refreshLessons();
    port.reread();
    await vi.waitFor(() => expect(dataOf(states).progress.L01?.items?.c01).toEqual(entry(2, 2000)));

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'fresh', 'fresh']);
    expect(titles(states).L01).toBe('One new');
  });

  it('keeps the day counters written after the stats read while another read ran', async () => {
    const { marks, port, states, next } = await freshStart();
    const server = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    let written: Promise<void> | undefined;
    vi.mocked(getDocFromServer).mockClear();
    vi.mocked(getDocsFromServer).mockImplementationOnce(async (ref) => {
      const lessons = await server.getDocsFromServer(ref);
      await Promise.all(vi.mocked(getDocFromServer).mock.results.map((result) => result.value));
      written = port.write(flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known: none }));
      return lessons;
    });
    const fresh = next('fresh');

    port.reread();
    await fresh;
    await written;

    expect(dataOf(states).stats['2026-11']?.days?.['26']).toMatchObject({ n: 2, ok: 2, ms: 900 });
    expect(marks.read(UID).statsCount).toBe(1);
  });

  it('keeps the day counters written during a failed read in the offline state', async () => {
    const { db, port, states, next } = await freshStart();
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    await disableNetwork(db);
    const offline = next('offline');

    port.reread();
    const written = port.write(flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known: none }));
    await offline;
    await enableNetwork(db);
    await written;

    expect(dataOf(states).stats['2026-11']?.days?.['26']).toMatchObject({ n: 2, ok: 2, ms: 900 });
    expect(titles(states)).toEqual({ L01: 'One', L02: 'Two' });
  });

  it('gives the offline state when the second stats cache read fails', async () => {
    const { db, port, states, next } = await freshStart();
    const counters = { ...emptyCounters(), n: 2, ok: 2, ms: 900 };
    await disableNetwork(db);
    const offline = next('offline');
    vi.mocked(getDocsFromCache).mockClear();

    port.reread();
    const firstReads = vi.mocked(getDocsFromCache).mock.calls.length;
    vi.mocked(getDocsFromCache).mockRejectedValueOnce(new Error('cache'));
    const written = port.write(flushOps({ uid: UID, day: '2026-11-26', counters, buckets: [2, 0, 0, 0, 0, 0, 0], telemetry: null, known: none }));
    await offline;
    const allReads = vi.mocked(getDocsFromCache).mock.calls.length;
    vi.mocked(getDocsFromCache).mockReset();
    await enableNetwork(db);
    await written;

    expect(allReads).toBe(firstReads + 1);
    expect(dataOf(states).stats).toEqual({});
    expect(titles(states)).toEqual({ L01: 'One', L02: 'Two' });
  });

  it('after stop emits nothing', async () => {
    const { db, marks, port, states, stop } = await freshStart();

    stop();
    port.reread();
    await start(db, marks, NOVEMBER);

    expect(states.map((state) => state.status)).toEqual(['loading', 'cached', 'fresh']);
  });
});

describe('write', () => {
  const DAY = '2026-11-26';
  const MONTH = '2026-11';
  const buckets: Buckets = [1, 0, 0, 0, 0, 0, 0];
  const counters = { ...emptyCounters(), n: 1, ok: 1, ms: 900, cat: { vocab: { n: 1, ok: 1 } } };
  const nothingKnown: Known = { progress: new Set(), months: new Set(), logDays: new Set(), removed: new Set(), words: new Set() };
  const progressKnown: Known = { progress: new Set(['L01']), months: new Set(), logDays: new Set([DAY]), removed: new Set(), words: new Set() };
  const monthKnown: Known = { progress: new Set(), months: new Set([MONTH]), logDays: new Set(), removed: new Set(), words: new Set() };
  const removedKnown: Known = { ...nothingKnown, removed: new Set(['L01']) };
  const MARKED = Date.parse('2026-11-27T21:00:00+01:00');

  const state = (reps: number): EntryState => ({
    state: 2,
    scheduleStatus: 'review',
    stability: 3,
    stabilityFast: 2,
    difficulty: 5,
    dueAt: 1_000,
    lastReviewAt: 500,
    reps,
    lapses: 0,
    scheduledDays: 3,
    learningStep: 0,
    v: 1,
    recent: [],
    hard: null,
  });

  const record = (k: string, g: 1 | 2 | 3 = 3): ReviewLogRecord => ({ k, t: 500, g, o: 'correct', ms: 900, fix: null });

  const port = (db: Firestore) => firestoreLearnerPort(db, memoryMarkStore(), () => Date.parse(NOVEMBER), manualNet(false));

  const answer = (known: Known, key: string, reps: number, records: Record<string, ReviewLogRecord> = {}) =>
    answerOps({ uid: UID, day: DAY, states: { [key]: state(reps) }, records, pages: {}, known });

  const dataAt = async (db: Firestore, path: string) => (await getDoc(doc(db, path))).data();

  it('merge answer creates the progress and log documents', async () => {
    const db = client();

    await port(db).write(answer(nothingKnown, 'L01:c01', 1, { rv1: record('L01:c01') }));

    const progress = await dataAt(db, progressPath(UID, 'L01'));
    expect(progress?.schemaVersion).toBe(1);
    expect(progress?.items).toEqual({ c01: state(1) });
    expect(progress?.updatedAt).toBeInstanceOf(Timestamp);
    expect(await dataAt(db, reviewLogPath(UID, DAY))).toEqual({ schemaVersion: 1, r: { rv1: record('L01:c01') } });
  });

  it('update answer adds a field and keeps the first one', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:c01', 1, { rv1: record('L01:c01') }));

    await port(db).write(answer(progressKnown, 'L01:ex:e01', 2, { rv2: record('L01:ex:e01') }));

    const progress = await dataAt(db, progressPath(UID, 'L01'));
    expect(progress?.items).toEqual({ c01: state(1) });
    expect(progress?.exercises).toEqual({ e01: state(2) });
    expect((await dataAt(db, reviewLogPath(UID, DAY)))?.r).toEqual({ rv1: record('L01:c01'), rv2: record('L01:ex:e01') });
  });

  it('log update that changes an existing record fails under the rules', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:c01', 1, { rv1: record('L01:c01') }));

    await assertFails(port(db).write(answer(progressKnown, 'L01:c01', 2, { rv1: record('L01:c01', 1) })));

    expect((await dataAt(db, reviewLogPath(UID, DAY)))?.r).toEqual({ rv1: record('L01:c01') });
    expect((await dataAt(db, progressPath(UID, 'L01')))?.items).toEqual({ c01: state(1) });
  });

  it('two flushes of one day sum the counters and keep one active day', async () => {
    const db = client();
    await port(db).write(flushOps({ uid: UID, day: DAY, counters, buckets, telemetry: null, known: nothingKnown }));

    await port(db).write(flushOps({ uid: UID, day: DAY, counters, buckets, telemetry: null, known: monthKnown }));

    const stats = await dataAt(db, statsMonthPath(UID, MONTH));
    expect(stats?.activeDays).toEqual([DAY]);
    expect(stats?.days['26']).toMatchObject({ n: 2, ok: 2, ms: 1800, cat: { vocab: { n: 2, ok: 2 } }, buckets });
  });

  it('two days of a new month in one batch keep both days and both active days', async () => {
    const db = client();
    const first = flushOps({ uid: UID, day: '2026-11-25', counters, buckets, telemetry: null, known: nothingKnown });
    const second = flushOps({ uid: UID, day: DAY, counters, buckets, telemetry: null, known: monthKnown });

    await port(db).write([...first, ...second]);

    const stats = await dataAt(db, statsMonthPath(UID, MONTH));
    expect(stats?.activeDays).toEqual(['2026-11-25', DAY]);
    expect(stats?.days['25']).toMatchObject({ n: 1, ok: 1, ms: 900, buckets });
    expect(stats?.days['26']).toMatchObject({ n: 1, ok: 1, ms: 900, buckets });
  });

  it('summary write sets the document and the next one replaces it', async () => {
    const db = client();
    const summary: StatsSummary = { schemaVersion: 1, at: 1_000, streak: 4, lastDay: DAY, due: 7, hard: 2 };

    await port(db).write([summaryOp(UID, summary)]);
    await port(db).write([summaryOp(UID, { ...summary, streak: 5, due: 0 })]);

    expect(await dataAt(db, statsSummaryPath(UID))).toEqual({ ...summary, streak: 5, due: 0 });
  });

  it('offline answer reaches the next offline start', async () => {
    const db = client();
    await disableNetwork(db);

    void port(db).write(answer(nothingKnown, 'L01:c01', 1, { rv1: record('L01:c01') }));
    const states = await start(db, memoryMarkStore(), NOVEMBER);

    expect(states.at(-1)?.status).toBe('offline');
    expect(dataOf(states).progress.L01?.items).toEqual({ c01: state(1) });
  });

  it.each([
    ['merge', nothingKnown],
    ['update', progressKnown],
  ])('map keys with a dash and an underscore stay one segment in %s mode', async (_mode, known) => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:first', 1));

    await port(db).write(answer(known, 'L01:a-b_c', 1));

    const items = (await dataAt(db, progressPath(UID, 'L01')))?.items;
    expect(Object.keys(items).sort()).toEqual(['a-b_c', 'first']);
  });

  it.each([
    ['merge', nothingKnown],
    ['update', progressKnown],
  ])('a reserved map key comes back as a rejected promise in %s mode', async (_mode, known) => {
    await expect(port(client()).write(answer(known, 'L01:__proto__', 1))).rejects.toThrow('cannot begin and end with "__"');
  });

  it('log merge onto an existing day appends the record and keeps the old one', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:c01', 1, { rv1: record('L01:c01') }));

    await port(db).write(answerOps({ uid: UID, day: DAY, states: {}, records: { rv2: record('L01:c02') }, pages: {}, known: nothingKnown }));

    expect(await dataAt(db, reviewLogPath(UID, DAY))).toEqual({ schemaVersion: 1, r: { rv1: record('L01:c01'), rv2: record('L01:c02') } });
  });

  it('month merge onto an existing month sums the counters and keeps one active day', async () => {
    const db = client();
    await port(db).write(flushOps({ uid: UID, day: DAY, counters, buckets, telemetry: null, known: nothingKnown }));

    await port(db).write(flushOps({ uid: UID, day: DAY, counters, buckets, telemetry: null, known: nothingKnown }));

    const stats = await dataAt(db, statsMonthPath(UID, MONTH));
    expect(stats?.schemaVersion).toBe(1);
    expect(stats?.activeDays).toEqual([DAY]);
    expect(stats?.days['26']).toEqual({ n: 2, ok: 2, typo: 0, wrong: 0, hint: 0, ms: 1800, skip: 0, cat: { vocab: { n: 2, ok: 2 } }, buckets });
  });

  it('progress merge onto an existing document keeps the old field', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:c01', 1));

    await port(db).write(answer(nothingKnown, 'L01:c02', 2));

    const progress = await dataAt(db, progressPath(UID, 'L01'));
    expect(progress?.schemaVersion).toBe(1);
    expect(progress?.items).toEqual({ c01: state(1), c02: state(2) });
  });

  it('skip writes only the log document', async () => {
    const db = client();
    const skip: ReviewLogRecord = { k: 'L01:c01', t: 500, g: null, o: 'skip', ms: 300, fix: null };

    await port(db).write(answerOps({ uid: UID, day: DAY, states: {}, records: { rv1: skip }, pages: {}, known: nothingKnown }));

    expect(await dataAt(db, reviewLogPath(UID, DAY))).toEqual({ schemaVersion: 1, r: { rv1: skip } });
    expect((await getDoc(doc(db, progressPath(UID, 'L01')))).exists()).toBe(false);
  });

  it('skips-only flush counts the skip and leaves the active days absent', async () => {
    const db = client();

    await port(db).write(flushOps({ uid: UID, day: DAY, counters: { ...emptyCounters(), skip: 1 }, buckets, telemetry: null, known: nothingKnown }));

    const stats = await dataAt(db, statsMonthPath(UID, MONTH));
    expect(stats?.activeDays).toBeUndefined();
    expect(stats?.days['26'].skip).toBe(1);
  });

  it('exercise and linked item land together in one update op', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:first', 1));
    const ops = answerOps({
      uid: UID,
      day: DAY,
      states: { 'L01:ex:e01': state(2), 'L01:c01': state(3) },
      records: {},
      pages: {},
      known: progressKnown,
    });

    await port(db).write(ops);

    expect(ops).toHaveLength(1);
    const progress = await dataAt(db, progressPath(UID, 'L01'));
    expect(progress?.items).toEqual({ first: state(1), c01: state(3) });
    expect(progress?.exercises).toEqual({ e01: state(2) });
  });

  it("write to another learner's progress document fails under the rules", async () => {
    const ops = answerOps({ uid: 'u2', day: DAY, states: { 'L01:c01': state(1) }, records: {}, pages: {}, known: nothingKnown });

    await assertFails(port(client()).write(ops));
  });

  it('a removal and a restore round trip through the port', async () => {
    await port(client()).write(removalOps(UID, { 'L01:L01-v1': MARKED }, nothingKnown));

    const marked = dataOf(await start(client(), memoryMarkStore(), NOVEMBER));
    expect(marked.removed.L01?.items).toEqual({ 'L01-v1': MARKED });

    await port(client()).write(removalOps(UID, { 'L01:L01-v1': null }, removedKnown));

    const restored = dataOf(await start(client(), memoryMarkStore(), NOVEMBER));
    expect(Object.keys(restored.removed)).toEqual(['L01']);
    expect(restored.removed.L01?.items).toEqual({});
  });

  it('a restore merge onto a stored document removes the mark', async () => {
    await seed(removedPath(UID, 'L01'), { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-v1': MARKED } });
    const ops = removalOps(UID, { 'L01:L01-v1': null }, nothingKnown);

    await port(client()).write(ops);

    expect(ops[0]?.mode).toBe('merge');
    const data = dataOf(await start(client(), memoryMarkStore(), NOVEMBER));
    expect(Object.keys(data.removed)).toEqual(['L01']);
    expect(data.removed.L01?.items).toEqual({});
  });

  it('a report batch raises both counters and creates the report under the rules', async () => {
    await seed(learnerPath(UID), { ...profile, openReports: 0, reportSeq: 0 });
    const db = client();
    const report: ReportFields = {
      key: 'L01:L01-v1',
      lessonId: 'L01',
      kind: 'item',
      targetId: 'L01-v1',
      reason: 'accept',
      comment: '',
      userAnswer: null,
      verdict: null,
      snapshot: null,
    };

    await port(db).write(reportOps(UID, report, { openReports: 0, reportSeq: 0 }));

    expect(await dataAt(db, learnerPath(UID))).toMatchObject({ openReports: 1, reportSeq: 1 });
    expect(await dataAt(db, reportPath(UID, 1))).toMatchObject({ ...report, status: 'open' });
  });

  it('a report batch at the cap of open reports fails under the rules', async () => {
    const report: ReportFields = {
      key: 'own:w1',
      pageId: '2026-11-2',
      kind: 'own',
      targetId: 'w1',
      reason: 'other',
      comment: 'x',
      userAnswer: null,
      verdict: null,
      snapshot: null,
    };
    await seed(learnerPath(UID), { ...profile, openReports: 29, reportSeq: 29 });
    await port(client()).write(reportOps(UID, report, { openReports: 29, reportSeq: 29 }));
    await seed(learnerPath(UID), { ...profile, openReports: 30, reportSeq: 30 });

    await assertFails(port(client()).write(reportOps(UID, report, { openReports: 30, reportSeq: 30 })));
  });

  it('pendingWrites resolves after the server acknowledges a write', async () => {
    const db = client();
    await port(db).write(answer(nothingKnown, 'L01:first', 1));

    await expect(port(db).pendingWrites()).resolves.toBeUndefined();
  });

  it('close terminates the instance', async () => {
    const learner = port((client() as unknown as { _delegate: Firestore })._delegate);

    await learner.close().catch(() => undefined);

    await expect(learner.write(answer(nothingKnown, 'L01:first', 1))).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
