import { vi } from 'vitest';
import type { AuthPort, AuthUser } from './auth/auth.tsx';

function fakeAuth(
  user: AuthUser | null | undefined,
  signIn: () => Promise<void> = async () => undefined,
  isAdmin: () => Promise<boolean> = async () => false,
): AuthPort {
  return {
    onChange: (listener) => {
      if (user !== undefined) listener(user);
      return () => undefined;
    },
    signIn,
    reauthenticate: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined),
    isAdmin,
  };
}

export const signedIn: AuthPort = fakeAuth({ uid: 'learner-1', name: 'Ada Lovelace' });

export const admin: AuthPort = fakeAuth({ uid: 'operator-1', name: 'Grace Hopper' }, undefined, async () => true);

export const signedOut: AuthPort = fakeAuth(null);

export const pending: AuthPort = fakeAuth(undefined);
