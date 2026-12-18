import type { FirebaseApp } from 'firebase/app';
import {
  type Auth,
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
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

function rememberBlocked(storage: BlockedStorage | undefined, error: unknown): boolean {
  if (signInErrorKey(error) !== 'signIn.blocked') return false;
  try {
    storage?.setItem(BLOCKED_KEY, '1');
  } catch {}
  return true;
}

const REFRESH_KEY = 'repentitor.refreshToken';

function localStore(): BlockedStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function keepRefreshToken(storage: BlockedStorage | undefined, user: User | null): void {
  const token = user?.refreshToken;
  if (!token) return;
  try {
    storage?.setItem(REFRESH_KEY, token);
  } catch {}
}

function forgetRefreshToken(storage: BlockedStorage | undefined): void {
  try {
    storage?.removeItem(REFRESH_KEY);
  } catch {}
}

function takeRefreshToken(storage: BlockedStorage | undefined): string | null {
  try {
    const token = storage?.getItem(REFRESH_KEY) || null;
    if (token !== null) storage?.removeItem(REFRESH_KEY);
    return token;
  } catch {
    return null;
  }
}

function tokenUrl(auth: Auth): string {
  const { apiKey, tokenApiHost, apiScheme } = auth.config;
  const emulator = auth.emulatorConfig;
  const origin = emulator ? `${emulator.protocol}://${emulator.host}${emulator.port === null ? '' : `:${emulator.port}`}/` : `${apiScheme}://`;
  return `${origin}${tokenApiHost}/v1/token?key=${encodeURIComponent(apiKey)}`;
}

async function refreshSaysDisabled(auth: Auth, token: string): Promise<boolean> {
  const response = await fetch(tokenUrl(auth), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token }),
  });
  if (response.ok) return false;
  const body = (await response.json()) as { error?: { message?: unknown } };
  const message = body.error?.message;
  return typeof message === 'string' && message.split(' : ')[0] === 'USER_DISABLED';
}

function checkForcedSignOut(last: User, storage: BlockedStorage | undefined, local: BlockedStorage | undefined): Promise<void> {
  const asked = last.getIdToken(true).then(
    () => forgetRefreshToken(local),
    (error: unknown) => {
      if (!rememberBlocked(storage, error)) forgetRefreshToken(local);
    },
  );
  return settlesWithin(asked, SIGN_OUT_WAIT_MS).then(() => undefined);
}

export function firebaseAuthPort(
  app: FirebaseApp,
  env?: GuardEnv,
  storage: BlockedStorage | undefined = sessionStore(),
  local: BlockedStorage | undefined = localStore(),
): AuthPort {
  const auth = getAuth(app);
  let blocked = takeBlockedFlag(storage);
  let leaving = false;
  let check: Promise<void> = Promise.resolve();
  let coldCheck: Promise<void> | null | undefined;
  const coldStart = (): Promise<void> | null => {
    if (coldCheck !== undefined) return coldCheck;
    const token = takeRefreshToken(local);
    if (token === null || blocked) {
      coldCheck = null;
      return null;
    }
    const asked = refreshSaysDisabled(auth, token).then((disabled) => {
      if (disabled) blocked = true;
    });
    coldCheck = settlesWithin(asked, SIGN_OUT_WAIT_MS).then(() => undefined);
    return coldCheck;
  };
  return {
    onChange: (listener) => {
      let last: User | null = null;
      let states = 0;
      let closed = false;
      const deliverHeld = (order: number): void => {
        if (!closed && order === states) listener(null);
      };
      const unsubscribe = onAuthStateChanged(auth, (user) => {
        const order = ++states;
        keepRefreshToken(local, user);
        if (last !== null && user === null && !leaving) check = checkForcedSignOut(last, storage, local);
        if (user === null) leaving = false;
        last = user;
        const held = order === 1 && user === null ? coldStart() : null;
        if (held === null) {
          listener(toAuthUser(user));
          return;
        }
        void held.then(() => deliverHeld(order));
      });
      return () => {
        closed = true;
        unsubscribe();
      };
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
      forgetRefreshToken(local);
      return signOut(auth);
    },
    isAdmin: () => hasAdminClaim(auth.currentUser),
  };
}
