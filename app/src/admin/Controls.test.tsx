import type { SetTaskModelInput } from '@repentitor/core/platform/admin-actions';
import type { ModelFeatures } from '@repentitor/core/store/platform-config';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import * as styles from './admin.css.ts';
import { Controls } from './Controls.tsx';
import type { AdminPort, ModelControls, RegistrationStatus, ServiceStateStatus } from './port.ts';
import { fakeAdminPort, fakeModelControls, mountAdmin } from './test-port.tsx';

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
  vi.useRealTimers();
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
  expect(within(dialog).getByRole('button', { name: 'Close registration' }).getAttribute('aria-disabled')).toBeNull();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('the dialog Primary keeps focus, ignores presses during the call and ignores a held key after it', async () => {
  let fail: () => void = () => undefined;
  const port = portOf(status('open'), {
    setRegistration: vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = () => reject(new Error('boom'));
        }),
    ),
  });
  await open(port);
  await userEvent.click(await registrationSwitch());
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Close registration' });
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  await act(async () => fireEvent.click(button));
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(port.setRegistration).toHaveBeenCalledOnce();
  await act(async () => fail());
  expect(button.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
  expect(fireEvent.keyDown(button, { key: 'Tab', repeat: true })).toBe(true);
  expect(fireEvent.keyDown(button, { key: 'ArrowDown', repeat: true })).toBe(true);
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
  expect(screen.queryByRole('switch', { name: 'Registration', hidden: true })).toBeNull();
});

test('without a port the tab shows the failure', async () => {
  await open(undefined);
  expect(await screen.findByText('The switches could not be loaded. Open the tab again when you are online.')).toBeDefined();
});

const stateGroup = async (): Promise<HTMLElement> => screen.findByLabelText('Service state', { selector: '[role="radiogroup"]' });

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

test.each([
  ['Service state', 'serviceState', 'The service state could not be loaded. Open the tab again when you are online.'],
  ['Switches', 'registration', 'The switches could not be loaded. Open the tab again when you are online.'],
  ['Models', 'models', 'The Claude features switch and the models could not be loaded. Open the tab again when you are online.'],
] as const)('a failed read in the %s section fills a status region that was mounted before it', async (heading, read, text) => {
  let fail: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_, reject) => {
    fail = reject;
  });
  await open(portOf(status('open'), { [read]: vi.fn(() => pending) }));
  const section = (await screen.findByRole('heading', { name: heading })).closest('section') as HTMLElement;
  const region = within(section)
    .getAllByRole('status')
    .find((node) => node.textContent === '');
  expect(region).toBeDefined();
  await act(async () => fail(new Error('denied')));
  expect(region?.textContent).toBe(text);
});

test('a failed Scheduler step fills a status region that was mounted before it and took no space', async () => {
  let service = serviceOf('normal');
  let fail: () => void = () => undefined;
  const port = portOf(status('open'), {
    serviceState: vi.fn(async () => service),
    setServiceState: vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          fail = () => {
            service = serviceOf('hardStop', { actor: 'admin', at: SET_AT });
            reject(Object.assign(new Error('SCHEDULER_FAILED'), { code: 'functions/unavailable' }));
          };
        }),
    ),
  });
  await open(port);
  await stateGroup();
  const region = screen.getByText(/^Hard stop also pauses the scheduled jobs/).nextElementSibling;
  expect(region?.getAttribute('role')).toBe('status');
  expect(region?.textContent).toBe('');
  expect(region?.classList).toContain(styles.statusSlot);
  await userEvent.click(await segment('Hard stop'));
  await userEvent.click(await screen.findByRole('button', { name: 'Set hard stop' }));
  expect(region?.closest('[aria-hidden="true"]')).toBeNull();
  await act(async () => fail());
  expect(region?.textContent).toMatch(/^Service state is Hard stop, but the scheduled jobs did not follow: unavailable\./);
});

