import type { JSX } from 'react';
import './theme/global.css.ts';
import { AuthGate, type AuthPort } from './auth/auth.tsx';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
import { ReloadNotice, type ReloadNoticeProps } from './pwa/ReloadNotice.tsx';
import { AppRoutes } from './routes.tsx';
import { SessionProvider } from './session.tsx';

export function App({ update, auth }: { update?: ReloadNoticeProps | undefined; auth: AuthPort }): JSX.Element {
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <FlashProvider>
        <ToastProvider>
          <AuthGate auth={auth}>
            <AppRoutes />
          </AuthGate>
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
