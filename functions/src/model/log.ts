import type { TaskClass } from '@repentitor/core/store/platform-config';
import type { FailureClass } from '@repentitor/core/store/usage';
import { type LogEntry, write } from 'firebase-functions/logger';
import { SYNC_EVENTS } from '../sync/log.ts';

export type ModelCallLine = {
  uid: string;
  taskClass: TaskClass | 'lesson';
  model: string;
  effort: 'low' | 'medium' | 'high';
  promptVersion: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number | null;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  durationMs: number;
  costUsd: number;
  result: 'ok' | FailureClass;
};

export type RejectReason = 'day' | 'month' | 'weekOne' | 'learnerShare' | 'burst' | 'maintenance' | 'hardStop';

export type ModelCallRejectedLine = { uid: string; taskClass: TaskClass; reason: RejectReason };

export type LogWrite = (entry: LogEntry) => void;

const pick = <T extends object>(line: T, keys: readonly (keyof T)[]): Partial<T> =>
  Object.fromEntries(keys.map((key) => [key, line[key]])) as Partial<T>;

export const logModelCall = (line: ModelCallLine, out: LogWrite = write): void =>
  out({
    severity: 'INFO',
    message: SYNC_EVENTS.modelCall,
    ...pick(line, [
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
    ]),
  });

export const logModelCallRejected = (line: ModelCallRejectedLine, out: LogWrite = write): void =>
  out({ severity: 'WARNING', message: 'modelCallRejected', ...pick(line, ['uid', 'taskClass', 'reason']) });
