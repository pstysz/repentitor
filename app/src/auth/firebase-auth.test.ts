import type { User } from 'firebase/auth';
import { expect, test } from 'vitest';
import { toAuthUser } from './firebase-auth.ts';

test('a signed-in user maps to its uid and display name', () => {
  expect(toAuthUser({ uid: 'u1', displayName: 'Ada Lovelace' } as User)).toEqual({ uid: 'u1', name: 'Ada Lovelace' });
});

test('a user without a display name maps to a null name', () => {
  expect(toAuthUser({ uid: 'u1', displayName: null } as User)).toEqual({ uid: 'u1', name: null });
});

test('no user maps to null', () => {
  expect(toAuthUser(null)).toBeNull();
});