test('the tab has one loading status line and each pending section exposes its own text in place', async () => {
  let loadService: () => void = () => undefined;
  let loadRegistration: () => void = () => undefined;
  let loadModels: () => void = () => undefined;
  const port = portOf(status('open'), {
    serviceState: vi.fn(() => new Promise<ServiceStateStatus>((done) => (loadService = () => done(serviceOf('normal'))))),
    registration: vi.fn(() => new Promise<RegistrationStatus>((done) => (loadRegistration = () => done(status('open'))))),
    models: vi.fn(() => new Promise<ModelControls>((done) => (loadModels = () => done(fakeModelControls())))),
  });
  const inStatus = (): HTMLElement[] => screen.queryAllByText('Loading…').filter((text) => text.closest('[role="status"]') !== null);
  const expectInPlace = (headings: string[]): void => {
    for (const heading of headings) {
      const section = screen.getByRole('heading', { name: heading }).parentElement as HTMLElement;
      const text = within(section).getByText('Loading…');
      expect(text.closest('[aria-hidden], [aria-live], [role="status"], [role="alert"], [role="log"]')).toBeNull();
    }
  };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mountAdmin(<Controls />, port);
  await act(async () => undefined);
  const pending = ['Service state', 'Switches', 'Models'];
  expectInPlace(pending);
  act(() => vi.advanceTimersByTime(300));
  expectInPlace(pending);
  expect(inStatus()).toHaveLength(1);
  const [line] = inStatus();
  expect(line?.closest('[aria-hidden]')).toBeNull();
  const [first] = screen.getAllByRole('heading');
  expect(line?.compareDocumentPosition(first as HTMLElement)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  for (const load of [loadService, loadRegistration]) {
    await act(async () => load());
    pending.shift();
    expectInPlace(pending);
    expect(screen.getAllByText('Loading…')).toHaveLength(pending.length + 1);
    expect(inStatus()).toHaveLength(1);
    expect(inStatus()[0]).toBe(line);
  }
  await act(async () => loadModels());
  expect(screen.queryByText('Loading…')).toBeNull();
  expect(screen.getAllByRole('heading')[0]).toBe(first);
});

test('each Scheduler failure line reaches assistive technology 300 ms after it appears', async () => {
  let service = serviceOf('normal');
  let fail: () => void = () => undefined;
  const port = portOf(status('open'), {
    serviceState: vi.fn(async () => service),
    setServiceState: vi.fn(
      (state: ServiceStateStatus['state']) =>
        new Promise<void>((_, reject) => {
          fail = () => {
            service = serviceOf(state, { actor: 'admin', at: SET_AT });
            reject(Object.assign(new Error('SCHEDULER_FAILED'), { code: 'functions/unavailable' }));
          };
        }),
    ),
  });
  await open(port);
  for (const [name, verb] of [
    ['Hard stop', 'Set hard stop'],
    ['Maintenance', 'Set maintenance'],
  ] as const) {
    await userEvent.click(await segment(name));
    await userEvent.click(await screen.findByRole('button', { name: verb }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => fail());
    const line = screen.getByText(new RegExp(`^Service state is ${name}, but the scheduled jobs did not follow`));
    expect(line.getAttribute('aria-hidden')).toBe('true');
    act(() => vi.advanceTimersByTime(299));
    expect(line.getAttribute('aria-hidden')).toBe('true');
    act(() => vi.advanceTimersByTime(1));
    expect(line.getAttribute('aria-hidden')).toBeNull();
    vi.useRealTimers();
    await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  }
});

const featuresSwitch = async (): Promise<HTMLElement> => screen.findByRole('switch', { name: 'Claude features', hidden: true });

const modelSelect = async (name: string): Promise<HTMLSelectElement> => screen.findByRole<HTMLSelectElement>('combobox', { name, hidden: true });

function featuresPortOf(first: ModelFeatures): AdminPort {
  let features = first;
  return portOf(status('open'), {
    models: vi.fn(async () => fakeModelControls({ features })),
    setModelFeatures: vi.fn(async (state: ModelFeatures) => {
      features = state;
    }),
  });
}

test.each([
  ['registration', 'Close registration?', async () => userEvent.click(await registrationSwitch())],
  ['Claude features', 'Turn off Claude features?', async () => userEvent.click(await featuresSwitch())],
  ['model', 'Change the Hint model?', async () => userEvent.selectOptions(await modelSelect('Hint model'), 'model-b')],
] as const)('an old Scheduler failure line is hidden behind the %s dialog', async (_name, title, openDialog) => {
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
  const line = screen.getByText(/^Service state is Hard stop, but the scheduled jobs did not follow/);
  await vi.waitFor(() => expect(line.closest('[aria-hidden="true"]')).toBeNull());
  await openDialog();
  await screen.findByRole('alertdialog', { name: title });
  expect(line.closest('[aria-hidden="true"]')).not.toBeNull();
});

test('model features on show the switch on and name the state', async () => {
  await open(portOf(status('open')));
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText('Claude features are on. Maintenance and Hard stop still pause them.')).toBeDefined();
});

test('model features off show the switch off and name the state', async () => {
  await open(featuresPortOf('off'));
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText('Claude features are off. Learners see them paused, and the lesson sync and report patches wait.')).toBeDefined();
});

