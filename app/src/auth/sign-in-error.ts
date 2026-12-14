import { REGISTRATION_CLOSED } from '@repentitor/core/store/platform-config';

const dismissed = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

export function signInErrorKey(error: unknown): 'signIn.closed' | 'signIn.blocked' | 'signIn.error.generic' | null {
  if (typeof error !== 'object' || error === null) return 'signIn.error.generic';
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && dismissed.has(code)) return null;
  if (code === 'auth/user-disabled') return 'signIn.blocked';
  if (code === 'auth/internal-error' && typeof message === 'string' && message.includes(REGISTRATION_CLOSED)) return 'signIn.closed';
  return 'signIn.error.generic';
}
