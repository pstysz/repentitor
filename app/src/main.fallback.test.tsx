import { act, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import './main.tsx';

const stub = vi.hoisted(() => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  localStorage.setItem('repentitor.storageConsent', '{"heartbeat":true}');
  const waiting: (() => void)[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return {
    waiting,
    update: {
      updater: {
        onWaiting: (listener: () => void) => {
          waiting.push(listener);
        },
        accept: () => undefined,
        sessionEnded: () => undefined,
      },
      setSessionActive: () => undefined,
    },
  };
});

vi.mock('./boot/boot.ts', () => ({ boot: () => ({}) }));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: null }) }));
vi.mock('firebase/firestore', () => ({ getFirestore: () => ({}) }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), httpsCallable: () => () => Promise.resolve() }));
vi.mock('./auth/firebase-auth.ts', () => ({ firebaseAuthPort: () => ({}) }));
vi.mock('./profile/firestore-profile.ts', () => ({ firestoreProfilePort: () => ({}) }));
vi.mock('./learner/firestore-learner.ts', () => ({ firestoreLearnerPort: () => ({}) }));
vi.mock('./pwa/start.ts', () => ({ startUpdater: () => stub.update }));
vi.mock('./App.tsx', () => ({
  App: () => {
    throw new Error('render failed');
  },
}));

test('the app fallback keeps the update notice', async () => {
  await screen.findByRole('alert');
  act(() => {
    for (const listener of stub.waiting) listener();
  });
  expect(screen.getByText('A new version is ready.')).toBeDefined();
});
