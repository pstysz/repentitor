import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createUnsynced, UNSYNCED_KEY } from './unsynced.ts';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

type Emitter = { on(event: string, listener: () => void): void; off(event: string, listener: () => void): void };
const { process } = globalThis as unknown as { process: Emitter };

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test('a tracked write counts until it resolves', async () => {
  const store = createUnsynced(localStorage);
  let resolve: () => void = () => undefined;
  store.track(new Promise<void>((done) => (resolve = done)));
  expect(store.count()).toBe(1);
  expect(localStorage.getItem(UNSYNCED_KEY)).toBe('1');
  resolve();
  await settle();
  expect(store.count()).toBe(0);
  expect(localStorage.getItem(UNSYNCED_KEY)).toBeNull();
});

test('a rejected write stops counting', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  const store = createUnsynced(localStorage);
  store.track(Promise.reject(new Error('offline')));
  expect(store.count()).toBe(1);
  await settle();
  process.off('unhandledRejection', unhandled);
  expect(store.count()).toBe(0);
  expect(unhandled).not.toHaveBeenCalled();
});

test('the stored count shows until synced', () => {
  localStorage.setItem(UNSYNCED_KEY, '3');
  const store = createUnsynced(localStorage);
  expect(store.count()).toBe(3);
  store.track(new Promise<void>(() => undefined));
  expect(store.count()).toBe(4);
  store.synced();
  expect(store.count()).toBe(1);
});

test('an invalid stored value counts as 0', () => {
  localStorage.setItem(UNSYNCED_KEY, 'abc');
  expect(createUnsynced(localStorage).count()).toBe(0);
});

test('a change notifies the listeners until they unsubscribe', () => {
  const store = createUnsynced(localStorage);
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  store.track(new Promise<void>(() => undefined));
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  store.track(new Promise<void>(() => undefined));
  expect(listener).toHaveBeenCalledTimes(1);
});

test('a storage that throws keeps the count in memory', () => {
  const broken = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('full');
    },
    removeItem: () => {
      throw new Error('denied');
    },
  } as unknown as Storage;
  const store = createUnsynced(broken);
  expect(store.count()).toBe(0);
  store.track(new Promise<void>(() => undefined));
  expect(store.count()).toBe(1);
});
