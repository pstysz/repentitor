import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanupAccount, createDeletionPass, type DeletionEnqueue, SECOND_PASS_DELAY_SECONDS } from './delete-account.ts';
import { createDeletionSafetyNet } from './deletion-safety-net.ts';

const UID = 'safety-net-a';
const zero = Object.fromEntries(ACCOUNT_LOCATIONS.map(({ key }) => [key, 0]));

let app: App;
let db: Firestore;

const clean = async (): Promise<void> => {
  for (const name of ['accounts', 'learners', 'usage', 'grants', 'docLinks', 'auditLog']) await db.recursiveDelete(db.collection(name));
  await db.recursiveDelete(db.doc('platform/admin'));
  await getAuth(app).deleteUsers([UID]);
};

const seed = async (): Promise<void> => {
  const batch = db.batch();
  for (const location of ACCOUNT_LOCATIONS) {
    if (location.find === 'path') batch.set(db.doc(location.path(UID)), { owner: UID });
    else if (location.find === 'collection') batch.set(db.doc(`${location.path(UID)}/seed`), { owner: UID });
    else batch.set(db.doc(`${location.collection}/${UID}-${location.key}`), { [location.field]: UID });
  }
  await batch.commit();
};

const holds = async (location: AccountLocation, uid: string): Promise<number> => {
  if (location.find === 'path') return (await db.doc(location.path(uid)).get()).exists ? 1 : 0;
  if (location.find === 'collection') return (await db.collection(location.path(uid)).get()).size;
  return (await db.collection(location.collection).where(location.field, '==', uid).get()).size;
};

const expectAccountKept = async (): Promise<void> => {
  for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, UID), location.key).toBe(1);
};

const setup = () => {
  const enqueue = vi.fn<DeletionEnqueue>(async () => undefined);
  const log = vi.fn();
  const handler = createDeletionSafetyNet({ db, auth: getAuth(app), enqueue, cleanup: (uid) => cleanupAccount(db, uid), log });
  return { enqueue, log, handler };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'deletion-safety-net');
  db = getFirestore(app);
});

beforeEach(clean);

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('deletionSafetyNet on the emulator', () => {
  test('deletes the data left for a uid and writes one trigger entry with the counts', async () => {
    await db.doc(`accounts/${UID}`).set({ timezone: 'Europe/Berlin' });
    await db.doc(`learners/${UID}/progress/L01`).set({ done: true });
    const { handler, log } = setup();

    await handler(UID);

    expect((await db.doc(`accounts/${UID}`).get()).exists).toBe(false);
    expect((await db.collection(`learners/${UID}/progress`).get()).size).toBe(0);
    const entries = (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
    expect(entries).toHaveLength(1);
    const { at, ...entry } = entries[0] ?? {};
    expect(at).toBeDefined();
    expect(entry).toStrictEqual({
      action: 'deleteAccount',
      actor: 'trigger',
      details: { ...zero, accounts: 1, progress: 1 },
      result: 'ok',
    });
    expect(JSON.stringify(entries)).not.toContain(UID);
    expect(log).not.toHaveBeenCalled();
  });

  test('writes no entry for a uid with no data and enqueues the second pass once', async () => {
    const { enqueue, handler } = setup();

    await handler(UID);

    expect((await db.collection('auditLog').get()).size).toBe(0);
    expect(enqueue).toHaveBeenCalledOnce();
  });

  test('enqueues the second pass for the uid once, before the cleanup', async () => {
    const order: string[] = [];
    const enqueue = vi.fn<DeletionEnqueue>(async () => {
      await Promise.resolve();
      order.push('enqueue');
    });
    const cleanup = (uid: string) => {
      order.push('cleanup');
      return cleanupAccount(db, uid);
    };
    const handler = createDeletionSafetyNet({ db, auth: getAuth(app), enqueue, cleanup, log: vi.fn() });

    await handler(UID);

    expect(enqueue).toHaveBeenCalledExactlyOnceWith({ uid: UID }, { scheduleDelaySeconds: SECOND_PASS_DELAY_SECONDS });
    expect(order).toStrictEqual(['enqueue', 'cleanup']);
  });

  test('the enqueued second pass removes a document written after the trigger run', async () => {
    await db.doc(`accounts/${UID}`).set({ timezone: 'Europe/Berlin' });
    const { enqueue, log, handler } = setup();

    await handler(UID);
    await db.doc(`learners/${UID}/progress/L01`).set({ done: true });
    await createDeletionPass({ db, auth: getAuth(app), cleanup: (uid) => cleanupAccount(db, uid), log })(enqueue.mock.calls[0]?.[0]);

    for (const location of ACCOUNT_LOCATIONS) expect(await holds(location, UID), location.key).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  test('logs accountDeletionFailed for the trigger pass and rethrows', async () => {
    const { enqueue, log } = setup();
    const handler = createDeletionSafetyNet({ db, auth: getAuth(app), enqueue, cleanup: () => Promise.reject(new Error('down')), log });

    await expect(handler(UID)).rejects.toThrow('down');

    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: UID, pass: 'trigger' });
  });

  test('a rejected enqueue logs accountDeletionFailed for the trigger pass, rethrows and runs no cleanup', async () => {
    const log = vi.fn();
    const cleanup = vi.fn((uid: string) => cleanupAccount(db, uid));
    const enqueue: DeletionEnqueue = () => Promise.reject(new Error('queue down'));
    const handler = createDeletionSafetyNet({ db, auth: getAuth(app), enqueue, cleanup, log });

    await expect(handler(UID)).rejects.toThrow('queue down');

    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: UID, pass: 'trigger' });
    expect(cleanup).not.toHaveBeenCalled();
  });

  test('a run for an existing Auth user keeps every location, enqueues nothing and logs accountDeletionRefused', async () => {
    await getAuth(app).createUser({ uid: UID });
    await seed();
    const { enqueue, log, handler } = setup();
    await expectAccountKept();

    await handler(UID);

    await expectAccountKept();
    expect((await db.collection('auditLog').where('action', '==', 'deleteAccount').get()).size).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionRefused', uid: UID, pass: 'trigger' });
  });

  test('a failed read of the Auth user logs accountDeletionFailed for the trigger pass, rethrows and enqueues nothing', async () => {
    const { enqueue, log } = setup();
    const cleanup = vi.fn((uid: string) => cleanupAccount(db, uid));
    const auth = { getUser: () => Promise.reject(new Error('lookup down')) };
    const handler = createDeletionSafetyNet({ db, auth, enqueue, cleanup, log });

    await expect(handler(UID)).rejects.toThrow('lookup down');

    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: UID, pass: 'trigger' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });
});
