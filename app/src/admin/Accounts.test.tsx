import type { AccountRow } from '@repentitor/core/platform/admin-actions';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { Source } from '../sync/source.ts';
import { Accounts } from './Accounts.tsx';
import type { AdminPort, AdminReport } from './port.ts';
import { accountRow, adminReport, fakeAdminPort, mountAdmin, watchEmptyStatuses } from './test-port.tsx';

const FIRST = 'a'.repeat(64);
const SECOND = 'b'.repeat(64);

const ann = accountRow({ sourceIds: [FIRST, SECOND] });
const bob = accountRow({
  uid: 'learner-2',
  email: 'bob@example.com',
  createdAt: Date.parse('2026-12-01T09:00:00Z'),
  blocked: true,
  monthCost: 0,
  dayRequests: 1,
});

const source = (over: Partial<Source> = {}): Source => ({
  id: FIRST,
  docId: 'doc-1',
  title: 'Week notes',
  failedRuns: 0,
  paused: false,
  chips: [],
  ...over,
});

const denied = Object.assign(new Error('denied'), { code: 'functions/permission-denied' });

function mount(over: Partial<AdminPort> = {}): AdminPort {
  const port = fakeAdminPort({
    listAccounts: vi.fn(async () => [ann, bob]),
    accountSources: vi.fn(async () => [
      source({ result: 'ok', lastRunAt: Date.parse('2026-12-12T10:00:00Z') }),
      source({ id: SECOND, title: 'Old notes', paused: true }),
    ]),
    ...over,
  });
  mountAdmin(<Accounts />, port);
  return port;
}

async function open(name: RegExp): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name }));
}

const dialog = (): HTMLElement => screen.getByRole('alertdialog');

afterEach(() => {
  vi.restoreAllMocks();
});

test('the list shows the fields of each account', async () => {
  const port = mount();
  await screen.findByRole('list');
  expect(port.listAccounts).toHaveBeenCalledTimes(1);
  const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
  expect(within(first).getByText('ann@example.com')).toBeDefined();
  expect(within(first).getByText('Created Nov 2')).toBeDefined();
  expect(within(first).getByText('Last sign-in Dec 12, 19:30')).toBeDefined();
  expect(within(first).getByText('1.2346')).toBeDefined();
  expect(within(first).getByText('7 requests today')).toBeDefined();
  expect(within(second).getByText('bob@example.com')).toBeDefined();
  expect(within(second).getByText('1 request today')).toBeDefined();
});

test('only a blocked account has the blocked chip', async () => {
  mount();
  await screen.findByRole('list');
  const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
  expect(within(first).queryByText('Blocked')).toBeNull();
  expect(within(second).getByText('Blocked')).toBeDefined();
});

test('each wide cell carries its column name for a screen reader', async () => {
  mount();
  await screen.findByRole('list');
  const [first] = screen.getAllByRole('listitem') as [HTMLElement];
  for (const name of ['Created', 'Last sign-in', 'Month cost, USD', 'Requests today']) expect(within(first).getByText(name)).toBeDefined();
});

test('an account without an email shows its id and one without a sign-in says so', async () => {
  const { email: _email, lastSignInAt: _at, ...bare } = accountRow({ uid: 'learner-9' });
  mount({ listAccounts: vi.fn(async () => [bare]) });
  await screen.findByRole('list');
  expect(screen.getByText('learner-9')).toBeDefined();
  expect(screen.getAllByText('No sign-in yet')).not.toHaveLength(0);
});

test('no accounts says so', async () => {
  mount({ listAccounts: vi.fn(async () => []) });
  expect(await screen.findByText('No accounts.')).toBeDefined();
});

test('a failed read shows the offline line', async () => {
  mount({ listAccounts: vi.fn().mockRejectedValue(new Error('denied')) });
  expect(await screen.findByText('The accounts could not be loaded. Open the tab again when you are online.')).toBeDefined();
});

test('a failed read fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((_done, fail) => (reject = fail));
  mount({ listAccounts: vi.fn(() => pending) });
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The accounts could not be loaded. Open the tab again when you are online.');
  expect(screen.queryByText('Loading…')).toBeNull();
});

test('an empty read fills a mounted status region', async () => {
  let resolve: (rows: AccountRow[]) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((done) => (resolve = done));
  mount({ listAccounts: vi.fn(() => pending) });
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => resolve([]));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('No accounts.');
});

test('a read after a reconnect drops the failure line and a second failure fills a status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((_done, fail) => (reject = fail));
  mount({ listAccounts: vi.fn().mockRejectedValueOnce(new Error('denied')).mockReturnValueOnce(pending) });
  await screen.findByText('The accounts could not be loaded. Open the tab again when you are online.');
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.queryByText('The accounts could not be loaded. Open the tab again when you are online.')).toBeNull();
  expect(screen.getByText('Loading…')).toBeDefined();
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The accounts could not be loaded. Open the tab again when you are online.');
});

