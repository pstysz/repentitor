import { readFileSync } from 'node:fs';
import { accountPath, docLinkPath, learnerPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldPath, FieldValue, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runImport } from './run.ts';
import { type SeedInput, seedInput } from './seed.ts';

const json = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const fixture = json('legacy-export.json');
const { doc } = json('doc-flatten.json') as { doc: Record<string, unknown> };
const meta = json('doc-meta.json') as Record<string, unknown>;

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'import-legacy');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

const seedAccount = async (uid: string): Promise<void> => {
  await db.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin', reminders: { on: false, time: '18:00', days: [] }, pushTokens: [] });
};

const learnerDocs = async (uid: string): Promise<Record<string, Record<string, unknown>>> => {
  const collections = await db.doc(learnerPath(uid)).listCollections();
  const snapshots = await Promise.all(collections.map((collection) => collection.get()));
  return Object.fromEntries(snapshots.flatMap(({ docs }) => docs.map((doc) => [doc.ref.path, doc.data()])));
};

const none = { added: 0, replaced: 0, keptDiffers: 0, same: 0, storedOnly: 0 };

const firstRunBalance = {
  lessons: { added: 2, kept: 0, keptDiffers: 0, explanationsAdded: 0 },
  progress: { ...none, added: 6 },
  reviewLog: { ...none, added: 10 },
  stats: { ...none, added: 5 },
};

const withoutUpdatedAt = (docs: Record<string, Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(docs).map(([path, { updatedAt: _updatedAt, ...rest }]) => [path, rest]));

