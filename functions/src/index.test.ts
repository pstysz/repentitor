import { Expression } from 'firebase-functions/params';
import { onCall } from 'firebase-functions/v2/https';
import { expect, test, vi } from 'vitest';
import * as functions from './index.ts';

vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

const onCallCalls = [...vi.mocked(onCall).mock.calls];

type Endpoint = {
  callableTrigger?: unknown;
  secretEnvironmentVariables?: unknown[];
  serviceAccountEmail?: string | Expression<string>;
};

const FULL_EMAIL = /^[a-z][-a-z0-9]*@(\{\{ params\.PROJECT_ID \}\}|[a-z][-a-z0-9]*)\.iam\.gserviceaccount\.com$/;

test('every callable passes enforceAppCheck true to onCall', () => {
  const callables = Object.values(functions).filter((fn) => (fn as { __endpoint: Endpoint }).__endpoint.callableTrigger !== undefined);
  expect(callables.length).toBeGreaterThan(0);
  expect(onCallCalls).toHaveLength(callables.length);
  onCallCalls.forEach(([options], index) => {
    expect(options, `onCall call ${index}`).toMatchObject({ enforceAppCheck: true });
  });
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
