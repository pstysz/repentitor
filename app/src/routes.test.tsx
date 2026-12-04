import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from './App.tsx';
import { signedIn } from './test-auth.ts';
import { fakeLearner } from './test-learner.ts';
import { fakeProfile, presentData } from './test-profile.ts';

function openAt(hash: string): void {
  history.replaceState(null, '', hash === '' ? location.pathname : hash);
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

test('an empty hash opens Training', () => {
  openAt('');
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
  expect(location.hash).toBe('#/training');
});

test.each(['#/nope', '#lesson', '#/lesson/', '#/LESSON/3', '#train'])('an unknown route opens Training for %s', (hash) => {
  openAt(hash);
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
  expect(location.hash).toBe('#/training');
});

test('a lesson route opens the lesson view', () => {
  openAt('#/lesson/12');
  expect(screen.getByRole('heading', { name: 'Lesson' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/library');
  expect(screen.getByText('Loading…')).toBeDefined();
});

test('the new word route opens the own word form before the word route', () => {
  openAt('#/library/words/new');
  expect(screen.getByRole('heading', { level: 1, name: 'Add word' })).toBeDefined();
});

test('the tricky route opens the Tricky view of the Library', () => {
  openAt('#/library/tricky');
  expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Tricky' }).getAttribute('aria-current')).toBe('page');
  expect(screen.queryByText('Coming later')).toBeNull();
});

test.each(['#/sync'])('each later route shows the coming later notice for %s', (hash) => {
  openAt(hash);
  expect(screen.getByText('Coming later')).toBeDefined();
  expect(location.hash).toBe(hash);
});

test('Settings shows Back to Profile', () => {
  openAt('#/settings');
  const band = screen.getByRole('banner');
  expect(within(band).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
});
