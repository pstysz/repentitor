import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLedger } from '@repentitor/pipeline/ledger';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileGuard } from './guard.ts';

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pipeline-guard-'));
  path = join(dir, 'ledger.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const entry = (id: string, maxCost: number) => ({ id, model: 'claude-sonnet-5-5', batch: true, maxCost });

const reserveCall = (entries: ReturnType<typeof entry>[]) => ({
  learner: 'learner',
  budget: 'sync' as const,
  entries,
  counts: { daily: entries.length, burst: 0 },
});

describe('fileGuard', () => {
  it('exposes the call timeout', () => {
    expect(fileGuard(path, 1, 300000).callTimeoutMs).toBe(300000);
  });

  it('reserve writes the ledger', async () => {
    const result = await fileGuard(path, 1, 300000).reserve(reserveCall([entry('a', 0.25), entry('b', 0.5)]));
    expect(result).toEqual({ ok: true });
    expect(readLedger(path)).toEqual([
      { id: 'a', model: 'claude-sonnet-5-5', batch: true, reserved: 0.25 },
      { id: 'b', model: 'claude-sonnet-5-5', batch: true, reserved: 0.5 },
    ]);
  });

  it('a refused reserve returns the remaining budget and writes nothing', async () => {
    const result = await fileGuard(path, 1, 300000).reserve(reserveCall([entry('a', 2)]));
    expect(result).toEqual({ ok: false, remaining: 1 });
    expect(existsSync(path)).toBe(false);
  });

  it('settle records the actual costs', async () => {
    const guard = fileGuard(path, 1, 300000);
    await guard.reserve(reserveCall([entry('a', 0.25), entry('b', 0.5)]));
    await guard.settle({
      learner: 'learner',
      costs: [
        { id: 'a', actual: 0.1 },
        { id: 'b', actual: 0.2 },
      ],
    });
    expect(readLedger(path)).toEqual([
      { id: 'a', model: 'claude-sonnet-5-5', batch: true, reserved: 0.25, actual: 0.1 },
      { id: 'b', model: 'claude-sonnet-5-5', batch: true, reserved: 0.5, actual: 0.2 },
    ]);
  });
});
