import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import * as styles from './admin.css.ts';
import { offlineLineId } from './pages.tsx';
import type { AdminPort, AuditPage, AuditRow, Cursor } from './port.ts';
import { fakeAdminPort, watchEmptyStatuses } from './test-port.tsx';

const cursor = (name: string): Cursor => ({ name }) as unknown as Cursor;

const entry = (over: Partial<AuditRow> & { id: string }): AuditRow => ({
  at: Date.parse('2026-12-09T10:05:00Z'),
  action: 'setServiceState',
  actor: 'admin',
  actorUid: 'operator-1',
  details: {},
  result: 'ok',
  ...over,
});

const first: AuditPage = {
  entries: [
    entry({ id: 'a3', details: { from: 'normal', to: 'hardStop', limit: 3 }, subjectUid: 'learner-9' }),
    entry({ id: 'a2', action: 'retrySync', result: 'pending', at: Date.parse('2026-12-08T22:30:00Z'), details: { sourceId: 's1' } }),
    entry({ id: 'a1', action: 'blockAccount', actor: 'budget', result: { failed: 'permission-denied' }, at: Date.parse('2026-12-08T09:00:00Z') }),
  ],
  next: cursor('older'),
};

const second: AuditPage = {
  entries: [entry({ id: 'a0', action: 'deleteAccount', actor: 'self', at: Date.parse('2026-12-01T09:00:00Z') })],
  next: null,
};

function open(port: AdminPort | undefined): void {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
}

const pages = (...list: AuditPage[]): AdminPort => {
  const queue = [...list];
  return fakeAdminPort({ auditLog: vi.fn(async () => queue.shift() ?? { entries: [], next: null }) });
};

const view = (): ReturnType<typeof within> => within(screen.getByRole('main'));

const rows = (): HTMLElement[] => view().getAllByRole('listitem');

const olderButton = () => screen.getByRole('button', { name: 'Show older' }) as HTMLButtonElement;

