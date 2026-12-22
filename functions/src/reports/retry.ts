import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { awaitsIssue } from '@repentitor/core/report/issue';
import { learnerPath, platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import { reportRetrySchedule } from '@repentitor/pipeline/tasks/report';
import { FieldPath, type Firestore, getFirestore, type Query, type QueryDocumentSnapshot, type Timestamp } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { projectID } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import parameters from '../../../docs/parameters.md?raw';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { createLiveCommitAt } from './live.ts';

const SCHEDULE = reportRetrySchedule(parameters);
const RETRIED: Report['status'][] = ['open', 'limited', 'needs-code'];
const PAGE_SIZE = 100;

type Counts = { retried: number; skipped: number; failed: number };
type Outcome = keyof Counts;

const errorNameOf = (error: unknown): string => (error instanceof Error && error.name !== '' ? error.name : 'Error');

const tally = (counts: Counts, outcomes: Outcome[]): void => {
  for (const outcome of outcomes) counts[outcome] += 1;
};

export const createReportRetry = ({
  db,
  now,
  timeoutMs,
  commitAt,
  log,
  pageSize = PAGE_SIZE,
}: {
  db: Firestore;
  now: () => number;
  timeoutMs: number;
  commitAt: () => Promise<number>;
  log: LogWrite;
  pageSize?: number | undefined;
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
      const failed = report.status === 'needs-code' && !awaitsIssue(report);
      tx.update(snapshot.ref, failed ? { status: 'rejected' } : { 'handling.retryAt': at });
      return 'retried';
    });
  };

  const checkedSince = (report: Report, liveAt: number): boolean => {
    const retryAt = report.handling?.retryAt ?? 0;
    return retryAt >= liveAt && retryAt > (report.resolution?.at ?? 0);
  };

  const handOver = async (issued: QueryDocumentSnapshot, uid: string, at: number, liveAt: number): Promise<Outcome> =>
    db.runTransaction(async (tx): Promise<Outcome> => {
      const [snapshot, learner] = await tx.getAll(issued.ref, db.doc(learnerPath(uid)));
      if (!snapshot?.exists || !learner?.exists) return 'skipped';
      const report = snapshot.data() as Report;
      if (report.status !== 'issued' || checkedSince(report, liveAt)) return 'skipped';
      tx.update(snapshot.ref, { 'handling.retryAt': at });
      return 'retried';
    });

  const eachPage = async (query: Query, run: (docs: QueryDocumentSnapshot[]) => Promise<void>): Promise<void> => {
    const ordered = query.orderBy(FieldPath.documentId()).limit(pageSize);
    for (let last: QueryDocumentSnapshot | undefined, size = pageSize; size === pageSize; ) {
      const page = await (last === undefined ? ordered : ordered.startAfter(last)).get();
      await run(page.docs);
      last = page.docs.at(-1);
      size = page.size;
    }
  };

  const recheckIssued = async (at: number, counts: Counts): Promise<void> => {
    try {
      const liveAt = await commitAt();
      await eachPage(db.collectionGroup('reports').where('resolution.code', '==', 'issued'), async (docs) => {
        const due = docs.filter((doc) => doc.ref.path.startsWith('learners/') && !checkedSince(doc.data() as Report, liveAt));
        const outcomes = await Promise.all(
          due.map((doc) => {
            const uid = doc.ref.parent.parent?.id as string;
            return handOver(doc, uid, at, liveAt).catch((error): Outcome => {
              log({ severity: 'ERROR', message: 'reportShippedFailed', uid, reportId: doc.id, errorName: errorNameOf(error) });
              return 'failed';
            });
          }),
        );
        tally(counts, outcomes);
      });
    } catch (error) {
      log({ severity: 'ERROR', message: 'reportShippedQueryFailed', errorName: errorNameOf(error) });
    }
  };

  return async () => {
    const counts: Counts = { retried: 0, skipped: 0, failed: 0 };
    if (serviceStateOf((await db.doc(platformConfigPath()).get()).data()) === 'normal') {
      const at = now();
      await eachPage(db.collection('platform/admin/reports').where('status', 'in', RETRIED), async (mirrors) => {
        tally(counts, await Promise.all(mirrors.map((mirror) => retry(mirror, at).catch((): Outcome => 'failed'))));
      });
      await recheckIssued(at, counts);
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
    handler ??= createReportRetry({
      db: getFirestore(),
      now: Date.now,
      timeoutMs: CALL_TIMEOUT_MS,
      commitAt: createLiveCommitAt({ fetch, project: projectID.value() }),
      log: write,
    });
    await handler();
  },
);
