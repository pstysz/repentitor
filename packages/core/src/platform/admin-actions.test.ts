import { describe, expect, test } from 'vitest';
import { ACTION_NAME } from '../store/audit-log.ts';
import { SERVICE_STATES } from '../store/platform-config.ts';
import { REPORT_TEXT_MAX } from '../store/report.ts';
import {
  ADMIN_ACTIONS,
  accountInput,
  accountRowSchema,
  listAccountsResult,
  recordIssueInput,
  rejectReportInput,
  setLimitOverrideInput,
  setServiceStateInput,
  unlinkSourceInput,
} from './admin-actions.ts';

describe('ADMIN_ACTIONS', () => {
  test('holds unique names', () => {
    expect(new Set(ADMIN_ACTIONS).size).toBe(ADMIN_ACTIONS.length);
  });

  test.each(ADMIN_ACTIONS.map((name) => [name]))('%s matches the action format', (name) => {
    expect(name).toMatch(ACTION_NAME);
  });

  test('holds the report, registration, service state, account, limit override and source actions', () => {
    expect(ADMIN_ACTIONS).toStrictEqual([
      'recordIssue',
      'rejectReport',
      'setRegistration',
      'setServiceState',
      'blockAccount',
      'unblockAccount',
      'setLimitOverride',
      'unlinkSource',
    ]);
  });
});

describe('setServiceStateInput', () => {
  test('lists the three service states', () => {
    expect(SERVICE_STATES).toEqual(['normal', 'maintenance', 'hardStop']);
  });

  test.each(SERVICE_STATES.map((state) => [state]))('parses %s', (state) => {
    expect(setServiceStateInput.parse({ state })).toEqual({ state });
  });

  test('rejects an unknown state', () => {
    expect(setServiceStateInput.safeParse({ state: 'paused' }).success).toBe(false);
  });

  test('rejects an extra key', () => {
    expect(setServiceStateInput.safeParse({ state: 'normal', note: 'x' }).success).toBe(false);
  });

  test.each([[null], ['normal'], [['normal']], [undefined]])('rejects the non-object %j', (input) => {
    expect(setServiceStateInput.safeParse(input).success).toBe(false);
  });
});

describe('accountInput', () => {
  test('accepts a uid', () => {
    expect(accountInput.parse({ uid: 'u1' })).toStrictEqual({ uid: 'u1' });
  });

  test.each([
    ['an extra key', { uid: 'u1', sourceId: 'x' }],
    ['a uid with a slash', { uid: 'a/b' }],
    ['no uid', {}],
  ])('refuses %s', (_name, input) => {
    expect(accountInput.safeParse(input).success).toBe(false);
  });
});

describe('unlinkSourceInput', () => {
  const valid = { uid: 'u1', sourceId: 'a'.repeat(64) };

  test('accepts a uid and a source id', () => {
    expect(unlinkSourceInput.parse(valid)).toStrictEqual(valid);
  });

  test.each([
    ['an extra key', { ...valid, force: true }],
    ['a short source id', { ...valid, sourceId: 'a'.repeat(63) }],
    ['an upper case source id', { ...valid, sourceId: 'A'.repeat(64) }],
    ['a missing source id', { uid: 'u1' }],
  ])('refuses %s', (_name, input) => {
    expect(unlinkSourceInput.safeParse(input).success).toBe(false);
  });
});