const deferred = () => {
  let resolve: (value: AuditPage) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<AuditPage>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

afterEach(() => {
  vi.restoreAllMocks();
});

test('it loads the first page and lists the entries in the order given', async () => {
  const port = pages(first);
  open(port);
  await view().findByRole('list');
  expect(port.auditLog).toHaveBeenCalledWith();
  expect(rows().map((row) => within(row).getByText(/^[a-z]\w+$/).textContent)).toEqual(['setServiceState', 'retrySync', 'blockAccount']);
});

test('a row shows the time, the action, the actor, the details and the result', async () => {
  open(pages(first));
  await view().findByRole('list');
  const row = rows()[0] as HTMLElement;
  const time = row.querySelector('time');
  expect(time?.getAttribute('datetime')).toBe('2026-12-09T10:05:00.000Z');
  expect(time?.textContent).toMatch(/11:05/);
  expect(within(row).getByText('setServiceState')).toBeDefined();
  expect(within(row).getByText('Admin')).toBeDefined();
  expect(within(row).getByText('from normal')).toBeDefined();
  expect(within(row).getByText('to hardStop')).toBeDefined();
  expect(within(row).getByText('limit 3')).toBeDefined();
  expect(within(row).getByText('Done')).toBeDefined();
});

test('the time uses the profile time zone', async () => {
  open(pages({ entries: [entry({ id: 'x', at: Date.parse('2026-12-08T22:30:00Z') })], next: null }));
  await view().findByRole('list');
  expect(document.querySelector('time')?.textContent).toMatch(/Dec 8, 2026.*11:30/);
});

test('each actor shows its word', async () => {
  open(
    pages({
      entries: [
        entry({ id: '1', actor: 'admin' }),
        entry({ id: '2', actor: 'budget' }),
        entry({ id: '3', actor: 'self' }),
        entry({ id: '4', actor: 'trigger' }),
      ],
      next: null,
    }),
  );
  await view().findByRole('list');
  expect(rows().map((row) => within(row).getAllByText(/^(Admin|Budget|Account owner|Trigger)$/)[0]?.textContent)).toEqual([
    'Admin',
    'Budget',
    'Account owner',
    'Trigger',
  ]);
});

test('the result shows a word for pending and the code for failed', async () => {
  open(pages(first));
  await view().findByRole('list');
  expect(within(rows()[1] as HTMLElement).getByText('Pending')).toBeDefined();
  expect(within(rows()[2] as HTMLElement).getByText('Failed: permission-denied')).toBeDefined();
});

test('an entry without details shows no details line', async () => {
  open(pages(first));
  await view().findByRole('list');
  expect((rows()[0] as HTMLElement).children).toHaveLength(4);
  expect((rows()[2] as HTMLElement).children).toHaveLength(3);
});

test('the columns have a header', async () => {
  open(pages(first));
  await view().findByRole('list');
  for (const name of ['Time', 'Action', 'Actor', 'Details', 'Result'])
    expect(screen.getAllByText(name, { selector: 'span' }).length).toBeGreaterThan(0);
});

test('Show older appends the next page and hides when there is no cursor', async () => {
  const port = pages(first, second);
  open(port);
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(port.auditLog).toHaveBeenLastCalledWith(first.next);
  expect(await screen.findByText('deleteAccount')).toBeDefined();
  expect(rows()).toHaveLength(4);
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});

test('a last page of the first load has no Show older', async () => {
  open(pages(second));
  await view().findByRole('list');
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});

test('Show older is disabled while it loads', async () => {
  let release: (page: AuditPage) => void = () => undefined;
  const port: AdminPort = fakeAdminPort({
    auditLog: vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(new Promise<AuditPage>((resolve) => (release = resolve))),
  });
  open(port);
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(screen.getByRole('button', { name: 'Show older' }).getAttribute('aria-disabled')).toBe('true');
  await act(async () => release(second));
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});

test('Show older shows a spinner while it loads', async () => {
  let release: (page: AuditPage) => void = () => undefined;
  const port: AdminPort = fakeAdminPort({
    auditLog: vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockReturnValueOnce(new Promise<AuditPage>((resolve) => (release = resolve))),
  });
  open(port);
  await view().findByRole('list');
  const button = (): HTMLElement => screen.getByRole('button', { name: 'Show older' });
  expect(button().querySelector('[aria-hidden="true"]')).toBeNull();
  await userEvent.click(button());
  expect(button().getAttribute('aria-busy')).toBe('true');
  expect(button().querySelector('[aria-hidden="true"]')).not.toBeNull();
  await act(async () => release(second));
});

test('focus moves to the first new entry after Show older', async () => {
  open(pages(first, second));
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await screen.findByText('deleteAccount');
  expect(document.activeElement).toBe(rows()[3]);
});

test('an empty last older page moves the focus to the last row', async () => {
  open(pages(first));
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  expect(document.activeElement).toBe(rows()[2]);
});

test('an empty last older page after a failed read moves the focus to the last row', async () => {
  const auditLog = vi
    .fn()
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ entries: [], next: null });
  open(fakeAdminPort({ auditLog }));
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  expect(document.activeElement).toBe(rows()[2]);
});

test('a failed older page keeps the list and shows the error', async () => {
  const port: AdminPort = fakeAdminPort({ auditLog: vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('offline')) });
  open(port);
  await view().findByRole('list');
  await userEvent.click(screen.getByRole('button', { name: 'Show older' }));
  expect(await screen.findByText('Older audit entries could not be loaded. Select Show older to try again.')).toBeDefined();
  expect(screen.queryByText('The audit log could not be loaded. Open it again when you are online.')).toBeNull();
  expect(rows()).toHaveLength(3);
  expect(rows()).not.toContain(document.activeElement);
  expect(screen.getByRole('button', { name: 'Show older' }).getAttribute('aria-disabled')).toBeNull();
});

test('the older-page failure line hides while offline and returns online', async () => {
  const auditLog = vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('offline'));
  open(fakeAdminPort({ auditLog }));
  await view().findByRole('list');
  await userEvent.click(olderButton());
  const failure = 'Older audit entries could not be loaded. Select Show older to try again.';
  expect(await screen.findByText(failure)).toBeDefined();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.queryByText(failure)).toBeNull();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.getByText(failure)).toBeDefined();
});

test('a failed first read fills a mounted status region', async () => {
  const pending = deferred();
  open(fakeAdminPort({ auditLog: vi.fn().mockReturnValueOnce(pending.promise) }));
  await screen.findByRole('heading', { level: 1, name: 'Admin' });
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => pending.reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The audit log could not be loaded. Open it again when you are online.');
});

test('an empty first read fills a mounted status region', async () => {
  const pending = deferred();
  open(fakeAdminPort({ auditLog: vi.fn().mockReturnValueOnce(pending.promise) }));
  await screen.findByRole('heading', { level: 1, name: 'Admin' });
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => pending.resolve({ entries: [], next: null }));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('No audit entries yet.');
});

