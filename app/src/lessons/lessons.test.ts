import type { LessonDoc } from '@repentitor/core/store/lesson';
import { expect, test } from 'vitest';
import { formatLessonDate, formatRemovalDate, lastResult, matchesLesson, sortedLessons } from './lessons.ts';

const lesson = {
  id: 'L01',
  title: 'Lesson 1 daily routine',
  topic: 'Present simple',
  order: 1,
  items: [
    { id: 'wake-up', kind: 'vocab', en: 'WAKE UP', native: 'obudzić się' },
    { id: 'works', kind: 'correction', full: 'She WORKS in an office.', native: 'Ona pracuje w biurze.' },
  ],
} as unknown as LessonDoc;

const withOrder = (order: number) => ({ ...lesson, id: `L0${order}`, order }) as LessonDoc;

const entryWith = (...outcomes: string[]) => ({ recent: outcomes.map((o, t) => ({ t, o })) }) as never;

test('lessons are sorted by order descending', () => {
  const lessons = { L01: withOrder(1), L03: withOrder(3), L02: withOrder(2) };
  expect(sortedLessons(lessons).map((entry) => entry.order)).toEqual([3, 2, 1]);
});

test.each(['l01', 'lesson 1', 'daily', 'present', 'WAKE UP', 'wake up', 'obudzić', 'OBUDZIĆ', 'works', '  daily  '])(
  'the query %j matches the lesson',
  (query) => {
    expect(matchesLesson(lesson, query)).toBe(true);
  },
);

test('a query that appears nowhere does not match', () => {
  expect(matchesLesson(lesson, 'xyz')).toBe(false);
});

test.each(['', '   '])('the empty query %j matches every lesson', (query) => {
  expect(matchesLesson(lesson, query)).toBe(true);
});

test('an approximate date is prefixed with a tilde', () => {
  expect(formatLessonDate('2026-01-12', true, 'en')).toBe('~Jan 12');
});

test('an exact date has no prefix', () => {
  expect(formatLessonDate('2026-01-26', false, 'en')).toBe('Jan 26');
});

test('the date follows the language', () => {
  expect(formatLessonDate('2026-01-26', false, 'pl')).toContain('sty');
});

test('a missing entry state gives no result', () => {
  expect(lastResult(undefined)).toBeNull();
});

test('an entry without answers gives no result', () => {
  expect(lastResult(entryWith())).toBeNull();
});

test('a last answer of wrong gives wrong', () => {
  expect(lastResult(entryWith('correct', 'wrong'))).toBe('wrong');
});

test('a last answer of hint gives done', () => {
  expect(lastResult(entryWith('wrong', 'hint'))).toBe('done');
});

test('formatRemovalDate follows the time zone', () => {
  expect(formatRemovalDate(Date.parse('2026-02-04T23:30:00Z'), 'Europe/Berlin', 'en')).toBe('Feb 5');
  expect(formatRemovalDate(Date.parse('2026-02-04T23:30:00Z'), 'UTC', 'en')).toBe('Feb 4');
});
