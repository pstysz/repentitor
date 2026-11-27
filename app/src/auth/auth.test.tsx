import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { signedOut } from '../test-auth.ts';
import { AuthGate, type AuthPort, type AuthUser } from './auth.tsx';

afterEach(cleanup);

function controlled(): { auth: AuthPort; emit: (user: AuthUser | null) => void } {
  let listener: (user: AuthUser | null) => void = () => undefined;
  const auth: AuthPort = {
    onChange: (next) => {
      listener = next;
      return () => undefined;
    },
    signIn: async () => undefined,
    signOut: async () => undefined,
  };
  return { auth, emit: (user) => listener(user) };
}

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

test('a cleanup that rejects still shows the sign-in view', async () => {
  const { auth, emit } = controlled();
  mount(auth, vi.fn(), () => Promise.reject(new Error('blocked')));
  act(() => emit(null));
  await Promise.resolve();
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDefined();
});
