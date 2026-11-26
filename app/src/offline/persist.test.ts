import { expect, test, vi } from 'vitest';
import { requestPersist } from './persist.ts';

function storage(persisted: () => Promise<boolean>, persist = vi.fn(() => Promise.resolve(true))) {
  return { persisted: vi.fn(persisted), persist };
}

test('persists when not yet persisted', async () => {
  const api = storage(() => Promise.resolve(false));
  await requestPersist(api);
  expect(api.persist).toHaveBeenCalledOnce();
});

test('does not ask when already persisted', async () => {
  const api = storage(() => Promise.resolve(true));
  await requestPersist(api);
  expect(api.persist).not.toHaveBeenCalled();
});

test('does nothing without the Storage API', async () => {
  await expect(requestPersist(undefined)).resolves.toBeUndefined();
  await expect(requestPersist({} as Pick<StorageManager, 'persisted' | 'persist'>)).resolves.toBeUndefined();
});

test('a rejecting persisted call is ignored', async () => {
  const api = storage(() => Promise.reject(new Error('denied')));
  await expect(requestPersist(api)).resolves.toBeUndefined();
  expect(api.persist).not.toHaveBeenCalled();
});

test('a rejecting persist call is ignored', async () => {
  const api = storage(
    () => Promise.resolve(false),
    vi.fn(() => Promise.reject(new Error('denied'))),
  );
  await expect(requestPersist(api)).resolves.toBeUndefined();
});
