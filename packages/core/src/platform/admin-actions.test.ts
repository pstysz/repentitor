import { describe, expect, test } from 'vitest';
import { ACTION_NAME } from '../store/audit-log.ts';
import { SERVICE_STATES } from '../store/platform-config.ts';
import { REPORT_TEXT_MAX } from '../store/report.ts';
import { ADMIN_ACTIONS, recordIssueInput, rejectReportInput, setServiceStateInput } from './admin-actions.ts';

describe('ADMIN_ACTIONS', () => {
  test('holds unique names', () => {
    expect(new Set(ADMIN_ACTIONS).size).toBe(ADMIN_ACTIONS.length);
  });

  test.each(ADMIN_ACTIONS.map((name) => [name]))('%s matches the action format', (name) => {
    expect(name).toMatch(ACTION_NAME);
  });

  test('holds the report, registration and service state actions', () => {
    expect(ADMIN_ACTIONS).toStrictEqual(['recordIssue', 'rejectReport', 'setRegistration', 'setServiceState']);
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
