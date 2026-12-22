import { learnerPath } from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import type { GithubIssue } from './github.ts';
import { createReportShipped } from './shipped.ts';

const UID = 'learner-1';
const REPORT_ID = 'r1';
const COMMIT_AT = Date.parse('2026-12-08T12:00:00+01:00');
const NOW = Date.parse('2026-12-09T05:00:00+01:00');
const ISSUED_AT = Date.parse('2026-12-07T10:00:00+01:00');
const RETRY_AT = NOW - 1000;
const LEARNER = { displayName: 'Ann', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 0, reportSeq: 1 };

const completed = (closedAt: number): GithubIssue => ({ state: 'closed', stateReason: 'completed', closedAt });
const SHIPPED = completed(COMMIT_AT - 1000);
const LATER = completed(COMMIT_AT + 1000);
const OPEN: GithubIssue = { state: 'open', stateReason: null, closedAt: null };
const NOT_PLANNED: GithubIssue = { state: 'closed', stateReason: 'not_planned', closedAt: COMMIT_AT - 1000 };

let app: App;
let db: Firestore;

const reportRef = (id = REPORT_ID) => db.doc(`${learnerPath(UID)}/reports/${id}`);
const learnerRef = () => db.doc(learnerPath(UID));

const reportOf = (issue = 101): Record<string, unknown> => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'nonsense',
  comment: 'The sentence misses a word.',
  userAnswer: 'drinks',
  verdict: 'correct',
  snapshot: null,
  createdAt: Timestamp.fromMillis(ISSUED_AT - 1000),
  status: 'issued',
  resolution: { at: ISSUED_AT, by: 'code', code: 'issued', issue },
  handling: { releasedAt: ISSUED_AT, answeredAt: ISSUED_AT, retryAt: RETRY_AT },
});

const seed = async (report = reportOf(), id = REPORT_ID): Promise<void> => {
  const batch = db.batch();
  batch.set(learnerRef(), LEARNER);
  batch.set(reportRef(id), report);
  await batch.commit();
};

const harness = (issues: Record<number, GithubIssue | 'gone'> = { 101: SHIPPED }) => {
  const github = {
    createIssue: vi.fn(async (_issue: { title: string; body: string }) => 1),
    getIssue: vi.fn(async (number: number): Promise<GithubIssue | 'gone'> => issues[number] ?? 'gone'),
  };
  const commitAt = vi.fn(async () => COMMIT_AT);
  const log = vi.fn();
  return { github, commitAt, log, run: createReportShipped({ db, github, commitAt, now: () => NOW, log }) };
};

const report = async (id = REPORT_ID) => (await reportRef(id).get()).data() as Report;
const updatedAt = async (id = REPORT_ID) => (await reportRef(id).get()).updateTime?.toMillis();

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'report-shipped');
  db = getFirestore(app);
});

afterEach(async () => {
  await db.recursiveDelete(db.collection('learners'));
});

afterAll(async () => {
  await deleteApp(app);
});

