import { expect, test, vi } from 'vitest';
import { logModelCall, logModelCallRejected, type ModelCallLine, type ModelCallRejectedLine } from './log.ts';

const line: ModelCallLine = {
  uid: 'uid-1',
  taskClass: 'check',
  model: 'claude-sonnet-5-5',
  effort: 'low',
  promptVersion: 3,
  inputTokens: 120,
  outputTokens: 40,
  thinkingTokens: null,
  cacheWriteTokens: 0,
  cacheReadTokens: 100,
  durationMs: 850,
  costUsd: 0.0012,
  result: 'ok',
};

const rejected: ModelCallRejectedLine = { uid: 'uid-1', taskClass: 'hint', reason: 'burst' };

test('a modelCall line holds only the fields of its row', () => {
  const write = vi.fn();
  logModelCall({ ...line, prompt: 'Hello Anna' } as ModelCallLine, write);
  expect(write).toHaveBeenCalledOnce();
  const entry = write.mock.calls[0]?.[0];
  expect(entry).toEqual({ severity: 'INFO', message: 'modelCall', ...line });
  expect(Object.keys(entry)).toHaveLength(15);
  expect(JSON.stringify(entry)).not.toContain('Hello Anna');
});

test('a modelCall line of the lesson task class passes', () => {
  const write = vi.fn();
  logModelCall({ ...line, taskClass: 'lesson' }, write);
  expect(write.mock.calls[0]?.[0]).toMatchObject({ message: 'modelCall', taskClass: 'lesson' });
});

test('a modelCallRejected line holds only the fields of its row', () => {
  const write = vi.fn();
  logModelCallRejected({ ...rejected, answer: 'Hello Anna' } as ModelCallRejectedLine, write);
  expect(write).toHaveBeenCalledOnce();
  const entry = write.mock.calls[0]?.[0];
  expect(entry).toEqual({ severity: 'WARNING', message: 'modelCallRejected', ...rejected });
  expect(Object.keys(entry)).toHaveLength(5);
  expect(JSON.stringify(entry)).not.toContain('Hello Anna');
});
