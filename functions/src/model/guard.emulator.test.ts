import { platformUsageMonthPath, platformUsagePath, usageMonthPath, usagePath } from '@repentitor/core/store/paths';
import type { Limits, ModelFeatures } from '@repentitor/core/store/platform-config';
import type { LearnerUsage, PlatformUsage } from '@repentitor/core/store/usage';
import type { Budget, GuardEntry, ReserveCall, Trigger } from '@repentitor/pipeline/guard';
import { readPipelineSettings } from '@repentitor/pipeline/models';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, Transaction } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { firestoreGuard } from './guard.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const { resultRetentionMs: RETENTION_MS } = readPipelineSettings();
const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const T = Date.parse('2026-11-30T10:15:20+01:00');
const HOUR = '2026-11-30T09';
const CREATED = T - DAY;
const WEEK_ONE_END = CREATED + 7 * DAY;
const UID = 'learner-1';
const ADMIN = 'admin-1';

let app: App;
let db: Firestore;
let clock: number;
let keys: number;

const guard = (creationTime: (uid: string) => Promise<number> = async () => CREATED, admin = false, limits: Limits = LIMITS) =>
  firestoreGuard({
    db,
    limits,
    now: () => clock,
    creationTime,
    admin,
    newKey: () => {
      keys += 1;
      return `k${keys}`;
    },
  });

const entry = (id: string, maxCost: number, batch = false): GuardEntry => ({ id, model: 'model-a', batch, maxCost });

const single = (id: string, maxCost: number, budget: Budget = 'interactive', learner = UID): ReserveCall => ({
  learner,
  budget,
  entries: [entry(id, maxCost)],
  counts: { daily: 1, burst: 1 },
});

const POOL_LIMITS: Limits = { ...LIMITS, importPool: 1 };
const TODAY = '2026-11-30';

const firstImport = (id: string, maxCost: number, trigger?: Trigger, learner = UID): ReserveCall => ({
  learner,
  budget: 'firstImport',
  entries: [entry(id, maxCost, true)],
  counts: { daily: 0, burst: 0 },
  ...(trigger === undefined ? {} : { trigger }),
});

const learnerDoc = (current: Partial<LearnerUsage['current']> = {}): LearnerUsage => ({
  weekOneEnd: WEEK_ONE_END,
  current: {
    day: '2026-11-30',
    requests: 0,
    month: '2026-11',
    cost: 0,
    weekOneCost: 0,
    minute: Math.floor(T / MINUTE),
    burst: 0,
    reservations: {},
    ...current,
  },
});

const platformDoc = (current: Partial<PlatformUsage['current']> = {}): PlatformUsage => ({
  current: { month: '2026-11', cost: 0, reservations: {}, ...current },
});

const read = async (path: string) => (await db.doc(path).get()).data();
const learner = async (uid = UID) => (await read(usagePath(uid))) as LearnerUsage | undefined;
const platform = async () => (await read(platformUsagePath())) as PlatformUsage | undefined;
const updateTime = async (path: string) => (await db.doc(path).get()).updateTime?.toMillis();

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' });
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  clock = T;
  keys = 0;
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.doc(platformUsagePath()));
  const { users } = await getAuth().listUsers();
  await getAuth().deleteUsers(users.map((user) => user.uid));
});

