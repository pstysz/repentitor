import { adminReportPath, learnerPath } from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type DocumentReference, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createReportTrigger } from './trigger.ts';

const UID = 'learner-1';
const REPORT_ID = 'r1';
const NOW = Date.parse('2026-12-09T10:00:00+01:00');
const ANSWERED_AT = Date.parse('2026-12-09T09:30:00+01:00');
const REANSWERED_AT = Date.parse('2026-12-09T09:45:00+01:00');

let app: App;
let db: Firestore;

const reportRef = () => db.doc(`${learnerPath(UID)}/reports/${REPORT_ID}`);
const mirrorRef = () => db.doc(adminReportPath(UID, REPORT_ID));
const learnerRef = () => db.doc(learnerPath(UID));

const reportOf = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'accept',
  comment: 'My answer is also right.',
  userAnswer: 'went',
  verdict: 'wrong',
  snapshot: { answer: 'has gone', accept: [] },
  createdAt: Timestamp.fromMillis(Date.parse('2026-12-09T09:00:00+01:00')),
  status: 'open',
  ...overrides,
});

const fixed = (at = ANSWERED_AT) => reportOf({ status: 'fixed', resolution: { at, by: 'model', note: 'n', changed: ['L01-e01'] } });

const seed = async ({
  learner = { openReports: 1, reportSeq: 1 },
  report = reportOf(),
  mirror,
}: {
  learner?: Record<string, unknown> | null;
  report?: Record<string, unknown>;
  mirror?: Record<string, unknown>;
} = {}): Promise<void> => {
  const batch = db.batch();
  if (learner !== null) batch.set(learnerRef(), { displayName: 'Ann', nativeLanguage: 'pl', level: 'B1', interests: [], ...learner });
  batch.set(reportRef(), report);
  if (mirror !== undefined) batch.set(mirrorRef(), mirror);
  await batch.commit();
};

const noPatch = async () => undefined;

const run = async (deleted = false) => {
  const current = (await reportRef().get()).data() as Report | undefined;
  await createReportTrigger({ db, now: () => NOW, patch: noPatch })(UID, REPORT_ID, current, deleted ? undefined : current);
};

const dataOf = async (ref: () => DocumentReference) => (await ref().get()).data();

const counters = async () => {
  const learner = await dataOf(learnerRef);
  return { openReports: learner?.openReports, answeredReports: learner?.answeredReports };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'report-trigger');
  db = getFirestore(app);
});

afterEach(async () => {
  await Promise.all([db.recursiveDelete(db.collection('learners')), db.recursiveDelete(db.doc('platform/admin'))]);
});

afterAll(async () => {
  await deleteApp(app);
});

