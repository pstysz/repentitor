import { expect, test } from 'vitest';
import { MODEL_IDS, parsePipelineSettings, readPipelineSettings } from './models.ts';

const header = ['| Parameter | Value | As of | Source | Decided in | Change by |', '|---|---|---|---|---|---|'];

const row = (name: string, value: string): string => `| ${name} | ${value} | 2026-11-05 | x | x | table edit |`;

const rows = {
  allowlist: row('Model allowlist', 'Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5'),
  model: row('Lesson pipeline model', 'Claude Sonnet 5.5. Error reports use the same model.'),
  effort: row('Lesson pipeline effort', '`high`'),
  maxTokens: row('Lesson pipeline `max_tokens`', '32,000 tokens. The largest measured output is 17,264 tokens.'),
  firstImportSize: row('First import size', 'the 20 most recent sections'),
  callTimeout: row('Model call timeout', '5 minutes'),
  pendingBatchLifetime: row('Pending batch lifetime', '25 hours: the 24-hour expiry of a batch request plus 1 hour'),
  resultRetention: row('Message Batch result retention', '29 days after the batch is created'),
  shortSectionThreshold: row('Short section threshold', 'a changed section under 300 characters waits, as in the legacy sync job'),
};

const markdown = (settingRows: string[]): string =>
  ['# Parameters', '', '## Models', '', ...header, row('Other row', 'x'), ...settingRows, ''].join('\n');

const all = Object.values(rows);

const replacing = (original: string, replacement: string): string => markdown(all.map((r) => (r === original ? replacement : r)));

test('parsePipelineSettings reads the nine rows', () => {
  expect(parsePipelineSettings(markdown(all))).toStrictEqual({
    allowlist: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    model: 'claude-sonnet-5-5',
    effort: 'high',
    maxTokens: 32000,
    firstImportSize: 20,
    callTimeoutMs: 300000,
    pendingBatchLifetimeMs: 90_000_000,
    resultRetentionMs: 2_505_600_000,
    shortSectionThreshold: 300,
  });
});

test('parsePipelineSettings throws on an unreadable short section threshold', () => {
  const unreadable = row('Short section threshold', 'all short sections');
  expect(() => parsePipelineSettings(replacing(rows.shortSectionThreshold, unreadable))).toThrow('cannot read the "Short section threshold" row');
});

test('parsePipelineSettings throws on a missing row', () => {
  expect(() => parsePipelineSettings(markdown(all.filter((r) => r !== rows.effort)))).toThrow('Lesson pipeline effort');
});

test('parsePipelineSettings throws on a model with no API id', () => {
  const unknown = row('Model allowlist', 'Claude Haiku 5.5 and Claude Sonnet 6');
  expect(() => parsePipelineSettings(replacing(rows.allowlist, unknown))).toThrow('Claude Sonnet 6');
});

test('parsePipelineSettings throws when the pipeline model is outside the allowlist', () => {
  const narrow = row('Model allowlist', 'Claude Haiku 5.5 and Claude Opus 5.5');
  expect(() => parsePipelineSettings(replacing(rows.allowlist, narrow))).toThrow('Claude Sonnet 5.5');
});

test('parsePipelineSettings throws on an unreadable effort', () => {
  const unreadable = row('Lesson pipeline effort', 'very high');
  expect(() => parsePipelineSettings(replacing(rows.effort, unreadable))).toThrow('Lesson pipeline effort');
});

test('parsePipelineSettings throws on an unreadable max_tokens', () => {
  const unreadable = row('Lesson pipeline `max_tokens`', 'about 32k');
  expect(() => parsePipelineSettings(replacing(rows.maxTokens, unreadable))).toThrow('max_tokens');
});

test('parsePipelineSettings throws on an unreadable first import size', () => {
  const unreadable = row('First import size', 'all sections');
  expect(() => parsePipelineSettings(replacing(rows.firstImportSize, unreadable))).toThrow('cannot read the "First import size" row');
});

test('parsePipelineSettings throws on a missing call timeout row', () => {
  expect(() => parsePipelineSettings(markdown(all.filter((r) => r !== rows.callTimeout)))).toThrow(
    'docs/parameters.md has no "Model call timeout" row',
  );
});

test('parsePipelineSettings throws on an unreadable call timeout', () => {
  const unreadable = row('Model call timeout', 'soon');
  expect(() => parsePipelineSettings(replacing(rows.callTimeout, unreadable))).toThrow('cannot read the "Model call timeout" row');
});

test('parsePipelineSettings throws on a missing result retention row', () => {
  expect(() => parsePipelineSettings(markdown(all.filter((r) => r !== rows.resultRetention)))).toThrow(
    'docs/parameters.md has no "Message Batch result retention" row',
  );
});

test('parsePipelineSettings throws on an unreadable pending batch lifetime', () => {
  const unreadable = row('Pending batch lifetime', 'a day');
  expect(() => parsePipelineSettings(replacing(rows.pendingBatchLifetime, unreadable))).toThrow('cannot read the "Pending batch lifetime" row');
});

test('parsePipelineSettings reads the pending batch lifetime and the result retention', () => {
  const settings = readPipelineSettings();
  expect(settings.pendingBatchLifetimeMs).toBe(90_000_000);
  expect(settings.resultRetentionMs).toBe(2_505_600_000);
});

test('readPipelineSettings reads docs/parameters.md', () => {
  const settings = readPipelineSettings();
  expect(settings.allowlist).toContain(settings.model);
  expect(Number.isInteger(settings.maxTokens)).toBe(true);
  expect(settings.maxTokens).toBeGreaterThan(0);
  expect(Number.isInteger(settings.firstImportSize)).toBe(true);
  expect(settings.firstImportSize).toBeGreaterThan(0);
  expect(settings.callTimeoutMs).toBeGreaterThan(0);
  expect(Number.isInteger(settings.shortSectionThreshold)).toBe(true);
  expect(settings.shortSectionThreshold).toBeGreaterThan(0);
  for (const id of settings.allowlist) expect(Object.values(MODEL_IDS)).toContain(id);
});
