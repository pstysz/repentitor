import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { learnerPath, platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import { reportRetrySchedule } from '@repentitor/pipeline/tasks/report';
import { FieldPath, type Firestore, getFirestore, type QueryDocumentSnapshot, type Timestamp } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import parameters from '../../../docs/parameters.md?raw';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const SCHEDULE = reportRetrySchedule(parameters);
const RETRIED: Report['status'][] = ['open', 'limited', 'needs-code'];
const PAGE_SIZE = 100;

type Counts = { retried: number; skipped: number; failed: number };
type Outcome = keyof Counts;

export const createReportRetry = ({
  db,
  now,
  timeoutMs,
  log,
}: {
  db: Firestore;
  now: () => number;
  timeoutMs: number;
  log: LogWrite;
}): (() => Promise<Counts>) => {
  const retry = async (mirror: QueryDocumentSnapshot, at: number): Promise<Outcome> => {
    const { uid } = mirror.data() as { uid: string };
    const reportId = mirror.id.slice(uid.length + 1);
    return db.runTransaction(async (tx): Promise<Outcome> => {
      const [snapshot, learner] = await tx.getAll(db.doc(`${learnerPath(uid)}/reports/${reportId}`), db.doc(learnerPath(uid)));
      if (!snapshot?.exists || !learner?.exists) return 'skipped';
      const report = snapshot.data() as Report;
      const claimedAt = report.handling?.claimedAt;
      const live = claimedAt !== undefined && at - claimedAt < timeoutMs;
      const young = report.status === 'open' && at - (report.createdAt as Timestamp).toMillis() < timeoutMs;
      if (!RETRIED.includes(report.status) || live || young) return 'skipped';
      tx.update(snapshot.ref, { 'handling.retryAt': at });
      return 'retried';
    });
  };

  return async () => {
    const counts: Counts = { retried: 0, skipped: 0, failed: 0 };
    if (serviceStateOf((await db.doc(platformConfigPath()).get()).data()) === 'normal') {
      const at = now();
      const waiting = db.collection('platform/admin/reports').where('status', 'in', RETRIED).orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
      for (let last: QueryDocumentSnapshot | undefined, size = PAGE_SIZE; size === PAGE_SIZE; ) {
        const page = await (last === undefined ? waiting : waiting.startAfter(last)).get();
        const outcomes = await Promise.all(page.docs.map((mirror) => retry(mirror, at).catch((): Outcome => 'failed')));
        for (const outcome of outcomes) counts[outcome] += 1;
        last = page.docs.at(-1);
        size = page.size;
      }
    }
    log({ severity: 'INFO', message: 'reportRetry', ...counts });
    return counts;
  };
};

let handler: ReturnType<typeof createReportRetry> | undefined;

export const reportRetry = onSchedule(
  {
    schedule: SCHEDULE,
    timeZone: 'UTC',
    region: FUNCTIONS_REGION,
    timeoutSeconds: 60,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retryCount: 0,
  },
  async () => {
    handler ??= createReportRetry({ db: getFirestore(), now: Date.now, timeoutMs: CALL_TIMEOUT_MS, log: write });
    await handler();
  },
);
