import type { LessonDoc } from '@repentitor/core/store/lesson';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, LearnerState } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

type Item = LessonDoc['items'][number];

const correction = (n: number): Item => ({
  id: `c${n}`,
  kind: 'correction',
  native: `Native ${n}`,
  full: `She WORKS ${n}`,
  answer: 'WORKS',
  accept: ['WORKS'],
  alt: [],
  note: '',
  tags: [],
  source: 'tutor',
  wrong: `She work ${n}`,
});

const vocab = (n: number): Item => ({
  id: `v${n}`,
  kind: 'vocab',
  native: `Native ${n}`,
  en: `word ${n}`,
  accept: [`word ${n}`],
  alt: [],
  context: `I use word ${n}.`,
  note: '',
  tags: [],
  source: 'tutor',
});

const exercise = (n: number): LessonDoc['exercises'][number] => ({
  id: `e${n}`,
  type: 'translate',
  prompt: 'Translate the sentence.',
  explain: 'Use the present simple.',
  native: `Native ${n}`,
  answer: `Answer ${n}`,
  accept: [`Answer ${n}`],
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
  items: [...[1, 2, 3, 4, 5].map(correction), ...Array.from({ length: 12 }, (_, i) => vocab(i + 1))],
  grammar: [{ id: 'g01', title: 'Will', rule: 'Use will for plans.', examples: [{ en: 'I WILL go.', ok: true }], source: 'tutor' }],
  exercises: [1, 2, 3, 4, 5, 6].map(exercise),
  updatedAt: 1,
};

const older: LessonDoc = { ...lesson, id: 'L02', number: 2, title: 'Lesson 2', topic: 'Past simple', order: 2 };

const data = (lessons: Record<string, LessonDoc>): LearnerData => ({ lessons, progress: {}, words: {}, stats: {} });

function openTraining(learner: LearnerPort): void {
  history.replaceState(null, '', '#/training');
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

test('Training shows the latest lesson card', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L02: older, L03: lesson }) }));
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: 'Latest lesson' })).toBeDefined();
  const cards = screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('#/lesson/'));
  expect(cards).toHaveLength(1);
  const card = cards[0] as HTMLElement;
  expect(card.getAttribute('href')).toBe('#/lesson/L03');
  expect(within(card).getByText('Lesson 3')).toBeDefined();
  expect(within(card).getByText('Future plans · Jan 12')).toBeDefined();
  const counts = within(card)
    .getAllByRole('listitem')
    .map((entry) => entry.textContent);
  expect(counts).toEqual(['5 Corrections', '12 Vocabulary', '1 Grammar', '6 Exercises']);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('heading', { level: 2, name: 'No lessons yet' })).toBeNull();
});

test('Training shows the empty state on fresh and offline data with zero lessons', () => {
  const states: LearnerState[] = [
    { status: 'fresh', data: data({}) },
    { status: 'offline', data: data({}) },
  ];
  for (const state of states) {
    openTraining(fakeLearner(state));
    expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'No lessons yet' })).toBeDefined();
    expect(screen.queryByText('Loading…')).toBeNull();
    cleanup();
  }
});

test('Training shows loading on loading and on cached data with zero lessons', () => {
  const states: LearnerState[] = [{ status: 'loading' }, { status: 'cached', data: data({}) }];
  for (const state of states) {
    openTraining(fakeLearner(state));
    expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    cleanup();
  }
});

test('Training shows the sync note', () => {
  localStorage.setItem('repentitor.unsynced', '3');
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }));
  expect(screen.getByText('3 answers not uploaded yet')).toBeDefined();
});

test('Training shows the card on iOS', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  );
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }));
  expect(screen.getByText('Add RepENtitor to your Home Screen')).toBeDefined();
});
