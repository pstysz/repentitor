import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { setAdmin } from './set-admin.ts';

let app: App;
let auth: Auth;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'set-admin');
  auth = getAuth(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  const { users } = await auth.listUsers();
  await auth.deleteUsers(users.map((user) => user.uid));
});

describe('setAdmin on the emulator', () => {
  test('merges the claim into the existing claims', async () => {
    const { uid } = await auth.createUser({ email: 'admin@example.com' });
    await auth.setCustomUserClaims(uid, { tier: 'x' });
    expect(await setAdmin(auth, 'admin@example.com', false)).toEqual({ uid, claims: { tier: 'x', admin: true }, lastRefreshTime: null });
    expect((await auth.getUser(uid)).customClaims).toEqual({ tier: 'x', admin: true });
  });

  test('a second run keeps the claims', async () => {
    const { uid } = await auth.createUser({ email: 'admin@example.com' });
    await auth.setCustomUserClaims(uid, { tier: 'x' });
    await setAdmin(auth, 'admin@example.com', false);
    expect(await setAdmin(auth, 'admin@example.com', false)).toEqual({ uid, claims: { tier: 'x', admin: true }, lastRefreshTime: null });
    expect((await auth.getUser(uid)).customClaims).toEqual({ tier: 'x', admin: true });
  });

  test('check leaves the account unchanged', async () => {
    const { uid } = await auth.createUser({ email: 'admin@example.com' });
    expect(await setAdmin(auth, 'admin@example.com', true)).toEqual({ uid, claims: {}, lastRefreshTime: null });
    expect((await auth.getUser(uid)).customClaims).toBeUndefined();
  });

  test('an unknown email rejects with auth/user-not-found', async () => {
    await expect(setAdmin(auth, 'none@example.com', false)).rejects.toMatchObject({ code: 'auth/user-not-found' });
  });
});
