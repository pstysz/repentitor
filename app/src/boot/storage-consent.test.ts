import { afterEach, expect, test, vi } from 'vitest';
import { createStorageConsent, forgetHeartbeat, HEARTBEAT_DATABASE, STORAGE_CONSENT_KEY, watchWithdrawal } from './storage-consent.ts';

afterEach(() => localStorage.clear());

const throwingStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
} as unknown as Storage;

test('no stored value reads as not accepted', () => {
  expect(createStorageConsent(localStorage).accepted()).toBe(false);
});

test('a value that is not JSON reads as not accepted', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, 'yes');
  expect(createStorageConsent(localStorage).accepted()).toBe(false);
});

test('a refusal object reads as not accepted', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, '{"heartbeat":false}');
  expect(createStorageConsent(localStorage).accepted()).toBe(false);
});

test('a stored value of another shape reads as not accepted', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, 'null');
  expect(createStorageConsent(localStorage).accepted()).toBe(false);
});

test('accept stores the answer and reads as accepted', () => {
  const consent = createStorageConsent(localStorage);
  consent.accept();
  expect(localStorage.getItem(STORAGE_CONSENT_KEY)).toBe('{"heartbeat":true}');
  expect(consent.accepted()).toBe(true);
});

test('withdraw removes the key', () => {
  const consent = createStorageConsent(localStorage);
  consent.accept();
  consent.withdraw();
  expect(localStorage.getItem(STORAGE_CONSENT_KEY)).toBeNull();
  expect(consent.accepted()).toBe(false);
});

test('a throwing storage reads as not accepted and never throws', () => {
  const consent = createStorageConsent(throwingStorage);
  expect(consent.accepted()).toBe(false);
  expect(() => consent.accept()).not.toThrow();
  expect(() => consent.withdraw()).not.toThrow();
});

test('forgetHeartbeat deletes the heartbeat database once', () => {
  const deleteDatabase = vi.fn();
  forgetHeartbeat({ deleteDatabase });
  expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith(HEARTBEAT_DATABASE);
  expect(HEARTBEAT_DATABASE).toBe('firebase-heartbeat-database');
});

test('forgetHeartbeat does nothing without a factory', () => {
  expect(() => forgetHeartbeat(undefined)).not.toThrow();
});

test('forgetHeartbeat never throws', () => {
  const deleteDatabase = vi.fn(() => {
    throw new Error('denied');
  });
  expect(() => forgetHeartbeat({ deleteDatabase })).not.toThrow();
});

function storageEvent(key: string | null): StorageEvent {
  return new StorageEvent('storage', { key });
}

test('a withdrawal in another tab reloads a tab with no accept', () => {
  const reload = vi.fn();
  watchWithdrawal(window, localStorage, reload);
  window.dispatchEvent(storageEvent(STORAGE_CONSENT_KEY));
  expect(reload).toHaveBeenCalledOnce();
});

test('an event with a stored accept does not reload', () => {
  const reload = vi.fn();
  localStorage.setItem(STORAGE_CONSENT_KEY, '{"heartbeat":true}');
  watchWithdrawal(window, localStorage, reload);
  window.dispatchEvent(storageEvent(STORAGE_CONSENT_KEY));
  expect(reload).not.toHaveBeenCalled();
});

test('an event for another key does not reload', () => {
  const reload = vi.fn();
  watchWithdrawal(window, localStorage, reload);
  window.dispatchEvent(storageEvent('repentitor.perf'));
  expect(reload).not.toHaveBeenCalled();
});

test('a cleared storage reloads a tab with no accept', () => {
  const reload = vi.fn();
  watchWithdrawal(window, localStorage, reload);
  localStorage.clear();
  window.dispatchEvent(storageEvent(null));
  expect(reload).toHaveBeenCalledOnce();
});

test('the returned function stops the watch', () => {
  const reload = vi.fn();
  const stop = watchWithdrawal(window, localStorage, reload);
  stop();
  window.dispatchEvent(storageEvent(STORAGE_CONSENT_KEY));
  expect(reload).not.toHaveBeenCalled();
});
