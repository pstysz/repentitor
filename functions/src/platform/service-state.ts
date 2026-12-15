import { setServiceStateInput } from '@repentitor/core/platform/admin-actions';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { type PlatformConfig, serviceStateOf } from '@repentitor/core/store/platform-config';
import type { DocumentReference } from 'firebase-admin/firestore';
import { write as logWrite } from 'firebase-functions/logger';
import { projectID } from 'firebase-functions/params';
import { HttpsError } from 'firebase-functions/v2/https';
import { type AdminActionDefinition, adminAction } from '../admin/action.ts';
import { adcAccessToken } from '../grant/kms.ts';
import type { LogWrite } from '../model/log.ts';
import { healthCount, logError } from './log-error.ts';

export const SCHEDULED_FUNCTIONS = ['syncSchedule', 'reminders', 'dailySum', 'reportRetry'] as const;

const SCHEDULER_URL = 'https://cloudscheduler.googleapis.com/v1';
const REQUEST_TIMEOUT_MS = 10_000;

export const jobName = (project: string, fn: string): string =>
  `projects/${project}/locations/${FUNCTIONS_REGION}/jobs/firebase-schedule-${fn}-${FUNCTIONS_REGION}`;

export type CloudScheduler = {
  pause(): Promise<void>;
  resume(): Promise<void>;
};

export class SchedulerFailure extends Error {
  readonly failed: number;
  readonly statuses: number[];

  constructor(verb: 'pause' | 'resume', failed: number, statuses: number[] = []) {
    super(`Cloud Scheduler ${verb} failed for ${failed} of ${SCHEDULED_FUNCTIONS.length} jobs`);
    this.name = 'SchedulerFailure';
    this.failed = failed;
    this.statuses = statuses;
  }
}

class SchedulerHttpError extends Error {
  readonly status: number;

  constructor(method: 'GET' | 'POST', status: number) {
    super(`Cloud Scheduler ${method} failed with HTTP ${status}`);
    this.status = status;
  }
}

type SchedulerDeps = { fetch: typeof fetch; token: () => Promise<string>; project: string };

export const cloudScheduler = ({ fetch: fetchImpl, token, project }: SchedulerDeps): CloudScheduler => {
  const request = async (url: string, method: 'GET' | 'POST'): Promise<Response> => {
    const response = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${await token()}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {
      throw new SchedulerHttpError(method, 0);
    });
    if (!response.ok) throw new SchedulerHttpError(method, response.status);
    return response;
  };

  const change = async (from: 'ENABLED' | 'PAUSED', verb: 'pause' | 'resume'): Promise<void> => {
    const apply = async (fn: string): Promise<void> => {
      const url = `${SCHEDULER_URL}/${jobName(project, fn)}`;
      const job = (await (await request(url, 'GET')).json()) as { state?: unknown };
      if (job.state === from) await request(`${url}:${verb}`, 'POST');
    };
    const results = await Promise.allSettled(SCHEDULED_FUNCTIONS.map(apply));
    const statuses = results
      .flatMap((result) => (result.status === 'rejected' ? [result.reason instanceof SchedulerHttpError ? result.reason.status : 0] : []))
      .sort((a, b) => a - b);
    if (statuses.length > 0) throw new SchedulerFailure(verb, statuses.length, statuses);
  };

  return { pause: () => change('ENABLED', 'pause'), resume: () => change('PAUSED', 'resume') };
};

const liveCloudScheduler = (): CloudScheduler => cloudScheduler({ fetch: globalThis.fetch, token: adcAccessToken, project: projectID.value() });

type ServiceState = NonNullable<PlatformConfig['serviceState']>;
type SchedulerStep = 'pause' | 'resume';

const stepOf = (from: ServiceState, to: ServiceState): SchedulerStep | undefined => {
  if (to === 'hardStop') return 'pause';
  return from === 'hardStop' ? 'resume' : undefined;
};

export const applySchedulerStep = async (scheduler: CloudScheduler, ref: DocumentReference, step: SchedulerStep): Promise<void> => {
  await scheduler[step]();
  const latest = serviceStateOf((await ref.get()).data()) === 'hardStop' ? 'pause' : 'resume';
  if (latest !== step) await scheduler[latest]();
};

export const createSetServiceStateAction = ({
  scheduler,
  write = logWrite,
}: {
  scheduler: CloudScheduler;
  write?: LogWrite;
}): AdminActionDefinition<{ state: ServiceState }, void> => ({
  name: 'setServiceState',
  input: setServiceStateInput,
  run: async ({ db, input: { state }, audit }) => {
    const ref = db.doc(platformConfigPath());
    const planned = await db.runTransaction(async (tx) => {
      const from = serviceStateOf((await tx.get(ref)).data());
      const step = stepOf(from, state);
      tx.set(ref, { serviceState: state }, { merge: true });
      const note = { details: { state, from } };
      if (step === undefined) {
        audit.inTransaction(tx, note);
        return undefined;
      }
      return { step, settle: audit.inTransaction(tx, note, { pending: true }) };
    });
    if (planned === undefined) return;
    try {
      await applySchedulerStep(scheduler, ref, planned.step);
    } catch (error) {
      await logError({ write, count: healthCount({ db, now: Date.now, write }) }, 'setServiceState', {
        message: 'serviceStateSchedulerFailed',
        state,
        failed: error instanceof SchedulerFailure ? error.failed : SCHEDULED_FUNCTIONS.length,
      });
      await planned.settle({ failed: 'unavailable' });
      throw new HttpsError('unavailable', 'SCHEDULER_FAILED');
    }
    await planned.settle('ok');
  },
});

export const lazyScheduler: CloudScheduler = {
  pause: () => liveCloudScheduler().pause(),
  resume: () => liveCloudScheduler().resume(),
};

export const setServiceState = adminAction(createSetServiceStateAction({ scheduler: lazyScheduler }));