describe('firestoreGuard on the emulator', () => {
  test('the eleventh interactive call in a minute is refused with burst and a retry time', async () => {
    const costGuard = guard();
    for (let call = 1; call <= 10; call += 1) expect(await costGuard.reserve(single(`call-${call}`, 0.0625))).toEqual({ ok: true });
    const retryAt = (Math.floor(T / MINUTE) + 1) * MINUTE;
    expect(await costGuard.reserve(single('call-11', 0.0625))).toEqual({ ok: false, remaining: 0, limit: 'burst', retryAt });
    clock = retryAt;
    expect(await costGuard.reserve(single('call-11', 0.0625))).toEqual({ ok: true });
  });

  test('a stale reservation is released by the next reserve', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    clock = T + LIMITS.callTimeoutMs;
    expect(await costGuard.reserve(single('call-2', 0.25))).toEqual({ ok: true });
    expect(Object.keys((await learner())?.current.reservations ?? {})).toEqual(['call-2']);
    expect(Object.keys((await platform())?.current.reservations ?? {})).toEqual(['k2']);
    expect((await learner())?.current.cost).toBe(0);
    expect((await platform())?.current.cost).toBe(0);
  });

  test('a retry of a stale id passes and releases the stale entry', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('a', 0.25));
    clock = T + LIMITS.callTimeoutMs;
    expect(await costGuard.reserve(single('a', 0.25))).toEqual({ ok: true });
    expect((await learner())?.current.reservations).toEqual({ a: { key: 'k2', maxCost: 0.25, at: clock, budget: 'interactive', batch: false } });
    expect((await platform())?.current.reservations).toEqual({ k2: { maxCost: 0.25, at: clock, batch: false } });
  });

  test('keeps a batch reservation open past the timeout', async () => {
    const costGuard = guard();
    await costGuard.reserve({ learner: UID, budget: 'sync', entries: [entry('batch-1', 0.25, true)], counts: { daily: 1, burst: 0 } });
    clock = T + 10 * LIMITS.callTimeoutMs;
    expect(await costGuard.reserve(single('call-1', 0.25))).toEqual({ ok: true });
    expect((await learner())?.current.reservations['batch-1']).toEqual({ key: 'k1', maxCost: 0.25, at: T, budget: 'sync', batch: true });
    expect((await platform())?.current.reservations.k1).toEqual({ maxCost: 0.25, at: T, batch: true });
  });

  test.each([
    ['is released at', 0, ['call-1'], ['k2']],
    ['stays 1 ms before', 1, ['batch-1', 'call-1'], ['k1', 'k2']],
  ])('a batch reservation %s the result retention plus the timeout', async (_name, early, ids, platformKeys) => {
    const costGuard = guard();
    await costGuard.reserve({ learner: UID, budget: 'sync', entries: [entry('batch-1', 0.25, true)], counts: { daily: 1, burst: 0 } });
    clock = T + RETENTION_MS + LIMITS.callTimeoutMs - early;
    expect(await costGuard.reserve(single('call-1', 0.25))).toEqual({ ok: true });
    expect(Object.keys((await learner())?.current.reservations ?? {}).sort()).toEqual(ids);
    expect(Object.keys((await platform())?.current.reservations ?? {}).sort()).toEqual(platformKeys);
    expect((await learner())?.current.cost).toBe(0);
    expect((await platform())?.current.cost).toBe(0);
  });

  test('settle replaces the reservation with the actual cost', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect((await learner())?.current).toMatchObject({ cost: 0.125, weekOneCost: 0.125, reservations: {} });
    expect((await platform())?.current).toMatchObject({ cost: 0.125, reservations: {} });
  });

  test('settle of a released id changes nothing', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    clock = T + LIMITS.callTimeoutMs;
    await costGuard.reserve(single('call-2', 0.25));
    const before = [await learner(), await platform(), await updateTime(usagePath(UID)), await updateTime(platformUsagePath())];
    const set = vi.spyOn(Transaction.prototype, 'set');
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect(set).not.toHaveBeenCalled();
    expect([await learner(), await platform(), await updateTime(usagePath(UID)), await updateTime(platformUsagePath())]).toEqual(before);
  });

  test('a reserve of an open id throws and writes nothing', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    const before = [await learner(), await platform(), await updateTime(usagePath(UID)), await updateTime(platformUsagePath())];
    await expect(costGuard.reserve(single('call-1', 0.25))).rejects.toThrow('reservation call-1 is already open');
    expect([await learner(), await platform(), await updateTime(usagePath(UID)), await updateTime(platformUsagePath())]).toEqual(before);
  });

  test('a settle after a month end rolls both documents', async () => {
    const costGuard = guard();
    clock = Date.parse('2026-12-01T00:58:00+01:00');
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.reserve(single('call-2', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    clock = Date.parse('2026-12-01T01:01:00+01:00');
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-2', actual: 0.25 }] });
    expect(await read(usageMonthPath(UID, '2026-11'))).toEqual({ cost: 0.125 });
    expect(await read(platformUsageMonthPath('2026-11'))).toEqual({
      cost: 0.125,
      hours: { '2026-11-30T23': { cost: 0.125, adminCost: 0, requests: 0, failed: {} } },
    });
    expect((await learner())?.current).toMatchObject({ month: '2026-12', cost: 0.25, weekOneCost: 0.375, reservations: {} });
    expect((await platform())?.current).toMatchObject({ month: '2026-12', cost: 0.25, reservations: {} });
  });

  test('the 201st request of a UTC day is refused with day', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
    const costGuard = guard();
    expect(await costGuard.reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'day' });
    clock = Date.parse('2026-12-01T00:30:00+01:00');
    expect(await costGuard.reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'day' });
    clock = Date.parse('2026-12-01T01:00:00+01:00');
    expect(await costGuard.reserve(single('call-1', 0.125))).toEqual({ ok: true });
    expect((await learner())?.current).toMatchObject({ day: '2026-12-01', requests: 1 });
  });

  test('a call that would pass the month cost is refused with month', async () => {
    const open = { key: 'k0', maxCost: 0.25, at: T, budget: 'interactive' as const, batch: false };
    await db.doc(usagePath(UID)).set(learnerDoc({ cost: 3.5, reservations: { 'call-0': open } }));
    const costGuard = guard();
    expect(await costGuard.reserve(single('call-1', 0.375))).toEqual({ ok: false, remaining: 0.25, limit: 'month' });
    expect(await costGuard.reserve(single('call-1', 0.25))).toEqual({ ok: true });
  });

  test('week one caps interactive cost and not sync cost', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ weekOneCost: 0.75 }));
    const costGuard = guard();
    expect(await costGuard.reserve(single('call-1', 0.375))).toEqual({ ok: false, remaining: 0.25, limit: 'weekOne' });
    expect(await costGuard.reserve(single('sync-1', 0.375, 'sync'))).toEqual({ ok: true });
    clock = WEEK_ONE_END;
    expect(await costGuard.reserve(single('call-1', 0.375))).toEqual({ ok: true });
  });

  test('the learner share on platform/usage refuses with learnerShare', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc());
    await db.doc(platformUsagePath()).set(platformDoc({ cost: 39.75, reservations: { other: { maxCost: 0.125, at: T, batch: false } } }));
    const costGuard = guard();
    expect(await costGuard.reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0.125, limit: 'learnerShare' });
    expect(await costGuard.reserve(single('call-1', 0.125))).toEqual({ ok: true });
  });

  describe('a limit override', () => {
    const overridden = (override: NonNullable<LearnerUsage['override']>, current: Partial<LearnerUsage['current']> = {}): LearnerUsage => ({
      ...learnerDoc(current),
      override,
    });

    test('lets a call pass the day limit that refuses it without the override', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
      expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'day' });
      await db.doc(usagePath(UID)).set(overridden({ dailyRequests: 300 }, { requests: 200 }));
      expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: true });
    });

    test('lets a call pass the month cost that refuses it without the override', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc({ cost: 3.5 }));
      expect(await guard().reserve(single('call-1', 0.75))).toEqual({ ok: false, remaining: 0.5, limit: 'month' });
      await db.doc(usagePath(UID)).set(overridden({ monthCost: 5 }, { cost: 3.5 }));
      expect(await guard().reserve(single('call-1', 0.75))).toEqual({ ok: true });
    });

    test('lets an interactive call pass the week one cost that refuses it without the override', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc({ weekOneCost: 0.75 }));
      expect(await guard().reserve(single('call-1', 0.375))).toEqual({ ok: false, remaining: 0.25, limit: 'weekOne' });
      await db.doc(usagePath(UID)).set(overridden({ weekOneCost: 2 }, { weekOneCost: 0.75 }));
      expect(await guard().reserve(single('call-1', 0.375))).toEqual({ ok: true });
    });

    test('refuses a call that the global limit passes and takes the remaining cost from the override', async () => {
      await db.doc(usagePath(UID)).set(overridden({ monthCost: 2 }, { cost: 1.75 }));
      expect(await guard().reserve(single('call-1', 0.5))).toEqual({ ok: false, remaining: 0.25, limit: 'month' });
      await db.doc(usagePath(UID)).set(overridden({ dailyRequests: 5 }, { requests: 5 }));
      expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'day' });
      await db.doc(usagePath(UID)).set(overridden({ weekOneCost: 0.5 }, { weekOneCost: 0.375 }));
      expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0.125, limit: 'weekOne' });
    });

    test('leaves the burst limit and the learner share without an override', async () => {
      const all = { dailyRequests: 1000, monthCost: 100, weekOneCost: 100 };
      await db.doc(usagePath(UID)).set(overridden(all));
      const costGuard = guard();
      for (let call = 1; call <= 10; call += 1) expect(await costGuard.reserve(single(`call-${call}`, 0.0625))).toEqual({ ok: true });
      expect(await costGuard.reserve(single('call-11', 0.0625))).toMatchObject({ ok: false, limit: 'burst' });
      await db.doc(usagePath('learner-2')).set(overridden(all));
      await db.doc(platformUsagePath()).set(platformDoc({ cost: 39.75 }));
      expect(await guard().reserve(single('call-1', 0.5, 'interactive', 'learner-2'))).toEqual({ ok: false, remaining: 0.25, limit: 'learnerShare' });
    });

    test('stays in usage after a passing reserve', async () => {
      await db.doc(usagePath(UID)).set(overridden({ dailyRequests: 300, monthCost: 5 }));
      expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: true });
      expect((await learner())?.override).toEqual({ dailyRequests: 300, monthCost: 5 });
    });
  });

  test('rolls the month and writes the closed month', async () => {
    const batch = { key: 'k0', maxCost: 0.25, at: T - 20 * DAY, budget: 'sync' as const, batch: true };
    await db.doc(usagePath(UID)).set({
      ...learnerDoc({
        day: '2026-10-31',
        requests: 50,
        month: '2026-10',
        cost: 2.5,
        weekOneCost: 0.75,
        minute: 0,
        reservations: { 'batch-0': batch },
      }),
      note: 'kept',
    });
    await db
      .doc(platformUsagePath())
      .set(platformDoc({ month: '2026-10', cost: 30, reservations: { k0: { maxCost: 0.25, at: batch.at, batch: true } } }));
    expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: true });
    expect(await read(usageMonthPath(UID, '2026-10'))).toEqual({ cost: 2.5 });
    expect(await read(platformUsageMonthPath('2026-10'))).toEqual({ cost: 30 });
    expect(await learner()).toMatchObject({
      note: 'kept',
      current: { day: '2026-11-30', requests: 1, month: '2026-11', cost: 0, weekOneCost: 0.75, burst: 1 },
    });
    expect(Object.keys((await learner())?.current.reservations ?? {}).sort()).toEqual(['batch-0', 'call-1']);
    expect((await platform())?.current).toMatchObject({ month: '2026-11', cost: 0 });
    expect(Object.keys((await platform())?.current.reservations ?? {}).sort()).toEqual(['k0', 'k1']);
  });

  test('a late clock never rolls the month backwards', async () => {
    const december = Date.parse('2026-12-01T01:00:30+01:00');
    await db.doc(usagePath(UID)).set(learnerDoc({ day: '2026-12-01', month: '2026-12', minute: Math.floor(december / MINUTE), cost: 0.5 }));
    await db.doc(platformUsagePath()).set(platformDoc({ month: '2026-12', cost: 2.5 }));
    const costGuard = guard();
    clock = Date.parse('2026-12-01T00:59:59.999+01:00');
    expect(await costGuard.reserve(single('call-1', 0.25))).toEqual({ ok: true });
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect((await learner())?.current).toMatchObject({ month: '2026-12', cost: 0.625 });
    expect((await platform())?.current).toMatchObject({ month: '2026-12', cost: 2.625 });
    expect((await platform())?.current.hours).toEqual({ '2026-12-01T00': { cost: 0.125, adminCost: 0, requests: 0, failed: {} } });
    for (const month of ['2026-11', '2026-12']) {
      expect((await db.doc(usageMonthPath(UID, month)).get()).exists).toBe(false);
      expect((await db.doc(platformUsageMonthPath(month)).get()).exists).toBe(false);
    }
  });

  test('a late clock gives a burst retry time after the stored minute', async () => {
    const minute = Math.floor(T / MINUTE);
    await db.doc(usagePath(UID)).set(learnerDoc({ minute: minute + 1, burst: 10 }));
    expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'burst', retryAt: (minute + 2) * MINUTE });
  });

  test('a late clock never resets the day or minute counts', async () => {
    const minute = Math.floor(T / MINUTE);
    await db.doc(usagePath(UID)).set(learnerDoc({ day: '2026-12-01', requests: 5, minute: minute + 1, burst: 3 }));
    expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: true });
    expect((await learner())?.current).toMatchObject({ day: '2026-12-01', requests: 6, minute: minute + 1, burst: 4 });
  });

  test('a refused first reserve creates usage with the end of week one', async () => {
    await db.doc(platformUsagePath()).set(platformDoc({ cost: 40 }));
    expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'learnerShare' });
    expect(await learner()).toEqual(learnerDoc());
  });

  test('a refused call with no roll and no release writes nothing', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ burst: 10 }));
    await db.doc(platformUsagePath()).set(platformDoc());
    const before = [await updateTime(usagePath(UID)), await updateTime(platformUsagePath())];
    const set = vi.spyOn(Transaction.prototype, 'set');
    expect(await guard().reserve(single('call-1', 0.125))).toMatchObject({ ok: false, limit: 'burst' });
    expect(set).not.toHaveBeenCalled();
    expect([await updateTime(usagePath(UID)), await updateTime(platformUsagePath())]).toEqual(before);
  });

  test('a reserve reads both usage documents in one getAll', async () => {
    const get = vi.spyOn(Transaction.prototype, 'get');
    const getAll = vi.spyOn(Transaction.prototype, 'getAll');
    expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: true });
    expect(get).not.toHaveBeenCalled();
    expect(getAll).toHaveBeenCalledTimes(1);
  });

  test('two concurrent reserves both count', { timeout: 30_000 }, async () => {
    const costGuard = guard();
    expect(await Promise.all([costGuard.reserve(single('call-1', 0.125)), costGuard.reserve(single('call-2', 0.125))])).toEqual([
      { ok: true },
      { ok: true },
    ]);
    expect((await learner())?.current).toMatchObject({ requests: 2, burst: 2 });
    expect(Object.keys((await learner())?.current.reservations ?? {}).sort()).toEqual(['call-1', 'call-2']);
    expect(Object.keys((await platform())?.current.reservations ?? {})).toHaveLength(2);
  });

  test('two concurrent reserves of one learner with a burst limit of one pass exactly one', { timeout: 30_000 }, async () => {
    const costGuard = guard(undefined, false, { ...LIMITS, burstPerMinute: 1 });
    const results = await Promise.all([costGuard.reserve(single('call-1', 0.125)), costGuard.reserve(single('call-2', 0.125))]);
    const retryAt = (Math.floor(T / MINUTE) + 1) * MINUTE;
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, remaining: 0, limit: 'burst', retryAt }]);
    expect((await learner())?.current).toMatchObject({ requests: 1, burst: 1 });
    expect(Object.keys((await learner())?.current.reservations ?? {})).toHaveLength(1);
    expect(Object.keys((await platform())?.current.reservations ?? {})).toHaveLength(1);
  });

  test('4 concurrent reserves of 2 learners with room in the learner share for 3 pass exactly 3', { timeout: 30_000 }, async () => {
    const costGuard = guard(undefined, false, { ...LIMITS, learnerShare: 0.75 });
    const calls = ['a', 'b'].flatMap((uid) => [1, 2].map((call) => single(`sync-${uid}-${call}`, 0.25, 'sync', uid)));
    const results = await Promise.all(calls.map((call) => costGuard.reserve(call)));
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, remaining: 0, limit: 'learnerShare' }]);
    expect(Object.keys((await platform())?.current.reservations ?? {})).toHaveLength(3);
  });

  test('the first reserve reads the creation time once and stores the end of week one', async () => {
    let calls = 0;
    const costGuard = guard(async () => {
      calls += 1;
      return CREATED;
    });
    await costGuard.reserve(single('call-1', 0.125));
    await costGuard.reserve(single('call-2', 0.125));
    expect(calls).toBe(1);
    expect((await learner())?.weekOneEnd).toBe(WEEK_ONE_END);
  });

  test('the default creation time comes from Firebase Auth', async () => {
    const user = await getAuth().createUser({});
    const costGuard = firestoreGuard({ db, limits: LIMITS, now: () => clock });
    expect(await costGuard.reserve(single('call-1', 0.125, 'interactive', user.uid))).toEqual({ ok: true });
    expect((await learner(user.uid))?.weekOneEnd).toBe(Date.parse(user.metadata.creationTime) + 7 * DAY);
  });

  test('an admin call passes a learner limit that refuses a learner call', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
    await db.doc(usagePath(ADMIN)).set(learnerDoc({ requests: 200 }));
    expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: false, remaining: 0, limit: 'day' });
    expect(await guard(undefined, true).reserve(single('call-1', 0.125, 'interactive', ADMIN))).toEqual({ ok: true });
  });

  test('an admin call passes every per-learner limit and the learner share', async () => {
    await db.doc(usagePath(ADMIN)).set(learnerDoc({ requests: 200, cost: 4, weekOneCost: 1, burst: 10 }));
    await db.doc(platformUsagePath()).set(platformDoc({ cost: 40 }));
    expect(await guard(undefined, true).reserve(single('call-1', 0.125, 'interactive', ADMIN))).toEqual({ ok: true });
  });

  test('an admin call records its cost in usage and in the admin cost of platform/usage', async () => {
    const costGuard = guard(undefined, true);
    await costGuard.reserve(single('call-1', 0.25, 'interactive', ADMIN));
    await costGuard.settle({ learner: ADMIN, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect((await learner(ADMIN))?.current).toMatchObject({ cost: 0.125, reservations: {} });
    expect((await platform())?.current).toEqual({
      month: '2026-11',
      cost: 0,
      adminCost: 0.125,
      hours: { [HOUR]: { cost: 0, adminCost: 0.125, requests: 0, failed: {} } },
      reservations: {},
    });
  });

  test('a month roll closes the admin cost next to the learner cost', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc());
    await db.doc(platformUsagePath()).set(platformDoc({ month: '2026-10', cost: 30, adminCost: 2 }));
    expect(await guard().reserve(single('call-1', 0.125))).toEqual({ ok: true });
    expect(await read(platformUsageMonthPath('2026-10'))).toEqual({ cost: 30, adminCost: 2 });
    expect((await platform())?.current).toMatchObject({ month: '2026-11', cost: 0 });
    expect((await platform())?.current).not.toHaveProperty('adminCost');
  });

  test('an admin reservation leaves the learner share free', async () => {
    expect(await guard(undefined, true).reserve(single('call-1', 0.25, 'interactive', ADMIN))).toEqual({ ok: true });
    expect((await platform())?.current.reservations).toEqual({});
    await db.doc(usagePath(UID)).set(learnerDoc());
    await db.doc(platformUsagePath()).update({ 'current.cost': 39.75 });
    expect(await guard().reserve(single('call-2', 0.25))).toEqual({ ok: true });
  });

  test('a settle writes the hour bucket of the settle', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    expect((await platform())?.current.hours).toEqual({ [HOUR]: { cost: 0.125, adminCost: 0, requests: 1, failed: {} } });
  });

  test('a second settle in the same hour adds to the same bucket', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.reserve(single('call-2', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    clock = T + 10 * MINUTE;
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-2', actual: 0.0625, result: 'ok' }] });
    expect((await platform())?.current.hours).toEqual({ [HOUR]: { cost: 0.1875, adminCost: 0, requests: 2, failed: {} } });
  });

  test('a settle in the next hour opens a new bucket', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.reserve(single('call-2', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    clock = T + 60 * MINUTE;
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-2', actual: 0.0625, result: 'ok' }] });
    expect(Object.keys((await platform())?.current.hours ?? {})).toEqual([HOUR, '2026-11-30T10']);
  });

  test('a failed settle adds one to its failure class', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.reserve(single('call-2', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'schema' }] });
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-2', actual: 0, result: 'schema' }] });
    expect((await platform())?.current.hours).toEqual({ [HOUR]: { cost: 0.125, adminCost: 0, requests: 2, failed: { schema: 2 } } });
  });

  test('an admin settle adds to the admin cost of the hour', async () => {
    const costGuard = guard(undefined, true);
    await costGuard.reserve(single('call-1', 0.25, 'interactive', ADMIN));
    await costGuard.settle({ learner: ADMIN, costs: [{ id: 'call-1', actual: 0.125, result: 'truncated' }] });
    expect((await platform())?.current.hours).toEqual({ [HOUR]: { cost: 0, adminCost: 0.125, requests: 1, failed: { truncated: 1 } } });
  });

  test('a release without a result and with no cost writes no bucket', async () => {
    const costGuard = guard();
    await costGuard.reserve({ learner: UID, budget: 'sync', entries: [entry('batch-1', 0.25, true)], counts: { daily: 1, burst: 0 } });
    await costGuard.settle({ learner: UID, costs: [{ id: 'batch-1', actual: 0 }] });
    expect((await learner())?.current.reservations).toEqual({});
    expect((await platform())?.current.hours).toBeUndefined();
  });

  test('a collected batch entry without a result books its cost and no request', async () => {
    const costGuard = guard();
    await costGuard.reserve({ learner: UID, budget: 'sync', entries: [entry('batch-1', 0.25, true)], counts: { daily: 1, burst: 0 } });
    await costGuard.settle({ learner: UID, costs: [{ id: 'batch-1', actual: 0.125 }] });
    expect((await platform())?.current.hours).toEqual({ [HOUR]: { cost: 0.125, adminCost: 0, requests: 0, failed: {} } });
  });

  test('a settle of an already settled id leaves the hours unchanged', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    const before = [await platform(), await updateTime(platformUsagePath())];
    clock = T + 60 * MINUTE;
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'api' }] });
    expect([await platform(), await updateTime(platformUsagePath())]).toEqual(before);
  });

  test('a settle after the month end moves the hours into the month document', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.reserve(single('call-2', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'schema' }] });
    clock = Date.parse('2026-12-01T01:30:00+01:00');
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-2', actual: 0.0625, result: 'ok' }] });
    expect(await read(platformUsageMonthPath('2026-11'))).toEqual({
      cost: 0.125,
      hours: { [HOUR]: { cost: 0.125, adminCost: 0, requests: 1, failed: { schema: 1 } } },
    });
    expect((await platform())?.current.hours).toEqual({ '2026-12-01T00': { cost: 0.0625, adminCost: 0, requests: 1, failed: {} } });
    expect((await platform())?.current).toMatchObject({ month: '2026-12', cost: 0.0625 });
  });

  test('a reserve after the month end moves the hours too', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    clock = Date.parse('2026-12-01T10:00:00+01:00');
    expect(await costGuard.reserve(single('call-2', 0.25))).toEqual({ ok: true });
    expect(await read(platformUsageMonthPath('2026-11'))).toEqual({
      cost: 0.125,
      hours: { [HOUR]: { cost: 0.125, adminCost: 0, requests: 1, failed: {} } },
    });
    expect((await platform())?.current.hours).toBeUndefined();
  });

  test('a month roll keeps a field that already exists in the month document', async () => {
    await db.doc(platformUsageMonthPath('2026-11')).set({ signUps: 7 });
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'ok' }] });
    clock = Date.parse('2026-12-01T10:00:00+01:00');
    await costGuard.reserve(single('call-2', 0.25));
    expect(await read(platformUsageMonthPath('2026-11'))).toEqual({
      signUps: 7,
      cost: 0.125,
      hours: { [HOUR]: { cost: 0.125, adminCost: 0, requests: 1, failed: {} } },
    });
  });

  describe('the month roll of the sign-up counts', () => {
    const DECEMBER = Date.parse('2026-12-01T10:00:00+01:00');

    test('a reserve moves the day keys of the closed month and keeps the keys of the new month', async () => {
      await db.doc(platformUsagePath()).set(platformDoc({ signUps: { '2026-10-31': 2, '2026-11-30': 3, '2026-12-01': 1 } }));
      clock = DECEMBER;
      expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: true });
      expect(await read(platformUsageMonthPath('2026-11'))).toEqual({ cost: 0, signUps: { '2026-11-30': 3 } });
      expect(await read(platformUsageMonthPath('2026-10'))).toEqual({ signUps: { '2026-10-31': 2 } });
      expect((await platform())?.current).toMatchObject({ month: '2026-12', signUps: { '2026-12-01': 1 } });
    });

    test('a roll over a skipped month writes a valid document for it', async () => {
      await db.doc(platformUsagePath()).set(platformDoc({ month: '2026-10', signUps: { '2026-11-30': 3 } }));
      clock = DECEMBER;
      await guard().reserve(single('call-1', 0.25));
      expect(await read(platformUsageMonthPath('2026-11'))).toEqual({ cost: 0, signUps: { '2026-11-30': 3 } });
    });

    test('a settle after the month end does the same', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc());
      await db.doc(platformUsagePath()).set(platformDoc({ cost: 1, signUps: { '2026-11-30': 3, '2026-12-01': 1 } }));
      clock = DECEMBER;
      await guard().settle({ learner: UID, costs: [] });
      expect(await read(platformUsageMonthPath('2026-11'))).toEqual({ cost: 1, signUps: { '2026-11-30': 3 } });
      expect((await platform())?.current.signUps).toEqual({ '2026-12-01': 1 });
    });

    test('a roll that leaves no key removes signUps from current', async () => {
      await db.doc(platformUsagePath()).set(platformDoc({ signUps: { '2026-11-30': 3 } }));
      clock = DECEMBER;
      await guard().reserve(single('call-1', 0.25));
      expect((await platform())?.current).not.toHaveProperty('signUps');
    });

    test('a roll adds the closed days to the sign-ups that the month document holds', async () => {
      await db.doc(platformUsagePath()).set(platformDoc({ signUps: { '2026-11-30': 3 } }));
      await db.doc(platformUsageMonthPath('2026-11')).set({ signUps: { '2026-11-29': 2 } });
      clock = DECEMBER;
      await guard().reserve(single('call-1', 0.25));
      expect(await read(platformUsageMonthPath('2026-11'))).toEqual({ cost: 0, signUps: { '2026-11-29': 2, '2026-11-30': 3 } });
    });

    test('a late clock moves no key', async () => {
      await db.doc(platformUsagePath()).set(platformDoc({ month: '2026-12', signUps: { '2026-11-30': 3, '2026-12-01': 1 } }));
      expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: true });
      expect((await platform())?.current.signUps).toEqual({ '2026-11-30': 3, '2026-12-01': 1 });
      expect((await db.doc(platformUsageMonthPath('2026-11')).get()).exists).toBe(false);
      expect((await db.doc(platformUsageMonthPath('2026-12')).get()).exists).toBe(false);
    });
  });

  describe('settleReserved', () => {
    const batch = (id: string): ReserveCall => ({ learner: UID, budget: 'sync', entries: [entry(id, 0.25, true)], counts: { daily: 1, burst: 0 } });
    const stored = async () => [await learner(), await platform(), await updateTime(usagePath(UID)), await updateTime(platformUsagePath())];

    test('books the reserved maximum of a sync batch reservation', async () => {
      const costGuard = guard();
      await costGuard.reserve(batch('batch-1'));
      await costGuard.settleReserved({ learner: UID, ids: ['batch-1'] });
      expect((await learner())?.current).toMatchObject({ cost: 0.25, reservations: {} });
      expect((await platform())?.current).toEqual({
        month: '2026-11',
        cost: 0.25,
        hours: { [HOUR]: { cost: 0.25, adminCost: 0, requests: 0, failed: {} } },
        reservations: {},
      });
    });

    test('adds the reserved maximum of a pool reservation to the pool cost', async () => {
      const costGuard = guard(undefined, false, POOL_LIMITS);
      await costGuard.reserve(firstImport('import-1', 0.5, 'link'));
      await costGuard.settleReserved({ learner: UID, ids: ['import-1'] });
      expect((await platform())?.current).toMatchObject({ cost: 0.5, importPool: { day: TODAY, cost: 0.5, waiting: 0 }, reservations: {} });
      expect(await costGuard.reserve(firstImport('import-2', 0.75, 'link', 'learner-2'))).toEqual({
        ok: false,
        remaining: 0.5,
        limit: 'importPool',
      });
    });

    test('of an unknown id and of an already settled id changes neither document', async () => {
      const costGuard = guard();
      await costGuard.reserve(batch('batch-1'));
      await costGuard.reserve(batch('batch-2'));
      await costGuard.settleReserved({ learner: UID, ids: ['batch-1'] });
      const before = await stored();
      const set = vi.spyOn(Transaction.prototype, 'set');
      await costGuard.settleReserved({ learner: UID, ids: ['batch-1', 'batch-9'] });
      expect(set).not.toHaveBeenCalled();
      expect(await stored()).toEqual(before);
      expect(Object.keys((await learner())?.current.reservations ?? {})).toEqual(['batch-2']);
    });

    test('without usage of the learner writes nothing', async () => {
      await db.doc(platformUsagePath()).set(platformDoc());
      const before = await stored();
      const set = vi.spyOn(Transaction.prototype, 'set');
      await guard().settleReserved({ learner: UID, ids: ['batch-1'] });
      expect(set).not.toHaveBeenCalled();
      expect(await stored()).toEqual(before);
      expect(await learner()).toBeUndefined();
    });

    test.each([
      ['made by an admin guard', () => guard(undefined, true).reserve(batch('batch-1'))],
      [
        'whose entry in platform/usage was removed',
        async () => {
          await guard().reserve(batch('batch-1'));
          await db.doc(platformUsagePath()).update({ 'current.reservations': {} });
        },
      ],
    ])('removes a reservation %s and books nothing', async (_name, reserve) => {
      await reserve();
      await guard().settleReserved({ learner: UID, ids: ['batch-1'] });
      expect((await learner())?.current).toMatchObject({ cost: 0, reservations: {} });
      expect((await platform())?.current).toEqual({ month: '2026-11', cost: 0, reservations: {} });
    });
  });

  test('platform/usage holds no uid', async () => {
    const costGuard = guard();
    await costGuard.reserve(single('call-1', 0.25));
    await costGuard.settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125, result: 'api' }] });
    const json = JSON.stringify(await platform());
    expect(json).toContain(HOUR);
    expect(json).not.toContain(UID);
    expect(json).not.toContain('call-1');
  });
});

