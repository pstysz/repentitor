import type { Report } from '@repentitor/core/store/report';
import { describe, expect, test } from 'vitest';
import { CALL_TIMEOUT_MS } from '../model/call.ts';
import { reportTrigger, runsIssue, runsPatch, runsShipped } from './trigger.ts';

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

test('the trigger holds the model key and the GitHub App key', () => {
  expect(endpoint.secretEnvironmentVariables?.map((secret) => secret.key)).toEqual(['ANTHROPIC_API_KEY', 'GITHUB_ISSUES_APP']);
});

const report = (status: Report['status'], handling?: Report['handling']) => ({ status, ...(handling && { handling }) }) as Report;

const failed = (handling?: Report['handling']): Report => ({
  ...report('needs-code', handling),
  resolution: { at: 1, by: 'code', code: 'failed' },
});

describe('Report lifecycle step 5: which step runs', () => {
  test.each([
    ['a report that turns needs-code', report('open'), report('needs-code')],
    ['a new needs-code report', undefined, report('needs-code')],
    ['a changed retryAt on a needs-code report', report('needs-code', { retryAt: 1 }), report('needs-code', { retryAt: 2 })],
    ['a first retryAt on a needs-code report', report('needs-code'), report('needs-code', { retryAt: 2 })],
  ])('%s runs the issue step', (_name, before, after) => {
    expect(runsIssue(before, after)).toBe(true);
  });

  test.each([
    ['an update of a needs-code report without a retryAt change', report('needs-code'), report('needs-code', { claimedAt: 1 })],
    ['an unchanged retryAt', report('needs-code', { retryAt: 1 }), report('needs-code', { retryAt: 1, claimedAt: 1 })],
    ['a report that is not needs-code', report('open'), report('limited', { retryAt: 1 })],
    ['a report that turns issued', report('needs-code'), report('issued')],
    ['a report that turns needs-code with code failed', report('open'), failed()],
    ['a changed retryAt on a needs-code report with code failed', failed({ retryAt: 1 }), failed({ retryAt: 2 })],
  ])('%s does not run the issue step', (_name, before, after) => {
    expect(runsIssue(before, after)).toBe(false);
  });

  test.each([
    ['a changed retryAt on an open report', report('open'), report('open', { retryAt: 1 }), true],
    ['a changed retryAt on a limited report', report('limited'), report('limited', { retryAt: 1 }), true],
    ['a changed retryAt on a needs-code report', report('needs-code'), report('needs-code', { retryAt: 1 }), false],
    ['a new open report', undefined, report('open'), true],
    ['a report that turns needs-code', report('open'), report('needs-code'), false],
  ])('%s: the patch runs is %s', (_name, before, after, expected) => {
    expect(runsPatch(before, after)).toBe(expected);
  });

  test.each([
    ['a first retryAt on an issued report', report('issued'), report('issued', { retryAt: 1 })],
    ['a changed retryAt on an issued report', report('issued', { retryAt: 1 }), report('issued', { retryAt: 2 })],
  ])('%s runs the shipped step', (_name, before, after) => {
    expect(runsShipped(before, after)).toBe(true);
  });

  test.each([
    ['the write that turns a report issued', report('needs-code'), report('issued')],
    ['the write that turns a retried report issued', report('needs-code', { retryAt: 1 }), report('issued', { retryAt: 1 })],
    ['an unchanged retryAt', report('issued', { retryAt: 1 }), report('issued', { retryAt: 1, answeredAt: 1 })],
    ['a removed retryAt', report('issued', { retryAt: 1 }), report('issued')],
    ['a changed retryAt on a needs-code report', report('needs-code'), report('needs-code', { retryAt: 1 })],
    ['a changed retryAt on a fixed report', report('fixed'), report('fixed', { retryAt: 1 })],
  ])('%s does not run the shipped step', (_name, before, after) => {
    expect(runsShipped(before, after)).toBe(false);
  });
});
