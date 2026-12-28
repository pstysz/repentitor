import { assertFails } from '@firebase/rules-unit-testing';
import {
  arrayUnion,
  collection,
  type DocumentData,
  deleteDoc,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import * as paths from '../../packages/core/src/store/paths.ts';
import { BERLIN, NOW, reviewState } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { other, anonymous, seed } = rulesEnv();

type Firestore = ReturnType<typeof other>;

type Row = {
  exports: (keyof typeof paths)[];
  path: string;
  data: DocumentData;
  base?: [string, DocumentData];
  create: (db: Firestore) => Promise<unknown>;
  update: (db: Firestore) => Promise<unknown>;
};

const learner = paths.learnerPath(OWNER);
const state = reviewState(10);
const stamp = { schemaVersion: 1, updatedAt: serverTimestamp() };
const settings = { timezone: BERLIN, reminders: { on: true, time: '18:30', days: [1, 3, 5] }, pushTokens: [] };
const profile = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['travel', 'music'] };
const report = {
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'answer-rejected',
  comment: 'My answer is also right.',
  userAnswer: 'went',
  verdict: 'wrong',
  snapshot: { answer: 'has gone', accept: [] },
  createdAt: serverTimestamp(),
  status: 'open',
};
const record = { k: 'L01:L01-c01', t: NOW, g: 3, o: 'correct', ms: 2100, fix: null };
const word = { native: 'kot', en: 'cat', example: 'The cat sleeps.', note: '', accept: [], at: NOW };

const fileNext = (db: Firestore) => {
  const batch = writeBatch(db);
  batch.update(doc(db, learner), { openReports: 2, reportSeq: 2 });
  batch.set(doc(db, paths.reportPath(OWNER, 2)), report);
  return batch.commit();
};

const functionOnly = (exports: Row['exports'], path: string): Row => ({
  exports,
  path,
  data: { a: 1 },
  create: (db) => setDoc(doc(db, path), { a: 1 }),
  update: (db) => updateDoc(doc(db, path), 'a', 2),
});

const account = paths.accountPath(OWNER);
const progress = paths.progressPath(OWNER, 'L01');
const removed = paths.removedPath(OWNER, 'L01');
const words = paths.wordPagePath(OWNER, '2026-11');
const stats = paths.statsMonthPath(OWNER, '2026-11');
const reviewLog = paths.reviewLogPath(OWNER, '2026-11-18');

