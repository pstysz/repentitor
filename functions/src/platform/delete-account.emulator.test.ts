import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { platformConfigPath, platformUsagePath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { utcDay } from '@repentitor/core/store/usage';
import { type Budget, type ReserveCall, requestCounts } from '@repentitor/pipeline/guard';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { firestoreGuard } from '../model/guard.ts';
import { cleanupAccount, createDeleteAccount, createDeletionPass, DELETION_RATE_LIMIT } from './delete-account.ts';

const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const SETTINGS: ModelSettings = {
  prices: { 'model-a': { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 } },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: 'model-a', effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
};
const A = 'cleanup-a';
const B = 'cleanup-b';
const KEY_BATCH = 'a'.repeat(64);
const KEY_DEFERRED = 'b'.repeat(64);
const SAVED = Date.parse('2026-11-30T08:00:00+01:00');

let app: App;
let db: Firestore;

const seedOf = (uid: string): Record<string, Record<string, unknown>> =>
  Object.fromEntries(
    ACCOUNT_LOCATIONS.map((location) => {
      const fields = { owner: uid, at: Timestamp.fromMillis(SAVED) };
      if (location.find === 'path') return [location.path(uid), fields];
      if (location.find === 'collection') return [`${location.path(uid)}/seed`, fields];
      const id = `${location.collection}/${uid}-${location.key}`;
      if (location.field === 'subjectUid') {
        return [id, { action: 'unlinkSource', actor: 'admin', actorUid: 'trail-admin', subjectUid: uid, result: 'ok' }];
      }
      if (location.field === 'actorUid') {
        return [id, { action: 'unlinkSource', actor: 'admin', actorUid: uid, subjectUid: 'trail-subject', result: 'ok' }];
      }
      return [id, { ...fields, [location.field]: uid }];
    }),
  );

const batchOf = (runId: string) => ({
  runId,
  model: 'model-a',
  promptVersion: 1,
  submittedAt: new Date().toISOString(),
  sections: { s1: { hash: 'h1', fields: {}, change: 'new' } },
});

const reserveBatch = (id = 'run-1-s1', budget: Budget = 'sync', maxCost = 0.25) => {
  const entries = [{ id, model: 'model-a', batch: true, maxCost }];
  const call: ReserveCall = { learner: A, budget, entries, counts: requestCounts(budget, entries) };
  return firestoreGuard({ db, limits: LIMITS, creationTime: async () => Date.now() }).reserve(call);
};

const seed = async (): Promise<void> => {
  const batch = db.batch();
  for (const [path, data] of Object.entries({ ...seedOf(A), ...seedOf(B) })) batch.set(db.doc(path), data);
  batch.set(db.doc(platformConfigPath()), SETTINGS);
  batch.set(db.doc(sourcePath(A, KEY_BATCH)), { docId: 'doc-a', batch: batchOf('run-1') });
  batch.set(db.doc(sourcePath(A, KEY_DEFERRED)), { docId: 'doc-b', sync: { deferredAt: new Date() } });
  for (const key of [KEY_BATCH, KEY_DEFERRED]) batch.set(db.doc(`docLinks/${key}`), { uid: A, sourceId: key });
  batch.delete(db.doc(usagePath(A)));
  await batch.commit();
  await reserveBatch();
  await db.doc(platformUsagePath()).update('current.importPool', { day: utcDay(Date.now()), cost: 0, waiting: 2 });
};

const clean = async (): Promise<void> => {
  for (const name of ['accounts', 'learners', 'usage', 'grants', 'docLinks', 'auditLog']) await db.recursiveDelete(db.collection(name));
  await db.recursiveDelete(db.doc('platform/admin'));
  await db.recursiveDelete(db.doc('platform/usage'));
  await db.doc(platformConfigPath()).delete();
};

const holds = async (location: AccountLocation, uid: string): Promise<number> => {
  if (location.find === 'path') return (await db.doc(location.path(uid)).get()).exists ? 1 : 0;
  if (location.find === 'collection') return (await db.collection(location.path(uid)).get()).size;
  return (await db.collection(location.collection).where(location.field, '==', uid).get()).size;
};

const waiting = async (): Promise<unknown> => (await db.doc(platformUsagePath()).get()).get('current.importPool.waiting');
const cost = async (): Promise<unknown> => (await db.doc(platformUsagePath()).get()).get('current.cost');

const zero = Object.fromEntries(ACCOUNT_LOCATIONS.map(({ key }) => [key, 0]));

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'delete-account');
  db = getFirestore(app);
});

