import type { RecordIssueInput, RejectReportInput } from '@repentitor/core/platform/admin-actions';
import { reportPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, type Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type AdminRequest, createAdminHandler } from './action.ts';
import { recordIssueDefinition, rejectReportDefinition } from './reports.ts';

const ADMIN_UID = 'reports-admin';
const UID = 'reports-learner';
const REPORT_ID = 'r3';
const NOTE = 'Secret note about the wrong answer';

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });

let app: App;
let db: Firestore;

const ref = () => db.doc(reportPath(UID, 3));

const seedReport = (status: string | undefined) => (status === undefined ? Promise.resolve() : ref().set({ key: 'l1:1', status, comment: 'text' }));

const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());

const clean = async (): Promise<void> => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('learners'));
};

let recordIssue: ReturnType<typeof createAdminHandler<RecordIssueInput, void>>;
let rejectReport: ReturnType<typeof createAdminHandler<RejectReportInput, void>>;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'admin-reports');
  db = getFirestore(app);
  recordIssue = createAdminHandler(recordIssueDefinition, { db });
  rejectReport = createAdminHandler(rejectReportDefinition, { db });
});

beforeEach(clean);

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('recordIssue', () => {
  const data = { uid: UID, reportId: REPORT_ID, issue: 12 };

  test('issues a needs-code report with the admin resolution', async () => {
    await seedReport('needs-code');
    const before = Date.now();
    await recordIssue(asAdmin(data));
    const report = (await ref().get()).data();
    expect(report).toMatchObject({ key: 'l1:1', status: 'issued', resolution: { by: 'admin', code: 'issued', issue: 12 } });
    expect(Object.keys(report?.resolution).toSorted()).toStrictEqual(['at', 'by', 'code', 'issue']);
    expect(Math.abs(report?.resolution.at - before)).toBeLessThan(60_000);
  });

  test('writes one audit entry that names the report and the issue', async () => {
    await seedReport('needs-code');
    const before = Date.now();
    await recordIssue(asAdmin(data));
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      action: 'recordIssue',
      actor: 'admin',
      actorUid: ADMIN_UID,
      subjectUid: UID,
      details: { reportId: REPORT_ID, issue: 12 },
      result: 'ok',
    });
    expect(Math.abs((written[0] as { at: Timestamp }).at.toMillis() - before)).toBeLessThan(60_000);
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued', undefined])('refuses a report that is %s', async (status) => {
    await seedReport(status);
    const before = (await ref().get()).data();
    await expect(recordIssue(asAdmin(data))).rejects.toMatchObject({ code: 'failed-precondition', message: 'NOT_NEEDS_CODE' });
    expect((await ref().get()).data()).toStrictEqual(before);
    expect(await entries()).toStrictEqual([]);
  });
});

describe('rejectReport', () => {
  const data = { uid: UID, reportId: REPORT_ID, note: NOTE };

  test('rejects a needs-code report with the note', async () => {
    await seedReport('needs-code');
    const before = Date.now();
    await rejectReport(asAdmin(data));
    const report = (await ref().get()).data();
    expect(report).toMatchObject({ status: 'rejected', resolution: { by: 'admin', code: 'rejected', note: NOTE } });
    expect(Math.abs(report?.resolution.at - before)).toBeLessThan(60_000);
  });

  test('leaves out the note when none is given', async () => {
    await seedReport('needs-code');
    await rejectReport(asAdmin({ uid: UID, reportId: REPORT_ID }));
    const report = (await ref().get()).data();
    expect(report?.status).toBe('rejected');
    expect(Object.keys(report?.resolution).toSorted()).toStrictEqual(['at', 'by', 'code']);
  });

  test('writes one audit entry without the note text', async () => {
    await seedReport('needs-code');
    await rejectReport(asAdmin(data));
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      action: 'rejectReport',
      actor: 'admin',
      actorUid: ADMIN_UID,
      subjectUid: UID,
      details: { reportId: REPORT_ID },
      result: 'ok',
    });
    expect(JSON.stringify(written[0])).not.toContain(NOTE);
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued', undefined])('refuses a report that is %s', async (status) => {
    await seedReport(status);
    const before = (await ref().get()).data();
    await expect(rejectReport(asAdmin(data))).rejects.toMatchObject({ code: 'failed-precondition', message: 'NOT_NEEDS_CODE' });
    expect((await ref().get()).data()).toStrictEqual(before);
    expect(await entries()).toStrictEqual([]);
  });
});