describe('Report lifecycle: the report trigger', () => {
  test('a final status written straight to a report lowers openReports once, raises answeredReports once and removes the mirror', async () => {
    await seed({ report: fixed(), mirror: { ...reportOf(), uid: UID } });
    await run();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
    expect((await dataOf(reportRef))?.handling).toStrictEqual({ releasedAt: NOW, answeredAt: ANSWERED_AT });
  });

  test('a report that is not final gets its mirror, and a later status change updates it', async () => {
    await seed();
    await run();
    expect(await dataOf(mirrorRef)).toStrictEqual({ ...reportOf(), uid: UID });

    const needsCode = {
      status: 'needs-code',
      claudeVerdict: { outcome: 'needs-code', diagnosis: 'The checker rejects a valid form.' },
      resolution: { at: ANSWERED_AT, by: 'model', note: 'n' },
    };
    await reportRef().update(needsCode);
    await run();
    expect(await dataOf(mirrorRef)).toStrictEqual({ ...reportOf(needsCode), uid: UID });

    await run();
    expect(await dataOf(mirrorRef)).toStrictEqual({ ...reportOf(needsCode), handling: { answeredAt: ANSWERED_AT }, uid: UID });
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: 1 });
  });

  test('the same event delivered twice on a final report releases it once, counts one answer and leaves no mirror', async () => {
    await seed({ report: fixed() });
    await run();
    const report = await reportRef().get();
    const learner = await learnerRef().get();
    await run();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
    expect((await reportRef().get()).updateTime?.toMillis()).toBe(report.updateTime?.toMillis());
    expect((await learnerRef().get()).updateTime?.toMillis()).toBe(learner.updateTime?.toMillis());
  });

  test('an old event after a newer one releases the report once and leaves no mirror', async () => {
    await seed();
    await run();
    expect((await mirrorRef().get()).exists).toBe(true);
    await reportRef().set(fixed());
    await run();
    await run();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
  });

  test('with learners/{uid} absent, the trigger writes nothing', async () => {
    await seed({ learner: null, report: fixed() });
    await run();
    expect((await mirrorRef().get()).exists).toBe(false);
    expect((await learnerRef().get()).exists).toBe(false);
    expect(await dataOf(reportRef)).toStrictEqual(fixed());
  });

  test('a deleted report ends the run and leaves the mirror and the learner as they are', async () => {
    await seed({ report: fixed(), mirror: { ...reportOf(), uid: UID } });
    const learner = await learnerRef().get();
    await run(true);
    expect(await dataOf(mirrorRef)).toStrictEqual({ ...reportOf(), uid: UID });
    expect((await learnerRef().get()).updateTime?.toMillis()).toBe(learner.updateTime?.toMillis());
    expect((await dataOf(reportRef))?.handling).toBeUndefined();
  });

  test('a final report with openReports at 0 sets releasedAt and keeps openReports at 0', async () => {
    await seed({ learner: { openReports: 0, reportSeq: 1 }, report: reportOf({ status: 'rejected' }) });
    await run();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: undefined });
    expect((await dataOf(reportRef))?.handling).toStrictEqual({ releasedAt: NOW });
  });

  test('a new resolution.at on a report that already has answeredAt counts one more answer', async () => {
    await seed({
      learner: { openReports: 0, reportSeq: 1, answeredReports: 1 },
      report: { ...fixed(REANSWERED_AT), handling: { releasedAt: NOW, answeredAt: ANSWERED_AT } },
    });
    await run();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 2 });
    expect((await dataOf(reportRef))?.handling).toStrictEqual({ releasedAt: NOW, answeredAt: REANSWERED_AT });
  });
});

describe('Report lifecycle step 5: the patch run', () => {
  const retried = reportOf({ status: 'limited', handling: { retryAt: NOW } });

  const deliver = async (before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined) => {
    const patch = vi.fn(async (_uid: string, _reportId: string) => undefined);
    await createReportTrigger({ db, now: () => NOW, patch })(UID, REPORT_ID, before as Report | undefined, after as Report | undefined);
    return patch;
  };

  test('a new open report runs the patch after the mirror is written', async () => {
    await seed();
    const patch = vi.fn(async () => {
      expect((await mirrorRef().get()).exists).toBe(true);
    });
    await createReportTrigger({ db, now: () => NOW, patch })(UID, REPORT_ID, undefined, reportOf() as Report);
    expect(patch).toHaveBeenCalledExactlyOnceWith(UID, REPORT_ID);
  });

  test('a changed handling.retryAt runs the patch', async () => {
    await seed({ report: retried });
    expect(await deliver(reportOf({ status: 'limited' }), retried)).toHaveBeenCalledExactlyOnceWith(UID, REPORT_ID);
    expect(await deliver(reportOf({ status: 'limited', handling: { retryAt: NOW - 1 } }), retried)).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['an update without a retryAt change', reportOf(), reportOf({ handling: { claimedAt: NOW } })],
    ['an unchanged retryAt', retried, { ...retried, handling: { retryAt: NOW, claimedAt: NOW } }],
    ['a removed retryAt', retried, reportOf({ status: 'limited' })],
    ['a new report that is not open', undefined, reportOf({ status: 'limited' })],
    ['a deleted report', reportOf(), undefined],
  ])('%s does not run the patch', async (_name, before, after) => {
    await seed({ report: after ?? reportOf() });
    expect(await deliver(before, after)).not.toHaveBeenCalled();
  });

  test('a rejected patch run does not fail the trigger run', async () => {
    await seed();
    const patch = vi.fn(async () => {
      throw new Error('patch failed');
    });
    await expect(createReportTrigger({ db, now: () => NOW, patch })(UID, REPORT_ID, undefined, reportOf() as Report)).resolves.toBeUndefined();
    expect(patch).toHaveBeenCalledExactlyOnceWith(UID, REPORT_ID);
  });

  test('with learners/{uid} absent, a new open report does not run the patch', async () => {
    await seed({ learner: null });
    expect(await deliver(undefined, reportOf())).not.toHaveBeenCalled();
  });
});
