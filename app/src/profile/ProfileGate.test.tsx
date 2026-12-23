import { act, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { AuthGate, type AuthPort } from '../auth/auth.tsx';
import { insetColumn } from '../frame/frame.css.ts';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';
import { ProfileGate, useProfile } from './ProfileGate.tsx';
import type { ProfilePort } from './port.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.documentElement.lang = '';
});

function ProfileProbe(): JSX.Element {
  const { uid, data } = useProfile();
  return <p>{`${uid} ${data.displayName}`}</p>;
}

function OnboardedProbe(): JSX.Element {
  return <p>{`onboarded ${useProfile().onboarded}`}</p>;
}

function gated(profile: ProfilePort): JSX.Element {
  return (
    <AuthGate auth={signedIn}>
      <ProfileGate profile={profile}>
        <OnboardedProbe />
      </ProfileGate>
    </AuthGate>
  );
}

test('loading shows the status without navigation', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'loading' })} />);
  expect(screen.getByRole('status').textContent).toBe('Loading…');
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('an absent profile shows the onboarding without navigation', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'absent' })} />);
  expect(screen.getByRole('heading', { name: 'Set up your profile' })).toBeDefined();
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('a present profile shows the navigation', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  expect(screen.getByRole('navigation')).toBeDefined();
});

test('an error shows the load error with a reload', () => {
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'error' })} />);
  expect(screen.getByRole('alert').textContent).toContain('Your profile could not be loaded.');
  expect(screen.getByRole('alert').className).toBe(insetColumn);
  expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('the gate watches the signed-in learner', () => {
  const profile = fakeProfile({ status: 'present', data: presentData });
  render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={profile}>
        <ProfileProbe />
      </ProfileGate>
    </AuthGate>,
  );
  expect(profile.watch).toHaveBeenCalledWith('learner-1', expect.any(Function));
  expect(screen.getByText('learner-1 Ada')).toBeDefined();
});

test('the account language reaches the html lang', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  render(
    <LanguageProvider>
      <App
        learner={fakeLearner({ status: 'loading' })}
        auth={signedIn}
        profile={fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'pl' } })}
      />
    </LanguageProvider>,
  );
  expect(document.documentElement.lang).toBe('pl');
});

test('the account language is cleared on unmount', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'pl' } });
  const { rerender } = render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={profile} />
    </LanguageProvider>,
  );
  rerender(<LanguageProvider />);
  expect(document.documentElement.lang).toBe('en');
});

test('a profile that was absent in this session is onboarded', () => {
  const { port, emit } = liveProfile({ status: 'absent' });
  render(gated(port));
  act(() => emit({ status: 'present', data: presentData }));
  expect(screen.getByText('onboarded true')).toBeDefined();
});

test('a profile present from the start is not onboarded', () => {
  render(gated(fakeProfile({ status: 'present', data: presentData })));
  expect(screen.getByText('onboarded false')).toBeDefined();
});

function startApp(): { signIn: () => void; loadProfile: () => void } {
  vi.useFakeTimers();
  history.replaceState(null, '', '/');
  let listener: Parameters<AuthPort['onChange']>[0] = () => undefined;
  const auth: AuthPort = {
    ...signedIn,
    onChange: (next) => {
      listener = next;
      return () => undefined;
    },
  };
  const { port, emit } = liveProfile({ status: 'loading' });
  render(<App learner={fakeLearner({ status: 'loading' })} auth={auth} profile={port} />);
  return {
    signIn: () => act(() => listener({ uid: 'learner-1', name: 'Ada Lovelace' })),
    loadProfile: () => act(() => emit({ status: 'present', data: presentData })),
  };
}

function wait(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

function line(): HTMLElement {
  return screen.getByText('Loading…');
}

test('a slow start announces the loading line once', () => {
  const { signIn, loadProfile } = startApp();
  const authLine = line();
  expect(authLine.getAttribute('aria-hidden')).toBe('true');
  wait(300);
  expect(authLine.getAttribute('aria-hidden')).toBeNull();
  wait(2700);
  signIn();
  const profileLine = line();
  expect(profileLine).not.toBe(authLine);
  expect(profileLine.getAttribute('aria-hidden')).toBeNull();
  wait(3000);
  loadProfile();
  const viewLine = line();
  expect(viewLine).not.toBe(profileLine);
  expect(viewLine.getAttribute('aria-hidden')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
});

test('a slow view line after two fast gates is announced after its own delay', () => {
  const { signIn, loadProfile } = startApp();
  wait(100);
  signIn();
  wait(100);
  loadProfile();
  expect(screen.getByRole('heading', { name: 'Training' })).toBeDefined();
  expect(line().getAttribute('aria-hidden')).toBe('true');
  wait(299);
  expect(line().getAttribute('aria-hidden')).toBe('true');
  wait(1);
  expect(line().getAttribute('aria-hidden')).toBeNull();
});
