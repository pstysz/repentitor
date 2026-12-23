import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type JSX, StrictMode, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { admin, signedIn, signedOut } from '../test-auth.ts';
import { loadingLine } from '../theme/button.css.ts';
import { AuthGate, type AuthPort, type AuthUser, Loading, useAdmin } from './auth.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function controlled(isAdmin: () => Promise<boolean> = async () => false): {
  auth: AuthPort;
  emit: (user: AuthUser | null) => void;
} {
  let listener: (user: AuthUser | null) => void = () => undefined;
  const auth: AuthPort = {
    onChange: (next) => {
      listener = next;
      return () => undefined;
    },
    signIn: async () => undefined,
    reauthenticate: vi.fn(async () => undefined),
    signOut: async () => undefined,
    isAdmin,
  };
  return { auth, emit: (user) => listener(user) };
}

type Answer = { resolve: (admin: boolean) => void; reject: (error: Error) => void };

function answersByHand(): { isAdmin: () => Promise<boolean>; answers: Answer[] } {
  const answers: Answer[] = [];
  const isAdmin = (): Promise<boolean> =>
    new Promise<boolean>((resolve, reject) => {
      answers.push({ resolve, reject });
    });
  return { isAdmin, answers };
}

function AdminState(): JSX.Element {
  return <p data-testid="admin">{String(useAdmin())}</p>;
}

function mountAdmin(auth: AuthPort): void {
  render(
    <LanguageProvider>
      <AuthGate auth={auth}>
        <AdminState />
      </AuthGate>
    </LanguageProvider>,
  );
}

function adminState(): string | null {
  return screen.getByTestId('admin').textContent;
}

test('the admin state is unknown until the claim read settles, then holds the answer', async () => {
  const { isAdmin, answers } = answersByHand();
  const { auth, emit } = controlled(isAdmin);
  mountAdmin(auth);
  act(() => emit({ uid: 'u1', name: null }));
  expect(adminState()).toBe('undefined');
  await act(async () => answers[0]?.resolve(true));
  expect(adminState()).toBe('true');
});

test('the admin state asks again when the uid changes', async () => {
  const { isAdmin, answers } = answersByHand();
  const { auth, emit } = controlled(isAdmin);
  mountAdmin(auth);
  act(() => emit({ uid: 'u1', name: null }));
  await act(async () => answers[0]?.resolve(true));
  act(() => emit({ uid: 'u2', name: null }));
  expect(answers).toHaveLength(2);
  expect(adminState()).toBe('undefined');
  await act(async () => answers[1]?.resolve(false));
  expect(adminState()).toBe('false');
});

test('a late answer for the previous uid does not replace the answer for the current uid', async () => {
  const { isAdmin, answers } = answersByHand();
  const { auth, emit } = controlled(isAdmin);
  mountAdmin(auth);
  act(() => emit({ uid: 'u1', name: null }));
  act(() => emit({ uid: 'u2', name: null }));
  await act(async () => answers[1]?.resolve(false));
  await act(async () => answers[0]?.resolve(true));
  expect(adminState()).toBe('false');
});

test('a failed claim read gives a non-admin state', async () => {
  const { isAdmin, answers } = answersByHand();
  const { auth, emit } = controlled(isAdmin);
  mountAdmin(auth);
  act(() => emit({ uid: 'u1', name: null }));
  await act(async () => answers[0]?.reject(new Error('offline')));
  expect(adminState()).toBe('false');
});

test('the admin fake is an admin and the signed-in fake is not', async () => {
  mountAdmin(admin);
  await act(async () => undefined);
  expect(adminState()).toBe('true');
  cleanup();
  mountAdmin(signedIn);
  await act(async () => undefined);
  expect(adminState()).toBe('false');
});

function mount(auth: AuthPort, onSignedOut: () => void, clean: () => Promise<void> = async () => undefined): void {
  render(
    <LanguageProvider>
      <AuthGate auth={auth} onSignedOut={onSignedOut} cleanup={clean} />
    </LanguageProvider>,
  );
}

