import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createStorageConsent, STORAGE_CONSENT_KEY } from '../boot/storage-consent.ts';
import { INSTALLATIONS_DATABASE, PERF_CONFIG_KEYS } from '../perf/opt-in.ts';
import { createPush, type MessagingCalls, PUSH_KEY } from '../push/register.ts';
import { CLOSE_WAIT_MS, leave, removeAppKeys, settlesWithin, signedOutCleanup } from './sign-out.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

test('settlesWithin is true for a promise that resolves in time', async () => {
  await expect(settlesWithin(Promise.resolve(), 2000)).resolves.toBe(true);
});

test('settlesWithin is false after the timeout', async () => {
  const result = settlesWithin(new Promise(() => undefined), 2000);
  await vi.advanceTimersByTimeAsync(2000);
  await expect(result).resolves.toBe(false);
});

test('settlesWithin is false for a rejection', async () => {
  await expect(settlesWithin(Promise.reject(new Error('offline')), 2000)).resolves.toBe(false);
});

test('removeAppKeys removes only repentitor keys', () => {
  localStorage.setItem('repentitor.marks.u1', '1');
  localStorage.setItem('repentitor.perf', '1');
  localStorage.setItem('repentitor.unsynced', '3');
  localStorage.setItem('firestore_clients', '1');
  removeAppKeys(localStorage);
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem('firestore_clients')).toBe('1');
});

test('removeAppKeys keeps the push key', () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  localStorage.setItem('repentitor.perf', '1');
  localStorage.setItem('repentitor.unsynced', '3');
  removeAppKeys(localStorage);
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(PUSH_KEY)).toBe(JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
});

test('removeAppKeys keeps the storage consent key', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, '{"heartbeat":true}');
  localStorage.setItem('repentitor.perf', '1');
  removeAppKeys(localStorage);
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(STORAGE_CONSENT_KEY)).toBe('{"heartbeat":true}');
});

test('the accept survives a signed-out start cleanup, so the next launch shows no banner', async () => {
  createStorageConsent(localStorage).accept();
  localStorage.setItem('repentitor.unsynced', '3');
  const cleanup = signedOutCleanup({
    storage: localStorage,
    perf: { set: async () => undefined },
    push: { release: async () => undefined },
    clear: async () => undefined,
  });
  await cleanup();
  expect(createStorageConsent(localStorage).accepted()).toBe(true);
  expect(localStorage.getItem('repentitor.unsynced')).toBeNull();
});

test('leave closes, removes keys, then signs out', async () => {
  const calls: string[] = [];
  const storage = {
    get length(): number {
      calls.push('keys');
      return 0;
    },
  } as unknown as Storage;
  await leave({
    close: async () => void calls.push('close'),
    signOut: async () => void calls.push('signOut'),
    storage,
  });
  expect(calls).toEqual(['close', 'keys', 'signOut']);
});

test('leave signs out when close rejects', async () => {
  const signOut = vi.fn(async () => undefined);
  await leave({ close: () => Promise.reject(new Error('busy')), signOut, storage: localStorage });
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave signs out when close never settles', async () => {
  localStorage.setItem('repentitor.perf', '1');
  const signOut = vi.fn(async () => undefined);
  const done = leave({ close: () => new Promise(() => undefined), signOut, storage: localStorage });
  await vi.advanceTimersByTimeAsync(CLOSE_WAIT_MS);
  await done;
  expect(localStorage.getItem('repentitor.perf')).toBeNull();
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave signs out when close throws synchronously', async () => {
  const signOut = vi.fn(async () => undefined);
  await leave({
    close: () => {
      throw new Error('terminated');
    },
    signOut,
    storage: localStorage,
  });
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave signs out when storage throws', async () => {
  const signOut = vi.fn(async () => undefined);
  const storage = {
    get length(): number {
      throw new Error('denied');
    },
  } as unknown as Storage;
  await leave({ close: async () => undefined, signOut, storage });
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave releases together with close, then removes keys and signs out', async () => {
  const calls: string[] = [];
  const storage = {
    get length(): number {
      calls.push('keys');
      return 0;
    },
  } as unknown as Storage;
  await leave({
    close: async () => void calls.push('close'),
    release: async () => void calls.push('release'),
    signOut: async () => void calls.push('signOut'),
    storage,
  });
  expect(calls).toEqual(['close', 'release', 'keys', 'signOut']);
});

