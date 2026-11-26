export const UNSYNCED_KEY = 'repentitor.unsynced';

export type Unsynced = {
  count(): number;
  track(write: Promise<void>): void;
  synced(): void;
  subscribe(listener: () => void): () => void;
};

function restoredFrom(storage: Storage): number {
  try {
    const stored = Number(storage.getItem(UNSYNCED_KEY));
    return Number.isInteger(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

export function createUnsynced(storage: Storage, report: (error: unknown) => void): Unsynced {
  let restored = restoredFrom(storage);
  let inFlight = 0;
  const listeners = new Set<() => void>();
  const count = (): number => restored + inFlight;

  const changed = (): void => {
    try {
      if (count() === 0) storage.removeItem(UNSYNCED_KEY);
      else storage.setItem(UNSYNCED_KEY, String(count()));
    } catch {}
    for (const listener of listeners) listener();
  };

  const settled = (): void => {
    inFlight -= 1;
    changed();
  };

  return {
    count,
    track(write) {
      inFlight += 1;
      changed();
      write.then(settled, (error) => {
        settled();
        report(error);
      });
    },
    synced() {
      restored = 0;
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
