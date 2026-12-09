import { readFileSync } from 'node:fs';
import type { ModelCall } from './client.ts';

export const MODEL_IDS: Readonly<Record<string, string>> = {
  'Claude Haiku 5.5': 'claude-haiku-5-5',
  'Claude Sonnet 5.5': 'claude-sonnet-5-5',
  'Claude Opus 5.5': 'claude-opus-5-5',
};

export type PipelineSettings = {
  allowlist: readonly string[];
  model: string;
  effort: ModelCall['effort'];
  maxTokens: number;
  firstImportSize: number;
  callTimeoutMs: number;
  pendingBatchLifetimeMs: number;
  resultRetentionMs: number;
  shortSectionThreshold: number;
};

const allowlistRow = 'Model allowlist';
const modelRow = 'Lesson pipeline model';
const effortRow = 'Lesson pipeline effort';
const maxTokensRow = 'Lesson pipeline `max_tokens`';
const firstImportSizeRow = 'First import size';
const callTimeoutRow = 'Model call timeout';
const pendingBatchLifetimeRow = 'Pending batch lifetime';
const resultRetentionRow = 'Message Batch result retention';
const shortSectionThresholdRow = 'Short section threshold';
export const modelPattern = /^(Claude [A-Za-z]+ \d+(?:\.\d+)?)(?:\.|$)/;
const effortPattern = /^`(low|medium|high)`/;
const maxTokensPattern = /^([\d,]+) tokens/;
const firstImportSizePattern = /^the (\d+) most recent sections/;
const callTimeoutPattern = /^(\d+) minutes/;
const pendingBatchLifetimePattern = /^(\d+) hours/;
const resultRetentionPattern = /^(\d+) days/;
const shortSectionThresholdPattern = /^a changed section under (\d+) characters/;

export const parameterCell = (markdown: string, name: string): string => {
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((value) => value.trim());
    if (cells[1] === name) return cells[2] ?? '';
  }
  throw new Error(`docs/parameters.md has no "${name}" row`);
};

const read = (name: string, value: string, pattern: RegExp): string => {
  const found = pattern.exec(value)?.[1];
  if (found === undefined) throw new Error(`cannot read the "${name}" row`);
  return found;
};

export const modelId = (name: string): string => {
  const id = MODEL_IDS[name];
  if (id === undefined) throw new Error(`no API id for the model "${name}"`);
  return id;
};

export function parsePipelineSettings(markdown: string): PipelineSettings {
  const allowlist = parameterCell(markdown, allowlistRow)
    .split(/, | and /)
    .map(modelId);
  const name = read(modelRow, parameterCell(markdown, modelRow), modelPattern);
  const model = MODEL_IDS[name];
  if (model === undefined || !allowlist.includes(model)) {
    throw new Error(`the lesson pipeline model "${name}" is not in the allowlist`);
  }
  const effort = read(effortRow, parameterCell(markdown, effortRow), effortPattern) as ModelCall['effort'];
  const maxTokens = Number(read(maxTokensRow, parameterCell(markdown, maxTokensRow), maxTokensPattern).replaceAll(',', ''));
  const firstImportSize = Number(read(firstImportSizeRow, parameterCell(markdown, firstImportSizeRow), firstImportSizePattern));
  const callTimeoutMs = Number(read(callTimeoutRow, parameterCell(markdown, callTimeoutRow), callTimeoutPattern)) * 60_000;
  const pendingBatchLifetimeMs =
    Number(read(pendingBatchLifetimeRow, parameterCell(markdown, pendingBatchLifetimeRow), pendingBatchLifetimePattern)) * 3_600_000;
  const resultRetentionMs = Number(read(resultRetentionRow, parameterCell(markdown, resultRetentionRow), resultRetentionPattern)) * 86_400_000;
  const shortSectionThreshold = Number(
    read(shortSectionThresholdRow, parameterCell(markdown, shortSectionThresholdRow), shortSectionThresholdPattern),
  );
  return {
    allowlist,
    model,
    effort,
    maxTokens,
    firstImportSize,
    callTimeoutMs,
    pendingBatchLifetimeMs,
    resultRetentionMs,
    shortSectionThreshold,
  };
}

export function readPipelineSettings(): PipelineSettings {
  return parsePipelineSettings(readFileSync(new URL('../../../docs/parameters.md', import.meta.url), 'utf8'));
}
