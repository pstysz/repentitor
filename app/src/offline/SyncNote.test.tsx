import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { LearnerDataProvider } from '../learner/LearnerData.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { SyncNote } from './SyncNote.tsx';
import { UNSYNCED_KEY } from './unsynced.ts';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function mount(pending: Promise<void>) {
  const port = fakeLearner({ status: 'fresh', data: { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} } });
  vi.mocked(port.pendingWrites).mockReturnValue(pending);
  return render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
        <LearnerDataProvider port={port}>
          <SyncNote />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
}

test('shows the count from storage while writes are pending', () => {
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount(new Promise(() => undefined));
  expect(screen.getByText('3 answers not uploaded yet')).toBeDefined();
});

test('uses the singular for one answer', () => {
  localStorage.setItem(UNSYNCED_KEY, '1');
  mount(new Promise(() => undefined));
  expect(screen.getByText('1 answer not uploaded yet')).toBeDefined();
});

test('renders nothing at 0', () => {
  const view = mount(new Promise(() => undefined));
  expect(view.container.querySelector('p')).toBeNull();
});

test('disappears when pending writes resolve', async () => {
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount(Promise.resolve());
  await waitFor(() => expect(screen.queryByText('3 answers not uploaded yet')).toBeNull());
});
