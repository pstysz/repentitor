export const SIGN_OUT_WAIT_MS = 2000;
export const CLOSE_WAIT_MS = 5000;
const APP_KEY_PREFIX = 'repentitor.';
const WIPE_MARK = 'repentitor-wipe';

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

export const reloadTab = (): void => location.reload();

export function forgetDevice(): void {
  try {
    localStorage.setItem(WIPE_MARK, '1');
    removeAppKeys(localStorage);
  } catch {}
  reloadTab();
}

export async function wipeAtStart(storage: Storage, clear: () => Promise<void>): Promise<void> {
  if (storage.getItem(WIPE_MARK) === null) return;
  if (await settlesWithin(Promise.resolve().then(clear), CLOSE_WAIT_MS)) storage.removeItem(WIPE_MARK);
}

export async function leave(deps: { close(): Promise<void>; signOut(): Promise<void>; storage: Storage }): Promise<void> {
  await settlesWithin(
    Promise.resolve().then(() => deps.close()),
    CLOSE_WAIT_MS,
  );
  try {
    removeAppKeys(deps.storage);
  } catch {}
  await deps.signOut();
}
