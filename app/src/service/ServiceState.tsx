import type { SERVICE_STATES } from '@repentitor/core/store/platform-config';
import { createContext, type JSX, type ReactNode, useContext, useEffect, useState } from 'react';

export type ServiceState = (typeof SERVICE_STATES)[number];

export type ServiceStatePort = { watch(listener: (state: ServiceState) => void): () => void };

const ServiceStateContext = createContext<ServiceState>('normal');

export function ServiceStateProvider({ port, children }: { port?: ServiceStatePort | undefined; children?: ReactNode }): JSX.Element {
  const [state, setState] = useState<ServiceState>('normal');

  useEffect(() => port?.watch(setState), [port]);

  return <ServiceStateContext value={state}>{children}</ServiceStateContext>;
}

export function useServiceState(): ServiceState {
  return useContext(ServiceStateContext);
}
