import { expect, test, vi } from 'vitest';
import { type LogWrite, logModelCall } from '../model/log.ts';
import {
  logRefreshMarkNotRemoved,
  logRegenerationDropped,
  logSyncDocFailed,
  logSyncError,
  logSyncPaused,
  logSyncRun,
  logSyncScheduled,
  logSyncSkipped,
  SYNC_EVENTS,
  type SyncRunLine,
} from './log.ts';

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
    regenerationDropped: 'regenerationDropped',
    refreshMarkNotRemoved: 'refreshMarkNotRemoved',
    error: 'syncError',
    modelCall: 'modelCall',
  });
});

type EventKey = keyof typeof SYNC_EVENTS;
type Row = { severity: 'INFO' | 'WARNING' | 'ERROR'; fields: string[]; write: (out: LogWrite) => void | Promise<void> };

const errorDeps = (write: LogWrite, count = vi.fn().mockResolvedValue(undefined)) => ({ write, count });

const leak = { title: 'My private Doc' };
const LEAK_TEXT = 'My private Doc';
const ENVELOPE = ['severity', 'message', '@type', 'stack_trace'];

const rows: Record<EventKey, Row> = {
  scheduled: {
    severity: 'INFO',
    fields: ['enqueued', 'failed', 'inactive'],
    write: (out) => logSyncScheduled({ enqueued: 3, failed: 1, inactive: 2, ...leak }, out),
  },
  skipped: {
    severity: 'INFO',
    fields: ['uid', 'sourceId', 'trigger', 'reason'],
    write: (out) => logSyncSkipped({ ...ids, reason: 'leased', ...leak }, out),
  },
  run: {
    severity: 'INFO',
    fields: ['uid', 'sourceId', 'runId', 'trigger', 'result', 'cause', 'firstImport', 'counts', 'sent', 'batch', 'durationMs'],
    write: (out) => logSyncRun({ ...run, cause: 'readError', ...leak }, out),
  },
  docFailed: {
    severity: 'WARNING',
    fields: ['uid', 'sourceId', 'runId', 'trigger', 'case', 'status'],
    write: (out) => logSyncDocFailed({ ...ids, runId: 'run-1', case: 'readError', status: 403, ...leak }, out),
  },
  paused: {
    severity: 'WARNING',
    fields: ['uid', 'sourceId', 'failedRuns'],
    write: (out) => logSyncPaused({ uid: 'uid-1', sourceId: 'src-1', failedRuns: 3, ...leak }, out),
  },
  regenerationDropped: {
    severity: 'WARNING',
    fields: ['uid', 'sourceId', 'runId', 'trigger', 'ids', 'limit'],
    write: (out) =>
      logRegenerationDropped(
        { ...ids, runId: 'run-1', ids: ['L01'], limit: 'learnerShare', ...leak } as Parameters<typeof logRegenerationDropped>[0],
        out,
      ),
  },
  refreshMarkNotRemoved: {
    severity: 'WARNING',
    fields: ['uid', 'sourceId', 'errorName'],
    write: (out) => logRefreshMarkNotRemoved({ uid: 'uid-1', sourceId: 'src-1', error: new Error(LEAK_TEXT), ...leak }, out),
  },
  error: {
    severity: 'ERROR',
    fields: ['uid', 'sourceId', 'runId', 'trigger', 'errorName'],
    write: (out) => logSyncError({ ...ids, runId: 'run-1', error: new Error(LEAK_TEXT), ...leak }, errorDeps(out)),
  },
  modelCall: {
    severity: 'INFO',
    fields: [
      'uid',
      'taskClass',
      'model',
      'effort',
      'promptVersion',
      'inputTokens',
      'outputTokens',
      'thinkingTokens',
      'cacheWriteTokens',
      'cacheReadTokens',
      'durationMs',
      'costUsd',
      'result',
    ],
    write: (out) =>
      logModelCall(
        {
          uid: 'uid-1',
          taskClass: 'lesson',
          model: 'model-1',
          effort: 'low',
          promptVersion: 1,
          inputTokens: 100,
          outputTokens: 50,
          thinkingTokens: null,
          cacheWriteTokens: 0,
          cacheReadTokens: 0,
          durationMs: 1200,
          costUsd: 0.01,
          result: 'ok',
          ...leak,
        },
        out,
      ),
  },
};

const eventKeys = Object.keys(rows) as EventKey[];

test('the field table has one row per event', () => {
  expect(eventKeys.toSorted()).toEqual(Object.keys(SYNC_EVENTS).toSorted());
});

test.each(eventKeys)('the %s line holds only the fields of its row', async (key) => {
  const write = vi.fn();
  const row = rows[key];
  await row.write(write);
  expect(write).toHaveBeenCalledOnce();
  const entry = write.mock.calls[0]?.[0];
  const allowed = new Set([...ENVELOPE, ...row.fields]);
  expect(Object.keys(entry).filter((field) => !allowed.has(field))).toEqual([]);
  expect(entry.severity).toBe(row.severity);
  expect(entry.message).toBe(SYNC_EVENTS[key]);
  expect(JSON.stringify(entry)).not.toContain(LEAK_TEXT);
});

