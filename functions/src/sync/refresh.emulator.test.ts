import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import type { Expression } from 'firebase-functions/params';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createRefreshSync, REFRESH_RATE_LIMIT, refreshSync } from './refresh.ts';

const A = 'sync-refresh-a';
const B = 'sync-refresh-b';
const KEY = 'a'.repeat(64);
const OTHER_KEY = 'b'.repeat(64);
const SEED_ID = 'refresh-seed-0';
const DOC_ID = 'sync-refresh-doc';
const MINUTE = 60_000;
const TIMEOUT = 1_800_000;
const NOW = Date.parse('2026-12-08T10:00:00+01:00');
const CALLER = { uid: A };
const INPUT = { sourceId: KEY };

let app: App;
let db: Firestore;
let tasks: SyncTask[];
let lines: LogEntry[];
let seen: unknown[];

const at = (millis: number): Timestamp => Timestamp.fromMillis(millis);
const setConfig = (data: Record<string, unknown>): Promise<unknown> => db.doc(platformConfigPath()).set(data);
const sourceOf = async (uid = A, id = KEY): Promise<Record<string, unknown> | undefined> => (await db.doc(sourcePath(uid, id)).get()).data();
const seedSource = (data: Record<string, unknown>, uid = A, id = KEY): Promise<unknown> => db.doc(sourcePath(uid, id)).set(data);
const linked = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ docId: DOC_ID, sections: {}, ...extra });

const refreshWith = (reject = false, meanwhile: () => unknown = () => undefined) =>
  createRefreshSync({
    db,
    now: () => NOW,
    timeoutMs: TIMEOUT,
    write: (entry) => lines.push(entry),
    enqueue: async (task) => {
      seen.push((await db.doc(sourcePath(task.uid, task.sourceId)).get()).get('sync.requestedAt'));
      await meanwhile();
      if (reject) throw new Error('enqueue refused');
      tasks.push(task);
    },
  });

const refresh = (data: unknown = INPUT) => refreshWith()(CALLER, data);

const expectNothingDone = async (): Promise<void> => {
  expect(tasks).toStrictEqual([]);
  expect((await sourceOf())?.sync).toBeUndefined();
};

const reset = async (): Promise<void> => {
  await Promise.all([A, B].map((uid) => db.recursiveDelete(db.doc(learnerPath(uid)))));
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'sync-refresh');
  db = getFirestore(app);
});

