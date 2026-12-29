import {
  learnerPath,
  platformConfigPath,
  platformDayPath,
  platformHealthHourPath,
  platformHealthHoursPath,
  platformHealthPath,
  platformUsagePath,
  sourcePath,
  statsMonthPath,
  usagePath,
} from '@repentitor/core/store/paths';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import { readPipelineSettings } from '@repentitor/pipeline/models';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, Query, type QuerySnapshot, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import { createDailySum, DAY_CAP, dailySum, STATS_PAGE } from './daily-sum.ts';

const DAY = 86_400_000;
const { resultRetentionMs: RETENTION_MS } = readPipelineSettings();
const NOW = Date.parse('2026-12-10T13:00:00+01:00');
const WINDOW = ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'];

let app: App;
let db: Firestore;
let auth: Auth;

const log = vi.fn();
const run = (now = NOW) => createDailySum({ db, auth, now: () => now, log })();
const dayOf = async (day: string) => (await db.doc(platformDayPath(day)).get()).data();
const reservationsOf = async () => (await db.doc(platformUsagePath()).get()).get('current.reservations');

const month = (uid: string, key: string, days: Record<string, unknown>, activeDays?: string[]) =>
  db.doc(statsMonthPath(uid, key)).set({ schemaVersion: SCHEMA_VERSION, days, ...(activeDays && { activeDays }) });

const seedActive = (count: number, day: string) =>
  Promise.all(
    Array.from({ length: count }, (_, index) => month(`L${String(index).padStart(4, '0')}`, day.slice(0, 7), { [day.slice(8)]: { n: 1 } }, [day])),
  );

const account = (uid: string, createdAt: number) =>
  auth.importUsers([{ uid, email: `${uid}@example.com`, metadata: { creationTime: new Date(createdAt).toUTCString() } }]);

const learner = (uid: string) => db.doc(learnerPath(uid)).set({ displayName: uid });

const reservations = () => ({
  stale: { maxCost: 1, at: NOW - CALL_TIMEOUT_MS, batch: false },
  batch: { maxCost: 1, at: NOW - 2 * DAY, batch: true },
  fresh: { maxCost: 1, at: NOW - CALL_TIMEOUT_MS + 1, batch: false },
});

const seedUsage = () => db.doc(platformUsagePath()).set({ current: { month: '2026-12', cost: 1.5, reservations: reservations() } });

const seedLearners = async () => {
  await month(
    'A',
    '2026-12',
    {
      '03': { n: 3, telemetry: { sessions: { quick: 1 }, answers: { gap: { correct: 2 } } } },
      '05': { n: 0, skip: 4, telemetry: { ask: 9 } },
      '09': { n: 2, telemetry: { sessions: { quick: 1 }, hints: { l1: 1 } } },
    },
    ['2026-12-03', '2026-12-09'],
  );
  await month('B', '2026-12', { '09': { n: 1, telemetry: { sessions: { review: 1 }, answers: { gap: { correct: 1 } }, hints: { l1: 2 } } } }, [
    '2026-12-09',
  ]);
};

const clear = async () => {
  const { users } = await auth.listUsers(1000);
  if (users.length > 0) await auth.deleteUsers(users.map(({ uid }) => uid));
  await Promise.all([
    db.recursiveDelete(db.collection('learners')),
    db.recursiveDelete(db.collection('usage')),
    db.recursiveDelete(db.doc(platformUsagePath())),
    db.recursiveDelete(db.doc('platform/stats')),
    db.recursiveDelete(db.doc(platformHealthPath())),
    db.recursiveDelete(db.collection(platformHealthHoursPath())),
    db.doc(platformConfigPath()).delete(),
  ]);
};

beforeAll(async () => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'daily-sum');
  db = getFirestore(app);
  auth = getAuth(app);
  await clear();
});

beforeEach(() => {
  log.mockClear();
});

afterEach(clear);

afterAll(async () => {
  await deleteApp(app);
});

