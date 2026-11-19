import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { TokenUsage } from './client.ts';
import type { Outcome } from './failure.ts';
import type { JudgeOutcome } from './judge.ts';
import type { Run } from './plan.ts';

export type CallRecord = {
  id: string;
  run: Run;
  sectionId: string;
  kind: 'lesson' | 'homework';
  model: string;
  effort: string;
  usage: TokenUsage | null;
  cost: number;
  outcome: Outcome | JudgeOutcome;
  differed?: string[];
  judged?: string;
};

const RAW = '.raw.json';

const callsDir = (dir: string): string => join(dir, 'calls');

export const rawPath = (dir: string, id: string): string => join(callsDir(dir), `${id}${RAW}`);

export const recordPath = (dir: string, id: string): string => join(callsDir(dir), `${id}.json`);

const writeJson = (path: string, value: unknown): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

export const writeRaw = (dir: string, id: string, raw: Anthropic.Message | Anthropic.Messages.MessageBatchResult): void =>
  writeJson(rawPath(dir, id), raw);

const readJson = <T>(path: string): T | null => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
};

export const readRaw = (dir: string, id: string): Anthropic.Message | null => readJson(rawPath(dir, id));

export const readBatchRaw = (dir: string, id: string): Anthropic.Messages.MessageBatchResult | null => readJson(rawPath(dir, id));

export const writeRecord = (dir: string, record: CallRecord): void => writeJson(recordPath(dir, record.id), record);

export const readRecords = (dir: string): CallRecord[] => {
  let names: string[];
  try {
    names = readdirSync(callsDir(dir));
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
  return names
    .filter((name) => name.endsWith('.json') && !name.endsWith(RAW))
    .map((name) => JSON.parse(readFileSync(join(callsDir(dir), name), 'utf8')) as CallRecord);
};
