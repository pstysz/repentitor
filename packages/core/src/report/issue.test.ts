import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import type { Report } from '../store/report.ts';
import { awaitsIssue, issueKeyOf, issueText, linkable, newIssueUrl, REPOSITORY_URL, returnIssueSlot, shipped, takeIssueSlot } from './issue.ts';

const WORD_ID = 'Ab3_dE-fGh12';
const SECRETS = [
  'SECRET-COMMENT',
  'SECRET-ANSWER',
  'SECRET-SNAPSHOT',
  'SECRET-DIAGNOSIS',
  'SECRET-KIND',
  'SECRET-TARGET',
  'SECRET-NOTE',
  'learner-1',
  'r7',
];

const reportOf = (overrides: Partial<Report> = {}): Report => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'SECRET-KIND',
  targetId: 'SECRET-TARGET',
  reason: 'nonsense',
  comment: 'SECRET-COMMENT learner-1 r7',
  userAnswer: 'SECRET-ANSWER',
  verdict: 'correct',
  snapshot: { sentence: 'SECRET-SNAPSHOT' },
  createdAt: null,
  status: 'needs-code',
  claudeVerdict: { outcome: 'needs-code', diagnosis: 'SECRET-DIAGNOSIS' },
  resolution: { at: 1, by: 'model', note: 'SECRET-NOTE' },
  ...overrides,
});

const ownReport = (overrides: Partial<Report> = {}): Report => {
  const { lessonId: _, ...rest } = reportOf({ key: `own:${WORD_ID}`, pageId: '2026-12', targetId: WORD_ID, snapshot: null, ...overrides });
  return rest;
};

const lesson = () => structuredClone(lessonSeed);
const [firstItem] = lessonSeed.items;

const expectNoSecret = ({ title, body }: { title: string; body: string }) => {
  for (const secret of SECRETS) {
    expect(title).not.toContain(secret);
    expect(body).not.toContain(secret);
  }
};

describe('issueText', () => {
  test('an exercise gives the lesson id, the entry id, the exercise type and the reason only', () => {
    const text = issueText(reportOf(), lesson());
    expect(text).toStrictEqual({
      title: 'Report on L01 L01-e01: nonsense',
      body: [
        '## Steps to reproduce',
        '1. Open exercise `L01-e01` of lesson `L01`. Exercise type: `gap`.',
        '',
        '## Expected behaviour',
        'The entry works as the lesson intends.',
        '',
        '## Actual behaviour',
        'A learner reported it with reason `nonsense`.',
        '',
        '## Acceptance criteria',
        '- [ ] The steps above no longer reproduce the bug.',
        '- [ ] A test covers the fixed behaviour.',
        '',
      ].join('\n'),
    });
    expectNoSecret(text);
  });

  test('an item gives the item kind from the lesson entry', () => {
    const text = issueText(reportOf({ key: `L01:${firstItem?.id}`, reason: 'accept' }), lesson());
    expect(text.title).toBe(`Report on L01 ${firstItem?.id}: accept`);
    expect(text.body).toContain(`1. Open item \`${firstItem?.id}\` of lesson \`L01\`. Item kind: \`${firstItem?.kind}\`.`);
    expectNoSecret(text);
  });

  test.each([
    ['an absent lesson', undefined],
    ['a deleted lesson', { ...lesson(), deletedAt: 1 }],
    ['a lesson without the entry', { ...lesson(), exercises: [] }],
    ['an entry with an unknown type', { ...lesson(), exercises: [{ ...lessonSeed.exercises[0], type: 'SECRET-KIND' }] }],
  ])('%s gives no kind or type', (_name, stored) => {
    const text = issueText(reportOf(), stored);
    expect(text.body).toContain('1. Open exercise `L01-e01` of lesson `L01`.\n');
    expect(text.body).not.toContain('type:');
    expectNoSecret(text);
  });

  test.each(['SECRET-REASON', 'Nonsense', ''])('the reason %j becomes other', (reason) => {
    const text = issueText(reportOf({ reason }), lesson());
    expect(text.title).toBe('Report on L01 L01-e01: other');
    expect(text.body).toContain('reason `other`');
    if (reason !== '') {
      expect(text.title).not.toContain(reason);
      expect(text.body).not.toContain(reason);
    }
  });

  test('an own word gives "own word" and the reason with no id', () => {
    const text = issueText(ownReport({ reason: 'explain' }), undefined);
    expect(text.title).toBe('Report on an own word: explain');
    expect(text.body).toContain('1. Open an own word.\n');
    expect(text.body).toContain('reason `explain`');
    expect(text.title).not.toContain(WORD_ID);
    expect(text.body).not.toContain(WORD_ID);
    expect(text.body).not.toContain('2026-12');
    expectNoSecret(text);
  });

  test.each([
    'free text',
    'L01:free text',
    'L01:ex:free text',
    'own:free text',
    'free text:ex:L01-e01',
    'free text L01:ex:L01-e01',
    'L01:ex:L01-e01\nfree text',
  ])('the free-text key %j throws', (key) => {
    expect(() => issueText(reportOf({ key }), lesson())).toThrow('not an entry key');
  });
});

describe('awaitsIssue', () => {
  test('a needs-code report with a model resolution awaits an issue', () => {
    expect(awaitsIssue(reportOf())).toBe(true);
  });

  test('a needs-code report with no resolution awaits an issue', () => {
    expect(awaitsIssue({ status: 'needs-code' })).toBe(true);
  });

  test('a needs-code report with a failed patch awaits no issue', () => {
    expect(awaitsIssue(reportOf({ resolution: { at: 1, by: 'code', code: 'failed' } }))).toBe(false);
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued'] as const)('a report with status %s awaits no issue', (status) => {
    expect(awaitsIssue({ status })).toBe(false);
  });
});

