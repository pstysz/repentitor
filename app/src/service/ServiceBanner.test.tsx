import type { LessonDoc } from '@repentitor/core/store/lesson';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { ServiceBanner } from './ServiceBanner.tsx';
import { type ServiceState, type ServiceStatePort, ServiceStateProvider } from './ServiceState.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const portOf = (state: ServiceState): ServiceStatePort => ({
  watch: (listener) => {
    listener(state, 'on');
    return () => undefined;
  },
});

function showBanner(state: ServiceState): void {
  render(
    <ServiceStateProvider port={portOf(state)}>
      <ServiceBanner />
    </ServiceStateProvider>,
  );
}

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L06',
  kind: 'lesson',
  number: 6,
  title: 'Lesson 6',
  topic: 'Habits',
  date: '2026-01-12',
  dateApprox: false,
  order: 6,
  items: [
    {
      id: 'v1',
      kind: 'vocab',
      native: 'wstawać',
      en: 'get up',
      accept: ['get up'],
      alt: [],
      context: 'I GET UP at seven.',
      note: '',
      tags: [],
      source: 'tutor',
    },
  ],
  grammar: [],
  exercises: [],
  updatedAt: 1,
};

const data: LearnerData = { lessons: { L06: lesson }, progress: {}, words: {}, removed: {}, stats: {} };

test('the banner shows its title and text in maintenance', () => {
  showBanner('maintenance');
  expect(screen.getByText('Maintenance')).toBeDefined();
  expect(screen.getByText('Sync and Claude features are paused. Your lessons and progress are safe. Training continues.')).toBeDefined();
});

test('the banner shows its title and text in hardStop', () => {
  showBanner('hardStop');
  expect(screen.getByText('Claude features are off')).toBeDefined();
  expect(screen.getByText('Sync and Claude features are off for now. Your lessons and progress are safe. Training continues.')).toBeDefined();
});

test('the banner has no close control', () => {
  showBanner('hardStop');
  expect(screen.queryByRole('button')).toBeNull();
});

test('the banner renders nothing in normal', () => {
  showBanner('normal');
  expect(screen.queryByText('Maintenance')).toBeNull();
  expect(screen.queryByText('Claude features are off')).toBeNull();
});

test('a view shows the banner and a training session hides it', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '#/training');
  render(
    <App
      learner={fakeLearner({ status: 'fresh', data })}
      auth={signedIn}
      profile={fakeProfile({ status: 'present', data: presentData })}
      service={portOf('hardStop')}
    />,
  );
  expect(screen.getByText('Claude features are off')).toBeDefined();
  const practise = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise.disabled).toBe(false));
  await user.click(practise);
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(screen.queryByText('Claude features are off')).toBeNull();
});

test('the round summary hides the banner in maintenance', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '#/training');
  render(
    <App
      learner={fakeLearner({ status: 'fresh', data })}
      auth={signedIn}
      profile={fakeProfile({ status: 'present', data: presentData })}
      service={portOf('maintenance')}
    />,
  );
  expect(screen.getByText('Maintenance')).toBeDefined();
  const practise = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise.disabled).toBe(false));
  await user.click(practise);
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(screen.queryByText('Maintenance')).toBeNull();
});