const ROWS: Record<string, Row> = {
  accounts: {
    exports: ['accountPath'],
    path: account,
    data: settings,
    create: (db) => setDoc(doc(db, account), settings),
    update: (db) => updateDoc(doc(db, account), 'uiLanguage', 'en'),
  },
  learners: {
    exports: ['learnerPath'],
    path: learner,
    data: { ...profile, openReports: 0, reportSeq: 0 },
    create: (db) => setDoc(doc(db, learner), { ...profile, openReports: 0, reportSeq: 0 }),
    update: (db) => updateDoc(doc(db, learner), 'displayName', 'Eve'),
  },
  'learners/sources': functionOnly(['sourcePath'], paths.sourcePath(OWNER, 's1')),
  'learners/lessons': functionOnly(['lessonPath'], paths.lessonPath(OWNER, 'L01')),
  'learners/reports': {
    exports: ['reportPath'],
    path: paths.reportPath(OWNER, 1),
    data: report,
    base: [learner, { ...profile, openReports: 1, reportSeq: 1 }],
    create: fileNext,
    update: (db) => updateDoc(doc(db, paths.reportPath(OWNER, 1)), 'comment', 'Changed my mind.'),
  },
  'learners/progress': {
    exports: ['progressPath'],
    path: progress,
    data: { ...stamp, items: { 'L01-c01': state } },
    create: (db) => setDoc(doc(db, progress), { ...stamp, items: { 'L01-c01': state } }),
    update: (db) => updateDoc(doc(db, progress), new FieldPath('exercises', 'L01-e01'), state, 'updatedAt', serverTimestamp()),
  },
  'learners/removed': {
    exports: ['removedPath'],
    path: removed,
    data: { ...stamp, items: { 'L01-c01': state } },
    create: (db) => setDoc(doc(db, removed), { ...stamp, items: { 'L01-c01': state } }),
    update: (db) => updateDoc(doc(db, removed), new FieldPath('exercises', 'L01-e01'), state, 'updatedAt', serverTimestamp()),
  },
  'learners/words': {
    exports: ['wordPagePath'],
    path: words,
    data: { ...stamp, words: { w1: word }, items: { w1: state } },
    create: (db) => setDoc(doc(db, words), { ...stamp, words: { w1: word } }),
    update: (db) => updateDoc(doc(db, words), new FieldPath('words', 'w3'), word, 'updatedAt', serverTimestamp()),
  },
  'learners/stats': {
    exports: ['statsMonthPath', 'statsSummaryPath'],
    path: stats,
    data: { schemaVersion: 1, activeDays: ['2026-11-15'], days: { '15': { n: 3, ok: 2 } } },
    create: (db) => setDoc(doc(db, stats), { schemaVersion: 1, activeDays: ['2026-11-16'] }),
    update: (db) => updateDoc(doc(db, stats), 'activeDays', arrayUnion('2026-11-16')),
  },
  'learners/reviewLog': {
    exports: ['reviewLogPath'],
    path: reviewLog,
    data: { schemaVersion: 1, r: { a1: record } },
    create: (db) => setDoc(doc(db, reviewLog), { schemaVersion: 1, r: { a1: record } }),
    update: (db) => updateDoc(doc(db, reviewLog), new FieldPath('r', 'a3'), record),
  },
  usage: functionOnly(['usagePath'], paths.usagePath(OWNER)),
  'usage/months': functionOnly(['usageMonthPath'], paths.usageMonthPath(OWNER, '2026-11')),
  docLinks: functionOnly(['docLinkPath'], paths.docLinkPath('0123456789abcdef'.repeat(4))),
  grants: functionOnly(['grantPath'], paths.grantPath(OWNER)),
  platform: functionOnly(['platformConfigPath', 'platformUsagePath', 'platformHealthPath'], paths.platformUsagePath()),
  'platform/usage/months': functionOnly(['platformUsageMonthPath'], paths.platformUsageMonthPath('2026-11')),
  'platform/stats/days': functionOnly(['platformDayPath'], paths.platformDayPath('2026-11-18')),
  'platform/health/hours': functionOnly(['platformHealthHoursPath', 'platformHealthHourPath'], paths.platformHealthHourPath('2026-11-18T10')),
  'platform/admin/reports': functionOnly(['adminReportPath'], paths.adminReportPath(OWNER, 'r1')),
  'platform/admin/syncFailures': functionOnly(['syncFailurePath'], paths.syncFailurePath(OWNER)),
  auditLog: functionOnly(['auditLogPath'], paths.auditLogPath('x1')),
};

const ACTORS: [string, () => Firestore][] = [
  ['an anonymous caller', anonymous],
  ['another learner', other],
];

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));

describe('isolation rules', () => {
  it('have a row for every path builder', () => {
    const covered = Object.values(ROWS).flatMap((row) => row.exports);
    expect(covered.toSorted()).toStrictEqual(Object.keys(paths).toSorted());
  });

  describe.each(Object.entries(ROWS))('%s', (_name, { path, data, base, create, update }) => {
    const seedBase = async () => {
      if (base) await seed(...base);
    };
    const seedAll = async () => {
      await seedBase();
      await seed(path, data);
    };

    describe.each(ACTORS)('%s', (_actor, db) => {
      it('is refused a get', async () => {
        await seedAll();
        await assertFails(getDoc(doc(db(), path)));
      });

      it('is refused a list', async () => {
        await seedAll();
        await assertFails(getDocs(collection(db(), parentOf(path))));
      });

      it('is refused a create', async () => {
        await seedBase();
        await assertFails(create(db()));
      });

      it('is refused an update', async () => {
        await seedAll();
        await assertFails(update(db()));
      });

      it('is refused a delete', async () => {
        await seedAll();
        await assertFails(deleteDoc(doc(db(), path)));
      });
    });
  });
});