describe('Shipped fix: the shipped step', () => {
  test('only the report of an issue completed before the live commit becomes fixed', async () => {
    const issues = { 101: SHIPPED, 102: OPEN, 103: LATER, 104: NOT_PLANNED };
    const ids = { r1: 101, r2: 102, r3: 103, r4: 104, r5: 105 };
    for (const [id, issue] of Object.entries(ids)) await seed(reportOf(issue), id);
    const h = harness(issues);
    for (const id of Object.keys(ids)) await h.run(UID, id);

    const statuses = await Promise.all(Object.keys(ids).map(async (id) => (await report(id)).status));
    expect(statuses).toStrictEqual(['fixed', 'issued', 'issued', 'issued', 'issued']);
    expect(h.log).not.toHaveBeenCalled();
  });

  test('the fixed report holds the code shipped and keeps the issue number', async () => {
    await seed();
    await harness().run(UID, REPORT_ID);
    const fixed = await report();
    expect(fixed.status).toBe('fixed');
    expect(fixed.resolution).toStrictEqual({ at: NOW, by: 'code', code: 'shipped', issue: 101 });
    expect(fixed.handling).toStrictEqual({ releasedAt: ISSUED_AT, answeredAt: ISSUED_AT, retryAt: RETRY_AT });
  });

  test('an issue closed after the live commit leaves the report issued and removes retryAt', async () => {
    await seed();
    await harness({ 101: LATER }).run(UID, REPORT_ID);
    expect((await report()).status).toBe('issued');
    expect((await report()).handling).toStrictEqual({ releasedAt: ISSUED_AT, answeredAt: ISSUED_AT });
  });

  test.each([
    ['open', OPEN],
    ['closed as not planned', NOT_PLANNED],
    ['gone', 'gone' as const],
  ])('an issue that is %s gets no write and no commit time read', async (_name, issue) => {
    await seed();
    const before = await updatedAt();
    const h = harness({ 101: issue });
    await h.run(UID, REPORT_ID);
    expect(h.commitAt).not.toHaveBeenCalled();
    expect(await updatedAt()).toBe(before);
  });

  test.each([
    ['the GitHub call', (h: ReturnType<typeof harness>) => h.github.getIssue.mockRejectedValue(new TypeError('down'))],
    ['the commit time read', (h: ReturnType<typeof harness>) => h.commitAt.mockRejectedValue(new TypeError('down'))],
  ])('a failure of %s logs the ids, keeps the report issued and removes retryAt', async (_name, fail) => {
    await seed();
    const h = harness();
    fail(h);
    await h.run(UID, REPORT_ID);
    expect(h.log).toHaveBeenCalledExactlyOnceWith({
      severity: 'ERROR',
      message: 'reportShippedFailed',
      uid: UID,
      reportId: REPORT_ID,
      errorName: 'TypeError',
    });
    expect((await report()).status).toBe('issued');
    expect((await report()).handling?.retryAt).toBeUndefined();
  });

  test.each([
    ['is no longer issued', { status: 'rejected' }],
    ['holds another issue', { 'resolution.issue': 202 }],
  ])('a report that %s after the GitHub call gets no write', async (_name, change) => {
    await seed();
    const h = harness();
    let changed: number | undefined;
    h.commitAt.mockImplementation(async () => {
      await reportRef().update(change);
      changed = await updatedAt();
      return COMMIT_AT;
    });
    await h.run(UID, REPORT_ID);
    expect(await updatedAt()).toBe(changed);
    expect((await report()).resolution?.code).toBe('issued');
  });

  test('a learner deleted during the call gets no write', async () => {
    await seed();
    const before = await updatedAt();
    const h = harness();
    h.commitAt.mockImplementation(async () => {
      await learnerRef().delete();
      return COMMIT_AT;
    });
    await h.run(UID, REPORT_ID);
    expect(await updatedAt()).toBe(before);
    expect((await learnerRef().get()).exists).toBe(false);
  });

  test.each<[string, Record<string, unknown>]>([
    ['is not issued', { ...reportOf(), status: 'needs-code' }],
    ['holds no issue number', { ...reportOf(), resolution: { at: ISSUED_AT, by: 'code', code: 'issued' } }],
  ])('a report that %s makes no GitHub call', async (_name, seeded) => {
    await seed(seeded);
    const h = harness();
    await h.run(UID, REPORT_ID);
    expect(h.github.getIssue).not.toHaveBeenCalled();
    expect((await report()).status).toBe(seeded.status);
  });

  test('a deleted report makes no GitHub call and is not created', async () => {
    const h = harness();
    await h.run(UID, REPORT_ID);
    expect(h.github.getIssue).not.toHaveBeenCalled();
    expect((await reportRef().get()).exists).toBe(false);
  });

  test('the same call twice writes once', async () => {
    await seed();
    const h = harness();
    await h.run(UID, REPORT_ID);
    const first = await updatedAt();
    await h.run(UID, REPORT_ID);
    expect(await updatedAt()).toBe(first);
    expect(h.github.getIssue).toHaveBeenCalledTimes(1);
  });
});
