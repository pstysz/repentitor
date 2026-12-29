import { grantPath, learnerPath, platformConfigPath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { learnerUsageSchema, newLearnerUsage, utcMonth } from '@repentitor/core/store/usage';
import type { ReserveCall } from '@repentitor/pipeline/guard';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { firestoreGuard } from '../model/guard.ts';
import { blockAccountDefinition, createListAccounts, setLimitOverrideDefinition, unblockAccountDefinition } from './accounts.ts';
import type { AdminRequest } from './action.ts';
import { createAdminHandler } from './action.ts';

const DAY = 86_400_000;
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
const ADMIN_UID = 'accounts-admin';
const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const KEY_C = 'c'.repeat(64);

const asAdmin = (data: unknown = {}): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });
const reserve: ReserveCall = {
  learner: 'u-block',
  budget: 'interactive',
  entries: [{ id: 'call-1', model: 'model-a', batch: false, maxCost: 0.0625 }],
  counts: { daily: 1, burst: 1 },
};

let app: App;
let db: Firestore;
let auth: Auth;

const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const usageOf = async (uid: string) => (await db.doc(usagePath(uid)).get()).data();
const block = (uid: string) =>
  createAdminHandler(
    blockAccountDefinition(() => auth),
    { db },
  )(asAdmin({ uid }));
const unblock = (uid: string) =>
  createAdminHandler(
    unblockAccountDefinition(() => auth),
    { db },
  )(asAdmin({ uid }));
const guardReserve = (uid: string) =>
  firestoreGuard({ db, limits: LIMITS, creationTime: async () => Date.now() - DAY }).reserve({ ...reserve, learner: uid });

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'accounts');
  db = getFirestore(app);
  auth = getAuth(app);
});

beforeEach(async () => {
  const { users } = await auth.listUsers();
  await auth.deleteUsers(users.map((user) => user.uid));
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.collection('docLinks'));
  await db.recursiveDelete(db.collection('grants'));
  await db.recursiveDelete(db.collection('learners'));
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.doc('platform/usage'));
  await db.doc(platformConfigPath()).delete();
});

afterAll(async () => {
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.collection('docLinks'));
  await db.recursiveDelete(db.collection('grants'));
  await db.recursiveDelete(db.collection('learners'));
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.doc('platform/usage'));
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('listAccounts', () => {
  const list = (request: AdminRequest) => createListAccounts({ db, auth })(request);

  test('returns permission-denied without the claim and writes no entry', async () => {
    await expect(list({ auth: { uid: ADMIN_UID, token: {} }, data: {} })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(list({ data: {} })).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await entries()).toStrictEqual([]);
  });

  test('returns each account with its email, times, figures and source ids', async () => {
    await auth.createUser({ uid: 'list-a', email: 'a@example.com' });
    await auth.createUser({ uid: 'list-b', disabled: true });
    await auth.createUser({ uid: 'list-c' });
    const now = Date.now();
    const current = newLearnerUsage(now, now + DAY);
    await db.doc(usagePath('list-a')).set({ ...current, current: { ...current.current, cost: 1.25, requests: 3 } });
    await db.doc(usagePath('list-b')).set({
      ...current,
      current: { ...current.current, month: '2020-01', day: '2020-01-01', cost: 9, requests: 9 },
    });
    await db.doc(usagePath('list-c')).set({ ...current, blocked: true });
    await db.doc(`docLinks/${KEY_A}`).set({ uid: 'list-a', sourceId: KEY_A });
    await db.doc(`docLinks/${KEY_B}`).set({ uid: 'list-a', sourceId: KEY_B });
    await db.doc(`docLinks/${KEY_C}`).set({ uid: 'list-b', sourceId: KEY_C });

    const { accounts } = await list(asAdmin());
    const row = (uid: string) => accounts.find((account) => account.uid === uid);

    expect(accounts).toHaveLength(3);
    expect(row('list-a')).toMatchObject({
      email: 'a@example.com',
      blocked: false,
      monthCost: 1.25,
      dayRequests: 3,
      sourceIds: [KEY_A, KEY_B],
    });
    expect(row('list-a')?.createdAt).toBeGreaterThan(0);
    expect(row('list-b')).toMatchObject({ blocked: true, monthCost: 0, dayRequests: 0, sourceIds: [KEY_C] });
    expect(row('list-b')).not.toHaveProperty('email');
    expect(row('list-c')).toMatchObject({ blocked: true, sourceIds: [] });
    expect(await entries()).toStrictEqual([]);
  });

  test('returns the override of an account that has one and none for a row without it', async () => {
    await auth.createUser({ uid: 'list-a' });
    await auth.createUser({ uid: 'list-b' });
    const now = Date.now();
    await db.doc(usagePath('list-a')).set({ ...newLearnerUsage(now, now + DAY), override: { monthCost: 8.5 } });
    await db.doc(usagePath('list-b')).set(newLearnerUsage(now, now + DAY));

    const { accounts } = await list(asAdmin());

    expect(accounts.find((account) => account.uid === 'list-a')?.override).toStrictEqual({ monthCost: 8.5 });
    expect(accounts.find((account) => account.uid === 'list-b')).not.toHaveProperty('override');
  });

  test('returns an empty list without accounts', async () => {
    await expect(list(asAdmin())).resolves.toStrictEqual({ accounts: [] });
  });
});

