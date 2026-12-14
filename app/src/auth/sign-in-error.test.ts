import { expect, test } from 'vitest';
import { signInErrorKey } from './sign-in-error.ts';

test('a blocking function refusal with REGISTRATION_CLOSED gives the closed message', () => {
  const error = { code: 'auth/internal-error', message: 'Firebase: {"error":{"message":"REGISTRATION_CLOSED"}} (auth/internal-error).' };
  expect(signInErrorKey(error)).toBe('signIn.closed');
});

test('a disabled account gives the blocked message', () => {
  expect(signInErrorKey({ code: 'auth/user-disabled', message: 'Firebase: Error (auth/user-disabled).' })).toBe('signIn.blocked');
});

test('an internal error without REGISTRATION_CLOSED gives the generic message', () => {
  expect(signInErrorKey({ code: 'auth/internal-error', message: 'Firebase: Error (auth/internal-error).' })).toBe('signIn.error.generic');
});

test.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request'])('%s gives no message', (code) => {
  expect(signInErrorKey({ code, message: `Firebase: Error (${code}).` })).toBeNull();
});

test('a network failure gives the generic message', () => {
  expect(signInErrorKey({ code: 'auth/network-request-failed', message: 'Firebase: Error (auth/network-request-failed).' })).toBe(
    'signIn.error.generic',
  );
});

test.each([undefined, null, 'REGISTRATION_CLOSED', 42])('a non-object %s gives the generic message', (error) => {
  expect(signInErrorKey(error)).toBe('signIn.error.generic');
});
