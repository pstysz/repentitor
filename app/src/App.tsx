import type { JSX } from 'react';
import './theme/global.css.ts';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
import { ReloadNotice, type ReloadNoticeProps } from './pwa/ReloadNotice.tsx';
import { AppRoutes } from './routes.tsx';
import { SessionProvider } from './session.tsx';

export function App({ update }: { update?: ReloadNoticeProps | undefined }): JSX.Element {
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <FlashProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
