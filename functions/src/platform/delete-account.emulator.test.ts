import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { platformConfigPath, platformUsagePath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { utcDay } from '@repentitor/core/store/usage';
import type { ReserveCall } from '@repentitor/pipeline/guard';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { firestoreGuard } from '../model/guard.ts';
import { cleanupAccount } from './delete-account.ts';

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
      if (location.field === 'subjectUid') {
        const entry = { action: 'unlinkSource', actor: 'admin', actorUid: 'trail-admin', subjectUid: uid, result: 'ok' };
        return [`${location.collection}/${uid}-seed`, entry];
      }
      return [`${location.collection}/${uid}-seed`, { ...fields, [location.field]: uid }];
    }),
  );

const batchOf = (runId: string) => ({
  runId,
  model: 'model-a',
  promptVersion: 1,
  submittedAt: new Date().toISOString(),
  sections: { s1: { hash: 'h1', fields: {}, change: 'new' } },
});

const reserveBatch = () => {
  const call: ReserveCall = {
    learner: A,
    budget: 'sync',
    entries: [{ id: 'run-1-s1', model: 'model-a', batch: true, maxCost: 0.25 }],
    counts: { daily: 1, burst: 0 },
  };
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

  test('keeps the audit entry without subjectUid and leaves no trace of the uid in the audit log', async () => {
    await cleanupAccount(db, A);

    const entry = await db.doc(`auditLog/${A}-seed`).get();
    expect(entry.exists).toBe(true);
    expect(entry.data()).toStrictEqual({ action: 'unlinkSource', actor: 'admin', actorUid: 'trail-admin', result: 'ok' });
    const scan = (await db.collection('auditLog').get()).docs.map((doc) => JSON.stringify(doc.data())).join();
    expect(scan).not.toContain(A);
  });

  test('releases the batch reservation and lowers waiting for the deferred source only', async () => {
    expect(Object.keys((await db.doc(platformUsagePath()).get()).get('current.reservations'))).toHaveLength(1);
    expect(await waiting()).toBe(2);

    await cleanupAccount(db, A);

    expect((await db.doc(platformUsagePath()).get()).get('current.reservations')).toStrictEqual({});
    expect(await waiting()).toBe(1);
  });

  test('leaves another account untouched', async () => {
    await cleanupAccount(db, A);

    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, B), location.key).toBe(1);
  });

  test('a second call finds nothing and lowers waiting no further', async () => {
    await cleanupAccount(db, A);
    expect(await cleanupAccount(db, A)).toStrictEqual(zero);
    expect(await waiting()).toBe(1);
  });
});
