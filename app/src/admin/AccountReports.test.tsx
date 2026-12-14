import { screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { AccountReports } from './AccountReports.tsx';
import { adminReport, fakeAdminPort, mountAdmin } from './test-port.tsx';

const issued = adminReport({
  id: '2',
  key: 'L04:gap2',
  status: 'issued',
  createdAt: Date.parse('2026-12-06T10:00:00Z'),
  resolution: { at: Date.parse('2026-12-07T09:00:00Z'), code: 'issued', issue: 498 },
});
const waiting = adminReport({ id: '3', key: 'L03:v1', status: 'needs-code' });

test('the view lists the rows of the account with the same fields', async () => {
  const port = fakeAdminPort({ accountReports: vi.fn(async () => [waiting, issued]) });
  mountAdmin(<AccountReports uid="learner-1" />, port);
  await screen.findByRole('list');
  expect(port.accountReports).toHaveBeenCalledWith('learner-1');
  const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
  expect(within(first).getByText('L03 · v1')).toBeDefined();
  expect(within(first).getByText('Needs an app fix')).toBeDefined();
  expect(within(first).getByText('Sent Dec 8')).toBeDefined();
  expect(within(second).getByText('L04 · gap2')).toBeDefined();
  expect(within(second).getByText('App fix planned')).toBeDefined();
  expect(within(second).getByText('Sent Dec 6')).toBeDefined();
  expect(within(second).getByText('Answered Dec 7')).toBeDefined();
});

test('an issued row shows its issue number', async () => {
  mountAdmin(<AccountReports uid="learner-1" />, fakeAdminPort({ accountReports: vi.fn(async () => [waiting, issued]) }));
  await screen.findByRole('list');
  const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
  expect(within(second).getByText('Issue 498')).toBeDefined();
  expect(within(first).queryByText(/^Issue /)).toBeNull();
});

test('an account without reports says so', async () => {
  mountAdmin(<AccountReports uid="learner-1" />);
  expect(await screen.findByText('No reports yet.')).toBeDefined();
});

test('a failed read shows the offline line', async () => {
  mountAdmin(<AccountReports uid="learner-1" />, fakeAdminPort({ accountReports: vi.fn().mockRejectedValue(new Error('denied')) }));
  expect(await screen.findByText('The reports could not be loaded. Open them again when you are online.')).toBeDefined();
});
