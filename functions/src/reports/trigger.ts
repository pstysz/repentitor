import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { awaitsIssue, REPOSITORY_URL } from '@repentitor/core/report/issue';
import type { Learner } from '@repentitor/core/store/learner';
import { adminReportPath, learnerPath } from '@repentitor/core/store/paths';
import { FINAL_REPORT_STATUSES, type Report } from '@repentitor/core/store/report';
import { reportIssueCap, reportIssueWindowDays } from '@repentitor/pipeline/tasks/report';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { projectID } from 'firebase-functions/params';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import parameters from '../../../docs/parameters.md?raw';
import { ALLOWLIST, CALL_TIMEOUT_MS, MODEL_KEY, messages } from '../model/call.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createGithub, ISSUES_APP } from './github.ts';
import { createReportIssue } from './issue.ts';
import { createLiveCommitAt } from './live.ts';
import { createReportPatch } from './patch.ts';
import { createReportShipped } from './shipped.ts';

const DAY_MS = 86_400_000;
const ISSUE_CAP = reportIssueCap(parameters);
const ISSUE_WINDOW_DAYS = reportIssueWindowDays(parameters);

const isFinal = (status: Report['status']): boolean => (FINAL_REPORT_STATUSES as readonly string[]).includes(status);

const retried = (before: Report | undefined, after: Report): boolean => {
  const retryAt = after.handling?.retryAt;
  return retryAt !== undefined && retryAt !== before?.handling?.retryAt;
};

export const runsPatch = (before: Report | undefined, after: Report): boolean => {
  if (before === undefined) return after.status === 'open';
  return (after.status === 'open' || after.status === 'limited') && retried(before, after);
};

export const runsIssue = (before: Report | undefined, after: Report): boolean =>
  awaitsIssue(after) && (before?.status !== 'needs-code' || retried(before, after));

export const runsShipped = (before: Report | undefined, after: Report): boolean => after.status === 'issued' && retried(before, after);

export const createReportTrigger = ({
  db,
  now,
  patch,
  issue,
  shipped,
}: {
  db: Firestore;
  now: () => number;
  patch: (uid: string, reportId: string) => Promise<void>;
  issue: (uid: string, reportId: string) => Promise<void>;
  shipped: (uid: string, reportId: string) => Promise<void>;
}) => {
  const attempt = async (step: (uid: string, reportId: string) => Promise<void>, message: string, uid: string, reportId: string) => {
    try {
      await step(uid, reportId);
    } catch (error) {
      write({
        severity: 'ERROR',
        message,
        uid,
        reportId,
        errorName: error instanceof Error && error.name !== '' ? error.name : 'Error',
      });
    }
  };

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

    if (runsPatch(before, after)) await attempt(patch, 'reportPatchFailed', uid, reportId);
    if (runsIssue(before, after)) await attempt(issue, 'reportIssueFailed', uid, reportId);
    if (runsShipped(before, after)) await attempt(shipped, 'reportShippedFailed', uid, reportId);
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
    secrets: [MODEL_KEY, ISSUES_APP],
  },
  async (event) => {
    if (handler === undefined) {
      const db = getFirestore();
      const patch = createReportPatch({ db, messages, allowlist: ALLOWLIST, timeoutMs: CALL_TIMEOUT_MS, isAdmin });
      const github = createGithub({ fetch, now: Date.now, secret: () => ISSUES_APP.value(), repository: REPOSITORY_URL });
      const issue = createReportIssue({
        db,
        github,
        now: Date.now,
        timeoutMs: CALL_TIMEOUT_MS,
        cap: ISSUE_CAP,
        windowMs: ISSUE_WINDOW_DAYS * DAY_MS,
        log: write,
      });
      const commitAt = createLiveCommitAt({ fetch, project: projectID.value() });
      const shipped = createReportShipped({ db, github, commitAt, now: Date.now, log: write });
      handler = createReportTrigger({ db, now: Date.now, patch, issue, shipped });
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
