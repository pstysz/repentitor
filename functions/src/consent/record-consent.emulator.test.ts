import { accountPath, platformConfigPath } from '@repentitor/core/store/paths';
import { consentKeyOf } from '@repentitor/core/store/platform-config';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createRecordConsent } from './record-consent.ts';

const A = 'consent-a';
const NONE = 'consent-none';
const VERSIONS = { policyVersion: '2026-12-07', termsVersion: '2026-12-01' };
const KEY = consentKeyOf(VERSIONS);
const SAVED = Timestamp.fromMillis(Date.parse('2026-11-30T08:00:00+01:00'));

let app: App;
let db: Firestore;
let recordConsent: ReturnType<typeof createRecordConsent>;

const setConfig = (data: Record<string, unknown>): Promise<unknown> => db.doc(platformConfigPath()).set(data);
const seedAccount = (data: Record<string, unknown> = {}): Promise<unknown> => db.doc(accountPath(A)).set({ language: 'en', ...data });
const consentsOf = async (uid: string): Promise<Record<string, { acceptedAt: unknown }> | undefined> =>
  (await db.doc(accountPath(uid)).get()).data()?.consents;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'record-consent-callable');
  db = getFirestore(app);
  recordConsent = createRecordConsent({ db });
});

afterAll(async () => {
  await Promise.all([A, NONE].map((uid) => db.doc(accountPath(uid)).delete()));
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the recordConsent callable on the emulator', () => {
  test('writes the key with acceptedAt at the server time', async () => {
    await setConfig(VERSIONS);
    await seedAccount();
    const before = Date.now();
    await recordConsent(A, VERSIONS);
    const consents = await consentsOf(A);
    expect(Object.keys(consents ?? {})).toStrictEqual([KEY]);
    const acceptedAt = consents?.[KEY]?.acceptedAt;
    expect(acceptedAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((acceptedAt as Timestamp).toMillis() - before)).toBeLessThan(60_000);
  });

  test('keeps an existing key and resolves', async () => {
    await setConfig(VERSIONS);
    await seedAccount({ consents: { [KEY]: { acceptedAt: SAVED } } });
    await expect(recordConsent(A, VERSIONS)).resolves.toBeUndefined();
    expect(await consentsOf(A)).toStrictEqual({ [KEY]: { acceptedAt: SAVED } });
  });

  test('adds a second key next to the first', async () => {
    const next = { policyVersion: '2027-01-15', termsVersion: '2026-12-01' };
    await setConfig(next);
    await seedAccount({ consents: { [KEY]: { acceptedAt: SAVED } } });
    await recordConsent(A, next);
    const consents = await consentsOf(A);
    expect(Object.keys(consents ?? {}).toSorted()).toStrictEqual([KEY, consentKeyOf(next)]);
    expect(consents?.[KEY]).toStrictEqual({ acceptedAt: SAVED });
    expect(consents?.[consentKeyOf(next)]?.acceptedAt).toBeInstanceOf(Timestamp);
  });

  test.each([
    ['policyVersion', { ...VERSIONS, policyVersion: '2026-11-01' }],
    ['termsVersion', { ...VERSIONS, termsVersion: '2026-11-01' }],
  ])('refuses an unknown %s with VERSION_MISMATCH', async (_name, sent) => {
    await setConfig(VERSIONS);
    await seedAccount();
    await expect(recordConsent(A, sent)).rejects.toMatchObject({ code: 'failed-precondition', message: 'VERSION_MISMATCH' });
    expect(await consentsOf(A)).toBeUndefined();
  });

  test.each([
    ['no versions in the config', () => setConfig({ serviceState: 'normal' })],
    ['only policyVersion in the config', () => setConfig({ policyVersion: VERSIONS.policyVersion })],
    ['no config document', () => db.doc(platformConfigPath()).delete()],
  ])('refuses with %s with NO_VERSIONS', async (_name, setUp) => {
    await setUp();
    await seedAccount();
    await expect(recordConsent(A, VERSIONS)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_VERSIONS' });
    expect(await consentsOf(A)).toBeUndefined();
  });

  test('refuses without accounts/{uid} with NO_ACCOUNT and creates no document', async () => {
    await setConfig(VERSIONS);
    await expect(recordConsent(NONE, VERSIONS)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_ACCOUNT' });
    expect((await db.doc(accountPath(NONE)).get()).exists).toBe(false);
  });

  test.each([
    ['hardStop', { ...VERSIONS, serviceState: 'hardStop' }],
    ['a config that fails to parse', { ...VERSIONS, termsVersion: 20261201 }],
  ])('refuses in %s with SERVICE_UNAVAILABLE', async (_name, config) => {
    await setConfig(config);
    await seedAccount();
    await expect(recordConsent(A, VERSIONS)).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    expect(await consentsOf(A)).toBeUndefined();
  });

  test('works in maintenance', async () => {
    await setConfig({ ...VERSIONS, serviceState: 'maintenance' });
    await seedAccount();
    await recordConsent(A, VERSIONS);
    expect((await consentsOf(A))?.[KEY]?.acceptedAt).toBeInstanceOf(Timestamp);
  });

  test('refuses a call without a uid with UNAUTHENTICATED', async () => {
    await setConfig(VERSIONS);
    await expect(recordConsent(undefined, VERSIONS)).rejects.toMatchObject({ code: 'unauthenticated', message: 'UNAUTHENTICATED' });
  });

  test.each([
    ['no data', undefined],
    ['null', null],
    ['a string', 'consent'],
    ['a missing termsVersion', { policyVersion: VERSIONS.policyVersion }],
    ['an empty policyVersion', { ...VERSIONS, policyVersion: '' }],
    ['a numeric termsVersion', { ...VERSIONS, termsVersion: 20261201 }],
  ])('refuses %s with INVALID_PAYLOAD', async (_name, data) => {
    await setConfig(VERSIONS);
    await seedAccount();
    await expect(recordConsent(A, data)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    expect(await consentsOf(A)).toBeUndefined();
  });
});
