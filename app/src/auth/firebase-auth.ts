import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, reauthenticateWithPopup, signInWithPopup, signOut, type User } from 'firebase/auth';
import { appCheckWarm } from '../boot/app-check.ts';
import { SIGN_OUT_WAIT_MS, settlesWithin } from '../offline/sign-out.ts';
import type { AuthPort, AuthUser } from './auth.tsx';
import { signInErrorKey } from './sign-in-error.ts';
import { type GuardEnv, guardStandaloneSignIn, opensStandaloneWindow } from './standalone-guard.ts';

export const APP_CHECK_WARM_UP_CAP_MS = 5_000;

function browserEnv(): GuardEnv {
  return {
    doc: document,
    standalone: opensStandaloneWindow({
      userAgent: navigator.userAgent,
      standalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    }),
    setTimeout: (handler, ms) => window.setTimeout(handler, ms),
    clearTimeout: (handle) => window.clearTimeout(handle),
  };
}

export function toAuthUser(user: User | null): AuthUser | null {
  return user && { uid: user.uid, name: user.displayName };
}

export async function hasAdminClaim(user: User | null): Promise<boolean> {
  if (user === null) return false;
  try {
    const token = await user.getIdTokenResult();
    return token.claims.admin === true;
  } catch {
    return false;
  }
}

type BlockedStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const BLOCKED_KEY = 'repentitor.blocked';

function sessionStore(): BlockedStorage | undefined {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

function takeBlockedFlag(storage: BlockedStorage | undefined): boolean {
  try {
    const flag = storage?.getItem(BLOCKED_KEY) === '1';
    if (flag) storage?.removeItem(BLOCKED_KEY);
    return flag;
  } catch {
    return false;
  }
}

function rememberBlocked(storage: BlockedStorage | undefined, error: unknown): void {
  if (signInErrorKey(error) !== 'signIn.blocked') return;
  try {
    storage?.setItem(BLOCKED_KEY, '1');
  } catch {}
}

export function firebaseAuthPort(app: FirebaseApp, env?: GuardEnv, storage: BlockedStorage | undefined = sessionStore()): AuthPort {
  const auth = getAuth(app);
  const blocked = takeBlockedFlag(storage);
  let leaving = false;
  let check: Promise<void> = Promise.resolve();
  return {
    onChange: (listener) => {
      let last: User | null = null;
      return onAuthStateChanged(auth, (user) => {
        if (last !== null && user === null && !leaving) {
          check = settlesWithin(
            last.getIdToken(true).then(
              () => undefined,
              (error: unknown) => rememberBlocked(storage, error),
            ),
            SIGN_OUT_WAIT_MS,
          ).then(() => undefined);
        }
        if (user === null) leaving = false;
        last = user;
        listener(toAuthUser(user));
      });
    },
    blocked: () => blocked,
    checkSignOut: () => check,
    signIn: async () => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await guardStandaloneSignIn(() => signInWithPopup(auth, provider).then(() => undefined), env ?? browserEnv());
    },
    reauthenticate: async () => {
      const user = auth.currentUser;
      if (user === null) throw new Error('No signed-in user');
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await guardStandaloneSignIn(() => reauthenticateWithPopup(user, provider).then(() => undefined), env ?? browserEnv());
    },
    ready: async () => {
      const timers = env ?? browserEnv();
      let timer: number | undefined;
      const cap = new Promise<void>((resolve) => {
        timer = timers.setTimeout(resolve, APP_CHECK_WARM_UP_CAP_MS);
      });
      try {
        await Promise.race([appCheckWarm(app), cap]);
      } finally {
        if (timer !== undefined) timers.clearTimeout(timer);
      }
    },
    signOut: () => {
      leaving = true;
      return signOut(auth);
    },
    isAdmin: () => hasAdminClaim(auth.currentUser),
  };
}
