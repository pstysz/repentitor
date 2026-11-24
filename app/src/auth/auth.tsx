import { type JSX, type ReactNode, useEffect, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { vars } from '../theme/theme.css.ts';
import { SignIn } from '../views/SignIn.tsx';

export type AuthUser = { uid: string; name: string | null };

export type AuthPort = {
  onChange(listener: (user: AuthUser | null) => void): () => void;
  signIn(): Promise<void>;
};

export function AuthGate({ auth, children }: { auth: AuthPort; children?: ReactNode }): JSX.Element {
  const t = useT();
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  useEffect(() => auth.onChange(setUser), [auth]);
  if (user === undefined) {
    return (
      <p role="status" style={{ margin: 0, padding: vars.space['space-4'] }}>
        {t('loading.text')}
      </p>
    );
  }
  if (user === null) return <SignIn signIn={() => auth.signIn()} />;
  return <>{children}</>;
}
