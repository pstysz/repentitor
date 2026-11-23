import { createContext, type JSX, type ReactNode, useContext, useMemo, useState } from 'react';

type Session = { active: boolean; setActive(active: boolean): void };

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children?: ReactNode }): JSX.Element {
  const [active, setActive] = useState(false);
  const session = useMemo(() => ({ active, setActive }), [active]);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
