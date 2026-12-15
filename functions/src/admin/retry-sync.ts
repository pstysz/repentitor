import { type RetrySyncInput, retrySyncInput } from '@repentitor/core/platform/admin-actions';
import { sourcePath } from '@repentitor/core/store/paths';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { type AdminActionDefinition, adminAction } from './action.ts';

export const retrySyncDefinition: AdminActionDefinition<RetrySyncInput, void> = {
  name: 'retrySync',
  input: retrySyncInput,
  run: async ({ db, input: { uid, sourceId }, audit }) => {
    await db.runTransaction(async (tx) => {
      const ref = db.doc(sourcePath(uid, sourceId));
      if (!(await tx.get(ref)).exists) throw new HttpsError('not-found', 'SOURCE_NOT_FOUND');
      tx.update(ref, { 'sync.failedRuns': 0, 'sync.paused': FieldValue.delete() });
      audit.inTransaction(tx, { subjectUid: uid, details: { sourceId } });
    });
  },
};

export const retrySync = adminAction(retrySyncDefinition);
