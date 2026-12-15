import { createContext, type JSX, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useModelFeatures, useServiceState } from '../service/ServiceState.tsx';

export const MODEL_CALL_TIMEOUT_MS = 300_000;

export type ModelPort = {
  callable(name: string, timeoutMs: number): (data: unknown) => Promise<{ data: unknown }>;
};

export type ModelAvailability = { status: 'on' } | { status: 'offline' } | { status: 'off'; service?: true } | { status: 'wait'; until: number };

export type ModelResult<T> = { ok: true; data: T } | { ok: false; reason: 'offline' | 'off' | 'wait' | 'failed' };

type Model = {
  availability: ModelAvailability;
  call<T>(name: string, data: unknown): Promise<ModelResult<T>>;
  online: boolean;
  port: ModelPort | undefined;
};

const ModelContext = createContext<Model>({
  availability: { status: 'off' },
  call: () => Promise.resolve({ ok: false, reason: 'failed' }),
  online: false,
  port: undefined,
});

function retryAtOf(error: unknown): number | undefined {
  const details = (error as { details?: { retryAt?: unknown } }).details;
  return typeof details?.retryAt === 'number' ? details.retryAt : undefined;
}

export function ModelCallsProvider({ port, children }: { port?: ModelPort | undefined; children?: ReactNode }): JSX.Element {
  const [online, setOnline] = useState(() => navigator.onLine);
  const service = useServiceState();
  const modelFeatures = useModelFeatures();
  const [off, setOff] = useState(false);
  const [until, setUntil] = useState<number | undefined>();

  useEffect(() => {
    const update = (): void => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (until === undefined) return undefined;
    const timer = setTimeout(() => setUntil(undefined), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);

  const availability = useMemo<ModelAvailability>(() => {
    if (!port) return { status: 'off' };
    if (service !== 'normal' || modelFeatures === 'off') return { status: 'off', service: true };
    if (off) return { status: 'off' };
    if (!online) return { status: 'offline' };
    if (until !== undefined) return { status: 'wait', until };
    return { status: 'on' };
  }, [port, service, modelFeatures, off, online, until]);

  const call = useCallback(
    async <T,>(name: string, data: unknown): Promise<ModelResult<T>> => {
      if (!port) return { ok: false, reason: 'failed' };
      if (availability.status !== 'on') return { ok: false, reason: availability.status };
      try {
        const response = await port.callable(name, MODEL_CALL_TIMEOUT_MS)(data);
        return { ok: true, data: response.data as T };
      } catch (error) {
        if ((error as { code?: unknown }).code === 'functions/resource-exhausted') {
          const retryAt = retryAtOf(error);
          if (retryAt === undefined) {
            setOff(true);
            return { ok: false, reason: 'off' };
          }
          setUntil(retryAt);
          return { ok: false, reason: 'wait' };
        }
        return { ok: false, reason: 'failed' };
      }
    },
    [port, availability],
  );

  const value = useMemo<Model>(() => ({ availability, call, online, port }), [availability, call, online, port]);
  return <ModelContext value={value}>{children}</ModelContext>;
}

export function useModel(name: string): { availability: ModelAvailability; call<T>(data: unknown): Promise<ModelResult<T>> } {
  const { availability, call } = useContext(ModelContext);
  return useMemo(() => ({ availability, call: <T,>(data: unknown) => call<T>(name, data) }), [availability, call, name]);
}

export function useCallable(name: string, timeoutMs: number): { online: boolean; call: ((data: unknown) => Promise<unknown>) | null } {
  const { online, port } = useContext(ModelContext);
  return useMemo(
    () => ({ online, call: port ? async (data: unknown) => (await port.callable(name, timeoutMs)(data)).data : null }),
    [online, port, name, timeoutMs],
  );
}

export function useOnline(): boolean {
  return useContext(ModelContext).online;
}
