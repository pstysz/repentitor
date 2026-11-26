import { createContext, type JSX, type ReactNode, useContext } from 'react';
import type { PerfOptIn } from './opt-in.ts';

const PerfContext = createContext<PerfOptIn | undefined>(undefined);

export function PerfProvider({ perf, children }: { perf?: PerfOptIn | undefined; children?: ReactNode }): JSX.Element {
  return <PerfContext value={perf}>{children}</PerfContext>;
}

export function usePerf(): PerfOptIn | undefined {
  return useContext(PerfContext);
}
