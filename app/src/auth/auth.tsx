import { createContext, type JSX, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { reloadTab } from '../offline/sign-out.ts';
import { loadingLine } from '../theme/button.css.ts';
import { vars } from '../theme/theme.css.ts';
import { hidden } from '../training/session.css.ts';
import { SignIn } from '../views/SignIn.tsx';

export type AuthUser = { uid: string; name: string | null };

export type AuthPort = {
  onChange(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  reauthenticate(): Promise<void>;
  ready?(): Promise<void>;
  blocked?(): boolean;
  checkSignOut?(): Promise<void>;
  signOut(): Promise<void>;
  isAdmin(): Promise<boolean>;
};

const AuthUserContext = createContext<AuthUser | null>(null);
const AuthPortContext = createContext<AuthPort | null>(null);

export function useAuthUser(): AuthUser {
  const user = useContext(AuthUserContext);
  if (user === null) throw new Error('useAuthUser outside AuthGate');
  return user;
}

export function useAuthPort(): AuthPort {
  const port = useContext(AuthPortContext);
  if (port === null) throw new Error('useAuthPort outside AuthGate');
  return port;
}

export function useAdmin(): boolean | undefined {
  const port = useAuthPort();
  const { uid } = useAuthUser();
  const [answer, setAnswer] = useState<{ uid: string; admin: boolean } | undefined>(undefined);
  useEffect(() => {
    let current = true;
    const settle = (admin: boolean): void => {
      if (current) setAnswer({ uid, admin });
    };
    port.isAdmin().then(settle, () => settle(false));
    return () => {
      current = false;
    };
  }, [port, uid]);
  return answer?.uid === uid ? answer.admin : undefined;
}

const space = vars.space['space-4'];
const fullScreenPadding = `${space} max(${space}, env(safe-area-inset-right, 0px)) ${space} max(${space}, env(safe-area-inset-left, 0px))`;

export const ANNOUNCE_AFTER_MS = 300;

const GateLineContext = createContext<{ heldUntil: number } | null>(null);

export function Loading({ fullScreen = false, quiet = false }: { fullScreen?: boolean; quiet?: boolean }): JSX.Element {
  const t = useT();
  const gateLine = useContext(GateLineContext);
  const [announced, setAnnounced] = useState(() => quiet || (gateLine !== null && performance.now() < gateLine.heldUntil));
  useEffect(() => {
    if (!announced) {
      const timer = setTimeout(() => setAnnounced(true), ANNOUNCE_AFTER_MS);
      return () => clearTimeout(timer);
    }
    if (!fullScreen || gateLine === null) return undefined;
    gateLine.heldUntil = Number.POSITIVE_INFINITY;
    return () => {
      gateLine.heldUntil = performance.now() + ANNOUNCE_AFTER_MS;
    };
  }, [announced, fullScreen, gateLine]);
  return (
    <p role={quiet ? undefined : 'status'} style={{ margin: 0, padding: fullScreen ? fullScreenPadding : space }}>
      <span className={loadingLine} aria-hidden="true" />
      <span className={hidden} aria-hidden={announced ? undefined : true}>
        {t('loading.text')}
      </span>
    </p>
  );
}

function reloadAfterCheck(auth: AuthPort, reload: () => void): void {
  if (auth.checkSignOut) auth.checkSignOut().then(reload, reload);
  else reload();
}

export function AuthGate({
  auth,
  onSignedOut = reloadTab,
  cleanup,
  children,
}: {
  auth: AuthPort;
  onSignedOut?: () => void;
  cleanup?: (() => Promise<void>) | undefined;
  children?: ReactNode;
}): JSX.Element {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const clean = useRef(cleanup);
  clean.current = cleanup;
  const known = useRef(false);
  const [gateLine] = useState(() => ({ heldUntil: 0 }));
  useEffect(() => {
    let previous: AuthUser | null | undefined;
    return auth.onChange((next) => {
      if (!known.current && next === null) {
        try {
          clean.current?.().catch(() => undefined);
        } catch {}
      }
      known.current = true;
      const forced = previous && next === null;
      previous = next;
      setUser(next);
      if (forced) reloadAfterCheck(auth, () => signedOut.current());
    });
  }, [auth]);
  if (user === null) return <SignIn signIn={() => auth.signIn()} ready={auth.ready?.bind(auth)} blocked={auth.blocked?.() ?? false} />;
  return (
    <GateLineContext value={gateLine}>
      {user === undefined ? (
        <Loading fullScreen />
      ) : (
        <AuthPortContext value={auth}>
          <AuthUserContext value={user}>{children}</AuthUserContext>
        </AuthPortContext>
      )}
    </GateLineContext>
  );
}
