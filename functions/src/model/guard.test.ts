import type { PlatformUsage } from '@repentitor/core/store/usage';
import { describe, expect, test } from 'vitest';
import { importPoolUse } from './guard.ts';

const T = Date.parse('2026-11-30T10:15:20+01:00');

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
