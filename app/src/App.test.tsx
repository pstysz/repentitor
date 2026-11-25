import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from './App.tsx';
import { pending, signedIn, signedOut } from './test-auth.ts';
import { fakeLearner } from './test-learner.ts';
import { fakeProfile, presentData } from './test-profile.ts';

test('renders the shell root', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  expect(screen.getByRole('main')).toBeDefined();
});

test('a signed-in learner sees the routes', () => {
  history.replaceState(null, '', '#/training');
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
  expect(screen.getByRole('navigation')).toBeDefined();
});

test('a signed-out visitor sees the sign-in view without navigation', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedOut} profile={fakeProfile({ status: 'present', data: presentData })} />);
  expect(screen.getByRole('heading', { name: 'RepENtitor' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('the loading placeholder shows until the auth state is known', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={pending} profile={fakeProfile({ status: 'present', data: presentData })} />);
  expect(screen.getByRole('status').textContent).toBe('Loading…');
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sign in with Google' })).toBeNull();
});
