import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import deployWorkflow from '../../../.github/workflows/deploy.yml?raw';
import { cloudScheduler, jobName, SCHEDULED_FUNCTIONS, SchedulerFailure } from './service-state.ts';

const PROJECT = 'demo-project';
const API = 'https://cloudscheduler.googleapis.com/v1';

const urlOf = (fn: string): string => `${API}/projects/${PROJECT}/locations/${FUNCTIONS_REGION}/jobs/firebase-schedule-${fn}-${FUNCTIONS_REGION}`;

type Call = { url: string; init: RequestInit };

type Failure = 'http' | 'network' | { GET?: number; POST?: number };

const statusOf = (failure: Failure | undefined, method: string | undefined): number | undefined => {
  if (failure === 'http') return 503;
  return typeof failure === 'object' ? failure[method === 'POST' ? 'POST' : 'GET'] : undefined;
};

const stubFetch = (states: Record<string, string>, failing: Record<string, Failure> = {}) => {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    calls.push({ url: target, init: init ?? {} });
    const fn = SCHEDULED_FUNCTIONS.find((name) => target.includes(`firebase-schedule-${name}-`));
    const failure = fn === undefined ? undefined : failing[fn];
    if (failure === 'network') throw new TypeError('fetch failed');
    const status = statusOf(failure, init?.method);
    if (status !== undefined) return new Response('{}', { status });
    if (init?.method === 'POST') return new Response('{}', { status: 200 });
    return new Response(JSON.stringify({ state: fn === undefined ? 'UNKNOWN' : states[fn] }), { status: 200 });
  });
  return { fetchStub, calls };
};

const allIn = (state: string): Record<string, string> => Object.fromEntries(SCHEDULED_FUNCTIONS.map((fn) => [fn, state]));
const client = (fetchStub: typeof fetch) => cloudScheduler({ fetch: fetchStub, token: async () => 'token-1', project: PROJECT });
const posts = (calls: Call[]): string[] => calls.filter((call) => call.init.method === 'POST').map((call) => call.url);

describe('SCHEDULED_FUNCTIONS', () => {
  test('names the four scheduled jobs', () => {
    expect(SCHEDULED_FUNCTIONS).toEqual(['syncSchedule', 'reminders', 'dailySum', 'reportRetry']);
  });
});

describe('jobName', () => {
  test('builds the Firebase job resource name', () => {
    expect(jobName('p1', 'reminders')).toBe(`projects/p1/locations/${FUNCTIONS_REGION}/jobs/firebase-schedule-reminders-${FUNCTIONS_REGION}`);
  });
});

describe('deploy.yml', () => {
  test('after the live version check, job production runs the reportRetry job and never fails on it', () => {
    const production = deployWorkflow.slice(deployWorkflow.indexOf('\n  production:\n'));
    const steps = production.split('\n      - ');
    const check = steps.findIndex((step) => step.startsWith('name: Check the live version\n'));
    const recheck = steps.findIndex((step) => step.startsWith('name: Recheck the reports of shipped issues\n'));
    const lines = steps[recheck]?.split('\n').map((line) => line.trim());

    expect(check).toBeGreaterThan(0);
    expect(recheck).toBeGreaterThan(check);
    expect(lines).toEqual(expect.arrayContaining(['continue-on-error: true', 'timeout-minutes: 1']));
    expect(steps[recheck]).toContain(`gcloud scheduler jobs run ${jobName('p1', 'reportRetry').split('/').at(-1)} --location=${FUNCTIONS_REGION} `);
  });
});

