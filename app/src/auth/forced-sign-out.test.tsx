import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { FirebaseApp } from 'firebase/app';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { AuthGate } from './auth.tsx';
import { firebaseAuthPort } from './firebase-auth.ts';

vi.mock('firebase/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...original,
    getAuth: vi.fn(() => ({ currentUser: null })),
    onAuthStateChanged: vi.fn(() => () => undefined),
    signOut: vi.fn(async () => undefined),
  };
});

vi.mock('../boot/app-check.ts', () => ({ appCheckWarm: vi.fn(async () => undefined) }));

afterEach(cleanup);

const BLOCKED_TEXT = 'This account is blocked. You cannot sign in with it.';

function fakeSessionStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

function openTab(storage: ReturnType<typeof fakeSessionStorage>, onSignedOut: () => void): (user: User | null) => void {
  let emit: (user: User | null) => void = () => undefined;
  vi.mocked(onAuthStateChanged).mockImplementationOnce(((_auth: unknown, next: (user: User | null) => void) => {
    emit = next;
    return () => undefined;
  }) as unknown as typeof onAuthStateChanged);
  render(
    <LanguageProvider>
      <AuthGate auth={firebaseAuthPort({} as FirebaseApp, undefined, storage)} onSignedOut={onSignedOut}>
        <p>signed in</p>
      </AuthGate>
    </LanguageProvider>,
  );
  return emit;
}

test('a forced sign-out of a blocked account shows the blocked message on the reloaded sign-in view', async () => {
  const storage = fakeSessionStorage();
  const reload = vi.fn();
  const emit = openTab(storage, reload);
  const getIdToken = vi.fn(() => Promise.reject({ code: 'auth/user-disabled' }));
  emit({ uid: 'u1', displayName: 'Ada', getIdToken } as unknown as User);
  await screen.findByText('signed in');
  emit(null);
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(getIdToken).toHaveBeenCalledWith(true);
  expect(screen.queryByText(BLOCKED_TEXT)).toBeNull();
  cleanup();

  const reloaded = openTab(storage, vi.fn());
  reloaded(null);
  expect(await screen.findByText(BLOCKED_TEXT)).toBeTruthy();
});

test('a forced sign-out of an account that is not blocked shows no message on the reloaded sign-in view', async () => {
  const storage = fakeSessionStorage();
  const reload = vi.fn();
  const emit = openTab(storage, reload);
  emit({ uid: 'u1', displayName: 'Ada', getIdToken: () => Promise.reject({ code: 'auth/user-token-expired' }) } as unknown as User);
  await screen.findByText('signed in');
  emit(null);
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  cleanup();

  const reloaded = openTab(storage, vi.fn());
  reloaded(null);
  await screen.findByRole('button', { name: /sign in with google/i });
  expect(screen.queryByText(BLOCKED_TEXT)).toBeNull();
});
