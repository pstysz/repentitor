import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { leave } from '../offline/sign-out.ts';
import { AuthGate, type AuthPort, type AuthUser } from './auth.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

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

function mount(auth: AuthPort, onSignedOut?: () => void): void {
  render(
    <LanguageProvider>
      <AuthGate auth={auth} {...(onSignedOut && { onSignedOut })} />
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

test('a sign-out the app did not start removes the app keys and sets the wipe mark', () => {
  localStorage.setItem('repentitor.perf', '1');
  const { auth, emit } = controlled();
  mount(auth);
  act(() => emit({ uid: 'u1', name: null }));
  act(() => emit(null));
  expect(localStorage.getItem('repentitor.perf')).toBeNull();
  expect(localStorage.getItem('repentitor-wipe')).toBe('1');
});

test('a failed clear in leave leaves the wipe mark after the sign-out', async () => {
  const { auth, emit } = controlled();
  mount(auth);
  act(() => emit({ uid: 'u1', name: null }));
  await act(() => leave({ close: () => Promise.reject(new Error('busy')), signOut: async () => emit(null), storage: localStorage }));
  expect(localStorage.getItem('repentitor-wipe')).toBe('1');
});