describe('legacy import on the emulator', () => {
  test('two runs on the fixture write the same documents apart from updatedAt', async () => {
    const uid = 'import-twice';
    await seedAccount(uid);
    const first = await runImport(db, { uid, data: fixture, dryRun: false });
    const afterFirst = await learnerDocs(uid);
    const second = await runImport(db, { uid, data: fixture, dryRun: false });
    const afterSecond = await learnerDocs(uid);
    expect(first.report.failures).toEqual({});
    expect(first.report.merge).toEqual(firstRunBalance);
    expect(second.report.merge).toEqual({
      lessons: { added: 0, kept: 2, keptDiffers: 0, explanationsAdded: 0 },
      progress: { ...none, same: 6 },
      reviewLog: { ...none, same: 10 },
      stats: { ...none, same: 5 },
    });
    expect(first.written).toBe(11);
    expect(second.written).toBe(11);
    expect(Object.keys(afterFirst)).toHaveLength(11);
    expect(withoutUpdatedAt(afterSecond)).toEqual(withoutUpdatedAt(afterFirst));
    for (const [path, data] of Object.entries(afterSecond)) {
      if (path.includes('/lessons/') || path.includes('/progress/')) expect(data.updatedAt).toBeInstanceOf(Timestamp);
    }
  });

  test('a second run keeps the data the app wrote after the first run', async () => {
    const uid = 'import-merge';
    const learner = learnerPath(uid);
    await seedAccount(uid);
    await runImport(db, { uid, data: fixture, dryRun: false });
    const progress = (await db.doc(`${learner}/progress/L01`).get()).data();
    const appState = { ...progress?.items['L01-v01'], lastReviewAt: 1795000000000, reps: 5 };
    const appRecord = { k: 'L01:L01-v01', t: 1792540000000, g: 3, o: 'correct', ms: 4000, fix: null };
    const appDay = { n: 3, ok: 3, typo: 0, wrong: 0, hint: 0, ms: 30000, skip: 0, cat: { vocab: { n: 3, ok: 3 } }, buckets: [0, 1, 2, 1, 0, 0, 0] };
    await db.doc(`${learner}/progress/L01`).update(new FieldPath('items', 'L01-v01'), appState);
    await db.doc(`${learner}/reviewLog/2026-10-21`).update(new FieldPath('r', 'L01:L01-v01@1792540000000'), appRecord);
    await db.doc(`${learner}/stats/2026-11`).update(new FieldPath('days', '20'), appDay, 'activeDays', FieldValue.arrayUnion('2026-11-20'));
    const afterApp = await learnerDocs(uid);
    const second = await runImport(db, { uid, data: fixture, dryRun: false });
    const afterSecond = await learnerDocs(uid);
    expect(second.report.failures).toEqual({});
    expect(afterSecond[`${learner}/progress/L01`]).toMatchObject({ items: { 'L01-v01': appState } });
    expect(afterSecond[`${learner}/reviewLog/2026-10-21`]).toMatchObject({ r: { 'L01:L01-v01@1792540000000': appRecord } });
    expect(afterSecond[`${learner}/stats/2026-11`]).toMatchObject({
      activeDays: ['2026-11-03', '2026-11-05', '2026-11-20'],
      days: { '20': appDay },
    });
    expect(withoutUpdatedAt(afterSecond)).toEqual(withoutUpdatedAt(afterApp));
  });

  test('a dry run counts a changed import entry on a tie as keptDiffers and an app entry as storedOnly', async () => {
    const uid = 'import-balance';
    const learner = learnerPath(uid);
    await seedAccount(uid);
    await runImport(db, { uid, data: fixture, dryRun: false });
    const progress = (await db.doc(`${learner}/progress/L01`).get()).data();
    await db
      .doc(`${learner}/progress/L01`)
      .update(new FieldPath('items', 'L01-app01'), { ...progress?.items['L01-v01'], lastReviewAt: 1795000000000 });
    const changed = structuredClone(fixture) as { srs: Record<string, { right: number }> };
    const entry = changed.srs['H01:H01-v01'];
    if (entry === undefined) throw new Error('missing fixture entry');
    entry.right = 1;
    const { report, written } = await runImport(db, { uid, data: changed, dryRun: true });
    expect(written).toBe(0);
    expect(report.merge?.progress).toEqual({ ...none, keptDiffers: 1, same: 5, storedOnly: 1 });
  });

  test('a stored lesson keeps its content and gets its missing explanations', async () => {
    const uid = 'import-lesson';
    const lessonPath = `${learnerPath(uid)}/lessons/L01`;
    await seedAccount(uid);
    await runImport(db, { uid, data: fixture, dryRun: false });
    const imported = (await db.doc(lessonPath).get()).data();
    await db.doc(lessonPath).update('title', 'Lesson 1, edited', new FieldPath('explanations', 'items', 'L01-c01'), FieldValue.delete());
    await runImport(db, { uid, data: fixture, dryRun: false });
    expect((await db.doc(lessonPath).get()).data()).toMatchObject({
      title: 'Lesson 1, edited',
      topic: imported?.topic,
      explanations: imported?.explanations,
    });
  });

  test('a merged document outside its store schema is a failure and nothing is written', async () => {
    const uid = 'import-merge-failure';
    const statsPath = `${learnerPath(uid)}/stats/2026-10`;
    await seedAccount(uid);
    await db.doc(statsPath).set({ schemaVersion: 1, stray: true });
    const { report, written } = await runImport(db, { uid, data: fixture, dryRun: false });
    expect(report.failures).toEqual({ 'stats: unrecognized_keys': 1 });
    expect(written).toBe(0);
    expect(Object.keys(await learnerDocs(uid))).toEqual([statsPath]);
  });

  test('a dry run reports a merged document outside its store schema and writes nothing', async () => {
    const uid = 'import-merge-failure-dry-run';
    const statsPath = `${learnerPath(uid)}/stats/2026-10`;
    await seedAccount(uid);
    await db.doc(statsPath).set({ schemaVersion: 1, stray: true });
    const { report, written } = await runImport(db, { uid, data: fixture, dryRun: true });
    expect(report.failures).toEqual({ 'stats: unrecognized_keys': 1 });
    expect(written).toBe(0);
    expect(await learnerDocs(uid)).toEqual({ [statsPath]: { schemaVersion: 1, stray: true } });
  });

  test('a dry run writes nothing', async () => {
    const uid = 'import-dry-run';
    await seedAccount(uid);
    const { report, written } = await runImport(db, { uid, data: fixture, dryRun: true });
    expect(report.counts).toEqual({ lessons: 2, progress: 2, reviewLog: 5, stats: 2 });
    expect(report.merge).toEqual(firstRunBalance);
    expect(written).toBe(0);
    expect(await learnerDocs(uid)).toEqual({});
  });

  test('a write run with a failure writes nothing', async () => {
    const uid = 'import-failure';
    await seedAccount(uid);
    const data = { ...(fixture as Record<string, unknown>), days: { 'not-a-day': {} } };
    const { report, written } = await runImport(db, { uid, data, dryRun: false });
    expect(report.failures).toEqual({ 'stats: not a day key': 1 });
    expect(written).toBe(0);
    expect(await learnerDocs(uid)).toEqual({});
  });

  test('stops without an account document', async () => {
    await expect(runImport(db, { uid: 'import-no-account', data: fixture, dryRun: true })).rejects.toThrow(
      'accounts/import-no-account: no account document',
    );
  });
});

