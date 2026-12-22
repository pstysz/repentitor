import { describe, expect, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';
import type { Verdict } from '../answer/check.ts';
import { NOW } from '../test-support.ts';
import { FINAL_REPORT_STATUSES, REPORT_REASONS, REPORT_TEXT_MAX, reportSchema } from './report.ts';

const unplaced = {
  key: 'L01:ex:L01-e01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'answer-rejected',
  comment: 'My answer is also right.',
  userAnswer: 'went',
  verdict: 'wrong',
  snapshot: { answer: 'has gone', accept: [] },
  createdAt: NOW,
  status: 'open',
};

const created = { ...unplaced, lessonId: 'L01' };

const own = { ...unplaced, key: 'own:w1', kind: 'word', targetId: 'w1', pageId: '2026-11-2' };

const resolved = {
  ...created,
  status: 'fixed',
  claudeVerdict: { outcome: 'fix', diagnosis: 'd' },
  resolution: { at: 1, by: 'model', note: 'n', changed: ['L01-e01'] },
};

const handling = { claimedAt: 1, retryAt: 2, failures: 0, limitedBy: 'daily', releasedAt: 3, answeredAt: 1 };

describe('reportSchema', () => {
  test('verdict holds the answer check verdicts', () => {
    expectTypeOf<z.infer<typeof reportSchema>['verdict']>().toEqualTypeOf<Verdict | null>();
  });

  test.each([
    ['a resolved report', resolved],
    ['a created report', created],
    ['an item report of its lesson', { ...created, key: 'L01:L01-c01', kind: 'item', targetId: 'L01-c01' }],
    ['an own word report with its page', own],
    ['a null createdAt', { ...created, createdAt: null }],
    ['an object createdAt', { ...created, createdAt: { seconds: 1, nanoseconds: 0 } }],
    ['a report without an answer', { ...created, userAnswer: null, verdict: null, snapshot: null }],
    ['a report with full handling', { ...resolved, handling }],
    ['a resolution with a code and an issue', { ...resolved, status: 'issued', resolution: { at: 1, by: 'code', code: 'issued', issue: 42 } }],
    ['a shipped fix with its issue', { ...resolved, resolution: { at: 1, by: 'code', code: 'shipped', issue: 42 } }],
    ['an admin resolution', { ...resolved, status: 'rejected', resolution: { at: 1, by: 'admin', note: 'n' } }],
  ])('accepts %s', (_name, input) => {
    expect(reportSchema.parse(input)).toEqual(input);
  });

  test.each(['open', 'limited', 'needs-code', 'fixed', 'rejected', 'issued'])('accepts status %s', (status) => {
    expect(reportSchema.safeParse({ ...created, status }).success).toBe(true);
  });

  test.each([
    ['an extra field', { ...resolved, extra: 1 }],
    ['a key that is not an entry key', { ...created, key: 'L01-e01' }],
    ['a lowercase lesson id', { ...created, lessonId: 'l01' }],
    ['an unknown verdict', { ...created, verdict: 'maybe' }],
    ['a snapshot that is a list', { ...created, snapshot: [] }],
    ['an undefined createdAt', { ...created, createdAt: undefined }],
    ['a missing createdAt', Object.fromEntries(Object.entries(created).filter(([key]) => key !== 'createdAt'))],
    ['an unknown status', { ...created, status: 'closed' }],
    ['a missing comment', { ...created, comment: undefined }],
    ['a missing userAnswer', Object.fromEntries(Object.entries(created).filter(([key]) => key !== 'userAnswer'))],
    ['a missing verdict', Object.fromEntries(Object.entries(created).filter(([key]) => key !== 'verdict'))],
    ['a missing snapshot', Object.fromEntries(Object.entries(created).filter(([key]) => key !== 'snapshot'))],
    ['a bad page id', { ...own, pageId: '2026-11-1' }],
    ['an unknown outcome', { ...resolved, claudeVerdict: { outcome: 'maybe', diagnosis: 'd' } }],
    ['an unknown resolver', { ...resolved, resolution: { ...resolved.resolution, by: 'learner' } }],
    ['an unknown resolution code', { ...resolved, resolution: { ...resolved.resolution, code: 'lost' } }],
    ['a resolution without at', { ...resolved, resolution: { by: 'model', note: 'n', changed: ['L01-e01'] } }],
    ['an extra key in claudeVerdict', { ...resolved, claudeVerdict: { ...resolved.claudeVerdict, extra: 1 } }],
    ['an extra key in resolution', { ...resolved, resolution: { ...resolved.resolution, extra: 1 } }],
    ['an extra key in handling', { ...resolved, handling: { ...handling, extra: 1 } }],
    ['negative failures', { ...resolved, handling: { ...handling, failures: -1 } }],
    ['a fractional issue', { ...resolved, resolution: { ...resolved.resolution, issue: 1.5 } }],
  ])('rejects %s', (_name, input) => {
    expect(reportSchema.safeParse(input).success).toBe(false);
  });

  test('the final statuses are fixed, rejected and issued', () => {
    expect(FINAL_REPORT_STATUSES).toEqual(['fixed', 'rejected', 'issued']);
  });

  test.each(FINAL_REPORT_STATUSES)('final status %s is a report status', (status) => {
    expect(reportSchema.shape.status.options).toContain(status);
  });

  test.each(['claudeVerdict', 'resolution', 'handling'] as const)('%s is written by a function', (field) => {
    expect(reportSchema.shape[field].meta()).toEqual({ writer: 'function' });
  });

  test.each([
    ['a lesson id other than the lesson of key', { ...created, key: 'L02:a' }, 'lessonId'],
    ['an own word report with a lesson id', { ...own, lessonId: 'L01' }, 'lessonId'],
    ['a lesson report with a page id', { ...created, pageId: '2026-11' }, 'pageId'],
    ['a lesson report with neither field', unplaced, 'lessonId'],
    ['an own word report with neither field', { ...unplaced, key: 'own:w1' }, 'pageId'],
  ])('rejects %s', (_name, input, path) => {
    const result = reportSchema.safeParse(input);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path]);
  });

  const textFields = Object.entries(REPORT_TEXT_MAX).filter(([field]) => field !== 'verdict');

  test.each(textFields)('caps %s at %i characters', (field, max) => {
    const tooBig = (length: number) =>
      reportSchema
        .safeParse({ ...created, [field]: 'ą'.repeat(length) })
        .error?.issues.filter((issue) => issue.code === 'too_big' && issue.path.join('.') === field) ?? [];
    expect(tooBig(max)).toHaveLength(0);
    expect(tooBig(max + 1)).toHaveLength(1);
  });

  test('counts a character outside the Basic Multilingual Plane as 2 units', () => {
    const tooBig = (count: number) =>
      reportSchema
        .safeParse({ ...created, comment: '😀'.repeat(count) })
        .error?.issues.filter((issue) => issue.code === 'too_big' && issue.path.join('.') === 'comment') ?? [];
    expect(tooBig(REPORT_TEXT_MAX.comment / 2)).toHaveLength(0);
    expect(tooBig(REPORT_TEXT_MAX.comment / 2 + 1)).toHaveLength(1);
  });

  test('the reasons of the Report form keep their order', () => {
    expect(REPORT_REASONS).toEqual(['accept', 'wrong-answer', 'nonsense', 'explain', 'app', 'other']);
  });

  test.each(REPORT_REASONS)('reason %s fits its cap and passes the schema', (reason) => {
    expect(reason.length).toBeLessThanOrEqual(REPORT_TEXT_MAX.reason);
    expect(reportSchema.safeParse({ ...created, reason }).success).toBe(true);
  });

  test('every verdict fits its cap', () => {
    for (const verdict of reportSchema.shape.verdict.unwrap().options) {
      expect(verdict.length).toBeLessThanOrEqual(REPORT_TEXT_MAX.verdict);
    }
  });
});
