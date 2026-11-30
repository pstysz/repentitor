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
    });
    expect(Object.keys(values.taskClasses)).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level']);
    for (const settings of Object.values(values.taskClasses)) {
      expect(settings).toEqual({ model: 'claude-haiku-5-5', effort: 'medium', maxTokens: 8000 });
    }
    expect(values.prices['claude-haiku-5-5']?.input).toBe(0.1);
  });

  test('throws on a missing row', () => {
    expect(() => configValues(parameters.replace('| Burst limit |', '| Gone |'))).toThrow('docs/parameters.md has no "Burst limit" row');
  });

  test('throws on an unreadable row', () => {
    expect(() => configValues(parameters.replace('10 model requests per learner per minute', 'ten'))).toThrow('cannot read the "Burst limit" row');
  });

  test('the written values pass modelSettingsOf', () => {
    const values = configValues(parameters);
    expect(modelSettingsOf(values)).toEqual(values);
  });

  test('a written price prices the maximum cost', () => {
    const values = configValues(parameters);
    const prices = values.prices['claude-haiku-5-5'];
    expect(prices).toBeDefined();
    const entry = guardEntry(
      { id: 'a', model: 'claude-haiku-5-5', batch: false, promptTokens: 1000, maxTokens: 8000 },
      prices as NonNullable<typeof prices>,
      values.batchFactor,
    );
    expect(entry.maxCost).toBeCloseTo((1000 * Math.max(0.1, 0.125) + 8000 * 0.5) / 1e6, 12);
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
