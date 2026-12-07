import { describe, expect, test } from 'vitest';
import {
  CONSENT_KEY,
  DAY_OF_MONTH,
  DOC_LINK_KEY,
  docLinkKey,
  entryKey,
  epochMs,
  isCalendarDate,
  LANGUAGE_CODE,
  MONTH_KEY,
  PAGE_ID,
  REPORT_ID,
  serverTime,
} from './ids.ts';

const cases: [string, RegExp, string[], string[]][] = [
  ['MONTH_KEY', MONTH_KEY, ['2026-01', '2026-11', '2026-12'], ['2026-00', '2026-13', '2026-1', '26-01', '2026-11-01', '']],
  ['DAY_OF_MONTH', DAY_OF_MONTH, ['01', '09', '10', '29', '31'], ['00', '32', '1', '001', '']],
  ['PAGE_ID', PAGE_ID, ['2026-11', '2026-11-2', '2026-11-9', '2026-11-10'], ['2026-11-1', '2026-11-0', '2026-11-02', '2026-13', '2026-11-', '']],
  ['REPORT_ID', REPORT_ID, ['r1', 'r9', 'r10', 'r123'], ['r0', 'r01', 'r', '1', 'r-1', 'R1', 'r1.5']],
  ['DOC_LINK_KEY', DOC_LINK_KEY, ['a'.repeat(64), '0123456789abcdef'.repeat(4)], ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)]],
  ['CONSENT_KEY', CONSENT_KEY, ['2026-11_2026-10', 'v1_v2'], ['v1', 'v1_', '_v2', 'v1_v2_v3', 'v1/x_v2', '']],
  ['LANGUAGE_CODE', LANGUAGE_CODE, ['en', 'pl', 'deu', 'pt-BR', 'zh-Hant', 'sr-Latn-RS'], ['PL', 'e', 'pt_BR', 'polish', 'pt-', 'pt-B', '']],
];

describe.each(cases)('%s', (_name, pattern, valid, invalid) => {
  test.each(valid)('accepts %j', (value) => {
    expect(pattern.test(value)).toBe(true);
  });

  test.each(invalid)('rejects %j', (value) => {
    expect(pattern.test(value)).toBe(false);
  });
});

describe('docLinkKey', () => {
  const expected = 'c3ac661a9350538045cdd5f0b93263722e0241403e7426f9da5a3dd29bfa6a24';

  test('is the lowercase hex SHA-256 of the Doc id', async () => {
    await expect(docLinkKey('synthetic-doc')).resolves.toBe(expected);
  });

  test('matches DOC_LINK_KEY', async () => {
    expect(DOC_LINK_KEY.test(await docLinkKey('synthetic-doc'))).toBe(true);
  });
});

describe('entryKey', () => {
  test.each(['L01:L01-c01', 'H02:ex:H02-e01', 'own:w1'])('accepts %j', (value) => {
    expect(entryKey.safeParse(value).success).toBe(true);
  });

  test.each(['L01-c01', 'own:', 'X01:a', 1])('rejects %j', (value) => {
    expect(entryKey.safeParse(value).success).toBe(false);
  });
});

describe('epochMs', () => {
  test.each([0, Date.parse('2026-11-18T10:00:00+01:00')])('accepts %d', (value) => {
    expect(epochMs.safeParse(value).success).toBe(true);
  });

  test.each([-1, 1.5, '1', null])('rejects %j', (value) => {
    expect(epochMs.safeParse(value).success).toBe(false);
  });
});

describe('serverTime', () => {
  test.each([null, { seconds: 1, nanoseconds: 0 }, 0, '2026-11-18T10:00:00+01:00'])('accepts %j', (value) => {
    expect(serverTime.safeParse(value).success).toBe(true);
  });

  test('rejects undefined', () => {
    expect(serverTime.safeParse(undefined).success).toBe(false);
  });
});

describe('isCalendarDate', () => {
  test.each([
    ['2024-02-29', true],
    ['2026-11-18', true],
    ['2025-02-29', false],
    ['2026-02-31', false],
    ['2026-13-01', false],
    ['2026-1-01', false],
    ['2026-11', false],
  ])('%s is %s', (value, valid) => {
    expect(isCalendarDate(value)).toBe(valid);
  });
});