describe('the daily sum', () => {
  test('the schedule runs daily at 12:00 UTC with the limits of the row and no secret', () => {
    const endpoint = dailySum.__endpoint;
    expect(endpoint.scheduleTrigger?.schedule).toBe('0 12 * * *');
    expect(endpoint.scheduleTrigger?.timeZone).toBe('UTC');
    expect(endpoint.scheduleTrigger?.retryConfig?.retryCount).toBe(0);
    expect(endpoint.timeoutSeconds).toBe(300);
    expect(endpoint.maxInstances).toBe(1);
    expect(endpoint.secretEnvironmentVariables ?? []).toEqual([]);
  });

  test('it releases the stale reservation only and writes active and weekActive of the 7 days', async () => {
    await seedUsage();
    await seedLearners();
    await run();

    const { batch, fresh } = reservations();
    expect(await reservationsOf()).toStrictEqual({ batch, fresh });
    expect((await db.doc(platformUsagePath()).get()).get('current.cost')).toBe(1.5);

    expect(await dayOf('2026-12-03')).toStrictEqual({ active: 1, telemetry: { sessions: { quick: 1 }, answers: { gap: { correct: 2 } } } });
    expect(await dayOf('2026-12-05')).toStrictEqual({ active: 0, telemetry: {} });
    expect(await dayOf('2026-12-09')).toMatchObject({ active: 2, weekActive: 2 });
    for (const day of WINDOW) expect((await db.doc(platformDayPath(day)).get()).exists).toBe(true);
    expect((await db.doc(platformDayPath('2026-12-02')).get()).exists).toBe(false);
    expect((await db.doc(platformDayPath('2026-12-10')).get()).exists).toBe(false);
  });

  test('it releases a batch reservation at the result retention plus the call timeout and keeps a younger one', async () => {
    const old = { maxCost: 1, at: NOW - RETENTION_MS - CALL_TIMEOUT_MS, batch: true };
    const young = { ...old, at: old.at + 1 };
    await db.doc(platformUsagePath()).set({ current: { month: '2026-12', cost: 1.5, reservations: { old, young } } });
    await run();
    expect(await reservationsOf()).toStrictEqual({ young });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 1, learners: 0, invalid: 0 });
  });

  test('the telemetry leaves of the learners add up on the newest day with its fields', async () => {
    await seedLearners();
    await db.doc(usagePath('A')).set({ current: { month: '2026-12', cost: 0.5 } });
    await db.doc(usagePath('B')).set({ current: { month: '2026-12', cost: 0 } });
    await db.doc(usagePath('C')).set({ current: { month: '2026-11', cost: 2 } });
    await db.doc(usagePath('D')).set({ current: { month: '2026-12', cost: 1 } });
    await run();
    expect(await dayOf('2026-12-09')).toStrictEqual({
      active: 2,
      telemetry: { sessions: { quick: 1, review: 1 }, answers: { gap: { correct: 1 } }, hints: { l1: 3 } },
      weekActive: 2,
      modelLearners: 2,
      funnel: { created: 0, onboarded: 0, answered: 0, finished: 0 },
    });
  });

  test('each learner day counts at most the cap, then the days add up', async () => {
    await month('A', '2026-12', { '09': { n: 1, telemetry: { ask: DAY_CAP + 500, hints: { l1: DAY_CAP * 2 } } } }, ['2026-12-09']);
    await month('B', '2026-12', { '09': { n: 1, telemetry: { hints: { l1: 2 } } } }, ['2026-12-09']);
    await run();
    expect(await dayOf('2026-12-09')).toMatchObject({ telemetry: { ask: DAY_CAP, hints: { l1: DAY_CAP + 2 } } });
  });

  test('an older day keeps its stored weekActive and loses a stale telemetry leaf', async () => {
    await seedLearners();
    await db.doc(platformDayPath('2026-12-03')).set({ active: 5, telemetry: { ask: 7 }, weekActive: 9 });
    await run();
    expect(await dayOf('2026-12-03')).toStrictEqual({
      active: 1,
      telemetry: { sessions: { quick: 1 }, answers: { gap: { correct: 2 } } },
      weekActive: 9,
    });
  });

  test('a learner with days in two months counts once in weekActive and each day reads its own month', async () => {
    const early = Date.parse('2026-12-03T13:00:00+01:00');
    await month('C', '2026-11', { '01': { n: 5, telemetry: { ask: 4 } }, '30': { n: 1 } }, ['2026-11-30']);
    await month('C', '2026-12', { '01': { n: 1 }, '02': { n: 1 } }, ['2026-12-01', '2026-12-02']);
    await run(early);
    expect(await dayOf('2026-11-30')).toStrictEqual({ active: 1, telemetry: {} });
    expect(await dayOf('2026-12-01')).toStrictEqual({ active: 1, telemetry: {} });
    expect(await dayOf('2026-11-26')).toStrictEqual({ active: 0, telemetry: {} });
    expect(await dayOf('2026-12-02')).toMatchObject({ active: 1, weekActive: 1 });
  });

  test('the learners of more than one page of stats months add up', async () => {
    await seedActive(STATS_PAGE + 1, '2026-12-09');
    await run();
    expect(await dayOf('2026-12-09')).toMatchObject({ active: STATS_PAGE + 1, weekActive: STATS_PAGE + 1 });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: STATS_PAGE + 1, invalid: 0 });
  });

  test('each read of stats months holds at most one page', async () => {
    await seedActive(STATS_PAGE + 1, '2026-12-09');
    const spy = vi.spyOn(Query.prototype, 'get');
    try {
      await run();
      const reads = await Promise.all(spy.mock.results.map(({ value }) => value as Promise<QuerySnapshot>));
      const sizes = reads.filter(({ docs }) => docs.some(({ ref }) => ref.parent.id === 'stats')).map(({ size }) => size);
      expect(sizes).toStrictEqual([STATS_PAGE, 1]);
    } finally {
      spy.mockRestore();
    }
  });

  test('the learners of exactly one page of stats months add up', async () => {
    await seedActive(STATS_PAGE, '2026-12-09');
    await run();
    expect(await dayOf('2026-12-09')).toMatchObject({ active: STATS_PAGE, weekActive: STATS_PAGE });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: STATS_PAGE, invalid: 0 });
  });

  test('a learner whose two months end one page and start the next counts once in weekActive and each day reads its own month', async () => {
    const early = Date.parse('2026-12-03T13:00:00+01:00');
    await seedActive(STATS_PAGE - 1, '2026-12-02');
    await month('M', '2026-11', { '01': { n: 5, telemetry: { ask: 4 } }, '30': { n: 1 } }, ['2026-11-30']);
    await month('M', '2026-12', { '01': { n: 1 } }, ['2026-12-01']);
    await run(early);
    expect(await dayOf('2026-11-30')).toStrictEqual({ active: 1, telemetry: {} });
    expect(await dayOf('2026-12-01')).toStrictEqual({ active: 1, telemetry: {} });
    expect(await dayOf('2026-12-02')).toMatchObject({ active: STATS_PAGE - 1, weekActive: STATS_PAGE });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: STATS_PAGE, invalid: 0 });
  });

  test('modelLearners counts the UTC month of the run when the newest day is in the month before', async () => {
    await db.doc(usagePath('A')).set({ current: { month: '2026-12', cost: 0.5 } });
    await db.doc(usagePath('B')).set({ current: { month: '2026-11', cost: 2 } });
    await run(Date.parse('2026-12-01T13:00:00+01:00'));
    expect(await dayOf('2026-11-30')).toMatchObject({ modelLearners: 1 });
  });

  test('the funnel counts the accounts of the last 30 days through each step', async () => {
    await account('old', NOW - 40 * DAY);
    await account('new', NOW - 3 * DAY);
    await learner('new');
    await month('new', '2026-12', { '08': { n: 2, telemetry: { sessions: { quick: 1 } } } }, ['2026-12-08']);
    await run();
    expect((await dayOf('2026-12-09'))?.funnel).toStrictEqual({ created: 1, onboarded: 1, answered: 1, finished: 1 });
  });

  test('the funnel reads the months from the creation month and counts each step on its own', async () => {
    await account('bare', NOW - 2 * DAY);
    await account('joined', NOW - 2 * DAY);
    await learner('joined');
    await account('answered', NOW - 2 * DAY);
    await learner('answered');
    await month('answered', '2026-12', { '09': { n: 1 } });
    await account('finished', NOW - 2 * DAY);
    await learner('finished');
    await month('finished', '2026-12', { '09': { n: 1, telemetry: { sessions: { quick: 1 } } } });
    await account('november', Date.parse('2026-11-20T10:00:00+01:00'));
    await learner('november');
    await month('november', '2026-11', { '25': { n: 1 } });
    await account('before', Date.parse('2026-11-20T10:00:00+01:00'));
    await learner('before');
    await month('before', '2026-10', { '25': { n: 1, telemetry: { sessions: { quick: 1 } } } });
    await run();
    expect((await dayOf('2026-12-09'))?.funnel).toStrictEqual({ created: 6, onboarded: 5, answered: 3, finished: 1 });
  });

  test('dailySumAt equals the time of the run', async () => {
    await run();
    expect((await db.doc(platformHealthPath()).get()).data()).toStrictEqual({ dailySumAt: NOW });
  });

  test('dailySumAt keeps the other fields of platform/health', async () => {
    await db.doc(platformHealthPath()).set({ budget: { ratio: 0.5 } });
    await run();
    expect((await db.doc(platformHealthPath()).get()).data()).toStrictEqual({ budget: { ratio: 0.5 }, dailySumAt: NOW });
  });

  test('hardStop leaves the stale reservation and writes no day and no health', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'hardStop' });
    await seedUsage();
    await seedLearners();
    await run();
    expect(await reservationsOf()).toStrictEqual(reservations());
    expect((await db.collection('platform/stats/days').get()).size).toBe(0);
    expect((await db.doc(platformHealthPath()).get()).exists).toBe(false);
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: 0, invalid: 0 });
  });

  test('maintenance still runs the sum', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'maintenance' });
    await run();
    expect((await db.doc(platformHealthPath()).get()).exists).toBe(true);
  });

  test('a missing platform/usage releases nothing', async () => {
    await run();
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: 0, invalid: 0 });
    expect((await db.doc(platformUsagePath()).get()).exists).toBe(false);
  });

  test('a run with no stale reservation writes nothing to platform/usage', async () => {
    const { fresh, batch } = reservations();
    await db.doc(platformUsagePath()).set({ current: { month: '2026-12', cost: 1.5, reservations: { fresh, batch } } });
    const before = (await db.doc(platformUsagePath()).get()).updateTime;
    await run();
    expect((await db.doc(platformUsagePath()).get()).updateTime).toStrictEqual(before);
  });

  test('an invalid stats month is skipped and counted in the log line', async () => {
    await seedLearners();
    await db
      .doc(statsMonthPath('D', '2026-12'))
      .set({ schemaVersion: SCHEMA_VERSION, activeDays: ['2026-12-09'], days: { '09': { n: 1, bogus: 1 } } });
    await run();
    expect(await dayOf('2026-12-09')).toMatchObject({ active: 2 });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: 2, invalid: 1 });
  });

  test('a stats doc whose id is not a month key is skipped and counted as invalid', async () => {
    await seedLearners();
    await db.doc('learners/D/stats/2026-12-').set({ schemaVersion: SCHEMA_VERSION, activeDays: ['2026-12-09'], days: { '09': { n: 1 } } });
    await run();
    expect(await dayOf('2026-12-09')).toMatchObject({ active: 2 });
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: 2, invalid: 1 });
  });

  test('a session key that is not a session mode is dropped from the sum', async () => {
    await month('C', '2026-12', { '09': { n: 1, telemetry: { sessions: { quick: 1, zzz: 5 } } } }, ['2026-12-09']);
    await run();
    expect((await dayOf('2026-12-09'))?.telemetry).toStrictEqual({ sessions: { quick: 1 } });
  });

  test('a learner day with no known session mode leaves sessions out of the sum', async () => {
    await month('C', '2026-12', { '09': { n: 1, telemetry: { sessions: { zzz: 5 }, ask: 1 } } }, ['2026-12-09']);
    await run();
    expect((await dayOf('2026-12-09'))?.telemetry).toStrictEqual({ ask: 1 });
  });

  test('the run logs the released, learners and invalid counts only', async () => {
    await seedUsage();
    await seedLearners();
    await run();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 1, learners: 2, invalid: 0 });
  });
});

