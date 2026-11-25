import { createContext, type JSX, type ReactNode, useContext, useEffect, useState } from 'react';
import { useProfile } from '../profile/ProfileGate.tsx';
import type { LearnerPort, LearnerState } from './port.ts';

const LearnerContext = createContext<LearnerState | null>(null);

export function useLearnerData(): LearnerState {
  const state = useContext(LearnerContext);
  if (state === null) throw new Error('useLearnerData outside LearnerDataProvider');
  return state;
}

export function LearnerDataProvider({ port, children }: { port: LearnerPort; children?: ReactNode }): JSX.Element {
  const { uid, data } = useProfile();
  const { timezone } = data;
  const [state, setState] = useState<LearnerState>({ status: 'loading' });

  useEffect(() => port.watch(uid, timezone, setState), [port, uid, timezone]);

  return <LearnerContext value={state}>{children}</LearnerContext>;
}
