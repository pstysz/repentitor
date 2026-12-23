import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { write } from 'firebase-functions/logger';
import { type LogWrite, MODEL_EVENTS } from '../model/log.ts';
import { type HealthCount, logError } from '../platform/log-error.ts';
import type { DocCase } from './doc-read.ts';

export const SYNC_EVENTS = {
  scheduled: 'syncScheduled',
  skipped: 'syncSkipped',
  run: 'syncRun',
  docFailed: 'syncDocFailed',
  paused: 'syncPaused',
  regenerationDropped: 'regenerationDropped',
  refreshMarkNotRemoved: 'refreshMarkNotRemoved',
  error: 'syncError',
  modelCall: MODEL_EVENTS.call,
} as const;

type SyncResult = 'ok' | 'noChanges' | 'waiting' | 'limited' | 'deferred' | 'failed';
type SyncCause = DocCase | 'error' | 'pipeline';
type SkipReason = 'noLearner' | 'noSource' | 'serviceState' | 'leased' | 'paused' | 'deferred';
type SilentDocCase = Exclude<DocCase, 'duplicateHeadings'>;
type BatchState = 'none' | 'open' | 'collected';

type SyncIds = Pick<SyncTask, 'uid' | 'sourceId' | 'trigger'>;

export type SyncScheduledLine = { enqueued: number; failed: number; inactive: number };
export type SyncSkippedLine = SyncIds & { reason: SkipReason };
export type SyncRunLine = SyncIds & {
  runId: string;
  result: SyncResult;
  cause?: SyncCause;
  firstImport: boolean;
  counts: Record<string, number>;
  sent: string[];
  batch: BatchState;
  durationMs: number;
};
export type SyncDocFailedLine = SyncIds & { runId: string; case: SilentDocCase; status?: number };
export type SyncPausedLine = Pick<SyncTask, 'uid' | 'sourceId'> & { failedRuns: number };
export type RefreshMarkNotRemovedLine = Pick<SyncTask, 'uid' | 'sourceId'> & { error: unknown };
export type RegenerationDroppedLine = SyncIds & { runId: string; ids: string[]; limit?: string };
export type SyncErrorLine = Partial<SyncIds> & { runId?: string; error: unknown };

const REPORTED_ERROR = 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent';

const defined = <T extends object>(fields: T): Partial<T> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>;

export const logSyncScheduled = ({ enqueued, failed, inactive }: SyncScheduledLine, out: LogWrite = write): void =>
  out({ severity: 'INFO', message: SYNC_EVENTS.scheduled, enqueued, failed, inactive });

export const logSyncSkipped = ({ uid, sourceId, trigger, reason }: SyncSkippedLine, out: LogWrite = write): void =>
  out({ severity: 'INFO', message: SYNC_EVENTS.skipped, uid, sourceId, trigger, reason });

export const logSyncRun = (line: SyncRunLine, out: LogWrite = write): void =>
  out({
    severity: 'INFO',
    message: SYNC_EVENTS.run,
    ...defined({
      uid: line.uid,
      sourceId: line.sourceId,
      runId: line.runId,
      trigger: line.trigger,
      result: line.result,
      cause: line.cause,
      firstImport: line.firstImport,
      counts: line.counts,
      sent: line.sent,
      batch: line.batch,
      durationMs: line.durationMs,
    }),
  });

export const logSyncDocFailed = (line: SyncDocFailedLine, out: LogWrite = write): void =>
  out({
    severity: 'WARNING',
    message: SYNC_EVENTS.docFailed,
    ...defined({ uid: line.uid, sourceId: line.sourceId, runId: line.runId, trigger: line.trigger, case: line.case, status: line.status }),
  });

export const logSyncPaused = ({ uid, sourceId, failedRuns }: SyncPausedLine, out: LogWrite = write): void =>
  out({ severity: 'WARNING', message: SYNC_EVENTS.paused, uid, sourceId, failedRuns });

export const logRegenerationDropped = (line: RegenerationDroppedLine, out: LogWrite = write): void =>
  out({
    severity: 'WARNING',
    message: SYNC_EVENTS.regenerationDropped,
    ...defined({ uid: line.uid, sourceId: line.sourceId, runId: line.runId, trigger: line.trigger, ids: line.ids, limit: line.limit }),
  });

const nameOf = (error: unknown): string => (error instanceof Error && error.name !== '' ? error.name : 'Error');

export const logRefreshMarkNotRemoved = ({ uid, sourceId, error }: RefreshMarkNotRemovedLine, out: LogWrite = write): void =>
  out({ severity: 'WARNING', message: SYNC_EVENTS.refreshMarkNotRemoved, uid, sourceId, errorName: nameOf(error) });

const framesOf = (error: unknown): string[] => {
  if (!(error instanceof Error)) return [];
  const stack = error.stack ?? '';
  const frames = error.message === '' ? stack : stack.replace(error.message, '');
  return frames.split('\n').filter((line) => /^\s+at /.test(line));
};

export const logSyncError = (
  { uid, sourceId, runId, trigger, error }: SyncErrorLine,
  { write: out = write, count }: { write?: LogWrite; count: HealthCount },
): Promise<void> => {
  const name = nameOf(error);
  return logError({ write: out, count }, 'syncSource', {
    message: SYNC_EVENTS.error,
    '@type': REPORTED_ERROR,
    stack_trace: [`${name}: [message removed]`, ...framesOf(error)].join('\n'),
    ...defined({ uid, sourceId, runId, trigger }),
    errorName: name,
  });
};
