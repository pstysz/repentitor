import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { LearnerDataProvider, useLearnerData } from './LearnerData.tsx';
import type { LearnerPort, LearnerState } from './port.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

function Probe(): string {
  return useLearnerData().status;
}

function mount(port: LearnerPort) {
  return render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
        <LearnerDataProvider port={port}>
          <Probe />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
}

test('watches with the uid and the account time zone', () => {
  const port = fakeLearner({ status: 'loading' });
  mount(port);
  expect(port.watch).toHaveBeenCalledWith('learner-1', 'Europe/Berlin', expect.any(Function));
});

test('children read the emitted state', () => {
  const state: LearnerState = { status: 'fresh', data: { lessons: {}, progress: {}, words: {}, stats: {} } };
  mount(fakeLearner(state));
  expect(screen.getByText('fresh')).toBeTruthy();
});

test('children render while loading', () => {
  mount(fakeLearner({ status: 'loading' }));
  expect(screen.getByText('loading')).toBeTruthy();
});

test('unmount stops the watch', () => {
  const stop = vi.fn();
  const view = mount({ watch: vi.fn(() => stop), write: vi.fn(() => Promise.resolve()) });
  view.unmount();
  expect(stop).toHaveBeenCalled();
});

test('useLearnerData outside the provider throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Probe />)).toThrow('useLearnerData outside LearnerDataProvider');
});
