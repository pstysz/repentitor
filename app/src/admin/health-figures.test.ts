import { expect, test } from 'vitest';
import { HEALTH_HOURS, healthFiguresOf, hourWindow } from './health-figures.ts';
import type { FailedSync, HealthInput } from './port.ts';
import { fakeHealthInput } from './test-port.tsx';

const AT = Date.UTC(2026, 11, 14, 10, 30);

const input = fakeHealthInput;

const bucket = (requests: number, failed: Record<string, number> = {}): HealthInput['usageHours'][string] => ({
  cost: 0,
  adminCost: 0,
  requests,
  failed,
});

const failedSync = (over: Partial<FailedSync> = {}): FailedSync => ({
  uid: 'u1',
  sourceId: 'doc-1',
  cause: undefined,
  failedRuns: 1,
  paused: false,
  at: undefined,
  held: 0,
  ...over,
});

test('the window holds the 24 UTC hours that end with the current hour', () => {
  const window = hourWindow(AT);
  expect(window).toHaveLength(HEALTH_HOURS);
  expect(window[0]).toBe('2026-12-13T11');
  expect(window.at(-1)).toBe('2026-12-14T10');
});

test('the window crosses a month and a year edge', () => {
  const window = hourWindow(Date.UTC(2027, 0, 1, 2));
  expect(window[0]).toBe('2026-12-31T03');
  expect(window.at(-1)).toBe('2027-01-01T02');
});

test('the counters sum the hours of the window and ignore the hours outside it', () => {
  const figures = healthFiguresOf(
    input({
      hours: {
        '2026-12-13T10': { errors: { syncSource: 9 }, sync: { failed: 9 }, docs: { ok: 9 }, fcm: { sent: 9 } },
        '2026-12-13T11': { errors: { syncSource: 2, clientError: 1 }, sync: { ok: 3, failed: 1 }, docs: { ok: 3, failed: 1 } },
        '2026-12-14T10': { errors: { syncSource: 1 }, sync: { ok: 1 }, docs: { ok: 1 }, fcm: { sent: 4, failed: 2 } },
      },
    }),
    AT,
  );
  expect(figures.errors).toEqual([
    { fn: 'beforeUserCreated', count: 0 },
    { fn: 'clientError', count: 1 },
    { fn: 'budgetHandler', count: 0 },
    { fn: 'setServiceState', count: 0 },
    { fn: 'syncSource', count: 3 },
  ]);
  expect(figures.sync).toEqual([
    { result: 'ok', count: 4 },
    { result: 'noChanges', count: 0 },
    { result: 'waiting', count: 0 },
    { result: 'limited', count: 0 },
    { result: 'deferred', count: 0 },
    { result: 'failed', count: 1 },
  ]);
  expect(figures.apis.docs).toEqual({ calls: 5, failures: 1, lastFailureAt: Date.UTC(2026, 11, 13, 11) });
  expect(figures.apis.fcm).toEqual({ calls: 6, failures: 2, lastFailureAt: Date.UTC(2026, 11, 14, 10) });
});

test('the last failure is the newest hour with a failure', () => {
  const figures = healthFiguresOf(
    input({
      hours: {
        '2026-12-13T12': { docs: { failed: 1 } },
        '2026-12-14T03': { docs: { ok: 5, failed: 2 } },
        '2026-12-14T09': { docs: { ok: 5 } },
      },
    }),
    AT,
  );
  expect(figures.apis.docs.lastFailureAt).toBe(Date.UTC(2026, 11, 14, 3));
});

test('an API without a failure has no last failure', () => {
  const figures = healthFiguresOf(input({ hours: { '2026-12-14T09': { docs: { ok: 5 } } } }), AT);
  expect(figures.apis.docs).toEqual({ calls: 5, failures: 0, lastFailureAt: undefined });
  expect(figures.apis.fcm).toEqual({ calls: 0, failures: 0, lastFailureAt: undefined });
});

test('the model requests and failures per class come from the usage hours of the window', () => {
  const figures = healthFiguresOf(
    input({
      usageHours: {
        '2026-12-13T10': bucket(50, { api: 9 }),
        '2026-12-13T11': bucket(10, { api: 1, schema: 2 }),
        '2026-12-14T10': bucket(5, { truncated: 1 }),
      },
    }),
    AT,
  );
  expect(figures.requests).toBe(15);
  expect(figures.failures).toEqual([
    { failureClass: 'refusal', count: 0 },
    { failureClass: 'truncated', count: 1 },
    { failureClass: 'stopped', count: 0 },
    { failureClass: 'schema', count: 2 },
    { failureClass: 'api', count: 1 },
  ]);
});

test('the Anthropic API counts the api failures only', () => {
  const figures = healthFiguresOf(
    input({
      usageHours: {
        '2026-12-13T11': bucket(10, { api: 1, schema: 2 }),
        '2026-12-14T10': bucket(5, { truncated: 1 }),
      },
    }),
    AT,
  );
  expect(figures.apis.anthropic).toEqual({ calls: 15, failures: 1, lastFailureAt: Date.UTC(2026, 11, 13, 11) });
});

test('the failed syncs list the newest first and the unknown time last', () => {
  const figures = healthFiguresOf(
    input({
      failedSyncs: [failedSync({ sourceId: 'a' }), failedSync({ sourceId: 'b', at: 200 }), failedSync({ sourceId: 'c', at: 300 })],
    }),
    AT,
  );
  expect(figures.failedSyncs.map(({ sourceId }) => sourceId)).toEqual(['c', 'b', 'a']);
});

test('empty input gives zero figures', () => {
  const figures = healthFiguresOf(input(), AT);
  expect(figures.requests).toBe(0);
  expect(figures.errors.every(({ count }) => count === 0)).toBe(true);
  expect(figures.sync.every(({ count }) => count === 0)).toBe(true);
  expect(figures.failures.every(({ count }) => count === 0)).toBe(true);
  expect(figures.failedSyncs).toEqual([]);
});
