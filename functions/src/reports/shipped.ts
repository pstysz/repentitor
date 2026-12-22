import { shipped } from '@repentitor/core/report/issue';
import { learnerPath } from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { LogWrite } from '../model/log.ts';
import type { Github } from './github.ts';

export const createReportShipped = ({
  db,
  github,
  commitAt,
  now,
  log,
}: {
  db: Firestore;
  github: Github;
  commitAt: () => Promise<number>;
  now: () => number;
  log: LogWrite;
}): ((uid: string, reportId: string) => Promise<void>) => {
  return async (uid, reportId) => {
    const ref = db.doc(`${learnerPath(uid)}/reports/${reportId}`);
    const recheckNextRun = () => ref.update({ 'handling.retryAt': FieldValue.delete() });
    try {
      const report = (await ref.get()).data() as Report | undefined;
      const number = report?.resolution?.issue;
      if (report?.status !== 'issued' || number === undefined) return;
      const issue = await github.getIssue(number);
      if (issue === 'gone' || issue.state !== 'closed' || issue.stateReason !== 'completed') return;
      if (!shipped(issue, await commitAt())) {
        await recheckNextRun();
        return;
      }
      await db.runTransaction(async (tx) => {
        const [snapshot, learner] = await tx.getAll(ref, db.doc(learnerPath(uid)));
        const current = snapshot?.data() as Report | undefined;
        if (current?.status !== 'issued' || current.resolution?.issue !== number || !learner?.exists) return;
        tx.update(ref, { status: 'fixed', resolution: { at: now(), by: 'code', code: 'shipped', issue: number } });
      });
    } catch (error) {
      log({
        severity: 'ERROR',
        message: 'reportShippedFailed',
        uid,
        reportId,
        errorName: error instanceof Error && error.name !== '' ? error.name : 'Error',
      });
      await recheckNextRun();
    }
  };
};
