import { readFileSync } from 'node:fs';
import { accountPath, learnerPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldPath, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runImport } from './run.ts';
import { readStored, verifyExport } from './verify.ts';

const json = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const fixture = json('legacy-export.json');

let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'import-legacy-verify');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

const imported = async (uid: string): Promise<string> => {
  await db.doc(accountPath(uid)).set({ timezone: 'Europe/Berlin', reminders: { on: false, time: '18:00', days: [] }, pushTokens: [] });
  const { report } = await runImport(db, { uid, data: fixture, dryRun: false });
  expect(report.failures).toEqual({});
  return learnerPath(uid);
};

const learnerDocs = async (uid: string): Promise<Record<string, Record<string, unknown>>> => {
  const collections = await db.doc(learnerPath(uid)).listCollections();
  const snapshots = await Promise.all(collections.map((collection) => collection.get()));
  return Object.fromEntries(snapshots.flatMap(({ docs }) => docs.map((doc) => [doc.ref.path, doc.data()])));
};

const verify = async (uid: string): Promise<string[]> => verifyExport(fixture, await readStored(db, uid));

const faults: readonly { readonly name: string; readonly seed: (learner: string) => Promise<unknown>; readonly line: RegExp }[] = [
  {
    name: 'a changed dueAt',
    seed: (learner) => db.doc(`${learner}/progress/L01`).update(new FieldPath('items', 'L01-v01', 'dueAt'), 1794301200001),
    line: /^L01:L01-v01 dueAt: export 1794301200000, stored 1794301200001$/,
  },
  {
    name: 'a removed hard flag',
    seed: (learner) => db.doc(`${learner}/progress/L01`).update(new FieldPath('items', 'L01-c01', 'hard'), null),
    line: /^L01:L01-c01 hard: export "hard", stored null$/,
  },
  {
    name: 'a changed n of a stored legacy day',
    seed: (learner) => db.doc(`${learner}/stats/2026-11`).update(new FieldPath('days', '03', 'n'), 3),
    line: /^2026-11-03 n: export 2, stored 3$/,
  },
  {
    name: 'changed buckets of a stored legacy day',
    seed: (learner) => db.doc(`${learner}/stats/2026-11`).update(new FieldPath('days', '03', 'buckets'), [0, 2, 1, 1, 0, 0, 1]),
    line: /^2026-11-03 buckets: export \[1,2,1,1,0,0,0\], stored \[0,2,1,1,0,0,1\]$/,
  },
  {
    name: 'a rebuilt day without approx',
    seed: async (learner) => {
      const day = Object.keys((await db.doc(`${learner}/stats/2026-10`).get()).get('days'))[0] ?? '';
      await db.doc(`${learner}/stats/2026-10`).update(new FieldPath('days', day, 'approx'), FieldValue.delete());
    },
    line: /^2026-10-\d\d approx: export true, stored missing$/,
  },
  {
    name: 'a deleted lesson document',
    seed: (learner) => db.doc(`${learner}/lessons/H01`).delete(),
    line: /^count lessons: export 2, stored 1$/,
  },
  {
    name: 'an extra stored progress entry',
    seed: async (learner) => {
      const entry = (await db.doc(`${learner}/progress/L01`).get()).get(new FieldPath('items', 'L01-v01'));
      await db.doc(`${learner}/progress/L01`).update(new FieldPath('items', 'L01-app01'), entry);
    },
    line: /^count progress: export 6, stored 7$/,
  },
  {
    name: 'a deleted review log record',
    seed: async (learner) => {
      const { docs } = await db.collection(`${learner}/reviewLog`).get();
      const doc = docs[0];
      if (doc === undefined) throw new Error('no review log day');
      const reviewId = Object.keys(doc.get('r'))[0] ?? '';
      await doc.ref.update(new FieldPath('r', reviewId), FieldValue.delete());
    },
    line: /^count reviewLog: export 10, stored 9$/,
  },
];

describe('legacy import verify on the emulator', () => {
  test('a correct import of the fixture gives no differences and verify writes nothing', async () => {
    const uid = 'verify-correct';
    await imported(uid);
    const before = await learnerDocs(uid);
    expect(await verify(uid)).toEqual([]);
    expect(await learnerDocs(uid)).toEqual(before);
  });

  test('an account with no import reports differences', async () => {
    const lines = await verify('verify-no-import');
    expect(lines).toContain('count lessons: export 2, stored 0');
    expect(lines).toContain('L01:L01-v01 state: export present, stored missing');
    expect(await learnerDocs('verify-no-import')).toEqual({});
  });

  test.each(faults)('$name gives exactly one difference', async ({ name, seed, line }) => {
    const uid = `verify-${name.replaceAll(' ', '-')}`;
    await seed(await imported(uid));
    const lines = await verify(uid);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(line);
  });
});
