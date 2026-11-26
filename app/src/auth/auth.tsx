import { createContext, type JSX, type ReactNode, useContext, useEffect, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { vars } from '../theme/theme.css.ts';
import { SignIn } from '../views/SignIn.tsx';

export type AuthUser = { uid: string; name: string | null };

export type AuthPort = {
  onChange(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
};

const AuthUserContext = createContext<AuthUser | null>(null);

export function useAuthUser(): AuthUser {
  const user = useContext(AuthUserContext);
  if (user === null) throw new Error('useAuthUser outside AuthGate');
  return user;
}

export function Loading(): JSX.Element {
  const t = useT();
  return (
    <p role="status" style={{ margin: 0, padding: vars.space['space-4'] }}>
      {t('loading.text')}
    </p>
  );
}

export function AuthGate({ auth, children }: { auth: AuthPort; children?: ReactNode }): JSX.Element {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  useEffect(() => auth.onChange(setUser), [auth]);
  if (user === undefined) return <Loading />;
  if (user === null) return <SignIn signIn={() => auth.signIn()} />;
  return <AuthUserContext value={user}>{children}</AuthUserContext>;
}
