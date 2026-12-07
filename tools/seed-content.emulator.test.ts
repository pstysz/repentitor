import { readFileSync } from 'node:fs';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { checkInventory, readSeedLessons, removeInventory, seedContent } from './seed-content.ts';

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

describe('inventory flags on the emulator', () => {
  const INVENTORY_UID = 'inventory-uid';
  const learner = `learners/${INVENTORY_UID}`;

  async function fixture(): Promise<void> {
    await seedContent(db, INVENTORY_UID, [readSeedLessons()[0] as Lesson]);
    await db.doc(`${learner}/progress/L01`).set({ schemaVersion: 1 });
    await db.doc(`${learner}/stats/summary`).set({ schemaVersion: 1 });
    await db.doc(`${learner}/reviewLog/2026-11-30`).set({ schemaVersion: 1 });
    await db.doc(`${learner}/reviewLog/2026-12-01`).set({ schemaVersion: 1 });
    await db.doc(`${learner}/stats/2026-11`).set({ schemaVersion: 1, days: { '30': { answered: 1 } }, activeDays: ['2026-11-30'] });
    await db.doc(`${learner}/stats/2026-12`).set({ schemaVersion: 1, days: { '01': { answered: 1 } }, activeDays: ['2026-12-01'] });
  }

  beforeEach(async () => {
    await db.recursiveDelete(db.doc(learner));
  });

  test('seeding L01 only writes lessons/L01', async () => {
    expect(await seedContent(db, INVENTORY_UID, [readSeedLessons()[0] as Lesson])).toEqual(['L01']);
    expect(await checkInventory(db, INVENTORY_UID)).toEqual(['lessons/L01']);
    expect((await db.collection(`${learner}/lessons`).get()).size).toBe(1);
  });

  test('check lists every fixture path before removal', async () => {
    await fixture();
    expect((await checkInventory(db, INVENTORY_UID)).sort()).toEqual(
      [
        'lessons/L01',
        'progress/L01',
        'stats/summary',
        'reviewLog/2026-11-30',
        'reviewLog/2026-12-01',
        'stats/2026-11.days',
        'stats/2026-11.activeDays',
        'stats/2026-12.days',
        'stats/2026-12.activeDays',
      ].sort(),
    );
  });

  test('removal across two days leaves a clean account and keeps the month documents', async () => {
    await fixture();
    await removeInventory(db, INVENTORY_UID);
    expect(await checkInventory(db, INVENTORY_UID)).toEqual([]);
    for (const month of ['2026-11', '2026-12']) {
      expect((await db.doc(`${learner}/stats/${month}`).get()).data()).toEqual({ schemaVersion: 1 });
    }
  });

  test('a skip-only day is cleaned', async () => {
    await db.doc(`${learner}/stats/2026-11`).set({ schemaVersion: 1, days: { '29': { skip: 1 } } });
    expect(await checkInventory(db, INVENTORY_UID)).toEqual(['stats/2026-11.days']);
    await removeInventory(db, INVENTORY_UID);
    expect(await checkInventory(db, INVENTORY_UID)).toEqual([]);
  });

  test('a rerun on a clean account resolves', async () => {
    await removeInventory(db, INVENTORY_UID);
    await expect(removeInventory(db, INVENTORY_UID)).resolves.toBeUndefined();
    expect(await checkInventory(db, INVENTORY_UID)).toEqual([]);
  });

  test('the profile document survives', async () => {
    await db.doc(learner).set({ schemaVersion: 1, name: 'kept' });
    await fixture();
    await removeInventory(db, INVENTORY_UID);
    expect((await db.doc(learner).get()).data()).toEqual({ schemaVersion: 1, name: 'kept' });
  });
});
