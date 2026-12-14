import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { docLinkPath, learnerPath, platformConfigPath, platformHealthPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import type { Expression } from 'firebase-functions/params';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createSyncSchedule, syncSchedule } from './schedule.ts';

const A = 'sync-schedule-a';
const B = 'sync-schedule-b';
const KEYS = ['1', '2', '3'].map((digit) => digit.repeat(64));
const SAVED = Timestamp.fromMillis(Date.parse('2026-12-08T08:00:00+01:00'));
const DAY = 86_400_000;
const GHOST = 'sync-schedule-ghost';
const IMPORTED = 'sync-schedule-imported';

let app: App;
let db: Firestore;
let auth: Auth;
let created: string[] = [];

const setConfig = (serviceState: string, inactiveDays?: number): Promise<unknown> =>
  db.doc(platformConfigPath()).set({ serviceState, ...(inactiveDays !== undefined && { limits: { inactiveDays } }) });

const signUp = async (): Promise<string> => {
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true }),
  });
  const { localId } = (await response.json()) as { localId: string };
  created.push(localId);
  return localId;
};

const refreshOf = async (uid: string): Promise<number> => Date.parse(`${(await auth.getUser(uid)).metadata.lastRefreshTime}`);

const getUsersSpy = () => vi.fn((identifiers: Parameters<Auth['getUsers']>[0]) => auth.getUsers(identifiers));

const link = (key: string, uid: string): Promise<unknown> => db.doc(docLinkPath(key)).set({ uid, sourceId: key, createdAt: SAVED });

type Deps = { reject?: (task: SyncTask) => boolean; auth?: Pick<Auth, 'getUsers'>; now?: number };

const recorder = ({ reject = () => false, auth: lookup = auth, now = Date.now() }: Deps = {}) => {
  const tasks: SyncTask[] = [];
  const lines: LogEntry[] = [];
  const enqueue = async (task: SyncTask): Promise<void> => {
    if (reject(task)) throw new Error('enqueue refused');
    tasks.push(task);
  };
  return { tasks, lines, run: () => createSyncSchedule({ db, auth: lookup, now: () => now, enqueue, write: (entry) => lines.push(entry) })() };
};

const scheduled = (enqueued: number, failed: number, inactive = 0) => [{ severity: 'INFO', message: 'syncScheduled', enqueued, failed, inactive }];

const reset = async (): Promise<void> => {
  await db.recursiveDelete(db.collection('docLinks'));
  await Promise.all([A, B, ...created].map((uid) => db.recursiveDelete(db.doc(learnerPath(uid)))));
  await auth.deleteUsers([...created, IMPORTED]);
  await db.doc(platformHealthPath()).delete();
  created = [];
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-schedule');
  db = getFirestore(app);
  auth = getAuth(app);
});

beforeEach(async () => {
  await reset();
  await setConfig('normal');
});

afterAll(async () => {
  await reset();
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the sync check schedule', () => {
  test('enqueues one schedule task per docLinks entry', async () => {
    await Promise.all([link(KEYS[0] as string, A), link(KEYS[1] as string, A), link(KEYS[2] as string, B)]);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 3, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(3, 0));
    expect(tasks.toSorted((x, y) => x.sourceId.localeCompare(y.sourceId))).toStrictEqual([
      { uid: A, sourceId: KEYS[0], trigger: 'schedule' },
      { uid: A, sourceId: KEYS[1], trigger: 'schedule' },
      { uid: B, sourceId: KEYS[2], trigger: 'schedule' },
    ]);
  });

  test('a source without a docLinks entry gets no task', async () => {
    await db.doc(sourcePath(A, 'sync-schedule-seed')).set({ sections: {} });
    await link(KEYS[0] as string, A);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(1, 0));
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEYS[0], trigger: 'schedule' }]);
  });

  test('no entries enqueue nothing', async () => {
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
  });

  test('maintenance enqueues nothing', async () => {
    await link(KEYS[0] as string, A);
    await setConfig('maintenance');
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
  });

  test('one rejected enqueue does not stop the others', async () => {
    await Promise.all([link(KEYS[0] as string, A), link(KEYS[1] as string, A), link(KEYS[2] as string, B)]);
    const { tasks, lines, run } = recorder({ reject: (task) => task.sourceId === KEYS[1] });
    expect(await run()).toStrictEqual({ enqueued: 2, failed: 1, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(2, 1));
    expect(tasks.map((task) => task.sourceId).toSorted()).toStrictEqual([KEYS[0], KEYS[2]]);
  });

  test('an entry that is not a valid task counts as failed', async () => {
    await db.doc(docLinkPath(KEYS[0] as string)).set({ sourceId: KEYS[0], createdAt: SAVED });
    await link(KEYS[1] as string, A);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 1, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(1, 1));
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEYS[1], trigger: 'schedule' }]);
  });

  test('the endpoint runs every 6 hours in UTC with the limits of the row and no secret', () => {
    const endpoint = syncSchedule.__endpoint;
    expect(endpoint.scheduleTrigger?.schedule).toBe('0 */6 * * *');
    expect(endpoint.scheduleTrigger?.timeZone).toBe('UTC');
    expect(endpoint.scheduleTrigger?.retryConfig?.retryCount).toBe(0);
    expect(endpoint.timeoutSeconds).toBe(60);
    expect(endpoint.maxInstances).toBe(1);
    expect(endpoint.secretEnvironmentVariables ?? []).toEqual([]);
    expect((endpoint.serviceAccountEmail as Expression<string>).toCEL()).toBe(RUNTIME_ACCOUNT.toCEL());
  });
});