const sourceFor = (docId: string): Promise<SeedInput> => seedInput({ ...structuredClone(doc), documentId: docId }, { ...meta, id: docId });

const synced = (lastResult = 'ok'): Record<string, unknown> => ({
  ...structuredClone(fixture as Record<string, unknown>),
  student: { name: 'Synthetic learner', sync: { lastSyncAt: '2026-11-20T09:00:00.000Z', lastResult } },
});

const seededSections = { L01: { hash: 'ea7cfd12c8f941e5' }, H01: { hash: '3fb1af3d232d3224' } };

const storedSource = async (uid: string, source: SeedInput) => (await db.doc(sourcePath(uid, source.key)).get()).data();

const storedDocLink = async (source: SeedInput) => (await db.doc(docLinkPath(source.key)).get()).data();

describe('Doc source seed on the emulator', () => {
  test('a write run on a settled Doc writes the seeded source with sections only', async () => {
    const uid = 'seed-write';
    const source = await sourceFor('import-seed-write');
    await seedAccount(uid);
    const { report, written } = await runImport(db, { uid, data: synced(), dryRun: false, source });
    expect(report.failures).toEqual({});
    expect(written).toBe(11);
    expect(report.source).toMatchObject({ condition: { holds: true }, refusal: null, written: true });
    expect(await storedSource(uid, source)).toEqual({ sections: seededSections });
    expect(await storedDocLink(source)).toBeUndefined();
  });

  test('a Doc section without an export lesson is stored as an empty state', async () => {
    const uid = 'seed-without-hash';
    const source = await sourceFor('import-seed-without-hash');
    const data = synced() as { lessons: { id: string }[]; srs: Record<string, unknown>; hard: Record<string, unknown> };
    data.lessons = data.lessons.filter(({ id }) => id !== 'H01');
    data.srs = Object.fromEntries(Object.entries(data.srs).filter(([entry]) => !entry.startsWith('H01:')));
    data.hard = Object.fromEntries(Object.entries(data.hard).filter(([entry]) => !entry.startsWith('H01:')));
    await seedAccount(uid);
    const { report } = await runImport(db, { uid, data, dryRun: false, source });
    expect(report.failures).toEqual({});
    expect(report.source?.withoutHash).toEqual(['H01']);
    expect(await storedSource(uid, source)).toEqual({ sections: { L01: seededSections.L01, H01: {} } });
  });

  test('a write run on an unsettled Doc writes no document', async () => {
    const uid = 'seed-unsettled';
    const source = await sourceFor('import-seed-unsettled');
    await seedAccount(uid);
    const { report, written } = await runImport(db, { uid, data: synced('error'), dryRun: false, source });
    expect(written).toBe(0);
    expect(report.source).toMatchObject({ condition: { holds: false, lastResult: 'error' }, written: false });
    expect(await learnerDocs(uid)).toEqual({});
    expect(await storedDocLink(source)).toBeUndefined();
  });

  test.each([
    {
      name: 'a source with a Doc link',
      slug: 'linked',
      store: (uid: string, source: SeedInput) => db.doc(sourcePath(uid, source.key)).set({ sections: {}, docId: source.docId }),
      reason: 'the source holds docId',
    },
    {
      name: 'an existing docLinks entry',
      slug: 'doc-link',
      store: (uid: string, source: SeedInput) =>
        db.doc(docLinkPath(source.key)).set({ uid, sourceId: source.key, createdAt: Timestamp.fromMillis(1795000000000) }),
      reason: 'a Doc link entry exists',
    },
    {
      name: 'another source of the account',
      slug: 'other-source',
      store: (uid: string) => db.doc(sourcePath(uid, 'other-source')).set({ sections: {} }),
      reason: 'another source, other-source',
    },
  ])('a write run refuses $name and leaves the stored documents as they were', async ({ slug, store, reason }) => {
    const uid = `seed-refuse-${slug}`;
    const source = await sourceFor(`import-seed-refuse-${slug}`);
    await seedAccount(uid);
    await store(uid, source);
    const before = await learnerDocs(uid);
    const linkBefore = await storedDocLink(source);
    const { report, written } = await runImport(db, { uid, data: synced(), dryRun: false, source });
    expect(written).toBe(0);
    expect(report.source?.refusal).toContain(reason);
    expect(report.source?.written).toBe(false);
    expect(await learnerDocs(uid)).toEqual(before);
    expect(await storedDocLink(source)).toEqual(linkBefore);
  });

  test('a second write run keeps a changed stored hash and re-adds a deleted section state', async () => {
    const uid = 'seed-rerun';
    const source = await sourceFor('import-seed-rerun');
    await seedAccount(uid);
    await runImport(db, { uid, data: synced(), dryRun: false, source });
    await db
      .doc(sourcePath(uid, source.key))
      .update(new FieldPath('sections', 'L01', 'hash'), '0123456789abcdef', new FieldPath('sections', 'H01'), FieldValue.delete());
    const { report, written } = await runImport(db, { uid, data: synced(), dryRun: false, source });
    expect(report.source).toMatchObject({ refusal: null, written: true });
    expect(written).toBe(11);
    expect(await storedSource(uid, source)).toEqual({ sections: { L01: { hash: '0123456789abcdef' }, H01: seededSections.H01 } });
  });

  test('a dry run on an unsettled Doc reports the seed and writes nothing', async () => {
    const uid = 'seed-dry-run';
    const source = await sourceFor('import-seed-dry-run');
    const other = sourcePath(uid, 'other-source');
    await seedAccount(uid);
    await db.doc(other).set({ sections: {} });
    const { report, written } = await runImport(db, { uid, data: synced('error'), dryRun: true, source });
    expect(written).toBe(0);
    expect(report.merge).toEqual(firstRunBalance);
    expect(report.source).toEqual({
      key: docLinkPath(source.key),
      condition: { holds: false, modifiedTime: '2026-11-20T08:00:00.000Z', lastSyncAt: '2026-11-20T09:00:00.000Z', lastResult: 'error' },
      states: seededSections,
      withoutHash: [],
      refusal: expect.stringContaining('another source, other-source'),
      written: false,
    });
    expect(await learnerDocs(uid)).toEqual({ [other]: { sections: {} } });
    expect(await storedDocLink(source)).toBeUndefined();
  });

  test('a write run with a mapping failure reports the seed and writes nothing', async () => {
    const uid = 'seed-mapping-failure';
    const source = await sourceFor('import-seed-mapping-failure');
    await seedAccount(uid);
    const { report, written } = await runImport(db, { uid, data: { ...synced(), days: { 'not-a-day': {} } }, dryRun: false, source });
    expect(report.failures).toEqual({ 'stats: not a day key': 1 });
    expect(written).toBe(0);
    expect(report.source).toMatchObject({ key: docLinkPath(source.key), condition: { holds: true }, refusal: null, written: false });
    expect(await learnerDocs(uid)).toEqual({});
  });

  test('a run without the source input writes no source', async () => {
    const uid = 'seed-none';
    await seedAccount(uid);
    const { report } = await runImport(db, { uid, data: synced(), dryRun: false });
    expect(report.source).toBeUndefined();
    expect(Object.keys(await learnerDocs(uid)).filter((path) => path.includes('/sources/'))).toEqual([]);
  });
});
