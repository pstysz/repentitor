import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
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

function mount(auth: AuthPort, onSignedOut: () => void): void {
  render(
    <LanguageProvider>
      <AuthGate auth={auth} onSignedOut={onSignedOut} />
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
