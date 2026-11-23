import type { JSX } from 'react';
import './theme/global.css.ts';
import { AppRoutes } from './routes.tsx';
import { SessionProvider } from './session.tsx';

export function App(): JSX.Element {
  return (
    <SessionProvider>
      <AppRoutes />
    </SessionProvider>
  );
}
