import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { docLinkKey } from '@repentitor/core/store/ids';
import { docLinkPath, learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createLinkDoc, LINK_RATE_LIMIT, SOURCES_PER_ACCOUNT, writeDocLink } from './doc-link.ts';
import type { Enqueue } from './sync/enqueue.ts';
import { createRefreshSync } from './sync/refresh.ts';

const A = 'doc-link-a';
const B = 'doc-link-b';
const EMAIL = 'doc-link-a@example.com';
const DOC_ID = 'doc-link-Doc_1';
const OTHER_DOC_ID = 'doc-link-Doc_2';
const TITLE = 'Lesson notes';
const OTHER_TITLE = 'Second notes';
const TOKEN = 'picker-token-doc-link-secret';
const DOC_MIME = 'application/vnd.google-apps.document';
const CALLER = { uid: A, token: { email: EMAIL, email_verified: true } };
const INPUT = { docId: DOC_ID, token: TOKEN };
const EDITOR = { type: 'user', role: 'writer', emailAddress: EMAIL };
const SAVED = Timestamp.fromMillis(Date.parse('2026-11-30T08:00:00+01:00'));
const LINKED_AT = expect.any(Timestamp);
const REQUESTED_AT = expect.any(Timestamp);
const MINUTE = 60_000;
const TIMEOUT = 1_800_000;
const NOW = Date.parse('2026-12-08T10:00:00+01:00');

type Permission = { type?: string; role?: string; emailAddress?: string };
type Stub = {
  mimeType?: string;
  permissions?: Permission[] | 'refused';
  title?: string | null;
};

let app: App;
let db: Firestore;
let key: string;
let otherKey: string;

const linkDocWith = ({ mimeType = DOC_MIME, permissions = [EDITOR], title = TITLE }: Stub = {}, enqueue: Enqueue = async () => {}) =>
  createLinkDoc({
    db,
    enqueue,
    now: Date.now,
    timeoutMs: TIMEOUT,
    drive: {
      fileOf: async () => ({ mimeType, ...(title === null ? {} : { name: title }) }),
      permissionsOf: async () => permissions,
    },
  });

type Seen = { task: SyncTask; linked: boolean };

const recorder = (): { enqueue: Enqueue; seen: Seen[] } => {
  const seen: Seen[] = [];
  const enqueue: Enqueue = async (task) => {
    seen.push({ task, linked: (await db.doc(docLinkPath(task.sourceId)).get()).exists });
  };
  return { enqueue, seen };
};

const setConfig = (data: Record<string, unknown>): Promise<unknown> => db.doc(platformConfigPath()).set(data);
const dataOf = async (path: string): Promise<Record<string, unknown> | undefined> => (await db.doc(path).get()).data();
const sourceIdsOf = async (uid: string): Promise<string[]> =>
  (await db.collection(`${learnerPath(uid)}/sources`).get()).docs.map((snapshot) => snapshot.id);

const seedSources = async (count: number, withDocId: boolean): Promise<string[]> => {
  const ids = Array.from({ length: count }, (_unused, index) => `doc-link-seed-${index}`);
  await Promise.all(
    ids.map((id) => db.doc(sourcePath(A, id)).set(withDocId ? { docId: `doc-link-seed-doc-${id}`, sections: {} } : { sections: {} })),
  );
  return ids;
};

const reset = async (): Promise<void> => {
  await Promise.all([key, otherKey].map((k) => db.doc(docLinkPath(k)).delete()));
  for (const uid of [A, B]) {
    const sources = await db.collection(`${learnerPath(uid)}/sources`).get();
    await Promise.all(sources.docs.map((snapshot) => snapshot.ref.delete()));
  }
};

const expectNothingWritten = async (): Promise<void> => {
  expect(await dataOf(docLinkPath(key))).toBeUndefined();
  expect(await sourceIdsOf(A)).toStrictEqual([]);
};

beforeAll(async () => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'link-doc-callable');
  db = getFirestore(app);
  key = await docLinkKey(DOC_ID);
  otherKey = await docLinkKey(OTHER_DOC_ID);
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

