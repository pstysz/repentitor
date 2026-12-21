import { grantPath, platformConfigPath, platformUsagePath, sourcePath, syncFailurePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { newPlatformUsage, utcDay } from '@repentitor/core/store/usage';
import type { ReserveCall } from '@repentitor/pipeline/guard';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { firestoreGuard } from '../model/guard.ts';
import type { AdminRequest } from './action.ts';
import { createAdminHandler } from './action.ts';
import { unlinkSourceDefinition } from './unlink-source.ts';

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
const ADMIN_UID = 'unlink-admin';
const UID = 'u-unlink';
const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });
const mirrorEntry = { failedRuns: 1, paused: false, at: new Date(), held: {} };
const batchOf = (runId: string) => ({
  runId,
  model: 'model-a',
  promptVersion: 1,
  submittedAt: new Date().toISOString(),
  sections: { s1: { hash: 'h1', fields: {}, change: 'new' } },
});

let app: App;
let db: Firestore;

const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const exists = async (path: string): Promise<boolean> => (await db.doc(path).get()).exists;
const unlink = (uid = UID, sourceId = KEY_A) => createAdminHandler(unlinkSourceDefinition, { db })(asAdmin({ uid, sourceId }));
const seedLink = async (key: string, source: Record<string, unknown> = {}, uid = UID) => {
  await db.doc(`docLinks/${key}`).set({ uid, sourceId: key });
  await db.doc(sourcePath(uid, key)).set({ docId: `doc-${key.slice(0, 4)}`, sections: {}, ...source });
};
const reserveBatch = () => {
  const call: ReserveCall = {
    learner: UID,
    budget: 'sync',
    entries: [{ id: 'run-1-s1', model: 'model-a', batch: true, maxCost: 0.25 }],
    counts: { daily: 1, burst: 0 },
  };
  return firestoreGuard({ db, limits: LIMITS, creationTime: async () => Date.now() }).reserve(call);
};

const clean = async () => {
  for (const name of ['usage', 'docLinks', 'grants', 'learners', 'auditLog']) await db.recursiveDelete(db.collection(name));
  await db.recursiveDelete(db.doc('platform/usage'));
  await db.recursiveDelete(db.collection('platform/admin/syncFailures'));
  await db.doc(platformConfigPath()).delete();
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'unlink-source');
  db = getFirestore(app);
});

