import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import * as styles from './admin.css.ts';
import { ReportQueue } from './ReportQueue.tsx';
import { adminReport, fakeAdminPort, mountAdmin } from './test-port.tsx';

const waiting = adminReport({ id: '3', key: 'L03:v1', status: 'needs-code' });
const limited = adminReport({ id: '2', key: 'own:w7', status: 'limited', createdAt: Date.parse('2026-12-07T10:00:00Z') });
const answered = adminReport({
  id: '1',
  key: 'L04:ex:gap2',
  status: 'open',
  createdAt: Date.parse('2026-12-06T10:00:00Z'),
  resolution: { at: Date.parse('2026-12-07T09:00:00Z'), code: 'failed', note: 'Try again tomorrow.' },
});

afterEach(() => {
  vi.restoreAllMocks();
});

const rows = (): HTMLElement[] => screen.getAllByRole('listitem');

test('the tab lists each row with the target, the status, the resolution and the dates', async () => {
  const port = fakeAdminPort({ reportQueue: vi.fn(async () => [waiting, limited, answered]) });
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  expect(rows()).toHaveLength(3);
  const [first, second, third] = rows() as [HTMLElement, HTMLElement, HTMLElement];
  expect(within(first).getByText('L03 · v1')).toBeDefined();
  expect(within(first).getByText('Needs an app fix')).toBeDefined();
  expect(within(first).getByText('Sent Dec 8')).toBeDefined();
  expect(within(second).getByText('Own word')).toBeDefined();
  expect(within(third).getByText('L04 · gap2')).toBeDefined();
  expect(within(third).getByText('This report could not be handled automatically.')).toBeDefined();
  expect(within(third).getByText('Try again tomorrow.')).toBeDefined();
  expect(within(third).getByText('Sent Dec 6')).toBeDefined();
  expect(within(third).getByText('Answered Dec 7')).toBeDefined();
  expect(within(first).queryByText(/^Answered/)).toBeNull();
});

test('a limited row has the warn chip', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: vi.fn(async () => [waiting, limited]) }));
  await screen.findByRole('list');
  const chip = within(rows()[1] as HTMLElement).getByText('Waiting');
  const plain = within(rows()[0] as HTMLElement).getByText('Needs an app fix');
  expect(chip.className).toBe(styles.state.warn);
  expect(plain.className).toBe(styles.state.plain);
});

test('an empty queue shows the empty line', async () => {
  mountAdmin(<ReportQueue />);
  expect(await screen.findByText('No open reports.')).toBeDefined();
  expect(screen.queryByRole('list')).toBeNull();
});

test('a failed read shows the offline line', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: vi.fn().mockRejectedValue(new Error('denied')) }));
  expect(await screen.findByText('The reports could not be loaded. Open them again when you are online.')).toBeDefined();
  expect(screen.queryByRole('list')).toBeNull();
});

test('offline starts no read', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = fakeAdminPort();
  mountAdmin(<ReportQueue />, port);
  expect(port.reportQueue).not.toHaveBeenCalled();
});

test('the read starts when the connection returns', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = fakeAdminPort({ reportQueue: vi.fn(async () => [waiting]) });
  mountAdmin(<ReportQueue />, port);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  await screen.findByRole('list');
  expect(port.reportQueue).toHaveBeenCalledTimes(1);
});

test('a row opens the report view and Back returns to the list', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: vi.fn(async () => [waiting]) }));
  await userEvent.click(await screen.findByRole('button', { name: /L03 · v1/ }));
  expect(screen.getByRole('button', { name: 'Back to reports' })).toBeDefined();
  expect(screen.queryByRole('button', { name: /L03 · v1/ })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'L03 · v1' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  expect(screen.getByRole('button', { name: /L03 · v1/ })).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

test('the header row shows with rows', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: vi.fn(async () => [waiting]) }));
  await screen.findByRole('list');
  for (const column of ['Report', 'Status', 'Resolution', 'Sent', 'Answered']) {
    expect(screen.getByText(column).closest('[aria-hidden="true"]')).not.toBeNull();
  }
});

test('the header row does not show with an empty queue', async () => {
  mountAdmin(<ReportQueue />);
  await screen.findByText('No open reports.');
  expect(screen.queryByText('Resolution')).toBeNull();
});

test('a recorded report leaves the queue after the read repeats', async () => {
  const port = fakeAdminPort({ reportQueue: vi.fn().mockResolvedValueOnce([waiting]).mockResolvedValueOnce([waiting]) });
  mountAdmin(<ReportQueue />, port);
  await userEvent.click(await screen.findByRole('button', { name: /L03 · v1/ }));
  await userEvent.type(await screen.findByLabelText('Issue number'), '498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Record issue' }));
  expect(await screen.findByText('No open reports.')).toBeDefined();
  expect(port.recordIssue).toHaveBeenCalledWith({ uid: 'learner-1', reportId: '3', issue: 498 });
  expect(port.reportQueue).toHaveBeenCalledTimes(2);
});
