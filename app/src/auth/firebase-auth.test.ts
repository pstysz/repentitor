import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, type IdTokenResult, reauthenticateWithPopup, signInWithPopup, type User } from 'firebase/auth';
import { afterEach, expect, test, vi } from 'vitest';
import { appCheckWarm } from '../boot/app-check.ts';
import { APP_CHECK_WARM_UP_CAP_MS, firebaseAuthPort, hasAdminClaim, toAuthUser } from './firebase-auth.ts';
import { SIGN_IN_START_LIMIT_MS } from './standalone-guard.ts';

vi.mock('firebase/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...original,
    getAuth: vi.fn(() => ({ currentUser: null })),
    signInWithPopup: vi.fn(async () => ({})),
    reauthenticateWithPopup: vi.fn(async () => ({})),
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