test('a failed older page and a failed retry fill the same mounted status region', async () => {
  const firstTry = deferred();
  const retry = deferred();
  const auditLog = vi.fn().mockResolvedValueOnce(first).mockReturnValueOnce(firstTry.promise).mockReturnValueOnce(retry.promise);
  open(fakeAdminPort({ auditLog }));
  await view().findByRole('list');
  const filled = watchEmptyStatuses();
  await userEvent.click(olderButton());
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('Loading older…');
  await act(async () => firstTry.reject(new Error('offline')));
  expect(filled()).toHaveLength(1);
  const region = filled()[0] as HTMLElement;
  expect(region.textContent).toBe('Older audit entries could not be loaded. Select Show older to try again.');
  await userEvent.click(olderButton());
  expect(region.textContent).toBe('Loading older…');
  expect(region.classList).toContain(styles.statusSlot);
  await act(async () => retry.reject(new Error('offline')));
  expect(filled()).toEqual([region]);
  expect(region.textContent).toBe('Older audit entries could not be loaded. Select Show older to try again.');
});

test.each([
  { read: 'a failed read', settle: (pending: ReturnType<typeof deferred>) => pending.reject(new Error('offline')) },
  {
    read: 'a rowless read with a cursor',
    settle: (pending: ReturnType<typeof deferred>) => pending.resolve({ entries: [], next: cursor('older still') }),
  },
])('focus stays on Show older during and after $read', async ({ settle }) => {
  const pending = deferred();
  const port: AdminPort = fakeAdminPort({ auditLog: vi.fn().mockResolvedValueOnce(first).mockReturnValueOnce(pending.promise) });
  open(port);
  await view().findByRole('list');
  await userEvent.click(olderButton());
  expect(olderButton().disabled).toBe(false);
  expect(olderButton().getAttribute('aria-disabled')).toBe('true');
  expect(olderButton().getAttribute('aria-describedby')).toBeNull();
  expect(document.activeElement).toBe(olderButton());
  await userEvent.click(olderButton());
  expect(port.auditLog).toHaveBeenCalledTimes(2);
  await act(async () => settle(pending));
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(olderButton());
});

test('Show older cancels a repeated Enter, lets a repeated Tab through and accepts a single Enter', async () => {
  open(pages(first, second));
  await view().findByRole('list');
  expect(fireEvent.keyDown(olderButton(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(olderButton(), { key: 'Tab', repeat: true })).toBe(true);
  expect(fireEvent.keyDown(olderButton(), { key: 'Enter' })).toBe(true);
});

test('an empty log says so', async () => {
  open(pages({ entries: [], next: null }));
  expect(await screen.findByText('No audit entries yet.')).toBeDefined();
});

test('a failed load shows the error', async () => {
  open(fakeAdminPort({ auditLog: vi.fn().mockRejectedValue(new Error('denied')) }));
  expect(await screen.findByText('The audit log could not be loaded. Open it again when you are online.')).toBeDefined();
  expect(view().queryByRole('list')).toBeNull();
});

test('without a port the tab shows the load error', async () => {
  open(undefined);
  expect(await screen.findByText('The audit log could not be loaded. Open it again when you are online.')).toBeDefined();
});

test('offline starts no load', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = pages(first);
  open(port);
  await screen.findByText('The admin panel needs a connection.');
  expect(port.auditLog).not.toHaveBeenCalled();
  expect(screen.queryByText('Loading…')).toBeNull();
});

test('the load starts when the connection returns', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = pages(first);
  open(port);
  await screen.findByText('The admin panel needs a connection.');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  await view().findByRole('list');
  expect(port.auditLog).toHaveBeenCalledTimes(1);
});

test('offline disables Show older', async () => {
  const port = pages(first, second);
  open(port);
  await view().findByRole('list');
  olderButton().focus();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(olderButton().disabled).toBe(false);
  expect(olderButton().getAttribute('aria-disabled')).toBe('true');
  expect(olderButton().getAttribute('aria-describedby')).toBe(offlineLineId);
  expect(document.getElementById(offlineLineId)?.textContent).toBe('The admin panel needs a connection.');
  expect(document.activeElement).toBe(olderButton());
  await userEvent.click(olderButton());
  expect(port.auditLog).toHaveBeenCalledTimes(1);
});

test('the list shows a loading status while the first page loads', async () => {
  open(fakeAdminPort({ auditLog: vi.fn(() => new Promise<AuditPage>(() => undefined)) }));
  expect(await screen.findByText('Loading…')).toBeDefined();
});
