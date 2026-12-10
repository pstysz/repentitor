import { accountPath, learnerPath, usagePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runRestore } from './run.ts';

const RESTORE_ID = 'restore-test';
const SEEDED = Timestamp.fromMillis(Date.UTC(2026, 10, 1));

let app: App;
let live: Firestore;
let backup: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'restore-learner');
  live = getFirestore(app);
  backup = getFirestore(app, RESTORE_ID);
});

afterAll(async () => {
  await deleteApp(app);
});

const entry = (lastReviewAt: number, reps: number) => ({ lastReviewAt, reps });

const day = (n: number) => ({ n, ok: n, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {} });

const word = (en: string) => ({ native: 'x', en, example: '', note: '', accept: [], at: 1 });

type Docs = Record<string, Record<string, unknown>>;

const seed = async (db: Firestore, uid: string, docs: Docs): Promise<void> => {
  await Promise.all(Object.entries(docs).map(([path, data]) => db.doc(`${learnerPath(uid)}/${path}`).set(data)));
};

const learnerDocs = async (db: Firestore, uid: string): Promise<Docs> => {
  const collections = await db.doc(learnerPath(uid)).listCollections();
  const snapshots = await Promise.all(collections.map((collection) => collection.get()));
  return Object.fromEntries(snapshots.flatMap(({ docs }) => docs.map((doc) => [doc.ref.path.slice(learnerPath(uid).length + 1), doc.data()])));
};

const backupDocs = (): Docs => ({
  'lessons/L01': { title: 'Backup lesson', updatedAt: SEEDED, explanations: { items: { a: 'backup a', b: 'backup b' } } },
  'lessons/L02': { title: 'Only in backup', updatedAt: SEEDED },
  'progress/L01': { schemaVersion: 1, updatedAt: SEEDED, items: { a: entry(20, 2), b: entry(5, 1), c: entry(7, 1) } },
  'reviewLog/2026-11-03': { schemaVersion: 1, r: { x: { t: 1, o: 'wrong' }, y: { t: 2, o: 'typo' } } },
  'stats/2026-11': { schemaVersion: 1, activeDays: ['2026-11-03', '2026-11-04'], days: { '03': day(5), '04': day(1) } },
  'stats/summary': { schemaVersion: 1, total: 99 },
  'removed/L01': { schemaVersion: 1, updatedAt: SEEDED, items: { a: 50, b: 60 } },
  'words/2026-11': {
    schemaVersion: 1,
    updatedAt: SEEDED,
    words: { kept: word('backup'), back: word('back') },
    items: { kept: entry(1, 1), back: entry(2, 2) },
    explanations: { back: 'explained' },
  },
  'sources/a': {
    sync: { state: 'backup' },
    lease: { runId: 'backup-run', at: 1 },
    batch: { id: 'backup-batch' },
    sections: { s1: { hash: 'backup 1' }, s2: { hash: 'backup 2' } },
  },
  'sources/gone': { sections: { s9: { hash: '9' } } },
  'reports/r1': { text: 'backup report' },
});

const liveDocs = (): Docs => ({
  'lessons/L01': { title: 'Live lesson', updatedAt: SEEDED, explanations: { items: { a: 'live a' } } },
  'progress/L01': { schemaVersion: 1, updatedAt: SEEDED, items: { a: entry(10, 1), b: entry(15, 3) } },
  'reviewLog/2026-11-03': { schemaVersion: 1, r: { x: { t: 1, o: 'correct' } } },
  'stats/2026-11': { schemaVersion: 1, activeDays: ['2026-11-20'], days: { '03': day(2), '20': day(3) } },
  'stats/summary': { schemaVersion: 1, total: 1 },
  'removed/L01': { schemaVersion: 1, updatedAt: SEEDED, items: { a: 100 } },
  'words/2026-11': { schemaVersion: 1, updatedAt: SEEDED, words: { kept: word('live') }, items: { kept: entry(9, 9) } },
  'sources/a': {
    sync: { state: 'live' },
    lease: { runId: 'live-run', at: 2 },
    batch: { id: 'live-batch' },
    sections: { s1: { hash: 'live 1' } },
  },
  'reports/r1': { text: 'live report' },
});

const seedAccount = async (uid: string): Promise<void> => {
  await live.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin', note: 'live account' });
  await live.doc(usagePath(uid)).set({ calls: 3 });
  await backup.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin', note: 'backup account' });
  await backup.doc(usagePath(uid)).set({ calls: 99 });
};

const fixture = async (uid: string): Promise<void> => {
  await seedAccount(uid);
  await backup.doc(learnerPath(uid)).set({ name: 'backup profile' });
  await live.doc(learnerPath(uid)).set({ name: 'live profile' });
  await seed(backup, uid, backupDocs());
  await seed(live, uid, liveDocs());
};

const outsideTree = async (uid: string) => [(await live.doc(accountPath(uid)).get()).data(), (await live.doc(usagePath(uid)).get()).data()];

