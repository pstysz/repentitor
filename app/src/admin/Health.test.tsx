import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { offlineLineId } from './pages.tsx';
import type { AdminPort, HealthInput } from './port.ts';
import { fakeAdminPort, fakeHealthInput } from './test-port.tsx';

const NOW = Date.UTC(2026, 11, 14, 10, 30);

const FIGURES: HealthInput = fakeHealthInput({
  serviceState: 'maintenance',
  modelFeatures: 'off',
  registration: 'closed',
  dailySumAt: Date.UTC(2026, 11, 14, 3),
  budget: { ratio: 0.83, at: Date.UTC(2026, 11, 13, 22, 15) },
  waiting: 3,
  oldestDeferredAt: Date.UTC(2026, 11, 13, 8),
  hours: {
    '2026-12-14T08': {
      errors: { syncSource: 3, clientError: 1 },
      sync: { ok: 4, failed: 1 },
      docs: { ok: 5, failed: 1 },
    },
    '2026-12-14T09': { sync: { noChanges: 6 }, docs: { ok: 2 }, fcm: { sent: 7, failed: 2 } },
  },
  usageHours: {
    '2026-12-14T08': { cost: 0, adminCost: 0, requests: 12, failed: { api: 1, schema: 2 } },
    '2026-12-14T09': { cost: 0, adminCost: 0, requests: 8, failed: {} },
  },
  failedSyncs: [
    { uid: 'u1', sourceId: 'doc-1', cause: 'emptyBody', failedRuns: 3, paused: true, at: Date.UTC(2026, 11, 14, 6), held: 2 },
    { uid: 'u2', sourceId: 'doc-2', cause: undefined, failedRuns: 0, paused: false, at: undefined, held: 1 },
  ],
});

const portOf = (health: AdminPort['health'], over: Partial<AdminPort> = {}): AdminPort => fakeAdminPort({ health, ...over });

async function open(port: AdminPort | undefined): Promise<void> {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
  await userEvent.click(await screen.findByRole('tab', { name: 'Health' }));
}

const sectionOf = async (title: string): Promise<HTMLElement> => {
  const section = (await screen.findByRole('heading', { name: title })).closest('section');
  if (section === null) throw new Error(`no section for ${title}`);
  return section;
};

const rowsOf = async (title: string): Promise<string[]> =>
  within(await sectionOf(title))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');

const cellOf = async (label: string): Promise<HTMLElement> => {
  const cell = (await screen.findByText(label)).closest('div');
  if (cell === null) throw new Error(`no cell for ${label}`);
  return cell;
};

const SYNCS = 'Failed syncs';
const FAILED = 'The health figures could not be loaded. Open the tab again when you are online.';
const RETRY_SET = 'Retry set. The next sync check runs it.';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('the tab reads the hours up to now', async () => {
  const health = vi.fn(async () => FIGURES);
  await open(portOf(health));
  await screen.findByRole('heading', { name: SYNCS });
  expect(health).toHaveBeenCalledTimes(1);
  expect(health).toHaveBeenCalledWith(NOW);
});

test('the status cells show the state, the switches and the newest figures', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  expect((await cellOf('Service state')).textContent).toBe('Service stateMaintenance');
  expect((await cellOf('Claude features')).textContent).toBe('Claude featuresOff');
  expect((await cellOf('Registration')).textContent).toBe('RegistrationClosed');
  expect((await cellOf('Newest budget message')).textContent).toBe('Newest budget message83% of the budgetReceived Dec 13, 23:15');
  expect((await cellOf('Queued first imports')).textContent).toBe('Queued first imports3Oldest since Dec 13, 09:00');
  expect((await cellOf('Daily sum')).textContent).toBe('Daily sumDec 14, 04:00');
});

