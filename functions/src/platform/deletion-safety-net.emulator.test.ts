import { ACCOUNT_LOCATIONS } from '@repentitor/core/store/account-locations';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { cleanupAccount } from './delete-account.ts';
import { createDeletionSafetyNet } from './deletion-safety-net.ts';

const UID = 'safety-net-a';
const zero = Object.fromEntries(ACCOUNT_LOCATIONS.map(({ key }) => [key, 0]));

let app: App;
let db: Firestore;

const clean = async (): Promise<void> => {
  for (const name of ['accounts', 'learners', 'usage', 'grants', 'docLinks', 'auditLog']) await db.recursiveDelete(db.collection(name));
};

const setup = () => {
  const log = vi.fn();
  return { log, handler: createDeletionSafetyNet({ db, cleanup: (uid) => cleanupAccount(db, uid), log }) };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'deletion-safety-net');
  db = getFirestore(app);
});

afterEach(clean);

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

  test('writes no entry for a uid with no data', async () => {
    const { handler } = setup();

    await handler(UID);

    expect((await db.collection('auditLog').get()).size).toBe(0);
  });

  test('logs accountDeletionFailed for the trigger pass and rethrows', async () => {
    const log = vi.fn();
    const handler = createDeletionSafetyNet({ db, cleanup: () => Promise.reject(new Error('down')), log });

    await expect(handler(UID)).rejects.toThrow('down');

    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: UID, pass: 'trigger' });
  });
});