describe('the linkDoc callable on the emulator', () => {
  test('links a Doc of a named editor', async () => {
    const before = Date.now();
    await expect(linkDocWith()(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    const { uid, sourceId, createdAt, ...rest } = (await dataOf(docLinkPath(key))) ?? {};
    expect(rest).toStrictEqual({});
    expect(uid).toBe(A);
    expect(sourceId).toBe(key);
    expect(createdAt).toBeInstanceOf(Timestamp);
    expect(Math.abs((createdAt as Timestamp).toMillis() - before)).toBeLessThan(60_000);
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({
      docId: DOC_ID,
      sections: {},
      sync: { title: TITLE, requestedAt: REQUESTED_AT },
      linkedAt: createdAt,
    });
  });

  test('refuses link access only with NOT_EDITOR and writes nothing', async () => {
    const linkDoc = linkDocWith({ permissions: [{ type: 'anyone', role: 'writer' }] });
    await expect(linkDoc(CALLER, INPUT)).rejects.toMatchObject({ code: 'permission-denied', message: 'NOT_EDITOR' });
    await expectNothingWritten();
  });

  test('refuses a Doc linked to another account with LINKED_ELSEWHERE and keeps the entry', async () => {
    const entry = { uid: B, sourceId: key, createdAt: SAVED };
    await db.doc(docLinkPath(key)).set(entry);
    await expect(linkDocWith()(CALLER, INPUT)).rejects.toMatchObject({ code: 'already-exists', message: 'LINKED_ELSEWHERE' });
    expect(await dataOf(docLinkPath(key))).toStrictEqual(entry);
    expect(await sourceIdsOf(A)).toStrictEqual([]);
  });

  test('keeps the sections of an existing source and adds docId', async () => {
    const sections = { L01: { hash: 'a'.repeat(64) }, L02: {} };
    await db.doc(sourcePath(A, key)).set({ sections, sync: { lastRunAt: SAVED } });
    await linkDocWith()(CALLER, INPUT);
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({
      docId: DOC_ID,
      sections,
      sync: { lastRunAt: SAVED, title: TITLE, requestedAt: REQUESTED_AT },
      linkedAt: LINKED_AT,
    });
  });

  test('links in maintenance', async () => {
    await setConfig({ serviceState: 'maintenance' });
    await linkDocWith()(CALLER, INPUT);
    expect((await dataOf(docLinkPath(key)))?.uid).toBe(A);
  });

  test.each([
    ['hardStop', { serviceState: 'hardStop' }],
    ['a config that fails to parse', { serviceState: 'off' }],
  ])('refuses in %s with SERVICE_UNAVAILABLE', async (_name, config) => {
    await setConfig(config);
    await expect(linkDocWith()(CALLER, INPUT)).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    await expectNothingWritten();
  });

  test('enqueues one link task after the link is written', async () => {
    const { enqueue, seen } = recorder();
    await linkDocWith({}, enqueue)(CALLER, INPUT);
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
  });

  test('enqueues nothing in maintenance and still links', async () => {
    await setConfig({ serviceState: 'maintenance' });
    const { enqueue, seen } = recorder();
    await linkDocWith({}, enqueue)(CALLER, INPUT);
    expect(seen).toStrictEqual([]);
    expect((await dataOf(docLinkPath(key)))?.uid).toBe(A);
    expect((await dataOf(sourcePath(A, key)))?.sync).toStrictEqual({ title: TITLE });
  });

  test('a second link of the same Doc right after the first enqueues no second task', async () => {
    const { enqueue, seen } = recorder();
    const linkDoc = linkDocWith({}, enqueue);
    await linkDoc(CALLER, INPUT);
    await expect(linkDoc(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: true });
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
  });

  test('a link of a source with a lease younger than the sync timeout enqueues nothing', async () => {
    await db.doc(sourcePath(A, key)).set({ sections: {}, lease: { runId: 'run-1', at: Date.now() - MINUTE } });
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    expect(seen).toStrictEqual([]);
    expect((await dataOf(sourcePath(A, key)))?.sync).toStrictEqual({ title: TITLE });
  });

  test('a link of a source whose last run ended after its request enqueues one task', async () => {
    const requestedAt = Timestamp.fromMillis(Date.now() - 10 * MINUTE);
    const lastRunAt = Timestamp.fromMillis(Date.now() - MINUTE);
    await db.doc(sourcePath(A, key)).set({ sections: {}, sync: { requestedAt, lastRunAt } });
    const { enqueue, seen } = recorder();
    await linkDocWith({}, enqueue)(CALLER, INPUT);
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
  });

  test('a link of a source with a request older than the sync timeout enqueues one task', async () => {
    const requestedAt = Timestamp.fromMillis(Date.now() - TIMEOUT - MINUTE);
    await db.doc(sourcePath(A, key)).set({ sections: {}, sync: { requestedAt } });
    const { enqueue, seen } = recorder();
    await linkDocWith({}, enqueue)(CALLER, INPUT);
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
  });

  test('a rejected enqueue leaves no requestedAt and the next refreshSync call starts a run', async () => {
    const rejected: Enqueue = async () => {
      throw new Error('queue down');
    };
    await linkDocWith({}, rejected)(CALLER, INPUT);
    expect((await dataOf(sourcePath(A, key)))?.sync).toStrictEqual({ title: TITLE });
    const tasks: SyncTask[] = [];
    const refreshSync = createRefreshSync({
      db,
      now: Date.now,
      timeoutMs: TIMEOUT,
      enqueue: async (task) => {
        tasks.push(task);
      },
    });
    await expect(refreshSync({ uid: A }, { sourceId: key })).resolves.toBeUndefined();
    expect(tasks).toStrictEqual([{ uid: A, sourceId: key, trigger: 'refresh' }]);
  });

  test('enqueues nothing in hardStop', async () => {
    await setConfig({ serviceState: 'hardStop' });
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).rejects.toMatchObject({ message: 'SERVICE_UNAVAILABLE' });
    expect(seen).toStrictEqual([]);
  });

  test('enqueues nothing for a refused NOT_EDITOR link', async () => {
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({ permissions: [] }, enqueue)(CALLER, INPUT)).rejects.toMatchObject({ message: 'NOT_EDITOR' });
    expect(seen).toStrictEqual([]);
  });

  test('enqueues nothing for a LINKED_ELSEWHERE link', async () => {
    await db.doc(docLinkPath(key)).set({ uid: B, sourceId: key, createdAt: SAVED });
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).rejects.toMatchObject({ message: 'LINKED_ELSEWHERE' });
    expect(seen).toStrictEqual([]);
  });

  test('enqueues nothing for a SOURCE_LIMIT link', async () => {
    await seedSources(SOURCES_PER_ACCOUNT, true);
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).rejects.toMatchObject({ message: 'SOURCE_LIMIT' });
    expect(seen).toStrictEqual([]);
  });

  test('a rejected enqueue still resolves with the sourceId and keeps the link', async () => {
    const enqueue: Enqueue = async () => {
      throw new Error('queue down');
    };
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    expect((await dataOf(docLinkPath(key)))?.uid).toBe(A);
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({ docId: DOC_ID, sections: {}, sync: { title: TITLE }, linkedAt: LINKED_AT });
  });

  test('refuses a refused permissions list with NOT_EDITOR and writes nothing', async () => {
    await expect(linkDocWith({ permissions: 'refused' })(CALLER, INPUT)).rejects.toMatchObject({ code: 'permission-denied', message: 'NOT_EDITOR' });
    await expectNothingWritten();
  });

  test('refuses a file that is not a Doc with NOT_A_DOC', async () => {
    const linkDoc = linkDocWith({ mimeType: 'application/vnd.google-apps.spreadsheet' });
    await expect(linkDoc(CALLER, INPUT)).rejects.toMatchObject({ code: 'invalid-argument', message: 'NOT_A_DOC' });
    await expectNothingWritten();
  });

  test('writeDocLink writes the same documents as the callable', async () => {
    await linkDocWith()(CALLER, INPUT);
    const viaCallable = { link: await dataOf(docLinkPath(key)), source: await dataOf(sourcePath(A, key)) };
    await reset();
    await expect(writeDocLink(db, A, DOC_ID, TITLE)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    const direct = { link: await dataOf(docLinkPath(key)), source: await dataOf(sourcePath(A, key)) };
    const { requestedAt, ...sync } = (viaCallable.source as { sync: Record<string, unknown> }).sync;
    expect(requestedAt).toBeInstanceOf(Timestamp);
    expect({ ...direct.source, linkedAt: undefined }).toStrictEqual({ ...viaCallable.source, sync, linkedAt: undefined });
    expect(direct.source?.linkedAt).toStrictEqual(direct.link?.createdAt);
    expect({ ...direct.link, createdAt: undefined }).toStrictEqual({ ...viaCallable.link, createdAt: undefined });
    expect(direct.link?.createdAt).toBeInstanceOf(Timestamp);
  });

  test('links two Docs to one account with their titles', async () => {
    await linkDocWith()(CALLER, INPUT);
    await linkDocWith({ title: OTHER_TITLE })(CALLER, { docId: OTHER_DOC_ID, token: TOKEN });
    expect((await sourceIdsOf(A)).toSorted()).toStrictEqual([key, otherKey].toSorted());
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({
      docId: DOC_ID,
      sections: {},
      sync: { title: TITLE, requestedAt: REQUESTED_AT },
      linkedAt: LINKED_AT,
    });
    expect(await dataOf(sourcePath(A, otherKey))).toStrictEqual({
      docId: OTHER_DOC_ID,
      sections: {},
      sync: { title: OTHER_TITLE, requestedAt: REQUESTED_AT },
      linkedAt: LINKED_AT,
    });
    expect((await dataOf(docLinkPath(key)))?.uid).toBe(A);
    expect((await dataOf(docLinkPath(otherKey)))?.uid).toBe(A);
  });

  test('refuses a link over the source limit with SOURCE_LIMIT and writes nothing', async () => {
    const seeded = await seedSources(SOURCES_PER_ACCOUNT, true);
    await expect(linkDocWith()(CALLER, INPUT)).rejects.toMatchObject({ code: 'failed-precondition', message: 'SOURCE_LIMIT' });
    expect(await dataOf(docLinkPath(key))).toBeUndefined();
    expect(await dataOf(sourcePath(A, key))).toBeUndefined();
    expect((await sourceIdsOf(A)).toSorted()).toStrictEqual(seeded.toSorted());
  });

  test('does not count seeded sources without a docId', async () => {
    await seedSources(SOURCES_PER_ACCOUNT, false);
    await expect(linkDocWith()(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    expect((await dataOf(docLinkPath(key)))?.uid).toBe(A);
  });

  test('links into an existing source at the limit minus one and keeps its sections', async () => {
    await seedSources(SOURCES_PER_ACCOUNT - 1, true);
    const sections = { L01: { hash: 'a'.repeat(64) } };
    await db.doc(sourcePath(A, key)).set({ sections });
    await expect(linkDocWith()(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: false });
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({
      docId: DOC_ID,
      sections,
      sync: { title: TITLE, requestedAt: REQUESTED_AT },
      linkedAt: LINKED_AT,
    });
  });

  test('a re-link at the source limit succeeds, keeps createdAt and writes the new title', async () => {
    await seedSources(SOURCES_PER_ACCOUNT - 1, true);
    await linkDocWith()(CALLER, INPUT);
    const first = await dataOf(docLinkPath(key));
    await expect(linkDocWith({ title: OTHER_TITLE })(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: true });
    expect(await dataOf(docLinkPath(key))).toStrictEqual(first);
    expect((await dataOf(sourcePath(A, key)))?.sync).toStrictEqual({ title: OTHER_TITLE, requestedAt: REQUESTED_AT });
  });

  test('links a file without a name and writes no title', async () => {
    await linkDocWith({ title: null })(CALLER, INPUT);
    expect(await dataOf(sourcePath(A, key))).toStrictEqual({ docId: DOC_ID, sections: {}, sync: { requestedAt: REQUESTED_AT }, linkedAt: LINKED_AT });
  });

  test('a re-link by the same account succeeds and keeps createdAt', async () => {
    await linkDocWith()(CALLER, INPUT);
    const first = await dataOf(docLinkPath(key));
    await expect(linkDocWith()(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: true });
    expect(await dataOf(docLinkPath(key))).toStrictEqual(first);
    expect(await sourceIdsOf(A)).toStrictEqual([key]);
  });

  test('a re-link of a paused readError source succeeds, keeps one source and enqueues one link task', async () => {
    await linkDocWith()(CALLER, INPUT);
    await db.doc(sourcePath(A, key)).update({ sync: { title: TITLE, result: 'failed', cause: 'readError', failedRuns: 3, paused: true } });
    const { enqueue, seen } = recorder();
    await expect(linkDocWith({}, enqueue)(CALLER, INPUT)).resolves.toStrictEqual({ sourceId: key, relinked: true });
    expect(await sourceIdsOf(A)).toStrictEqual([key]);
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
  });

  test('a re-link by the same account keeps linkedAt', async () => {
    await linkDocWith()(CALLER, INPUT);
    const first = await dataOf(sourcePath(A, key));
    await linkDocWith({ title: OTHER_TITLE })(CALLER, INPUT);
    const second = await dataOf(sourcePath(A, key));
    expect(second?.linkedAt).toStrictEqual(first?.linkedAt);
    expect(second?.linkedAt).toStrictEqual((await dataOf(docLinkPath(key)))?.createdAt);
  });

  test('a re-link keeps a source without linkedAt as it is', async () => {
    await linkDocWith()(CALLER, INPUT);
    await db.doc(sourcePath(A, key)).update({ linkedAt: FieldValue.delete() });
    await linkDocWith()(CALLER, INPUT);
    expect((await dataOf(sourcePath(A, key)))?.linkedAt).toBeUndefined();
  });

  test('a refused link into a seeded source writes no linkedAt', async () => {
    const seeded = { sections: { L01: { hash: 'a'.repeat(64) } } };
    await db.doc(sourcePath(A, key)).set(seeded);
    await db.doc(docLinkPath(key)).set({ uid: B, sourceId: key, createdAt: SAVED });
    await expect(linkDocWith()(CALLER, INPUT)).rejects.toMatchObject({ message: 'LINKED_ELSEWHERE' });
    expect(await dataOf(sourcePath(A, key))).toStrictEqual(seeded);
  });

  test('stores no document with the token', async () => {
    await linkDocWith()(CALLER, INPUT);
    const stored = JSON.stringify([await dataOf(docLinkPath(key)), await dataOf(sourcePath(A, key)), await dataOf(learnerPath(A))]);
    expect(stored).not.toContain(TOKEN);
  });

  test('the call past the rate limit returns resource-exhausted and makes no Drive call', async () => {
    const drive = {
      fileOf: vi.fn(async () => ({ mimeType: DOC_MIME, name: TITLE })),
      permissionsOf: vi.fn(async () => [EDITOR]),
    };
    const { enqueue, seen } = recorder();
    const linkDoc = createLinkDoc({ db, enqueue, drive, now: () => NOW, timeoutMs: TIMEOUT });
    const other = { docId: OTHER_DOC_ID, token: TOKEN };
    for (let call = 0; call < LINK_RATE_LIMIT; call += 1) await linkDoc(CALLER, INPUT);
    const doc = vi.spyOn(db, 'doc');
    const collection = vi.spyOn(db, 'collection');
    const runTransaction = vi.spyOn(db, 'runTransaction');
    await expect(linkDoc(CALLER, other)).rejects.toMatchObject({ code: 'resource-exhausted', message: 'LINK_RATE' });
    expect(doc).not.toHaveBeenCalled();
    expect(collection).not.toHaveBeenCalled();
    expect(runTransaction).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    expect(drive.fileOf).toHaveBeenCalledTimes(LINK_RATE_LIMIT);
    expect(drive.permissionsOf).toHaveBeenCalledTimes(LINK_RATE_LIMIT);
    expect(seen).toStrictEqual([{ task: { uid: A, sourceId: key, trigger: 'link' }, linked: true }]);
    expect(await sourceIdsOf(A)).toStrictEqual([key]);
    await expect(linkDoc({ ...CALLER, uid: B }, other)).resolves.toStrictEqual({ sourceId: otherKey, relinked: false });
  });

  test('refuses a call without a uid with UNAUTHENTICATED', async () => {
    await expect(linkDocWith()(undefined, INPUT)).rejects.toMatchObject({ code: 'unauthenticated', message: 'UNAUTHENTICATED' });
    await expectNothingWritten();
  });

  test.each([
    ['no data', undefined],
    ['null', null],
    ['a string', DOC_ID],
    ['a missing token', { docId: DOC_ID }],
    ['an empty token', { docId: DOC_ID, token: '' }],
    ['a token over 4096 characters', { docId: DOC_ID, token: 't'.repeat(4097) }],
    ['a docId with a slash', { docId: 'doc/1', token: TOKEN }],
    ['a docId over 200 characters', { docId: 'd'.repeat(201), token: TOKEN }],
    ['an extra key', { ...INPUT, uid: B }],
  ])('refuses %s with INVALID_PAYLOAD', async (_name, data) => {
    await expect(linkDocWith()(CALLER, data)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    await expectNothingWritten();
  });

  test.each([
    ['no email', { email_verified: true }],
    ['an unverified email', { email: EMAIL, email_verified: false }],
  ])('refuses %s with NO_EMAIL', async (_name, token) => {
    await expect(linkDocWith()({ uid: A, token }, INPUT)).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_EMAIL' });
    await expectNothingWritten();
  });
});
