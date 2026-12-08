import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { deviceStorage } from '../learner/LearnerData.tsx';

export type Seen = { count: number; at: number };

const KEY_PREFIX = 'repentitor.reportsSeen.';

const keyOf = (uid: string) => `${KEY_PREFIX}${uid}`;

const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key.startsWith(KEY_PREFIX)) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

function stored(storage: Storage, uid: string): string | null {
  try {
    return storage.getItem(keyOf(uid));
  } catch {
    return null;
  }
}

function parsed(value: string | null): Seen | null {
  if (value === null) return null;
  try {
    const { count, at } = (JSON.parse(value) as Partial<Seen> | null) ?? {};
    return Number.isInteger(count) && (count as number) >= 0 && Number.isFinite(at) ? { count: count as number, at: at as number } : null;
  } catch {
    return null;
  }
}

export const readSeen = (storage: Storage, uid: string): Seen | null => parsed(stored(storage, uid));

export function writeSeen(storage: Storage, uid: string, seen: Seen): void {
  try {
    storage.setItem(keyOf(uid), JSON.stringify(seen));
  } catch {}
  for (const listener of listeners) listener();
}

export const newAnswers = (answered: number, seen: Seen | null): number => (seen === null ? 0 : Math.max(0, answered - seen.count));

export function useSeen(uid: string, answered: number): Seen | null {
  const storage = deviceStorage();
  const value = useSyncExternalStore(subscribe, () => stored(storage, uid));
  const seen = useMemo(() => parsed(value), [value]);
  useEffect(() => {
    if (seen === null) writeSeen(storage, uid, { count: answered, at: Date.now() });
  }, [seen, storage, uid, answered]);
  return seen;
}