test('a tap on the model features switch opens the dialog and the switch stays', async () => {
  await open(featuresPortOf('on'));
  await userEvent.click(await featuresSwitch());
  const dialog = await screen.findByRole('alertdialog', { name: 'Turn off Claude features?' });
  expect(within(dialog).getByText('On → Off')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Turn off Claude features' })).toBeDefined();
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('Cancel on the model features dialog makes no call', async () => {
  const port = featuresPortOf('on');
  await open(port);
  await userEvent.click(await featuresSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(port.setModelFeatures).not.toHaveBeenCalled();
});

test('a confirmed model features change calls the port and the switch moves after it succeeds', async () => {
  const port = featuresPortOf('on');
  await open(port);
  await userEvent.click(await featuresSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off Claude features' }));
  expect(port.setModelFeatures).toHaveBeenCalledWith('off');
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('false');
  expect(await screen.findByText('Claude features are off.')).toBeDefined();
});

test('turning model features on asks to turn them on', async () => {
  await open(featuresPortOf('off'));
  await userEvent.click(await featuresSwitch());
  const dialog = await screen.findByRole('alertdialog', { name: 'Turn on Claude features?' });
  expect(within(dialog).getByText('Off → On')).toBeDefined();
});

test('a model features change that succeeds stays shown when the read after it fails', async () => {
  const port = featuresPortOf('on');
  vi.mocked(port.models)
    .mockResolvedValueOnce(fakeModelControls({ features: 'on' }))
    .mockRejectedValue(new Error('offline'));
  await open(port);
  await userEvent.click(await featuresSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off Claude features' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('false');
});

test('a failed model features call shows the code, keeps the dialog and leaves the switch', async () => {
  const port = portOf(status('open'), {
    setModelFeatures: vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'functions/permission-denied' });
    }),
  });
  await open(port);
  await userEvent.click(await featuresSwitch());
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off Claude features' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(await within(dialog).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await featuresSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('the Models section has a row per task class with its model, effort and cap', async () => {
  const taskClasses = fakeModelControls().taskClasses;
  await open(
    portOf(status('open'), {
      models: vi.fn(async () =>
        fakeModelControls({ taskClasses: { ...taskClasses, lesson: { model: 'model-b', effort: 'high', maxTokens: 64_000 } } }),
      ),
    }),
  );
  expect(await screen.findByRole('heading', { name: 'Models' })).toBeDefined();
  expect(within(await screen.findByRole('list', { name: 'Models', hidden: true })).getAllByRole('listitem', { hidden: true })).toHaveLength(8);
  const hint = (await modelSelect('Hint model')).closest('li') as HTMLElement;
  expect(within(hint).getByText('Hint')).toBeDefined();
  expect(within(hint).getByText('Medium')).toBeDefined();
  expect(within(hint).getByText('1,000')).toBeDefined();
  const lesson = (await modelSelect('Lesson model')).closest('li') as HTMLElement;
  expect((within(lesson).getByRole('combobox', { hidden: true }) as HTMLSelectElement).value).toBe('model-b');
  expect(within(lesson).getByText('High')).toBeDefined();
  expect(within(lesson).getByText('64,000')).toBeDefined();
});

test('the model select offers the priced models', async () => {
  await open(portOf(status('open')));
  const options = within(await modelSelect('Hint model')).getAllByRole('option', { hidden: true });
  expect(options.map((option) => option.textContent)).toEqual(['model-a', 'model-b']);
});

test('a stored model without a price stays shown in its select', async () => {
  const taskClasses = fakeModelControls().taskClasses;
  await open(
    portOf(status('open'), {
      models: vi.fn(async () => fakeModelControls({ taskClasses: { ...taskClasses, word: { model: 'old-model', effort: 'low', maxTokens: 500 } } })),
    }),
  );
  expect((await modelSelect('Word model')).value).toBe('old-model');
});

test('a select change opens the dialog for the change and the model stays', async () => {
  await open(portOf(status('open')));
  await userEvent.selectOptions(await modelSelect('Hint model'), 'model-b');
  const dialog = await screen.findByRole('alertdialog', { name: 'Change the Hint model?' });
  expect(within(dialog).getByText('model-a → model-b')).toBeDefined();
  expect(within(dialog).getByRole('button', { name: 'Change model' })).toBeDefined();
  expect((await modelSelect('Hint model')).value).toBe('model-a');
});

test('Cancel on the model dialog makes no call', async () => {
  const port = portOf(status('open'));
  await open(port);
  await userEvent.selectOptions(await modelSelect('Hint model'), 'model-b');
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(port.setTaskModel).not.toHaveBeenCalled();
});

test('a confirmed model change calls the port and the select moves after it succeeds', async () => {
  let taskClasses = fakeModelControls().taskClasses;
  const port = portOf(status('open'), {
    models: vi.fn(async () => fakeModelControls({ taskClasses })),
    setTaskModel: vi.fn(async ({ taskClass, model }: SetTaskModelInput) => {
      taskClasses = { ...taskClasses, [taskClass]: { ...taskClasses[taskClass], model } };
    }),
  });
  await open(port);
  await userEvent.selectOptions(await modelSelect('Check model'), 'model-b');
  await userEvent.click(await screen.findByRole('button', { name: 'Change model' }));
  expect(port.setTaskModel).toHaveBeenCalledWith({ taskClass: 'check', model: 'model-b' });
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await modelSelect('Check model')).value).toBe('model-b');
  expect((await modelSelect('Hint model')).value).toBe('model-a');
  expect(await screen.findByText('Check model is model-b.')).toBeDefined();
});

