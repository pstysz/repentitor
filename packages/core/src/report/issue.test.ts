import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import type { Report } from '../store/report.ts';
import { issueText, newIssueUrl, REPOSITORY_URL } from './issue.ts';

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
        'A learner reported it with reason `nonsense`. The report is in the admin queue for a code fix.',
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
