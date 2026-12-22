import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  type DocumentData,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { describe, it } from 'vitest';
import { INTEREST_CAP, INTEREST_MAX, NATIVE_LANGUAGE_MAX } from '../../packages/core/src/store/learner.ts';
import { learnerPath, reportPath } from '../../packages/core/src/store/paths.ts';
import { REPORT_TEXT_MAX } from '../../packages/core/src/store/report.ts';
import { NOW } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const learner = learnerPath(OWNER);
const list = `${learner}/reports`;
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
const { lessonId: _lessonId, ...unplaced } = report;
const ownWordReport = { ...unplaced, key: 'own:w1', kind: 'word', targetId: 'w1', pageId: '2026-11-2' };

const seeded = (openReports = 0, reportSeq = 0) => seed(learner, { ...profile, openReports, reportSeq });

type Filing = { counters?: DocumentData | null; reports?: [string, DocumentData][] };

const file = (
  db: ReturnType<typeof owner>,
  { counters = { openReports: 1, reportSeq: 1 }, reports = [[reportPath(OWNER, 1), report]] }: Filing = {},
) => {
  const batch = writeBatch(db);
  if (counters !== null) batch.update(doc(db, learner), counters);
  for (const [path, data] of reports) batch.set(doc(db, path), data);
  return batch.commit();
};

describe('report rules', () => {
  it('lets the owner raise both counters and create the report in one batch', async () => {
    await seeded();
    await assertSucceeds(file(owner()));
  });

  it('lets the owner file a report for a profile at the caps', async () => {
    const interests = Array.from({ length: INTEREST_CAP }, (_, index) => String(index).padEnd(INTEREST_MAX, 'x'));
    await seed(learner, { ...profile, nativeLanguage: 'a'.repeat(NATIVE_LANGUAGE_MAX), interests, openReports: 0, reportSeq: 0 });
    await assertSucceeds(file(owner()));
  });

  it('lets the owner file an own word report with its page', async () => {
    await seeded();
    await assertSucceeds(file(owner(), { reports: [[reportPath(OWNER, 1), ownWordReport]] }));
  });

  it('rejects a raise without a report', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [] }));
  });

  it('rejects a report without a raise', async () => {
    await seeded();
    await assertFails(file(owner(), { counters: null }));
  });

  it('rejects report r0 at reportSeq 0 without a raise', async () => {
    await seeded();
    await assertFails(file(owner(), { counters: null, reports: [[`${list}/r0`, report]] }));
  });

  it('rejects a raise by 2', async () => {
    await seeded();
    await assertFails(file(owner(), { counters: { openReports: 2, reportSeq: 2 }, reports: [[reportPath(OWNER, 2), report]] }));
  });

  it('rejects a raise of only one counter', async () => {
    await seeded();
    await assertFails(file(owner(), { counters: { reportSeq: 1 } }));
    await assertFails(file(owner(), { counters: { openReports: 1 } }));
  });

  it('rejects a lowered openReports', async () => {
    await seeded(4, 7);
    await assertFails(file(owner(), { counters: { openReports: 3, reportSeq: 8 }, reports: [[reportPath(OWNER, 8), report]] }));
  });

  it('rejects a report id other than the new reportSeq', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 2), report]] }));
  });

  it('rejects two reports in one batch', async () => {
    await seeded();
    await assertFails(
      file(owner(), {
        reports: [
          [reportPath(OWNER, 1), report],
          [reportPath(OWNER, 2), report],
        ],
      }),
    );
  });

  it('lets the owner open a thirtieth report', async () => {
    await seeded(29, 32);
    await assertSucceeds(file(owner(), { counters: { openReports: 30, reportSeq: 33 }, reports: [[reportPath(OWNER, 33), report]] }));
  });

  it('rejects a thirty-first open report', async () => {
    await seeded(30, 33);
    await assertFails(file(owner(), { counters: { openReports: 31, reportSeq: 34 }, reports: [[reportPath(OWNER, 34), report]] }));
  });

  it('rejects a literal createdAt', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, createdAt: Timestamp.fromMillis(NOW) }]] }));
  });

  it('rejects a status other than open', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, status: 'limited' }]] }));
  });

  it('rejects a report with both lessonId and pageId', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, pageId: '2026-11' }]] }));
  });

  it('rejects a report with neither lessonId nor pageId', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), unplaced]] }));
  });

  it('rejects claudeVerdict on create', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, claudeVerdict: { ok: true } }]] }));
  });

  const capped = Object.keys(REPORT_TEXT_MAX) as (keyof typeof REPORT_TEXT_MAX)[];

  describe.each(capped)('the %s cap', (field) => {
    const base = field === 'pageId' ? ownWordReport : report;
    const filing = (value: string) => ({ reports: [[reportPath(OWNER, 1), { ...base, [field]: value }]] as [string, DocumentData][] });
    const letter = ['key', 'lessonId', 'pageId'].includes(field) ? 'x' : 'ą';

    it('lets the owner file a value at the cap', async () => {
      await seeded();
      await assertSucceeds(file(owner(), filing(letter.repeat(REPORT_TEXT_MAX[field]))));
    });

    it('rejects a value over the cap', async () => {
      await seeded();
      await assertFails(file(owner(), filing(letter.repeat(REPORT_TEXT_MAX[field] + 1))));
    });
  });

  describe('a character outside the Basic Multilingual Plane', () => {
    const emoji = (count: number) => ({ reports: [[reportPath(OWNER, 1), { ...report, comment: '😀'.repeat(count) }]] as [string, DocumentData][] });

    it('counts as 2 units at the cap', async () => {
      await seeded();
      await assertSucceeds(file(owner(), emoji(REPORT_TEXT_MAX.comment / 2)));
    });

    it('counts as 2 units over the cap', async () => {
      await seeded();
      await assertFails(file(owner(), emoji(REPORT_TEXT_MAX.comment / 2 + 1)));
    });
  });

  it('rejects a field of the wrong type', async () => {
    await seeded();
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, comment: ['x'] }]] }));
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, comment: { a: 'x' } }]] }));
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, userAnswer: 5 }]] }));
    await assertFails(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, reason: null }]] }));
  });

  it('lets the owner file a report without an answer and a verdict', async () => {
    await seeded();
    await assertSucceeds(file(owner(), { reports: [[reportPath(OWNER, 1), { ...report, userAnswer: null, verdict: null }]] }));
  });

  it('rejects a report update and delete', async () => {
    await seeded(1, 1);
    await seed(reportPath(OWNER, 1), report);
    await assertFails(updateDoc(doc(owner(), reportPath(OWNER, 1)), 'comment', 'Changed my mind.'));
    await assertFails(deleteDoc(doc(owner(), reportPath(OWNER, 1))));
  });

  it('lets the owner read and list reports', async () => {
    await seeded(1, 1);
    await seed(reportPath(OWNER, 1), report);
    await assertSucceeds(getDoc(doc(owner(), reportPath(OWNER, 1))));
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('rejects another account', async () => {
    await seeded();
    await assertFails(file(other()));
    await seed(reportPath(OWNER, 1), report);
    await assertFails(getDoc(doc(other(), reportPath(OWNER, 1))));
    await assertFails(getDocs(collection(other(), list)));
  });

  it('rejects an unauthenticated client', async () => {
    await seeded();
    await assertFails(file(anonymous()));
    await seed(reportPath(OWNER, 1), report);
    await assertFails(getDoc(doc(anonymous(), reportPath(OWNER, 1))));
  });
});
