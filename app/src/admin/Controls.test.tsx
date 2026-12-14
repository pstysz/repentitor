import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import type { AdminPort, RegistrationStatus, ServiceStateStatus } from './port.ts';
import { fakeAdminPort } from './test-port.tsx';

type Registration = RegistrationStatus['state'];

const status = (state: Registration, refusal: RegistrationStatus['refusal'] = undefined): RegistrationStatus => ({ state, refusal });

const SET_AT = Date.UTC(2026, 11, 12, 9, 30);

const serviceOf = (state: ServiceStateStatus['state'], setBy: ServiceStateStatus['setBy'] = undefined): ServiceStateStatus => ({ state, setBy });

function portOf(first: RegistrationStatus, over: Partial<AdminPort> = {}): AdminPort {
  let current = first;
  let service = serviceOf('normal');
  return fakeAdminPort({
    registration: vi.fn(async () => current),
    setRegistration: vi.fn(async (state: Registration) => {
      current = status(state);
    }),
    serviceState: vi.fn(async () => service),
    setServiceState: vi.fn(async (state: ServiceStateStatus['state']) => {
      service = serviceOf(state, { actor: 'admin', at: SET_AT });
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

const stateGroup = async (): Promise<HTMLElement> => screen.findByRole('radiogroup', { name: 'Service state', hidden: true });

const segment = async (name: string): Promise<HTMLInputElement> =>
  within(await stateGroup()).getByRole<HTMLInputElement>('radio', { name, hidden: true });

const checked = async (): Promise<string[]> =>
  (await Promise.all(['Normal', 'Maintenance', 'Hard stop'].map(async (name) => [name, (await segment(name)).checked] as const)))
    .filter(([, value]) => value)
    .map(([name]) => name);

test('the service state row names the state and who set it', async () => {
  const port = portOf(status('open'), { serviceState: vi.fn(async () => serviceOf('maintenance', { actor: 'budget', at: SET_AT })) });
  await open(port);
  expect(await screen.findByText(/^Service state: Maintenance\. Set by Budget, .*2026/)).toBeDefined();
  expect(await checked()).toEqual(['Maintenance']);
  expect(screen.getByRole('heading', { name: 'Service state' })).toBeDefined();
  expect(screen.getByText(/^Hard stop also pauses the scheduled jobs/)).toBeDefined();
});

test('a state that nobody set shows the state alone', async () => {
  await open(portOf(status('open'), { serviceState: vi.fn(async () => serviceOf('normal')) }));
  expect(await screen.findByText('Service state: Normal.')).toBeDefined();
  expect(await checked()).toEqual(['Normal']);
  expect(screen.queryByText('Hard stop is on')).toBeNull();
});

test('hardStop shows the notice that leads the tab', async () => {
  await open(portOf(status('open'), { serviceState: vi.fn(async () => serviceOf('hardStop', { actor: 'admin', at: SET_AT })) }));
  expect(await screen.findByText('Hard stop is on')).toBeDefined();
  expect(await checked()).toEqual(['Hard stop']);
});

test('a tap opens the dialog for the change and the selection stays', async () => {
  await open(portOf(status('open')));
  await userEvent.click(await segment('Hard stop'));
  const dialog = await screen.findByRole('alertdialog', { name: 'Set hard stop?' });
  expect(within(dialog).getByText('Normal → Hard stop')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Set hard stop' })).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDefined();
  expect(await checked()).toEqual(['Normal']);
});

test('Cancel on the service dialog makes no call', async () => {
  const port = portOf(status('open'));
  await open(port);
  await userEvent.click(await segment('Maintenance'));
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(port.setServiceState).not.toHaveBeenCalled();
});

test('a confirmed change calls the port and the selection moves after it succeeds', async () => {
  let finish: () => void = () => undefined;
  const port = portOf(status('open'), {
    setServiceState: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  });
  await open(port);
  await userEvent.click(await segment('Hard stop'));
  await userEvent.click(await screen.findByRole('button', { name: 'Set hard stop' }));
  expect(port.setServiceState).toHaveBeenCalledWith('hardStop');
  expect(screen.getByRole('button', { name: 'Setting hard stop…' })).toBeDefined();
  expect(await checked()).toEqual(['Normal']);
  vi.mocked(port.serviceState).mockResolvedValue(serviceOf('hardStop', { actor: 'admin', at: SET_AT }));
  await act(async () => finish());
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(await checked()).toEqual(['Hard stop']);
  expect(await screen.findByText('Hard stop is on')).toBeDefined();
  expect(await screen.findByText('Service state is Hard stop.')).toBeDefined();
  expect(port.registration).toHaveBeenCalledTimes(2);
});

test('the selected state can be set again to repeat a failed step', async () => {
  const port = portOf(status('open'), { serviceState: vi.fn(async () => serviceOf('hardStop')) });
  await open(port);
  await userEvent.click(await segment('Hard stop'));
  const dialog = await screen.findByRole('alertdialog', { name: 'Set hard stop?' });
  expect(within(dialog).getByText('Hard stop → Hard stop')).toBeDefined();
});

test('a call that fails with the state unchanged shows the code and keeps the dialog', async () => {
  const port = portOf(status('open'), {
    setServiceState: vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'functions/permission-denied' });
    }),
  });
  await open(port);
  await userEvent.click(await segment('Maintenance'));
  await userEvent.click(await screen.findByRole('button', { name: 'Set maintenance' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(await within(dialog).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
  expect(await checked()).toEqual(['Normal']);
});

test('a failed Scheduler step leaves the new state selected with the failure code', async () => {
  let service = serviceOf('normal');
  const port = portOf(status('open'), {
    serviceState: vi.fn(async () => service),
    setServiceState: vi.fn(async () => {
      service = serviceOf('hardStop', { actor: 'admin', at: SET_AT });
      throw Object.assign(new Error('SCHEDULER_FAILED'), { code: 'functions/unavailable' });
    }),
  });
  await open(port);
  await userEvent.click(await segment('Hard stop'));
  await userEvent.click(await screen.findByRole('button', { name: 'Set hard stop' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(await checked()).toEqual(['Hard stop']);
  expect(await screen.findByText(/^Service state is Hard stop, but the scheduled jobs did not follow: unavailable\./)).toBeDefined();
  expect(screen.getByText('Hard stop is on')).toBeDefined();
});

test('a service state that cannot be read shows its failure and the switches stay', async () => {
  await open(portOf(status('open'), { serviceState: vi.fn(async () => Promise.reject(new Error('denied'))) }));
  expect(await screen.findByText('The service state could not be loaded. Open the tab again when you are online.')).toBeDefined();
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('offline disables the service state switch', async () => {
  await open(portOf(status('open')));
  expect((await segment('Maintenance')).hasAttribute('disabled')).toBe(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((await segment('Maintenance')).hasAttribute('disabled')).toBe(true);
});
