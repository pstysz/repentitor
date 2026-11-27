import { write } from 'firebase-functions/logger';
import { onCall } from 'firebase-functions/v2/https';
import { beforeEach, expect, test, vi } from 'vitest';
import { createClientErrorSink } from './client-error.ts';

vi.mock('firebase-functions/logger', () => ({ write: vi.fn() }));
vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

const onCallCalls = [...vi.mocked(onCall).mock.calls];

const payload = { name: 'TypeError', frames: ['    at f (https://x/app.js:1:2)'], route: '/lesson/L01', version: '0.2.0' };

let clock = 0;
const readConfig = vi.fn<() => Promise<unknown>>();
const sink = () => createClientErrorSink({ readConfig, now: () => clock });

beforeEach(() => {
  vi.clearAllMocks();
  clock = 0;
  readConfig.mockResolvedValue(undefined);
});

test('refuses a call without an account', async () => {
  await expect(sink()(undefined, payload)).rejects.toMatchObject({ code: 'unauthenticated' });
  expect(write).not.toHaveBeenCalled();
});

test('refuses an invalid payload', async () => {
  await expect(sink()('uid-1', { ...payload, message: 'secret' })).rejects.toMatchObject({ code: 'invalid-argument' });
  expect(write).not.toHaveBeenCalled();
});

test('refuses in hardStop', async () => {
  readConfig.mockResolvedValue({ serviceState: 'hardStop' });
  await expect(sink()('uid-1', payload)).rejects.toMatchObject({ code: 'unavailable' });
  expect(write).not.toHaveBeenCalled();
});

test('writes one Error Reporting entry', async () => {
  await sink()('uid-1', payload);
  expect(write).toHaveBeenCalledOnce();
  expect(write).toHaveBeenCalledWith({
    severity: 'ERROR',
    message: 'TypeError: [message removed]\n    at f (https://x/app.js:1:2)',
    '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
    serviceContext: { service: 'app', version: '0.2.0' },
    context: { user: 'uid-1', httpRequest: { url: '/lesson/L01' } },
  });
});

test('drops the 21st call of a uid within an hour', async () => {
  const report = sink();
  for (let i = 0; i < 20; i += 1) await report('uid-1', payload);
  expect(write).toHaveBeenCalledTimes(20);
  await expect(report('uid-1', payload)).resolves.toBeUndefined();
  expect(write).toHaveBeenCalledTimes(20);
  await report('uid-2', payload);
  expect(write).toHaveBeenCalledTimes(21);
  clock = 3_600_000;
  await report('uid-1', payload);
  expect(write).toHaveBeenCalledTimes(22);
});

test('caches the config for 60 s', async () => {
  const report = sink();
  await report('uid-1', payload);
  clock = 59_999;
  await report('uid-1', payload);
  expect(readConfig).toHaveBeenCalledTimes(1);
  clock = 60_000;
  await report('uid-1', payload);
  expect(readConfig).toHaveBeenCalledTimes(2);
});

test('does not cache a failed read', async () => {
  const report = sink();
  readConfig.mockRejectedValueOnce(new Error('down'));
  await expect(report('uid-1', payload)).rejects.toMatchObject({ code: 'unavailable' });
  expect(write).not.toHaveBeenCalled();
  await report('uid-1', payload);
  expect(readConfig).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenCalledOnce();
});

test('the callable does not enforce App Check', () => {
  expect(onCallCalls).toContainEqual([expect.objectContaining({ enforceAppCheck: false }), expect.any(Function)]);
});