test('leave signs out when release rejects', async () => {
  const signOut = vi.fn(async () => undefined);
  await leave({ close: async () => undefined, release: () => Promise.reject(new Error('offline')), signOut, storage: localStorage });
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave signs out when release throws synchronously', async () => {
  const signOut = vi.fn(async () => undefined);
  await leave({
    close: async () => undefined,
    release: () => {
      throw new Error('blocked');
    },
    signOut,
    storage: localStorage,
  });
  expect(signOut).toHaveBeenCalledOnce();
});

test('leave waits for release only within the one close window', async () => {
  const signOut = vi.fn(async () => undefined);
  const done = leave({ close: async () => undefined, release: () => new Promise(() => undefined), signOut, storage: localStorage });
  await vi.advanceTimersByTimeAsync(CLOSE_WAIT_MS - 1);
  expect(signOut).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await done;
  expect(signOut).toHaveBeenCalledOnce();
});

function storedPush(unregister: () => Promise<void>) {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1', removed: true }));
  const calls: MessagingCalls = { register: vi.fn(), onRegistered: vi.fn(), unregister: vi.fn(unregister), deleteInstallations: vi.fn() };
  return { calls, push: createPush({ storage: localStorage, load: async () => calls, tokens: { add: vi.fn(), remove: vi.fn() } }) };
}

test('leave keeps the push key when unregister fails', async () => {
  const { calls, push } = storedPush(() => Promise.reject(new Error('offline')));
  await leave({ close: async () => undefined, release: () => push.release(), signOut: async () => undefined, storage: localStorage });
  expect(calls.unregister).toHaveBeenCalledOnce();
  expect(localStorage.getItem(PUSH_KEY)).not.toBeNull();
});

test('leave removes the push key after unregister succeeds', async () => {
  const { calls, push } = storedPush(async () => undefined);
  await leave({ close: async () => undefined, release: () => push.release(), signOut: async () => undefined, storage: localStorage });
  expect(calls.unregister).toHaveBeenCalledOnce();
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
});

function cleanupDeps(release: () => Promise<void> = async () => undefined) {
  return {
    storage: localStorage,
    perf: { set: vi.fn(async (_on: boolean) => undefined) },
    push: { release: vi.fn(release) },
    clear: vi.fn(async () => undefined),
  };
}

test('signedOutCleanup removes the app keys, turns perf off, clears the cache and calls release', async () => {
  localStorage.setItem('repentitor.perf', '1');
  localStorage.setItem('firestore_clients', '1');
  const deps = cleanupDeps();
  await signedOutCleanup(deps)();
  expect(localStorage.getItem('repentitor.perf')).toBeNull();
  expect(localStorage.getItem('firestore_clients')).toBe('1');
  expect(deps.perf.set).toHaveBeenCalledExactlyOnceWith(false);
  expect(deps.clear).toHaveBeenCalledOnce();
  expect(deps.push.release).toHaveBeenCalledOnce();
});

test('signedOutCleanup still clears when release rejects', async () => {
  const deps = cleanupDeps(() => Promise.reject(new Error('offline')));
  await signedOutCleanup(deps)();
  expect(deps.push.release).toHaveBeenCalledOnce();
  expect(deps.clear).toHaveBeenCalledOnce();
});

test('signedOutCleanup still clears when storage throws', async () => {
  const deps = {
    ...cleanupDeps(),
    storage: {
      get length(): number {
        throw new Error('denied');
      },
    } as unknown as Storage,
  };
  await signedOutCleanup(deps)();
  expect(deps.clear).toHaveBeenCalledOnce();
});

test('signedOutCleanup unregisters a stored push id', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  const unregister = vi.fn(async () => undefined);
  const calls: MessagingCalls = { register: vi.fn(), onRegistered: vi.fn(), unregister, deleteInstallations: vi.fn() };
  const push = createPush({ storage: localStorage, load: async () => calls, tokens: { add: vi.fn(), remove: vi.fn() } });
  await signedOutCleanup({ ...cleanupDeps(), push })();
  await vi.waitFor(() => expect(unregister).toHaveBeenCalledOnce());
});

