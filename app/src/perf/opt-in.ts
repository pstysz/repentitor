import { PUSH_KEY } from '../push/register.ts';

export const PERF_KEY = 'repentitor.perf';
export const PERF_CONFIG_KEYS = ['@firebase/performance/config', '@firebase/performance/configexpire'];
export const INSTALLATIONS_DATABASE = 'firebase-installations-database';

export type PerfControl = { instrumentationEnabled: boolean; dataCollectionEnabled: boolean };

export type PerfOptIn = { enabled(): boolean; set(on: boolean): Promise<void>; start(): Promise<void> };

type DatabaseFactory = Pick<IDBFactory, 'deleteDatabase'> | undefined;

export function forgetPerfStorage(storage: Storage, factory: DatabaseFactory): void {
  for (const key of PERF_CONFIG_KEYS) {
    try {
      storage.removeItem(key);
    } catch {}
  }
  try {
    if (storage.getItem(PUSH_KEY) === null) factory?.deleteDatabase(INSTALLATIONS_DATABASE);
  } catch {}
}

export function createPerfOptIn({
  storage,
  load,
  indexedDB = globalThis.indexedDB,
}: {
  storage: Storage;
  load: () => Promise<PerfControl>;
  indexedDB?: DatabaseFactory;
}): PerfOptIn {
  let loading: Promise<PerfControl> | undefined;
  const sdk = (): Promise<PerfControl> =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));

  function enabled(): boolean {
    try {
      return storage.getItem(PERF_KEY) === '1';
    } catch {
      return false;
    }
  }

  async function apply(): Promise<void> {
    const control = await sdk();
    const on = enabled();
    control.instrumentationEnabled = on;
    control.dataCollectionEnabled = on;
  }

  return {
    enabled,
    async set(on) {
      try {
        if (on) storage.setItem(PERF_KEY, '1');
        else storage.removeItem(PERF_KEY);
      } catch {}
      if (on) return apply();
      try {
        if (loading) await apply();
      } finally {
        forgetPerfStorage(storage, indexedDB);
      }
    },
    async start() {
      if (enabled()) await sdk();
    },
  };
}