test('a failed re-read after Block fills a status region mounted with the open account', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((_done, fail) => (reject = fail));
  const listAccounts = vi.fn().mockResolvedValueOnce([ann, bob]).mockReturnValueOnce(pending);
  mount({ listAccounts });
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await userEvent.click(screen.getByRole('button', { name: 'Block account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Block account' }));
  await screen.findByText('Account blocked.');
  expect(listAccounts).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('heading', { level: 2, name: 'ann@example.com' })).toBeDefined();
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The accounts could not be loaded. Open the tab again when you are online.');
});

test('a failed re-read after Block keeps the open account and its focus', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((_done, fail) => (reject = fail));
  mount({ listAccounts: vi.fn().mockResolvedValueOnce([ann, bob]).mockReturnValueOnce(pending) });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Block account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Block account' }));
  await screen.findByText('Account blocked.');
  const unblock = screen.getByRole('button', { name: 'Unblock account' });
  await vi.waitFor(() => expect(document.activeElement).toBe(unblock));
  await act(async () => reject(new Error('denied')));
  expect(screen.getByText('The accounts could not be loaded. Open the tab again when you are online.')).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: 'ann@example.com' })).toBeDefined();
  expect(factValue('Status')).toBe('Blocked');
  expect(document.activeElement).toBe(unblock);
});

const readFailure = 'The accounts could not be loaded. Open the tab again when you are online.';

const failingReread = (rows: AccountRow[]) => vi.fn().mockResolvedValueOnce(rows).mockRejectedValue(new Error('denied'));

async function confirm(action: string, verb = action): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: action }));
  await userEvent.click(within(dialog()).getByRole('button', { name: verb }));
}

test.each([
  { saved: 'new values', daily: '250', cost: '5.5' },
  { saved: 'no override', daily: '', cost: '' },
])('a failed re-read after Save limits with $saved prefills what was saved', async ({ daily, cost }) => {
  mount({ listAccounts: failingReread([overridden]) });
  await openLimits();
  await userEvent.clear(field('Requests per day'));
  if (daily !== '') await userEvent.type(field('Requests per day'), daily);
  if (cost === '') await userEvent.clear(field('Month cost limit, USD'));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Save limits' }));
  await screen.findByText(readFailure);
  await userEvent.click(screen.getByRole('button', { name: 'Change limits' }));
  expect(field('Requests per day').value).toBe(daily);
  expect(field('Month cost limit, USD').value).toBe(cost);
});

test('a failed re-read after Unlink of the only source says there are no sources', async () => {
  mount({ listAccounts: failingReread([accountRow({ sourceIds: [FIRST] })]), accountSources: vi.fn(async () => [source()]) });
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await confirm('Unlink source');
  await screen.findByText(readFailure);
  expect(screen.getByText('No linked sources.')).toBeDefined();
});