describe('firestoreGuard of a blocked learner on the emulator', () => {
  test('a reserve is refused with blocked and adds no reservation', async () => {
    await db.doc(usagePath(UID)).set({ ...learnerDoc(), blocked: true });
    await db.doc(platformUsagePath()).set(platformDoc());
    expect(await guard().reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'blocked' });
    expect(await learner()).toEqual({ ...learnerDoc(), blocked: true });
    expect(await platform()).toEqual(platformDoc());
  });

  test('a deferred first import over a drained pool is refused with blocked and not importPool', async () => {
    await db.doc(usagePath(UID)).set({ ...learnerDoc(), blocked: true });
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: { day: TODAY, cost: 0.875, waiting: 1 } }));
    expect(await guard(undefined, false, POOL_LIMITS).reserve(firstImport('import-1', 0.25, 'deferred'))).toEqual({
      ok: false,
      remaining: 0,
      limit: 'blocked',
    });
  });

  test('a settle keeps blocked', async () => {
    const reservation = { key: 'k1', maxCost: 0.25, at: T, budget: 'interactive' as const, batch: false };
    await db.doc(usagePath(UID)).set({ ...learnerDoc({ reservations: { 'call-1': reservation } }), blocked: true });
    await db.doc(platformUsagePath()).set(platformDoc({ reservations: { k1: { maxCost: 0.25, at: T, batch: false } } }));
    await guard().settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect(await learner()).toMatchObject({ blocked: true, current: { cost: 0.125, reservations: {} } });
  });
});

