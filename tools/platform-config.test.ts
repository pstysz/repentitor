import { readFileSync } from 'node:fs';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { guardEntry } from '@repentitor/pipeline/guard';
import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { configValues, main } from './platform-config.ts';

const USAGE = 'usage: node tools/platform-config.ts --project <id>';
const parameters = readFileSync(new URL('../docs/parameters.md', import.meta.url), 'utf8');

describe('configValues', () => {
  test('reads the documented values', () => {
    const values = configValues(parameters);
    expect(values.limits).toEqual({
      dailyRequests: 200,
      monthCost: 4,
      burstPerMinute: 10,
      weekOneCost: 1,
      weekOneDays: 7,
      learnerShare: 40,
      callTimeoutMs: 300000,
      inactiveDays: 7,
      registrationClose: 32,
      accountCap: 5,
      importPool: 5,
      lessonRegeneration: 10,
      budgetMaintenance: 0.8,
      budgetHardStop: 1,
      healthRetentionDays: 30,
    });
    expect(values.taskClasses).toEqual({
      hint: { model: 'claude-haiku-5-5', effort: 'medium', maxTokens: 1000 },
      check: { model: 'claude-haiku-5-5', effort: 'low', maxTokens: 1000 },
      explain: { model: 'claude-sonnet-5-5', effort: 'low', maxTokens: 1000 },
      word: { model: 'claude-haiku-5-5', effort: 'medium', maxTokens: 1000 },
      sentences: { model: 'claude-haiku-5-5', effort: 'medium', maxTokens: 6000 },
      level: { model: 'claude-sonnet-5-5', effort: 'low', maxTokens: 1000 },
      report: { model: 'claude-sonnet-5-5', effort: 'low', maxTokens: 1000 },
      lesson: { model: 'claude-sonnet-5-5', effort: 'high', maxTokens: 32000 },
    });
    expect(Object.keys(values.taskClasses)).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level', 'report', 'lesson']);
    expect(values.prices['claude-haiku-5-5']?.input).toBe(0.1);
  });

  test.each([
    [
      'hint',
      '| Interactive call model, `hint` | Claude Haiku 5.5',
      '| Interactive call model, `hint` | Claude Opus 5.5',
      { model: 'claude-opus-5-5' },
    ],
    [
      'word',
      '| Interactive effort and `max_tokens`, `word` | effort `medium` and 1,000 tokens',
      '| Interactive effort and `max_tokens`, `word` | effort `high` and 3,000 tokens',
      { effort: 'high', maxTokens: 3000 },
    ],
  ] as const)('a changed row of %s changes only that task class', (name, row, changed, settings) => {
    const before = configValues(parameters).taskClasses;
    expect(parameters).toContain(row);
    const after = configValues(parameters.replace(row, changed)).taskClasses;
    expect(after).toEqual({ ...before, [name]: { ...before[name], ...settings } });
  });

  test('a changed row of report changes only report', () => {
    const row = '| Interactive effort and `max_tokens`, `report` | effort `low` and 1,000 tokens';
    expect(parameters).toContain(row);
    const before = configValues(parameters).taskClasses;
    const after = configValues(
      parameters.replace(row, '| Interactive effort and `max_tokens`, `report` | effort `high` and 12,000 tokens'),
    ).taskClasses;
    expect(after).toEqual({ ...before, report: { ...before.report, effort: 'high', maxTokens: 12000 } });
  });

  test('a changed lesson pipeline model row changes the report and lesson models', () => {
    const row = '| Lesson pipeline model | Claude Sonnet 5.5.';
    expect(parameters).toContain(row);
    const before = configValues(parameters).taskClasses;
    const after = configValues(parameters.replace(row, '| Lesson pipeline model | Claude Opus 5.5.')).taskClasses;
    expect(after).toEqual({
      ...before,
      report: { ...before.report, model: 'claude-opus-5-5' },
      lesson: { ...before.lesson, model: 'claude-opus-5-5' },
    });
  });

  test('a changed lesson pipeline row changes only lesson', () => {
    const row = '| Lesson pipeline effort | `high`';
    expect(parameters).toContain(row);
    const before = configValues(parameters).taskClasses;
    const after = configValues(parameters.replace(row, '| Lesson pipeline effort | `low`')).taskClasses;
    expect(after).toEqual({ ...before, lesson: { ...before.lesson, effort: 'low' } });
  });

  test('the interactive classes keep their own rows', () => {
    const row = '| Interactive call model, `explain` | Claude Sonnet 5.5';
    const before = configValues(parameters).taskClasses;
    const after = configValues(parameters.replace(row, '| Interactive call model, `explain` | Claude Opus 5.5')).taskClasses;
    expect(after).toEqual({ ...before, explain: { ...before.explain, model: 'claude-opus-5-5' } });
  });

  test.each([
    ['| Burst limit |', 'Burst limit'],
    ['| Health counter retention |', 'Health counter retention'],
    ['| Inactive learner pause |', 'Inactive learner pause'],
    ['| Registration close |', 'Registration close'],
    ['| New accounts |', 'New accounts'],
    ['| Lesson regeneration size |', 'Lesson regeneration size'],
    ['| Google Cloud budget |', 'Google Cloud budget'],
    ['| Interactive effort and `max_tokens`, `report` |', 'Interactive effort and `max_tokens`, `report`'],
    ['| Interactive call model, `level` |', 'Interactive call model, `level`'],
    ['| Interactive effort and `max_tokens`, `sentences` |', 'Interactive effort and `max_tokens`, `sentences`'],
  ])('throws on a missing row %s', (row, name) => {
    expect(() => configValues(parameters.replace(row, '| Gone |'))).toThrow(`docs/parameters.md has no "${name}" row`);
  });

  test.each([
    ['10 model requests per learner per minute', 'ten', 'Burst limit'],
    ['refresh in the last 7 days', 'refresh in the last week', 'Inactive learner pause'],
    ['80% of the learner share, 32 USD', 'most of the learner share', 'Registration close'],
    ['at most 5 a day', 'five a day', 'New accounts'],
    ['30 days of hourly counters', 'a month of counters', 'Health counter retention'],
    ['at most 10 lessons per mark', 'ten lessons per mark', 'Lesson regeneration size'],
    ['`maintenance` at 80% and `hardStop` at 100%', '`maintenance` at 80%', 'Google Cloud budget'],
    [
      '| Interactive effort and `max_tokens`, `report` | effort `low`',
      '| Interactive effort and `max_tokens`, `report` | effort `lowest`',
      'Interactive effort and `max_tokens`, `report`',
    ],
    ['| Interactive call model, `explain` | Claude Sonnet 5.5', '| Interactive call model, `explain` | Sonnet', 'Interactive call model, `explain`'],
    [
      '| Interactive effort and `max_tokens`, `check` | effort `low`',
      '| Interactive effort and `max_tokens`, `check` | effort `lowest`',
      'Interactive effort and `max_tokens`, `check`',
    ],
  ])('throws on an unreadable row: %s', (row, changed, name) => {
    expect(parameters).toContain(row);
    expect(() => configValues(parameters.replace(row, changed))).toThrow(`cannot read the "${name}" row`);
  });

  test('throws when a task class model is not in the allowlist', () => {
    const row = '| Model allowlist | Claude Haiku 5.5, Claude Sonnet 5.5 and Claude Opus 5.5';
    expect(parameters).toContain(row);
    const narrowed = parameters.replace(row, '| Model allowlist | Claude Sonnet 5.5 and Claude Opus 5.5');
    expect(() => configValues(narrowed)).toThrow('the model "Claude Haiku 5.5" of task class hint is not in the allowlist');
  });

  test('the written values pass modelSettingsOf', () => {
    const values = configValues(parameters);
    expect(modelSettingsOf(values)).toEqual(values);
  });

  test('a written price prices the maximum cost', () => {
    const values = configValues(parameters);
    const { model, maxTokens } = values.taskClasses.hint;
    expect(model).toBe('claude-haiku-5-5');
    const prices = values.prices[model];
    expect(prices).toBeDefined();
    const entry = guardEntry(
      { id: 'a', model, batch: false, promptTokens: 1000, maxTokens },
      prices as NonNullable<typeof prices>,
      values.batchFactor,
    );
    expect(entry.maxCost).toBeCloseTo((1000 * Math.max(0.1, 0.125) + 1000 * 0.5) / 1e6, 12);
  });
});

describe('platform-config main', () => {
  test.each([[[]], [['--project', '']], [['--project']]])('returns 2 and prints the usage for %j', async (argv) => {
    const log = vi.fn();
    const db = vi.fn();
    expect(await main(argv, { db, log })).toBe(2);
    expect(log).toHaveBeenCalledWith(USAGE);
    expect(db).not.toHaveBeenCalled();
  });

  test('writes the settings and returns 0', async () => {
    const set = vi.fn();
    const get = vi.fn().mockResolvedValue({ data: () => ({ serviceState: 'normal' }) });
    const db = vi.fn().mockReturnValue({ doc: () => ({ set, get }) } as unknown as Firestore);
    const log = vi.fn();
    expect(await main(['--project', 'p'], { db, log })).toBe(0);
    expect(db).toHaveBeenCalledWith('p');
    expect(set).toHaveBeenCalledWith(configValues(parameters), { mergeFields: ['prices', 'batchFactor', 'limits', 'taskClasses'] });
    expect(log).toHaveBeenCalledWith('written: prices, batchFactor, limits, taskClasses');
    expect(log).toHaveBeenCalledWith('serviceState: normal');
  });
});
