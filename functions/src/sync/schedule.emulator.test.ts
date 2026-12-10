import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { docLinkPath, learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import type { Expression } from 'firebase-functions/params';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createSyncSchedule, syncSchedule } from './schedule.ts';

const A = 'sync-schedule-a';
const B = 'sync-schedule-b';
const KEYS = ['1', '2', '3'].map((digit) => digit.repeat(64));
const SAVED = Timestamp.fromMillis(Date.parse('2026-12-08T08:00:00+01:00'));

let app: App;
let db: Firestore;

const setConfig = (serviceState: string): Promise<unknown> => db.doc(platformConfigPath()).set({ serviceState });

const link = (key: string, uid: string): Promise<unknown> => db.doc(docLinkPath(key)).set({ uid, sourceId: key, createdAt: SAVED });

const recorder = (reject: (task: SyncTask) => boolean = () => false) => {
  const tasks: SyncTask[] = [];
  const lines: LogEntry[] = [];
  const enqueue = async (task: SyncTask): Promise<void> => {
    if (reject(task)) throw new Error('enqueue refused');
    tasks.push(task);
  };
  return { tasks, lines, run: () => createSyncSchedule({ db, enqueue, write: (entry) => lines.push(entry) })() };
};

const scheduled = (enqueued: number, failed: number) => [{ severity: 'INFO', message: 'syncScheduled', enqueued, failed }];

const reset = async (): Promise<void> => {
  await db.recursiveDelete(db.collection('docLinks'));
  await Promise.all([A, B].map((uid) => db.recursiveDelete(db.doc(learnerPath(uid)))));
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-schedule');
  db = getFirestore(app);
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
    expect(await run()).toStrictEqual({ enqueued: 3, failed: 0 });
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
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 0 });
    expect(lines).toStrictEqual(scheduled(1, 0));
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEYS[0], trigger: 'schedule' }]);
  });

  test('no entries enqueue nothing', async () => {
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
  });

  test.each(['maintenance', 'hardStop'])('%s enqueues nothing', async (state) => {
    await link(KEYS[0] as string, A);
    await setConfig(state);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 0, failed: 0 });
    expect(lines).toStrictEqual(scheduled(0, 0));
    expect(tasks).toStrictEqual([]);
  });

  test('one rejected enqueue does not stop the others', async () => {
    await Promise.all([link(KEYS[0] as string, A), link(KEYS[1] as string, A), link(KEYS[2] as string, B)]);
    const { tasks, lines, run } = recorder((task) => task.sourceId === KEYS[1]);
    expect(await run()).toStrictEqual({ enqueued: 2, failed: 1 });
    expect(lines).toStrictEqual(scheduled(2, 1));
    expect(tasks.map((task) => task.sourceId).toSorted()).toStrictEqual([KEYS[0], KEYS[2]]);
  });

  test('an entry that is not a valid task counts as failed', async () => {
    await db.doc(docLinkPath(KEYS[0] as string)).set({ sourceId: KEYS[0], createdAt: SAVED });
    await link(KEYS[1] as string, A);
    const { tasks, lines, run } = recorder();
    expect(await run()).toStrictEqual({ enqueued: 1, failed: 1 });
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
