import { FUNCTIONS_REGION, TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import { Expression } from 'firebase-functions/params';
import { onCall } from 'firebase-functions/v2/https';
import { expect, test, vi } from 'vitest';
import * as functions from './index.ts';
import { SCHEDULED_FUNCTIONS } from './platform/service-state.ts';

vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

const onCallCalls = [...vi.mocked(onCall).mock.calls];

type Endpoint = {
  callableTrigger?: unknown;
  secretEnvironmentVariables?: unknown[];
  serviceAccountEmail?: string | Expression<string>;
  scheduleTrigger?: unknown;
  taskQueueTrigger?: unknown;
  region?: string[];
};

// https://cloud.google.com/tasks/docs/locations
const CLOUD_TASKS_EUROPE_LOCATIONS: readonly string[] = ['europe-central2', 'europe-west1', 'europe-west2', 'europe-west3', 'europe-west6'];

const FULL_EMAIL = /^[a-z][-a-z0-9]*@(\{\{ params\.PROJECT_ID \}\}|[a-z][-a-z0-9]*)\.iam\.gserviceaccount\.com$/;

test('every callable passes enforceAppCheck true to onCall', () => {
  const callables = Object.values(functions).filter((fn) => (fn as { __endpoint: Endpoint }).__endpoint.callableTrigger !== undefined);
  expect(callables.length).toBeGreaterThan(0);
  expect(onCallCalls).toHaveLength(callables.length);
  onCallCalls.forEach(([options], index) => {
    expect(options, `onCall call ${index}`).toMatchObject({ enforceAppCheck: true });
  });
});

test('SCHEDULED_FUNCTIONS names exactly the scheduled exports', () => {
  const scheduled = Object.entries(functions)
    .filter(([, fn]) => (fn as { __endpoint: Endpoint }).__endpoint.scheduleTrigger !== undefined)
    .map(([name]) => name);
  expect(scheduled.sort()).toEqual([...SCHEDULED_FUNCTIONS].sort());
});

test('every function with secrets sets a full service account email', () => {
  const withSecrets = Object.entries(functions)
    .map(([name, fn]) => [name, (fn as { __endpoint: Endpoint }).__endpoint] as const)
    .filter(([, endpoint]) => (endpoint.secretEnvironmentVariables ?? []).length > 0);
  expect(withSecrets.length).toBeGreaterThan(0);
  for (const [name, endpoint] of withSecrets) {
    const email = endpoint.serviceAccountEmail;
    const value = email instanceof Expression ? email.toCEL() : email;
    expect(value, name).toMatch(FULL_EMAIL);
  }
});

test('name a task queue region that Cloud Tasks offers', () => {
  expect(CLOUD_TASKS_EUROPE_LOCATIONS).toContain(TASK_QUEUE_REGION);
  expect(CLOUD_TASKS_EUROPE_LOCATIONS).not.toContain(FUNCTIONS_REGION);
});

const taskFunctions = () =>
  Object.entries(functions)
    .map(([name, fn]) => [name, (fn as { __endpoint: Endpoint }).__endpoint] as const)
    .filter(([, endpoint]) => endpoint.taskQueueTrigger !== undefined);

test('every task queue function runs in a Cloud Tasks location', () => {
  const withQueue = taskFunctions();
  expect(withQueue.length).toBeGreaterThan(0);
  for (const [name, endpoint] of withQueue) {
    expect(endpoint.region?.length, name).toBeGreaterThan(0);
    for (const region of endpoint.region ?? []) {
      expect(CLOUD_TASKS_EUROPE_LOCATIONS, name).toContain(region);
    }
  }
});

test('every task queue function runs in the task queue region', () => {
  const withQueue = taskFunctions();
  expect(withQueue.length).toBeGreaterThan(0);
  for (const [name, endpoint] of withQueue) {
    expect(endpoint.region, name).toEqual([TASK_QUEUE_REGION]);
  }
});

test('every function that sets a service account uses a full email', () => {
  const withAccount = Object.entries(functions)
    .map(([name, fn]) => [name, (fn as { __endpoint: Endpoint }).__endpoint] as const)
    .filter(([, endpoint]) => endpoint.serviceAccountEmail !== undefined);
  expect(withAccount.length).toBeGreaterThan(0);
  for (const [name, endpoint] of withAccount) {
    const email = endpoint.serviceAccountEmail;
    const value = email instanceof Expression ? email.toCEL() : email;
    expect(value, name).toMatch(FULL_EMAIL);
  }
});