test('a change from signed in to null calls onSignedOut once', () => {
  const { auth, emit } = controlled();
  const onSignedOut = vi.fn();
  mount(auth, onSignedOut);
  act(() => emit({ uid: 'u1', name: null }));
  expect(onSignedOut).not.toHaveBeenCalled();
  act(() => emit(null));
  expect(onSignedOut).toHaveBeenCalledOnce();
});

test('a port with a blocked sign-out shows the blocked message on the sign-in view', () => {
  const { auth, emit } = controlled();
  mount({ ...auth, blocked: () => true }, vi.fn());
  act(() => emit(null));
  expect(screen.getByRole('status').textContent).toBe('This account is blocked. You cannot sign in with it.');
});

test('a forced sign-out shows the sign-in view at once and reloads after the check settles', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const { auth, emit } = controlled();
  const onSignedOut = vi.fn();
  mount({ ...auth, checkSignOut: () => promise }, onSignedOut);
  act(() => emit({ uid: 'u1', name: null }));
  act(() => emit(null));
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
  expect(onSignedOut).not.toHaveBeenCalled();
  await act(async () => resolve());
  expect(onSignedOut).toHaveBeenCalledOnce();
});

test('a port without a check reloads at once', () => {
  const { auth, emit } = controlled();
  const onSignedOut = vi.fn();
  mount(auth, onSignedOut);
  act(() => emit({ uid: 'u1', name: null }));
  act(() => emit(null));
  expect(onSignedOut).toHaveBeenCalledOnce();
});

test('a first null does not call onSignedOut', () => {
  const { auth, emit } = controlled();
  const onSignedOut = vi.fn();
  mount(auth, onSignedOut);
  act(() => emit(null));
  expect(onSignedOut).not.toHaveBeenCalled();
});

test('a first null calls the cleanup once', () => {
  const { auth, emit } = controlled();
  const clean = vi.fn(async () => undefined);
  mount(auth, vi.fn(), clean);
  act(() => emit(null));
  act(() => emit(null));
  expect(clean).toHaveBeenCalledOnce();
});

test('a first signed-in state does not call the cleanup', () => {
  const { auth, emit } = controlled();
  const clean = vi.fn(async () => undefined);
  mount(auth, vi.fn(), clean);
  act(() => emit({ uid: 'u1', name: null }));
  expect(clean).not.toHaveBeenCalled();
});

test('a change from signed in to null reloads without the cleanup', () => {
  const { auth, emit } = controlled();
  const onSignedOut = vi.fn();
  const clean = vi.fn(async () => undefined);
  mount(auth, onSignedOut, clean);
  act(() => emit({ uid: 'u1', name: null }));
  act(() => emit(null));
  expect(onSignedOut).toHaveBeenCalledOnce();
  expect(clean).not.toHaveBeenCalled();
});

test('a first null under StrictMode calls the cleanup once', () => {
  const clean = vi.fn(async () => undefined);
  render(
    <StrictMode>
      <LanguageProvider>
        <AuthGate auth={signedOut} cleanup={clean} />
      </LanguageProvider>
    </StrictMode>,
  );
  expect(clean).toHaveBeenCalledOnce();
});

test('a cleanup that throws still shows the sign-in view', () => {
  const { auth, emit } = controlled();
  mount(auth, vi.fn(), () => {
    throw new Error('blocked');
  });
  act(() => emit(null));
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
});

test('the gate pads its loading status by the side safe-area insets', () => {
  const { auth } = controlled();
  mount(auth, vi.fn());
  const padding = screen.getByRole('status').style.padding;
  expect(padding).not.toContain('safe-area-inset-top');
  expect(padding).toContain('env(safe-area-inset-right, 0px)');
  expect(padding).toContain('env(safe-area-inset-left, 0px)');
  expect(padding).not.toContain('safe-area-inset-bottom');
});

test('a loading status inside a view pads by space only', () => {
  render(
    <LanguageProvider>
      <Loading />
    </LanguageProvider>,
  );
  expect(screen.getByRole('status').style.padding).not.toContain('safe-area');
});

test('the loading status shows a decorative line and keeps its text for assistive technology', () => {
  render(
    <LanguageProvider>
      <Loading />
    </LanguageProvider>,
  );
  const status = screen.getByRole('status');
  const line = status.querySelector(`.${loadingLine}`);
  expect(line?.getAttribute('aria-hidden')).toBe('true');
  expect(status.textContent).toBe('Loading…');
});

