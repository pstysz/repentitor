import { act, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Source } from '../sync/source.ts';
import { AccountView } from './AccountView.tsx';
import * as styles from './admin.css.ts';
import type { AdminPort, AdminReport } from './port.ts';
import { accountRow, fakeAdminPort, mountAdmin, watchEmptyStatuses } from './test-port.tsx';

function mount(over: Partial<AdminPort>, sourceIds: string[] = []): void {
  mountAdmin(<AccountView account={accountRow({ sourceIds })} onBack={vi.fn()} onChanged={vi.fn()} />, fakeAdminPort(over));
}

const sectionOf = (heading: string): HTMLElement => screen.getByRole('heading', { name: heading }).parentElement as HTMLElement;

async function reconnect(): Promise<void> {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('the view has one loading status line and each pending section exposes its own text in place', async () => {
  let loadLimits: () => void = () => undefined;
  let loadSources: () => void = () => undefined;
  let loadReports: () => void = () => undefined;
  const inStatus = (): HTMLElement[] => screen.queryAllByText('Loading…').filter((text) => text.closest('[role="status"]') !== null);
  const expectInPlace = (headings: string[]): void => {
    for (const heading of headings) {
      const text = within(sectionOf(heading)).getByText('Loading…');
      expect(text.closest('[aria-hidden], [aria-live], [role="status"], [role="alert"], [role="log"]')).toBeNull();
    }
  };
  const found = await fakeAdminPort().limits();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mount(
    {
      limits: vi.fn(() => new Promise<typeof found>((done) => (loadLimits = () => done(found)))),
      accountSources: vi.fn(() => new Promise<Source[]>((done) => (loadSources = () => done([])))),
      accountReports: vi.fn(() => new Promise<AdminReport[]>((done) => (loadReports = () => done([])))),
    },
    ['a'.repeat(64)],
  );
  await act(async () => undefined);
  const pending = ['Limits', 'Sources', 'Reports'];
  expectInPlace(pending);
  act(() => vi.advanceTimersByTime(300));
  expectInPlace(pending);
  expect(inStatus()).toHaveLength(1);
  const [line] = inStatus();
  expect(line?.closest('[aria-hidden]')).toBeNull();
  const [first] = screen.getAllByRole('heading');
  expect(line?.compareDocumentPosition(first as HTMLElement)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  for (const load of [loadLimits, loadSources]) {
    await act(async () => load());
    pending.shift();
    expectInPlace(pending);
    expect(screen.getAllByText('Loading…')).toHaveLength(pending.length + 1);
    expect(inStatus()).toHaveLength(1);
    expect(inStatus()[0]).toBe(line);
  }
  await act(async () => loadReports());
  expect(screen.queryByText('Loading…')).toBeNull();
  expect(screen.getAllByRole('heading')[0]).toBe(first);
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
  expect(within(sectionOf('Limits')).getByText('Loading…')).toBeDefined();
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
  expect(within(sectionOf('Sources')).getByText('Loading…')).toBeDefined();
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The sources could not be loaded. Open the account again when you are online.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});
