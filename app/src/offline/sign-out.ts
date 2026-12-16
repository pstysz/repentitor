import { STORAGE_CONSENT_KEY } from '../boot/storage-consent.ts';
import { forgetPerfStorage, type PerfOptIn } from '../perf/opt-in.ts';
import { PUSH_KEY, type Push } from '../push/register.ts';

export const SIGN_OUT_WAIT_MS = 2000;
export const CLOSE_WAIT_MS = 5000;
const APP_KEY_PREFIX = 'repentitor.';

export function settlesWithin(promise: Promise<void>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
}

export function removeAppKeys(storage: Storage): void {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(APP_KEY_PREFIX) && key !== PUSH_KEY && key !== STORAGE_CONSENT_KEY) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

export function signedOutCleanup({
  storage,
  perf,
  push,
  clear,
  indexedDB = globalThis.indexedDB,
}: {
  storage: Storage;
  perf: Pick<PerfOptIn, 'set'>;
  push: Pick<Push, 'release'>;
  clear(): Promise<void>;
  indexedDB?: Pick<IDBFactory, 'deleteDatabase'> | undefined;
}): () => Promise<void> {
  return async () => {
    const forget = (): void => forgetPerfStorage(storage, indexedDB);
    push
      .release()
      .then(forget, forget)
      .catch(() => undefined);
    try {
      removeAppKeys(storage);
    } catch {}
    perf.set(false).catch(() => undefined);
    await clear();
  };
}

export const reloadTab = (): void => location.reload();

export async function leave(deps: {
  close(): Promise<void>;
  release?: (() => Promise<void>) | undefined;
  signOut(): Promise<void>;
  storage: Storage;
  indexedDB?: Pick<IDBFactory, 'deleteDatabase'> | undefined;
}): Promise<void> {
  const settled = Promise.allSettled([Promise.resolve().then(() => deps.close()), Promise.resolve().then(() => deps.release?.())]);
  await settlesWithin(
    settled.then(() => undefined),
    CLOSE_WAIT_MS,
  );
  try {
    removeAppKeys(deps.storage);
  } catch {}
  forgetPerfStorage(deps.storage, deps.indexedDB ?? globalThis.indexedDB);
  await deps.signOut();
}
