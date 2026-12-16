import { beforeEach, expect, test, vi } from 'vitest';
import { PUSH_KEY } from '../push/register.ts';
import { createPerfOptIn, forgetPerfStorage, INSTALLATIONS_DATABASE, PERF_CONFIG_KEYS, PERF_KEY, type PerfControl } from './opt-in.ts';

let control: PerfControl;
let load: ReturnType<typeof vi.fn<() => Promise<PerfControl>>>;
let deleteDatabase: ReturnType<typeof vi.fn<IDBFactory['deleteDatabase']>>;

beforeEach(() => {
  localStorage.clear();
  control = { instrumentationEnabled: true, dataCollectionEnabled: true };
  load = vi.fn(() => Promise.resolve(control));
  deleteDatabase = vi.fn<IDBFactory['deleteDatabase']>();
});

function optIn() {
  return createPerfOptIn({ storage: localStorage, load, indexedDB: { deleteDatabase } });
}

function seedSdkStorage() {
  for (const key of PERF_CONFIG_KEYS) localStorage.setItem(key, '{}');
}

function configKeys(): (string | null)[] {
  return PERF_CONFIG_KEYS.map((key) => localStorage.getItem(key));
}

test('the opt-in is off by default', async () => {
  const perf = optIn();
  expect(perf.enabled()).toBe(false);
  await perf.start();
  expect(load).not.toHaveBeenCalled();
});

test('start loads the SDK when stored on', async () => {
  localStorage.setItem(PERF_KEY, '1');
  const perf = optIn();
  expect(perf.enabled()).toBe(true);
  await perf.start();
  expect(load).toHaveBeenCalledOnce();
});

test('set(true) stores on and loads once', async () => {
  const perf = optIn();
  await perf.set(true);
  expect(localStorage.getItem(PERF_KEY)).toBe('1');
  await perf.set(false);
  await perf.set(true);
  expect(load).toHaveBeenCalledOnce();
  expect(control).toEqual({ instrumentationEnabled: true, dataCollectionEnabled: true });
});

test('set(false) turns both flags off at once and stores off', async () => {
  const perf = optIn();
  await perf.set(true);
  await perf.set(false);
  expect(control).toEqual({ instrumentationEnabled: false, dataCollectionEnabled: false });
  expect(localStorage.getItem(PERF_KEY)).toBeNull();
  expect(perf.enabled()).toBe(false);
});

test('set(false) before any load does not load the SDK', async () => {
  localStorage.setItem(PERF_KEY, '1');
  await optIn().set(false);
  expect(load).not.toHaveBeenCalled();
  expect(localStorage.getItem(PERF_KEY)).toBeNull();
});

test('a stored value other than on reads as off', () => {
  localStorage.setItem(PERF_KEY, 'yes');
  expect(optIn().enabled()).toBe(false);
});

test('a failed load is retried by the next set(true)', async () => {
  load.mockRejectedValueOnce(new Error('offline'));
  const perf = optIn();
  await expect(perf.set(true)).rejects.toThrow('offline');
  await perf.set(true);
  expect(load).toHaveBeenCalledTimes(2);
  expect(control).toEqual({ instrumentationEnabled: true, dataCollectionEnabled: true });
});

test('the Performance Monitoring storage names are the SDK names', () => {
  expect(PERF_CONFIG_KEYS).toEqual(['@firebase/performance/config', '@firebase/performance/configexpire']);
  expect(INSTALLATIONS_DATABASE).toBe('firebase-installations-database');
});

test('an opt-out deletes the two config keys and the installations database', async () => {
  const perf = optIn();
  await perf.set(true);
  seedSdkStorage();
  await perf.set(false);
  expect(configKeys()).toEqual([null, null]);
  expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(INSTALLATIONS_DATABASE);
});

test('an opt-out before any load deletes the stored entries too', async () => {
  localStorage.setItem(PERF_KEY, '1');
  seedSdkStorage();
  await optIn().set(false);
  expect(load).not.toHaveBeenCalled();
  expect(configKeys()).toEqual([null, null]);
  expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(INSTALLATIONS_DATABASE);
});

test('an opt-out keeps the installations database while the push key exists', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'learner-1', id: 'id-1' }));
  const perf = optIn();
  await perf.set(true);
  seedSdkStorage();
  await perf.set(false);
  expect(configKeys()).toEqual([null, null]);
  expect(deleteDatabase).not.toHaveBeenCalled();
  expect(localStorage.getItem(PUSH_KEY)).not.toBeNull();
});

test('an opt-in deletes nothing', async () => {
  seedSdkStorage();
  await optIn().set(true);
  expect(configKeys()).toEqual(['{}', '{}']);
  expect(deleteDatabase).not.toHaveBeenCalled();
});

test('an opt-out still deletes the entries when the pending SDK load fails', async () => {
  const failure = Promise.withResolvers<PerfControl>();
  load.mockReturnValue(failure.promise);
  const perf = optIn();
  seedSdkStorage();
  const optingIn = expect(perf.set(true)).rejects.toThrow('offline');
  const optingOut = expect(perf.set(false)).rejects.toThrow('offline');
  failure.reject(new Error('offline'));
  await Promise.all([optingIn, optingOut]);
  expect(configKeys()).toEqual([null, null]);
  expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(INSTALLATIONS_DATABASE);
});

test('forgetPerfStorage tolerates a missing factory and a throwing storage', () => {
  seedSdkStorage();
  expect(() => forgetPerfStorage(localStorage, undefined)).not.toThrow();
  expect(configKeys()).toEqual([null, null]);
  const denied = {
    getItem: () => {
      throw new Error('denied');
    },
    removeItem: () => {
      throw new Error('denied');
    },
  } as unknown as Storage;
  expect(() => forgetPerfStorage(denied, { deleteDatabase })).not.toThrow();
  expect(deleteDatabase).not.toHaveBeenCalled();
});

test('forgetPerfStorage tolerates a throwing deleteDatabase', () => {
  const throwing = {
    deleteDatabase: () => {
      throw new Error('denied');
    },
  };
  expect(() => forgetPerfStorage(localStorage, throwing)).not.toThrow();
});