describe('cloudScheduler', () => {
  test('pause posts :pause for ENABLED jobs only', async () => {
    const { fetchStub, calls } = stubFetch({ syncSchedule: 'ENABLED', reminders: 'PAUSED', dailySum: 'DISABLED', reportRetry: 'ENABLED' });
    await client(fetchStub).pause();
    expect(posts(calls).sort()).toEqual([`${urlOf('reportRetry')}:pause`, `${urlOf('syncSchedule')}:pause`]);
  });

  test('resume posts :resume for PAUSED jobs only', async () => {
    const { fetchStub, calls } = stubFetch({ syncSchedule: 'ENABLED', reminders: 'PAUSED', dailySum: 'DISABLED', reportRetry: 'PAUSED' });
    await client(fetchStub).resume();
    expect(posts(calls).sort()).toEqual([`${urlOf('reminders')}:resume`, `${urlOf('reportRetry')}:resume`]);
  });

  test('reads every job with GET before it posts', async () => {
    const { fetchStub, calls } = stubFetch(allIn('ENABLED'));
    await client(fetchStub).pause();
    const gets = calls.filter((call) => call.init.method === undefined || call.init.method === 'GET').map((call) => call.url);
    expect(gets.sort()).toEqual(SCHEDULED_FUNCTIONS.map(urlOf).sort());
    for (const fn of SCHEDULED_FUNCTIONS) {
      const own = calls.filter((call) => call.url.startsWith(urlOf(fn)));
      expect(own.map((call) => call.init.method ?? 'GET')).toEqual(['GET', 'POST']);
    }
  });

  test('every request carries the bearer token and an abort signal', async () => {
    const { fetchStub, calls } = stubFetch(allIn('PAUSED'));
    await client(fetchStub).resume();
    expect(calls).toHaveLength(SCHEDULED_FUNCTIONS.length * 2);
    for (const { init } of calls) {
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-1');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  test('pause posts nothing when no job is ENABLED', async () => {
    const { fetchStub, calls } = stubFetch(allIn('PAUSED'));
    await client(fetchStub).pause();
    expect(posts(calls)).toEqual([]);
  });

  test('a non-2xx answer fails the job, the others still run, then it throws with the count', async () => {
    const { fetchStub, calls } = stubFetch(allIn('ENABLED'), { reminders: 'http' });
    await expect(client(fetchStub).pause()).rejects.toMatchObject({ failed: 1, message: expect.stringContaining('1 of 4') });
    expect(posts(calls)).toHaveLength(3);
  });

  test('a network error fails the job, the others still run, then it throws with the count', async () => {
    const { fetchStub, calls } = stubFetch(allIn('PAUSED'), { dailySum: 'network', reportRetry: 'network' });
    await expect(client(fetchStub).resume()).rejects.toThrow('2 of 4');
    expect(posts(calls)).toHaveLength(2);
  });

  test('a failure carries the sorted HTTP status of each failed job', async () => {
    const { fetchStub } = stubFetch(allIn('ENABLED'), { syncSchedule: { GET: 403 }, dailySum: { POST: 401 } });
    await expect(client(fetchStub).pause()).rejects.toMatchObject({ name: 'SchedulerFailure', failed: 2, statuses: [401, 403] });
  });

  test('a network error counts as status 0', async () => {
    const { fetchStub } = stubFetch(allIn('PAUSED'), { reminders: 'network' });
    await expect(client(fetchStub).resume()).rejects.toMatchObject({ failed: 1, statuses: [0] });
  });

  test('a failure built without statuses holds none', () => {
    expect(new SchedulerFailure('pause', 2).statuses).toEqual([]);
  });

  test('a job in any other state is left alone', async () => {
    const { fetchStub, calls } = stubFetch({ ...allIn('PAUSED'), syncSchedule: 'UPDATE_FAILED' });
    await client(fetchStub).pause();
    await client(fetchStub).resume();
    expect(posts(calls).sort()).toEqual(
      SCHEDULED_FUNCTIONS.filter((fn) => fn !== 'syncSchedule')
        .map((fn) => `${urlOf(fn)}:resume`)
        .sort(),
    );
  });
});

describe('cloudScheduler timeouts', () => {
  const timeouts: number[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    timeouts.length = 0;
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      timeouts.push(ms);
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
      }, ms);
      return controller.signal;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const hangs = vi.fn(
    (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason);
        });
      }),
  );

  test.each(['pause', 'resume'] as const)('%s rejects after 10 s and not before, with all four jobs tried', async (action) => {
    hangs.mockClear();
    const result = client(hangs)
      [action]()
      .then(
        () => 'resolved',
        (error: Error) => error.message,
      );
    await vi.advanceTimersByTimeAsync(9_999);
    expect(hangs).toHaveBeenCalledTimes(SCHEDULED_FUNCTIONS.length);
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toContain('4 of 4');
    expect(timeouts).toEqual(SCHEDULED_FUNCTIONS.map(() => 10_000));
  });

  test.each(['pause', 'resume'] as const)('%s takes at most 20 s when the read is slow and the post hangs', async (action) => {
    const state = action === 'pause' ? 'ENABLED' : 'PAUSED';
    const slowRead = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') return hangs(url, init);
      return new Promise<Response>((resolve) => {
        setTimeout(() => {
          resolve(new Response(JSON.stringify({ state }), { status: 200 }));
        }, 9_999);
      });
    });
    const result = client(slowRead)
      [action]()
      .then(
        () => 'resolved',
        (error: Error) => error.message,
      );
    await vi.advanceTimersByTimeAsync(19_998);
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await expect(result).resolves.toContain('4 of 4');
  });
});
