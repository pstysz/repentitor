import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { MODELS } from './plan.ts';
import { type CallRecord, readRecords, writeRecord } from './store.ts';

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, readdirSync: (path: string) => fs.readdirSync(path).reverse() };
});

const record = (id: string): CallRecord => ({
  id,
  run: 'full',
  sectionId: 'L01',
  kind: 'lesson',
  model: MODELS.sonnet,
  effort: 'high',
  promptVersion: 1,
  usage: null,
  cost: 0,
  outcome: { kind: 'api', type: 'expired' },
});

describe('store', () => {
  test('readRecords returns the records sorted by id', () => {
    const dir = mkdtempSync(join(tmpdir(), 'store-'));
    for (const id of ['sweep-L01', 'batch-L02', 'full-L01', 'batch-L01']) writeRecord(dir, record(id));
    expect(readRecords(dir).map(({ id }) => id)).toEqual(['batch-L01', 'batch-L02', 'full-L01', 'sweep-L01']);
  });
});