test('the loading status is mounted before assistive technology gets its text', () => {
  vi.useFakeTimers();
  render(
    <LanguageProvider>
      <Loading />
    </LanguageProvider>,
  );
  const status = screen.getByRole('status');
  const text = screen.getByText('Loading…');
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(299));
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(1));
  expect(text.getAttribute('aria-hidden')).toBeNull();
  expect(screen.getByRole('status')).toBe(status);
});

function Views({ first }: { first: number }): JSX.Element {
  const [view, setView] = useState(first);
  return (
    <>
      {view > 0 && <Loading key={view} />}
      <button type="button" onClick={() => setView((current) => current + 1)}>
        next view
      </button>
    </>
  );
}

function signInAfter(ms: number, child: JSX.Element): void {
  vi.useFakeTimers();
  const { auth, emit } = controlled();
  render(
    <LanguageProvider>
      <AuthGate auth={auth}>{child}</AuthGate>
    </LanguageProvider>,
  );
  act(() => vi.advanceTimersByTime(ms));
  act(() => emit({ uid: 'u1', name: null }));
}

function nextView(): void {
  fireEvent.click(screen.getByRole('button', { name: 'next view' }));
}

function exposed(): boolean {
  return screen.getByText('Loading…').getAttribute('aria-hidden') === null;
}

test('a line that follows an announced gate line is exposed at mount', () => {
  signInAfter(300, <Loading />);
  expect(exposed()).toBe(true);
});

test('a gate line shorter than 300 ms hands nothing over', () => {
  signInAfter(200, <Loading />);
  expect(exposed()).toBe(false);
  act(() => vi.advanceTimersByTime(299));
  expect(exposed()).toBe(false);
  act(() => vi.advanceTimersByTime(1));
  expect(exposed()).toBe(true);
});

test('a line that mounts 300 ms after the gate line ended is hidden at mount', () => {
  signInAfter(300, <Views first={0} />);
  act(() => vi.advanceTimersByTime(300));
  nextView();
  expect(exposed()).toBe(false);
});

test('a line that replaces a continued view line is hidden at mount', () => {
  signInAfter(300, <Views first={1} />);
  expect(exposed()).toBe(true);
  act(() => vi.advanceTimersByTime(300));
  nextView();
  expect(exposed()).toBe(false);
  act(() => vi.advanceTimersByTime(300));
  expect(exposed()).toBe(true);
});

test('the gate line hands its announcement over under StrictMode', () => {
  vi.useFakeTimers();
  const { auth, emit } = controlled();
  render(
    <StrictMode>
      <LanguageProvider>
        <AuthGate auth={auth}>
          <Loading />
        </AuthGate>
      </LanguageProvider>
    </StrictMode>,
  );
  act(() => vi.advanceTimersByTime(300));
  act(() => emit({ uid: 'u1', name: null }));
  expect(exposed()).toBe(true);
});

test('the full-screen loading status shows the same line', () => {
  const { auth } = controlled();
  mount(auth, vi.fn());
  expect(screen.getByRole('status').querySelector(`.${loadingLine}`)).not.toBeNull();
});

test('a cleanup that rejects still shows the sign-in view', async () => {
  const { auth, emit } = controlled();
  mount(auth, vi.fn(), () => Promise.reject(new Error('blocked')));
  act(() => emit(null));
  await Promise.resolve();
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
});

test('the sign-in view waits for the port readiness before enabling the button', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const ready = vi.fn(() => promise);
  const { auth, emit } = controlled();
  mount({ ...auth, ready }, vi.fn());
  act(() => emit(null));
  expect(ready).toHaveBeenCalledOnce();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in with Google' }).getAttribute('aria-disabled')).toBe('true');
  await act(async () => resolve());
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in with Google' }).getAttribute('aria-disabled')).toBeNull();
});

test('the sign-in view of a port without readiness is enabled at once', () => {
  const { auth, emit } = controlled();
  mount(auth, vi.fn());
  act(() => emit(null));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in with Google' }).getAttribute('aria-disabled')).toBeNull();
});