describe('firestoreGuard with the model features switch on the emulator', () => {
  const switched = (modelFeatures?: ModelFeatures, admin = false) =>
    firestoreGuard({
      db,
      limits: LIMITS,
      now: () => clock,
      creationTime: async () => CREATED,
      admin,
      newKey: () => 'k1',
      ...(modelFeatures === undefined ? {} : { modelFeatures }),
    });

  test('off refuses a learner reserve with modelFeatures and adds no reservation', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc());
    await db.doc(platformUsagePath()).set(platformDoc());
    expect(await switched('off').reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'modelFeatures' });
    expect(await learner()).toEqual(learnerDoc());
    expect(await platform()).toEqual(platformDoc());
  });

  test('off refuses a learner with no usage document and writes no reservation', async () => {
    expect(await switched('off').reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'modelFeatures' });
    expect((await learner())?.current.reservations).toEqual({});
  });

  test('off passes an admin reserve', async () => {
    await db.doc(usagePath(ADMIN)).set(learnerDoc());
    expect(await switched('off', true).reserve(single('call-1', 0.25, 'interactive', ADMIN))).toEqual({ ok: true });
    expect(((await read(usagePath(ADMIN))) as LearnerUsage).current.reservations).toHaveProperty('call-1');
  });

  test('off refuses a first import reserve of a learner', async () => {
    expect(await switched('off').reserve(firstImport('import-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'modelFeatures' });
  });

  test('blocked is reported before modelFeatures', async () => {
    await db.doc(usagePath(UID)).set({ ...learnerDoc(), blocked: true });
    expect(await switched('off').reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'blocked' });
  });

  test('modelFeatures is reported before a spent limit', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ requests: LIMITS.dailyRequests }));
    expect(await switched('off').reserve(single('call-1', 0.25))).toEqual({ ok: false, remaining: 0, limit: 'modelFeatures' });
  });

  test.each([['on' as const], [undefined]])('%s passes a learner reserve', async (modelFeatures) => {
    await db.doc(usagePath(UID)).set(learnerDoc());
    expect(await switched(modelFeatures).reserve(single('call-1', 0.25))).toEqual({ ok: true });
  });

  test('a settle still works while the switch is off', async () => {
    const reservation = { key: 'k1', maxCost: 0.25, at: T, budget: 'interactive' as const, batch: false };
    await db.doc(usagePath(UID)).set(learnerDoc({ reservations: { 'call-1': reservation } }));
    await db.doc(platformUsagePath()).set(platformDoc({ reservations: { k1: { maxCost: 0.25, at: T, batch: false } } }));
    await switched('off').settle({ learner: UID, costs: [{ id: 'call-1', actual: 0.125 }] });
    expect(await learner()).toMatchObject({ current: { cost: 0.125, reservations: {} } });
  });
});