test('a failed re-read after Unlink keeps the other sources', async () => {
  const accountSources = vi
    .fn()
    .mockResolvedValueOnce([source(), source({ id: SECOND, title: 'Old notes' })])
    .mockRejectedValue(new Error('denied'));
  mount({ listAccounts: failingReread([ann]), accountSources });
  await open(/ann@example.com/);
  const week = (await screen.findByText('Week notes')).closest('li') as HTMLElement;
  await userEvent.click(within(week).getByRole('button', { name: 'Unlink source' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Unlink source' }));
  await screen.findByText(readFailure);
  const old = screen.getByText('Old notes').closest('li') as HTMLElement;
  expect(within(old).getByRole('button', { name: 'Unlink source' })).toBeDefined();
  expect(screen.queryByText('Week notes')).toBeNull();
});

test('a reconnect after a failed re-read of a Delete does not list the deleted account', async () => {
  const listAccounts = failingReread([ann, bob]);
  mount({ listAccounts });
  await open(/ann@example.com/);
  await confirm('Delete account');
  await screen.findByText(readFailure);
  listAccounts.mockReturnValue(new Promise<AccountRow[]>(() => undefined));
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(listAccounts).toHaveBeenCalledTimes(3);
  expect(screen.getByText('bob@example.com')).toBeDefined();
  expect(screen.queryByText('ann@example.com')).toBeNull();
});

test('Back after a failed re-read focuses the failure line', async () => {
  mount({ listAccounts: failingReread([ann, bob]) });
  await open(/ann@example.com/);
  await confirm('Block account');
  await screen.findByText(readFailure);
  await userEvent.click(screen.getByRole('button', { name: 'Back to accounts' }));
  expect(screen.queryByRole('list')).toBeNull();
  expect(document.activeElement).toBe(screen.getByText(readFailure));
});

test('the failure line of a first failed read takes no tabindex', async () => {
  mount({ listAccounts: vi.fn().mockRejectedValue(new Error('denied')) });
  expect((await screen.findByText(readFailure)).getAttribute('tabindex')).toBeNull();
});

test('a failed re-read after Delete lists no account', async () => {
  mount({ listAccounts: vi.fn().mockResolvedValueOnce([ann, bob]).mockRejectedValue(new Error('denied')) });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Delete account' }));
  expect(await screen.findByText('The accounts could not be loaded. Open the tab again when you are online.')).toBeDefined();
  expect(screen.queryByRole('list')).toBeNull();
});

function heldReread(rows: AccountRow[]) {
  let resolve: (rows: AccountRow[]) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AccountRow[]>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return {
    listAccounts: vi.fn().mockResolvedValueOnce(rows).mockReturnValueOnce(pending),
    resolve: (next: AccountRow[]) => act(async () => resolve(next)),
    reject: () => act(async () => reject(new Error('denied'))),
  };
}

async function deleteAnn(): Promise<void> {
  await open(/ann@example.com/);
  await confirm('Delete account');
  await screen.findByText('Account deleted.');
}

async function reconnect(): Promise<void> {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
}

const bobRow = (): HTMLElement => screen.getByRole('button', { name: /bob@example.com/ });

test('after Delete the focus moves to the first row and stays there once the rows are read again', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  expect(document.activeElement).toBe(bobRow());
  await reread.resolve([bob]);
  expect(document.activeElement).toBe(bobRow());
});

test('after Delete a failed re-read moves the focus to the failure line', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  await reread.reject();
  expect(document.activeElement).toBe(screen.getByText(readFailure));
});

test('a Delete after a failed re-read moves the focus to the first row', async () => {
  const listAccounts = failingReread([ann, bob]);
  mount({ listAccounts });
  await open(/ann@example.com/);
  await confirm('Block account');
  await screen.findByText(readFailure);
  listAccounts.mockResolvedValue([bob]);
  await confirm('Delete account');
  await screen.findByText('Account deleted.');
  expect(document.activeElement).toBe(bobRow());
});

test('after Delete of the only listed account the focus moves to the empty line', async () => {
  const reread = heldReread([ann]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  expect(document.activeElement).toBe(screen.getByText('No accounts.'));
  await reread.resolve([]);
  expect(document.activeElement).toBe(screen.getByText('No accounts.'));
});

test('after Delete the focus follows the reads repeated on reconnect until the rows are read', async () => {
  const listAccounts = failingReread([ann, bob]);
  mount({ listAccounts });
  await deleteAnn();
  expect(document.activeElement).toBe(screen.getByText(readFailure));
  let reject: (error: Error) => void = () => undefined;
  listAccounts.mockReturnValueOnce(new Promise<AccountRow[]>((_done, fail) => (reject = fail)));
  await reconnect();
  expect(document.activeElement).toBe(bobRow());
  await act(async () => reject(new Error('denied')));
  expect(document.activeElement).toBe(screen.getByText(readFailure));
  listAccounts.mockResolvedValueOnce([bob]);
  await reconnect();
  expect(document.activeElement).toBe(bobRow());
});

const carol = accountRow({ uid: 'learner-3', email: 'carol@example.com' });
const dan = accountRow({ uid: 'learner-4', email: 'dan@example.com' });

const carolRow = (): HTMLElement => screen.getByRole('button', { name: /carol@example.com/ });

test('opening another account after Delete stops the focus following the re-read', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  await open(/bob@example.com/);
  act(() => (document.activeElement as HTMLElement).blur());
  expect(document.activeElement).toBe(document.body);
  await reread.reject();
  expect(screen.getByText(readFailure)).toBeDefined();
  expect(document.activeElement).toBe(document.body);
});

test('after Delete the focus moves to the first row when the re-read drops the account opened meanwhile', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  await open(/bob@example.com/);
  await reread.resolve([carol]);
  expect(document.activeElement).toBe(carolRow());
});

test('after Delete the focus stays on the chosen row when the re-read lists a new row ahead of it', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  expect(document.activeElement).toBe(bobRow());
  await reread.resolve([carol, bob]);
  expect(document.activeElement).toBe(bobRow());
});

