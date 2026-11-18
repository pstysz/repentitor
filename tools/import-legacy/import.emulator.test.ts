import { readFileSync } from 'node:fs';
import { accountPath, learnerPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runImport } from './run.ts';

const fixture: unknown = JSON.parse(readFileSync(new URL('../../seed/legacy-export.json', import.meta.url), 'utf8'));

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

const withoutUpdatedAt = (docs: Record<string, Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(docs).map(([path, { updatedAt: _updatedAt, ...rest }]) => [path, rest]));

describe('legacy import on the emulator', () => {
  test('two runs on the fixture write the same documents apart from updatedAt', async () => {
    const uid = 'import-twice';
    await seedAccount(uid);
    const first = await runImport(db, { uid, data: fixture, dryRun: false });
    const afterFirst = await learnerDocs(uid);
    await db.doc(`${learnerPath(uid)}/stats/2026-10`).update({ stray: true });
    const second = await runImport(db, { uid, data: fixture, dryRun: false });
    const afterSecond = await learnerDocs(uid);
    expect(first.report.failures).toEqual({});
    expect(first.written).toBe(11);
    expect(second.written).toBe(11);
    expect(Object.keys(afterFirst)).toHaveLength(11);
    expect(withoutUpdatedAt(afterSecond)).toEqual(withoutUpdatedAt(afterFirst));
    for (const [path, data] of Object.entries(afterSecond)) {
      if (path.includes('/lessons/') || path.includes('/progress/')) expect(data.updatedAt).toBeInstanceOf(Timestamp);
    }
  });

  test('a dry run writes nothing', async () => {
    const uid = 'import-dry-run';
    await seedAccount(uid);
    const { report, written } = await runImport(db, { uid, data: fixture, dryRun: true });
    expect(report.counts).toEqual({ lessons: 2, progress: 2, reviewLog: 5, stats: 2 });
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