describe('the health counter retention', () => {
  const HOURS = ['2026-11-09T23', '2026-11-10T11', '2026-11-10T12', '2026-12-09T10'];

  const seedHours = () => Promise.all(HOURS.map((hour) => db.doc(platformHealthHourPath(hour)).set({ fcm: { sent: 1 } })));

  const hourIds = async () => (await db.collection(platformHealthHoursPath()).get()).docs.map((doc) => doc.id).sort();

  test('an hour older than the retention is deleted and a newer one stays', async () => {
    await db.doc(platformConfigPath()).set({ limits: { healthRetentionDays: 30 } });
    await seedHours();
    await run();
    expect(await hourIds()).toStrictEqual(['2026-11-10T12', '2026-12-09T10']);
  });

  test('without the limit nothing is deleted', async () => {
    await seedHours();
    await run();
    expect(await hourIds()).toStrictEqual(HOURS);
  });

  test('hardStop deletes nothing', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'hardStop', limits: { healthRetentionDays: 30 } });
    await seedHours();
    await run();
    expect(await hourIds()).toStrictEqual(HOURS);
  });

  test('a rejected deletion still writes the day documents and the log line', async () => {
    await db.doc(platformConfigPath()).set({ limits: { healthRetentionDays: 30 } });
    await seedHours();
    const spy = vi.spyOn(db, 'bulkWriter').mockImplementation(() => {
      throw new Error('prune refused');
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    expect(await hourIds()).toStrictEqual(HOURS);
    for (const day of WINDOW) expect((await db.doc(platformDayPath(day)).get()).exists).toBe(true);
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 0, learners: 0, invalid: 0 });
  });
});