beforeEach(async () => {
  await clean();
  await seed();
});

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('cleanupAccount on the emulator', () => {
  test('removes every location of the account and returns the count per key', async () => {
    const counts = await cleanupAccount(db, A);

    for (const location of ACCOUNT_LOCATIONS) {
      if (location.key !== 'auditLog') expect(await holds(location, A), location.key).toBe(0);
    }
    expect(counts).toStrictEqual({ ...Object.fromEntries(ACCOUNT_LOCATIONS.map(({ key }) => [key, 1])), sources: 3, docLinks: 3 });
  });

  test('keeps the audit entries without subjectUid and actorUid and leaves no trace of the uid in the audit log', async () => {
    await cleanupAccount(db, A);

    const subject = await db.doc(`auditLog/${A}-auditLog`).get();
    expect(subject.exists).toBe(true);
    expect(subject.data()).toStrictEqual({ action: 'unlinkSource', actor: 'admin', actorUid: 'trail-admin', result: 'ok' });
    const actor = await db.doc(`auditLog/${A}-auditLogActor`).get();
    expect(actor.exists).toBe(true);
    expect(actor.data()).toStrictEqual({ action: 'unlinkSource', actor: 'admin', subjectUid: 'trail-subject', result: 'ok' });
    const scan = (await db.collection('auditLog').get()).docs.map((doc) => JSON.stringify(doc.data())).join();
    expect(scan).not.toContain(A);
  });

  test('books the reservation of a pending batch and lowers waiting for the deferred source only', async () => {
    expect(Object.keys((await db.doc(platformUsagePath()).get()).get('current.reservations'))).toHaveLength(1);
    expect(await waiting()).toBe(2);

    await cleanupAccount(db, A);

    expect((await db.doc(platformUsagePath()).get()).get('current.reservations')).toStrictEqual({});
    expect(await cost()).toBe(0.25);
    expect(await waiting()).toBe(1);
  });

  test('a deletion with a created batch books the reserved cost and leaves no reservation', async () => {
    await db.doc(sourcePath(A, KEY_BATCH)).update('batch.batchId', 'batch-1');
    expect(Object.keys((await db.doc(platformUsagePath()).get()).get('current.reservations'))).toHaveLength(1);

    await cleanupAccount(db, A);

    const usage = await db.doc(platformUsagePath()).get();
    expect(usage.get('current.reservations')).toStrictEqual({});
    expect(usage.get('current.cost')).toBe(0.25);
  });

  test('a deletion books the reserved cost of a first import batch in the first import pool', async () => {
    await db.doc(sourcePath(A, 'c'.repeat(64))).set({ docId: 'doc-c', batch: { ...batchOf('run-2'), batchId: 'batch-2' } });
    await reserveBatch('run-2-s1', 'firstImport', 0.5);

    await cleanupAccount(db, A);

    const usage = await db.doc(platformUsagePath()).get();
    expect(usage.get('current.importPool.cost')).toBe(0.5);
    expect(usage.get('current.reservations')).toStrictEqual({});
  });

  test('a source that gains a pending batch before its delete transaction has the reservation booked and is deleted', async () => {
    const first = sourcePath(A, '0'.repeat(64));
    await db.doc(first).set({ docId: 'doc-0' });
    await reserveBatch('run-2-s1', 'sync', 0.5);
    expect(Object.keys((await db.doc(platformUsagePath()).get()).get('current.reservations'))).toHaveLength(2);
    const real = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((async (update: Parameters<typeof real>[0]) => {
      await db.doc(first).update({ batch: batchOf('run-2') });
      return real(update);
    }) as typeof real);

    await cleanupAccount(db, A);

    const usage = await db.doc(platformUsagePath()).get();
    expect(usage.get('current.cost')).toBe(0.75);
    expect(usage.get('current.reservations')).toStrictEqual({});
    expect((await db.doc(first).get()).exists).toBe(false);
  });

  test('leaves another account untouched', async () => {
    await cleanupAccount(db, A);

    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, B), location.key).toBe(1);
  });

  test('a second call finds nothing, lowers waiting no further and books no further cost', async () => {
    await cleanupAccount(db, A);
    const booked = await cost();
    expect(await cleanupAccount(db, A)).toStrictEqual(zero);
    expect(await waiting()).toBe(1);
    expect(await cost()).toBe(booked);
  });
});