describe('the inactive learner pause', () => {
  const linkTwo = async (uid: string): Promise<void> => {
    await Promise.all([link(KEYS[0] as string, uid), link(KEYS[1] as string, uid)]);
  };

  test('an account past the pause gets no task and is counted', async () => {
    const uid = await signUp();
    await linkTwo(uid);
    await setConfig('normal', 7);
    const { tasks, lines, run } = recorder({ now: (await refreshOf(uid)) + 7 * DAY + 1000 });
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 1 });
    expect(lines).toStrictEqual(scheduled(0, 0, 1));
    expect(tasks).toStrictEqual([]);
  });

  test('an account inside the pause keeps its tasks', async () => {
    const uid = await signUp();
    await linkTwo(uid);
    await setConfig('normal', 7);
    const { tasks, lines, run } = recorder({ now: (await refreshOf(uid)) + 7 * DAY - 1000 });
    expect(await run()).toStrictEqual({ enqueued: 2, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(2, 0, 0));
    expect(tasks).toHaveLength(2);
  });

  test('only the inactive account of two is skipped', async () => {
    const stale = await signUp();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const fresh = await signUp();
    await Promise.all([link(KEYS[0] as string, stale), link(KEYS[1] as string, stale), link(KEYS[2] as string, fresh)]);
    await setConfig('normal', 7);
    const { tasks, lines, run } = recorder({ now: (await refreshOf(stale)) + 7 * DAY + 500 });
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 1 });
    expect(lines).toStrictEqual(scheduled(1, 0, 1));
    expect(tasks).toStrictEqual([{ uid: fresh, sourceId: KEYS[2], trigger: 'schedule' }]);
  });

  test('a paused run writes nothing to the source', async () => {
    const uid = await signUp();
    await link(KEYS[0] as string, uid);
    await db.doc(sourcePath(uid, KEYS[0] as string)).set({ sections: {}, sync: { failedRuns: 2 } });
    await setConfig('normal', 7);
    const { run } = recorder({ now: (await refreshOf(uid)) + 8 * DAY });
    await run();
    expect((await db.doc(sourcePath(uid, KEYS[0] as string)).get()).data()).toStrictEqual({ sections: {}, sync: { failedRuns: 2 } });
  });

  test('an account that never refreshed is not paused', async () => {
    await auth.importUsers([{ uid: IMPORTED, email: 'sync-schedule-imported@example.com' }]);
    expect((await auth.getUser(IMPORTED)).metadata.lastRefreshTime).toBeNull();
    await link(KEYS[0] as string, IMPORTED);
    await setConfig('normal', 7);
    const { tasks, run } = recorder({ now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(tasks).toStrictEqual([{ uid: IMPORTED, sourceId: KEYS[0], trigger: 'schedule' }]);
  });

  test('a uid without an Auth record is not paused', async () => {
    await link(KEYS[0] as string, GHOST);
    await setConfig('normal', 7);
    const { tasks, run } = recorder({ now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(tasks).toStrictEqual([{ uid: GHOST, sourceId: KEYS[0], trigger: 'schedule' }]);
  });

  test('a config without the limit pauses nothing and looks nobody up', async () => {
    const uid = await signUp();
    await linkTwo(uid);
    const getUsers = getUsersSpy();
    const { tasks, run } = recorder({ auth: { getUsers }, now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 2, failed: 0, inactive: 0 });
    expect(tasks).toHaveLength(2);
    expect(getUsers).not.toHaveBeenCalled();
  });

  test('a rejected lookup leaves every account enqueued', async () => {
    const uid = await signUp();
    await linkTwo(uid);
    await setConfig('normal', 7);
    const getUsers = vi.fn(() => Promise.reject(new Error('lookup refused')));
    const { tasks, lines, run } = recorder({ auth: { getUsers }, now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 2, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(2, 0, 0));
    expect(tasks).toHaveLength(2);
  });

  test('101 accounts are looked up in two calls of at most 100', async () => {
    const keys = Array.from({ length: 101 }, (_, index) => index.toString(16).padStart(64, '0'));
    await Promise.all(keys.map((key, index) => link(key, `${GHOST}-${index}`)));
    await setConfig('normal', 7);
    const getUsers = getUsersSpy();
    const { run } = recorder({ auth: { getUsers }, now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 101, failed: 0, inactive: 0 });
    expect(getUsers.mock.calls.map(([identifiers]) => identifiers.length).toSorted((x, y) => x - y)).toStrictEqual([1, 100]);
  });

  test('an entry without a uid counts as failed and is not looked up', async () => {
    await db.doc(docLinkPath(KEYS[0] as string)).set({ sourceId: KEYS[0], createdAt: SAVED });
    await link(KEYS[1] as string, GHOST);
    await setConfig('normal', 7);
    const getUsers = getUsersSpy();
    const { run } = recorder({ auth: { getUsers }, now: Date.now() + 100 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 1, inactive: 0 });
    expect(getUsers.mock.calls).toStrictEqual([[[{ uid: GHOST }]]]);
  });
});

describe('the deferred first imports', () => {
  const OLDEST = Date.parse('2026-12-09T08:00:00+01:00');

  const defer = (uid: string, sourceId: string, at: number): Promise<unknown> =>
    db.doc(sourcePath(uid, sourceId)).set({ sections: {}, sync: { deferredAt: Timestamp.fromMillis(at) } });

  const healthOf = async () => (await db.doc(platformHealthPath()).get()).data();

  test('enqueues one deferred task for the oldest of two queued sources', async () => {
    await defer(A, KEYS[0] as string, OLDEST + 1000);
    await defer(B, KEYS[1] as string, OLDEST);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(1, 0));
    expect(tasks).toStrictEqual([{ uid: B, sourceId: KEYS[1], trigger: 'deferred' }]);
  });

  test('the task of an account past the inactive pause is still enqueued', async () => {
    const uid = await signUp();
    await defer(uid, KEYS[0] as string, OLDEST);
    await setConfig('normal', 7);
    const { tasks, run } = recorder({ now: (await refreshOf(uid)) + 8 * DAY });
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0, inactive: 0 });
    expect(tasks).toStrictEqual([{ uid, sourceId: KEYS[0], trigger: 'deferred' }]);
  });

  test('it writes the oldest deferredAt to platform/health', async () => {
    await defer(A, KEYS[0] as string, OLDEST + 1000);
    await defer(B, KEYS[1] as string, OLDEST);
    await recorder().run();
    expect(await healthOf()).toStrictEqual({ imports: { oldestDeferredAt: OLDEST } });
  });

  test('an empty queue leaves imports empty and keeps dailySumAt', async () => {
    await db.doc(platformHealthPath()).set({ dailySumAt: 123, imports: { oldestDeferredAt: OLDEST } });
    const { tasks, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 0 });
    expect(tasks).toStrictEqual([]);
    expect(await healthOf()).toStrictEqual({ dailySumAt: 123, imports: {} });
  });

  test('a source without deferredAt is not queued', async () => {
    await db.doc(sourcePath(A, KEYS[0] as string)).set({ sections: {}, sync: { failedRuns: 1 } });
    const { tasks, run } = recorder();
    await run();
    expect(tasks).toStrictEqual([]);
    expect(await healthOf()).toStrictEqual({ imports: {} });
  });

  test('maintenance enqueues no deferred task and still writes the health figure', async () => {
    await defer(A, KEYS[0] as string, OLDEST);
    await setConfig('maintenance');
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
    expect(await healthOf()).toStrictEqual({ imports: { oldestDeferredAt: OLDEST } });
  });

  test('hardStop enqueues nothing and writes no health figure', async () => {
    await link(KEYS[0] as string, A);
    await defer(A, KEYS[1] as string, OLDEST);
    await setConfig('hardStop');
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0, inactive: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
    expect((await db.doc(platformHealthPath()).get()).exists).toBe(false);
  });

  test('a rejected deferral query counts as failed and every schedule task is still enqueued', async () => {
    await Promise.all([link(KEYS[0] as string, A), link(KEYS[1] as string, B)]);
    await defer(A, KEYS[2] as string, OLDEST);
    const spy = vi.spyOn(db, 'collectionGroup').mockImplementation(() => {
      throw new Error('query refused');
    });
    try {
      const { tasks, lines, run } = recorder();
      expect(await run()).toStrictEqual({ enqueued: 2, failed: 1, inactive: 0 });
      expect(lines).toStrictEqual(scheduled(2, 1));
      expect(tasks.map((task) => task.trigger)).toStrictEqual(['schedule', 'schedule']);
    } finally {
      spy.mockRestore();
    }
  });

  test('a rejected deferred enqueue counts as failed', async () => {
    await defer(A, KEYS[0] as string, OLDEST);
    const { tasks, run } = recorder({ reject: (task) => task.trigger === 'deferred' });
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 1, inactive: 0 });
    expect(tasks).toStrictEqual([]);
  });
});
