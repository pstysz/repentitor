import { act, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import './main.tsx';

const stub = vi.hoisted(() => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  localStorage.setItem('repentitor.storageConsent', '{"heartbeat":true}');
  const waiting: (() => void)[] = [];
  const logged: unknown[][] = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    logged.push(args);
  });
  return {
    error: new Error('bad config'),
    logged,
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

vi.mock('./boot/boot.ts', () => ({
  boot: () => {
    throw stub.error;
  },
}));

vi.mock('./pwa/start.ts', () => ({ startUpdater: () => stub.update }));

test('a failed boot logs its cause', async () => {
  await screen.findByText('The app could not start.');
  expect(stub.logged).toContainEqual([stub.error]);
});

test('a waiting worker shows the reload notice beside the boot error', async () => {
  await screen.findByText('The app could not start.');
  act(() => {
    for (const listener of stub.waiting) listener();
  });
  expect(screen.getByText('A new version is ready.')).toBeDefined();
  expect(screen.getByRole('alert').textContent).toContain('The app could not start.');
});
