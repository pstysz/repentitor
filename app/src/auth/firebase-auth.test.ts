import type { IdTokenResult, User } from 'firebase/auth';
import { expect, test, vi } from 'vitest';
import { hasAdminClaim, toAuthUser } from './firebase-auth.ts';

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