describe('blockAccount', () => {
  test('disables the user, revokes the tokens and changes only usage', async () => {
    const uid = 'u-block';
    await auth.createUser({ uid });
    expect((await auth.getUser(uid)).tokensValidAfterTime).toBeUndefined();
    const now = Date.now();
    const seeded = {
      [usagePath(uid)]: newLearnerUsage(now, now + DAY),
      [learnerPath(uid)]: { name: 'x' },
      [sourcePath(uid, KEY_A)]: { title: 'Doc' },
      [`docLinks/${KEY_A}`]: { uid, sourceId: KEY_A },
      [grantPath(uid)]: { token: 'x' },
    };
    await Promise.all(Object.entries(seeded).map(([path, data]) => db.doc(path).set(data)));

    await block(uid);

    const user = await auth.getUser(uid);
    expect(user.disabled).toBe(true);
    expect(user.tokensValidAfterTime).toBeDefined();
    for (const [path, data] of Object.entries(seeded)) {
      const expected = path === usagePath(uid) ? { ...data, blocked: true } : data;
      expect((await db.doc(path).get()).data()).toStrictEqual(expected);
    }
    expect(await guardReserve(uid)).toMatchObject({ ok: false, limit: 'blocked' });
    expect(await entries()).toMatchObject([{ action: 'blockAccount', subjectUid: uid, details: {}, result: 'ok' }]);
  });

  test('creates the full usage shape for an account without it', async () => {
    const uid = 'u-block';
    await db.doc(platformConfigPath()).set(SETTINGS);
    await auth.createUser({ uid });
    const created = Date.parse((await auth.getUser(uid)).metadata.creationTime);

    await block(uid);

    const usage = learnerUsageSchema.parse(await usageOf(uid));
    expect(usage.blocked).toBe(true);
    expect(usage.weekOneEnd).toBe(created + 7 * DAY);
    expect(usage.current).toMatchObject({ month: utcMonth(Date.now()), cost: 0, reservations: {} });
    expect(await guardReserve(uid)).toMatchObject({ ok: false, limit: 'blocked' });
  });

  test('ends the entry failed and changes nothing without the config for an account without usage', async () => {
    const uid = 'u-block';
    await auth.createUser({ uid });
    await expect(block(uid)).rejects.toThrow('platform/config has no model settings');
    expect(await usageOf(uid)).toBeUndefined();
    expect(await entries()).toMatchObject([{ result: { failed: 'internal' } }]);
  });

  test('returns not-found for an unknown user and ends the entry failed', async () => {
    await expect(block('nobody')).rejects.toMatchObject({ code: 'not-found' });
    expect(await entries()).toMatchObject([{ action: 'blockAccount', result: { failed: 'not-found' } }]);
  });

  test('repeats without harm', async () => {
    const uid = 'u-block';
    await auth.createUser({ uid });
    const now = Date.now();
    await db.doc(usagePath(uid)).set(newLearnerUsage(now, now + DAY));
    await block(uid);
    await block(uid);
    expect((await auth.getUser(uid)).disabled).toBe(true);
    expect((await usageOf(uid))?.blocked).toBe(true);
  });
});

