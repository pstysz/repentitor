import { describe, expect, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';
import type { Verdict } from '../answer/check.ts';
import { NOW } from '../test-support.ts';
import { REPORT_REASONS, REPORT_TEXT_MAX, reportSchema } from './report.ts';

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

const resolved = { ...created, status: 'fixed', claudeVerdict: { ok: true }, resolution: { note: 'accept added' } };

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
  ])('rejects %s', (_name, input) => {
    expect(reportSchema.safeParse(input).success).toBe(false);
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
