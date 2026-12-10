import { expect, test, vi } from 'vitest';
import { logSyncDocFailed, logSyncError, logSyncPaused, logSyncRun, logSyncSkipped, SYNC_EVENTS, type SyncRunLine } from './log.ts';

const ids = { uid: 'uid-1', sourceId: 'src-1', trigger: 'refresh' } as const;

const run: SyncRunLine = {
  ...ids,
  runId: 'run-1',
  result: 'ok',
  firstImport: false,
  counts: { sent: 2, written: 2, unchanged: 5 },
  sent: ['L01', 'L02'],
  batch: 'none',
  durationMs: 4200,
};

test('the event names live in one constant', () => {
  expect(SYNC_EVENTS).toEqual({
    scheduled: 'syncScheduled',
    skipped: 'syncSkipped',
    run: 'syncRun',
    docFailed: 'syncDocFailed',
    paused: 'syncPaused',
    error: 'syncError',
    modelCall: 'modelCall',
  });
});

test('a syncSkipped line holds the ids and the reason', () => {
  const write = vi.fn();
  logSyncSkipped({ ...ids, reason: 'leased' }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'syncSkipped', ...ids, reason: 'leased' });
});

test('a syncSkipped line carries the paused reason', () => {
  const write = vi.fn();
  logSyncSkipped({ ...ids, trigger: 'schedule', reason: 'paused' }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'syncSkipped', ...ids, trigger: 'schedule', reason: 'paused' });
});

test('a syncPaused line is a warning that holds only the fields of its row', () => {
  const write = vi.fn();
  logSyncPaused({ uid: 'uid-1', sourceId: 'src-1', failedRuns: 3, title: 'My private Doc' } as Parameters<typeof logSyncPaused>[0], write);
  const entry = write.mock.calls[0]?.[0];
  expect(entry).toEqual({ severity: 'WARNING', message: 'syncPaused', uid: 'uid-1', sourceId: 'src-1', failedRuns: 3 });
  expect(JSON.stringify(entry)).not.toContain('My private Doc');
});

test('a syncRun line holds only the fields of its row', () => {
  const write = vi.fn();
  logSyncRun({ ...run, title: 'My private Doc' } as SyncRunLine, write);
  expect(write).toHaveBeenCalledOnce();
  const entry = write.mock.calls[0]?.[0];
  expect(entry).toEqual({ severity: 'INFO', message: 'syncRun', ...run });
  expect(JSON.stringify(entry)).not.toContain('My private Doc');
});

test('a syncRun line carries the cause of a failed run', () => {
  const write = vi.fn();
  logSyncRun({ ...run, result: 'failed', cause: 'readError' }, write);
  expect(write.mock.calls[0]?.[0]).toMatchObject({ result: 'failed', cause: 'readError' });
});

test('a syncDocFailed line is a warning with the case and the status', () => {
  const write = vi.fn();
  logSyncDocFailed({ ...ids, runId: 'run-1', case: 'readError', status: 403 }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({
    severity: 'WARNING',
    message: 'syncDocFailed',
    ...ids,
    runId: 'run-1',
    case: 'readError',
    status: 403,
  });
});

test('a syncDocFailed line without a status holds none', () => {
  const write = vi.fn();
  logSyncDocFailed({ ...ids, runId: 'run-1', case: 'emptyBody' }, write);
  expect(Object.keys(write.mock.calls[0]?.[0])).not.toContain('status');
});

test('a syncError line holds the name and the frames and no message', () => {
  const write = vi.fn();
  const error = new TypeError('Anna wrote\nsecret text');
  error.stack = `TypeError: Anna wrote\nsecret text\n    at run (/srv/run.ts:10:5)\n    at task (/srv/source.ts:4:1)`;
  logSyncError({ ...ids, runId: 'run-1', error }, write);
  const entry = write.mock.calls[0]?.[0];
  expect(entry).toEqual({
    severity: 'ERROR',
    message: 'syncError',
    '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
    stack_trace: 'TypeError: [message removed]\n    at run (/srv/run.ts:10:5)\n    at task (/srv/source.ts:4:1)',
    ...ids,
    runId: 'run-1',
    errorName: 'TypeError',
  });
  expect(JSON.stringify(entry)).not.toContain('secret text');
});

test('a syncError line drops a message line that looks like a stack frame', () => {
  const write = vi.fn();
  const error = new Error('Anna wrote\n    at leak (secret text)');
  error.stack = `Error: Anna wrote\n    at leak (secret text)\n    at run (/srv/run.ts:10:5)`;
  logSyncError({ error }, write);
  const entry = write.mock.calls[0]?.[0];
  expect(entry.stack_trace).toBe('Error: [message removed]\n    at run (/srv/run.ts:10:5)');
  expect(JSON.stringify(entry)).not.toContain('secret text');
});

test('a syncError line for a thrown value that is no error holds a fixed name', () => {
  const write = vi.fn();
  logSyncError({ error: 'Anna wrote this' }, write);
  const entry = write.mock.calls[0]?.[0];
  expect(entry.stack_trace).toBe('Error: [message removed]');
  expect(entry.errorName).toBe('Error');
  expect(JSON.stringify(entry)).not.toContain('Anna');
});

test('a syncError line before the payload parsed holds no ids', () => {
  const write = vi.fn();
  logSyncError({ error: new Error('x') }, write);
  const keys = Object.keys(write.mock.calls[0]?.[0]);
  expect(keys).not.toContain('uid');
  expect(keys).not.toContain('sourceId');
  expect(keys).not.toContain('runId');
  expect(keys).not.toContain('trigger');
});
