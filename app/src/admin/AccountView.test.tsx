import { act, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Source } from '../sync/source.ts';
import { AccountView } from './AccountView.tsx';
import * as styles from './admin.css.ts';
import type { AdminPort } from './port.ts';
import { accountRow, fakeAdminPort, mountAdmin, watchEmptyStatuses } from './test-port.tsx';

function mount(over: Partial<AdminPort>, sourceIds: string[] = []): void {
  mountAdmin(<AccountView account={accountRow({ sourceIds })} onBack={vi.fn()} onChanged={vi.fn()} />, fakeAdminPort(over));
}

async function reconnect(): Promise<void> {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('a failed limits read fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_done, fail) => (reject = fail));
  mount({ limits: vi.fn(() => pending) });
  await screen.findByText('No reports yet.');
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The global limits could not be loaded.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});

test('a failed sources read fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<Source[]>((_done, fail) => (reject = fail));
  mount({ accountSources: vi.fn(() => pending) }, ['a'.repeat(64)]);
  await screen.findByText('No reports yet.');
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The sources could not be loaded. Open the account again when you are online.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});

test('a limits read after a reconnect drops the failure line and a second failure fills a status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_done, fail) => (reject = fail));
  mount({ limits: vi.fn().mockRejectedValueOnce(new Error('denied')).mockReturnValueOnce(pending) });
  await screen.findByText('The global limits could not be loaded.');
  await reconnect();
  await screen.findByText('No reports yet.');
  expect(screen.queryByText('The global limits could not be loaded.')).toBeNull();
  expect(screen.getByText('Loading…')).toBeDefined();
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The global limits could not be loaded.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});

test('a sources read after a reconnect drops the failure line and a second failure fills a status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<Source[]>((_done, fail) => (reject = fail));
  mount({ accountSources: vi.fn().mockRejectedValueOnce(new Error('denied')).mockReturnValueOnce(pending) }, ['a'.repeat(64)]);
  await screen.findByText('The sources could not be loaded. Open the account again when you are online.');
  await reconnect();
  await screen.findByText('No reports yet.');
  expect(screen.queryByText('The sources could not be loaded. Open the account again when you are online.')).toBeNull();
  expect(screen.getByText('Loading…')).toBeDefined();
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The sources could not be loaded. Open the account again when you are online.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});
