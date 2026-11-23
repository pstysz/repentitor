import type { JSX } from 'react';
import './theme/global.css.ts';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
import { AppRoutes } from './routes.tsx';
import { SessionProvider } from './session.tsx';

export function App(): JSX.Element {
  return (
    <SessionProvider>
      <FlashProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
