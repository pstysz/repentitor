import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from '../App.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

test('Training shows the empty state', () => {
  history.replaceState(null, '', '#/training');
  render(
    <App
      learner={fakeLearner({ status: 'fresh', data: { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} } })}
      auth={signedIn}
      profile={fakeProfile({ status: 'present', data: presentData })}
    />,
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: 'No lessons yet' })).toBeDefined();
  expect(screen.getByText('The first lesson arrives with the next lesson update.')).toBeDefined();
});
