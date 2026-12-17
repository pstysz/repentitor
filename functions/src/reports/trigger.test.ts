import { expect, test } from 'vitest';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import { reportTrigger } from './trigger.ts';

type Endpoint = {
  timeoutSeconds?: number;
  maxInstances?: number;
  secretEnvironmentVariables?: { key: string }[];
  eventTrigger?: { retry?: boolean };
};

const endpoint = (reportTrigger as unknown as { __endpoint: Endpoint }).__endpoint;

test('the trigger timeout exceeds the model call timeout and stays under the event maximum', () => {
  expect(endpoint.timeoutSeconds).toBeGreaterThan(CALL_TIMEOUT_MS / 1000);
  expect(endpoint.timeoutSeconds).toBeLessThanOrEqual(540);
});

test('the trigger runs at most 2 instances', () => {
  expect(endpoint.maxInstances).toBe(2);
});

test('the trigger retries a failed run', () => {
  expect(endpoint.eventTrigger?.retry).toBe(true);
});

test('the trigger holds the model key', () => {
  expect(endpoint.secretEnvironmentVariables?.map((secret) => secret.key)).toEqual(['ANTHROPIC_API_KEY']);
});
