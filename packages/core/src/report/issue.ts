import { parseKey } from '../entry/key.ts';
import { REPORT_REASONS, type Report } from '../store/report.ts';

export const REPOSITORY_URL = 'https://github.com/pstysz/repentitor';

const ITEM_KINDS = ['vocab', 'correction'];
const EXERCISE_TYPES = ['gap', 'fix', 'choice', 'translate'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const reasonOf = (reason: string): string => ((REPORT_REASONS as readonly string[]).includes(reason) ? reason : 'other');

const entryKind = (lesson: unknown, entry: { kind: 'item' | 'exercise'; id: string }): string | undefined => {
  if (!isRecord(lesson) || lesson.deletedAt !== undefined) return undefined;
  const list = entry.kind === 'item' ? lesson.items : lesson.exercises;
  if (!Array.isArray(list)) return undefined;
  const found: unknown = list.find((candidate) => isRecord(candidate) && candidate.id === entry.id);
  const value = isRecord(found) ? (entry.kind === 'item' ? found.kind : found.type) : undefined;
  const allowed = entry.kind === 'item' ? ITEM_KINDS : EXERCISE_TYPES;
  return typeof value === 'string' && allowed.includes(value) ? value : undefined;
};

export function issueText(report: Pick<Report, 'key' | 'reason'>, lesson: unknown): { title: string; body: string } {
  const reason = reasonOf(report.reason);
  const entry = parseKey(report.key);
  let title: string;
  let step: string;
  if (entry.kind === 'own') {
    title = `Report on an own word: ${reason}`;
    step = '1. Open an own word.';
  } else {
    const kind = entryKind(lesson, entry);
    const label = entry.kind === 'item' ? 'Item kind' : 'Exercise type';
    title = `Report on ${entry.lessonId} ${entry.id}: ${reason}`;
    step = `1. Open ${entry.kind} \`${entry.id}\` of lesson \`${entry.lessonId}\`.${kind === undefined ? '' : ` ${label}: \`${kind}\`.`}`;
  }
  const body = [
    '## Steps to reproduce',
    step,
    '',
    '## Expected behaviour',
    'The entry works as the lesson intends.',
    '',
    '## Actual behaviour',
    `A learner reported it with reason \`${reason}\`. The report is in the admin queue for a code fix.`,
    '',
    '## Acceptance criteria',
    '- [ ] The steps above no longer reproduce the bug.',
    '- [ ] A test covers the fixed behaviour.',
    '',
  ].join('\n');
  return { title, body };
}

export function newIssueUrl({ title, body }: { title: string; body: string }): string {
  return `${REPOSITORY_URL}/issues/new?${new URLSearchParams({ title, body, labels: 'bug' })}`;
}
