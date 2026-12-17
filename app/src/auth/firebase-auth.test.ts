import type { FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  type IdTokenResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { afterEach, expect, test, vi } from 'vitest';
import { appCheckWarm } from '../boot/app-check.ts';
import { SIGN_OUT_WAIT_MS } from '../offline/sign-out.ts';
import { APP_CHECK_WARM_UP_CAP_MS, firebaseAuthPort, hasAdminClaim, toAuthUser } from './firebase-auth.ts';
import { SIGN_IN_START_LIMIT_MS } from './standalone-guard.ts';

vi.mock('firebase/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...original,
    getAuth: vi.fn(() => ({ currentUser: null })),
    signInWithPopup: vi.fn(async () => ({})),
    reauthenticateWithPopup: vi.fn(async () => ({})),
    onAuthStateChanged: vi.fn(() => () => undefined),
    signOut: vi.fn(async () => undefined),
  };
});

vi.mock('../boot/app-check.ts', () => ({ appCheckWarm: vi.fn(async () => undefined) }));

afterEach(() => {
  vi.useRealTimers();
});

test('a signed-in user maps to its uid and display name', () => {
  expect(toAuthUser({ uid: 'u1', displayName: 'Ada Lovelace' } as User)).toEqual({ uid: 'u1', name: 'Ada Lovelace' });
});

test('a user without a display name maps to a null name', () => {
  expect(toAuthUser({ uid: 'u1', displayName: null } as User)).toEqual({ uid: 'u1', name: null });
});

test('no user maps to null', () => {
  expect(toAuthUser(null)).toBeNull();
});

function userWithToken(read: () => Promise<Pick<IdTokenResult, 'claims'>>): { user: User; getIdTokenResult: ReturnType<typeof vi.fn> } {
  const getIdTokenResult = vi.fn(read);
  return { user: { uid: 'u1', getIdTokenResult } as unknown as User, getIdTokenResult };
}

test('a token with the admin claim set to true is an admin', async () => {
  const { user } = userWithToken(async () => ({ claims: { admin: true } }));
  expect(await hasAdminClaim(user)).toBe(true);
});

test('a token without the admin claim is not an admin', async () => {
  const { user } = userWithToken(async () => ({ claims: {} }));
  expect(await hasAdminClaim(user)).toBe(false);
});

test('a token with the admin claim as the text true is not an admin', async () => {
  const { user } = userWithToken(async () => ({ claims: { admin: 'true' } }));
  expect(await hasAdminClaim(user)).toBe(false);
});

test('no user is not an admin', async () => {
  expect(await hasAdminClaim(null)).toBe(false);
});

test('a failed token read is not an admin', async () => {
  const { user } = userWithToken(() => Promise.reject(new Error('offline')));
  expect(await hasAdminClaim(user)).toBe(false);
});

test('the claim read does not force a token refresh', async () => {
  const { user, getIdTokenResult } = userWithToken(async () => ({ claims: { admin: true } }));
  await hasAdminClaim(user);
  expect(getIdTokenResult).toHaveBeenCalledOnce();
  expect(getIdTokenResult).not.toHaveBeenCalledWith(true);
});

test('sign-in asks Google for the account chooser', async () => {
  await firebaseAuthPort({} as FirebaseApp).signIn();
  expect(signInWithPopup).toHaveBeenCalledOnce();
  const provider = vi.mocked(signInWithPopup).mock.calls[0]?.[1];
  expect(provider).toBeInstanceOf(GoogleAuthProvider);
  expect((provider as GoogleAuthProvider).getCustomParameters()).toEqual({ prompt: 'select_account' });
});

test('reauthenticate asks the current user for the account chooser', async () => {
  const user = { uid: 'u1' } as User;
  vi.mocked(getAuth).mockReturnValueOnce({ currentUser: user } as unknown as ReturnType<typeof getAuth>);
  await firebaseAuthPort({} as FirebaseApp).reauthenticate();
  expect(reauthenticateWithPopup).toHaveBeenCalledOnce();
  const [calledUser, provider] = vi.mocked(reauthenticateWithPopup).mock.calls[0] ?? [];
  expect(calledUser).toBe(user);
  expect(provider).toBeInstanceOf(GoogleAuthProvider);
  expect((provider as GoogleAuthProvider).getCustomParameters()).toEqual({ prompt: 'select_account' });
});

