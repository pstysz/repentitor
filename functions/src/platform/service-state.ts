import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { projectID } from 'firebase-functions/params';
import { adcAccessToken } from '../grant/kms.ts';

export const SCHEDULED_FUNCTIONS = ['syncSchedule', 'reminders', 'dailySum', 'reportRetry'] as const;

const SCHEDULER_URL = 'https://cloudscheduler.googleapis.com/v1';
const REQUEST_TIMEOUT_MS = 10_000;

export const jobName = (project: string, fn: string): string =>
  `projects/${project}/locations/${FUNCTIONS_REGION}/jobs/firebase-schedule-${fn}-${FUNCTIONS_REGION}`;

export type CloudScheduler = {
  pause(): Promise<void>;
  resume(): Promise<void>;
};

type SchedulerDeps = { fetch: typeof fetch; token: () => Promise<string>; project: string };

export const cloudScheduler = ({ fetch: fetchImpl, token, project }: SchedulerDeps): CloudScheduler => {
  const request = async (url: string, method: 'GET' | 'POST'): Promise<Response> => {
    const response = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${await token()}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Cloud Scheduler ${method} failed with HTTP ${response.status}`);
    return response;
  };

  const change = async (from: 'ENABLED' | 'PAUSED', verb: 'pause' | 'resume'): Promise<void> => {
    const apply = async (fn: string): Promise<void> => {
      const url = `${SCHEDULER_URL}/${jobName(project, fn)}`;
      const job = (await (await request(url, 'GET')).json()) as { state?: unknown };
      if (job.state === from) await request(`${url}:${verb}`, 'POST');
    };
    const results = await Promise.allSettled(SCHEDULED_FUNCTIONS.map(apply));
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed > 0) throw new Error(`Cloud Scheduler ${verb} failed for ${failed} of ${SCHEDULED_FUNCTIONS.length} jobs`);
  };

  return { pause: () => change('ENABLED', 'pause'), resume: () => change('PAUSED', 'resume') };
};

export const liveCloudScheduler = (): CloudScheduler =>
  cloudScheduler({ fetch: globalThis.fetch, token: adcAccessToken, project: projectID.value() });
