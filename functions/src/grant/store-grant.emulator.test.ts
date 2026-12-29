import { accountPath, grantPath, learnerPath, platformConfigPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type DocumentReference, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Kms } from './kms.ts';
import type { CodeExchange, OAuth } from './oauth.ts';
import { createStoreGrant, GRANT_RATE_LIMIT } from './store-grant.ts';

const UID = 'store-grant-a';
const OTHER_UID = 'store-grant-b';
const CODE = 'auth-code-store-grant';
const ORIGIN = 'https://app.example.com';
const ACCESS = 'access-token-store-grant';
const REFRESH = 'refresh-token-store-grant';
const OLD_CIPHER = 'cipher:old-grant';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CALLER = { uid: UID };
const NOW = Date.parse('2026-12-08T10:00:00+01:00');

let app: App;
let db: Firestore;

const kms: Kms = {
  encrypt: async (plaintext) => `cipher:${Buffer.from(plaintext).toString('base64')}`,
  decrypt: async (ciphertext) => Buffer.from(ciphertext.replace('cipher:', ''), 'base64').toString(),
};

const exchanged = (exchange: CodeExchange | 'refused' = { accessToken: ACCESS, refreshToken: REFRESH, scope: SCOPE }) => {
  const oauth = {
    exchange: vi.fn<OAuth['exchange']>(async () => exchange),
    refresh: vi.fn<OAuth['refresh']>(async () => 'refused'),
    revoke: vi.fn<OAuth['revoke']>(async () => undefined),
  };
  return { oauth, storeGrant: createStoreGrant({ db, kms, oauth, now: () => NOW }) };
};

const dataOf = async (path: string): Promise<Record<string, unknown> | undefined> => (await db.doc(path).get()).data();
const setConfig = (data: Record<string, unknown>): Promise<unknown> => db.doc(platformConfigPath()).set(data);

const dump = async (refs: DocumentReference[]): Promise<unknown[]> => {
  const dumped = await Promise.all(
    refs.map(async (ref) => {
      const children = (await Promise.all((await ref.listCollections()).map((collection) => collection.listDocuments()))).flat();
      return [(await ref.get()).data(), ...(await dump(children))];
    }),
  );
  return dumped.flat();
};

const storedOutsideGrants = async (): Promise<string> => {
  const collections = (await db.listCollections()).filter((collection) => collection.id !== 'grants');
  const refs = (await Promise.all(collections.map((collection) => collection.listDocuments()))).flat();
  return JSON.stringify(await dump(refs));
};

const reset = async (): Promise<void> => {
  await Promise.all([UID, OTHER_UID].map((uid) => db.doc(grantPath(uid)).delete()));
  await db.doc(learnerPath(UID)).delete();
  await db.doc(accountPath(UID)).delete();
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'store-grant-callable');
  db = getFirestore(app);
});

beforeEach(async () => {
  await reset();
  await setConfig({ serviceState: 'normal' });
});