beforeEach(async () => {
  tasks = [];
  lines = [];
  seen = [];
  await reset();
  await setConfig({ serviceState: 'normal' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await reset();
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the refreshSync callable on the emulator', () => {
  test('enqueues one refresh task and writes requestedAt before it, keeping the other sync fields', async () => {
    const lastRunAt = at(NOW - 60 * MINUTE);
    await seedSource(linked({ sync: { title: 'Notes', result: 'ok', lastRunAt } }));
    await expect(refresh()).resolves.toBeUndefined();
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEY, trigger: 'refresh' }]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeInstanceOf(Timestamp);
    const { sync } = (await sourceOf()) as { sync: Record<string, unknown> };
    expect(sync).toMatchObject({ title: 'Notes', result: 'ok', lastRunAt });
    expect(sync.requestedAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((sync.requestedAt as Timestamp).toMillis() - Date.now())).toBeLessThan(60_000);
  });

  test('a second call while the first run is in progress returns SYNC_IN_PROGRESS', async () => {
    await seedSource(linked());
    await refresh();
    await expect(refresh()).rejects.toMatchObject({ code: 'already-exists', message: 'SYNC_IN_PROGRESS' });
    expect(tasks).toHaveLength(1);
  });

  test('a paused source enqueues', async () => {
    await seedSource(linked({ sync: { result: 'failed', cause: 'docUnreadable', paused: true } }));
    await refresh();
    expect(tasks).toHaveLength(1);
  });

  test('a source without sync fields enqueues', async () => {
    await seedSource(linked());
    await refresh();
    expect(tasks).toHaveLength(1);
    expect((await sourceOf())?.sync).toMatchObject({ requestedAt: expect.any(Timestamp) });
  });

  test.each(['maintenance', 'hardStop'])('%s returns SERVICE_UNAVAILABLE and does nothing', async (state) => {
    await seedSource(linked());
    await setConfig({ serviceState: state });
    await expect(refresh()).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    await expectNothingDone();
  });

  test('a config that fails to parse returns SERVICE_UNAVAILABLE and does nothing', async () => {
    await seedSource(linked());
    await setConfig({ serviceState: 'off' });
    await expect(refresh()).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    await expectNothingDone();
  });

  test('a failed config read returns SERVICE_UNAVAILABLE and does nothing', async () => {
    await seedSource(linked());
    const real = db.doc.bind(db);
    vi.spyOn(db, 'doc').mockImplementation((path: string) =>
      path === platformConfigPath() ? ({ get: () => Promise.reject(new Error('read failed')) } as never) : real(path),
    );
    await expect(refresh()).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    vi.restoreAllMocks();
    await expectNothingDone();
  });

  test('a hex sourceId without a source returns NO_SOURCE', async () => {
    await expect(refresh({ sourceId: OTHER_KEY })).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_SOURCE' });
    expect(tasks).toStrictEqual([]);
    expect((await db.doc(sourcePath(A, OTHER_KEY)).get()).exists).toBe(false);
  });

  test('a sourceId that is not a Doc link key returns NO_SOURCE even when such a source exists', async () => {
    await seedSource(linked(), A, SEED_ID);
    await expect(refresh({ sourceId: SEED_ID })).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_SOURCE' });
    expect(tasks).toStrictEqual([]);
    expect((await sourceOf(A, SEED_ID))?.sync).toBeUndefined();
  });

  test.each([
    ['a slash', 'a/b'],
    ['a dot segment', '..'],
    ['a reserved id', '__x__'],
  ])('a sourceId with %s returns NO_SOURCE', async (_name, sourceId) => {
    await expect(refresh({ sourceId })).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_SOURCE' });
  });

  test('a source without a docId returns NO_SOURCE', async () => {
    await seedSource({ sections: {} });
    await expect(refresh()).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_SOURCE' });
    await expectNothingDone();
  });

  test('a source of another account under the same id returns NO_SOURCE and stays as it was', async () => {
    await seedSource(linked(), B);
    await expect(refresh()).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_SOURCE' });
    expect(tasks).toStrictEqual([]);
    expect(await sourceOf(B)).toStrictEqual(linked());
  });

  test('a lease younger than the timeout returns SYNC_IN_PROGRESS', async () => {
    await seedSource(linked({ lease: { runId: 'run-1', at: NOW - TIMEOUT + 1 } }));
    await expect(refresh()).rejects.toMatchObject({ code: 'already-exists', message: 'SYNC_IN_PROGRESS' });
    await expectNothingDone();
  });

  test('a lease as old as the timeout enqueues', async () => {
    await seedSource(linked({ lease: { runId: 'run-1', at: NOW - TIMEOUT } }));
    await refresh();
    expect(tasks).toHaveLength(1);
  });

  test('a requestedAt newer than lastRunAt and younger than the timeout returns SYNC_IN_PROGRESS', async () => {
    await seedSource(linked({ sync: { lastRunAt: at(NOW - 10 * MINUTE), requestedAt: at(NOW - MINUTE) } }));
    await expect(refresh()).rejects.toMatchObject({ code: 'already-exists', message: 'SYNC_IN_PROGRESS' });
    expect(tasks).toStrictEqual([]);
  });

  test('a young requestedAt with no lastRunAt returns SYNC_IN_PROGRESS', async () => {
    await seedSource(linked({ sync: { requestedAt: at(NOW - MINUTE) } }));
    await expect(refresh()).rejects.toMatchObject({ code: 'already-exists', message: 'SYNC_IN_PROGRESS' });
    expect(tasks).toStrictEqual([]);
  });

  test('a requestedAt older than lastRunAt enqueues', async () => {
    await seedSource(linked({ sync: { requestedAt: at(NOW - 10 * MINUTE), lastRunAt: at(NOW - MINUTE) } }));
    await refresh();
    expect(tasks).toHaveLength(1);
  });

  test('a requestedAt older than the timeout enqueues', async () => {
    await seedSource(linked({ sync: { requestedAt: at(NOW - TIMEOUT) } }));
    await refresh();
    expect(tasks).toHaveLength(1);
  });

  test('a rejected enqueue rejects the call, removes requestedAt and lets the next call start a run', async () => {
    const lastRunAt = at(NOW - 60 * MINUTE);
    const sync = { title: 'Notes', result: 'ok', lastRunAt };
    await seedSource(linked({ sync }));
    await expect(refreshWith(true)(CALLER, INPUT)).rejects.toThrow('enqueue refused');
    expect(seen[0]).toBeInstanceOf(Timestamp);
    expect(tasks).toStrictEqual([]);
    expect((await sourceOf())?.sync).toStrictEqual(sync);
    await expect(refresh()).resolves.toBeUndefined();
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEY, trigger: 'refresh' }]);
    expect(lines).toStrictEqual([]);
  });

  test('a rejected enqueue keeps the requestedAt of a call made after a run finished', async () => {
    await seedSource(linked());
    let later: unknown;
    const finishRunAndRefresh = async (): Promise<void> => {
      await db.doc(sourcePath(A, KEY)).update({ 'sync.lastRunAt': FieldValue.serverTimestamp() });
      await refresh();
      later = (await db.doc(sourcePath(A, KEY)).get()).get('sync.requestedAt');
    };
    await expect(refreshWith(true, finishRunAndRefresh)(CALLER, INPUT)).rejects.toThrow('enqueue refused');
    expect(tasks).toHaveLength(1);
    expect(later).toBeInstanceOf(Timestamp);
    expect((await sourceOf())?.sync).toMatchObject({ requestedAt: later });
    expect(lines).toStrictEqual([]);
  });

  test('a rejected enqueue on a source without a run removes requestedAt', async () => {
    await seedSource(linked());
    await expect(refreshWith(true)(CALLER, INPUT)).rejects.toThrow('enqueue refused');
    expect((await sourceOf())?.sync).toStrictEqual({});
    expect(lines).toStrictEqual([]);
  });

  test('a rejected enqueue returns the queue error and logs one line when the removal of requestedAt fails', async () => {
    await seedSource(linked());
    const breakRemoval = (): void => {
      vi.spyOn(db, 'runTransaction').mockRejectedValue(new TypeError('removal failed'));
    };
    await expect(refreshWith(true, breakRemoval)(CALLER, INPUT)).rejects.toThrow('enqueue refused');
    expect((await sourceOf())?.sync).toMatchObject({ requestedAt: expect.any(Timestamp) });
    expect(lines).toStrictEqual([{ severity: 'WARNING', message: 'refreshMarkNotRemoved', uid: A, sourceId: KEY, errorName: 'TypeError' }]);
  });

  test('the call past the rate limit returns resource-exhausted and enqueues nothing', async () => {
    await seedSource(linked());
    const handler = refreshWith();
    await handler(CALLER, INPUT);
    for (let call = 1; call < REFRESH_RATE_LIMIT; call += 1) {
      await expect(handler(CALLER, INPUT)).rejects.toMatchObject({ message: 'SYNC_IN_PROGRESS' });
    }
    await db.doc(sourcePath(A, KEY)).update({ 'sync.lastRunAt': FieldValue.serverTimestamp() });
    const admitted = await sourceOf();
    await expect(handler(CALLER, INPUT)).rejects.toMatchObject({ code: 'resource-exhausted', message: 'REFRESH_RATE' });
    expect(tasks).toStrictEqual([{ uid: A, sourceId: KEY, trigger: 'refresh' }]);
    expect(await sourceOf()).toStrictEqual(admitted);
  });

  test('a call without a caller returns UNAUTHENTICATED', async () => {
    await seedSource(linked());
    await expect(refreshWith()(undefined, INPUT)).rejects.toMatchObject({ code: 'unauthenticated', message: 'UNAUTHENTICATED' });
    await expectNothingDone();
  });

  test.each([
    ['no data', undefined],
    ['null', null],
    ['a number', 7],
    ['an array', [KEY]],
    ['an extra key', { sourceId: KEY, uid: B }],
    ['no sourceId', {}],
    ['an empty sourceId', { sourceId: '' }],
    ['a sourceId that is a number', { sourceId: 7 }],
  ])('%s returns INVALID_PAYLOAD', async (_name, data) => {
    await seedSource(linked());
    await expect(refreshWith()(CALLER, data)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    await expectNothingDone();
  });

  test('the endpoint has the limits of the row, no secret and the runtime account', () => {
    const endpoint = refreshSync.__endpoint;
    expect(endpoint.callableTrigger).toBeDefined();
    expect(endpoint.timeoutSeconds).toBe(10);
    expect(endpoint.maxInstances).toBe(2);
    expect(endpoint.secretEnvironmentVariables ?? []).toEqual([]);
    expect((endpoint.serviceAccountEmail as Expression<string>).toCEL()).toBe(RUNTIME_ACCOUNT.toCEL());
  });
});
