import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { Learner } from '@repentitor/core/store/learner';
import { adminReportPath, learnerPath } from '@repentitor/core/store/paths';
import { FINAL_REPORT_STATUSES, type Report } from '@repentitor/core/store/report';
import { type Firestore, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const isFinal = (status: Report['status']): boolean => (FINAL_REPORT_STATUSES as readonly string[]).includes(status);

export const createReportTrigger = ({ db, now }: { db: Firestore; now: () => number }) => {
  const read = async (tx: Transaction, uid: string, reportId: string) => {
    const [report, learner] = await tx.getAll(db.doc(`${learnerPath(uid)}/reports/${reportId}`), db.doc(learnerPath(uid)));
    return report?.exists && learner?.exists ? { report, learner } : undefined;
  };

  return async (uid: string, reportId: string, deleted: boolean): Promise<void> => {
    if (deleted) return;

    await db.runTransaction(async (tx) => {
      const current = await read(tx, uid, reportId);
      if (current === undefined) return;
      const report = current.report.data() as Report;
      const mirror = db.doc(adminReportPath(uid, reportId));
      if (isFinal(report.status)) tx.delete(mirror);
      else tx.set(mirror, { ...report, uid });
    });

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
  };
};

let handler: ReturnType<typeof createReportTrigger> | undefined;

export const reportTrigger = onDocumentWritten(
  { document: 'learners/{uid}/reports/{reportId}', region: FUNCTIONS_REGION, serviceAccount: RUNTIME_ACCOUNT },
  async (event) => {
    handler ??= createReportTrigger({ db: getFirestore(), now: Date.now });
    await handler(event.params.uid, event.params.reportId, !event.data?.after.exists);
  },
);
