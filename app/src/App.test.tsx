import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from './App.tsx';
import { pending, signedIn, signedOut } from './test-auth.ts';
import { fakeProfile, presentProfile } from './test-profile.ts';

test('renders the shell root', () => {
  render(<App auth={signedIn} profile={fakeProfile({ status: 'present', data: presentProfile })} />);
  expect(screen.getByRole('main')).toBeDefined();
});

test('a signed-in learner sees the routes', () => {
  history.replaceState(null, '', '#/training');
  render(<App auth={signedIn} profile={fakeProfile({ status: 'present', data: presentProfile })} />);
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
  expect(screen.getByRole('navigation')).toBeDefined();
});

test('a signed-out visitor sees the sign-in view without navigation', () => {
  render(<App auth={signedOut} profile={fakeProfile({ status: 'present', data: presentProfile })} />);
  expect(screen.getByRole('heading', { name: 'RepENtitor' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('the loading placeholder shows until the auth state is known', () => {
  render(<App auth={pending} profile={fakeProfile({ status: 'present', data: presentProfile })} />);
  expect(screen.getByRole('status').textContent).toBe('Loading…');
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sign in with Google' })).toBeNull();
});
