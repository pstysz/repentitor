import { mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { type Ledger, readLedger, reserve, settle, spent, writeJson } from './ledger.ts';

const open = (id: string, reserved: number) => ({ id, model: 'Claude Sonnet 9', batch: false, reserved });

test('spent counts actual costs and open reservations', () => {
  expect(spent([{ ...open('a', 4), actual: 1 }, open('b', 2)])).toBe(3);
});

test('reserve refuses a call whose reservation passes the ceiling', () => {
  const result = reserve([open('a', 19.9)], [open('b', 0.2)], 20);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.remaining).toBeCloseTo(0.1, 10);
  expect(reserve([open('a', 15)], [open('b', 5.01)], 20).ok).toBe(false);
});

test('reserve allows a reservation that reaches the ceiling exactly', () => {
  const result = reserve([open('a', 15)], [open('b', 5)], 20);
  expect(result).toEqual({ ok: true, ledger: [open('a', 15), open('b', 5)] });
});

test('reserve adds all batch entries or none', () => {
  const ledger: Ledger = [];
  const batch = (id: string) => ({ ...open(id, 8), batch: true });
  expect(reserve(ledger, [batch('a'), batch('b'), batch('c')], 20)).toEqual({ ok: false, remaining: 20 });
  expect(ledger).toEqual([]);
  expect(reserve(ledger, [batch('a'), batch('b')], 20)).toEqual({ ok: true, ledger: [batch('a'), batch('b')] });
});

test('reserve throws on a duplicate id', () => {
  expect(() => reserve([open('a', 1)], [open('a', 1)], 20)).toThrow('"a"');
  expect(() => reserve([], [open('b', 1), open('b', 1)], 20)).toThrow('"b"');
});

test('settle replaces the reservation with the actual cost', () => {
  const ledger = settle([open('a', 2)], 'a', 0.5);
  expect(ledger).toEqual([{ ...open('a', 2), actual: 0.5 }]);
  expect(spent(ledger)).toBe(0.5);
});

test('settle records an expired batch request at zero', () => {
  const ledger = settle([{ ...open('a', 2), batch: true }], 'a', 0);
  expect(spent(ledger)).toBe(0);
});

test('settle throws on an unknown id', () => {
  expect(() => settle([open('a', 2)], 'b', 1)).toThrow('"b"');
});

test('a settle of an already settled id keeps the first amount', () => {
  const ledger: Ledger = [{ ...open('a', 2), actual: 1 }];
  expect(settle(ledger, 'a', 0.5)).toStrictEqual([{ ...open('a', 2), actual: 1 }]);
});

describe('readLedger and writeJson', { timeout: 0 }, () => {
  test('readLedger returns an empty ledger for a missing file', () => {
    expect(readLedger(join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json'))).toEqual([]);
  });

  test('readLedger rethrows a read error other than a missing file', () => {
    expect(() => readLedger(mkdtempSync(join(tmpdir(), 'ledger-')))).toThrow(/EISDIR/);
  });

  test('writeJson and readLedger round-trip', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ledger-')), 'ledger.json');
    const ledger: Ledger = [{ ...open('a', 2), actual: 0.5 }, open('b', 3)];
    writeJson(path, ledger);
    expect(readLedger(path)).toEqual(ledger);
  });

  test('writeJson replaces the file and leaves no temp file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
    const path = join(dir, 'ledger.json');
    writeJson(path, [open('a', 1)]);
    const before = statSync(path).ino;
    writeJson(path, [open('b', 2)]);
    expect(readLedger(path)).toEqual([open('b', 2)]);
    expect(statSync(path).ino).not.toBe(before);
    expect(readdirSync(dir)).toEqual(['ledger.json']);
  });

  test('a failed rename removes the temp file and rethrows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
    const path = join(dir, 'ledger.json');
    mkdirSync(join(path, 'blocker'), { recursive: true });
    expect(() => writeJson(path, [])).toThrow();
    expect(readdirSync(dir)).toEqual(['ledger.json']);
  });
});
