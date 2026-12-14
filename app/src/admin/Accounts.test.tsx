import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { Source } from '../sync/source.ts';
import { Accounts } from './Accounts.tsx';
import type { AdminPort } from './port.ts';
import { accountRow, adminReport, fakeAdminPort, mountAdmin } from './test-port.tsx';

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

test('offline disables every action', async () => {
  mount();
  await open(/ann@example.com/);
  await screen.findByText('Week notes');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((screen.getByRole('button', { name: 'Block account' }) as HTMLButtonElement).disabled).toBe(true);
  for (const button of screen.getAllByRole('button', { name: 'Unlink source' })) expect((button as HTMLButtonElement).disabled).toBe(true);
});
