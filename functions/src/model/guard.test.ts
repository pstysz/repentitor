import type { PlatformUsage } from '@repentitor/core/store/usage';
import { readPipelineSettings } from '@repentitor/pipeline/models';
import { describe, expect, test } from 'vitest';
import { importPoolUse, releaseDue } from './guard.ts';

const T = Date.parse('2026-11-30T10:15:20+01:00');
const TIMEOUT_MS = 300_000;
const { resultRetentionMs: RETENTION_MS } = readPipelineSettings();

const current = (parts: Partial<PlatformUsage['current']> = {}): PlatformUsage['current'] => ({
  month: '2026-11',
  cost: 0,
  reservations: {},
  ...parts,
});

describe('importPoolUse', () => {
  test('counts the settled cost of the day and every open pool reservation', () => {
    const use = importPoolUse(
      current({
        importPool: { day: '2026-11-30', cost: 2, waiting: 0 },
        reservations: {
          a: { maxCost: 0.5, at: T, batch: true, pool: true },
          b: { maxCost: 0.25, at: T, batch: true, pool: true },
        },
      }),
      '2026-11-30',
    );
    expect(use).toBe(2.75);
  });

  test('ignores a reservation that is not a pool reservation', () => {
    const use = importPoolUse(
      current({
        importPool: { day: '2026-11-30', cost: 2, waiting: 0 },
        reservations: { a: { maxCost: 0.5, at: T, batch: true, pool: true }, b: { maxCost: 4, at: T, batch: true } },
      }),
      '2026-11-30',
    );
    expect(use).toBe(2.5);
  });

  test('ignores the cost of an older day and keeps the open reservations', () => {
    const use = importPoolUse(
      current({
        importPool: { day: '2026-11-29', cost: 2, waiting: 3 },
        reservations: { a: { maxCost: 0.5, at: T, batch: true, pool: true } },
      }),
      '2026-11-30',
    );
    expect(use).toBe(0.5);
  });

  test('is 0 when no pool block and no pool reservation exist', () => {
    expect(importPoolUse(current(), '2026-11-30')).toBe(0);
  });
});

describe('releaseDue', () => {
  test('a reservation without the batch flag is released at the call timeout and kept 1 ms earlier', () => {
    const reservation = { at: T, batch: false };
    expect(releaseDue(reservation, T + TIMEOUT_MS, TIMEOUT_MS)).toBe(true);
    expect(releaseDue(reservation, T + TIMEOUT_MS - 1, TIMEOUT_MS)).toBe(false);
  });

  test('a batch reservation is released at the result retention plus the call timeout and kept 1 ms earlier', () => {
    const reservation = { at: T, batch: true };
    expect(releaseDue(reservation, T + RETENTION_MS + TIMEOUT_MS, TIMEOUT_MS)).toBe(true);
    expect(releaseDue(reservation, T + RETENTION_MS + TIMEOUT_MS - 1, TIMEOUT_MS)).toBe(false);
  });
});
