export const STORAGE_CONSENT_KEY = 'repentitor.storageConsent';
export const HEARTBEAT_DATABASE = 'firebase-heartbeat-database';

export type StorageConsent = { accepted(): boolean; accept(): void; withdraw(): void };

type ConsentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function createStorageConsent(storage: ConsentStorage): StorageConsent {
  return {
    accepted() {
      try {
        const stored: unknown = JSON.parse(storage.getItem(STORAGE_CONSENT_KEY) ?? 'null');
        return typeof stored === 'object' && stored !== null && 'heartbeat' in stored && stored.heartbeat === true;
      } catch {
        return false;
      }
    },
    accept() {
      try {
        storage.setItem(STORAGE_CONSENT_KEY, JSON.stringify({ heartbeat: true }));
      } catch {}
    },
    withdraw() {
      try {
        storage.removeItem(STORAGE_CONSENT_KEY);
      } catch {}
    },
  };
}

export function forgetHeartbeat(factory: Pick<IDBFactory, 'deleteDatabase'> | undefined): void {
  try {
    factory?.deleteDatabase(HEARTBEAT_DATABASE);
  } catch {}
}

export function watchWithdrawal(target: Pick<Window, 'addEventListener' | 'removeEventListener'>, storage: Storage, reload: () => void): () => void {
  const consent = createStorageConsent(storage);
  const listener = (event: StorageEvent): void => {
    if ((event.key === STORAGE_CONSENT_KEY || event.key === null) && !consent.accepted()) reload();
  };
  target.addEventListener('storage', listener);
  return () => target.removeEventListener('storage', listener);
}
