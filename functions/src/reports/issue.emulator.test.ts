import { learnerPath, lessonPath, platformHealthPath } from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { createGithub, type Github, type GithubIssue } from './github.ts';
import { createReportIssue } from './issue.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;
const TIMEOUT = 300_000;
const NOW = Date.parse('2026-12-21T10:00:00+01:00');
const CAP = 10;
const WINDOW = 3 * DAY;
const UID = 'learner-1';
const OTHER_UID = 'learner-2';
const SEEDED = Timestamp.fromMillis(Date.parse('2026-12-01T09:00:00+01:00'));

let app: App;
let db: Firestore;

const reportRef = (id: string, uid = UID) => db.doc(`${learnerPath(uid)}/reports/${id}`);
const healthRef = () => db.doc(platformHealthPath());

const reportOf = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'nonsense',
  comment: 'Private words of the learner.',
  userAnswer: 'drinks',
  verdict: 'correct',
  snapshot: { sentence: 'He ___ coffee every morning.' },
  createdAt: Timestamp.fromMillis(NOW - DAY),
  status: 'needs-code',
  claudeVerdict: { outcome: 'needs-code', diagnosis: 'The checker rejects a valid form.' },
  resolution: { at: NOW - DAY, by: 'model', note: 'n' },
  ...overrides,
});

const issuedBefore = (issue: number, overrides: Record<string, unknown> = {}) =>
  reportOf({ status: 'issued', resolution: { at: NOW - DAY, by: 'code', code: 'issued', issue }, ...overrides });

const seed = async (reports: Record<string, Record<string, unknown>>, uid = UID): Promise<void> => {
  const batch = db.batch();
  batch.set(db.doc(learnerPath(uid)), { displayName: 'Ann', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 1, reportSeq: 1 });
  batch.set(db.doc(lessonPath(uid, 'L01')), { ...structuredClone(lessonSeed), updatedAt: SEEDED });
  for (const [id, report] of Object.entries(reports)) batch.set(reportRef(id, uid), report);
  await batch.commit();
};

const fake = (issues: Record<number, GithubIssue | 'gone'> = {}) => {
  const createIssue = vi.fn(async (_issue: { title: string; body: string }) => 101);
  const getIssue = vi.fn(async (number: number) => issues[number] ?? ('gone' as const));
  return { createIssue, getIssue } satisfies Github;
};

const log = vi.fn();

const step = (github: Github) => createReportIssue({ db, github, now: () => NOW, timeoutMs: TIMEOUT, cap: CAP, windowMs: WINDOW, log });

const report = async (id: string, uid = UID) => (await reportRef(id, uid).get()).data() as Report;
const counter = async () => (await healthRef().get()).data()?.reportIssues;
const open = (): GithubIssue => ({ state: 'open', stateReason: null, closedAt: null });
const closed = (stateReason: string, ago: number): GithubIssue => ({ state: 'closed', stateReason, closedAt: NOW - ago });

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'report-issue');
  db = getFirestore(app);
});

afterEach(async () => {
  log.mockClear();
  await Promise.all([db.recursiveDelete(db.collection('learners')), healthRef().delete()]);
});

afterAll(async () => {
  await deleteApp(app);
});

