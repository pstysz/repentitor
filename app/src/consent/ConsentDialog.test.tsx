import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { AuthPort } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerPort } from '../learner/port.ts';
import { legalHref } from '../legal/links.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import type { ProfilePort, ProfileState } from '../profile/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { liveProfile, presentData } from '../test-profile.ts';
import * as styles from './consent.css.ts';
import { RECORD_CONSENT_TIMEOUT_MS } from './record-consent.ts';

const versions = { policyVersion: '2026-12-07', termsVersion: '2026-12-01' };
const key = '2026-12-07_2026-12-01';
const present: ProfileState = { status: 'present', data: { ...presentData, uiLanguage: 'en' } };
const accepted: ProfileState = { status: 'present', data: { ...presentData, uiLanguage: 'en', consents: [key] } };

let auth: AuthPort;
let learner: LearnerPort;
let record: ReturnType<typeof vi.fn<(data: unknown) => Promise<{ data: unknown }>>>;
let model: ModelPort;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  auth = { ...signedIn, signOut: vi.fn(async () => undefined) };
  learner = fakeLearner({ status: 'loading' });
  record = vi.fn(async () => ({ data: null }));
  model = { callable: vi.fn(() => record) };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mount(state: ProfileState, hash = '#/training', found: typeof versions | null = versions): ReturnType<typeof liveProfile> {
  history.replaceState(null, '', hash);
  const live = liveProfile(state);
  vi.mocked(live.port.legalVersions).mockResolvedValue(found ?? undefined);
  render(
    <LanguageProvider>
      <App learner={learner} auth={auth} profile={live.port} model={model} />
    </LanguageProvider>,
  );
  return live;
}

async function settled(port: ProfilePort): Promise<void> {
  await vi.waitFor(() => expect(port.legalVersions).toHaveBeenCalled());
  await act(async () => undefined);
}

function consentDialog(): Promise<HTMLElement> {
  return screen.findByRole('alertdialog', { name: 'Terms and privacy' });
}

