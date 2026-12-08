import { Expression } from 'firebase-functions/params';
import { expect, test } from 'vitest';
import * as functions from './index.ts';

type Endpoint = { secretEnvironmentVariables?: unknown[]; serviceAccountEmail?: string | Expression<string> };

const FULL_EMAIL = /^[a-z][-a-z0-9]*@(\{\{ params\.PROJECT_ID \}\}|[a-z][-a-z0-9]*)\.iam\.gserviceaccount\.com$/;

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