describe('the import queue recount', () => {
  const pool = { day: '2026-12-10', cost: 1, waiting: 9 };

  const seedPool = () =>
    db.doc(platformUsagePath()).set({ current: { month: '2026-12', cost: 1.5, importPool: pool, reservations: reservations() } });

  const importPoolOf = async () => (await db.doc(platformUsagePath()).get()).get('current.importPool');

  const seedSources = async () => {
    await db.doc(sourcePath('A', 'queued-1')).set({ sections: {}, sync: { deferredAt: Timestamp.fromMillis(NOW - DAY) } });
    await db.doc(sourcePath('B', 'queued-2')).set({ sections: {}, sync: { deferredAt: Timestamp.fromMillis(NOW - 2 * DAY) } });
    await db.doc(sourcePath('B', 'imported')).set({ sections: {}, sync: { failedRuns: 0 } });
  };

  test('waiting becomes the number of sources with deferredAt', async () => {
    await seedPool();
    await seedSources();
    await run();
    expect(await importPoolOf()).toStrictEqual({ ...pool, waiting: 2 });
  });

  test('a platform/usage without importPool gets no block', async () => {
    await seedUsage();
    await seedSources();
    await run();
    expect(await importPoolOf()).toBeUndefined();
  });

  test('a rejected recount still releases the stale reservation and writes the day documents', async () => {
    await seedPool();
    await seedSources();
    const original = db.collectionGroup.bind(db);
    const spy = vi.spyOn(db, 'collectionGroup').mockImplementation((id) => {
      if (id === 'sources') throw new Error('recount refused');
      return original(id);
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    const { batch, fresh } = reservations();
    expect(await reservationsOf()).toStrictEqual({ batch, fresh });
    expect(await importPoolOf()).toStrictEqual(pool);
    for (const day of WINDOW) expect((await db.doc(platformDayPath(day)).get()).exists).toBe(true);
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'dailySum', released: 1, learners: 0, invalid: 0 });
  });
});