test('a model change that succeeds stays shown when the read after it fails', async () => {
  const port = portOf(status('open'));
  vi.mocked(port.models).mockResolvedValueOnce(fakeModelControls()).mockRejectedValue(new Error('offline'));
  await open(port);
  await userEvent.selectOptions(await modelSelect('Word model'), 'model-b');
  await userEvent.click(await screen.findByRole('button', { name: 'Change model' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await modelSelect('Word model')).value).toBe('model-b');
});

test('a failed model change shows the code, keeps the dialog and leaves the select', async () => {
  const port = portOf(status('open'), {
    setTaskModel: vi.fn(async () => {
      throw Object.assign(new Error('refused'), { code: 'functions/invalid-argument' });
    }),
  });
  await open(port);
  await userEvent.selectOptions(await modelSelect('Hint model'), 'model-b');
  await userEvent.click(await screen.findByRole('button', { name: 'Change model' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(await within(dialog).findByText('The change failed: invalid-argument. Nothing changed.')).toBeDefined();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((await modelSelect('Hint model')).value).toBe('model-a');
});

test('models that cannot be read show the failure and the registration switch stays', async () => {
  await open(portOf(status('open'), { models: vi.fn(async () => Promise.reject(new Error('denied'))) }));
  expect(
    await screen.findByText('The Claude features switch and the models could not be loaded. Open the tab again when you are online.'),
  ).toBeDefined();
  expect(screen.queryByRole('combobox', { hidden: true })).toBeNull();
  expect(screen.queryByRole('switch', { name: 'Claude features', hidden: true })).toBeNull();
  expect((await registrationSwitch()).getAttribute('aria-checked')).toBe('true');
});

test('without a port the Models section shows its failure', async () => {
  await open(undefined);
  expect(
    await screen.findByText('The Claude features switch and the models could not be loaded. Open the tab again when you are online.'),
  ).toBeDefined();
});

test('offline disables the model features switch and the model selects', async () => {
  await open(portOf(status('open')));
  expect((await featuresSwitch()).hasAttribute('disabled')).toBe(false);
  expect((await modelSelect('Hint model')).hasAttribute('disabled')).toBe(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect((await featuresSwitch()).hasAttribute('disabled')).toBe(true);
  expect((await modelSelect('Hint model')).hasAttribute('disabled')).toBe(true);
});