test('syncError is the only ERROR line', () => {
  expect(eventKeys.filter((key) => rows[key].severity === 'ERROR')).toEqual(['error']);
});

test('a syncScheduled line holds the counts of enqueued and failed tasks and of inactive accounts', () => {
  const write = vi.fn();
  logSyncScheduled({ enqueued: 3, failed: 1, inactive: 2 }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'syncScheduled', enqueued: 3, failed: 1, inactive: 2 });
});

test('a syncRun line holds the sent section ids', () => {
  const write = vi.fn();
  logSyncRun(run, write);
  expect(write.mock.calls[0]?.[0].sent).toEqual(['L01', 'L02']);
});

test('a syncSkipped line holds the ids and the reason', () => {
  const write = vi.fn();
  logSyncSkipped({ ...ids, reason: 'leased' }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'syncSkipped', ...ids, reason: 'leased' });
});

test('a syncSkipped line carries the deferred reason', () => {
  const write = vi.fn();
  logSyncSkipped({ ...ids, trigger: 'schedule', reason: 'deferred' }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'syncSkipped', ...ids, trigger: 'schedule', reason: 'deferred' });
});

test('a syncRun line carries the deferred result', () => {
  const write = vi.fn();
  logSyncRun({ ...run, result: 'deferred' }, write);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({ message: 'syncRun', result: 'deferred' }));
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

test('a regenerationDropped line holds the ids and the limit', () => {
  const write = vi.fn();
  logRegenerationDropped({ uid: 'uid-1', sourceId: 'src-1', runId: 'run-1', trigger: 'schedule', ids: ['L01', 'L02'], limit: 'learnerShare' }, write);
  expect(write).toHaveBeenCalledExactlyOnceWith({
    severity: 'WARNING',
    message: 'regenerationDropped',
    uid: 'uid-1',
    sourceId: 'src-1',
    runId: 'run-1',
    trigger: 'schedule',
    ids: ['L01', 'L02'],
    limit: 'learnerShare',
  });
});

test('a regenerationDropped line without a limit holds none', () => {
  const write = vi.fn();
  logRegenerationDropped({ uid: 'uid-1', sourceId: 'src-1', runId: 'run-1', trigger: 'schedule', ids: ['L01'] }, write);
  expect(Object.keys(write.mock.calls[0]?.[0])).not.toContain('limit');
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

test('a syncError line holds the name and the frames and no message', async () => {
  const write = vi.fn();
  const error = new TypeError('Anna wrote\nsecret text');
  error.stack = `TypeError: Anna wrote\nsecret text\n    at run (/srv/run.ts:10:5)\n    at task (/srv/source.ts:4:1)`;
  await logSyncError({ ...ids, runId: 'run-1', error }, errorDeps(write));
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

test('a syncError line drops a message line that looks like a stack frame', async () => {
  const write = vi.fn();
  const error = new Error('Anna wrote\n    at leak (secret text)');
  error.stack = `Error: Anna wrote\n    at leak (secret text)\n    at run (/srv/run.ts:10:5)`;
  await logSyncError({ error }, errorDeps(write));
  const entry = write.mock.calls[0]?.[0];
  expect(entry.stack_trace).toBe('Error: [message removed]\n    at run (/srv/run.ts:10:5)');
  expect(JSON.stringify(entry)).not.toContain('secret text');
});

test('a syncError line for a thrown value that is no error holds a fixed name', async () => {
  const write = vi.fn();
  await logSyncError({ error: 'Anna wrote this' }, errorDeps(write));
  const entry = write.mock.calls[0]?.[0];
  expect(entry.stack_trace).toBe('Error: [message removed]');
  expect(entry.errorName).toBe('Error');
  expect(JSON.stringify(entry)).not.toContain('Anna');
});

test('a syncError line before the payload parsed holds no ids', async () => {
  const write = vi.fn();
  await logSyncError({ error: new Error('x') }, errorDeps(write));
  const keys = Object.keys(write.mock.calls[0]?.[0]);
  expect(keys).not.toContain('uid');
  expect(keys).not.toContain('sourceId');
  expect(keys).not.toContain('runId');
  expect(keys).not.toContain('trigger');
});

test('a syncError line counts one error of syncSource after the line', async () => {
  const order: string[] = [];
  const write = vi.fn(() => void order.push('write'));
  const count = vi.fn(async () => void order.push('count'));
  await logSyncError({ ...ids, error: new Error('x') }, { write, count });
  expect(order).toEqual(['write', 'count']);
  expect(count).toHaveBeenCalledExactlyOnceWith({ errors: { syncSource: 1 } });
});
