import { createContext, type JSX, type ReactNode, useContext, useMemo, useState } from 'react';
import { useHashLocation } from 'wouter/use-hash-location';

type Session = { active: boolean; setActive(active: boolean): void };

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children?: ReactNode }): JSX.Element {
  const [location] = useHashLocation();
  const [active, setActive] = useState(false);
  const [seen, setSeen] = useState(location);
  if (seen !== location) {
    setSeen(location);
    setActive(false);
  }
  const session = useMemo(() => ({ active, setActive }), [active]);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
