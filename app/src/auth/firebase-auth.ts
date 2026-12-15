import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, reauthenticateWithPopup, signInWithPopup, signOut, type User } from 'firebase/auth';
import { appCheckWarm } from '../boot/app-check.ts';
import type { AuthPort, AuthUser } from './auth.tsx';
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

export function firebaseAuthPort(app: FirebaseApp, env?: GuardEnv): AuthPort {
  const auth = getAuth(app);
  return {
    onChange: (listener) => onAuthStateChanged(auth, (user) => listener(toAuthUser(user))),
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
    signOut: () => signOut(auth),
    isAdmin: () => hasAdminClaim(auth.currentUser),
  };
}
