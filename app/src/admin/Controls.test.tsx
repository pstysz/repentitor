import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import type { AdminPort, RegistrationStatus } from './port.ts';
import { fakeAdminPort } from './test-port.tsx';

type Registration = RegistrationStatus['state'];

const status = (state: Registration, refusal: RegistrationStatus['refusal'] = undefined): RegistrationStatus => ({ state, refusal });

function portOf(first: RegistrationStatus, over: Partial<AdminPort> = {}): AdminPort {
  let current = first;
  return fakeAdminPort({
    registration: vi.fn(async () => current),
    setRegistration: vi.fn(async (state: Registration) => {
      current = status(state);
    }),
    statistics: vi.fn(async () => ({ usage: undefined, closed: undefined, days: {} })),
    platformDays: vi.fn(async () => []),
    ...over,
  });
}

async function open(port: AdminPort | undefined): Promise<void> {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
  await userEvent.click(await screen.findByRole('tab', { name: 'Controls' }));
}

const registrationSwitch = async (): Promise<HTMLElement> => screen.findByRole('switch', { name: 'Registration', hidden: true });

afterEach(() => {
  vi.restoreAllMocks();
});

test('an open registration shows the switch on and names the state', async () => {
  await open(portOf(status('open')));
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText('Registration is open. New accounts can sign up.')).toBeDefined();
  expect(screen.getByRole('heading', { name: 'Switches' })).toBeDefined();
});

test('a closed registration shows the switch off and names the state', async () => {
  await open(portOf(status('closed', 'switch')));
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText('Registration is closed. New accounts cannot sign up.')).toBeDefined();
});

test.each([
  ['close', 'spend this month has reached the registration close'],
  ['cap', 'the daily account cap is reached'],
  ['serviceState', 'the service state is not Normal'],
] as const)('an open registration refused by the %s names it', async (refusal, reason) => {
  await open(portOf(status('open', refusal)));
  const hint = await screen.findByText(`Registration is open, but sign-ups are refused now: ${reason}.`);
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
  expect(hint.id).toBe((await registrationSwitch()).getAttribute('aria-describedby'));
});

test('a tap opens the dialog for the change and the switch stays', async () => {
  await open(portOf(status('open')));
  await userEvent.click(await registrationSwitch());
  const dialog = await screen.findByRole('alertdialog', { name: 'Close registration?' });
  expect(within(dialog).getByText('Open → Closed')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Close registration' })).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDefined();
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('a closed registration asks to open it', async () => {
  await open(portOf(status('closed', 'switch')));
  await userEvent.click(await registrationSwitch());
  const dialog = await screen.findByRole('alertdialog', { name: 'Open registration?' });
  expect(within(dialog).getByText('Closed → Open')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Open registration' })).toBeDefined();
});

test('Cancel closes the dialog without a call', async () => {
  const port = portOf(status('open'));
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(port.setRegistration).not.toHaveBeenCalled();
});

test('the switch moves only after the call succeeds', async () => {
  let finish: () => void = () => undefined;
  const port = portOf(status('open'), {
    setRegistration: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Close registration' }));
  expect(port.setRegistration).toHaveBeenCalledWith('closed');
  expect(screen.getByRole('button', { name: 'Closing registration…' })).toBeDefined();
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
  vi.mocked(port.registration).mockResolvedValue(status('closed', 'switch'));
  await act(async () => finish());
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText('Registration is closed. New accounts cannot sign up.')).toBeDefined();
  expect(await screen.findByText('Registration is closed.')).toBeDefined();
});

test('opening names the refusal that still applies', async () => {
  const port = portOf(status('closed', 'switch'), {
    setRegistration: vi.fn(async () => undefined),
    registration: vi.fn().mockResolvedValueOnce(status('closed', 'switch')).mockResolvedValue(status('open', 'cap')),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Open registration' }));
  expect(await screen.findByText('Registration is open, but sign-ups are refused now: the daily account cap is reached.')).toBeDefined();
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('a change that succeeds stays shown when the read after it fails', async () => {
  const port = portOf(status('open'), {
    registration: vi.fn().mockResolvedValueOnce(status('open')).mockRejectedValue(new Error('offline')),
    setRegistration: vi.fn(async () => undefined),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Close registration' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('false');
});

test('a failed call shows the code, keeps the dialog and leaves the switch', async () => {
  const port = portOf(status('open'), {
    setRegistration: vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'functions/permission-denied' });
    }),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Close registration' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(await within(dialog).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Close registration' }).hasAttribute('disabled')).toBe(false);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('a failure without a code reads unknown', async () => {
  const port = portOf(status('open'), {
    setRegistration: vi.fn(async () => {
      throw new Error('boom');
    }),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Close registration' }));
  expect(await screen.findByText('The change failed: unknown. Nothing changed.')).toBeDefined();
});

test('a retry after a failure clears the failed line', async () => {
  const setRegistration = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
  await open(portOf(status('open'), { setRegistration }));
  await userEvent.click(await registrationSwitch());
  const confirm = await screen.findByRole('button', { name: 'Close registration' });
  await userEvent.click(confirm);
  await screen.findByText('The change failed: unknown. Nothing changed.');
  await userEvent.click(confirm);
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

test('offline disables the switch', async () => {
  await open(portOf(status('open')));
  expect((await registrationSwitch()).hasAttribute('disabled')).toBe(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((await registrationSwitch()).hasAttribute('disabled')).toBe(true);
});

test('a state that cannot be read shows the failure and no switch', async () => {
  await open(portOf(status('open'), { registration: vi.fn(async () => Promise.reject(new Error('denied'))) }));
  expect(await screen.findByText('The switches could not be loaded. Open the tab again when you are online.')).toBeDefined();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('without a port the tab shows the failure', async () => {
  await open(undefined);
  expect(await screen.findByText('The switches could not be loaded. Open the tab again when you are online.')).toBeDefined();
});
