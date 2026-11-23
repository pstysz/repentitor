import { createContext, type JSX, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useHashLocation } from 'wouter/use-hash-location';
import { FLASH_MS } from './durations.ts';
import { Notice } from './Notice.tsx';
import * as styles from './notice.css.ts';

type Flash = { message: string; at: string };
type FlashState = { current: Flash | null; show(message: string): void };

const FlashContext = createContext<FlashState | null>(null);

export function FlashProvider({ children }: { children?: ReactNode }): JSX.Element {
  const [location] = useHashLocation();
  const [flash, setFlash] = useState<Flash | null>(null);
  if (flash && flash.at !== location) setFlash(null);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const show = useCallback((message: string) => setFlash({ message, at: location }), [location]);
  const state = useMemo(() => ({ current: flash, show }), [flash, show]);
  return <FlashContext.Provider value={state}>{children}</FlashContext.Provider>;
}

export function useFlash(): (message: string) => void {
  const state = useContext(FlashContext);
  if (!state) throw new Error('useFlash needs a FlashProvider');
  return state.show;
}

export function FlashSlot(): JSX.Element {
  const flash = useContext(FlashContext)?.current;
  return (
    <div role="status" className={styles.flashSlot}>
      {flash && <Notice tone="info" title={flash.message} />}
    </div>
  );
}
