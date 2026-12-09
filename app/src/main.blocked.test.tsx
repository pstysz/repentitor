import { screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import './main.tsx';

const stub = vi.hoisted(() => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  Object.defineProperty(globalThis, 'localStorage', {
    get: () => {
      throw new DOMException('denied', 'SecurityError');
    },
    configurable: true,
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return { counts: { boot: 0 } };
});

vi.mock('./boot/boot.ts', () => ({ boot: () => ({ count: ++stub.counts.boot }) }));
vi.mock('./pwa/start.ts', () => ({ startUpdater: () => undefined }));

test('blocked browser storage shows the start error and starts no Firebase product', async () => {
  await screen.findByRole('alert');
  expect(stub.counts.boot).toBe(0);
});