describe('restore tool on the emulator', () => {
  test('a second database merges into (default) by the rules of the table', async () => {
    const uid = 'restore-merge';
    await fixture(uid);
    const before = await learnerDocs(live, uid);
    const outsideBefore = await outsideTree(uid);
    const result = await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const after = await learnerDocs(live, uid);
    expect(result.refusal).toBeNull();
    expect(result.written).toBe(8);
    expect(after['progress/L01']).toMatchObject({ items: { a: entry(20, 2), b: entry(15, 3), c: entry(7, 1) } });
    expect(after['reviewLog/2026-11-03']).toMatchObject({ r: { x: { t: 1, o: 'correct' }, y: { t: 2, o: 'typo' } } });
    expect(after['stats/2026-11']).toMatchObject({
      activeDays: ['2026-11-03', '2026-11-04', '2026-11-20'],
      days: { '03': day(5), '04': day(1), '20': day(3) },
    });
    expect(after['stats/summary']).toEqual(before['stats/summary']);
    expect(after['removed/L01']).toMatchObject({ items: { a: 100, b: 60 } });
    expect(after['words/2026-11']).toMatchObject({
      words: { kept: word('live'), back: word('back') },
      items: { kept: entry(9, 9), back: entry(2, 2) },
      explanations: { back: 'explained' },
    });
    expect(after['lessons/L01']).toMatchObject({ title: 'Live lesson', explanations: { items: { a: 'live a', b: 'backup b' } } });
    expect(after['lessons/L02']).toMatchObject({ title: 'Only in backup' });
    expect(await outsideTree(uid)).toEqual(outsideBefore);
  });

  test.each(['lessons/L01', 'lessons/L02', 'progress/L01', 'removed/L01', 'words/2026-11'])('%s gets a server updatedAt', async (path) => {
    const uid = `restore-stamp-${path.replace('/', '-')}`;
    await fixture(uid);
    await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const updatedAt = (await learnerDocs(live, uid))[path]?.updatedAt;
    expect(updatedAt).toBeInstanceOf(Timestamp);
    expect((updatedAt as Timestamp).toMillis()).toBeGreaterThan(SEEDED.toMillis());
  });

  test('stats months, review log days and sources get no updatedAt', async () => {
    const uid = 'restore-no-stamp';
    await fixture(uid);
    await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const after = await learnerDocs(live, uid);
    for (const path of ['stats/2026-11', 'reviewLog/2026-11-03', 'sources/a']) expect(after[path]).not.toHaveProperty('updatedAt');
  });

  test('reports and the profile stay as they were', async () => {
    const uid = 'restore-untouched';
    await fixture(uid);
    const before = await learnerDocs(live, uid);
    await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const after = await learnerDocs(live, uid);
    expect(after['reports/r1']).toEqual(before['reports/r1']);
    expect(after['reports/r1']).toEqual({ text: 'live report' });
    expect((await live.doc(learnerPath(uid)).get()).data()).toEqual({ name: 'live profile' });
  });

  test('a missing live source stays absent and an existing source keeps its sync, lease and batch', async () => {
    const uid = 'restore-sources';
    await fixture(uid);
    await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const after = await learnerDocs(live, uid);
    expect(after['sources/gone']).toBeUndefined();
    expect(after['sources/a']).toEqual({
      sync: { state: 'live' },
      lease: { runId: 'live-run', at: 2 },
      batch: { id: 'live-batch' },
      sections: { s1: { hash: 'live 1' }, s2: { hash: 'backup 2' } },
    });
  });

  test('a section state whose id another live source holds is not added', async () => {
    const uid = 'restore-held';
    await fixture(uid);
    await seed(live, uid, { 'sources/b': { sections: { s2: { hash: 'other holder' } } } });
    const { balance } = await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    expect(balance.sources.heldElsewhere).toBe(1);
    expect((await learnerDocs(live, uid))['sources/a']?.sections).toEqual({ s1: { hash: 'live 1' } });
  });

  test('a dry run writes nothing and returns the balance of the write run', async () => {
    const dryUid = 'restore-dry';
    const writeUid = 'restore-dry-twin';
    await fixture(dryUid);
    await fixture(writeUid);
    const before = await learnerDocs(live, dryUid);
    const dry = await runRestore(live, backup, { uid: dryUid, from: RESTORE_ID, dryRun: true });
    const written = await runRestore(live, backup, { uid: writeUid, from: RESTORE_ID, dryRun: false });
    expect(dry.written).toBe(0);
    expect(await learnerDocs(live, dryUid)).toEqual(before);
    expect(dry.balance).toEqual(written.balance);
    expect(written.balance.progress).toEqual({ added: 1, replaced: 1, keptDiffers: 1, same: 0, storedOnly: 0 });
  });

  test('a second run changes nothing', async () => {
    const uid = 'restore-twice';
    await fixture(uid);
    await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    const afterFirst = await learnerDocs(live, uid);
    const second = await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    expect(second.written).toBe(0);
    expect(await learnerDocs(live, uid)).toEqual(afterFirst);
  });

  test('an absent live learners/{uid} is refused and nothing is written', async () => {
    const uid = 'restore-deleted';
    await seedAccount(uid);
    await seed(backup, uid, backupDocs());
    const result = await runRestore(live, backup, { uid, from: RESTORE_ID, dryRun: false });
    expect(result.refusal).toContain('no live document');
    expect(result.written).toBe(0);
    expect(await learnerDocs(live, uid)).toEqual({});
  });

  test("from '(default)' is refused and nothing is written", async () => {
    const uid = 'restore-default';
    await fixture(uid);
    const before = await learnerDocs(live, uid);
    const result = await runRestore(live, live, { uid, from: '(default)', dryRun: false });
    expect(result.refusal).toContain('(default)');
    expect(result.written).toBe(0);
    expect(await learnerDocs(live, uid)).toEqual(before);
  });
});
