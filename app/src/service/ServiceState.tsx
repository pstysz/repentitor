import type { ModelFeatures, SERVICE_STATES } from '@repentitor/core/store/platform-config';
import { createContext, type JSX, type ReactNode, useContext, useEffect, useState } from 'react';

export type ServiceState = (typeof SERVICE_STATES)[number];

export type ServiceStatePort = { watch(listener: (state: ServiceState, modelFeatures: ModelFeatures) => void): () => void };

const ServiceStateContext = createContext<ServiceState>('normal');

const ModelFeaturesContext = createContext<ModelFeatures>('on');

export function ServiceStateProvider({ port, children }: { port?: ServiceStatePort | undefined; children?: ReactNode }): JSX.Element {
  const [state, setState] = useState<ServiceState>('normal');
  const [modelFeatures, setModelFeatures] = useState<ModelFeatures>('on');

  useEffect(
    () =>
      port?.watch((nextState, nextFeatures) => {
        setState(nextState);
        setModelFeatures(nextFeatures);
      }),
    [port],
  );

  return (
    <ServiceStateContext value={state}>
      <ModelFeaturesContext value={modelFeatures}>{children}</ModelFeaturesContext>
    </ServiceStateContext>
  );
}

export function useServiceState(): ServiceState {
  return useContext(ServiceStateContext);
}

export function useModelFeatures(): ModelFeatures {
  return useContext(ModelFeaturesContext);
}
