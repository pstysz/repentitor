import { readFileSync } from 'node:fs';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { readSeedLessons, seedContent } from './seed-content.ts';

const UID = 'seed-uid';

let app: App;
let db: Firestore;

const seedFile = (id: string): unknown => JSON.parse(readFileSync(new URL(`../seed/${id}.json`, import.meta.url), 'utf8'));

async function stored(id: string) {
  const { updatedAt, ...rest } = (await db.doc(`learners/${UID}/lessons/${id}`).get()).data() ?? {};
  return { updatedAt, rest };
}

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'seed-content');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection(`learners/${UID}/lessons`));
});

describe('seedContent on the emulator', () => {
  test('writes both lessons with a server updatedAt', async () => {
    expect(await seedContent(db, UID, readSeedLessons())).toEqual(['L01', 'H01']);
    for (const id of ['L01', 'H01']) {
      const { updatedAt, rest } = await stored(id);
      expect(rest).toEqual(seedFile(id));
      expect(updatedAt).toBeInstanceOf(Timestamp);
    }
  });

  test('a second run writes the same documents', async () => {
    await seedContent(db, UID, readSeedLessons());
    const first = [await stored('L01'), await stored('H01')];
    await seedContent(db, UID, readSeedLessons());
    expect([await stored('L01'), await stored('H01')].map((doc) => doc.rest)).toEqual(first.map((doc) => doc.rest));
    expect((await db.collection(`learners/${UID}/lessons`).get()).size).toBe(2);
  });

  test('a second run replaces an edited lesson', async () => {
    await seedContent(db, UID, readSeedLessons());
    await db.doc(`learners/${UID}/lessons/L01`).update({ title: 'edited', explanations: { items: { 'L01-c01': 'x' } } });
    await seedContent(db, UID, readSeedLessons());
    expect((await stored('L01')).rest).toEqual(seedFile('L01'));
  });

  test('writes no source document', async () => {
    await seedContent(db, UID, readSeedLessons());
    expect((await db.collection(`learners/${UID}/sources`).get()).empty).toBe(true);
  });
});