function seedPerfStorage() {
  for (const key of PERF_CONFIG_KEYS) localStorage.setItem(key, '{}');
}

function perfKeys(): (string | null)[] {
  return PERF_CONFIG_KEYS.map((key) => localStorage.getItem(key));
}

test('leave deletes the Performance Monitoring entries when no push id is stored', async () => {
  seedPerfStorage();
  const deleteDatabase = vi.fn();
  await leave({ close: async () => undefined, signOut: async () => undefined, storage: localStorage, indexedDB: { deleteDatabase } });
  expect(perfKeys()).toEqual([null, null]);
  expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(INSTALLATIONS_DATABASE);
});

test('leave deletes the installations database only after unregister resolved', async () => {
  seedPerfStorage();
  const order: string[] = [];
  const { push } = storedPush(async () => {
    order.push('unregister');
  });
  const deleteDatabase = vi.fn().mockImplementation(() => order.push('delete'));
  await leave({
    close: async () => undefined,
    release: () => push.release(),
    signOut: async () => undefined,
    storage: localStorage,
    indexedDB: { deleteDatabase },
  });
  expect(order).toEqual(['unregister', 'delete']);
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
  expect(perfKeys()).toEqual([null, null]);
});

test('leave keeps the installations database when unregister fails and still deletes the config keys', async () => {
  seedPerfStorage();
  const { push } = storedPush(() => Promise.reject(new Error('offline')));
  const deleteDatabase = vi.fn();
  await leave({
    close: async () => undefined,
    release: () => push.release(),
    signOut: async () => undefined,
    storage: localStorage,
    indexedDB: { deleteDatabase },
  });
  expect(localStorage.getItem(PUSH_KEY)).not.toBeNull();
  expect(deleteDatabase).not.toHaveBeenCalled();
  expect(perfKeys()).toEqual([null, null]);
});

test('leave keeps the installations database when unregister outlasts the wait', async () => {
  seedPerfStorage();
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  const deleteDatabase = vi.fn();
  const done = leave({
    close: async () => undefined,
    release: () => new Promise(() => undefined),
    signOut: async () => undefined,
    storage: localStorage,
    indexedDB: { deleteDatabase },
  });
  await vi.advanceTimersByTimeAsync(CLOSE_WAIT_MS);
  await done;
  expect(deleteDatabase).not.toHaveBeenCalled();
  expect(perfKeys()).toEqual([null, null]);
});

test('signedOutCleanup deletes the Performance Monitoring entries when no push id is stored', async () => {
  seedPerfStorage();
  const deleteDatabase = vi.fn();
  await signedOutCleanup({ ...cleanupDeps(), indexedDB: { deleteDatabase } })();
  await vi.waitFor(() => expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(INSTALLATIONS_DATABASE));
  expect(perfKeys()).toEqual([null, null]);
});

test('signedOutCleanup deletes the installations database after release resolved', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  seedPerfStorage();
  const order: string[] = [];
  const unregister = vi.fn(async () => {
    order.push('unregister');
  });
  const calls: MessagingCalls = { register: vi.fn(), onRegistered: vi.fn(), unregister, deleteInstallations: vi.fn() };
  const push = createPush({ storage: localStorage, load: async () => calls, tokens: { add: vi.fn(), remove: vi.fn() } });
  const deleteDatabase = vi.fn().mockImplementation(() => order.push('delete'));
  await signedOutCleanup({ ...cleanupDeps(), push, indexedDB: { deleteDatabase } })();
  await vi.waitFor(() => expect(deleteDatabase).toHaveBeenCalledOnce());
  expect(order).toEqual(['unregister', 'delete']);
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
  expect(perfKeys()).toEqual([null, null]);
});

test('signedOutCleanup keeps the installations database when release rejects', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  seedPerfStorage();
  const deleteDatabase = vi.fn();
  await signedOutCleanup({ ...cleanupDeps(() => Promise.reject(new Error('offline'))), indexedDB: { deleteDatabase } })();
  await vi.advanceTimersByTimeAsync(0);
  expect(deleteDatabase).not.toHaveBeenCalled();
  expect(perfKeys()).toEqual([null, null]);
});