describe('firestoreGuard import pool on the emulator', () => {
  test('3 parallel first imports with room for 1 pass exactly 1', { timeout: 30_000 }, async () => {
    const costGuard = guard(undefined, false, POOL_LIMITS);
    const results = await Promise.all(['a', 'b', 'c'].map((uid) => costGuard.reserve(firstImport(`import-${uid}`, 0.75, 'link', uid))));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, remaining: 0.25, limit: 'importPool' },
      { ok: false, remaining: 0.25, limit: 'importPool' },
    ]);
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0, waiting: 0 });
    expect(Object.values((await platform())?.current.reservations ?? {})).toEqual([{ maxCost: 0.75, at: T, batch: true, pool: true }]);
  });

  test('4 parallel single-section reserves of 4 learners with room in the learner share for 2 pass exactly 2', { timeout: 30_000 }, async () => {
    const costGuard = guard(undefined, false, { ...LIMITS, learnerShare: 0.5 });
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((uid) => costGuard.reserve(single(`sync-${uid}`, 0.25, 'sync', uid))));
    expect(results.filter((result) => result.ok)).toHaveLength(2);
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, remaining: 0, limit: 'learnerShare' },
      { ok: false, remaining: 0, limit: 'learnerShare' },
    ]);
    expect(Object.keys((await platform())?.current.reservations ?? {})).toHaveLength(2);
  });

  test('a waiting import refuses a link first import and passes a deferred one with room', async () => {
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: { day: TODAY, cost: 0, waiting: 1 } }));
    const costGuard = guard(undefined, false, POOL_LIMITS);
    expect(await costGuard.reserve(firstImport('import-1', 0.25, 'link'))).toEqual({ ok: false, remaining: 0, limit: 'importPool' });
    expect(await costGuard.reserve(firstImport('import-1', 0.25))).toEqual({
      ok: false,
      remaining: 0,
      limit: 'importPool',
    });
    expect(await costGuard.reserve(firstImport('import-1', 0.25, 'deferred'))).toEqual({ ok: true });
  });

  test('a deferred first import over the drained pool is refused with the room left', async () => {
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: { day: TODAY, cost: 0.875, waiting: 1 } }));
    expect(await guard(undefined, false, POOL_LIMITS).reserve(firstImport('import-1', 0.25, 'deferred'))).toEqual({
      ok: false,
      remaining: 0.125,
      limit: 'importPool',
    });
  });

  test('a new UTC day resets the pool cost and keeps waiting', async () => {
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: { day: '2026-11-29', cost: 4, waiting: 2 } }));
    expect(await guard(undefined, false, POOL_LIMITS).reserve(firstImport('import-1', 0.25, 'deferred'))).toEqual({ ok: true });
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0, waiting: 2 });
  });

  test('a refused first import with no stored pool block persists an empty block', async () => {
    expect(await guard(undefined, false, POOL_LIMITS).reserve(firstImport('import-1', 2, 'link'))).toEqual({
      ok: false,
      remaining: 1,
      limit: 'importPool',
    });
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0, waiting: 0 });
  });

  test('a settle of a pool reservation adds to the pool cost and a sync settle does not', async () => {
    const costGuard = guard(undefined, false, POOL_LIMITS);
    await costGuard.reserve(firstImport('import-1', 0.5, 'link'));
    await costGuard.reserve(single('sync-1', 0.25, 'sync'));
    await costGuard.settle({ learner: UID, costs: [{ id: 'import-1', actual: 0.25 }] });
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0.25, waiting: 0 });
    await costGuard.settle({ learner: UID, costs: [{ id: 'sync-1', actual: 0.125 }] });
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0.25, waiting: 0 });
    expect((await platform())?.current).toMatchObject({ cost: 0.375, reservations: {} });
  });

  test('a settle on a later UTC day rolls the pool and keeps waiting', async () => {
    const costGuard = guard(undefined, false, POOL_LIMITS);
    clock = Date.parse('2026-11-29T10:00:00+01:00');
    await costGuard.reserve(firstImport('import-1', 0.5, 'link'));
    await db.doc(platformUsagePath()).update({ 'current.importPool.waiting': 2, 'current.importPool.cost': 0.5 });
    clock = T;
    await costGuard.settle({ learner: UID, costs: [{ id: 'import-1', actual: 0.25 }] });
    expect((await platform())?.current.importPool).toEqual({ day: TODAY, cost: 0.25, waiting: 2 });
  });

  test('a config without the import pool runs no pool check and no day roll', async () => {
    const stored = { day: '2026-11-29', cost: 99, waiting: 3 };
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: stored }));
    expect(await guard().reserve(firstImport('import-1', 1, 'link'))).toEqual({ ok: true });
    expect((await platform())?.current.importPool).toEqual(stored);
  });

  test('an admin first import runs no pool check and adds no platform reservation', async () => {
    await db.doc(platformUsagePath()).set(platformDoc({ importPool: { day: TODAY, cost: 5, waiting: 1 } }));
    expect(await guard(undefined, true, POOL_LIMITS).reserve(firstImport('import-1', 2, 'link', ADMIN))).toEqual({ ok: true });
    expect((await platform())?.current.reservations).toEqual({});
  });
});
