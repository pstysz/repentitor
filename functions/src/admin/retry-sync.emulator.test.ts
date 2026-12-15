import { sourcePath, syncFailurePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type AdminRequest, createAdminHandler } from './action.ts';
import { retrySyncDefinition } from './retry-sync.ts';

const ADMIN_UID = 'retry-admin';
const UID = 'u-retry';
const KEY = 'a'.repeat(64);

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });
const mirrorEntry = { failedRuns: 3, paused: true, at: new Date(), held: {} };

let app: App;
let db: Firestore;

const retry = (uid = UID, sourceId = KEY) => createAdminHandler(retrySyncDefinition, { db })(asAdmin({ uid, sourceId }));
const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());

const clean = async () => {
  await db.recursiveDelete(db.collection('learners'));
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('platform/admin/syncFailures'));
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'retry-sync');
  db = getFirestore(app);
});

beforeEach(clean);

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('retrySync', () => {
  test('clears the pause and the failed run count, writes one audit entry and keeps the mirror entry', async () => {
    await db.doc(sourcePath(UID, KEY)).set({ docId: 'doc-1', sections: {}, sync: { failedRuns: 3, paused: true, result: 'failed', cause: 'x' } });
    await db.doc(syncFailurePath(UID)).set({ sources: { [KEY]: mirrorEntry } });

    await retry();

    const sync = (await db.doc(sourcePath(UID, KEY)).get()).get('sync');
    expect(sync).toStrictEqual({ failedRuns: 0, result: 'failed', cause: 'x' });
    expect(await entries()).toMatchObject([{ action: 'retrySync', subjectUid: UID, details: { sourceId: KEY }, result: 'ok' }]);
    expect(Object.keys((await db.doc(syncFailurePath(UID)).get()).get('sources'))).toStrictEqual([KEY]);
  });

  test('refuses a missing source with not-found and writes no ok entry', async () => {
    await expect(retry()).rejects.toMatchObject({ code: 'not-found' });
    expect(await entries()).toStrictEqual([]);
  });
});
