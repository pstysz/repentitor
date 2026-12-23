import type { LessonDoc } from '@repentitor/core/store/lesson';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, LearnerState } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

function lessonDoc(kind: LessonDoc['kind'], number: number, order: number, topic: string, en: string): LessonDoc {
  const id = `${kind === 'lesson' ? 'L' : 'H'}${String(number).padStart(2, '0')}`;
  return {
    schemaVersion: 1,
    id,
    kind,
    number,
    title: `${kind === 'lesson' ? 'Lesson' : 'Homework'} ${number}`,
    topic,
    date: '2026-01-12',
    dateApprox: false,
    order,
    items: [
      {
        id: `${id}-v01`,
        kind: 'vocab',
        native: `NATIVE: ${en}`,
        en,
        accept: [en],
        alt: [],
        context: `I ${en} often.`,
        note: '',
        tags: ['vocab'],
        source: 'tutor',
      },
    ],
    grammar: [],
    exercises: [],
    updatedAt: 1,
  };
}

const lessons: Record<string, LessonDoc> = {
  L01: lessonDoc('lesson', 1, 1, 'Daily routines', 'wake up'),
  H01: lessonDoc('homework', 1, 1.5, 'Time prepositions', 'deadline'),
  L02: lessonDoc('lesson', 2, 2, 'Past simple', 'yesterday'),
  L03: lessonDoc('lesson', 3, 3, 'Future plans', 'tomorrow'),
};

const data = (entries: Record<string, LessonDoc>): LearnerData => ({ lessons: entries, progress: {}, words: {}, removed: {}, stats: {} });

function openAt(hash: string, learner: LearnerPort): void {
  history.replaceState(null, '', hash);
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

function rows(): HTMLElement[] {
  return screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('#/lesson/'));
}

test('Library lists lessons newest first', () => {
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/lesson/L03', '#/lesson/L02', '#/lesson/H01', '#/lesson/L01']);
});

test('a row roundel shows the number without padding', () => {
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  const [l03, , h01] = rows();
  expect(within(l03 as HTMLElement).getByText('L3')).toBeDefined();
  expect(within(h01 as HTMLElement).getByText('H1')).toBeDefined();
});

test('a homework row shows the Homework chip', () => {
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  const [l03, , h01] = rows();
  expect(within(h01 as HTMLElement).getByText('Homework')).toBeDefined();
  expect(within(h01 as HTMLElement).queryByText(/Time prepositions/)).toBeNull();
  expect(within(l03 as HTMLElement).queryByText('Homework')).toBeNull();
  const topic = within(l03 as HTMLElement).getByText('Future plans');
  expect(topic.getAttribute('lang')).toBe('pl');
  expect(topic.getAttribute('dir')).toBe('auto');
  expect(topic.parentElement?.textContent).toBe('Future plans · Jan 12');
  expect(
    within(h01 as HTMLElement)
      .getByText('Homework')
      .closest('[lang]'),
  ).toBeNull();
});

test('search filters by item text, case-insensitive', async () => {
  const user = userEvent.setup();
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  await user.type(screen.getByRole('searchbox', { name: 'Search lessons' }), 'WAKE');
  expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/lesson/L01']);
});

test('search shows the no match message', async () => {
  const user = userEvent.setup();
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  await user.type(screen.getByRole('searchbox', { name: 'Search lessons' }), 'xyz');
  expect(screen.getByText('No lessons match “xyz”')).toBeDefined();
  expect(rows()).toEqual([]);
});

test('search text survives a data update', async () => {
  const user = userEvent.setup();
  let emit: (state: LearnerState) => void = () => undefined;
  const learner: LearnerPort = {
    watch: (_uid, _timeZone, listener) => {
      emit = listener;
      listener({ status: 'cached', data: data(lessons) });
      return () => undefined;
    },
    write: () => Promise.resolve(),
    refreshLessons: () => undefined,
    reread: () => undefined,
    pendingWrites: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
  openAt('#/library', learner);
  await user.type(screen.getByRole('searchbox', { name: 'Search lessons' }), 'WAKE');
  act(() => emit({ status: 'fresh', data: data(lessons) }));
  expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search lessons' }).value).toBe('WAKE');
  expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/lesson/L01']);
});

test('Library shows loading on loading and on cached with zero lessons', () => {
  const states: LearnerState[] = [{ status: 'loading' }, { status: 'cached', data: data({}) }];
  for (const state of states) {
    openAt('#/library', fakeLearner(state));
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeDefined();
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByRole('searchbox')).toBeNull();
    cleanup();
  }
});

test('Library shows the Training empty state on fresh and offline data with zero lessons', () => {
  const states: LearnerState[] = [
    { status: 'fresh', data: data({}) },
    { status: 'offline', data: data({}) },
  ];
  for (const state of states) {
    openAt('#/library', fakeLearner(state));
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'No lessons yet' })).toBeDefined();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(rows()).toEqual([]);
    cleanup();
  }
});

test('the view switch links Lessons, My words and Tricky with Lessons current', () => {
  openAt('#/library', fakeLearner({ status: 'fresh', data: data(lessons) }));
  const links = within(screen.getByRole('navigation', { name: 'Library views' })).getAllByRole('link');
  expect(links.map((link) => link.textContent)).toEqual(['Lessons', 'My words', 'Tricky']);
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['#/library', '#/library/words', '#/library/tricky']);
  expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(['page', null, null]);
});

test('the view switch shows with zero lessons', () => {
  openAt('#/library', fakeLearner({ status: 'fresh', data: data({}) }));
  expect(screen.getByRole('navigation', { name: 'Library views' })).toBeDefined();
});

test('Library marks the last opened lesson', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L02', fakeLearner({ status: 'fresh', data: data(lessons) }));
  await user.click(screen.getByRole('link', { name: 'Back' }));
  expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null, null]);
});
