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
    getAuth: vi.fn(() => ({
      currentUser: null,
      config: { apiKey: 'test-key', apiScheme: 'https', tokenApiHost: 'securetoken.googleapis.com' },
      emulatorConfig: null,
    })),
    onAuthStateChanged: vi.fn(() => () => undefined),
    signOut: vi.fn(async () => undefined),
  };
});

vi.mock('../boot/app-check.ts', () => ({ appCheckWarm: vi.fn(async () => undefined) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

function openTab(
  storage: ReturnType<typeof fakeSessionStorage>,
  onSignedOut: () => void,
  local: ReturnType<typeof fakeSessionStorage> = fakeSessionStorage(),
): (user: User | null) => void {
  let emit: (user: User | null) => void = () => undefined;
  vi.mocked(onAuthStateChanged).mockImplementationOnce(((_auth: unknown, next: (user: User | null) => void) => {
    emit = next;
    return () => undefined;
  }) as unknown as typeof onAuthStateChanged);
  render(
    <LanguageProvider>
      <AuthGate auth={firebaseAuthPort({} as FirebaseApp, undefined, storage, local)} onSignedOut={onSignedOut}>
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

const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token?key=test-key';

function answerRefresh(message: string): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message } }), { status: 400 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function signedInThenClosed(local: ReturnType<typeof fakeSessionStorage>): void {
  const emit = openTab(fakeSessionStorage(), vi.fn(), local);
  emit({ uid: 'u1', displayName: 'Ada', refreshToken: 'r1', getIdToken: vi.fn() } as unknown as User);
  cleanup();
}

test('a cold start of a blocked account shows the blocked message on the sign-in view', async () => {
  const local = fakeSessionStorage();
  signedInThenClosed(local);
  const fetchMock = answerRefresh('USER_DISABLED');

  const cold = openTab(fakeSessionStorage(), vi.fn(), local);
  cold(null);
  expect(await screen.findByText(BLOCKED_TEXT)).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledOnce();
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(TOKEN_URL);
  expect(init.method).toBe('POST');
  expect(new Headers(init.headers).get('Content-Type')).toBe('application/x-www-form-urlencoded');
  expect(String(init.body)).toBe('grant_type=refresh_token&refresh_token=r1');
});

test('a cold start after a revoked session that is not blocked shows no message', async () => {
  const local = fakeSessionStorage();
  signedInThenClosed(local);
  answerRefresh('TOKEN_EXPIRED');

  const cold = openTab(fakeSessionStorage(), vi.fn(), local);
  cold(null);
  await screen.findByRole('button', { name: /sign in with google/i });
  expect(screen.queryByText(BLOCKED_TEXT)).toBeNull();
});

test('a cold start after a sign-out the app started asks for no token', async () => {
  const local = fakeSessionStorage();
  const port = firebaseAuthPort({} as FirebaseApp, undefined, fakeSessionStorage(), local);
  let emit: (user: User | null) => void = () => undefined;
  vi.mocked(onAuthStateChanged).mockImplementationOnce(((_auth: unknown, next: (user: User | null) => void) => {
    emit = next;
    return () => undefined;
  }) as unknown as typeof onAuthStateChanged);
  port.onChange(() => undefined);
  emit({ uid: 'u1', displayName: 'Ada', refreshToken: 'r1', getIdToken: vi.fn() } as unknown as User);
  await port.signOut();
  const fetchMock = answerRefresh('USER_DISABLED');

  const cold = openTab(fakeSessionStorage(), vi.fn(), local);
  cold(null);
  await screen.findByRole('button', { name: /sign in with google/i });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.queryByText(BLOCKED_TEXT)).toBeNull();
});
