export const PERF_KEY = 'repentitor.perf';

export type PerfControl = { instrumentationEnabled: boolean; dataCollectionEnabled: boolean };

export type PerfOptIn = { enabled(): boolean; set(on: boolean): Promise<void>; start(): Promise<void> };

export function createPerfOptIn({ storage, load }: { storage: Storage; load: () => Promise<PerfControl> }): PerfOptIn {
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
      if (on || loading) await apply();
    },
    async start() {
      if (enabled()) await sdk();
    },
  };
}