const ADMIN = 'cleanup-admin';
const NOW = Date.parse('2026-12-15T10:00:00+01:00');
const FRESH = NOW / 1000 - 60;
const STALE = NOW / 1000 - 6 * 60;
const FIRST_PASS = { ...Object.fromEntries(ACCOUNT_LOCATIONS.map(({ key }) => [key, 1])), sources: 3, docLinks: 3 };

const deleteSetup = () => {
  const enqueue = vi.fn(async () => undefined);
  const log = vi.fn();
  const handler = createDeleteAccount({ db, auth: getAuth(app), enqueue, now: () => NOW, log });
  return { enqueue, log, handler };
};

const secondPass = (log: (entry: unknown) => void) => createDeletionPass({ db, auth: getAuth(app), cleanup: (uid) => cleanupAccount(db, uid), log });

const self = (auth_time: number, data: unknown = {}) => ({ auth: { uid: A, token: { auth_time } }, data });

const deletionEntries = async () => (await db.collection('auditLog').where('action', '==', 'deleteAccount').get()).docs.map((doc) => doc.data());

describe('deleteAccount on the emulator', () => {
  beforeEach(async () => {
    await getAuth(app).deleteUsers([A, B, ADMIN]);
  });

  afterEach(async () => {
    await getAuth(app).deleteUsers([A, B, ADMIN]);
  });

  test('the first pass and the second pass leave nothing of the account and one self entry', async () => {
    await getAuth(app).createUser({ uid: A });
    const { enqueue, log, handler } = deleteSetup();

    await handler(self(FRESH));

    expect(enqueue).toHaveBeenCalledExactlyOnceWith({ uid: A }, { scheduleDelaySeconds: 3600 });
    await db.doc(`learners/${A}/progress/L01`).set({ owner: A });
    const [[task]] = enqueue.mock.calls as unknown as [[{ uid: string }, unknown]];
    await secondPass(log)(task);

    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBe(0);
    expect((await db.collection('auditLog').get()).docs.map((doc) => JSON.stringify(doc.data())).join()).not.toContain(A);
    await expect(getAuth(app).getUser(A)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect(await deletionEntries()).toStrictEqual([
      { at: expect.any(Timestamp), action: 'deleteAccount', actor: 'self', details: FIRST_PASS, result: 'ok' },
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  test('an admin deletes another account with the admin as actor', async () => {
    await getAuth(app).createUser({ uid: A });
    const { handler } = deleteSetup();

    await handler({ auth: { uid: ADMIN, token: { admin: true, auth_time: STALE } }, data: { uid: A } });

    await expect(getAuth(app).getUser(A)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect(await deletionEntries()).toStrictEqual([
      { at: expect.any(Timestamp), action: 'deleteAccount', actor: 'admin', actorUid: ADMIN, details: FIRST_PASS, result: 'ok' },
    ]);
  });

  test('a deleted admin leaves every audit entry and no trace of its uid after the second pass', async () => {
    await Promise.all([A, ADMIN].map((uid) => getAuth(app).createUser({ uid })));
    const { enqueue, log, handler } = deleteSetup();
    await db.doc('auditLog/admin-action').set({ action: 'unlinkSource', actor: 'admin', actorUid: ADMIN, subjectUid: B, details: {}, result: 'ok' });

    await handler({ auth: { uid: ADMIN, token: { admin: true, auth_time: STALE } }, data: { uid: A } });
    const before = (await db.collection('auditLog').get()).docs.map((doc) => doc.id);
    expect(JSON.stringify((await db.collection('auditLog').get()).docs.map((doc) => doc.data()))).toContain(ADMIN);

    await handler({ auth: { uid: ADMIN, token: { auth_time: FRESH } }, data: {} });
    const [, [task]] = enqueue.mock.calls as unknown as [unknown, [{ uid: string }, unknown]];
    await secondPass(log)(task);

    const after = await db.collection('auditLog').get();
    expect(after.docs.map((doc) => doc.id)).toEqual(expect.arrayContaining(before));
    expect(after.size).toBe(before.length + 1);
    expect(JSON.stringify(after.docs.map((doc) => doc.data()))).not.toContain(ADMIN);
    expect((await db.doc('auditLog/admin-action').get()).data()).toStrictEqual({
      action: 'unlinkSource',
      actor: 'admin',
      subjectUid: B,
      details: {},
      result: 'ok',
    });
  });

  test('a uid without the admin claim is refused and the account stays', async () => {
    await getAuth(app).createUser({ uid: A });
    const { enqueue, handler } = deleteSetup();

    await expect(handler({ auth: { uid: B, token: { auth_time: FRESH } }, data: { uid: A } })).rejects.toMatchObject({ code: 'permission-denied' });

    expect((await getAuth(app).getUser(A)).disabled).toBe(false);
    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBeGreaterThan(0);
    expect(enqueue).not.toHaveBeenCalled();
    expect(await deletionEntries()).toStrictEqual([]);
  });

  test('a self deletion with an old auth_time is refused and the account stays', async () => {
    await getAuth(app).createUser({ uid: A });
    const { enqueue, handler } = deleteSetup();

    await expect(handler(self(STALE))).rejects.toMatchObject({ code: 'failed-precondition' });

    expect((await getAuth(app).getUser(A)).disabled).toBe(false);
    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBeGreaterThan(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  test('a retry with the Auth user already gone completes', async () => {
    const { enqueue, handler } = deleteSetup();

    await handler(self(FRESH));

    expect(enqueue).toHaveBeenCalledOnce();
    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBe(0);
    expect(await deletionEntries()).toHaveLength(1);
  });

  test('a first pass that fails in its cleanup leaves the Auth user disabled with the marker and its other claims', async () => {
    await getAuth(app).createUser({ uid: A });
    await getAuth(app).setCustomUserClaims(A, { plan: 'p1' });
    await db.doc(platformConfigPath()).delete();
    const { enqueue, log, handler } = deleteSetup();

    await expect(handler(self(FRESH))).rejects.toThrow();

    const user = await getAuth(app).getUser(A);
    expect(user.disabled).toBe(true);
    expect(user.customClaims).toStrictEqual({ plan: 'p1', deletion: { actor: 'self' } });
    expect(enqueue).toHaveBeenCalledExactlyOnceWith({ uid: A }, { scheduleDelaySeconds: 3600 });
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: A, pass: 'first' });
    expect(await deletionEntries()).toStrictEqual([]);
  });

  test.each([
    ['an enabled', false],
    ['a disabled', true],
  ])('a second pass for %s account without the marker keeps the account and logs accountDeletionRefused', async (_name, disabled) => {
    await getAuth(app).createUser({ uid: A, disabled });
    await getAuth(app).setCustomUserClaims(A, { plan: 'p1' });
    const log = vi.fn();

    await secondPass(log)({ uid: A });

    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBeGreaterThan(0);
    const user = await getAuth(app).getUser(A);
    expect(user.disabled).toBe(disabled);
    expect(user.customClaims).toStrictEqual({ plan: 'p1' });
    expect(await deletionEntries()).toStrictEqual([]);
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionRefused', uid: A, pass: 'second' });
  });

  test('a second pass after a first pass that failed in its cleanup deletes the Auth user and writes the one entry', async () => {
    await getAuth(app).createUser({ uid: A });
    await db.doc(platformConfigPath()).delete();
    const { enqueue, handler } = deleteSetup();
    await expect(handler({ auth: { uid: ADMIN, token: { admin: true, auth_time: STALE } }, data: { uid: A } })).rejects.toThrow();
    await db.doc(platformConfigPath()).set(SETTINGS);
    const [[task]] = enqueue.mock.calls as unknown as [[{ uid: string }, unknown]];
    const log = vi.fn();

    await secondPass(log)(task);

    await expect(getAuth(app).getUser(A)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, A), location.key).toBe(0);
    expect(await deletionEntries()).toStrictEqual([
      {
        at: expect.any(Timestamp),
        action: 'deleteAccount',
        actor: 'admin',
        actorUid: ADMIN,
        details: { ...FIRST_PASS, learners: 0, docLinks: 0 },
        result: 'ok',
      },
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  test('the self call past the rate limit returns resource-exhausted, enqueues no further task and writes no further entry', async () => {
    await getAuth(app).createUser({ uid: A });
    const { enqueue, log, handler } = deleteSetup();

    for (let call = 0; call < DELETION_RATE_LIMIT; call += 1) await handler(self(FRESH));

    await expect(handler(self(FRESH))).rejects.toMatchObject({ code: 'resource-exhausted', message: 'DELETION_RATE' });
    expect(enqueue).toHaveBeenCalledTimes(DELETION_RATE_LIMIT);
    expect(await deletionEntries()).toHaveLength(DELETION_RATE_LIMIT);
    expect(log).not.toHaveBeenCalled();
  });
});