function go(hash: string): void {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

function accept(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Accept' });
}

function off(): boolean {
  return accept().getAttribute('aria-disabled') === 'true';
}

function box(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('checkbox', { name: 'I accept the terms of service and I have read the privacy policy.' });
}

test('shows when the key of the current versions is missing', async () => {
  mount(present);
  const dialog = await consentDialog();
  expect(dialog.textContent).toContain('Accept the terms of service to keep training. The privacy policy explains how RepENtitor uses your data.');
  expect(
    within(dialog)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
  ).toEqual([legalHref('terms', 'en'), legalHref('privacy', 'en'), '#/profile']);
});

test('shows when the account holds only an older key', async () => {
  mount({ status: 'present', data: { ...presentData, uiLanguage: 'en', consents: ['2026-01-01_2026-01-01'] } });
  await consentDialog();
});

test('stays hidden when the account holds the key', async () => {
  const { port } = mount(accepted);
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('stays hidden without versions', async () => {
  const { port } = mount(present, '#/training', null);
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('stays hidden in the onboarding session', async () => {
  const { port, emit } = mount({ status: 'absent' });
  await act(async () => emit(present));
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('stays hidden on Profile and returns on Settings', async () => {
  const { port } = mount(present, '#/profile');
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await act(async () => go('#/settings'));
  await consentDialog();
});

test('stays hidden on Export', async () => {
  const { port } = mount(present, '#/export');
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await act(async () => go('#/profile/removed'));
  await consentDialog();
});

test.each(['#/profile/', '#/export/'])('stays hidden on %s', async (hash) => {
  const { port } = mount(present, hash);
  await settled(port);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('the dialog scrolls inside the viewport', async () => {
  mount(present);
  const dialog = await consentDialog();
  expect(dialog.className).toBe(styles.popup);
});

test('Sign out sits in the full-width dialog wrapper', async () => {
  mount(present);
  const dialog = await consentDialog();
  expect(within(dialog).getByRole('button', { name: 'Sign out' }).parentElement?.className).toBe(styles.signOut);
});

test('the empty live regions take back their gaps', async () => {
  mount(present);
  const dialog = await consentDialog();
  expect(within(dialog).getByRole('status').className).toBe(styles.status);
  expect(within(dialog).getByRole('alert').className).toBe(styles.alert);
});

test('Escape leaves the dialog open', async () => {
  mount(present);
  const dialog = await consentDialog();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await act(async () => undefined);
  expect(screen.getByRole('alertdialog', { name: 'Terms and privacy' })).toBeTruthy();
});

test('offers Sign out and the Data link', async () => {
  mount(present);
  const dialog = await consentDialog();
  expect(within(dialog).getByRole('button', { name: 'Sign out' })).toBeTruthy();
  expect(within(dialog).getByRole('link', { name: 'Export or delete my data' }).getAttribute('href')).toBe('#/profile');
});

test('the Data link leaves the dialog for Profile', async () => {
  mount(present);
  const dialog = await consentDialog();
  await act(async () => go(within(dialog).getByRole('link', { name: 'Export or delete my data' }).getAttribute('href') ?? ''));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

test('Sign out opens the unsynced warning over the consent dialog', async () => {
  vi.mocked(learner.pendingWrites).mockReturnValue(new Promise(() => undefined));
  mount(present);
  const dialog = await consentDialog();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  vi.useRealTimers();
  await screen.findByRole('alertdialog', { name: 'Answers not uploaded' });
  expect(screen.getByRole('alertdialog', { name: 'Terms and privacy', hidden: true })).toBeTruthy();
  expect(auth.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Answers not uploaded' })).toBeNull());
  expect(screen.getByRole('alertdialog', { name: 'Terms and privacy' })).toBeTruthy();
});

test('Accept stays disabled until the box is checked', async () => {
  mount(present);
  await consentDialog();
  expect(off()).toBe(true);
  fireEvent.click(box());
  expect(off()).toBe(false);
});

function description(): string[] {
  const ids = accept().getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? `no element ${id}`);
}

test('Accept says why it is off until the box is checked', async () => {
  mount(present);
  await consentDialog();
  expect(description()).toEqual(['Select the checkbox to accept.']);
  fireEvent.click(box());
  expect(off()).toBe(false);
  expect(accept().getAttribute('aria-describedby')).toBeNull();
});

test('Accept drops each reason as it stops applying', async () => {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mount(present);
  await consentDialog();
  expect(description()).toEqual(['Select the checkbox to accept.', 'Accepting needs a connection.']);
  fireEvent.click(box());
  expect(description()).toEqual(['Accepting needs a connection.']);
  onLine.mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event('online')));
  expect(off()).toBe(false);
  expect(accept().getAttribute('aria-describedby')).toBeNull();
});

test('offline, Accept is disabled with the note', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mount(present);
  const dialog = await consentDialog();
  fireEvent.click(box());
  expect(off()).toBe(true);
  expect(description()).toEqual(['Accepting needs a connection.']);
  expect(dialog.textContent).toContain('Accepting needs a connection.');
  expect(within(dialog).getByRole('button', { name: 'Sign out' }).getAttribute('aria-disabled')).toBeNull();
});

test('Accept calls recordConsent with the versions and stays busy', async () => {
  mount(present);
  await consentDialog();
  fireEvent.click(box());
  await act(async () => fireEvent.click(accept()));
  expect(model.callable).toHaveBeenCalledWith('recordConsent', RECORD_CONSENT_TIMEOUT_MS);
  expect(record).toHaveBeenCalledWith(versions);
  expect(off()).toBe(true);
  expect(accept().getAttribute('aria-busy')).toBe('true');
});

test('a rejected call shows the error and re-enables Accept', async () => {
  record.mockRejectedValue(new Error('refused'));
  mount(present);
  await consentDialog();
  fireEvent.click(box());
  await act(async () => fireEvent.click(accept()));
  expect(screen.getByRole('alert').textContent).toBe('Your acceptance was not saved. Try again.');
  expect(off()).toBe(false);
});

test('a busy Accept keeps the focus, sends nothing more and keeps it after a rejected call', async () => {
  let fail: (reason: Error) => void = () => undefined;
  record.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
  mount(present);
  await consentDialog();
  fireEvent.click(box());
  act(() => accept().focus());
  expect(document.activeElement).toBe(accept());
  await act(async () => fireEvent.click(accept()));
  await act(async () => fireEvent.click(accept()));
  expect(record).toHaveBeenCalledOnce();
  expect(accept().disabled).toBe(false);
  expect(off()).toBe(true);
  expect(document.activeElement).toBe(accept());
  await act(async () => fail(new Error('refused')));
  expect(off()).toBe(false);
  expect(document.activeElement).toBe(accept());
});

test('a held Enter does not press Accept again', async () => {
  mount(present);
  await consentDialog();
  expect(fireEvent.keyDown(accept(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(accept(), { key: 'Tab', repeat: true })).toBe(true);
});

test('the dialog closes when the account shows the key', async () => {
  const { emit } = mount(present);
  await consentDialog();
  fireEvent.click(box());
  await act(async () => fireEvent.click(accept()));
  await act(async () => emit(accepted));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

test('reads the versions once', async () => {
  const { port, emit } = mount(present);
  await consentDialog();
  await act(async () => emit({ status: 'present', data: { ...presentData, uiLanguage: 'en', displayName: 'Bo' } }));
  await act(async () => go('#/settings'));
  expect(port.legalVersions).toHaveBeenCalledOnce();
});