test('reauthenticate in a standalone app whose sheet never opens rejects after the start limit', async () => {
  vi.useFakeTimers();
  vi.mocked(getAuth).mockReturnValueOnce({ currentUser: { uid: 'u1' } } as unknown as ReturnType<typeof getAuth>);
  vi.mocked(reauthenticateWithPopup).mockImplementationOnce(() => new Promise(() => undefined));
  const result = firebaseAuthPort({} as FirebaseApp, guardEnv(true)).reauthenticate();
  const outcome = expect(result).rejects.toMatchObject({ code: 'auth/popup-not-opened' });
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS);
  await outcome;
});

test('reauthenticate rejects with no current user', async () => {
  await expect(firebaseAuthPort({} as FirebaseApp).reauthenticate()).rejects.toThrow('No signed-in user');
  expect(reauthenticateWithPopup).not.toHaveBeenCalled();
});

function guardEnv(standalone: boolean): NonNullable<Parameters<typeof firebaseAuthPort>[1]> {
  return {
    doc: document,
    standalone,
    setTimeout: (handler, ms) => window.setTimeout(handler, ms),
    clearTimeout: (handle) => window.clearTimeout(handle),
  };
}

test('a sign-in in a standalone app whose sheet never opens rejects after the start limit', async () => {
  vi.useFakeTimers();
  vi.mocked(signInWithPopup).mockImplementationOnce(() => new Promise(() => undefined));
  const result = firebaseAuthPort({} as FirebaseApp, guardEnv(true)).signIn();
  const outcome = expect(result).rejects.toMatchObject({ code: 'auth/popup-not-opened' });
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS);
  await outcome;
});

test('a sign-in outside a standalone app resolves when the popup resolves', async () => {
  await expect(firebaseAuthPort({} as FirebaseApp, guardEnv(false)).signIn()).resolves.toBeUndefined();
  expect(signInWithPopup).toHaveBeenCalled();
});

test('the port is ready when the App Check warm-up settles', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  vi.mocked(appCheckWarm).mockReturnValueOnce(promise);
  vi.useFakeTimers();
  const ready = firebaseAuthPort({} as FirebaseApp, guardEnv(false)).ready?.();
  const settled = vi.fn();
  void ready?.then(settled);
  await vi.advanceTimersByTimeAsync(APP_CHECK_WARM_UP_CAP_MS - 1);
  expect(settled).not.toHaveBeenCalled();
  resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(settled).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test('the port is ready at the warm-up cap when the warm-up never settles', async () => {
  vi.mocked(appCheckWarm).mockReturnValueOnce(new Promise(() => undefined));
  vi.useFakeTimers();
  const ready = firebaseAuthPort({} as FirebaseApp, guardEnv(false)).ready?.();
  const settled = vi.fn();
  void ready?.then(settled);
  await vi.advanceTimersByTimeAsync(APP_CHECK_WARM_UP_CAP_MS - 1);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

const BLOCKED_KEY = 'repentitor.blocked';

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    },
  };
}

function watched(storage: ReturnType<typeof fakeStorage>) {
  let emit: (user: User | null) => void = () => undefined;
  vi.mocked(onAuthStateChanged).mockImplementationOnce(((_auth: unknown, next: (user: User | null) => void) => {
    emit = next;
    return () => undefined;
  }) as unknown as typeof onAuthStateChanged);
  const port = firebaseAuthPort({} as FirebaseApp, undefined, storage);
  const listener = vi.fn();
  port.onChange(listener);
  return { port, listener, emit: (user: User | null) => emit(user) };
}

function learner(getIdToken: () => Promise<string>): User {
  return { uid: 'u1', displayName: null, getIdToken: vi.fn(getIdToken) } as unknown as User;
}

