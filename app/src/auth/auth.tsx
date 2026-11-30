import { createContext, type JSX, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { reloadTab } from '../offline/sign-out.ts';
import { vars } from '../theme/theme.css.ts';
import { SignIn } from '../views/SignIn.tsx';

export type AuthUser = { uid: string; name: string | null };

export type AuthPort = {
  onChange(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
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

export function Loading(): JSX.Element {
  const t = useT();
  return (
    <p role="status" style={{ margin: 0, padding: vars.space['space-4'] }}>
      {t('loading.text')}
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
  if (user === undefined) return <Loading />;
  if (user === null) return <SignIn signIn={() => auth.signIn()} />;
  return (
    <AuthPortContext value={auth}>
      <AuthUserContext value={user}>{children}</AuthUserContext>
    </AuthPortContext>
  );
}