test('a quiet platform shows the normal states and the empty figures', async () => {
  await open(portOf(vi.fn(async () => fakeHealthInput())));
  expect((await cellOf('Service state')).textContent).toBe('Service stateNormal');
  expect((await cellOf('Claude features')).textContent).toBe('Claude featuresOn');
  expect((await cellOf('Registration')).textContent).toBe('RegistrationOpen');
  expect((await cellOf('Newest budget message')).textContent).toBe('Newest budget messageNone yet');
  expect((await cellOf('Queued first imports')).textContent).toBe('Queued first imports0');
  expect((await cellOf('Daily sum')).textContent).toBe('Daily sumNot run yet');
  expect(await screen.findByText('No failed syncs.')).toBeDefined();
  expect(await rowsOf('Errors in the last 24 hours')).toEqual([
    'Sign-up check0',
    'Client errors0',
    'Budget handler0',
    'Service state change0',
    'Sync0',
  ]);
});

test('the errors show the count per function and link to Error Reporting', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  expect(await rowsOf('Errors in the last 24 hours')).toEqual([
    'Sign-up check0',
    'Client errors1',
    'Budget handler0',
    'Service state change0',
    'Sync3',
  ]);
  const link = await screen.findByRole('link', { name: /Open Error Reporting/ });
  expect(link.getAttribute('href')).toBe('https://console.cloud.google.com/errors?project=demo-project');
});

test('the model section shows the requests and the failures per class', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const section = await sectionOf('Model requests in the last 24 hours');
  expect(within(section).getByText('20 requests')).toBeDefined();
  expect(await rowsOf('Model requests in the last 24 hours')).toEqual(['Refusal0', 'Cut off0', 'Stopped0', 'Wrong shape2', 'API error1']);
});

test('the sync results show the count per result', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  expect(await rowsOf('Sync results in the last 24 hours')).toEqual([
    'Updated4',
    'Up to date6',
    'Waiting for a batch0',
    'Limit reached0',
    'Queued for import0',
    'Failed1',
  ]);
});

test('each external service shows its calls, failures and last failure', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  expect((await cellOf('Anthropic API')).textContent).toBe('Anthropic API1 failure20 callsLast failure in the hour from Dec 14, 09:00');
  expect((await cellOf('Google Docs API')).textContent).toBe('Google Docs API1 failure8 callsLast failure in the hour from Dec 14, 09:00');
  expect((await cellOf('Push messages (FCM)')).textContent).toBe('Push messages (FCM)2 failures9 callsLast failure in the hour from Dec 14, 10:00');
});

test('a service without failures shows no failures and no last failure', async () => {
  await open(portOf(vi.fn(async () => fakeHealthInput())));
  expect((await cellOf('Anthropic API')).textContent).toBe('Anthropic APINo failuresNo calls');
});

test('the failed syncs show the account, the source, the cause, the runs and the held sections', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const [first, second] = await rowsOf(SYNCS);
  expect(first).toContain('u1');
  expect(first).toContain('doc-1');
  expect(first).toContain('Doc is empty');
  expect(first).toContain('Paused');
  expect(screen.getAllByText('Paused')[0]?.querySelector('svg')).not.toBeNull();
  expect(first).toContain('3');
  expect(first).toContain('2 held sections');
  expect(first).toContain('Dec 14, 07:00');
  expect(second).toContain('u2');
  expect(second).toContain('doc-2');
  expect(second).toContain('1 held section');
  expect(second).not.toContain('Paused');
});

test('Retry asks for a confirmation and then calls retrySync with the account and the source', async () => {
  const retrySync = vi.fn(async () => undefined);
  await open(
    portOf(
      vi.fn(async () => FIGURES),
      { retrySync },
    ),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Retry the sync of doc-1' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Retry this sync?' });
  expect(retrySync).not.toHaveBeenCalled();
  expect(within(dialog).getByText('doc-1')).toBeDefined();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Retry sync' }));
  await waitFor(() => expect(retrySync).toHaveBeenCalledWith({ uid: 'u1', sourceId: 'doc-1' }));
});