test('after Delete the focus moves to the new first row when the re-read drops the chosen row', async () => {
  const reread = heldReread([ann, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  expect(document.activeElement).toBe(bobRow());
  await reread.resolve([carol]);
  expect(document.activeElement).toBe(carolRow());
});

test('a later Delete moves the focus to the first row and not to the row chosen by an earlier one', async () => {
  const reread = heldReread([ann, bob, dan]);
  reread.listAccounts.mockResolvedValue([carol, bob]);
  mount({ listAccounts: reread.listAccounts });
  await deleteAnn();
  await reread.resolve([carol, bob, dan]);
  expect(document.activeElement).toBe(bobRow());
  await open(/dan@example.com/);
  await confirm('Delete account');
  await screen.findByRole('list');
  expect(document.activeElement).toBe(carolRow());
});

const withOutside = (
  <>
    <button type="button">Outside</button>
    <Accounts />
  </>
);

const outsideButton = (): HTMLElement => screen.getByRole('button', { name: 'Outside' });

test.each([
  { read: 'a successful', settle: (reread: ReturnType<typeof heldReread>) => reread.resolve([bob]) },
  { read: 'a failed', settle: (reread: ReturnType<typeof heldReread>) => reread.reject() },
])('after Delete a focus moved during $read re-read stays there', async ({ settle }) => {
  const reread = heldReread([ann, bob]);
  mountAdmin(withOutside, fakeAdminPort({ listAccounts: reread.listAccounts }));
  await deleteAnn();
  act(() => outsideButton().focus());
  await settle(reread);
  expect(document.activeElement).toBe(outsideButton());
});

test('a re-read that drops the open account leaves a focus moved outside the view', async () => {
  const listAccounts = vi.fn().mockResolvedValueOnce([ann, bob]).mockResolvedValueOnce([ann]);
  mountAdmin(withOutside, fakeAdminPort({ listAccounts }));
  await open(/bob@example.com/);
  act(() => outsideButton().focus());
  await reconnect();
  expect(screen.queryByRole('heading', { level: 2, name: 'bob@example.com' })).toBeNull();
  expect(document.activeElement).toBe(outsideButton());
});

test.each([
  { before: 'a first opening', earlier: async () => undefined },
  {
    before: 'an earlier Back',
    earlier: async () => {
      await open(/ann@example.com/);
      await userEvent.click(screen.getByRole('button', { name: 'Back to accounts' }));
    },
  },
])('after $before Delete moves the focus to the first row when the dialog returned it outside the list', async ({ earlier }) => {
  const reread = heldReread([ann, bob]);
  mountAdmin(withOutside, fakeAdminPort({ listAccounts: reread.listAccounts }));
  await screen.findByRole('list');
  await earlier();
  await open(/ann@example.com/);
  act(() => outsideButton().focus());
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Delete account' }));
  await screen.findByText('Account deleted.');
  expect(document.activeElement).toBe(bobRow());
});

test('a row opens the account with its facts, sources and reports', async () => {
  const port = mount({ accountReports: vi.fn(async () => [adminReport()]) });
  await open(/ann@example.com/);
  expect(screen.getByRole('heading', { level: 2, name: 'ann@example.com' })).toBeDefined();
  expect(port.accountSources).toHaveBeenCalledWith('learner-1', [FIRST, SECOND]);
  expect(await screen.findByText('Week notes')).toBeDefined();
  expect(screen.getByText('Lessons updated')).toBeDefined();
  expect(screen.getByText('Old notes')).toBeDefined();
  expect(screen.getByText('Paused. Not on the schedule.')).toBeDefined();
  expect(port.accountReports).toHaveBeenCalledWith('learner-1');
  expect(await screen.findByText('L03 · v1')).toBeDefined();
});

test('a failed reports read of an open account fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<AdminReport[]>((_done, fail) => (reject = fail));
  mount({ accountReports: vi.fn(() => pending) });
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The reports could not be loaded. Open them again when you are online.');
});

test('the account view states Active as a word and Blocked as the chip', async () => {
  mount();
  await open(/ann@example.com/);
  expect(screen.getByText('Status')).toBeDefined();
  expect(screen.getByText('Active').closest('dd')).not.toBeNull();
  expect(screen.queryByText('State')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Back to accounts' }));
  await open(/bob@example.com/);
  const chip = screen.getByText('Blocked');
  expect(chip.closest('dd')).not.toBeNull();
  expect(chip.querySelector('svg')).not.toBeNull();
});

test('the sub-headings and the source titles sit one level below the account heading', async () => {
  mount();
  await open(/ann@example.com/);
  expect(screen.getByRole('heading', { level: 3, name: 'Sources' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 3, name: 'Reports' })).toBeDefined();
  expect(await screen.findByRole('heading', { level: 4, name: 'Week notes' })).toBeDefined();
});

test('the sources show Loading until they are read', async () => {
  mount({ accountSources: vi.fn(() => new Promise<Source[]>(() => undefined)) });
  await open(/ann@example.com/);
  const section = screen.getByRole('heading', { level: 3, name: 'Sources' }).parentElement as HTMLElement;
  expect(within(section).getByText('Loading…')).toBeDefined();
});

test('an account without sources shows no Loading in the sources', async () => {
  mount({ listAccounts: vi.fn(async () => [accountRow()]) });
  await open(/ann@example.com/);
  const section = screen.getByRole('heading', { level: 3, name: 'Sources' }).parentElement as HTMLElement;
  expect(within(section).queryByText('Loading…')).toBeNull();
});

test('an account without sources says so', async () => {
  mount({ listAccounts: vi.fn(async () => [accountRow()]) });
  await open(/ann@example.com/);
  expect(await screen.findByText('No linked sources.')).toBeDefined();
});

test('Back returns to the list', async () => {
  mount();
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Back to accounts' }));
  expect(await screen.findByRole('list')).toBeDefined();
});

test('Block opens the dialog and its Primary blocks the account and reloads', async () => {
  const listAccounts = vi
    .fn()
    .mockResolvedValueOnce([ann, bob])
    .mockResolvedValue([{ ...ann, blocked: true }, bob]);
  const port = mount({ listAccounts });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Block account' }));
  expect(within(dialog()).getByRole('heading', { name: 'Block this account?' })).toBeDefined();
  expect(within(dialog()).getByText('ann@example.com')).toBeDefined();
  expect(port.blockAccount).not.toHaveBeenCalled();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Block account' }));
  expect(port.blockAccount).toHaveBeenCalledWith('learner-1');
  expect(await screen.findByText('Account blocked.')).toBeDefined();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(await screen.findByRole('button', { name: 'Unblock account' })).toBeDefined();
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

test('a blocked account offers Unblock and no Block', async () => {
  mount();
  await open(/bob@example.com/);
  expect(screen.queryByRole('button', { name: 'Block account' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Unblock account' }));
  expect(within(dialog()).getByRole('heading', { name: 'Unblock this account?' })).toBeDefined();
});

test('the Unblock Primary unblocks the account', async () => {
  const port = mount();
  await open(/bob@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Unblock account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Unblock account' }));
  expect(port.unblockAccount).toHaveBeenCalledWith('learner-2');
  expect(await screen.findByText('Account unblocked.')).toBeDefined();
});

test('Cancel closes the block dialog and calls nothing', async () => {
  const port = mount();
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Block account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.blockAccount).not.toHaveBeenCalled();
});

test('a failed block shows the code and keeps the dialog open', async () => {
  mount({ blockAccount: vi.fn().mockRejectedValue(denied) });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Block account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Block account' }));
  expect(await within(dialog()).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
});

test('Unlink opens the dialog with Keep source as the Primary and unlinks the source', async () => {
  const listAccounts = vi
    .fn()
    .mockResolvedValueOnce([ann])
    .mockResolvedValue([{ ...ann, sourceIds: [SECOND] }]);
  const port = mount({ listAccounts });
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await userEvent.click(screen.getAllByRole('button', { name: 'Unlink source' })[0] as HTMLElement);
  expect(within(dialog()).getByRole('heading', { name: 'Unlink this source?' })).toBeDefined();
  expect(within(dialog()).getByText('Week notes')).toBeDefined();
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Keep source' })));
  expect(port.unlinkSource).not.toHaveBeenCalled();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Unlink source' }));
  expect(port.unlinkSource).toHaveBeenCalledWith({ uid: 'learner-1', sourceId: FIRST });
  expect(await screen.findByText('Source unlinked.')).toBeDefined();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

test('an unlinked source leaves the list before the account row is read again', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await userEvent.click(screen.getAllByRole('button', { name: 'Unlink source' })[0] as HTMLElement);
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Unlink source' }));
  await vi.waitFor(() => expect(screen.queryByText('Week notes')).toBeNull());
  expect(screen.getByText('Old notes')).toBeDefined();
});

test('Keep source closes the unlink dialog and calls nothing', async () => {
  const port = mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await userEvent.click(screen.getAllByRole('button', { name: 'Unlink source' })[0] as HTMLElement);
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Keep source' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.unlinkSource).not.toHaveBeenCalled();
});

test('a failed unlink shows the code and keeps the dialog open', async () => {
  mount({ unlinkSource: vi.fn().mockRejectedValue(Object.assign(new Error('aborted'), { code: 'functions/aborted' })) });
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  await userEvent.click(screen.getAllByRole('button', { name: 'Unlink source' })[0] as HTMLElement);
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Unlink source' }));
  expect(await within(dialog()).findByText('The change failed: aborted. Nothing changed.')).toBeDefined();
});

test('Delete account opens the dialog with Keep account as the Primary and deletes the account', async () => {
  const listAccounts = vi.fn().mockResolvedValueOnce([ann, bob]).mockResolvedValue([bob]);
  const port = mount({ listAccounts });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  expect(within(dialog()).getByRole('heading', { name: 'Delete this account?' })).toBeDefined();
  expect(within(dialog()).getByText('ann@example.com')).toBeDefined();
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Keep account' })));
  expect(port.deleteAccount).not.toHaveBeenCalled();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Delete account' }));
  expect(port.deleteAccount).toHaveBeenCalledWith('learner-1');
  expect(await screen.findByText('Account deleted.')).toBeDefined();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(await screen.findByRole('list')).toBeDefined();
  expect(screen.queryByText('ann@example.com')).toBeNull();
  expect(screen.getByText('bob@example.com')).toBeDefined();
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

test('Keep account closes the delete dialog and calls nothing', async () => {
  const port = mount();
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Keep account' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.deleteAccount).not.toHaveBeenCalled();
});

test('a failed delete shows the code and keeps the dialog open', async () => {
  mount({ deleteAccount: vi.fn().mockRejectedValue(denied) });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Delete account' }));
  expect(await within(dialog()).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
});

test('the signed-in operator own account has no Delete while another account keeps it', async () => {
  const own = accountRow({ uid: 'operator-1', email: 'grace@example.com' });
  mount({ listAccounts: vi.fn(async () => [own, ann]) });
  await open(/grace@example.com/);
  await screen.findByRole('button', { name: 'Block account' });
  expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /Back/ }));
  await open(/ann@example.com/);
  expect(await screen.findByRole('button', { name: 'Delete account' })).toBeDefined();
});

test('offline disables every action', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((screen.getByRole('button', { name: 'Block account' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Delete account' }) as HTMLButtonElement).disabled).toBe(true);
  for (const button of screen.getAllByRole('button', { name: 'Unlink source' })) expect((button as HTMLButtonElement).disabled).toBe(true);
});

const overridden = accountRow({ override: { dailyRequests: 300, monthCost: 5.5 } });

const factValue = (label: string): string => screen.getByText(label).nextElementSibling?.textContent ?? '';

const field = (name: string): HTMLInputElement => within(dialog()).getByLabelText(name) as HTMLInputElement;

async function openLimits(): Promise<void> {
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Change limits' }));
}

test('the account view lists the three global limits', async () => {
  const port = mount();
  await open(/ann@example.com/);
  expect(await screen.findByText('Limits')).toBeDefined();
  expect(port.limits).toHaveBeenCalledTimes(1);
  expect(factValue('Requests per day')).toBe('200');
  expect(factValue('Month cost limit, USD')).toBe('4.0000');
  expect(factValue('Week-one cost limit, USD')).toBe('1.0000');
});

test('an override shows next to the limit it replaces', async () => {
  mount({ listAccounts: vi.fn(async () => [overridden]) });
  await open(/ann@example.com/);
  await screen.findByText('Limits');
  expect(factValue('Requests per day')).toBe('300 (override, global 200)');
  expect(factValue('Month cost limit, USD')).toBe('5.5000 (override, global 4.0000)');
  expect(factValue('Week-one cost limit, USD')).toBe('1.0000');
});

test.each([
  ['an absent config', vi.fn(async () => undefined)],
  ['a failed read', vi.fn().mockRejectedValue(new Error('denied'))],
])('%s shows the line for unloaded limits', async (_name, limits) => {
  mount({ limits });
  await open(/ann@example.com/);
  expect(await screen.findByText('The global limits could not be loaded.')).toBeDefined();
  expect(screen.queryByText('Requests per day')).toBeNull();
});

test('Change limits opens the dialog with the fields prefilled from the override', async () => {
  mount({ listAccounts: vi.fn(async () => [overridden]) });
  await openLimits();
  expect(within(dialog()).getByRole('heading', { name: 'Change the limits of this account?' })).toBeDefined();
  expect(within(dialog()).getByText('ann@example.com')).toBeDefined();
  expect(field('Requests per day').value).toBe('300');
  expect(field('Month cost limit, USD').value).toBe('5.5');
  expect(field('Week-one cost limit, USD').value).toBe('');
});

test('Save sends the filled values, closes the dialog and reloads', async () => {
  const listAccounts = vi.fn().mockResolvedValueOnce([overridden]).mockResolvedValue([ann]);
  const port = mount({ listAccounts });
  await openLimits();
  await userEvent.clear(field('Requests per day'));
  await userEvent.type(field('Requests per day'), '250');
  await userEvent.type(field('Week-one cost limit, USD'), '2');
  expect(port.setLimitOverride).not.toHaveBeenCalled();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Save limits' }));
  expect(port.setLimitOverride).toHaveBeenCalledWith({ uid: 'learner-1', override: { dailyRequests: 250, monthCost: 5.5, weekOneCost: 2 } });
  expect(await screen.findByText('Limits saved.')).toBeDefined();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

test('all fields empty send null and name the removal', async () => {
  const port = mount({ listAccounts: vi.fn(async () => [overridden]) });
  await openLimits();
  await userEvent.clear(field('Requests per day'));
  await userEvent.clear(field('Month cost limit, USD'));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Save limits' }));
  expect(port.setLimitOverride).toHaveBeenCalledWith({ uid: 'learner-1', override: null });
  expect(await screen.findByText('Override removed.')).toBeDefined();
});

test('Cancel keeps no draft and calls nothing', async () => {
  const port = mount({ listAccounts: vi.fn(async () => [overridden]) });
  await openLimits();
  await userEvent.clear(field('Requests per day'));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  expect(port.setLimitOverride).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Change limits' }));
  expect(field('Requests per day').value).toBe('300');
});

test('with the pl UI language a cost override is prefilled and sent as the raw number', async () => {
  const port = fakeAdminPort({ listAccounts: vi.fn(async () => [overridden]) });
  mountAdmin(<Accounts />, port, 'pl');
  await open(/ann@example.com/);
  await userEvent.click(await screen.findByRole('button', { name: 'Zmień limity' }));
  expect((within(dialog()).getByLabelText('Limit kosztu w miesiącu, USD') as HTMLInputElement).value).toBe('5.5');
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Zapisz limity' }));
  expect(port.setLimitOverride).toHaveBeenCalledWith({ uid: 'learner-1', override: { dailyRequests: 300, monthCost: 5.5 } });
});

test.each([
  ['Requests per day', '0'],
  ['Requests per day', '-3'],
  ['Requests per day', '1.5'],
  ['Requests per day', 'many'],
  ['Month cost limit, USD', '0'],
  ['Week-one cost limit, USD', '-1'],
  ['Requests per day', '1,5'],
])('%s with %s disables Save and says why', async (name, value) => {
  const port = mount();
  await openLimits();
  const save = within(dialog()).getByRole('button', { name: 'Save limits' }) as HTMLButtonElement;
  expect(within(dialog()).queryByText('Enter a number above 0. Requests per day must be a whole number.')).toBeNull();
  await userEvent.type(field(name), value);
  expect(save.getAttribute('aria-disabled')).toBe('true');
  const why = within(dialog()).getByText('Enter a number above 0. Requests per day must be a whole number.');
  expect(save.getAttribute('aria-describedby')).toBe(why.id);
  await userEvent.click(save);
  expect(port.setLimitOverride).not.toHaveBeenCalled();
});

test('a comma is accepted as the decimal separator in a cost field', async () => {
  const port = mount();
  await openLimits();
  await userEvent.type(field('Month cost limit, USD'), '1,5');
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Save limits' }));
  expect(port.setLimitOverride).toHaveBeenCalledWith({ uid: 'learner-1', override: { monthCost: 1.5 } });
});

test('a failed save shows the code and keeps the dialog open', async () => {
  mount({ setLimitOverride: vi.fn().mockRejectedValue(denied) });
  await openLimits();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Save limits' }));
  expect(await within(dialog()).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
});

test('offline disables Change limits', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Limits');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((screen.getByRole('button', { name: 'Change limits' }) as HTMLButtonElement).disabled).toBe(true);
});

const dryRun = { below: 12, marked: 10, reservation: 1.76 };

const summary = (label: string): string => within(dialog()).getByText(label).nextElementSibling?.textContent ?? '';

async function openRegenerate(over: Partial<AdminPort> = {}): Promise<AdminPort> {
  const port = mount({ regenerateLessons: vi.fn(async () => dryRun), ...over });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Regenerate lessons' }));
  return port;
}

const runDry = (): Promise<void> => userEvent.click(within(dialog()).getByRole('button', { name: 'Run dry run' }));

test('Regenerate lessons opens the dialog with the dry run as the Primary and calls nothing', async () => {
  const port = await openRegenerate();
  expect(within(dialog()).getByRole('heading', { name: 'Regenerate lessons?' })).toBeDefined();
  expect(within(dialog()).getByText('ann@example.com')).toBeDefined();
  expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toBeDefined();
  expect(within(dialog()).queryByRole('button', { name: /^Mark/ })).toBeNull();
  expect(port.regenerateLessons).not.toHaveBeenCalled();
});

test('Run dry run sends dryRun true and shows the three rows and the text that nothing was written', async () => {
  const port = await openRegenerate();
  await runDry();
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
  expect(port.regenerateLessons).toHaveBeenCalledWith({ uid: 'learner-1', dryRun: true });
  expect(await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' })).toBeDefined();
  expect(summary('Lessons below the current version')).toBe('12');
  expect(summary('Lessons to mark, newest first')).toBe('10');
  expect(summary('Batch reservation, USD')).toBe('1.7600');
  expect(within(dialog()).getByText(/The dry run wrote nothing/)).toBeDefined();
  expect(within(dialog()).queryByText("Above this learner's limit")).toBeNull();
});

test('the Primary marks with dryRun false, names the count in a toast and reloads', async () => {
  const listAccounts = vi.fn().mockResolvedValue([ann, bob]);
  const regenerateLessons = vi
    .fn()
    .mockResolvedValueOnce(dryRun)
    .mockResolvedValueOnce({ ...dryRun, below: 12 });
  const port = await openRegenerate({ regenerateLessons, listAccounts });
  await runDry();
  await userEvent.click(await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' }));
  expect(port.regenerateLessons).toHaveBeenLastCalledWith({ uid: 'learner-1', dryRun: false });
  expect(await screen.findByText('10 lessons marked.')).toBeDefined();
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(listAccounts).toHaveBeenCalledTimes(2);
});

test('one lesson reads in the singular', async () => {
  await openRegenerate({ regenerateLessons: vi.fn(async () => ({ below: 1, marked: 1, reservation: 0.18 })) });
  await runDry();
  expect(await within(dialog()).findByRole('button', { name: 'Mark 1 lesson' })).toBeDefined();
});

test('a reservation above the month headroom shows the notice and keeps the Primary enabled', async () => {
  await openRegenerate({ regenerateLessons: vi.fn(async () => ({ ...dryRun, reservation: 3 })) });
  await runDry();
  const mark = (await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' })) as HTMLButtonElement;
  expect(within(dialog()).getByText("Above this learner's limit")).toBeDefined();
  expect(mark.getAttribute('aria-disabled')).toBeNull();
});

test('the headroom takes the override of the account into account', async () => {
  const lowered = accountRow({ sourceIds: [FIRST], override: { monthCost: 2 } });
  mount({ listAccounts: vi.fn(async () => [lowered]), regenerateLessons: vi.fn(async () => dryRun) });
  await open(/ann@example.com/);
  await userEvent.click(screen.getByRole('button', { name: 'Regenerate lessons' }));
  await runDry();
  expect(await within(dialog()).findByText("Above this learner's limit")).toBeDefined();
});

test('unloaded global limits show the unloaded line in the marking state and keep the Primary enabled', async () => {
  await openRegenerate({ limits: vi.fn().mockRejectedValue(new Error('denied')) });
  await runDry();
  const mark = (await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' })) as HTMLButtonElement;
  expect(within(dialog()).getByText('The global limits could not be loaded.')).toBeDefined();
  expect(within(dialog()).queryByText("Above this learner's limit")).toBeNull();
  expect(mark.getAttribute('aria-disabled')).toBeNull();
});

test('no lesson below the version shows the check line, disables the Primary and labels Cancel Close', async () => {
  const port = await openRegenerate({ regenerateLessons: vi.fn(async () => ({ below: 0, marked: 0, reservation: 0 })) });
  await runDry();
  const none = await within(dialog()).findByText('No lesson is below the current prompt version.');
  expect(none.closest('[role="status"]')).not.toBeNull();
  expect(within(dialog()).getByText(/It writes nothing\./)).toBeDefined();
  expect(within(dialog()).queryByText(/The dry run wrote nothing/)).toBeNull();
  expect(within(dialog()).queryByText('Batch reservation, USD')).toBeNull();
  expect(within(dialog()).queryByRole('button', { name: /^Mark/ })).toBeNull();
  const primary = within(dialog()).getByRole('button', { name: 'Run dry run' }) as HTMLButtonElement;
  expect(primary.getAttribute('aria-disabled')).toBe('true');
  expect(within(dialog()).queryByRole('button', { name: 'Cancel' })).toBeNull();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
});

async function pressDryRun(): Promise<{
  port: AdminPort;
  button: HTMLButtonElement;
  finish: (result: typeof dryRun) => Promise<void>;
  fail: (error: Error) => Promise<void>;
}> {
  let resolve: (result: typeof dryRun) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const port = await openRegenerate({
    regenerateLessons: vi.fn(
      () =>
        new Promise<typeof dryRun>((done, failed) => {
          resolve = done;
          reject = failed;
        }),
    ),
  });
  const button = within(dialog()).getByRole<HTMLButtonElement>('button', { name: 'Run dry run' });
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  await act(async () => fireEvent.click(button));
  return { port, button, finish: (result) => act(async () => resolve(result)), fail: (error) => act(async () => reject(error)) };
}

const summaryBox = (): HTMLElement => within(dialog()).getByText('Lessons below the current version').closest('dl') as HTMLElement;

test('a dry run with no lesson keeps focus on the Primary, which ignores presses', async () => {
  const { port, button, finish } = await pressDryRun();
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
  await finish({ below: 0, marked: 0, reservation: 0 });
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
});

test('a dry run with lessons moves focus to the summary, and Tab reaches Mark, which ignores a held key', async () => {
  const { port, finish } = await pressDryRun();
  await finish(dryRun);
  expect(document.activeElement).toBe(summaryBox());
  await userEvent.keyboard('{Enter}');
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
  await userEvent.tab();
  const mark = within(dialog()).getByRole('button', { name: 'Mark 10 lessons' });
  expect(mark.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(mark);
  expect(fireEvent.keyDown(mark, { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(mark, { key: 'Enter' })).toBe(true);
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
});

test('a dry run with lessons pressed with the mouse moves focus to the summary', async () => {
  await openRegenerate();
  await runDry();
  await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' });
  expect(document.activeElement).toBe(summaryBox());
});

test('a failed dry run keeps focus on the Primary', async () => {
  const { button, fail } = await pressDryRun();
  await fail(denied);
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(button);
});

test('Escape on the summary closes the dialog and focus returns to Regenerate lessons', async () => {
  await openRegenerate();
  await runDry();
  await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' });
  expect(document.activeElement).toBe(summaryBox());
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Regenerate lessons' })));
});

test('a failed dry run shows the code and keeps the dialog open', async () => {
  await openRegenerate({ regenerateLessons: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'functions/failed-precondition' })) });
  await runDry();
  expect(await within(dialog()).findByText('The change failed: failed-precondition. Nothing changed.')).toBeDefined();
});

test('Cancel after a dry run calls no second time and the next opening starts again', async () => {
  const port = await openRegenerate();
  await runDry();
  await within(dialog()).findByRole('button', { name: 'Mark 10 lessons' });
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  await userEvent.click(screen.getByRole('button', { name: 'Regenerate lessons' }));
  expect(within(dialog()).getByRole('button', { name: 'Run dry run' })).toBeDefined();
  expect(port.regenerateLessons).toHaveBeenCalledTimes(1);
});

test('a source with dropped regeneration marks shows its meta line', async () => {
  mount({
    accountSources: vi.fn(async () => [source({ regenerationDropped: 3 }), source({ id: SECOND, title: 'Old notes', regenerationDropped: 1 })]),
  });
  await open(/ann@example.com/);
  expect(await screen.findByText('A sync run dropped 3 regeneration marks at the limit.')).toBeDefined();
  expect(screen.getByText('A sync run dropped 1 regeneration mark at the limit.')).toBeDefined();
});

test('a source without dropped marks shows no such line', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  expect(screen.queryByText(/dropped/)).toBeNull();
});

test('offline disables Regenerate lessons', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((screen.getByRole('button', { name: 'Regenerate lessons' }) as HTMLButtonElement).disabled).toBe(true);
});

test('with the pl UI language the dialog uses the Polish texts', async () => {
  const port = fakeAdminPort({ listAccounts: vi.fn(async () => [ann]), regenerateLessons: vi.fn(async () => dryRun) });
  mountAdmin(<Accounts />, port, 'pl');
  await open(/ann@example.com/);
  await userEvent.click(await screen.findByRole('button', { name: 'Wygeneruj lekcje ponownie' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Uruchom przebieg próbny' }));
  expect(await within(dialog()).findByRole('button', { name: 'Oznacz 10 lekcji' })).toBeDefined();
});