test('a forced sign-out of a disabled user stores the blocked flag', async () => {
  const storage = fakeStorage();
  const { port, emit } = watched(storage);
  const user = learner(() => Promise.reject({ code: 'auth/user-disabled' }));
  emit(user);
  emit(null);
  await port.checkSignOut?.();
  expect(user.getIdToken).toHaveBeenCalledWith(true);
  expect(storage.items.get(BLOCKED_KEY)).toBe('1');
});

test('a forced sign-out reports null before the token check settles', async () => {
  const { port, listener, emit } = watched(fakeStorage());
  const { promise, resolve } = Promise.withResolvers<string>();
  emit(learner(() => promise));
  emit(null);
  expect(listener).toHaveBeenLastCalledWith(null);
  const settled = vi.fn();
  void port.checkSignOut?.().then(settled);
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  resolve('token');
  await port.checkSignOut?.();
  expect(settled).toHaveBeenCalledOnce();
});

test('a forced sign-out with an expired token stores no flag', async () => {
  const storage = fakeStorage();
  const { port, emit } = watched(storage);
  emit(learner(() => Promise.reject({ code: 'auth/user-token-expired' })));
  emit(null);
  await port.checkSignOut?.();
  expect(storage.items.size).toBe(0);
});

test('a sign-out the app started asks for no token', async () => {
  const storage = fakeStorage();
  const { port, emit } = watched(storage);
  const user = learner(() => Promise.reject({ code: 'auth/user-disabled' }));
  emit(user);
  await port.signOut();
  emit(null);
  await port.checkSignOut?.();
  expect(signOut).toHaveBeenCalledOnce();
  expect(user.getIdToken).not.toHaveBeenCalled();
  expect(storage.items.size).toBe(0);
});

test('a token check that never settles ends at the sign-out wait', async () => {
  vi.useFakeTimers();
  const { port, emit } = watched(fakeStorage());
  emit(learner(() => new Promise(() => undefined)));
  emit(null);
  const settled = vi.fn();
  void port.checkSignOut?.().then(settled);
  await vi.advanceTimersByTimeAsync(SIGN_OUT_WAIT_MS - 1);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledOnce();
});

test('a stored flag is read once and removed at creation', () => {
  const storage = fakeStorage({ [BLOCKED_KEY]: '1' });
  const first = firebaseAuthPort({} as FirebaseApp, undefined, storage);
  expect(storage.items.has(BLOCKED_KEY)).toBe(false);
  expect(first.blocked?.()).toBe(true);
  expect(first.blocked?.()).toBe(true);
  expect(firebaseAuthPort({} as FirebaseApp, undefined, storage).blocked?.()).toBe(false);
});

test('a stored value other than 1 is not a blocked flag', () => {
  const storage = fakeStorage({ [BLOCKED_KEY]: 'yes' });
  expect(firebaseAuthPort({} as FirebaseApp, undefined, storage).blocked?.()).toBe(false);
  expect(storage.items.has(BLOCKED_KEY)).toBe(true);
});

test('a port without a given storage reads the session storage', () => {
  sessionStorage.setItem(BLOCKED_KEY, '1');
  expect(firebaseAuthPort({} as FirebaseApp).blocked?.()).toBe(true);
  expect(sessionStorage.getItem(BLOCKED_KEY)).toBeNull();
});

test('storage that throws leaves the port working', async () => {
  const boom = () => {
    throw new Error('storage denied');
  };
  const storage = { getItem: boom, setItem: boom, removeItem: boom };
  let emit: (user: User | null) => void = () => undefined;
  vi.mocked(onAuthStateChanged).mockImplementationOnce(((_auth: unknown, next: (user: User | null) => void) => {
    emit = next;
    return () => undefined;
  }) as unknown as typeof onAuthStateChanged);
  const port = firebaseAuthPort({} as FirebaseApp, undefined, storage);
  const listener = vi.fn();
  port.onChange(listener);
  expect(port.blocked?.()).toBe(false);
  emit(learner(() => Promise.reject({ code: 'auth/user-disabled' })));
  emit(null);
  await expect(port.checkSignOut?.()).resolves.toBeUndefined();
  expect(listener).toHaveBeenLastCalledWith(null);
});
