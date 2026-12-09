import { fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import './main.tsx';

const stub = vi.hoisted(() => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  const deleted: string[] = [];
  Object.defineProperty(globalThis, 'indexedDB', { value: { deleteDatabase: (name: string) => deleted.push(name) }, configurable: true });
  const counts = { boot: 0 };
  return { deleted, counts, boot: () => ({ count: ++counts.boot }), reload: vi.fn() };
});

vi.mock('./boot/boot.ts', () => ({ boot: stub.boot }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: null }) }));
vi.mock('firebase/firestore', () => ({ getFirestore: () => ({}) }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), httpsCallable: () => () => Promise.resolve() }));
vi.mock('./auth/firebase-auth.ts', () => ({ firebaseAuthPort: () => ({}) }));
vi.mock('./profile/firestore-profile.ts', () => ({ firestoreProfilePort: () => ({}) }));
vi.mock('./learner/firestore-learner.ts', () => ({ firestoreLearnerPort: () => ({}) }));
vi.mock('./pwa/start.ts', () => ({ startUpdater: () => undefined }));
vi.mock('./App.tsx', () => ({ App: () => <p>The app runs.</p> }));
vi.mock('./offline/sign-out.ts', async (original) => ({ ...(await original<typeof import('./offline/sign-out.ts')>()), reloadTab: stub.reload }));

const KEY = 'repentitor.storageConsent';

function storageEvent(key: string | null): void {
  window.dispatchEvent(new StorageEvent('storage', { key }));
}

test('a first launch shows the banner and starts no Firebase product', async () => {
  await screen.findByRole('heading', { name: 'Allow the heartbeat database' });
  expect(stub.counts.boot).toBe(0);
  expect(stub.deleted).toEqual(['firebase-heartbeat-database']);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test('a storage event does not reload a tab that shows the banner', () => {
  storageEvent(KEY);
  expect(stub.reload).not.toHaveBeenCalled();
});

test('a refusal starts nothing', () => {
  fireEvent.click(screen.getByRole('button', { name: 'Refuse' }));
  expect(screen.getByRole('heading', { name: 'RepENtitor cannot run without it' })).toBeDefined();
  expect(stub.counts.boot).toBe(0);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test('accept stores the answer and boots once', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Back to the choice' }));
  fireEvent.click(screen.getByRole('button', { name: 'Accept and start' }));
  await screen.findByText('The app runs.');
  expect(stub.counts.boot).toBe(1);
  expect(localStorage.getItem(KEY)).toBe('{"heartbeat":true}');
  expect(screen.queryByRole('heading', { name: 'Allow the heartbeat database' })).toBeNull();
});

test('a withdrawal in another tab reloads the started app', () => {
  localStorage.removeItem(KEY);
  storageEvent(KEY);
  expect(stub.reload).toHaveBeenCalledOnce();
});
