import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { Progress } from '@repentitor/core/store/progress';
import type { WordPage } from '@repentitor/core/store/words';
import { expect, test } from 'vitest';
import type { LearnerData } from '../learner/port.ts';
import { countsOf } from './counts.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const BERLIN = 'Europe/Berlin';

const reviewState = (stability: number, patch: Partial<EntryState> = {}): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability,
  stabilityFast: stability,
  difficulty: 5,
  scheduledDays: stability,
  learningStep: 0,
  reps: 4,
  lapses: 1,
  lastReviewAt: NOW - stability * DAY,
  dueAt: NOW,
  v: 1,
  recent: [],
  hard: null,
  ...patch,
});

type Item = LessonDoc['items'][number];

const correction = (id: string): Item => ({
  id,
  kind: 'correction',
  native: 'Native',
  full: 'She WORKS',
  answer: 'WORKS',
  accept: ['WORKS'],
  alt: [],
  note: '',
  tags: [],
  source: 'tutor',
  wrong: 'She work',
});

const exercise = (id: string): LessonDoc['exercises'][number] => ({
  id,
  type: 'translate',
  prompt: 'Translate the sentence.',
  explain: 'Use the present simple.',
  native: 'Native',
  answer: 'Answer',
  accept: ['Answer'],
});

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: ['c1', 'c2', 'c3', 'c4', 'c5'].map(correction),
  grammar: [],
  exercises: [exercise('e1'), exercise('e2')],
  updatedAt: 1,
};

const progress: Progress = {
  schemaVersion: 1,
  updatedAt: null,
  items: {
    c1: reviewState(10),
    c2: reviewState(1, { dueAt: NOW + DAY }),
    c3: reviewState(1, { dueAt: NOW + DAY + 3_600_000 }),
    c5: reviewState(2, { dueAt: NOW + 3 * DAY, hard: { state: 'hard', at: NOW, auto: false } }),
  },
  exercises: { e1: reviewState(1, { dueAt: NOW - DAY }) },
};

const page = (...ids: string[]): WordPage =>
  ({
    schemaVersion: 1,
    updatedAt: null,
    words: Object.fromEntries(ids.map((id) => [id, { native: 'n', en: 'e', example: '', note: '', accept: [], at: NOW }])),
  }) as WordPage;

const data = (patch: Partial<LearnerData> = {}): LearnerData => ({
  lessons: { L03: lesson },
  progress: { L03: progress },
  words: {},
  removed: {},
  stats: {},
  ...patch,
});

test('counts due, new and tricky apart', () => {
  const counts = countsOf(data(), NOW, BERLIN);
  expect([counts.due, counts.new, counts.tricky]).toEqual([1, 1, 1]);
});

test('counts mastered of total over items only', () => {
  const counts = countsOf(data(), NOW, BERLIN);
  expect([counts.mastered, counts.total]).toEqual([1, 5]);
  expect(counts.buckets).toEqual([1, 2, 1, 1, 0, 0, 0]);
});

test('counts exercises and own words', () => {
  const counts = countsOf(data({ words: { W1: page('a', 'b'), W2: page('c') } }), NOW, BERLIN);
  expect([counts.exercises, counts.ownWords]).toEqual([2, 3]);
});

test('counts a due trainable own word in due and total and a blank one only in own words', () => {
  const own: WordPage = {
    schemaVersion: 1,
    updatedAt: null,
    words: {
      w1: { native: 'n', en: 'e', example: '', note: '', accept: [], at: NOW },
      w2: { native: 'n', en: ' ', example: '', note: '', accept: [], at: NOW },
    },
    items: { w1: reviewState(1, { dueAt: NOW - DAY }) },
  };
  const counts = countsOf(data({ words: { W1: own } }), NOW, BERLIN);
  expect([counts.due, counts.total, counts.ownWords]).toEqual([2, 6, 2]);
});

test('finds the next due day and its count', () => {
  expect(countsOf(data(), NOW, BERLIN).next).toEqual({ day: '2026-11-17', count: 2 });
});

test('leaves a state without a review out of the next day', () => {
  const imported = {
    L03: { ...progress, items: { c1: reviewState(10), c2: reviewState(1, { dueAt: NOW + DAY, lastReviewAt: null }) }, exercises: {} },
  };
  expect(countsOf(data({ progress: imported }), NOW, BERLIN).next).toBeNull();
});

test('has no next day when nothing is scheduled ahead', () => {
  const due = { L03: { ...progress, items: { c1: reviewState(10) }, exercises: {} } };
  expect(countsOf(data({ progress: due }), NOW, BERLIN).next).toBeNull();
});

test('returns zero buckets for no lessons', () => {
  const counts = countsOf(data({ lessons: {}, progress: {} }), NOW, BERLIN);
  expect(counts.buckets).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect([counts.total, counts.mastered, counts.exercises]).toEqual([0, 0, 0]);
});

test('leaves a removed entry out of due, new, tricky, mastered, total, exercises, next and buckets', () => {
  const marks = { c1: NOW, c2: NOW, c3: NOW, c4: NOW, c5: NOW };
  const removed = { L03: { schemaVersion: 1 as const, updatedAt: null, items: marks, exercises: { e1: NOW } } };
  const counts = countsOf(data({ removed }), NOW, BERLIN);
  expect([counts.due, counts.new, counts.tricky, counts.mastered, counts.total, counts.exercises]).toEqual([0, 0, 0, 0, 0, 1]);
  expect(counts.next).toBeNull();
  expect(counts.buckets).toEqual([0, 0, 0, 0, 0, 0, 0]);
});
