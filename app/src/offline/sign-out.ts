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
    if (key?.startsWith(APP_KEY_PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

export async function leave(deps: { close(): Promise<void>; signOut(): Promise<void>; storage: Storage }): Promise<void> {
  await settlesWithin(
    Promise.resolve().then(() => deps.close()),
    CLOSE_WAIT_MS,
  );
  try {
    removeAppKeys(deps.storage);
  } catch {
    // Safari private mode and a full quota throw, and sign-out must still happen.
  }
  await deps.signOut();
}
