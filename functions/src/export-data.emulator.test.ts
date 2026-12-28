import { ACCOUNT_LOCATIONS } from '@repentitor/core/store/account-locations';
import { grantPath, platformConfigPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth, type UserRecord } from 'firebase-admin/auth';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { createExportData } from './export-data.ts';

const T = Date.parse('2026-12-03T10:15:20+01:00');
const HOUR = 3_600_000;
const SAVED = Date.parse('2026-11-30T08:00:00+01:00');
const A = 'export-a';
const B = 'export-b';
const EMPTY = 'export-empty';

let app: App;
let db: Firestore;
let auth: Auth;

const secretOf = (uid: string): Record<string, readonly string[]> =>
  Object.fromEntries(
    ACCOUNT_LOCATIONS.flatMap((location) => (location.find === 'path' && location.secret ? [[location.path(uid), location.secret]] : [])),
  );

const seedOf = (uid: string): Record<string, Record<string, unknown>> =>
  Object.fromEntries(
    ACCOUNT_LOCATIONS.map((location) => {
      const at = Timestamp.fromMillis(SAVED);
      const fields = { owner: uid, at, nested: { at }, list: [at] };
      if (location.find === 'path') {
        const secret = Object.fromEntries((location.secret ?? []).map((name) => [name, 'ciphertext']));
        return [location.path(uid), { ...fields, ...secret }];
      }
      if (location.find === 'collection') return [`${location.path(uid)}/seed`, fields];
      return [`${location.collection}/${uid}-${location.key}`, { ...fields, [location.field]: uid }];
    }),
  );

const plainSeedOf = (uid: string): Record<string, unknown> => {
  const at = new Date(SAVED).toISOString();
  const secret = secretOf(uid);
  return Object.fromEntries(
    Object.entries(seedOf(uid)).map(([path, data]) => [
      path,
      { ...Object.fromEntries(Object.entries(data).filter(([name]) => !secret[path]?.includes(name))), at, nested: { at }, list: [at] },
    ]),
  );
};

const createUser = (uid: string): Promise<UserRecord> =>
  auth.createUser({ uid, email: `${uid}@example.com`, displayName: `Name ${uid}`, password: 'secret-password' });

beforeAll(async () => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'export-data-callable');
  db = getFirestore(app);
  auth = getAuth(app);
  await Promise.all([A, B, EMPTY].map(createUser));
  const batch = db.batch();
  for (const [path, data] of Object.entries({ ...seedOf(A), ...seedOf(B) })) batch.set(db.doc(path), data);
  await batch.commit();
});

afterAll(async () => {
  await Promise.all(['accounts', 'learners', 'usage', 'grants', 'docLinks', 'auditLog'].map((name) => db.recursiveDelete(db.collection(name))));
  await db.recursiveDelete(db.doc('platform/admin'));
  await db.doc(platformConfigPath()).delete();
  await auth.deleteUsers([A, B, EMPTY]);
  await deleteApp(app);
});

describe('the exportData callable on the emulator', () => {
  test('documents holds exactly the seeded paths of the caller with ISO timestamps', async () => {
    const result = await createExportData({ db, auth, now: () => T })(A, {});
    expect(result.documents).toStrictEqual(plainSeedOf(A));
    expect(Object.keys(result.documents).some((path) => path.includes(B))).toBe(false);
  });

  test('a uid of another account in the data is ignored and the caller gets the own documents', async () => {
    const result = await createExportData({ db, auth, now: () => T })(B, { uid: A });
    expect(result.auth.uid).toBe(B);
    expect(result.documents).toStrictEqual(plainSeedOf(B));
    expect(JSON.stringify(result)).not.toContain(A);
  });

  test('a grant document exports without its token and keeps its other fields', async () => {
    const path = grantPath(A);
    expect((await db.doc(path).get()).data()).toHaveProperty('token', 'ciphertext');
    const result = await createExportData({ db, auth, now: () => T })(A, {});
    const exported = result.documents[path] as Record<string, unknown>;
    expect(exported).not.toHaveProperty('token');
    expect(exported).toMatchObject({ owner: A, at: new Date(SAVED).toISOString() });
    expect(JSON.stringify(result)).not.toContain('ciphertext');
  });

  test('returns the format, version, export time and the Auth record', async () => {
    const result = await createExportData({ db, auth, now: () => T })(A, {});
    const user = await auth.getUser(A);
    const lastSignIn = user.metadata.lastSignInTime;
    expect(result).toMatchObject({ format: 'repentitor-export', version: 1, exportedAt: new Date(T).toISOString() });
    expect(result.auth).toStrictEqual({
      uid: A,
      email: `${A}@example.com`,
      displayName: `Name ${A}`,
      providerIds: ['password'],
      creationTime: new Date(user.metadata.creationTime).toISOString(),
      lastSignInTime: lastSignIn ? new Date(lastSignIn).toISOString() : null,
    });
  });

  test.each([
    ['platform/config at hardStop', () => db.doc(platformConfigPath()).set({ serviceState: 'hardStop' })],
    ['no config document', () => db.doc(platformConfigPath()).delete()],
  ])('returns with %s', async (_name, setUp) => {
    await setUp();
    const result = await createExportData({ db, auth, now: () => T })(A, {});
    expect(result.documents).toStrictEqual(plainSeedOf(A));
  });

  test('the 6th call in one hour throws resource-exhausted before any read, another uid and a later call pass', async () => {
    let clock = T;
    const handler = createExportData({ db, auth, now: () => clock });
    for (let call = 0; call < 5; call += 1) await handler(A, {});
    const doc = vi.spyOn(db, 'doc');
    const collection = vi.spyOn(db, 'collection');
    const getUser = vi.spyOn(auth, 'getUser');
    await expect(handler(A, {})).rejects.toMatchObject({ code: 'resource-exhausted', message: 'EXPORT_RATE' });
    expect(doc).not.toHaveBeenCalled();
    expect(collection).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect((await handler(B, {})).auth.uid).toBe(B);
    clock += HOUR;
    expect((await handler(A, {})).auth.uid).toBe(A);
  });

  test('an account with no documents gets empty documents', async () => {
    const result = await createExportData({ db, auth, now: () => T })(EMPTY, {});
    expect(result.documents).toStrictEqual({});
    expect(result.auth.uid).toBe(EMPTY);
  });

  test('a call without a uid throws unauthenticated', async () => {
    await expect(createExportData({ db, auth, now: () => T })(undefined, {})).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});
