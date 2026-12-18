import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from './App.tsx';
import type { AuthPort } from './auth/auth.tsx';
import { admin, signedIn } from './test-auth.ts';
import { fakeLearner } from './test-learner.ts';
import { fakeProfile, presentData } from './test-profile.ts';

function openAt(hash: string, auth: AuthPort = signedIn): void {
  history.replaceState(null, '', hash === '' ? location.pathname : hash);
  render(<App learner={fakeLearner({ status: 'loading' })} auth={auth} profile={fakeProfile({ status: 'present', data: presentData })} />);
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

test('the sync route opens the Sync view with Back to Profile', () => {
  openAt('#/sync');
  expect(screen.getByRole('heading', { level: 1, name: 'Linked Docs' })).toBeDefined();
  expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
  expect(location.hash).toBe('#/sync');
});

test('the diagnostics route opens the diagnostics view for the admin', async () => {
  openAt('#/diagnostics', admin);
  expect(await screen.findByRole('heading', { level: 1, name: 'Diagnostics' })).toBeDefined();
  expect(location.hash).toBe('#/diagnostics');
});

test('the diagnostics route opens Training for an account without the admin claim', async () => {
  openAt('#/diagnostics');
  expect(await screen.findByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(location.hash).toBe('#/training');
});

test('the diagnostics route shows the loading status while the claim read is pending', () => {
  openAt('#/diagnostics', { ...signedIn, isAdmin: () => new Promise<boolean>(() => undefined) });
  expect(screen.getByText('Loading…')).toBeDefined();
  expect(location.hash).toBe('#/diagnostics');
});

test('the admin route opens the admin panel for the admin', async () => {
  openAt('#/admin', admin);
  expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeDefined();
  expect(location.hash).toBe('#/admin');
});

test('the admin route opens Training for an account without the admin claim', async () => {
  openAt('#/admin');
  expect(await screen.findByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(location.hash).toBe('#/training');
});

test('the admin route shows the loading status while the claim read is pending', () => {
  openAt('#/admin', { ...signedIn, isAdmin: () => new Promise<boolean>(() => undefined) });
  expect(screen.getByText('Loading…')).toBeDefined();
  expect(location.hash).toBe('#/admin');
});

test('Settings shows Back to Profile', () => {
  openAt('#/settings');
  const band = screen.getByRole('banner');
  expect(within(band).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
});
