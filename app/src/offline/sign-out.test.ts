import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CLOSE_WAIT_MS, leave, removeAppKeys, settlesWithin, wipeAtStart } from './sign-out.ts';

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

test('wipeAtStart clears the cache and removes the wipe mark on a marked device', async () => {
  localStorage.setItem('repentitor-wipe', '1');
  const clear = vi.fn(async () => undefined);
  await wipeAtStart(localStorage, clear);
  expect(clear).toHaveBeenCalledOnce();
  expect(localStorage.getItem('repentitor-wipe')).toBeNull();
});

test('wipeAtStart keeps the wipe mark when the clear fails', async () => {
  localStorage.setItem('repentitor-wipe', '1');
  await wipeAtStart(localStorage, () => Promise.reject(new Error('blocked')));
  expect(localStorage.getItem('repentitor-wipe')).toBe('1');
});

test('wipeAtStart keeps the wipe mark when the clear never settles', async () => {
  localStorage.setItem('repentitor-wipe', '1');
  const done = wipeAtStart(localStorage, () => new Promise(() => undefined));
  await vi.advanceTimersByTimeAsync(CLOSE_WAIT_MS);
  await done;
  expect(localStorage.getItem('repentitor-wipe')).toBe('1');
});

test('wipeAtStart does nothing on an unmarked device', async () => {
  const clear = vi.fn(async () => undefined);
  await wipeAtStart(localStorage, clear);
  expect(clear).not.toHaveBeenCalled();
});
