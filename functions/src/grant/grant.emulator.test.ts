import { grantPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { grantToken, writeGrant } from './grant.ts';
import type { Kms } from './kms.ts';
import type { OAuth } from './oauth.ts';

const UID = 'grant-a';
const REFRESH = 'refresh-token-grant-secret';
const OTHER_REFRESH = 'refresh-token-grant-other';
const ACCESS = 'access-token-grant';

let app: App;
let db: Firestore;

const kms: Kms = {
  encrypt: async (plaintext) => `cipher:${Buffer.from(plaintext).toString('base64')}`,
  decrypt: async (ciphertext) => Buffer.from(ciphertext.replace('cipher:', ''), 'base64').toString(),
};

const oauthWith = (refresh: (refreshToken: string) => Promise<string | 'refused'>): OAuth => ({
  exchange: async () => 'refused',
  refresh,
  revoke: async () => undefined,
});

const dataOf = async (): Promise<Record<string, unknown> | undefined> => (await db.doc(grantPath(UID)).get()).data();

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'grant-store');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.doc(grantPath(UID)).delete();
});

afterAll(async () => {
  await db.doc(grantPath(UID)).delete();
  await deleteApp(app);
});

describe('writeGrant', () => {
  test('stores only the ciphertext and createdAt', async () => {
    const before = Date.now();
    await writeGrant(db, kms, UID, REFRESH);
    const { token, createdAt, ...rest } = (await dataOf()) ?? {};
    expect(rest).toStrictEqual({});
    expect(token).toBe(await kms.encrypt(REFRESH));
    expect(JSON.stringify(await dataOf())).not.toContain(REFRESH);
    expect(createdAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((createdAt as Timestamp).toMillis() - before)).toBeLessThan(60_000);
  });

  test('replaces an earlier grant', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    await writeGrant(db, kms, UID, OTHER_REFRESH);
    expect((await dataOf())?.token).toBe(await kms.encrypt(OTHER_REFRESH));
  });
});

describe('grantToken', () => {
  test('returns the access token for the decrypted refresh token', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    const oauth = oauthWith(async (refreshToken) => (refreshToken === REFRESH ? ACCESS : 'refused'));
    await expect(grantToken({ db, kms, oauth }, UID)).resolves.toBe(ACCESS);
    expect(await dataOf()).toBeDefined();
  });

  test('returns none without a grant and never calls Google', async () => {
    const oauth = oauthWith(async () => {
      throw new Error('refresh called');
    });
    await expect(grantToken({ db, kms, oauth }, UID)).resolves.toBe('none');
  });

  test('deletes a grant that Google refuses', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    await expect(grantToken({ db, kms, oauth: oauthWith(async () => 'refused') }, UID)).resolves.toBe('refused');
    expect(await dataOf()).toBeUndefined();
    await expect(grantToken({ db, kms, oauth: oauthWith(async () => ACCESS) }, UID)).resolves.toBe('none');
  });

  test('keeps a grant stored while Google refused the old one', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    const oauth = oauthWith(async () => {
      await writeGrant(db, kms, UID, OTHER_REFRESH);
      return 'refused';
    });
    await expect(grantToken({ db, kms, oauth }, UID)).resolves.toBe('refused');
    expect((await dataOf())?.token).toBe(await kms.encrypt(OTHER_REFRESH));
  });

  test('returns refused when the grant is gone before the delete', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    const oauth = oauthWith(async () => {
      await db.doc(grantPath(UID)).delete();
      return 'refused';
    });
    await expect(grantToken({ db, kms, oauth }, UID)).resolves.toBe('refused');
    expect(await dataOf()).toBeUndefined();
  });

  test('keeps the grant when the refresh fails for another reason', async () => {
    await writeGrant(db, kms, UID, REFRESH);
    const oauth = oauthWith(async () => {
      throw new Error('OAuth refresh failed with HTTP 503');
    });
    await expect(grantToken({ db, kms, oauth }, UID)).rejects.toThrow(/HTTP 503/);
    expect(await dataOf()).toBeDefined();
  });
});