afterAll(async () => {
  await reset();
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the storeGrant callable on the emulator', () => {
  test('stores the encrypted refresh token and returns the access token', async () => {
    const { oauth, storeGrant } = exchanged();
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).resolves.toStrictEqual({ token: ACCESS });
    expect(oauth.exchange).toHaveBeenCalledExactlyOnceWith(CODE, ORIGIN);
    expect(await dataOf(grantPath(UID))).toStrictEqual({ token: await kms.encrypt(REFRESH), createdAt: expect.anything() });
    expect(oauth.revoke).not.toHaveBeenCalled();
  });

  test('replaces an earlier grant', async () => {
    await db.doc(grantPath(UID)).set({ token: OLD_CIPHER });
    await exchanged().storeGrant(CALLER, { code: CODE }, ORIGIN);
    expect((await dataOf(grantPath(UID)))?.token).toBe(await kms.encrypt(REFRESH));
  });

  test('stores the grant of the caller only', async () => {
    await exchanged().storeGrant(CALLER, { code: CODE }, ORIGIN);
    expect(await dataOf(grantPath(OTHER_UID))).toBeUndefined();
  });

  test('keeps an earlier grant and returns the access token when Google sends no refresh token', async () => {
    await db.doc(grantPath(UID)).set({ token: OLD_CIPHER });
    const { oauth, storeGrant } = exchanged({ accessToken: ACCESS, scope: SCOPE });
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).resolves.toStrictEqual({ token: ACCESS });
    expect(await dataOf(grantPath(UID))).toStrictEqual({ token: OLD_CIPHER });
    expect(oauth.revoke).not.toHaveBeenCalled();
  });

  test('revokes the access token and refuses with NO_GRANT when Google sends no refresh token and none is stored', async () => {
    const { oauth, storeGrant } = exchanged({ accessToken: ACCESS, scope: SCOPE });
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_GRANT' });
    expect(oauth.revoke).toHaveBeenCalledExactlyOnceWith(ACCESS);
    expect(await dataOf(grantPath(UID))).toBeUndefined();
  });

  test('revokes the access token and refuses with NO_GRANT when the scope lacks drive.file', async () => {
    const { oauth, storeGrant } = exchanged({ accessToken: ACCESS, refreshToken: REFRESH, scope: 'openid email' });
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_GRANT' });
    expect(oauth.revoke).toHaveBeenCalledExactlyOnceWith(ACCESS);
    expect(await dataOf(grantPath(UID))).toBeUndefined();
  });

  test('accepts drive.file among other scopes', async () => {
    const { storeGrant } = exchanged({ accessToken: ACCESS, refreshToken: REFRESH, scope: `openid ${SCOPE}` });
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).resolves.toStrictEqual({ token: ACCESS });
  });

  test('refuses a code that Google refuses with NO_GRANT and writes nothing', async () => {
    const { oauth, storeGrant } = exchanged('refused');
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_GRANT' });
    expect(oauth.revoke).not.toHaveBeenCalled();
    expect(await dataOf(grantPath(UID))).toBeUndefined();
  });

  test('stores in maintenance', async () => {
    await setConfig({ serviceState: 'maintenance' });
    await exchanged().storeGrant(CALLER, { code: CODE }, ORIGIN);
    expect(await dataOf(grantPath(UID))).toBeDefined();
  });

  test.each([
    ['hardStop', { serviceState: 'hardStop' }],
    ['a config that fails to parse', { serviceState: 'off' }],
  ])('refuses in %s with SERVICE_UNAVAILABLE before any exchange', async (_name, config) => {
    await setConfig(config);
    const { oauth, storeGrant } = exchanged();
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    expect(oauth.exchange).not.toHaveBeenCalled();
    expect(await dataOf(grantPath(UID))).toBeUndefined();
  });

  test('the call past the rate limit returns resource-exhausted and exchanges no code', async () => {
    const { oauth, storeGrant } = exchanged();
    for (let call = 0; call < GRANT_RATE_LIMIT; call += 1) await storeGrant(CALLER, { code: CODE }, ORIGIN);
    const doc = vi.spyOn(db, 'doc');
    await expect(storeGrant(CALLER, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'resource-exhausted', message: 'GRANT_RATE' });
    expect(doc).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(oauth.exchange).toHaveBeenCalledTimes(GRANT_RATE_LIMIT);
    await expect(storeGrant({ uid: OTHER_UID }, { code: CODE }, ORIGIN)).resolves.toStrictEqual({ token: ACCESS });
  });

  test('refuses a call without a uid with UNAUTHENTICATED', async () => {
    const { oauth, storeGrant } = exchanged();
    await expect(storeGrant(undefined, { code: CODE }, ORIGIN)).rejects.toMatchObject({ code: 'unauthenticated', message: 'UNAUTHENTICATED' });
    expect(oauth.exchange).not.toHaveBeenCalled();
  });

  test.each([
    ['no data', undefined],
    ['null', null],
    ['a string', CODE],
    ['an array', [CODE]],
    ['a missing code', {}],
    ['an empty code', { code: '' }],
    ['a non-string code', { code: 1 }],
    ['a code over 2048 characters', { code: 'c'.repeat(2049) }],
    ['an extra key', { code: CODE, uid: OTHER_UID }],
  ])('refuses %s with INVALID_PAYLOAD', async (_name, data) => {
    const { oauth, storeGrant } = exchanged();
    await expect(storeGrant(CALLER, data, ORIGIN)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    expect(oauth.exchange).not.toHaveBeenCalled();
  });

  test.each([
    ['a missing origin', undefined],
    ['an empty origin', ''],
  ])('refuses %s with INVALID_PAYLOAD', async (_name, origin) => {
    const { oauth, storeGrant } = exchanged();
    await expect(storeGrant(CALLER, { code: CODE }, origin)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    expect(oauth.exchange).not.toHaveBeenCalled();
  });

  test('writes no token, code or ciphertext outside grants', async () => {
    await exchanged().storeGrant(CALLER, { code: CODE }, ORIGIN);
    const stored = await storedOutsideGrants();
    for (const secret of [ACCESS, REFRESH, CODE, await kms.encrypt(REFRESH)]) expect(stored).not.toContain(secret);
  });
});
