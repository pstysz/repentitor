import { type CSSProperties, createContext, type JSX, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { reloadTab } from '../offline/sign-out.ts';
import { loadingLine } from '../theme/button.css.ts';
import { vars } from '../theme/theme.css.ts';
import { SignIn } from '../views/SignIn.tsx';

export type AuthUser = { uid: string; name: string | null };

export type AuthPort = {
  onChange(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  reauthenticate(): Promise<void>;
  ready?(): Promise<void>;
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

const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

export function Loading({ fullScreen = false }: { fullScreen?: boolean }): JSX.Element {
  const t = useT();
  return (
    <p role="status" style={{ margin: 0, padding: fullScreen ? fullScreenPadding : space }}>
      <span className={loadingLine} aria-hidden="true" />
      <span style={visuallyHidden}>{t('loading.text')}</span>
    </p>
  );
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
  useEffect(() => {
    let previous: AuthUser | null | undefined;
    return auth.onChange((next) => {
      if (!known.current && next === null) {
        try {
          clean.current?.().catch(() => undefined);
        } catch {}
      }
      known.current = true;
      if (previous && next === null) signedOut.current();
      previous = next;
      setUser(next);
    });
  }, [auth]);
  if (user === undefined) return <Loading fullScreen />;
  if (user === null) return <SignIn signIn={() => auth.signIn()} ready={auth.ready?.bind(auth)} />;
  return (
    <AuthPortContext value={auth}>
      <AuthUserContext value={user}>{children}</AuthUserContext>
    </AuthPortContext>
  );
}