beforeEach(async () => {
  await clean();
});

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('unlinkSource', () => {
  test('deletes the entry, the source and its mirror entry and keeps the other', async () => {
    await seedLink(KEY_A);
    await seedLink(KEY_B);
    await db.doc(syncFailurePath(UID)).set({ sources: { [KEY_A]: mirrorEntry, [KEY_B]: mirrorEntry } });

    await unlink();

    expect(await exists(`docLinks/${KEY_A}`)).toBe(false);
    expect(await exists(sourcePath(UID, KEY_A))).toBe(false);
    expect(await exists(`docLinks/${KEY_B}`)).toBe(true);
    expect(await exists(sourcePath(UID, KEY_B))).toBe(true);
    expect(Object.keys((await db.doc(syncFailurePath(UID)).get()).get('sources'))).toStrictEqual([KEY_B]);
    expect(await entries()).toMatchObject([{ action: 'unlinkSource', subjectUid: UID, details: { sourceId: KEY_A }, result: 'ok' }]);
  });

  test('deletes the mirror document with its last entry', async () => {
    await seedLink(KEY_A);
    await db.doc(syncFailurePath(UID)).set({ sources: { [KEY_A]: mirrorEntry } });
    await unlink();
    expect(await exists(syncFailurePath(UID))).toBe(false);
  });

  test('needs no config for a source without a batch', async () => {
    await seedLink(KEY_A);
    await expect(unlink()).resolves.toBeUndefined();
  });

  test('releases the batch reservation and keeps the month cost', async () => {
    await db.doc(platformConfigPath()).set(SETTINGS);
    await seedLink(KEY_A, { batch: batchOf('run-1') });
    await reserveBatch();
    const reserved = (await db.doc(usagePath(UID)).get()).get('current.reservations');
    expect(Object.keys(reserved)).toStrictEqual(['run-1-s1']);

    await unlink();

    const usage = await db.doc(usagePath(UID)).get();
    expect(usage.get('current.reservations')).toStrictEqual({});
    expect(usage.get('current.cost')).toBe(0);
    const platform = await db.doc(platformUsagePath()).get();
    expect(platform.get('current.reservations')).toStrictEqual({});
    expect(platform.get('current.cost')).toBe(0);
    expect(await exists(sourcePath(UID, KEY_A))).toBe(false);
  });

  test('fails with internal for a batch without the config and changes nothing', async () => {
    await seedLink(KEY_A, { batch: batchOf('run-1') });
    await expect(unlink()).rejects.toThrow('platform/config has no model settings');
    expect(await exists(sourcePath(UID, KEY_A))).toBe(true);
    expect(await entries()).toMatchObject([{ result: { failed: 'internal' } }]);
  });

  test.each([
    ['a deferred source lowers waiting', { sync: { deferredAt: new Date() } }, 1],
    ['a source without deferredAt keeps waiting', { sync: { result: 'ok' } }, 2],
  ])('%s', async (_name, source, waiting) => {
    const current = newPlatformUsage(Date.now()).current;
    await db.doc(platformUsagePath()).set({ current: { ...current, importPool: { day: utcDay(Date.now()), cost: 0, waiting: 2 } } });
    await seedLink(KEY_A, source);
    await unlink();
    expect((await db.doc(platformUsagePath()).get()).get('current.importPool.waiting')).toBe(waiting);
  });

  test('deletes the grant with the last linked source', async () => {
    await seedLink(KEY_A);
    await db.doc(grantPath(UID)).set({ token: 'x' });
    await unlink();
    expect(await exists(grantPath(UID))).toBe(false);
  });

  test('keeps the grant while another source is linked', async () => {
    await seedLink(KEY_A);
    await seedLink(KEY_B);
    await db.doc(grantPath(UID)).set({ token: 'x' });
    await unlink();
    expect(await exists(grantPath(UID))).toBe(true);
  });

  test('refuses the entry of another account with not-found and changes nothing', async () => {
    await seedLink(KEY_A, {}, 'someone-else');
    await db.doc(grantPath('someone-else')).set({ token: 'x' });
    await expect(unlink(UID, KEY_A)).rejects.toMatchObject({ code: 'not-found' });
    expect(await exists(`docLinks/${KEY_A}`)).toBe(true);
    expect(await exists(sourcePath('someone-else', KEY_A))).toBe(true);
    expect(await exists(grantPath('someone-else'))).toBe(true);
    expect(await entries()).toMatchObject([{ result: { failed: 'not-found' } }]);
  });

  test('refuses a missing entry with not-found', async () => {
    await expect(unlink()).rejects.toMatchObject({ code: 'not-found' });
  });

  test('keeps the batch reservation open when the entry is missing', async () => {
    await db.doc(platformConfigPath()).set(SETTINGS);
    await db.doc(sourcePath(UID, KEY_A)).set({ docId: 'doc-aaaa', sections: {}, batch: batchOf('run-1') });
    await reserveBatch();

    await expect(unlink()).rejects.toMatchObject({ code: 'not-found' });

    expect(Object.keys((await db.doc(usagePath(UID)).get()).get('current.reservations'))).toStrictEqual(['run-1-s1']);
    expect(Object.keys((await db.doc(platformUsagePath()).get()).get('current.reservations'))).toHaveLength(1);
    expect(await entries()).toMatchObject([{ result: { failed: 'not-found' } }]);
  });

  test('refuses with aborted a source that gains a new batch before the transaction and keeps the reservation open', async () => {
    await db.doc(platformConfigPath()).set(SETTINGS);
    await seedLink(KEY_A, { batch: batchOf('run-1') });
    await reserveBatch();
    const real = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((async (update: Parameters<typeof real>[0]) => {
      await db.doc(sourcePath(UID, KEY_A)).update({ batch: batchOf('run-2') });
      return real(update);
    }) as typeof real);

    await expect(unlink()).rejects.toMatchObject({ code: 'aborted' });

    expect(await exists(`docLinks/${KEY_A}`)).toBe(true);
    expect((await db.doc(sourcePath(UID, KEY_A)).get()).get('batch.runId')).toBe('run-2');
    expect(Object.keys((await db.doc(usagePath(UID)).get()).get('current.reservations'))).toStrictEqual(['run-1-s1']);
    expect(await entries()).toMatchObject([{ result: { failed: 'aborted' } }]);
  });
});
