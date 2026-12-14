import { type RecordIssueInput, type RejectReportInput, recordIssueInput, rejectReportInput } from '@repentitor/core/platform/admin-actions';
import { learnerPath } from '@repentitor/core/store/paths';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { type AdminActionDefinition, adminAction } from './action.ts';

const resolveReport = (
  db: Firestore,
  { uid, reportId }: { uid: string; reportId: string },
  update: Record<string, unknown>,
  record: (tx: Transaction) => void,
): Promise<void> =>
  db.runTransaction(async (tx) => {
    const ref = db.doc(`${learnerPath(uid)}/reports/${reportId}`);
    if ((await tx.get(ref)).get('status') !== 'needs-code') throw new HttpsError('failed-precondition', 'NOT_NEEDS_CODE');
    tx.update(ref, update);
    record(tx);
  });

export const recordIssueDefinition: AdminActionDefinition<RecordIssueInput, void> = {
  name: 'recordIssue',
  input: recordIssueInput,
  run: ({ db, input, audit }) =>
    resolveReport(db, input, { status: 'issued', resolution: { at: Date.now(), by: 'admin', code: 'issued', issue: input.issue } }, (tx) => {
      audit.inTransaction(tx, { subjectUid: input.uid, details: { reportId: input.reportId, issue: input.issue } });
    }),
};

export const rejectReportDefinition: AdminActionDefinition<RejectReportInput, void> = {
  name: 'rejectReport',
  input: rejectReportInput,
  run: ({ db, input, audit }) =>
    resolveReport(
      db,
      input,
      {
        status: 'rejected',
        resolution: { at: Date.now(), by: 'admin', code: 'rejected', ...(input.note === undefined ? {} : { note: input.note }) },
      },
      (tx) => {
        audit.inTransaction(tx, { subjectUid: input.uid, details: { reportId: input.reportId } });
      },
    ),
};

export const recordIssue = adminAction(recordIssueDefinition);
export const rejectReport = adminAction(rejectReportDefinition);