test('after a retry a toast says the next check runs it and the row cannot be retried again', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  await userEvent.click(await screen.findByRole('button', { name: 'Retry the sync of doc-1' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Retry sync' }));
  const toasts = await screen.findByRole('region', { name: 'Notifications' });
  expect(await within(toasts).findByText(RETRY_SET)).toBeDefined();
  const retried = screen.getByRole('button', { name: 'Retry the sync of doc-1' });
  expect(retried.getAttribute('aria-disabled')).toBe('true');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const rows = await rowsOf(SYNCS);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain('doc-1');
  const other = screen.getByRole('button', { name: 'Retry the sync of doc-2' });
  expect(other.getAttribute('aria-disabled')).toBeNull();
  const [row, otherRow] = within(await sectionOf(SYNCS)).getAllByRole('listitem');
  if (row === undefined || otherRow === undefined) throw new Error('no sync rows');
  const line = within(row).getByText(RETRY_SET);
  expect(line.id).not.toBe('');
  expect(retried.getAttribute('aria-describedby')).toBe(line.id);
  expect(within(otherRow).queryByText(RETRY_SET)).toBeNull();
  expect(other.getAttribute('aria-describedby')).toBeNull();
});

test('offline, every Retry is described by the offline line, a retried one too', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  await userEvent.click(await screen.findByRole('button', { name: 'Retry the sync of doc-1' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Retry sync' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.getByText('The admin panel needs a connection.').id).toBe(offlineLineId);
  for (const source of ['doc-1', 'doc-2']) {
    const retry = screen.getByRole('button', { name: `Retry the sync of ${source}` });
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    expect(retry.getAttribute('aria-describedby')).toBe(offlineLineId);
    await userEvent.click(retry);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  }
});

async function openRetryByKeyboard(): Promise<HTMLButtonElement> {
  const retry = await screen.findByRole<HTMLButtonElement>('button', { name: 'Retry the sync of doc-1' });
  retry.focus();
  await userEvent.keyboard('{Enter}');
  const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Retry sync' });
  await waitFor(() => expect(document.activeElement).toBe(confirm));
  return retry;
}

test('a cancelled retry returns focus to the Retry button', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const retry = await openRetryByKeyboard();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(retry));
});

test('Retry keeps focus after its dialog succeeds and ignores further presses', async () => {
  const retrySync = vi.fn(async () => undefined);
  await open(
    portOf(
      vi.fn(async () => FIGURES),
      { retrySync },
    ),
  );
  const retry = await openRetryByKeyboard();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(retry));
  expect(retry.disabled).toBe(false);
  expect(retry.getAttribute('aria-disabled')).toBe('true');
  await userEvent.keyboard('{Enter}');
  await userEvent.click(retry);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(retrySync).toHaveBeenCalledOnce();
});

test('a failed retry shows the code and keeps the button', async () => {
  const retrySync = vi.fn(async () => Promise.reject({ code: 'functions/not-found' }));
  await open(
    portOf(
      vi.fn(async () => FIGURES),
      { retrySync },
    ),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Retry the sync of doc-1' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Retry sync' }));
  expect(await screen.findByText('The change failed: not-found. Nothing changed.')).toBeDefined();
  expect(screen.queryByText(RETRY_SET)).toBeNull();
});

test('a failed read shows the failure line', async () => {
  await open(portOf(vi.fn(async () => Promise.reject(new Error('denied')))));
  expect(await screen.findByText(FAILED)).toBeDefined();
  expect(screen.queryByRole('heading', { name: SYNCS })).toBeNull();
});

test('a failed read fills a status region that was mounted before it', async () => {
  let fail: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_, reject) => {
    fail = reject;
  });
  await open(portOf(vi.fn(() => pending)));
  const region = within(await screen.findByRole('tabpanel'))
    .getAllByRole('status')
    .find((node) => node.textContent === '');
  expect(region).toBeDefined();
  await act(async () => fail(new Error('denied')));
  expect(region?.textContent).toBe(FAILED);
});

test('without a port the tab shows the failure', async () => {
  await open(undefined);
  expect(await screen.findByText(FAILED)).toBeDefined();
});

test('offline starts no read', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const health = vi.fn(async () => FIGURES);
  await open(portOf(health));
  expect(health).not.toHaveBeenCalled();
  expect(screen.queryByText(FAILED)).toBeNull();
});
