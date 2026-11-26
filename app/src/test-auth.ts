import { vi } from 'vitest';
import type { AuthPort, AuthUser } from './auth/auth.tsx';

function fakeAuth(user: AuthUser | null | undefined, signIn: () => Promise<void> = async () => undefined): AuthPort {
  return {
    onChange: (listener) => {
      if (user !== undefined) listener(user);
      return () => undefined;
    },
    signIn,
    signOut: vi.fn(async () => undefined),
  };
}

export const signedIn: AuthPort = fakeAuth({ uid: 'learner-1', name: 'Ada Lovelace' });

export const signedOut: AuthPort = fakeAuth(null);

export const pending: AuthPort = fakeAuth(undefined);