describe('setLimitOverride', () => {
  const uid = 'u-limit';
  const setOverride = (override: unknown, target = uid) =>
    createAdminHandler(
      setLimitOverrideDefinition(() => auth),
      { db },
    )(asAdmin({ uid: target, override }));
  const seedUsage = async (extra: Record<string, unknown> = {}) => {
    const now = Date.now();
    const current = newLearnerUsage(now, now + DAY);
    await db.doc(usagePath(uid)).set({ ...current, current: { ...current.current, requests: 200, cost: 1.5 }, ...extra });
    return current;
  };

  test('sets the override on an existing usage and keeps every other field', async () => {
    await auth.createUser({ uid });
    const current = await seedUsage({ blocked: true });

    await setOverride({ dailyRequests: 300 });

    expect(await usageOf(uid)).toStrictEqual({
      ...current,
      current: { ...current.current, requests: 200, cost: 1.5 },
      blocked: true,
      override: { dailyRequests: 300 },
    });
  });

  test('replaces the override as a whole', async () => {
    await auth.createUser({ uid });
    await seedUsage();

    await setOverride({ dailyRequests: 300, monthCost: 8 });
    await setOverride({ weekOneCost: 2 });

    expect((await usageOf(uid))?.override).toStrictEqual({ weekOneCost: 2 });
  });

  test('removes the override with null and keeps the rest', async () => {
    await auth.createUser({ uid });
    await seedUsage({ override: { monthCost: 8 } });

    await setOverride(null);

    expect(await usageOf(uid)).not.toHaveProperty('override');
    expect(learnerUsageSchema.parse(await usageOf(uid)).current).toMatchObject({ requests: 200, cost: 1.5 });
  });

  test('writes no usage document for null on an absent usage and writes one entry', async () => {
    await auth.createUser({ uid });

    await setOverride(null);

    expect(await usageOf(uid)).toBeUndefined();
    expect(await entries()).toMatchObject([{ action: 'setLimitOverride', subjectUid: uid, details: {}, result: 'ok' }]);
  });

  test('creates the full usage shape with the override for an account without usage', async () => {
    await db.doc(platformConfigPath()).set(SETTINGS);
    await auth.createUser({ uid });
    const created = Date.parse((await auth.getUser(uid)).metadata.creationTime);

    await setOverride({ monthCost: 8 });

    const usage = learnerUsageSchema.parse(await usageOf(uid));
    expect(usage.override).toStrictEqual({ monthCost: 8 });
    expect(usage.weekOneEnd).toBe(created + 7 * DAY);
    expect(usage.current).toMatchObject({ month: utcMonth(Date.now()), cost: 0, requests: 0, reservations: {} });
    expect(usage).not.toHaveProperty('blocked');
  });

  test('returns not-found for an unknown uid without usage and writes no usage and no entry', async () => {
    await db.doc(platformConfigPath()).set(SETTINGS);

    await expect(setOverride({ monthCost: 8 }, 'nobody')).rejects.toMatchObject({ code: 'not-found' });

    expect(await usageOf('nobody')).toBeUndefined();
    expect(await entries()).toStrictEqual([]);
  });

  test('returns invalid-argument for an empty override and writes no entry', async () => {
    await auth.createUser({ uid });
    await seedUsage();

    await expect(setOverride({})).rejects.toMatchObject({ code: 'invalid-argument' });

    expect(await entries()).toStrictEqual([]);
  });

  test('writes the set values as flat details and an empty details for a removal', async () => {
    await auth.createUser({ uid });
    await seedUsage();

    await setOverride({ dailyRequests: 300, monthCost: 8.5 });
    await setOverride(null);

    const written = await entries();
    expect(written).toHaveLength(2);
    expect(written).toContainEqual(
      expect.objectContaining({ action: 'setLimitOverride', subjectUid: uid, result: 'ok', details: { dailyRequests: 300, monthCost: 8.5 } }),
    );
    expect(written).toContainEqual(expect.objectContaining({ action: 'setLimitOverride', subjectUid: uid, result: 'ok', details: {} }));
  });

  test('lets the guard pass a call that the limit refuses without the override', async () => {
    await auth.createUser({ uid });
    await seedUsage();
    const call = { ...reserve, learner: uid };
    const guard = () => firestoreGuard({ db, limits: LIMITS, creationTime: async () => Date.now() - DAY });
    expect(await guard().reserve(call)).toMatchObject({ ok: false, limit: 'day' });

    await setOverride({ dailyRequests: 300 });

    expect(await guard().reserve(call)).toStrictEqual({ ok: true });
  });
});

describe('unblockAccount', () => {
  test('enables the user and removes blocked', async () => {
    const uid = 'u-block';
    await auth.createUser({ uid });
    const now = Date.now();
    await db.doc(usagePath(uid)).set(newLearnerUsage(now, now + DAY));
    await block(uid);

    await unblock(uid);

    expect((await auth.getUser(uid)).disabled).toBe(false);
    expect(await usageOf(uid)).toStrictEqual(newLearnerUsage(now, now + DAY));
    expect(await guardReserve(uid)).toStrictEqual({ ok: true });
    expect(await entries()).toHaveLength(2);
    expect(await entries()).toContainEqual(expect.objectContaining({ action: 'unblockAccount', subjectUid: uid, details: {}, result: 'ok' }));
  });

  test('creates no usage document for an account without one', async () => {
    const uid = 'u-block';
    await auth.createUser({ uid, disabled: true });
    await unblock(uid);
    expect((await auth.getUser(uid)).disabled).toBe(false);
    expect(await usageOf(uid)).toBeUndefined();
  });

  test('returns not-found for an unknown user', async () => {
    await expect(unblock('nobody')).rejects.toMatchObject({ code: 'not-found' });
  });

  test('refuses an account in deletion and keeps it disabled with its marker', async () => {
    const uid = 'u-block';
    const claims = { plan: 'p1', deletion: { actor: 'self' } };
    await auth.createUser({ uid, disabled: true });
    await auth.setCustomUserClaims(uid, claims);

    await expect(unblock(uid)).rejects.toMatchObject({ code: 'failed-precondition', message: 'DELETION_STARTED' });

    const user = await auth.getUser(uid);
    expect(user.disabled).toBe(true);
    expect(user.customClaims).toStrictEqual(claims);
    expect(await entries()).toMatchObject([{ action: 'unblockAccount', subjectUid: uid, result: { failed: 'failed-precondition' } }]);
    expect(await entries()).toHaveLength(1);
  });
});