describe('Automatic issue: the issue step', () => {
  test('a needs-code report becomes issued with the new issue number and the counter rises by 1', async () => {
    await seed({ r1: reportOf() });
    const github = fake();
    await step(github)(UID, 'r1');

    expect(github.createIssue).toHaveBeenCalledExactlyOnceWith({
      title: 'Report on L01 L01-e01: nonsense',
      body: expect.not.stringContaining('Private words'),
    });
    expect(await report('r1')).toMatchObject({ status: 'issued', resolution: { at: NOW, by: 'code', code: 'issued', issue: 101 } });
    expect((await report('r1')).handling?.claimedAt).toBeUndefined();
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 1 });
  });

  test('a counter of an earlier day restarts at 1 and other fields of platform/health stay', async () => {
    await seed({ r1: reportOf() });
    await healthRef().set({ imports: { count: 3 }, reportIssues: { day: '2026-12-20', count: CAP } });
    await step(fake())(UID, 'r1');
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 1 });
    expect((await healthRef().get()).data()?.imports).toStrictEqual({ count: 3 });
  });

  test('a second report with the same key and reason links to the first issue and create runs once', async () => {
    await seed({ r1: reportOf(), r2: reportOf() });
    const github = fake({ 101: open() });
    await step(github)(UID, 'r1');
    await step(github)(UID, 'r2');

    expect(github.createIssue).toHaveBeenCalledTimes(1);
    expect(github.getIssue).toHaveBeenCalledExactlyOnceWith(101);
    expect(await report('r2')).toMatchObject({ status: 'issued', resolution: { by: 'code', code: 'issued', issue: 101 } });
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 1 });
  });

  test('the newest issued sibling decides the link', async () => {
    await seed({
      r1: issuedBefore(7, { resolution: { at: NOW - 2 * DAY, by: 'code', code: 'issued', issue: 7 } }),
      r2: issuedBefore(9),
      r3: reportOf(),
    });
    const github = fake({ 7: closed('not_planned', DAY), 9: open() });
    await step(github)(UID, 'r3');
    expect(github.getIssue).toHaveBeenCalledExactlyOnceWith(9);
    expect((await report('r3')).resolution?.issue).toBe(9);
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  test('the same key with another reason gets a new issue', async () => {
    await seed({ r1: issuedBefore(7), r2: reportOf({ reason: 'explain' }) });
    const github = fake({ 7: open() });
    await step(github)(UID, 'r2');
    expect(github.getIssue).not.toHaveBeenCalled();
    expect(github.createIssue).toHaveBeenCalledTimes(1);
    expect((await report('r2')).resolution?.issue).toBe(101);
  });

  test('a report of another learner on the same key and reason gets a new issue', async () => {
    await seed({ r1: issuedBefore(7) }, OTHER_UID);
    await seed({ r1: reportOf() });
    const github = fake({ 7: open() });
    await step(github)(UID, 'r1');
    expect(github.getIssue).not.toHaveBeenCalled();
    expect(github.createIssue).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['closed as completed 2 days ago', closed('completed', 2 * DAY), 7],
    ['closed as completed 4 days ago', closed('completed', 4 * DAY), 101],
    ['closed as not planned', closed('not_planned', DAY), 101],
    ['closed as a duplicate', closed('duplicate', DAY), 101],
    ['deleted or moved', 'gone' as const, 101],
  ])('an earlier issue $0 gives issue $2', async (_name, earlier, expected) => {
    await seed({ r1: issuedBefore(7), r2: reportOf() });
    const github = fake({ 7: earlier });
    await step(github)(UID, 'r2');
    expect((await report('r2')).resolution?.issue).toBe(expected);
    expect(github.createIssue).toHaveBeenCalledTimes(expected === 7 ? 0 : 1);
  });

  test('at the cap the report stays needs-code with no claim, create does not run and the cap place is logged', async () => {
    await seed({ r1: reportOf() });
    await healthRef().set({ reportIssues: { day: '2026-12-21', count: CAP } });
    const github = fake();
    await step(github)(UID, 'r1');

    expect(github.createIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(reportOf({ handling: {} }));
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: CAP });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'reportIssueCapped', uid: UID, reportId: 'r1' }));
  });

  test('a link at the cap needs no slot', async () => {
    await seed({ r1: issuedBefore(7), r2: reportOf() });
    await healthRef().set({ reportIssues: { day: '2026-12-21', count: CAP } });
    await step(fake({ 7: open() }))(UID, 'r2');
    expect((await report('r2')).resolution?.issue).toBe(7);
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: CAP });
  });

  test('the lesson entry comes from the key and not from the lesson id of the report', async () => {
    await seed({ r1: reportOf({ lessonId: 'x' }) });
    const github = fake();
    await step(github)(UID, 'r1');

    expect(github.createIssue).toHaveBeenCalledExactlyOnceWith({
      title: 'Report on L01 L01-e01: nonsense',
      body: expect.stringContaining('Exercise type: `gap`.'),
    });
    expect((await report('r1')).status).toBe('issued');
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 1 });
  });

  test('a report whose key does not parse stays needs-code with no claim and takes no slot', async () => {
    await seed({ r1: reportOf({ key: 'not a key' }) });
    await healthRef().set({ reportIssues: { day: '2026-12-21', count: 3 } });
    const github = fake();
    await step(github)(UID, 'r1');

    expect(github.createIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(reportOf({ key: 'not a key', handling: {} }));
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 3 });
  });

  test('a report with code failed stays as it was, gets no issue and takes no slot', async () => {
    const failed = { resolution: { at: NOW - DAY, by: 'code', code: 'failed' } };
    await seed({ r1: reportOf(failed) });
    const github = fake();
    await step(github)(UID, 'r1');

    expect(github.createIssue).not.toHaveBeenCalled();
    expect(github.getIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(reportOf(failed));
    expect(await counter()).toBeUndefined();
  });

  test('a throwing createIssue leaves the report needs-code with no claim, returns the slot and logs the error name only', async () => {
    await seed({ r1: reportOf() });
    await healthRef().set({ reportIssues: { day: '2026-12-21', count: 3 } });
    const github = fake();
    github.createIssue.mockRejectedValueOnce(new TypeError('token ghs_secret'));
    await step(github)(UID, 'r1');

    expect(await report('r1')).toMatchObject({ status: 'needs-code' });
    expect((await report('r1')).handling?.claimedAt).toBeUndefined();
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 3 });
    expect(log).toHaveBeenCalledExactlyOnceWith({
      severity: 'ERROR',
      message: 'reportIssueFailed',
      uid: UID,
      reportId: 'r1',
      errorName: 'TypeError',
    });
  });

  test('a throwing getIssue leaves the report needs-code with no claim', async () => {
    await seed({ r1: issuedBefore(7), r2: reportOf() });
    const github = fake();
    github.getIssue.mockRejectedValueOnce(new Error('HTTP 500'));
    await step(github)(UID, 'r2');
    expect(await report('r2')).toMatchObject({ status: 'needs-code' });
    expect((await report('r2')).handling?.claimedAt).toBeUndefined();
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  test('a client whose secret does not parse leaves the report needs-code with no claim and logs reportIssueFailed', async () => {
    await seed({ r1: reportOf() });
    await healthRef().set({ reportIssues: { day: '2026-12-21', count: 3 } });
    const unreachable = vi.fn(async () => {
      throw new Error('no network call expected');
    });
    const github = createGithub({
      fetch: unreachable as unknown as typeof fetch,
      now: () => NOW,
      secret: () => '',
      repository: 'https://github.com/example/widgets',
    });
    await step(github)(UID, 'r1');
    expect(unreachable).not.toHaveBeenCalled();
    expect(await report('r1')).toMatchObject({ status: 'needs-code' });
    expect((await report('r1')).handling?.claimedAt).toBeUndefined();
    expect(await counter()).toStrictEqual({ day: '2026-12-21', count: 3 });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'reportIssueFailed', uid: UID, reportId: 'r1' }));
  });

  test('a live claim ends the run with no call', async () => {
    const claimed = reportOf({ handling: { claimedAt: NOW - MINUTE } });
    await seed({ r1: claimed });
    const github = fake();
    await step(github)(UID, 'r1');
    expect(github.createIssue).not.toHaveBeenCalled();
    expect(github.getIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(claimed);
  });

  test('a stale claim is taken over', async () => {
    await seed({ r1: reportOf({ handling: { claimedAt: NOW - TIMEOUT } }) });
    await step(fake())(UID, 'r1');
    expect((await report('r1')).status).toBe('issued');
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued'])('a report in status %s ends the run with no call', async (status) => {
    const other = reportOf({ status });
    await seed({ r1: other });
    const github = fake();
    await step(github)(UID, 'r1');
    expect(github.createIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(other);
  });

  test('a missing report or learner ends the run with no call', async () => {
    const github = fake();
    await step(github)(UID, 'missing');
    await db.doc(`${learnerPath(UID)}/reports/r1`).set(reportOf());
    await step(github)(UID, 'r1');
    expect(github.createIssue).not.toHaveBeenCalled();
    expect(await report('r1')).toStrictEqual(reportOf());
  });

  test('a same-key, same-reason report with a live claim ends the run with no claim and no call', async () => {
    await seed({ r1: reportOf({ handling: { claimedAt: NOW - MINUTE } }), r2: reportOf() });
    const github = fake();
    await step(github)(UID, 'r2');
    expect(github.createIssue).not.toHaveBeenCalled();
    expect(await report('r2')).toStrictEqual(reportOf());
  });

  test('a same-key report with another reason and a live claim does not block', async () => {
    await seed({ r1: reportOf({ reason: 'explain', handling: { claimedAt: NOW - MINUTE } }), r2: reportOf() });
    await step(fake())(UID, 'r2');
    expect((await report('r2')).status).toBe('issued');
  });

  test('the same call run twice in sequence creates once', async () => {
    await seed({ r1: reportOf() });
    const github = fake();
    await step(github)(UID, 'r1');
    await step(github)(UID, 'r1');
    expect(github.createIssue).toHaveBeenCalledTimes(1);
  });

  test('two parallel runs for reports of one key and reason never both create', { timeout: 30_000 }, async () => {
    await seed({ r1: reportOf(), r2: reportOf() });
    const github = fake({ 101: open() });
    await Promise.all([step(github)(UID, 'r1'), step(github)(UID, 'r2')]);
    expect(github.createIssue).toHaveBeenCalledTimes(1);
    const resolved = [await report('r1'), await report('r2')].filter(({ status }) => status === 'issued');
    expect(resolved.length).toBeGreaterThanOrEqual(1);
    expect(resolved.every(({ resolution }) => resolution?.issue === 101)).toBe(true);
  });

  test('a report that recordIssue resolved during the call keeps the admin resolution', async () => {
    await seed({ r1: reportOf() });
    const github = fake();
    const admin = { at: NOW + MINUTE, by: 'admin', code: 'issued', issue: 55 };
    github.createIssue.mockImplementationOnce(async () => {
      await reportRef('r1').update({ status: 'issued', resolution: admin });
      return 101;
    });
    await step(github)(UID, 'r1');
    expect(await report('r1')).toMatchObject({ status: 'issued', resolution: admin });
  });

  test('an own-word report files its issue without reading a lesson', async () => {
    const own = reportOf({ key: 'own:w1', pageId: 'p1', kind: 'word', targetId: 'w1' });
    delete own.lessonId;
    await seed({ r1: own });
    const github = fake();
    await step(github)(UID, 'r1');
    expect(github.createIssue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Report on an own word: nonsense' }));
  });
});
