import type { LessonDoc } from '@repentitor/core/store/lesson';
import { removedPath } from '@repentitor/core/store/paths';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const lesson3 = {
  id: 'L03',
  kind: 'lesson',
  number: 3,
  items: [
    { id: 'c01', kind: 'correction', native: 'Ona pracuje w biurze.', full: 'She WORKS in an office.' },
    { id: 'v01', kind: 'vocab', native: 'obudzić się', en: 'wake up' },
  ],
  exercises: [],
} as unknown as LessonDoc;

const homework2 = {
  id: 'H02',
  kind: 'homework',
  number: 2,
  items: [],
  exercises: [{ id: 'e01', type: 'translate', native: 'Pracuję w domu.' }],
} as unknown as LessonDoc;

const marks = (): LearnerData => ({
  lessons: { L03: lesson3, H02: homework2 },
  progress: {},
  words: {},
  stats: {},
  removed: {
    L03: { schemaVersion: 1, updatedAt: null, items: { c01: Date.parse('2026-02-03T10:00:00Z'), v01: Date.parse('2026-02-04T23:30:00Z') } },
    H02: { schemaVersion: 1, updatedAt: null, exercises: { e01: Date.parse('2026-02-06T10:00:00Z') } },
  },
});

function open(learner: LearnerPort = fakeLearner({ status: 'fresh', data: marks() })): LearnerPort {
  history.replaceState(null, '', '#/profile/removed');
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  return learner;
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('the view shows Loading while the learner state loads', () => {
  open(fakeLearner({ status: 'loading' }));
  expect(screen.getByText('Loading…')).toBeDefined();
  expect(within(screen.getByRole('main')).queryByRole('list')).toBeNull();
});

const rows = (): HTMLElement[] => within(screen.getByRole('main')).getAllByRole('listitem');

test('the band holds Back to Profile and the title Removed tasks', () => {
  open();
  const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
  expect(within(header).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
  expect(within(header).getByRole('heading', { level: 1, name: 'Removed tasks' })).toBeDefined();
});

test('shows the lead and the rows newest first', () => {
  open();
  expect(screen.getByText('A removed task stays out of training and review. Restore it to bring it back with its progress.')).toBeDefined();
  expect(rows().map((row) => within(row).getByText(/^(Lesson|Homework) \d/).textContent)).toEqual([
    'Homework 2 · Exercise',
    'Lesson 3 · Vocabulary',
    'Lesson 3 · Correction',
  ]);
});

test('a row shows the roundel, the title, the native text for vocabulary, the place and the date', () => {
  open();
  const vocabulary = rows()[1] as HTMLElement;
  expect(within(vocabulary).getByText('L3')).toBeDefined();
  expect(within(vocabulary).getAllByText('wake up')).toHaveLength(2);
  expect(within(vocabulary).getByText('obudzić się')).toBeDefined();
  expect(within(vocabulary).getByText('Lesson 3 · Vocabulary')).toBeDefined();
  expect(within(vocabulary).getByText('Removed Feb 5')).toBeDefined();
  const correction = rows()[2] as HTMLElement;
  expect(within(correction).queryByText('Ona pracuje w biurze.')).toBeNull();
  expect(within(correction).getByText('Removed Feb 3')).toBeDefined();
});

test('a homework translate exercise reads Homework 2 · Exercise with its native text as the title', () => {
  open();
  const exercise = rows()[0] as HTMLElement;
  expect(within(exercise).getByText('H2')).toBeDefined();
  expect(within(exercise).getAllByText('Pracuję w domu.')).toHaveLength(2);
  expect(within(exercise).getByText('Homework 2 · Exercise')).toBeDefined();
});

test('a row marks the language of its title, its native text and the hidden title of the button', () => {
  open();
  const [exercise, vocabulary] = rows() as [HTMLElement, HTMLElement];
  const [nativeTitle, nativeHidden] = within(exercise).getAllByText('Pracuję w domu.');
  expect(nativeTitle?.getAttribute('lang')).toBe('pl');
  expect(nativeTitle?.getAttribute('dir')).toBe('auto');
  expect(nativeHidden?.getAttribute('lang')).toBe('pl');
  expect(nativeHidden?.getAttribute('dir')).toBe('auto');
  const [title, hidden] = within(vocabulary).getAllByText('wake up');
  expect(title?.getAttribute('lang')).toBe('en');
  expect(hidden?.getAttribute('lang')).toBe('en');
  expect(within(vocabulary).getByText('obudzić się').getAttribute('lang')).toBe('pl');
  expect(within(vocabulary).getByText('obudzić się').getAttribute('dir')).toBe('auto');
});

test('Restore names the task for a screen reader, deletes the mark and drops the row', async () => {
  const user = userEvent.setup();
  const learner = open();
  const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore wake up' });
  await waitFor(() => expect(restore.disabled).toBe(false));
  await user.click(restore);
  expect(screen.queryByRole('button', { name: 'Restore wake up' })).toBeNull();
  expect(rows()).toHaveLength(2);
  expect(document.activeElement).toBe(screen.getByText(/^A removed task stays out/));
  const ops = vi
    .mocked(learner.write)
    .mock.calls.flatMap(([written]) => written)
    .filter((op) => op.path === removedPath('learner-1', 'L03'));
  expect(ops[0]?.fields.find(({ path }) => path[0] === 'items' && path[1] === 'v01')?.value).toEqual({ kind: 'delete' });
});

test('an empty list shows one line', () => {
  open(fakeLearner({ status: 'fresh', data: { ...marks(), removed: {} } }));
  expect(screen.getByText('No removed tasks.')).toBeDefined();
  expect(screen.queryByRole('button', { name: /Restore/ })).toBeNull();
});
