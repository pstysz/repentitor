import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import * as frame from '../frame/frame.css.ts';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import type { AdminPort } from './port.ts';
import { fakeAdminPort } from './test-port.tsx';

const TABS = ['Statistics', 'Telemetry', 'Health', 'Reports', 'Accounts', 'Controls', 'Audit log'];

const port: AdminPort = fakeAdminPort();

async function open(): Promise<void> {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
  await screen.findByRole('heading', { level: 1, name: 'Admin' });
}

beforeEach(() => {
  vi.mocked(port.auditLog).mockClear();
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.restoreAllMocks();
});

test('the band holds the title and Back to Profile', async () => {
  await open();
  const band = screen.getByRole('banner');
  expect(within(band).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
});

test('the seven tabs follow in order with Audit log selected', async () => {
  await open();
  const tabs = screen.getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual(TABS);
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'false', 'false', 'false', 'false', 'true']);
});

test('the Audit log tab shows its section', async () => {
  await open();
  expect(await screen.findByText('No audit entries yet.')).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
});

test('the Telemetry tab shows its section', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Telemetry' }));
  expect(await screen.findByText('No day sums yet.')).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
});

test('the Reports tab shows its section', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Reports' }));
  expect(await screen.findByText('No open reports.')).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
});

test('the Accounts tab shows its section and no coming later notice', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Accounts' }));
  expect(await screen.findByText('No accounts.')).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
});

test('the Health tab shows its section and no coming later notice', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Health' }));
  expect(screen.getByRole('tab', { name: 'Health' }).getAttribute('aria-selected')).toBe('true');
  expect(await screen.findByRole('heading', { name: 'Failed syncs' })).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
});

test('the Statistics tab shows its section and no coming later notice', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Statistics' }));
  expect(await screen.findByRole('heading', { name: 'Months' })).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
});

test('the Controls tab shows the switches and no coming later notice', async () => {
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Controls' }));
  expect(await screen.findByRole('switch', { name: 'Registration' })).toBeDefined();
  expect(screen.queryByText('Coming later')).toBeNull();
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
});

test('returning to the Audit log tab does not load it again', async () => {
  await open();
  await screen.findByText('No audit entries yet.');
  await userEvent.click(screen.getByRole('tab', { name: 'Health' }));
  await userEvent.click(screen.getByRole('tab', { name: 'Audit log' }));
  expect(screen.getByText('No audit entries yet.')).toBeDefined();
  expect(port.auditLog).toHaveBeenCalledTimes(1);
});

test('returning to the Audit log tab after a failed read loads it again', async () => {
  const failure = 'The audit log could not be loaded. Open it again when you are online.';
  vi.mocked(port.auditLog).mockRejectedValueOnce(new Error('denied'));
  await open();
  await screen.findByText(failure);
  await userEvent.click(screen.getByRole('tab', { name: 'Health' }));
  expect(port.auditLog).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('tab', { name: 'Audit log' }));
  expect(await screen.findByText('No audit entries yet.')).toBeDefined();
  expect(screen.queryByText(failure)).toBeNull();
  expect(port.auditLog).toHaveBeenCalledTimes(2);
});

test('a reconnect reads the Audit log again after a failed read', async () => {
  const failure = 'The audit log could not be loaded. Open it again when you are online.';
  vi.mocked(port.auditLog).mockRejectedValueOnce(new Error('denied'));
  await open();
  await screen.findByText(failure);
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(port.auditLog).toHaveBeenCalledTimes(1);
  onLine.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(await screen.findByText('No audit entries yet.')).toBeDefined();
  expect(screen.queryByText(failure)).toBeNull();
  expect(port.auditLog).toHaveBeenCalledTimes(2);
});

test('a tap on a tab scrolls it into view', async () => {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  await open();
  await userEvent.click(screen.getByRole('tab', { name: 'Controls' }));
  expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByRole('tab', { name: 'Controls' }));
});

test('the Audit log tab is scrolled into view on mount', async () => {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  await open();
  expect(scrollIntoView.mock.contexts).toContain(screen.getByRole('tab', { name: 'Audit log' }));
});

test('the view uses the wide column', async () => {
  await open();
  expect(document.getElementsByClassName(frame.columnWide)).toHaveLength(1);
  expect(document.getElementsByClassName(frame.bandInnerWide)).toHaveLength(1);
});

test('online shows no offline line', async () => {
  await open();
  expect(screen.queryByText('The admin panel needs a connection.')).toBeNull();
});

test('offline shows the offline line under the tabs', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await open();
  const line = screen.getByText('The admin panel needs a connection.');
  expect(screen.getByRole('tablist').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the line follows the connection', async () => {
  await open();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.getByText('The admin panel needs a connection.')).toBeDefined();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.queryByText('The admin panel needs a connection.')).toBeNull();
});
