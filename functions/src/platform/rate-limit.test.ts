import { describe, expect, test, vi } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { CLIENT_ERROR_RATE_LIMIT } from '../client-error.ts';
import { LINK_RATE_LIMIT } from '../doc-link.ts';
import { EXPORT_RATE_LIMIT } from '../export-data.ts';
import { GRANT_RATE_LIMIT } from '../grant/store-grant.ts';
import { REFRESH_RATE_LIMIT } from '../sync/refresh.ts';
import { DELETION_RATE_LIMIT } from './delete-account.ts';
import { createLimiter, rateLimitOf } from './rate-limit.ts';

vi.mock('firebase-functions/logger', () => ({ write: vi.fn() }));

const table = (cell: string): string => `| Parameter | Value | Change by |\n|---|---|---|\n| Some limit | ${cell} | table edit |\n`;

describe('rateLimitOf', () => {
  test('reads the client error limit from the table', () => {
    expect(rateLimitOf(parameters, 'Client error rate limit')).toBe(20);
  });

  test('reads the export limit from the table', () => {
    expect(rateLimitOf(parameters, 'Export rate limit')).toBe(5);
  });

  test.each(['Doc link rate limit', 'Doc grant rate limit', 'Refresh rate limit'])('reads the %s from the table', (name) => {
    expect(rateLimitOf(parameters, name)).toBe(20);
  });

  test('reads the account deletion limit from the table', () => {
    expect(rateLimitOf(parameters, 'Account deletion rate limit')).toBe(3);
  });

  test('reads the number of a row in the expected format', () => {
    expect(rateLimitOf(table('7 calls per account per hour in each instance'), 'Some limit')).toBe(7);
  });

  test('throws on a row in another format', () => {
    expect(() => rateLimitOf(table('20 calls per account per day in each instance'), 'Some limit')).toThrow(
      'docs/parameters.md "Some limit" row does not parse',
    );
  });

  test('throws on a missing row', () => {
    expect(() => rateLimitOf(table('5 calls per account per hour in each instance'), 'Other limit')).toThrow('no "Other limit" row');
  });
});

describe('createLimiter', () => {
  test('admits the limit and refuses the next call of one account', () => {
    const admits = createLimiter(3, () => 0);
    expect([admits('a'), admits('a'), admits('a'), admits('a')]).toEqual([true, true, true, false]);
  });

  test('admits another account after the first is refused', () => {
    const admits = createLimiter(1, () => 0);
    admits('a');
    expect(admits('a')).toBe(false);
    expect(admits('b')).toBe(true);
  });

  test('refuses just before the window ends and admits at its end', () => {
    let clock = 1000;
    const admits = createLimiter(1, () => clock);
    admits('a');
    clock = 1000 + 3_600_000 - 1;
    expect(admits('a')).toBe(false);
    clock = 1000 + 3_600_000;
    expect(admits('a')).toBe(true);
  });
});

describe('limits of the callables', () => {
  test('clientError uses its row of docs/parameters.md', () => {
    expect(CLIENT_ERROR_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Client error rate limit'));
  });

  test('exportData uses its row of docs/parameters.md', () => {
    expect(EXPORT_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Export rate limit'));
  });

  test('linkDoc uses its row of docs/parameters.md', () => {
    expect(LINK_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Doc link rate limit'));
  });

  test('storeGrant uses its row of docs/parameters.md', () => {
    expect(GRANT_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Doc grant rate limit'));
  });

  test('refreshSync uses its row of docs/parameters.md', () => {
    expect(REFRESH_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Refresh rate limit'));
  });

  test('deleteAccount uses its row of docs/parameters.md', () => {
    expect(DELETION_RATE_LIMIT).toBe(rateLimitOf(parameters, 'Account deletion rate limit'));
  });
});
