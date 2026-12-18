import { docLinkPath, sourcePath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { runLinkedAt } from './run.ts';

const LINKED = Timestamp.fromDate(new Date('2026-12-01T10:00:00+01:00'));
const OTHER = Timestamp.fromDate(new Date('2026-12-10T10:00:00+01:00'));

let app: App;
let db: Firestore;

const dataOf = async (path: string): Promise<Record<string, unknown> | undefined> => (await db.doc(path).get()).data();

const link = async (key: string, uid: string): Promise<void> => {
  await db.doc(docLinkPath(key)).set({ uid, sourceId: key, createdAt: LINKED });
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'linked-at');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('docLinks'));
});

afterAll(async () => {
  await deleteApp(app);
});

describe('runLinkedAt', () => {
  test('a source with a docId and no linkedAt gets createdAt of its docLinks entry and keeps its other fields', async () => {
    await link('a'.repeat(64), 'linked-at-1');
    const path = sourcePath('linked-at-1', 'a'.repeat(64));
    await db.doc(path).set({ docId: 'doc', sections: { L01: { hash: 'h' } }, sync: { title: 'Notes' } });
    const result = await runLinkedAt(db, { dryRun: false });
    expect(result).toStrictEqual({ added: 1, kept: 0, skipped: 0 });
    expect(await dataOf(path)).toStrictEqual({ docId: 'doc', sections: { L01: { hash: 'h' } }, sync: { title: 'Notes' }, linkedAt: LINKED });
  });

  test('a source that has linkedAt keeps it', async () => {
    await link('b'.repeat(64), 'linked-at-2');
    const path = sourcePath('linked-at-2', 'b'.repeat(64));
    await db.doc(path).set({ docId: 'doc', sections: {}, linkedAt: OTHER });
    const result = await runLinkedAt(db, { dryRun: false });
    expect(result).toStrictEqual({ added: 0, kept: 1, skipped: 0 });
    expect((await dataOf(path))?.linkedAt).toStrictEqual(OTHER);
  });

  test('an entry whose source is missing or has no docId writes nothing and is counted', async () => {
    await link('c'.repeat(64), 'linked-at-3');
    await link('d'.repeat(64), 'linked-at-4');
    const noDocId = sourcePath('linked-at-4', 'd'.repeat(64));
    await db.doc(noDocId).set({ sections: {} });
    const result = await runLinkedAt(db, { dryRun: false });
    expect(result).toStrictEqual({ added: 0, kept: 0, skipped: 2 });
    expect((await db.doc(sourcePath('linked-at-3', 'c'.repeat(64))).get()).exists).toBe(false);
    expect(await dataOf(noDocId)).toStrictEqual({ sections: {} });
  });

  test('a dry run reports the same counts and writes nothing', async () => {
    await link('e'.repeat(64), 'linked-at-5');
    await link('f'.repeat(64), 'linked-at-6');
    await link('1'.repeat(64), 'linked-at-7');
    const added = sourcePath('linked-at-5', 'e'.repeat(64));
    await db.doc(added).set({ docId: 'doc', sections: {} });
    await db.doc(sourcePath('linked-at-6', 'f'.repeat(64))).set({ docId: 'doc', sections: {}, linkedAt: OTHER });
    const dry = await runLinkedAt(db, { dryRun: true });
    expect(dry).toStrictEqual({ added: 1, kept: 1, skipped: 1 });
    expect(await dataOf(added)).toStrictEqual({ docId: 'doc', sections: {} });
    expect(await runLinkedAt(db, { dryRun: false })).toStrictEqual(dry);
  });

  test('a second run adds nothing', async () => {
    await link('2'.repeat(64), 'linked-at-8');
    await db.doc(sourcePath('linked-at-8', '2'.repeat(64))).set({ docId: 'doc', sections: {} });
    expect(await runLinkedAt(db, { dryRun: false })).toStrictEqual({ added: 1, kept: 0, skipped: 0 });
    expect(await runLinkedAt(db, { dryRun: false })).toStrictEqual({ added: 0, kept: 1, skipped: 0 });
  });
});
