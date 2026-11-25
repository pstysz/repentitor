import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from '../App.tsx';
import { AuthGate } from '../auth/auth.tsx';
import { createTranslate } from '../i18n/translate.ts';
import { LearnerDataProvider } from '../learner/LearnerData.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { AppRoutes } from '../routes.tsx';
import { SessionProvider, useSession } from '../session.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { tabs } from './Nav.tsx';

function openAt(hash: string): void {
  history.replaceState(null, '', hash);
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

const t = createTranslate('en');

function expectOnlyActive(label: string): void {
  for (const tab of tabs) {
    const name = t(tab.label);
    const current = screen.getByRole('link', { name }).getAttribute('aria-current');
    expect(current, name).toBe(name === label ? 'page' : null);
  }
}

test('the active tab carries aria-current page', () => {
  openAt('#/review');
  expectOnlyActive('Review');
});

test('a lesson marks Library active', () => {
  openAt('#/lesson/3');
  expectOnlyActive('Library');
});

let session: ReturnType<typeof useSession> | undefined;

function Probe(): null {
  session = useSession();
  return null;
}

function openInSession(hash: string): void {
  history.replaceState(null, '', hash);
  render(
    <SessionProvider>
      <Probe />
      <AuthGate auth={signedIn}>
        <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
          <LearnerDataProvider port={fakeLearner({ status: 'loading' })}>
            <AppRoutes />
          </LearnerDataProvider>
        </ProfileGate>
      </AuthGate>
    </SessionProvider>,
  );
}

test('navigation hides during a session', () => {
  openInSession('#/training');
  expect(screen.getByRole('navigation')).toBeDefined();
  act(() => session?.setActive(true));
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('a route change ends the session and shows navigation again', () => {
  openInSession('#/lesson/3');
  act(() => session?.setActive(true));
  expect(screen.queryByRole('navigation')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  expect(screen.getByRole('heading', { name: 'Library' })).toBeDefined();
  expect(screen.getByRole('navigation')).toBeDefined();
  expect(session?.active).toBe(false);
});