describe('accountRowSchema', () => {
  const row = {
    uid: 'u1',
    email: 'a@example.com',
    createdAt: 1_767_225_600_000,
    lastSignInAt: 1_767_300_000_000,
    blocked: false,
    monthCost: 1.25,
    dayRequests: 3,
    sourceIds: ['a'.repeat(64)],
  };

  test('accepts a full row', () => {
    expect(accountRowSchema.parse(row)).toStrictEqual(row);
  });

  test('accepts a row without email and last sign-in', () => {
    const { email: _email, lastSignInAt: _last, ...rest } = row;
    expect(accountRowSchema.parse(rest)).toStrictEqual(rest);
  });

  test('accepts a row with an override', () => {
    const withOverride = { ...row, override: { dailyRequests: 400, monthCost: 8.5 } };
    expect(accountRowSchema.parse(withOverride)).toStrictEqual(withOverride);
  });

  test('refuses a row with an override that has a stray key', () => {
    expect(accountRowSchema.safeParse({ ...row, override: { burstPerMinute: 20 } }).success).toBe(false);
  });

  test('refuses a row with an extra key', () => {
    expect(accountRowSchema.safeParse({ ...row, extra: 1 }).success).toBe(false);
  });

  test('listAccountsResult holds rows', () => {
    expect(listAccountsResult.parse({ accounts: [row] })).toStrictEqual({ accounts: [row] });
    expect(listAccountsResult.safeParse({ accounts: [row], extra: 1 }).success).toBe(false);
  });
});

describe('setLimitOverrideInput', () => {
  test.each([
    ['an override of one key', { uid: 'u1', override: { dailyRequests: 400 } }],
    ['an override of all three keys', { uid: 'u1', override: { dailyRequests: 400, monthCost: 8.5, weekOneCost: 2 } }],
    ['a null override', { uid: 'u1', override: null }],
  ])('accepts %s', (_name, input) => {
    expect(setLimitOverrideInput.parse(input)).toStrictEqual(input);
  });

  test.each([
    ['an empty override', { uid: 'u1', override: {} }],
    ['a missing override', { uid: 'u1' }],
    ['a stray key in the override', { uid: 'u1', override: { dailyRequests: 400, burstPerMinute: 20 } }],
    ['a stray top-level key', { uid: 'u1', override: null, force: true }],
    ['an invalid uid', { uid: 'a/b', override: null }],
    ['a zero value', { uid: 'u1', override: { monthCost: 0 } }],
  ])('refuses %s', (_name, input) => {
    expect(setLimitOverrideInput.safeParse(input).success).toBe(false);
  });
});

describe('recordIssueInput', () => {
  const valid = { uid: 'u1', reportId: 'r7', issue: 12 };

  test('accepts a report and an issue number', () => {
    expect(recordIssueInput.parse(valid)).toStrictEqual(valid);
  });

  test.each([
    ['a bad report id', { ...valid, reportId: 'x7' }],
    ['a report id of zero', { ...valid, reportId: 'r0' }],
    ['issue 0', { ...valid, issue: 0 }],
    ['a negative issue', { ...valid, issue: -3 }],
    ['a non-integer issue', { ...valid, issue: 1.5 }],
    ['an issue given as text', { ...valid, issue: '12' }],
    ['an empty uid', { ...valid, uid: '' }],
    ['a uid with a slash', { ...valid, uid: 'a/b' }],
    ['a uid over 128 characters', { ...valid, uid: 'u'.repeat(129) }],
    ['a missing issue', { uid: 'u1', reportId: 'r7' }],
    ['an extra key', { ...valid, note: 'x' }],
  ])('refuses %s', (_name, input) => {
    expect(recordIssueInput.safeParse(input).success).toBe(false);
  });
});

describe('rejectReportInput', () => {
  const valid = { uid: 'u1', reportId: 'r7' };

  test('accepts no note', () => {
    expect(rejectReportInput.parse(valid)).toStrictEqual(valid);
  });

  test('accepts a note of the longest length', () => {
    const note = 'n'.repeat(REPORT_TEXT_MAX.comment);
    expect(rejectReportInput.parse({ ...valid, note })).toStrictEqual({ ...valid, note });
  });

  test.each([
    ['an empty note', { ...valid, note: '' }],
    ['a note over the limit', { ...valid, note: 'n'.repeat(REPORT_TEXT_MAX.comment + 1) }],
    ['a bad report id', { ...valid, reportId: 'report' }],
    ['a uid with a slash', { ...valid, uid: 'a/b' }],
    ['an extra key', { ...valid, issue: 3 }],
  ])('refuses %s', (_name, input) => {
    expect(rejectReportInput.safeParse(input).success).toBe(false);
  });
});
