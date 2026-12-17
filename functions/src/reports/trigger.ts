import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { Learner } from '@repentitor/core/store/learner';
import { adminReportPath, learnerPath } from '@repentitor/core/store/paths';
import { FINAL_REPORT_STATUSES, type Report } from '@repentitor/core/store/report';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { ALLOWLIST, CALL_TIMEOUT_MS, MODEL_KEY, messages } from '../model/call.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createReportPatch } from './patch.ts';

const isFinal = (status: Report['status']): boolean => (FINAL_REPORT_STATUSES as readonly string[]).includes(status);

const runsPatch = (before: Report | undefined, after: Report): boolean => {
  if (before === undefined) return after.status === 'open';
  const retryAt = after.handling?.retryAt;
  return retryAt !== undefined && retryAt !== before.handling?.retryAt;
};

export const createReportTrigger = ({
  db,
  now,
  patch,
}: {
  db: Firestore;
  now: () => number;
  patch: (uid: string, reportId: string) => Promise<void>;
}) => {
  const read = async (tx: Transaction, uid: string, reportId: string) => {
    const [report, learner] = await tx.getAll(db.doc(`${learnerPath(uid)}/reports/${reportId}`), db.doc(learnerPath(uid)));
    return report?.exists && learner?.exists ? { report, learner } : undefined;
  };

  return async (uid: string, reportId: string, before: Report | undefined, after: Report | undefined): Promise<void> => {
    if (after === undefined) return;

    const found = await db.runTransaction(async (tx) => {
      const current = await read(tx, uid, reportId);
      if (current === undefined) return false;
      const report = current.report.data() as Report;
      const mirror = db.doc(adminReportPath(uid, reportId));
      if (isFinal(report.status)) tx.delete(mirror);
      else tx.set(mirror, { ...report, uid });
      return true;
    });
    if (!found) return;

    await db.runTransaction(async (tx) => {
      const current = await read(tx, uid, reportId);
      if (current === undefined) return;
      const report = current.report.data() as Report;
      const learner = current.learner.data() as Learner;
      const reportChanges: Record<string, number> = {};
      const learnerChanges: Record<string, number> = {};
      if (isFinal(report.status) && report.handling?.releasedAt === undefined) {
        reportChanges['handling.releasedAt'] = now();
        learnerChanges.openReports = Math.max(learner.openReports - 1, 0);
      }
      const answeredAt = report.resolution?.at;
      if (answeredAt !== undefined && answeredAt !== report.handling?.answeredAt) {
        reportChanges['handling.answeredAt'] = answeredAt;
        learnerChanges.answeredReports = (learner.answeredReports ?? 0) + 1;
      }
      if (Object.keys(reportChanges).length === 0) return;
      tx.update(current.report.ref, reportChanges);
      tx.update(current.learner.ref, learnerChanges);
    });

    if (!runsPatch(before, after)) return;
    try {
      await patch(uid, reportId);
    } catch (error) {
      write({
        severity: 'ERROR',
        message: 'reportPatchFailed',
        uid,
        reportId,
        errorName: error instanceof Error && error.name !== '' ? error.name : 'Error',
      });
    }
  };
};

export const isAdmin = async (uid: string): Promise<boolean> => (await getAuth().getUser(uid)).customClaims?.admin === true;

let handler: ReturnType<typeof createReportTrigger> | undefined;

export const reportTrigger = onDocumentWritten(
  {
    document: 'learners/{uid}/reports/{reportId}',
    region: FUNCTIONS_REGION,
    serviceAccount: RUNTIME_ACCOUNT,
    timeoutSeconds: 360,
    maxInstances: 2,
    retry: true,
    secrets: [MODEL_KEY],
  },
  async (event) => {
    if (handler === undefined) {
      const db = getFirestore();
      const patch = createReportPatch({ db, messages, allowlist: ALLOWLIST, timeoutMs: CALL_TIMEOUT_MS, isAdmin });
      handler = createReportTrigger({ db, now: Date.now, patch });
    }
    const { before, after } = event.data ?? {};
    await handler(
      event.params.uid,
      event.params.reportId,
      before?.exists ? (before.data() as Report) : undefined,
      after?.exists ? (after.data() as Report) : undefined,
    );
  },
);