describe('issueKeyOf', () => {
  test('gives the key and the reason of the title', () => {
    expect(issueKeyOf(reportOf({ reason: 'accept' }))).toStrictEqual({ key: 'L01:ex:L01-e01', reason: 'accept' });
  });

  test.each(['SECRET-REASON', 'Nonsense', ''])('the reason %j becomes other', (reason) => {
    expect(issueKeyOf(reportOf({ reason }))).toStrictEqual({ key: 'L01:ex:L01-e01', reason: 'other' });
  });

  test('two reports with the same key and reason have the same title', () => {
    const a = reportOf({ reason: 'SECRET-A' });
    const b = reportOf({ reason: 'SECRET-B' });
    expect(issueKeyOf(a)).toStrictEqual(issueKeyOf(b));
    expect(issueText(a, lesson()).title).toBe(issueText(b, lesson()).title);
  });
});

describe('linkable', () => {
  const now = Date.UTC(2026, 11, 21, 12);
  const day = 24 * 60 * 60 * 1000;
  const windowMs = 3 * day;

  test('an open issue links', () => {
    expect(linkable({ state: 'open' }, now, windowMs)).toBe(true);
  });

  test.each([
    ['inside the window', now - 2 * day, true],
    ['at the edge of the window', now - windowMs, true],
    ['just outside the window', now - windowMs - 1, false],
  ])('an issue closed as completed %s', (_name, closedAt, expected) => {
    expect(linkable({ state: 'closed', stateReason: 'completed', closedAt }, now, windowMs)).toBe(expected);
  });

  test.each(['not_planned', 'duplicate'])('an issue closed as %s never links', (stateReason) => {
    expect(linkable({ state: 'closed', stateReason, closedAt: now - 1 }, now, windowMs)).toBe(false);
  });

  test.each([
    ['a missing close time', { state: 'closed', stateReason: 'completed' }],
    ['a missing reason', { state: 'closed', closedAt: now - 1 }],
  ])('a closed issue with %s does not link', (_name, issue) => {
    expect(linkable(issue, now, windowMs)).toBe(false);
  });
});

describe('shipped', () => {
  const commitAt = Date.parse('2026-12-21T17:00:00+01:00');
  const completed = { state: 'closed', stateReason: 'completed', closedAt: commitAt };

  test.each([
    ['before the commit time', commitAt - 1],
    ['at the commit time', commitAt],
  ])('an issue closed as completed %s is shipped', (_name, closedAt) => {
    expect(shipped({ ...completed, closedAt }, commitAt)).toBe(true);
  });

  test.each([
    ['closed after the commit time', { ...completed, closedAt: commitAt + 1 }],
    ['that is open', { ...completed, state: 'open' }],
    ['closed as not_planned', { ...completed, stateReason: 'not_planned' }],
    ['closed as duplicate', { ...completed, stateReason: 'duplicate' }],
    ['with no close time', { ...completed, closedAt: null }],
  ])('an issue %s is not shipped', (_name, issue) => {
    expect(shipped(issue, commitAt)).toBe(false);
  });
});

describe('takeIssueSlot', () => {
  test('starts a new day at 1', () => {
    expect(takeIssueSlot(undefined, '2026-12-21', 10)).toStrictEqual({ day: '2026-12-21', count: 1 });
    expect(takeIssueSlot({ day: '2026-12-20', count: 10 }, '2026-12-21', 10)).toStrictEqual({ day: '2026-12-21', count: 1 });
  });

  test('raises the count of the same day', () => {
    expect(takeIssueSlot({ day: '2026-12-21', count: 9 }, '2026-12-21', 10)).toStrictEqual({ day: '2026-12-21', count: 10 });
  });

  test.each([10, 11])('gives no slot at a count of %i', (count) => {
    expect(takeIssueSlot({ day: '2026-12-21', count }, '2026-12-21', 10)).toBeUndefined();
  });

  test('gives no slot at a cap of 0', () => {
    expect(takeIssueSlot(undefined, '2026-12-21', 0)).toBeUndefined();
  });
});

describe('returnIssueSlot', () => {
  test('lowers the count of the day of the take by 1', () => {
    expect(returnIssueSlot({ day: '2026-12-21', count: 3 }, '2026-12-21')).toStrictEqual({ day: '2026-12-21', count: 2 });
  });

  test.each([
    ['a counter of another day', { day: '2026-12-22', count: 3 }],
    ['a count of 0', { day: '2026-12-21', count: 0 }],
    ['a missing counter', undefined],
  ])('gives nothing for %s', (_name, counter) => {
    expect(returnIssueSlot(counter, '2026-12-21')).toBeUndefined();
  });
});

describe('newIssueUrl', () => {
  test('builds the new issue page with the title, the body and the bug label', () => {
    const text = issueText(reportOf(), lesson());
    const url = new URL(newIssueUrl(text));
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/pstysz/repentitor/issues/new');
    expect(REPOSITORY_URL).toBe('https://github.com/pstysz/repentitor');
    expect(url.searchParams.get('title')).toBe(text.title);
    expect(url.searchParams.get('body')).toBe(text.body);
    expect(url.searchParams.get('labels')).toBe('bug');
  });
});
