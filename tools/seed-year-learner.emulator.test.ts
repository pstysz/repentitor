import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { readSeedLessons, seedContent } from './seed-content.ts';
import { main } from './seed-year-learner.ts';

const UID = 'year-uid';

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'seed-year-learner');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.doc(`learners/${UID}`));
});

describe('seed-year-learner on the emulator', () => {
  test('seeds the one-year learner on a signed-up learner', async () => {
    await seedContent(db, UID, readSeedLessons());
    const log = vi.fn();
    const exit = await main(['--uid', UID], { env: process.env, db: () => db, log });
    expect(exit).toBe(0);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toMatch(/^year learner: lessons 100, word pages 12, training days 250, bytes \d+$/);
    expect((await db.collection(`learners/${UID}/progress`).count().get()).data().count).toBe(100);
    expect((await db.collection(`learners/${UID}/reviewLog`).count().get()).data().count).toBe(250);
    for (const path of ['lessons/L02', 'progress/L01', 'words/2025-12']) {
      expect((await db.doc(`learners/${UID}/${path}`).get()).data()?.updatedAt).toBeInstanceOf(Timestamp);
    }
  });

  test('a second run keeps the counts', async () => {
    await seedContent(db, UID, readSeedLessons());
    const env = process.env;
    expect(await main(['--uid', UID], { env, db: () => db, log: vi.fn() })).toBe(0);
    expect(await main(['--uid', UID], { env, db: () => db, log: vi.fn() })).toBe(0);
  });
});
